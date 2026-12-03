"""lc-up's salaries, product types and discounts, brought over from what its pages showed (part 3 of leaving lc-up; plan
moliya/PLAN.md). The same pattern as ``billing.expense_import``:

* the file is made from the owner account's pages and is never kept in the repository (it names people);
* it carries ``expected`` (the count, and the total where there is money), and any bad row, or a count or total other
  than expected, refuses the whole file;
* a dry run does all of it and rolls it back, so its report is exactly what a real run would write;
* lc-up's rows carry no id of their own, so each one's identity is its content plus how many identical rows came
  before it: running the same file again adds nothing, and a later pull adds only what was entered since.

Reports carry counts and totals, never names.
"""

from __future__ import annotations

import uuid
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone

from .expenses import _name, staff
from .ledger import MAX_AMOUNT
from .models import MoneySource, PaymentMethod, ProductType, SalaryPayment, Seat, SeatDiscount

#: Fixed namespaces, so the same lc-up row always gets the same request id.
SALARY_NAMESPACE = uuid.UUID("3b8f0c51-7a2e-4d6b-9c1e-5a4d2e8f7b30")
DISCOUNT_NAMESPACE = uuid.UUID("9d27e6a4-1f3b-4c8e-b5a0-6e2c7d9f1a48")
#: What a discount cancelled in lc-up says once here.
CANCELLED_IN_LCUP = "lc-up'da bekor qilingan"


def _norm(text) -> str:
    return " ".join(str(text or "").split())


def _key(text) -> str:
    return _norm(text).casefold()


def _expected(data: dict, *, money: bool = True) -> dict:
    expected = data.get("expected")
    ok = isinstance(expected, dict) and type(expected.get("count")) is int
    if money:
        ok = ok and type(expected.get("total")) is int
    if not ok:
        what = "count and total" if money else "count"
        raise ValueError(f"the file has no expected {what} to check the rows against")
    return expected


def _check_expected(expected: dict, count: int, total: int | None) -> None:
    if count != expected["count"] or (total is not None and total != expected["total"]):
        got = f"{count} rows" + (f", {total:,} so'm" if total is not None else "")
        want = f"{expected['count']} rows" + (f", {expected['total']:,} so'm" if total is not None else "")
        raise ValueError(f"the file holds {got}; expected {want}")


def _rows(data: dict) -> list:
    rows = data.get("rows") or []
    if not isinstance(rows, list) or not rows:
        raise ValueError("the file holds no rows")
    return rows


def _day(raw, where: str, today: date, *, future_ok: bool = False) -> date:
    try:
        day = date.fromisoformat(str(raw or ""))
    except ValueError:
        raise ValueError(f"{where}: not a date ({raw!r})") from None
    if day > today and not future_ok:
        raise ValueError(f"{where}: the day {day} is in the future")
    return day


def _amount(raw, where: str) -> int:
    if type(raw) is not int or raw <= 0 or raw > MAX_AMOUNT:
        raise ValueError(f"{where}: the amount must be whole so'm above zero ({raw!r})")
    return raw


def _ids(namespace: uuid.UUID, prefix: str, keys: list[str]) -> list[uuid.UUID]:
    seen: Counter = Counter()
    out = []
    for key in keys:
        seen[key] += 1
        out.append(uuid.uuid5(namespace, f"{prefix}|{key}|{seen[key]}"))
    return out


# ── salaries ──────────────────────────────────────────────────────────────────────────────────────────────


def _salary_row(raw: dict, n: int, today: date) -> dict:
    where = f"row {n}"
    if not isinstance(raw, dict):
        raise ValueError(f"{where}: not an object")
    staff_name = _norm(raw.get("staff_name"))[:200]
    if not staff_name:
        raise ValueError(f"{where}: no staff name")
    method = str(raw.get("method") or "")
    if method not in PaymentMethod.values:
        raise ValueError(f"{where}: unknown payment method {method!r}")
    source = str(raw.get("source") or "")
    if source not in MoneySource.values:
        raise ValueError(f"{where}: unknown source {source!r} (kassa or hisob)")
    return {
        "staff_name": staff_name, "day": _day(raw.get("day"), where, today), "amount": _amount(raw.get("amount"), where),
        "method": method, "source": source, "created_by_name": _norm(raw.get("created_by_name"))[:200],
        "note": _norm(raw.get("note"))[:300],
    }


def staff_by_full_name() -> dict[str, list]:
    """Full name (spaces evened, case ignored) → the staff accounts that carry it."""
    found = defaultdict(list)
    for person in staff():
        found[_key(_name(person))].append(person)
    return found


def import_lcup_salaries(data: dict, *, apply: bool, today: date) -> dict:
    """lc-up's salary payments. ``staff`` is linked only where exactly one staff account has the row's full name; the
    name lc-up wrote is kept either way."""
    expected = _expected(data)
    rows = [_salary_row(raw, n, today) for n, raw in enumerate(_rows(data), start=1)]
    _check_expected(expected, len(rows), sum(r["amount"] for r in rows))
    ids = _ids(SALARY_NAMESPACE, "lcup-salary", [
        "|".join([r["day"].isoformat(), str(r["amount"]), r["staff_name"], r["method"], r["source"],
                  r["created_by_name"], r["note"]])
        for r in rows
    ])
    people = staff_by_full_name()
    names = {r["staff_name"] for r in rows}
    matched = {name: people[_key(name)][0] for name in names if len(people.get(_key(name), [])) == 1}
    report = {
        "applied": apply, "rows_in_file": len(rows), "rows_new": 0, "rows_already_here": 0, "total_new": 0,
        "names": len(names), "names_matched_to_staff": len(matched), "names_left_unmatched": len(names) - len(matched),
        "rows_matched_to_staff": 0, "by_month": {}, "by_method": {}, "by_source": {},
    }
    by_month, by_method, by_source = defaultdict(int), defaultdict(int), defaultdict(int)
    with transaction.atomic():
        here = set(SalaryPayment.objects.filter(request_id__in=ids).values_list("request_id", flat=True))
        new = []
        for r, request_id in zip(rows, ids):
            if request_id in here:
                report["rows_already_here"] += 1
                continue
            person = matched.get(r["staff_name"])
            new.append(SalaryPayment(request_id=request_id, staff=person, **r))
            report["rows_matched_to_staff"] += person is not None
            by_month[r["day"].strftime("%Y-%m")] += r["amount"]
            by_method[r["method"]] += r["amount"]
            by_source[r["source"]] += r["amount"]
        SalaryPayment.objects.bulk_create(new)
        report["rows_new"], report["total_new"] = len(new), sum(s.amount for s in new)
        report["by_month"], report["by_method"], report["by_source"] = (
            dict(sorted(by_month.items())), dict(by_method), dict(by_source)
        )
        if not apply:
            transaction.set_rollback(True)
    return report


# ── product types ─────────────────────────────────────────────────────────────────────────────────────────


def import_lcup_product_types(data: dict, *, apply: bool) -> dict:
    """lc-up's product types (lc-up's "Mahsulot turi"), by name. One already here, whatever its case, is left as it is."""
    expected = _expected(data, money=False)
    names = []
    for n, raw in enumerate(_rows(data), start=1):
        name = _norm(raw.get("name") if isinstance(raw, dict) else None)
        if not name or len(name) > 80:
            raise ValueError(f"row {n}: the name is empty or too long")
        names.append(name)
    _check_expected(expected, len(names), None)
    if len({_key(n) for n in names}) != len(names):
        raise ValueError("the file names a product type twice")
    report = {"applied": apply, "rows_in_file": len(names), "created": 0, "already_here": 0}
    with transaction.atomic():
        for name in names:
            if ProductType.objects.filter(name__iexact=name).exists():
                report["already_here"] += 1
            else:
                ProductType.objects.create(name=name)
                report["created"] += 1
        if not apply:
            transaction.set_rollback(True)
    return report


# ── discounts ─────────────────────────────────────────────────────────────────────────────────────────────


def _discount_row(raw: dict, n: int, today: date) -> dict:
    where = f"row {n}"
    if not isinstance(raw, dict):
        raise ValueError(f"{where}: not an object")
    seat_id = raw.get("seat_id")
    if type(seat_id) is not int:
        raise ValueError(f"{where}: no seat id (fill them on the server first: --fill-seats)")
    amount, percent = raw.get("amount"), raw.get("percent")
    if amount is not None:
        amount, percent = _amount(amount, where), None
    else:
        try:
            percent = Decimal(str(percent)).quantize(Decimal("0.01"))
        except (InvalidOperation, ValueError):
            raise ValueError(f"{where}: neither an amount nor a percent") from None
        if not (0 < percent <= 100):
            raise ValueError(f"{where}: the percent is out of range ({percent})")
    starts = _day(raw.get("starts"), where, today, future_ok=True)
    ends = _day(raw.get("ends"), where, today, future_ok=True)
    if ends < starts:
        raise ValueError(f"{where}: ends before it starts")
    reason = _norm(raw.get("reason"))[:300] or "Chegirma"
    teacher_share, cancelled = raw.get("teacher_share", False), raw.get("cancelled", False)
    if not isinstance(teacher_share, bool) or not isinstance(cancelled, bool):
        raise ValueError(f"{where}: teacher_share and cancelled are true or false")
    return {
        "seat_id": seat_id, "amount": amount, "percent": percent, "reason": reason, "teacher_share": teacher_share,
        "starts": starts, "ends": ends, "cancelled": cancelled,
    }


def import_lcup_discounts(data: dict, *, apply: bool, today: date) -> dict:
    """lc-up's discounts, each on the seat the file names. A discount lc-up has since cancelled is cancelled here; one
    cancelled here stays so. Charges already written are left as they are (``discounts`` applies them once the ledger
    is ours)."""
    expected = _expected(data)
    rows = [_discount_row(raw, n, today) for n, raw in enumerate(_rows(data), start=1)]
    _check_expected(expected, len(rows), sum(r["amount"] or 0 for r in rows))
    seats = set(Seat.objects.filter(pk__in={r["seat_id"] for r in rows}).values_list("pk", flat=True))
    missing = sorted({r["seat_id"] for r in rows} - seats)
    if missing:
        raise ValueError(f"no seat with id {', '.join(map(str, missing))}")
    ids = _ids(DISCOUNT_NAMESPACE, "lcup-discount", [
        "|".join([str(r["seat_id"]), str(r["amount"] or ""), str(r["percent"] or ""), r["reason"],
                  r["starts"].isoformat(), r["ends"].isoformat(), str(r["teacher_share"])])
        for r in rows
    ])
    report = {
        "applied": apply, "rows_in_file": len(rows), "rows_new": 0, "rows_already_here": 0, "new_cancelled": 0,
        "cancelled_now": 0, "total_new": 0,
    }
    now = timezone.now()
    with transaction.atomic():
        here = {d.request_id: d for d in SeatDiscount.objects.filter(request_id__in=ids)}
        for r, request_id in zip(rows, ids):
            cancelled = r.pop("cancelled")
            found = here.get(request_id)
            if found is not None:
                report["rows_already_here"] += 1
                if cancelled and found.cancelled_at is None:
                    found.cancelled_at, found.cancel_reason = now, CANCELLED_IN_LCUP
                    found.save(update_fields=["cancelled_at", "cancel_reason"])
                    report["cancelled_now"] += 1
                continue
            SeatDiscount.objects.create(
                request_id=request_id, cancelled_at=now if cancelled else None,
                cancel_reason=CANCELLED_IN_LCUP if cancelled else "", **r,
            )
            report["rows_new"] += 1
            report["new_cancelled"] += cancelled
            report["total_new"] += r["amount"] or 0
        if not apply:
            transaction.set_rollback(True)
    return report


def fill_seat_ids(data: dict) -> tuple[dict, dict]:
    """The discount file with each row's ``seat_id`` filled where its student and group name exactly one seat here:
    the account's name and the seat's group (or its class's name), spaces evened and case ignored. Rows that match no
    seat, or several, keep ``seat_id: null``, so the import refuses the file until a person fills them."""
    out = {**data, "rows": []}
    counts = {"rows": 0, "filled": 0, "already_had": 0, "no_match": 0, "several": 0}
    seats = list(Seat.objects.select_related("account", "classroom"))
    for raw in _rows(data):
        row = dict(raw)
        counts["rows"] += 1
        if type(row.get("seat_id")) is int:
            counts["already_had"] += 1
        else:
            student, group = _key(row.get("student_name")), _key(row.get("group_name"))
            found = [
                s for s in seats
                if student and group and _key(s.account.name) == student and group in {_key(s.group_name), _key(s.classroom.name if s.classroom_id else "")}
            ]
            if len(found) == 1:
                row["seat_id"] = found[0].pk
                counts["filled"] += 1
            else:
                counts["no_match" if not found else "several"] += 1
        out["rows"].append(row)
    return out, counts

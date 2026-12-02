"""lc-up's expenses, brought over once from what its pages showed (leaving lc-up; lc-up's API never served them).

User, 2026-12-02: the expenses come over first, and "Ha, aynan lc-up'dek": every lc-up expense type keeps its own
name. The types lc-up still lists stay in use, the older ones its rows still name are retired, and the categories of
ours that nobody has used are retired too, so the list reads as lc-up's did.

The file is made from the owner account's Xarajatlar page and is never kept in the repository: it names people.
Each row is ``{day, amount, category, method, spent_by, reason}``. ``spent_by`` is lc-up's "Hodim" column as it was
shown, and nobody is matched to an account. The rows lc-up showed carry no id of their own, so each one's identity is
its content plus how many identical rows came before it: running the same file again adds nothing, and a later pull
adds only what was entered since.
"""

from __future__ import annotations

import uuid
from collections import Counter, defaultdict
from datetime import date

from django.db import transaction
from django.utils import timezone

from .ledger import MAX_AMOUNT
from .models import Expense, ExpenseCategory, PaymentMethod

#: A fixed namespace, so the same lc-up row always gets the same request id.
NAMESPACE = uuid.UUID("6f1c2b9e-0c55-4d3e-9a51-2f0f7b5e8a11")


def _row(raw: dict, n: int, today: date) -> dict:
    where = f"row {n}"
    try:
        day = date.fromisoformat(str(raw.get("day") or ""))
    except ValueError:
        raise ValueError(f"{where}: the day is not a date ({raw.get('day')!r})") from None
    if day > today:
        raise ValueError(f"{where}: the day {day} is in the future")
    amount = raw.get("amount")
    if type(amount) is not int or amount <= 0 or amount > MAX_AMOUNT:
        raise ValueError(f"{where}: the amount must be whole so'm above zero ({amount!r})")
    category = " ".join(str(raw.get("category") or "").split())
    if not category or len(category) > 80:
        raise ValueError(f"{where}: the category is empty or too long")
    method = str(raw.get("method") or "")
    if method not in PaymentMethod.values:
        raise ValueError(f"{where}: unknown payment method {method!r}")
    spent_by = " ".join(str(raw.get("spent_by") or "").split())[:200]
    reason = " ".join(str(raw.get("reason") or "").split())[:300] or category
    return {"day": day, "amount": amount, "category": category, "method": method, "spent_by": spent_by, "reason": reason}


def _request_ids(rows: list[dict]) -> list[uuid.UUID]:
    seen: Counter = Counter()
    out = []
    for r in rows:
        key = "|".join([r["day"].isoformat(), str(r["amount"]), r["category"], r["method"], r["spent_by"], r["reason"]])
        seen[key] += 1
        out.append(uuid.uuid5(NAMESPACE, f"lcup-expense|{key}|{seen[key]}"))
    return out


def _category(name: str, cache: dict) -> tuple[ExpenseCategory, bool]:
    key = name.lower()
    if key not in cache:
        found = ExpenseCategory.objects.filter(name__iexact=name).first()
        cache[key] = (found, False) if found else (ExpenseCategory.objects.create(name=name), True)
    return cache[key]


def import_lcup_expenses(data: dict, *, apply: bool, today: date) -> dict:
    """Write lc-up's expenses and its categories. ``apply=False`` does all of it and rolls it back, so the report
    is exactly what a real run would write. Any bad row, or a count or total other than the file's ``expected``,
    refuses the whole file."""
    raw_rows = data.get("rows") or []
    if not raw_rows:
        raise ValueError("the file holds no rows")
    # The list lc-up still offers decides what stays in use: without it every category would be retired.
    if not [n for n in (data.get("current_categories") or []) if str(n).strip()]:
        raise ValueError("the file names no current categories")
    expected = data.get("expected")
    if not isinstance(expected, dict) or type(expected.get("count")) is not int or type(expected.get("total")) is not int:
        raise ValueError("the file has no expected count and total to check the rows against")
    rows = [_row(raw, n, today) for n, raw in enumerate(raw_rows, start=1)]
    count, total = len(rows), sum(r["amount"] for r in rows)
    if (count, total) != (expected["count"], expected["total"]):
        raise ValueError(
            f"the file holds {count} rows, {total:,} so'm; expected {expected['count']} rows, {expected['total']:,} so'm"
        )
    current = {" ".join(str(n).split()).lower() for n in (data.get("current_categories") or [])}
    ids = _request_ids(rows)
    report = {
        "applied": apply, "rows_in_file": len(rows), "rows_new": 0, "rows_already_here": 0, "total_new": 0,
        "categories_created": [], "categories_retired": [], "categories_back_in_use": [],
        "by_category": {}, "by_month": {},
    }
    now = timezone.now()
    by_category, by_month = defaultdict(int), defaultdict(int)
    with transaction.atomic():
        cache: dict = {}
        names = sorted({r["category"] for r in rows} | {" ".join(str(n).split()) for n in data.get("current_categories") or []})
        for name in names:
            category, created = _category(name, cache)
            if created:
                report["categories_created"].append(category.name)
            if category.name.lower() in current:
                if category.retired_at:
                    category.retired_at = None
                    category.save(update_fields=["retired_at"])
                    report["categories_back_in_use"].append(category.name)
            elif category.retired_at is None:
                category.retired_at = now
                category.save(update_fields=["retired_at"])
                report["categories_retired"].append(category.name)
        lcup_names = {name.lower() for name in names}
        used = set(Expense.objects.values_list("category_id", flat=True).distinct())
        for ours in ExpenseCategory.objects.filter(retired_at__isnull=True).exclude(pk__in=used):
            if ours.name.lower() not in lcup_names:
                ours.retired_at = now
                ours.save(update_fields=["retired_at"])
                report["categories_retired"].append(ours.name)
        here = set(Expense.objects.filter(request_id__in=ids).values_list("request_id", flat=True))
        new = []
        for r, request_id in zip(rows, ids):
            if request_id in here:
                report["rows_already_here"] += 1
                continue
            new.append(Expense(
                day=r["day"], amount=r["amount"], category=_category(r["category"], cache)[0], method=r["method"],
                spent_by_name=r["spent_by"], reason=r["reason"], request_id=request_id,
            ))
            by_category[r["category"]] += r["amount"]
            by_month[r["day"].strftime("%Y-%m")] += r["amount"]
        Expense.objects.bulk_create(new)
        report["rows_new"] = len(new)
        report["total_new"] = sum(e.amount for e in new)
        report["by_category"] = dict(sorted(by_category.items(), key=lambda kv: -kv[1]))
        report["by_month"] = dict(sorted(by_month.items()))
        if not apply:
            transaction.set_rollback(True)
    return report

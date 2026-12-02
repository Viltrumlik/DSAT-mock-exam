"""The kassa (lc-up's "Kassa" page; plan moliya/PLAN.md, owner 2026-12-02).

Money is in two pots, each split by method (cash, card, bank): the **kassa** (the till) and the **hisob** (the
account). On cutover day the six numbers lc-up's Kassa page showed are entered once (``KassaOpening``: "lc-up'dagi
raqamni kiritamiz"); everything dated from that day on is added to them:

* students' payments, less refunds, and extra income come into the kassa;
* expenses and salaries go out of the pot their ``source`` names;
* a transfer moves money as ``TRANSFER_MOVES`` says — the one place the direction of each kind is written down.

Kirim and Chiqim are a period's money in and out, by method, with each method's share.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from .expenses import _name
from .models import (
    CashTransfer,
    Entry,
    EntryKind,
    Expense,
    ExtraIncome,
    KassaOpening,
    MoneySource,
    PastPayment,
    PaymentMethod,
    SalaryPayment,
    TransferKind,
)
from .moliya import MoneyRefused

KASSA, HISOB = MoneySource.KASSA.value, MoneySource.HISOB.value
#: The opening's and the balances' keys for each method.
METHOD_KEYS = {PaymentMethod.CASH.value: "cash", PaymentMethod.CARD.value: "card", PaymentMethod.BANK.value: "bank"}
#: The most one opening number may be, either way: a slip of the hand.
MAX_OPENING = 100_000_000_000

#: What each transfer kind does: ``(pot, which method field, sign)`` for every pot it touches. The only place this is
#: written; ``kassa.balances`` and the tests read it.
#:
#: * ``hisobga`` (lc-up's "Kassadagi pulni hisobga o'tkazish"): out of the kassa, into the account, same method.
#: * ``olish`` ("Pul olish"): taken out of the account (the owner takes it).
#: * ``qoyish`` ("Pul qo'yish"): put into the account from outside.
#: * ``konvert`` ("Konvert"): out of the account in one method; with ``to_method``, back into the account in that one
#:   (cash taken to the bank, say). Without ``to_method`` the money leaves the account.
TRANSFER_MOVES: dict[str, tuple[tuple[str, str, int], ...]] = {
    TransferKind.TO_ACCOUNT.value: ((KASSA, "method", -1), (HISOB, "method", +1)),
    TransferKind.TAKE.value: ((HISOB, "method", -1),),
    TransferKind.PUT.value: ((HISOB, "method", +1),),
    TransferKind.CONVERT.value: ((HISOB, "method", -1), (HISOB, "to_method", +1)),
}


def _sum_by(rows, *fields) -> dict:
    """The rows' amounts summed by these fields: keyed by the one field's value, or by a tuple of them."""
    grouped = rows.values_list(*fields).annotate(t=Sum("amount")).order_by()
    return {(r[0] if len(fields) == 1 else tuple(r[:-1])): r[-1] for r in grouped}


def _payments(start: date, end: date) -> dict[str, dict[str, int]]:
    """method → {payments, refunds}: the ledger's rows and lc-up's from before the ledger opened (refunds below zero)."""
    out: dict = defaultdict(lambda: {"payments": 0, "refunds": 0})
    ledger = Entry.objects.filter(voided_at__isnull=True, day__range=(start, end), kind__in=(EntryKind.PAYMENT, EntryKind.REFUND))
    past = PastPayment.objects.filter(day__range=(start, end))
    for rows in (ledger, past):
        for (kind, method), total in _sum_by(rows, "kind", "method").items():
            out[method]["payments" if kind == EntryKind.PAYMENT else "refunds"] += total
    return out


def _live(model, start: date, end: date):
    return model.objects.filter(voided_at__isnull=True, day__range=(start, end))


def _share(part: int, whole: int) -> float:
    return round(part * 100 / whole, 1) if whole > 0 else 0.0


def kirim(start: date, end: date) -> dict:
    """Money in over the period, by method: payments less refunds, and extra income."""
    paid = _payments(start, end)
    income = _sum_by(_live(ExtraIncome, start, end), "method")
    rows = []
    for method in PaymentMethod.values:
        p = paid.get(method, {"payments": 0, "refunds": 0})
        total = p["payments"] + p["refunds"] + income.get(method, 0)
        rows.append({
            "method": method, "key": METHOD_KEYS[method], "payments": p["payments"], "refunds": -p["refunds"],
            "income": income.get(method, 0), "total": total,
        })
    whole = sum(r["total"] for r in rows)
    for r in rows:
        r["percent"] = _share(r["total"], whole)
    return {"total": whole, "by_method": rows}


def chiqim(start: date, end: date) -> dict:
    """Money out over the period, by method: expenses and salaries, and how much of it left each pot."""
    spent = _sum_by(_live(Expense, start, end), "method", "source")
    paid = _sum_by(_live(SalaryPayment, start, end), "method", "source")
    rows = []
    for method in PaymentMethod.values:
        row = {"method": method, "key": METHOD_KEYS[method], "expenses": 0, "salaries": 0, KASSA: 0, HISOB: 0}
        for source in (KASSA, HISOB):
            e, s = spent.get((method, source), 0), paid.get((method, source), 0)
            row["expenses"] += e
            row["salaries"] += s
            row[source] += e + s
        row["total"] = row["expenses"] + row["salaries"]
        rows.append(row)
    whole = sum(r["total"] for r in rows)
    for r in rows:
        r["percent"] = _share(r["total"], whole)
    return {"total": whole, "by_method": rows}


def opening() -> KassaOpening | None:
    return KassaOpening.objects.order_by("pk").first()


def _opening_pots(row: KassaOpening) -> dict[str, dict[str, int]]:
    return {
        pot: {method: getattr(row, f"{pot}_{key}") for method, key in METHOD_KEYS.items()} for pot in (KASSA, HISOB)
    }


def balances(as_of: date) -> list[dict] | None:
    """Each method's kassa and hisob at the end of ``as_of``; None before an opening is entered, or before its day."""
    first = opening()
    if first is None or as_of < first.on_day:
        return None
    pots = _opening_pots(first)
    start = first.on_day
    for method, p in _payments(start, as_of).items():
        if method in pots[KASSA]:
            pots[KASSA][method] += p["payments"] + p["refunds"]
    for method, total in _sum_by(_live(ExtraIncome, start, as_of), "method").items():
        pots[KASSA][method] += total
    for model in (Expense, SalaryPayment):
        for (method, source), total in _sum_by(_live(model, start, as_of), "method", "source").items():
            pots[source][method] -= total
    for transfer in _live(CashTransfer, start, as_of).only("kind", "method", "to_method", "amount"):
        for pot, field, sign in TRANSFER_MOVES[transfer.kind]:
            method = getattr(transfer, field)
            if method:
                pots[pot][method] += sign * transfer.amount
    return [
        {"method": method, "key": key, KASSA: pots[KASSA][method], HISOB: pots[HISOB][method]}
        for method, key in METHOD_KEYS.items()
    ]


def opening_row(row: KassaOpening | None) -> dict | None:
    if row is None:
        return None
    pots = _opening_pots(row)
    return {
        "on_day": row.on_day.isoformat(),
        **{pot: {METHOD_KEYS[m]: v for m, v in pots[pot].items()} for pot in (KASSA, HISOB)},
        "entered_by": _name(row.entered_by),
        "entered_at": row.entered_at.isoformat(),
        "replaced": row.replaced,
    }


def _number(raw, where: str) -> int:
    if raw in (None, ""):
        return 0
    if type(raw) is not int or abs(raw) > MAX_OPENING:
        raise MoneyRefused(f"{where}: butun so'm bo'lishi kerak.")
    return raw


POT_WORDS = {KASSA: "Kassa", HISOB: "Hisob"}
KEY_WORDS = {"cash": "naqd", "card": "plastik", "bank": "bank"}


@transaction.atomic
def set_opening(*, on_day, kassa: dict, hisob: dict, replace: bool, reason, by, today: date) -> KassaOpening:
    """The six numbers, once. A second time is refused unless ``replace`` says so, with a reason; the numbers it
    writes over stay in ``replaced``."""
    if not isinstance(on_day, date):
        raise MoneyRefused("Sana noto'g'ri.")
    if on_day > today:
        raise MoneyRefused("Bu sana hali kelmagan.")
    if not isinstance(kassa, dict) or not isinstance(hisob, dict):
        raise MoneyRefused("Kassa va hisobdagi pullarni kiriting.")
    values = {
        f"{pot}_{key}": _number(numbers.get(key), f"{POT_WORDS[pot]} ({KEY_WORDS[key]})")
        for pot, numbers in ((KASSA, kassa), (HISOB, hisob))
        for key in METHOD_KEYS.values()
    }
    row = KassaOpening.objects.select_for_update().order_by("pk").first()
    if row is None:
        try:
            with transaction.atomic():  # pk 1: a second first entry, at the same moment, fails here
                return KassaOpening.objects.create(pk=1, on_day=on_day, entered_by=by, **values)
        except IntegrityError:
            raise MoneyRefused("Boshlang'ich qoldiq allaqachon kiritilgan. Sahifani yangilang.") from None
    if replace is not True:
        raise MoneyRefused("Boshlang'ich qoldiq allaqachon kiritilgan. Almashtirish uchun buni aniq tanlang.")
    reason = " ".join(str(reason or "").split())[:300]
    if not reason:
        raise MoneyRefused("Nega almashtirilayotganini yozing.")
    before = {k: v for k, v in opening_row(row).items() if k != "replaced"}
    row.replaced = [*row.replaced, {**before, "replaced_at": timezone.now().isoformat(), "replaced_by": _name(by), "reason": reason}]
    for field, value in values.items():
        setattr(row, field, value)
    row.on_day, row.entered_by, row.entered_at = on_day, by, timezone.now()
    row.save()
    return row

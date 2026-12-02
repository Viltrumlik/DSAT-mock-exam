"""lc-up's Moliya pages kept here (part 3 of leaving lc-up; plan moliya/PLAN.md, approved 2026-12-02): salaries, bonuses
and fines, extra income with its products, fixed expenses, the kassa's transfers and the debtors' notes.

The same shape as ``billing.expenses``: a row is written once from a form (``request_id``: a double click or a retry
is one row), never edited and never deleted; a wrong one is voided with a reason and waits in the archive. A listing
is the rows a filter picks, newest first, and what they add up to. Refusals are Uzbek, for the console.
"""

from __future__ import annotations

import calendar
import uuid
from datetime import date

from django.db import IntegrityError, transaction
from django.db.models import Count, Sum
from django.utils import timezone

from .expenses import MAX_ROWS, ExpenseRefused, _name, add_expense, staff
from .ledger import MAX_AMOUNT, som
from .models import (
    Account,
    AdjustmentKind,
    CashTransfer,
    DebtorNote,
    Expense,
    ExpenseCategory,
    ExtraIncome,
    FixedExpense,
    MoneySource,
    PaymentMethod,
    Product,
    ProductType,
    SalaryPayment,
    StaffAdjustment,
    TransferKind,
)


class MoneyRefused(ValueError):
    """Why this row cannot be written, in words for the person entering it (Uzbek, as the console reads)."""


# ── shared checks ──────────────────────────────────────────────────────────────────────────────────────────


def clean_request_id(raw) -> uuid.UUID:
    try:
        return uuid.UUID(str(raw))
    except ValueError:
        raise MoneyRefused("Bu shakl eskirgan. Sahifani yangilang.") from None


def clean_day(day, today: date) -> date:
    if not isinstance(day, date):
        raise MoneyRefused("Sana noto'g'ri.")
    if day > today:
        raise MoneyRefused("Bu sana hali kelmagan.")
    return day


def clean_amount(amount) -> int:
    if type(amount) is not int or amount <= 0:
        raise MoneyRefused("Summa noldan katta butun so'm bo'lishi kerak.")
    if amount > MAX_AMOUNT:
        raise MoneyRefused(f"Summa juda katta: bir martada ko'pi bilan {som(MAX_AMOUNT)}.")
    return amount


def clean_method(method) -> str:
    if method not in PaymentMethod.values:
        raise MoneyRefused("To'lov usulini tanlang.")
    return method


def clean_source(source) -> str:
    source = source or MoneySource.KASSA
    if source not in MoneySource.values:
        raise MoneyRefused("Pul qayerdan olinganini tanlang: kassa yoki hisob.")
    return source


def clean_text(text, *, limit: int = 300, missing: str | None = None) -> str:
    text = " ".join(str(text or "").split())[:limit]
    if missing and not text:
        raise MoneyRefused(missing)
    return text


def pick_staff(staff_id, missing: str):
    person = staff().filter(pk=staff_id).first() if str(staff_id or "").isdigit() else None
    if person is None:
        raise MoneyRefused(missing)
    return person


def _create_once(model, request_id: uuid.UUID, **fields):
    """``(row, created)``: the row this form already wrote, else a new one."""
    existing = model.objects.filter(request_id=request_id).first()
    if existing:
        return existing, False
    try:
        with transaction.atomic():
            return model.objects.create(request_id=request_id, **fields), True
    except IntegrityError:  # the same form, a moment earlier, from another tab
        return model.objects.get(request_id=request_id), False


def void_row(row, reason, *, by, already: str = "Bu yozuv allaqachon bekor qilingan."):
    """Stop a row counting; it stays, in the archive, with who voided it and why."""
    reason = clean_text(reason, missing="Yozuv nega bekor qilinayotganini yozing.")
    with transaction.atomic():
        row = type(row).objects.select_for_update().get(pk=row.pk)
        if row.voided_at:
            raise MoneyRefused(already)
        row.voided_at, row.voided_by, row.void_reason = timezone.now(), by, reason
        row.save(update_fields=["voided_at", "voided_by", "void_reason"])
    return row


def _voided(row) -> dict:
    return {
        "created_at": row.created_at.isoformat(),
        "voided_at": row.voided_at.isoformat() if row.voided_at else None,
        "voided_by": _name(row.voided_by),
        "void_reason": row.void_reason,
    }


def in_range(model, *, start: date, end: date, archived: bool = False):
    return model.objects.filter(day__range=(start, end), voided_at__isnull=not archived)


def _listing(rows, to_row, related=("created_by", "voided_by")) -> dict:
    total = rows.aggregate(total=Sum("amount"))["total"] or 0
    picked = list(rows.select_related(*related).order_by("-day", "-id")[: MAX_ROWS + 1])
    return {
        "rows": [to_row(r) for r in picked[:MAX_ROWS]],
        "count": rows.count(),
        "truncated": len(picked) > MAX_ROWS,
        "total": total,
    }


def _by_method(rows) -> list[dict]:
    totals = dict(rows.values_list("method").annotate(t=Sum("amount")))
    return [{"method": m, "total": totals.get(m, 0)} for m in PaymentMethod.values]


def month_bounds(month: str) -> tuple[date, date]:
    year, number = int(month[:4]), int(month[5:7])
    return date(year, number, 1), date(year, number, calendar.monthrange(year, number)[1])


def staff_label(user, stored_name: str) -> dict:
    return {"id": user.pk if user else None, "name": stored_name or _name(user)}


# ── salaries (lc-up's "Ish haqi") ──────────────────────────────────────────────────────────────────────────


def add_salary(*, staff_id, day, amount, method, source, note, request_id, by, today) -> tuple[SalaryPayment, bool]:
    request_id = clean_request_id(request_id)
    if (found := SalaryPayment.objects.filter(request_id=request_id).first()) is not None:
        return found, False
    person = pick_staff(staff_id, "Kimga to'langanini tanlang.")
    return _create_once(
        SalaryPayment, request_id, staff=person, staff_name=_name(person)[:200], day=clean_day(day, today),
        amount=clean_amount(amount), method=clean_method(method), source=clean_source(source),
        note=clean_text(note), created_by=by, created_by_name=_name(by)[:200],
    )


def salaries(*, start, end, staff_id=None, staff_name="", method="", created_by_id=None, archived=False):
    rows = in_range(SalaryPayment, start=start, end=end, archived=archived)
    if staff_id:
        rows = rows.filter(staff_id=staff_id)
    if staff_name:
        rows = rows.filter(staff_name__iexact=staff_name)
    if method:
        rows = rows.filter(method=method)
    if created_by_id:
        rows = rows.filter(created_by_id=created_by_id)
    return rows


def salary_row(s: SalaryPayment) -> dict:
    return {
        "id": s.pk, "day": s.day.isoformat(), "amount": s.amount, "method": s.method, "source": s.source,
        "source_label": MoneySource(s.source).label, "staff": staff_label(s.staff, s.staff_name), "note": s.note,
        "created_by": s.created_by_name or _name(s.created_by), **_voided(s),
    }


def salary_listing(rows) -> dict:
    return {**_listing(rows, salary_row, ("staff", "created_by", "voided_by")), "by_method": _by_method(rows)}


def salary_report(month: str) -> dict:
    """Per member of staff, the month's salaries paid, bonuses and fines (lc-up's "Ish haqi hisoboti"). A row is a
    staff account, or a name lc-up wrote that matched none."""
    start, end = month_bounds(month)
    people: dict = {}

    def slot(staff_id, name):
        key = ("id", staff_id) if staff_id else ("name", name.casefold())
        return people.setdefault(key, {
            "staff": {"id": staff_id, "name": name}, "paid": 0, "payments": 0, "bonus": 0, "jarima": 0,
        })

    paid = in_range(SalaryPayment, start=start, end=end).values("staff_id", "staff_name")
    for r in paid.annotate(total=Sum("amount"), n=Count("id")).order_by():
        entry = slot(r["staff_id"], r["staff_name"])
        entry["paid"] += r["total"]
        entry["payments"] += r["n"]
    adjusted = in_range(StaffAdjustment, start=start, end=end).values("staff_id", "staff_name", "kind")
    for r in adjusted.annotate(total=Sum("amount")).order_by():
        slot(r["staff_id"], r["staff_name"])[r["kind"]] += r["total"]
    rows = sorted(people.values(), key=lambda r: (-r["paid"], r["staff"]["name"].casefold()))
    return {
        "month": month,
        "rows": rows,
        "total": {k: sum(r[k] for r in rows) for k in ("paid", "bonus", "jarima")},
    }


# ── bonuses and fines (lc-up's "Bonus va jarima") ──────────────────────────────────────────────────────────


def add_adjustment(*, staff_id, kind, day, amount, reason, request_id, by, today) -> tuple[StaffAdjustment, bool]:
    request_id = clean_request_id(request_id)
    if (found := StaffAdjustment.objects.filter(request_id=request_id).first()) is not None:
        return found, False
    if kind not in AdjustmentKind.values:
        raise MoneyRefused("Bonus yoki jarimani tanlang.")
    person = pick_staff(staff_id, "Xodimni tanlang.")
    return _create_once(
        StaffAdjustment, request_id, staff=person, staff_name=_name(person)[:200], kind=kind,
        day=clean_day(day, today), amount=clean_amount(amount),
        reason=clean_text(reason, missing="Sababini yozing."), created_by=by,
    )


def adjustments(*, start, end, staff_id=None, kind="", archived=False):
    rows = in_range(StaffAdjustment, start=start, end=end, archived=archived)
    if staff_id:
        rows = rows.filter(staff_id=staff_id)
    if kind:
        rows = rows.filter(kind=kind)
    return rows


def adjustment_row(a: StaffAdjustment) -> dict:
    return {
        "id": a.pk, "day": a.day.isoformat(), "amount": a.amount, "kind": a.kind,
        "kind_label": AdjustmentKind(a.kind).label, "staff": staff_label(a.staff, a.staff_name), "reason": a.reason,
        "created_by": _name(a.created_by), **_voided(a),
    }


def adjustment_listing(rows) -> dict:
    totals = dict(rows.values_list("kind").annotate(t=Sum("amount")))
    return {
        **_listing(rows, adjustment_row, ("staff", "created_by", "voided_by")),
        "bonus": totals.get(AdjustmentKind.BONUS, 0),
        "jarima": totals.get(AdjustmentKind.FINE, 0),
    }


# ── product types and products ─────────────────────────────────────────────────────────────────────────────


def _clean_name(name, limit: int) -> str:
    name = clean_text(name, limit=10_000, missing="Nom bering.")
    if len(name) > limit:
        raise MoneyRefused(f"Nom {limit} belgidan oshmasin.")
    return name


def _set_retired(row, retired) -> None:
    if retired is not None:
        if not isinstance(retired, bool):
            raise MoneyRefused("retired faqat true yoki false bo'ladi.")
        row.retired_at = (row.retired_at or timezone.now()) if retired else None


def add_product_type(name) -> ProductType:
    name = _clean_name(name, 80)
    if ProductType.objects.filter(name__iexact=name).exists():
        raise MoneyRefused(f'"{name}" nomli tur allaqachon bor.')
    return ProductType.objects.create(name=name)


def change_product_type(ptype: ProductType, *, name=None, retired=None) -> ProductType:
    if name is not None:
        name = _clean_name(name, 80)
        if ProductType.objects.filter(name__iexact=name).exclude(pk=ptype.pk).exists():
            raise MoneyRefused(f'"{name}" nomli tur allaqachon bor.')
        ptype.name = name
    _set_retired(ptype, retired)
    ptype.save()
    return ptype


def product_types() -> list[dict]:
    used = dict(Product.objects.values_list("type_id").annotate(n=Count("id")))
    return [
        {"id": t.pk, "name": t.name, "retired": t.retired_at is not None, "products": used.get(t.pk, 0)}
        for t in sorted(ProductType.objects.all(), key=lambda t: (t.retired_at is not None, t.name.casefold()))
    ]


def _product_type(type_id) -> ProductType:
    ptype = ProductType.objects.filter(pk=type_id).first() if str(type_id or "").isdigit() else None
    if ptype is None:
        raise MoneyRefused("Mahsulot turini tanlang.")
    return ptype


def _price(price) -> int:
    if type(price) is not int or price < 0 or price > MAX_AMOUNT:
        raise MoneyRefused("Narx butun so'm bo'lishi kerak.")
    return price


def add_product(*, type_id, name, price) -> Product:
    ptype = _product_type(type_id)
    if ptype.retired_at:
        raise MoneyRefused(f'"{ptype.name}" turi endi ishlatilmaydi.')
    return Product.objects.create(type=ptype, name=_clean_name(name, 120), price=_price(price))


def change_product(product: Product, *, name=None, price=None, type_id=None, retired=None) -> Product:
    if name is not None:
        product.name = _clean_name(name, 120)
    if price is not None:
        product.price = _price(price)
    if type_id is not None:
        product.type = _product_type(type_id)
    _set_retired(product, retired)
    product.save()
    return product


def product_row(p: Product, sold: int = 0) -> dict:
    return {
        "id": p.pk, "name": p.name, "price": p.price, "type": {"id": p.type_id, "name": p.type.name},
        "retired": p.retired_at is not None, "sold": sold,
    }


def products(type_id=None) -> list[dict]:
    rows = Product.objects.select_related("type")
    if type_id:
        rows = rows.filter(type_id=type_id)
    sold = dict(ExtraIncome.objects.filter(voided_at__isnull=True).values_list("product_id").annotate(n=Count("id")))
    return [
        product_row(p, sold.get(p.pk, 0))
        for p in sorted(rows, key=lambda p: (p.retired_at is not None, p.name.casefold()))
    ]


# ── extra income (lc-up's "Qo'shimcha daromadlar") ─────────────────────────────────────────────────────────


def add_income(*, product_id, buyer_name, day, amount, method, note, request_id, by, today) -> tuple[ExtraIncome, bool]:
    request_id = clean_request_id(request_id)
    if (found := ExtraIncome.objects.filter(request_id=request_id).first()) is not None:
        return found, False
    product = None
    if product_id not in (None, ""):
        product = Product.objects.filter(pk=product_id).first() if str(product_id).isdigit() else None
        if product is None:
            raise MoneyRefused("Mahsulotni tanlang.")
        if product.retired_at:
            raise MoneyRefused(f'"{product.name}" endi sotilmaydi.')
    note = clean_text(note)
    if product is None and not note:
        raise MoneyRefused("Mahsulotni tanlang yoki nima uchun ekanini yozing.")
    return _create_once(
        ExtraIncome, request_id, product=product, buyer_name=clean_text(buyer_name, limit=200),
        day=clean_day(day, today), amount=clean_amount(amount), method=clean_method(method), note=note, created_by=by,
    )


def incomes(*, start, end, method="", buyer="", product_id=None, type_id=None, archived=False):
    rows = in_range(ExtraIncome, start=start, end=end, archived=archived)
    if method:
        rows = rows.filter(method=method)
    if buyer:
        rows = rows.filter(buyer_name__icontains=buyer)
    if product_id:
        rows = rows.filter(product_id=product_id)
    if type_id:
        rows = rows.filter(product__type_id=type_id)
    return rows


def income_row(i: ExtraIncome) -> dict:
    return {
        "id": i.pk, "day": i.day.isoformat(), "amount": i.amount, "method": i.method,
        "product": {"id": i.product_id, "name": i.product.name, "type": i.product.type.name} if i.product_id else None,
        "buyer_name": i.buyer_name, "note": i.note, "created_by": _name(i.created_by), **_voided(i),
    }


def income_listing(rows) -> dict:
    return {**_listing(rows, income_row, ("product__type", "created_by", "voided_by")), "by_method": _by_method(rows)}


# ── fixed expenses (lc-up's "O'zgarmas") ───────────────────────────────────────────────────────────────────


def _category(category_id) -> ExpenseCategory:
    category = ExpenseCategory.objects.filter(pk=category_id).first() if str(category_id or "").isdigit() else None
    if category is None:
        raise MoneyRefused("Xarajat turini tanlang.")
    return category


def add_fixed(*, name, category_id, amount, by) -> FixedExpense:
    category = _category(category_id)
    if category.retired_at:
        raise MoneyRefused(f'"{category.name}" turi endi ishlatilmaydi. Boshqa turni tanlang.')
    return FixedExpense.objects.create(
        name=_clean_name(name, 120), category=category, amount=clean_amount(amount), created_by=by
    )


def change_fixed(fixed: FixedExpense, *, name=None, amount=None, category_id=None, retired=None) -> FixedExpense:
    """A new name, amount or category reads from now on; a month already paid keeps its own expense row."""
    if name is not None:
        fixed.name = _clean_name(name, 120)
    if amount is not None:
        fixed.amount = clean_amount(amount)
    if category_id is not None:
        fixed.category = _category(category_id)
    _set_retired(fixed, retired)
    fixed.save()
    return fixed


def _paid_in(fixed_ids, month: str) -> dict:
    start, end = month_bounds(month)
    rows = Expense.objects.filter(fixed_id__in=fixed_ids, voided_at__isnull=True, day__range=(start, end))
    return {e.fixed_id: e for e in rows.order_by("day", "id")}


def fixed_row(f: FixedExpense, paid: Expense | None) -> dict:
    return {
        "id": f.pk, "name": f.name, "amount": f.amount, "category": {"id": f.category_id, "name": f.category.name},
        "retired": f.retired_at is not None,
        "paid": {"expense_id": paid.pk, "day": paid.day.isoformat(), "amount": paid.amount, "method": paid.method,
                 "source": paid.source} if paid else None,
    }


def fixed_listing(month: str) -> dict:
    rows = sorted(FixedExpense.objects.select_related("category"), key=lambda f: (f.retired_at is not None, f.name.casefold()))
    paid = _paid_in([f.pk for f in rows], month)
    out = [fixed_row(f, paid.get(f.pk)) for f in rows]
    live = [r for r in out if not r["retired"]]
    return {
        "month": month,
        "rows": out,
        "total": sum(r["amount"] for r in live),
        "paid_total": sum(r["paid"]["amount"] for r in out if r["paid"]),
        "unpaid_count": sum(1 for r in live if not r["paid"]),
    }


def pay_fixed(fixed: FixedExpense, *, month: str, day, amount, method, source, spent_by_id, request_id, by,
              today) -> tuple[Expense, bool]:
    """This month's payment of a fixed expense: an ordinary expense row linked to it, at most one live one a month.
    The same form twice is one row; a second payment of the same month is refused."""
    request_id = clean_request_id(request_id)
    if (found := Expense.objects.filter(request_id=request_id).first()) is not None:
        return found, False
    start, end = month_bounds(month)
    if start > today:
        raise MoneyRefused("Bu oy hali kelmagan.")
    day = day or min(today, end)
    if not isinstance(day, date) or not (start <= day <= end):
        raise MoneyRefused("Sana tanlangan oy ichida bo'lishi kerak.")
    with transaction.atomic():
        fixed = FixedExpense.objects.select_for_update().select_related("category").get(pk=fixed.pk)
        if fixed.retired_at:
            raise MoneyRefused(f'"{fixed.name}" endi ishlatilmaydi.')
        if (paid := _paid_in([fixed.pk], month).get(fixed.pk)) is not None:
            raise MoneyRefused(f'"{fixed.name}" bu oy uchun allaqachon to\'langan ({paid.day.strftime("%d.%m.%Y")}).')
        try:
            expense, created = add_expense(
                day=day, amount=fixed.amount if amount in (None, "") else amount, category_id=fixed.category_id,
                method=method, spent_by_id=spent_by_id or (by.pk if by else None), reason=fixed.name,
                request_id=request_id, by=by, today=today, source=source,
            )
        except ExpenseRefused as refused:
            raise MoneyRefused(str(refused)) from None
        if created:
            expense.fixed = fixed
            expense.save(update_fields=["fixed"])
    return expense, created


# ── transfers (lc-up's "O'tkazmalar") ──────────────────────────────────────────────────────────────────────


def add_transfer(*, kind, day, amount, method, to_method, reason, request_id, by, today) -> tuple[CashTransfer, bool]:
    request_id = clean_request_id(request_id)
    if (found := CashTransfer.objects.filter(request_id=request_id).first()) is not None:
        return found, False
    if kind not in TransferKind.values:
        raise MoneyRefused("O'tkazma turini tanlang.")
    method = clean_method(method)
    if kind == TransferKind.CONVERT:
        if to_method not in PaymentMethod.values:
            raise MoneyRefused("Qaysi usulga o'tkazilayotganini tanlang.")
        if to_method == method:
            raise MoneyRefused("Konvert boshqa usulga bo'ladi.")
    else:
        to_method = ""
    return _create_once(
        CashTransfer, request_id, kind=kind, day=clean_day(day, today), amount=clean_amount(amount), method=method,
        to_method=to_method, staff=by, staff_name=_name(by)[:200], reason=clean_text(reason), created_by=by,
    )


def transfers(*, start, end, kind="", archived=False):
    rows = in_range(CashTransfer, start=start, end=end, archived=archived)
    if kind:
        rows = rows.filter(kind=kind)
    return rows


def transfer_row(t: CashTransfer) -> dict:
    return {
        "id": t.pk, "day": t.day.isoformat(), "amount": t.amount, "kind": t.kind, "kind_label": TransferKind(t.kind).label,
        "method": t.method, "to_method": t.to_method or None, "staff": staff_label(t.staff, t.staff_name),
        "reason": t.reason, "created_by": _name(t.created_by), **_voided(t),
    }


def transfer_listing(rows) -> dict:
    return _listing(rows, transfer_row, ("staff", "created_by", "voided_by"))


# ── the debtors' notes (lc-up's "Izoh" on Qarzdorlar) ──────────────────────────────────────────────────────


def set_debtor_note(account: Account, note, *, by) -> DebtorNote:
    note = clean_text(note, limit=500)
    row, _ = DebtorNote.objects.update_or_create(
        account=account, defaults={"note": note, "updated_by": by, "updated_at": timezone.now()}
    )
    return row


def debtor_notes(account_ids) -> dict[int, str]:
    return dict(
        DebtorNote.objects.filter(account_id__in=[i for i in account_ids if i]).exclude(note="").values_list("account_id", "note")
    )


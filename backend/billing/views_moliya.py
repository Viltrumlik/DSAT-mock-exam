"""lc-up's Moliya pages on /ops/finance (part 3 of leaving lc-up; plan moliya/PLAN.md, approved 2026-12-02): the kassa,
salaries, bonuses and fines, extra income, fixed expenses, discounts and the debtors' notes.

As on the Expenses tab (``views_expenses``): reading needs ``view_money``; writing needs ``manage_expenses`` (the
owner's and the accountant's). Money rows wait for the cutover (``conf.payments_open``), so nothing is kept twice while
lc-up still keeps it; the lists they are entered from (product types, products, fixed expenses) and a debtor's note
may be prepared before. The kassa's opening numbers are the owner's alone (``manage_staff``, which nobody else holds).
"""

from __future__ import annotations

import re
from datetime import date

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires, require
from access.services import authorize

from . import conf
from . import discounts as D
from . import expenses as X
from . import kassa as K
from . import moliya as M
from . import teacher_pay as TP
from .models import (
    Account,
    AdjustmentKind,
    CashTransfer,
    ExtraIncome,
    FixedExpense,
    MoneySource,
    PaymentMethod,
    Product,
    ProductType,
    SalaryPayment,
    Seat,
    SeatDiscount,
    StaffAdjustment,
    TransferKind,
)
from .views_expenses import END_BEFORE_START, NOT_A_DATE, _bad, _day, _id, _month

CLOSED = "lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi: bu yerda hali yozilmaydi."
NOT_A_MONTH = "Oy noto'g'ri: YYYY-MM ko'rinishida bo'lsin."
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _closed() -> Response:
    return Response({"detail": CLOSED}, status=status.HTTP_403_FORBIDDEN)


def _flag(raw) -> bool:
    return str(raw or "").strip().lower() in {"1", "true", "yes"}


def _text(raw) -> str:
    return str(raw or "").strip()


def _period(params) -> tuple[date, date] | Response:
    first, last = _month(timezone.localdate())
    start, end = _day(params.get("from"), first), _day(params.get("to"), last)
    if start is None or end is None:
        return _bad(NOT_A_DATE)
    if end < start:
        return _bad(END_BEFORE_START)
    return start, end


def _month_param(raw) -> str | None:
    if raw in (None, ""):
        today = timezone.localdate()
        return f"{today.year:04d}-{today.month:02d}"
    raw = str(raw).strip()
    return raw if MONTH_RE.match(raw) else None


def _created(row: dict, created: bool) -> Response:
    return Response(row, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class _MoneyView(APIView):
    """Reading with ``view_money``; writing with ``manage_expenses``, and money rows only after the cutover."""

    permission_classes = [Requires(C.PERM_VIEW_MONEY, C.PERM_MANAGE_EXPENSES)]

    def read(self, request) -> None:
        require(request.user, C.PERM_VIEW_MONEY)

    def write(self, request, *, gated: bool = True) -> Response | None:
        require(request.user, C.PERM_MANAGE_EXPENSES)
        return _closed() if gated and not conf.payments_open() else None


class _ListView(_MoneyView):
    """A dated list (``GET ?from=&to=&archived=1&…``, this month by default) and ``POST`` one row."""

    def get(self, request):
        self.read(request)
        period = _period(request.query_params)
        if isinstance(period, Response):
            return period
        start, end = period
        archived = _flag(request.query_params.get("archived"))
        body = self.listing(self.rows(request.query_params, start=start, end=end, archived=archived))
        return Response({"from": start.isoformat(), "to": end.isoformat(), "archived": archived, **body})

    def post(self, request):
        if (refused := self.write(request)) is not None:
            return refused
        data, today = request.data, timezone.localdate()
        try:
            row, created = self.create(data, by=request.user, today=today, day=_day(data.get("day"), today))
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return _created(self.to_row(row), created)


class _VoidView(_MoneyView):
    """``POST …/<id>/void/ {reason}``: the row stays, in the archive, with who voided it and why."""

    model = None
    to_row = None
    already = "Bu yozuv allaqachon bekor qilingan."

    def post(self, request, pk: int):
        if (refused := self.write(request)) is not None:
            return refused
        row = get_object_or_404(self.model, pk=pk)
        try:
            row = M.void_row(row, request.data.get("reason"), by=request.user, already=self.already)
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response(type(self).to_row(row))


# ── meta ────────────────────────────────────────────────────────────────────────────────────────────────────


class MoliyaMetaView(_MoneyView):
    """What the Moliya pages' forms and filters offer, and what this person may do."""

    def get(self, request):
        self.read(request)
        return Response({
            "staff": X.staff_choices(),
            "methods": [{"value": v, "label": v, "key": K.METHOD_KEYS[v]} for v in PaymentMethod.values],
            "sources": [{"value": v, "label": label} for v, label in MoneySource.choices],
            "transfer_kinds": [{"value": v, "label": label} for v, label in TransferKind.choices],
            "adjustment_kinds": [{"value": v, "label": label} for v, label in AdjustmentKind.choices],
            "categories": X.categories(),
            "product_types": M.product_types(),
            "products": M.products(),
            "salary_staff_names": sorted(
                set(SalaryPayment.objects.filter(staff__isnull=True).values_list("staff_name", flat=True)), key=str.casefold
            ),
            "can_manage": authorize(request.user, C.PERM_MANAGE_EXPENSES),
            "can_set_opening": authorize(request.user, C.PERM_MANAGE_STAFF),
            "open": conf.payments_open(),
            "me": request.user.pk,
        })


# ── kassa ───────────────────────────────────────────────────────────────────────────────────────────────────


class KassaView(_MoneyView):
    """``GET …/kassa/?from=&to=&kind=``: the opening, each method's kassa and hisob at the end of the period (today at
    the latest), the period's Kirim and Chiqim by method, and its transfers."""

    def get(self, request):
        self.read(request)
        period = _period(request.query_params)
        if isinstance(period, Response):
            return period
        start, end = period
        as_of = min(end, timezone.localdate())
        kind = _text(request.query_params.get("kind"))
        if kind and kind not in TransferKind.values:
            return _bad("O'tkazma turi noto'g'ri.")
        return Response({
            "from": start.isoformat(), "to": end.isoformat(), "as_of": as_of.isoformat(),
            "opening": K.opening_row(K.opening()),
            "balances": K.balances(as_of),
            "kirim": K.kirim(start, end),
            "chiqim": K.chiqim(start, end),
            "transfers": M.transfer_listing(M.transfers(start=start, end=end, kind=kind)),
        })


class KassaOpeningView(_MoneyView):
    """``GET`` the opening; ``POST {on_day, kassa: {cash, card, bank}, hisob: {…}, replace?, reason?}`` — the owner's
    alone, once; a second time only with ``replace: true`` and a reason."""

    permission_classes = [Requires(C.PERM_VIEW_MONEY, C.PERM_MANAGE_STAFF)]

    def get(self, request):
        self.read(request)
        return Response({"opening": K.opening_row(K.opening())})

    def post(self, request):
        require(request.user, C.PERM_MANAGE_STAFF)
        if not conf.payments_open():
            return _closed()
        data, today = request.data, timezone.localdate()
        try:
            row = K.set_opening(
                on_day=_day(data.get("on_day"), today), kassa=data.get("kassa") or {}, hisob=data.get("hisob") or {},
                replace=data.get("replace") is True, reason=data.get("reason"), by=request.user, today=today,
            )
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response({"opening": K.opening_row(row)}, status=status.HTTP_201_CREATED)


class TransferListView(_ListView):
    """``GET …/transfers/?from=&to=&kind=&archived=1``; ``POST {kind, day, amount, method, to_method?, reason,
    request_id}``."""

    to_row = staticmethod(M.transfer_row)
    listing = staticmethod(M.transfer_listing)

    def rows(self, params, **period):
        return M.transfers(kind=_text(params.get("kind")), **period)

    def create(self, data, *, by, today, day):
        return M.add_transfer(
            kind=_text(data.get("kind")), day=day, amount=data.get("amount"), method=_text(data.get("method")),
            to_method=_text(data.get("to_method")), reason=data.get("reason"), request_id=data.get("request_id"),
            by=by, today=today,
        )


class TransferVoidView(_VoidView):
    model, to_row = CashTransfer, staticmethod(M.transfer_row)
    already = "Bu o'tkazma allaqachon bekor qilingan."


# ── salaries, bonuses and fines ─────────────────────────────────────────────────────────────────────────────


class SalaryListView(_ListView):
    """``GET …/salaries/?from=&to=&staff=&staff_name=&method=&created_by=&archived=1``; ``POST {staff, day, amount,
    method, source, note, request_id}``."""

    to_row = staticmethod(M.salary_row)
    listing = staticmethod(M.salary_listing)

    def rows(self, params, **period):
        return M.salaries(
            staff_id=_id(params.get("staff")), staff_name=_text(params.get("staff_name")),
            method=_text(params.get("method")), created_by_id=_id(params.get("created_by")), **period,
        )

    def create(self, data, *, by, today, day):
        return M.add_salary(
            staff_id=data.get("staff"), day=day, amount=data.get("amount"), method=_text(data.get("method")),
            source=_text(data.get("source")), note=data.get("note"), request_id=data.get("request_id"), by=by,
            today=today,
        )


class SalaryVoidView(_VoidView):
    model, to_row = SalaryPayment, staticmethod(M.salary_row)
    already = "Bu ish haqi allaqachon bekor qilingan."


class SalaryReportView(_MoneyView):
    """``GET …/salaries/report/?month=YYYY-MM`` (this month by default): per member of staff, paid, bonus, jarima."""

    def get(self, request):
        self.read(request)
        month = _month_param(request.query_params.get("month"))
        if month is None:
            return _bad(NOT_A_MONTH)
        return Response(M.salary_report(month))


class TeacherPayView(_MoneyView):
    """``GET …/teacher-pay/?month=YYYY-MM`` (this month by default): each teacher's share of what their students were
    charged (``teacher_pay``), with the month's bonuses and fines."""

    def get(self, request):
        self.read(request)
        month = _month_param(request.query_params.get("month"))
        if month is None:
            return _bad(NOT_A_MONTH)
        return Response(TP.month_report(month))


class TeacherPayRateView(_MoneyView):
    """``GET …/teacher-pay/rates/?teacher=`` the teacher's rates, newest first; ``POST {teacher, percent, since}`` a
    teacher's percent from a month on. A rule, not money moving: open before the cutover too."""

    def get(self, request):
        self.read(request)
        teacher = _id(request.query_params.get("teacher"))
        if not teacher:
            return _bad("O'qituvchini tanlang.")
        return Response({"teacher": teacher, "default_percent": TP._percent_text(TP.DEFAULT_PERCENT), "rows": TP.rate_history(teacher)})

    def post(self, request):
        if (refused := self.write(request, gated=False)) is not None:
            return refused
        data = request.data
        try:
            rate = TP.set_rate(teacher_id=data.get("teacher"), percent=data.get("percent"), since=data.get("since"), by=request.user)
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response(TP.rate_row(rate))


class AdjustmentListView(_ListView):
    """``GET …/adjustments/?from=&to=&staff=&kind=&archived=1``; ``POST {staff, kind, day, amount, reason,
    request_id}``."""

    to_row = staticmethod(M.adjustment_row)
    listing = staticmethod(M.adjustment_listing)

    def rows(self, params, **period):
        return M.adjustments(staff_id=_id(params.get("staff")), kind=_text(params.get("kind")), **period)

    def create(self, data, *, by, today, day):
        return M.add_adjustment(
            staff_id=data.get("staff"), kind=_text(data.get("kind")), day=day, amount=data.get("amount"),
            reason=data.get("reason"), request_id=data.get("request_id"), by=by, today=today,
        )


class AdjustmentVoidView(_VoidView):
    model, to_row = StaffAdjustment, staticmethod(M.adjustment_row)


# ── extra income ────────────────────────────────────────────────────────────────────────────────────────────


class ProductTypeListView(_MoneyView):
    """``GET …/product-types/``; ``POST {name}``."""

    def get(self, request):
        self.read(request)
        return Response({"rows": M.product_types()})

    def post(self, request):
        self.write(request, gated=False)
        try:
            ptype = M.add_product_type(request.data.get("name"))
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response({"id": ptype.pk, "name": ptype.name, "retired": False, "products": 0}, status=status.HTTP_201_CREATED)


class ProductTypeDetailView(_MoneyView):
    """``PATCH …/product-types/<id>/ {name?, retired?}``: renamed, retired or back in use; never deleted."""

    def patch(self, request, pk: int):
        self.write(request, gated=False)
        ptype = get_object_or_404(ProductType, pk=pk)
        try:
            ptype = M.change_product_type(ptype, name=request.data.get("name"), retired=request.data.get("retired"))
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response({
            "id": ptype.pk, "name": ptype.name, "retired": ptype.retired_at is not None, "products": ptype.products.count(),
        })


class ProductListView(_MoneyView):
    """``GET …/products/?type=``; ``POST {type, name, price}``."""

    def get(self, request):
        self.read(request)
        return Response({"rows": M.products(_id(request.query_params.get("type")))})

    def post(self, request):
        self.write(request, gated=False)
        data = request.data
        try:
            product = M.add_product(type_id=data.get("type"), name=data.get("name"), price=data.get("price", 0))
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response(M.product_row(product), status=status.HTTP_201_CREATED)


class ProductDetailView(_MoneyView):
    """``PATCH …/products/<id>/ {name?, price?, type?, retired?}``."""

    def patch(self, request, pk: int):
        self.write(request, gated=False)
        product = get_object_or_404(Product.objects.select_related("type"), pk=pk)
        data = request.data
        try:
            product = M.change_product(
                product, name=data.get("name"), price=data.get("price"), type_id=data.get("type"),
                retired=data.get("retired"),
            )
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response(M.product_row(product, product.incomes.filter(voided_at__isnull=True).count()))


class IncomeListView(_ListView):
    """``GET …/incomes/?from=&to=&method=&buyer=&product=&type=&archived=1``; ``POST {product?, buyer_name, day,
    amount, method, note, request_id}``."""

    to_row = staticmethod(M.income_row)
    listing = staticmethod(M.income_listing)

    def rows(self, params, **period):
        return M.incomes(
            method=_text(params.get("method")), buyer=_text(params.get("buyer")), product_id=_id(params.get("product")),
            type_id=_id(params.get("type")), **period,
        )

    def create(self, data, *, by, today, day):
        return M.add_income(
            product_id=data.get("product"), buyer_name=data.get("buyer_name"), day=day, amount=data.get("amount"),
            method=_text(data.get("method")), note=data.get("note"), request_id=data.get("request_id"), by=by,
            today=today,
        )


class IncomeVoidView(_VoidView):
    model, to_row = ExtraIncome, staticmethod(M.income_row)
    already = "Bu daromad allaqachon bekor qilingan."


# ── fixed expenses ──────────────────────────────────────────────────────────────────────────────────────────


class FixedListView(_MoneyView):
    """``GET …/fixed-expenses/?month=YYYY-MM`` (each with whether it is paid that month); ``POST {name, category,
    amount}``."""

    def get(self, request):
        self.read(request)
        month = _month_param(request.query_params.get("month"))
        if month is None:
            return _bad(NOT_A_MONTH)
        return Response(M.fixed_listing(month))

    def post(self, request):
        self.write(request, gated=False)
        data = request.data
        try:
            fixed = M.add_fixed(name=data.get("name"), category_id=data.get("category"), amount=data.get("amount"), by=request.user)
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response(M.fixed_row(fixed, None), status=status.HTTP_201_CREATED)


class FixedDetailView(_MoneyView):
    """``PATCH …/fixed-expenses/<id>/ {name?, amount?, category?, retired?}``: never deleted."""

    def patch(self, request, pk: int):
        self.write(request, gated=False)
        fixed = get_object_or_404(FixedExpense.objects.select_related("category"), pk=pk)
        data = request.data
        try:
            fixed = M.change_fixed(
                fixed, name=data.get("name"), amount=data.get("amount"), category_id=data.get("category"),
                retired=data.get("retired"),
            )
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        return Response(M.fixed_row(fixed, None))


class FixedPayView(_MoneyView):
    """``POST …/fixed-expenses/<id>/pay/ {month, day?, amount?, method, source?, spent_by?, request_id}``: an ordinary
    expense for that month, at most one live one a month."""

    def post(self, request, pk: int):
        if (refused := self.write(request)) is not None:
            return refused
        fixed = get_object_or_404(FixedExpense, pk=pk)
        data, today = request.data, timezone.localdate()
        month = _month_param(data.get("month"))
        if month is None:
            return _bad(NOT_A_MONTH)
        day = _day(data.get("day"), None) if data.get("day") not in (None, "") else None
        if data.get("day") not in (None, "") and day is None:
            return _bad(NOT_A_DATE)
        try:
            expense, created = M.pay_fixed(
                fixed, month=month, day=day, amount=data.get("amount"), method=_text(data.get("method")),
                source=_text(data.get("source")), spent_by_id=data.get("spent_by"), request_id=data.get("request_id"),
                by=request.user, today=today,
            )
        except M.MoneyRefused as refused:
            return _bad(str(refused))
        expense = type(expense).objects.select_related("category", "spent_by", "created_by", "voided_by").get(pk=expense.pk)
        return _created(X.row(expense), created)


# ── discounts and the debtors' notes ────────────────────────────────────────────────────────────────────────


class DiscountListView(_MoneyView):
    """``GET …/discounts/?account=&seat=`` (one of them); ``POST {seat, amount | percent, reason, starts, ends,
    teacher_share, request_id}``."""

    def get(self, request):
        self.read(request)
        account_id, seat_id = _id(request.query_params.get("account")), _id(request.query_params.get("seat"))
        if not account_id and not seat_id:
            return _bad("Talaba yoki guruhni tanlang.")
        rows = SeatDiscount.objects.select_related("seat__classroom", "created_by", "cancelled_by")
        rows = rows.filter(seat_id=seat_id) if seat_id else rows.filter(seat__account_id=account_id)
        today = timezone.localdate()
        return Response({"rows": [D.row(d, today=today) for d in rows.order_by("-starts", "-id")]})

    def post(self, request):
        if (refused := self.write(request)) is not None:
            return refused
        data, today = request.data, timezone.localdate()
        seat = Seat.objects.filter(pk=_id(data.get("seat"))).first() if _id(data.get("seat")) else None
        if seat is None:
            return _bad("Guruhni tanlang.")
        starts, ends = _day(data.get("starts"), None), _day(data.get("ends"), None)
        try:
            discount, created = D.give(
                seat, amount=data.get("amount"), percent=data.get("percent"), reason=data.get("reason"),
                starts=starts, ends=ends, teacher_share=data.get("teacher_share", False),
                request_id=data.get("request_id"), by=request.user, today=today,
            )
        except D.DiscountRefused as refused:
            return _bad(str(refused))
        return _created(D.row(discount, today=today), created)


class DiscountCancelView(_MoneyView):
    """``POST …/discounts/<id>/cancel/ {reason}``: it stops applying; it stays, with who and why."""

    def post(self, request, pk: int):
        if (refused := self.write(request)) is not None:
            return refused
        discount = get_object_or_404(SeatDiscount.objects.select_related("seat"), pk=pk)
        today = timezone.localdate()
        try:
            discount = D.cancel(discount, request.data.get("reason"), by=request.user, today=today)
        except D.DiscountRefused as refused:
            return _bad(str(refused))
        return Response(D.row(discount, today=today))


class DebtorNoteView(_MoneyView):
    """``POST …/accounts/<id>/note/ {note}``: the debtor's note (lc-up's "Izoh"); empty clears it. Open before the
    cutover: it moves no money."""

    def post(self, request, pk: int):
        self.write(request, gated=False)
        account = get_object_or_404(Account, pk=pk)
        row = M.set_debtor_note(account, request.data.get("note"), by=request.user)
        return Response({"account_id": account.pk, "note": row.note, "updated_at": row.updated_at.isoformat()})

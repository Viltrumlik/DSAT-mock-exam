"""The ledger on /ops/finance. Read-only until the cutover: lc-up stays the master. Each view names the CRM
permission it needs (plan 2026-11-12-crm-roles)."""

import uuid
from datetime import timedelta

from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires, require

from . import conf, ledger
from .models import Account, BillingRun, BillingState, Entry, EntryKind, Seat, SeatState

#: How many runs with something wrong the summary shows.
PROBLEMS_SHOWN = 5
ENTERABLE_KINDS = {EntryKind.PAYMENT.value, EntryKind.REFUND.value, EntryKind.ADJUST.value}


def _iso(value):
    return value.isoformat() if value else None


def _rules() -> dict:
    """How the ledger charges, for the console's words (owner, 2026-11-22: pay per lesson)."""
    return {
        "mode": conf.default_rule(),
        "lessons_per_month": conf.lessons_per_month(),
        "min_topup": conf.min_topup(),
    }


#: What a row is called on the console, in lc-up's words (console-uz, 2026-12-02). Here, not in ``EntryKind``'s
#: choice labels, which a migration records.
KIND_LABEL = {
    EntryKind.OPENING.value: "Boshlang'ich balans",
    EntryKind.CHARGE.value: "Yechib olish",
    EntryKind.CREDIT.value: "Qaytarilgan darslar",
    EntryKind.PAYMENT.value: "To'lov",
    EntryKind.REFUND.value: "Qaytarish",
    EntryKind.ADJUST.value: "Tuzatish",
}


def _row_label(entry) -> str:
    if entry.key.startswith(ledger.LESSON_KEY):
        return "Dars"
    if entry.key.startswith(ledger.MOVED_KEY):
        return "Dars (ko'chirilgan)"
    if entry.key.startswith(ledger.FIRST_KEY):
        return "Birinchi oy"
    return KIND_LABEL.get(entry.kind) or entry.get_kind_display()


def _after_money(account) -> None:
    """Paying per lesson, a payment lifts a debt freeze at once, and a payment taken back can bring it back."""
    if conf.lesson_billing() and conf.ledger_is_ours():
        ledger.apply_debt_freeze(account)


def _current_account_ids() -> set[int]:
    """Accounts with at least one seat not left. Read from the seats: ``Account.exclude(seats__state=LEFT)`` would
    drop an account holding ANY left seat, so a student who moved groups (old seat left, new one open) was former."""
    return set(Seat.objects.exclude(state=SeatState.LEFT).values_list("account_id", flat=True))


class SummaryView(APIView):
    permission_classes = [Requires(C.PERM_VIEW_MONEY)]

    def get(self, request):
        state = BillingState.get()
        accounts = Account.objects.count()
        latest = BillingRun.objects.filter(kind=BillingRun.Kind.COMPARE).first()
        problems = BillingRun.objects.exclude(errors=[], alerts=[])[:PROBLEMS_SHOWN]
        return Response({
            "rules": _rules(),
            "enabled": conf.shadow_enabled(),
            "ledger_is_ours": conf.ledger_is_ours(),
            "opened_at": _iso(state.opened_at),
            "last_tick_at": _iso(state.last_tick_at),
            "accounts": accounts,
            "former": accounts - len(_current_account_ids()),
            "comparison": latest and {
                "day": _iso(latest.day),
                "ok": latest.ok,
                "counts": latest.counts,
                "rows": latest.rows,
                "alerts": latest.alerts,
            },
            "problems": [
                {"at": _iso(run.started_at), "kind": run.kind, "errors": run.errors, "alerts": run.alerts}
                for run in problems
            ],
        })


class AccountListView(APIView):
    permission_classes = [Requires(C.PERM_VIEW_MONEY)]

    def get(self, request):
        scope = request.query_params.get("scope")
        balances = dict(Entry.objects.filter(voided_at__isnull=True).values_list("account_id").annotate(total=Sum("amount")))
        current = _current_account_ids()
        rows = []
        for account in Account.objects.all():
            former = account.pk not in current
            if (scope == "former" and not former) or (scope == "current" and former):
                continue
            rows.append({
                "id": account.pk, "name": account.name, "phone": account.phone,
                "balance": balances.get(account.pk, 0), "former": former,
            })
        rows.sort(key=lambda row: (row["balance"], row["name"]))
        return Response({"accounts": rows})


class AccountDetailView(APIView):
    permission_classes = [Requires(C.PERM_VIEW_MONEY)]

    def get(self, request, pk):
        account = get_object_or_404(Account, pk=pk)
        running, rows = 0, []
        for entry in account.entries.select_related("created_by", "voided_by", "seat"):
            if entry.voided_at is None:
                running += entry.amount
            rows.append({
                "id": entry.pk, "day": _iso(entry.day), "kind": entry.kind, "label": _row_label(entry),
                "amount": entry.amount, "running": running, "month": entry.month, "method": entry.method,
                "note": entry.note, "by": entry.created_by.username if entry.created_by else "",
                # The group the money is for; "" for a row written before payments carried one.
                "seat_id": entry.seat_id, "group": entry.seat.group_name if entry.seat else "",
                "voided_at": _iso(entry.voided_at), "void_reason": entry.void_reason,
                "voided_by": entry.voided_by.username if entry.voided_by else "",
                "can_void": ledger.was_entered_by_hand(entry) and entry.voided_at is None,
            })
        seats = [
            {
                "id": seat.pk, "group_name": seat.group_name, "state": seat.state, "price": seat.price,
                "personal_price": seat.personal_price,
                # How its latest stretch is billed: "month" or "lesson".
                "rule": next((span.rule for span in sorted(seat.spans.all(), key=lambda s: s.pk, reverse=True)), None),
                "lesson_price": ledger.lesson_price(seat),
                "price_changes": [
                    {
                        "at": _iso(change.changed_at), "old_price": change.old_price, "new_price": change.new_price,
                        "reason": change.reason, "by": change.changed_by.username if change.changed_by else "",
                    }
                    for change in seat.price_changes.all()
                ],
            }
            for seat in account.seats.order_by("id").prefetch_related("price_changes__changed_by", "spans")
        ]
        rules = _rules()
        if conf.lesson_billing():
            rules["least_payment"] = ledger.least_payment(account)
            rules["first_month_fee"] = ledger.first_month_fee(account)
            window = ledger.first_month_window(account)
            # The last day the first month covers, once it is written (it grows while the seat is frozen).
            rules["first_month_until"] = _iso(window[1] - timedelta(days=1)) if window else None
            live = [seat for seat in seats if seat["state"] != SeatState.LEFT]
            rules["lesson_price"] = live[0]["lesson_price"] if live else None
        return Response({
            "id": account.pk, "name": account.name, "phone": account.phone, "balance": running,
            "seats": seats, "rows": rows, "payments_open": conf.payments_open(), "rules": rules,
        })


def _closed() -> Response:
    return Response({"detail": "lc-up'dan o'tilgunga qadar pul lc-up'da kiritiladi."}, status=status.HTTP_403_FORBIDDEN)


def _bad(detail: str) -> Response:
    return Response({"detail": detail}, status=status.HTTP_400_BAD_REQUEST)


class EntryCreateView(APIView):
    """Money an admin enters. Refused until the cutover, while it is still entered in lc-up. A payment or a
    refund needs ``take_payment``, an adjustment ``adjust_balance``."""

    permission_classes = [Requires(C.PERM_TAKE_PAYMENT, C.PERM_ADJUST_BALANCE)]

    def post(self, request, pk):
        if not conf.payments_open():
            return _closed()
        account = get_object_or_404(Account, pk=pk)
        data = request.data
        kind = data.get("kind")
        if kind not in ENTERABLE_KINDS:
            return _bad("Faqat to'lov, qaytarish yoki tuzatish kiritiladi.")
        require(request.user, C.PERM_ADJUST_BALANCE if kind == EntryKind.ADJUST.value else C.PERM_TAKE_PAYMENT)
        try:
            request_id = uuid.UUID(str(data.get("request_id")))
        except ValueError:
            return _bad("Bu shakl eskirgan. Sahifani yangilang.")
        today = timezone.localdate()
        try:
            day = parse_date(str(data["day"])) if data.get("day") else today
        except ValueError:
            day = None
        if day is None:
            return _bad("Sana noto'g'ri.")
        seat = None
        if data.get("seat") not in (None, ""):
            try:
                seat = account.seats.get(pk=int(data.get("seat")))
            except (TypeError, ValueError, Seat.DoesNotExist):
                return _bad("Bu guruh bu talabaniki emas.")
        try:
            ledger.enter_money(
                account, kind, data.get("amount"), day, request_id=request_id, today=today,
                method=str(data.get("method") or ""), note=str(data.get("note") or ""), by=request.user, seat=seat,
            )
        except ledger.EntryRefused as exc:
            return _bad(str(exc))
        _after_money(account)
        return Response({"balance": ledger.balance(account)}, status=status.HTTP_201_CREATED)


class SeatPriceView(APIView):
    """A student's own price. Open while lc-up runs, unlike entering money: it only touches this ledger, and it
    is how a difference from lc-up over a discount gets put right."""

    permission_classes = [Requires(C.PERM_SET_PRICES)]

    def post(self, request, pk):
        seat = get_object_or_404(Seat.objects.select_related("account"), pk=pk)
        if "price" not in request.data:
            return _bad("Narxni yuboring (guruh narxiga qaytarish uchun — null).")
        try:
            ledger.set_personal_price(
                seat, request.data["price"], reason=str(request.data.get("reason") or ""), by=request.user,
                today=timezone.localdate(),
            )
        except ledger.EntryRefused as exc:
            return _bad(str(exc))
        return Response({"balance": ledger.balance(seat.account)})


class EntryVoidView(APIView):
    """Whoever holds ``void_payment`` voids a row anyone entered (owner, 2026-11-04); the reason and the name stay
    on the row."""

    permission_classes = [Requires(C.PERM_VOID_PAYMENT)]

    def post(self, request, pk):
        if not conf.payments_open():
            return _closed()
        entry = get_object_or_404(Entry.objects.select_related("account"), pk=pk)
        try:
            ledger.void_entered(entry, str(request.data.get("reason") or ""), by=request.user)
        except ledger.EntryRefused as exc:
            return _bad(str(exc))
        _after_money(entry.account)
        return Response({"balance": ledger.balance(entry.account)})

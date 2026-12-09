"""Dated discounts on a seat (lc-up's "Chegirmalar"; plan moliya/PLAN.md, owner 2026-12-02).

A discount takes an amount or a percent off a seat's monthly charge for every month its dates touch, never below zero.
Cancelled, never deleted. It changes the ledger only once the ledger is ours (``conf.ledger_is_ours``): while lc-up
still charges, its own discounts are inside what it charges, and ours would count them twice.

A span paid per lesson (owner, 2026-12-09: "Dars narxidan"): a lesson on a day inside a discount's dates costs the
discounted monthly price ÷ the lessons of a month, as a personal price of that much would (``lesson_due``). A new
student's first month stays the full price ("Yo'q, to'liq qolsin").

Giving or cancelling one writes this month's charge again (as a personal price does), and this month's lessons already
charged inside its dates ("Qayta yozilsin"); earlier months stay as they were. A lesson moved to another day keeps what
its old day was charged at.
"""

from __future__ import annotations

import calendar
import uuid
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from . import conf
from .models import EntryKind, Seat, SeatDiscount, SpanRule

#: A discount's stretch; a longer one is a slip of the hand.
MAX_DAYS = 3 * 366


class DiscountRefused(ValueError):
    """Why this discount cannot be given, in Uzbek for the console."""


def _month_bounds(month: str) -> tuple[date, date]:
    year, number = int(month[:4]), int(month[5:7])
    return date(year, number, 1), date(year, number, calendar.monthrange(year, number)[1])


def active(seat, month: str):
    """The live discounts of this seat whose dates touch the month, oldest first."""
    first, last = _month_bounds(month)
    return SeatDiscount.objects.filter(
        seat=seat, cancelled_at__isnull=True, starts__lte=last, ends__gte=first
    ).order_by("id")


def take_off(amount: int, discounts) -> int:
    """``amount`` less each discount in turn (an amount off, or a percent of what is left), never below zero."""
    for discount in discounts:
        if amount <= 0:
            return 0
        if discount.amount is not None:
            amount -= discount.amount
        else:
            off = (Decimal(amount) * Decimal(discount.percent) / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
            amount -= int(off)
    return max(amount, 0)


def covering(seat, first: date, last: date) -> list:
    """The live discounts of this seat whose dates touch ``first``..``last``, oldest first; none while lc-up charges."""
    if not conf.ledger_is_ours():
        return []
    return list(
        SeatDiscount.objects.filter(seat=seat, cancelled_at__isnull=True, starts__lte=last, ends__gte=first).order_by("id")
    )


def lesson_due(monthly: int, day: date, rows) -> int:
    """The monthly price a lesson on ``day`` is priced from: ``monthly`` less those of ``rows`` (``covering``) whose
    dates hold the day."""
    return take_off(monthly, [row for row in rows if row.starts <= day <= row.ends]) if monthly else monthly


def month_due(seat, month: str, amount: int) -> int:
    """What the ledger charges for this month: ``amount`` less the seat's discounts, once the ledger is ours."""
    if not amount or not conf.ledger_is_ours():
        return amount
    return take_off(amount, list(active(seat, month)))


def _clean_reason(reason, missing: str) -> str:
    reason = " ".join(str(reason or "").split())[:300]
    if not reason:
        raise DiscountRefused(missing)
    return reason


def _rebill_month(seat, *, today: date, reason: str, by, discount: SeatDiscount) -> None:
    """This month's charge of the seat's running monthly spans, and this month's lessons inside the discount's dates,
    written again with the discounts as they stand now. A first month and a moved lesson are left as they are."""
    from . import ledger

    if not conf.ledger_is_ours():
        return
    month = ledger.month_of(today)
    for span in seat.spans.filter(end__isnull=True, rule=SpanRule.MONTH):
        for entry in span.entries.filter(voided_at__isnull=True, kind=EntryKind.CHARGE, month=month):
            ledger.void(entry, f"Chegirma: {reason}", by=by)
        ledger.bill_span(span, today)
    first = ledger._first_day(month)
    lesson_spans = seat.spans.filter(rule=SpanRule.LESSON).filter(Q(end__isnull=True) | Q(end__gte=first))
    for span in lesson_spans:
        ledger.lock_span(span)  # a lesson change touching the span waits, as it does for a tick (``ledger._bill_lessons``)
        lessons = span.entries.filter(
            voided_at__isnull=True, kind=EntryKind.CHARGE, month=month, key__startswith=ledger.LESSON_KEY,
            day__gte=discount.starts, day__lte=discount.ends,
        )
        for entry in lessons:
            ledger.void(entry, f"Chegirma: {reason}", by=by)
        ledger.bill_span(span, today)


def give(seat: Seat, *, amount=None, percent=None, reason, starts, ends, teacher_share=False, request_id, by,
         today: date) -> tuple[SeatDiscount, bool]:
    """One discount; ``(row, created)``. The same form sent twice is the same row."""
    try:
        request_id = uuid.UUID(str(request_id))
    except ValueError:
        raise DiscountRefused("Bu shakl eskirgan. Sahifani yangilang.") from None
    existing = SeatDiscount.objects.filter(request_id=request_id).first()
    if existing:
        if existing.seat_id != seat.pk:
            raise DiscountRefused("Bu shakl boshqa guruh uchun ishlatilgan. Sahifani yangilang.")
        return existing, False
    if (amount in (None, "")) == (percent in (None, "")):
        raise DiscountRefused("Chegirmani summa yoki foiz bilan bering, ikkalasi bilan emas.")
    if amount not in (None, ""):
        if type(amount) is not int or amount <= 0:
            raise DiscountRefused("Chegirma summasi noldan katta butun so'm bo'lishi kerak.")
        amount, percent = amount, None
    else:
        try:
            percent = Decimal(str(percent)).quantize(Decimal("0.01"))
        except (InvalidOperation, ValueError):
            raise DiscountRefused("Foiz 0 dan katta va 100 dan oshmaydigan son bo'lishi kerak.") from None
        if isinstance(percent, bool) or not (0 < percent <= 100):
            raise DiscountRefused("Foiz 0 dan katta va 100 dan oshmaydigan son bo'lishi kerak.")
        amount = None
    if not isinstance(starts, date) or not isinstance(ends, date):
        raise DiscountRefused("Boshlanish va tugash sanasini kiriting.")
    if ends < starts:
        raise DiscountRefused("Tugash sanasi boshlanish sanasidan oldin.")
    if (ends - starts).days > MAX_DAYS:
        raise DiscountRefused("Chegirma ko'pi bilan 3 yilga beriladi.")
    reason = _clean_reason(reason, "Chegirma sababini yozing.")
    if not isinstance(teacher_share, bool):
        raise DiscountRefused("O'qituvchi ulushi faqat ha yoki yo'q bo'ladi.")
    try:
        with transaction.atomic():
            row = SeatDiscount.objects.create(
                seat=seat, amount=amount, percent=percent, reason=reason, teacher_share=teacher_share, starts=starts,
                ends=ends, request_id=request_id, created_by=by,
            )
            _rebill_month(seat, today=today, reason=reason, by=by, discount=row)
    except IntegrityError:  # the same form, a moment earlier, from another tab
        return SeatDiscount.objects.get(request_id=request_id), False
    return row, True


def cancel(discount: SeatDiscount, reason, *, by, today: date) -> SeatDiscount:
    reason = _clean_reason(reason, "Chegirma nega bekor qilinayotganini yozing.")
    with transaction.atomic():
        row = SeatDiscount.objects.select_for_update().get(pk=discount.pk)
        if row.cancelled_at:
            raise DiscountRefused("Bu chegirma allaqachon bekor qilingan.")
        row.cancelled_at, row.cancelled_by, row.cancel_reason = timezone.now(), by, reason
        row.save(update_fields=["cancelled_at", "cancelled_by", "cancel_reason"])
        _rebill_month(row.seat, today=today, reason=reason, by=by, discount=row)
    return row


def _name(user) -> str:
    if user is None:
        return ""
    return f"{user.first_name} {user.last_name}".strip() or user.username or ""


def row(discount: SeatDiscount, *, today: date | None = None) -> dict:
    today = today or timezone.localdate()
    state = "cancelled" if discount.cancelled_at else "ended" if discount.ends < today else "waiting" if discount.starts > today else "active"
    return {
        "id": discount.pk,
        "seat_id": discount.seat_id,
        "account_id": discount.seat.account_id,
        "group": discount.seat.classroom.name if discount.seat.classroom_id else discount.seat.group_name,
        "amount": discount.amount,
        "percent": float(discount.percent) if discount.percent is not None else None,
        "reason": discount.reason,
        "teacher_share": discount.teacher_share,
        "starts": discount.starts.isoformat(),
        "ends": discount.ends.isoformat(),
        "state": state,
        "state_label": STATE_LABEL[state],
        "created_by": _name(discount.created_by),
        "created_at": discount.created_at.isoformat(),
        "cancelled_at": discount.cancelled_at.isoformat() if discount.cancelled_at else None,
        "cancelled_by": _name(discount.cancelled_by),
        "cancel_reason": discount.cancel_reason,
    }


STATE_LABEL = {"active": "Amalda", "waiting": "Kutilmoqda", "ended": "Tugagan", "cancelled": "Bekor qilingan"}

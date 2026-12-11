"""What each teacher is due for a month (owner 2026-12-09: "o'qituvchilar 35% oladi oylikni o'zlari o'qitgan
o'quvchilardan … har oyda qancha berish kerakligi tizimda hisoblanishi kerak"; base chosen the same day: "A").

The base is what the ledger charged the teacher's students for the month: every live charge and credit (lessons given
back) of that month on a seat in one of the teacher's groups, so a monthly charge, a per-lesson one and a first month all
count, and a student who was frozen or left mid-month counts only what stayed charged. A teacher's share is a percent of
that base: ``DEFAULT_PERCENT`` unless a ``TeacherPayRate`` says otherwise from some month on (the owner: "35%dan ko'proq
kamroq berish mumkin"). The month's bonuses and fines (``StaffAdjustment``) are added and taken off, so "Jami" is what to
pay.

Discounts follow lc-up's "O'qituvchi ulushiga" (``SeatDiscount.teacher_share``): when it is ticked, the teacher's base is
the discounted price; when it is not, the centre carries the discount alone and the teacher's base is the full price.
While lc-up still charges, our ledger's charges are the full price (``discounts`` changes them only once the ledger is
ours), so a ticked discount is taken off the base. After the cutover the ledger takes discounts off a monthly span's
charge and off each lesson charged one by one inside a discount's dates (never off a first month, nor below zero), so an
unticked discount is added back for its own part only, the discounts applied in turn, oldest first, as the ledger
applies them (one that comes after a ticked one has already taken the price to nothing adds nothing back), and never
more than the ledger actually took off that month: the month's full price less what was charged (a month discounted to
nothing, which writes no charge, counts its full price), and each discounted lesson's full price less what it was
charged. A moved lesson counts by the day it was priced at. A seat's base is never below zero.

A group belongs to the teacher it has now: a group whose teacher changed mid-month counts wholly for the new one.
Read-only; a fixed number of queries whatever the month holds.
"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.contrib.auth import get_user_model
from django.db.models import Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from access import constants as C
from classes.models import Classroom

from . import conf
from .discounts import take_off
from .lessons import month_amount, seat_lesson_price
from .models import AdjustmentKind, Entry, EntryKind, SeatDiscount, Span, SpanRule, StaffAdjustment, TeacherPayRate
from .moliya import MoneyRefused, _name, in_range, month_bounds

#: The owner's rule: a teacher gets 35% of what their students were charged.
DEFAULT_PERCENT = Decimal("35")
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _round(value: Decimal) -> int:
    return int(value.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _percent_text(value: Decimal) -> str:
    """35 → "35", 37.50 → "37.5"."""
    text = format(Decimal(value).quantize(Decimal("0.01")), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def _discount_value(discount: SeatDiscount) -> int:
    """What a discount takes off one month (as ``reports.moliya.discount_value``)."""
    if discount.amount is not None:
        return discount.amount
    price = discount.seat.price or discount.seat.charge_price or 0
    return _round(Decimal(price) * Decimal(discount.percent) / 100)


def _rates(month: str) -> dict[int, TeacherPayRate]:
    """Each teacher's rate for the month: their latest row from that month or before."""
    found: dict[int, TeacherPayRate] = {}
    for rate in TeacherPayRate.objects.filter(since__lte=month).order_by("teacher_id", "since"):
        found[rate.teacher_id] = rate
    return found


def _seat_bases(month: str) -> dict[int, dict]:
    """Per seat: its group and what the month's charges and credits on it come to (positive: charged)."""
    rows = (
        Entry.objects.filter(voided_at__isnull=True, kind__in=(EntryKind.CHARGE, EntryKind.CREDIT), month=month)
        .annotate(seat_ref=Coalesce("seat_id", "span__seat_id"), room=Coalesce("seat__classroom_id", "span__seat__classroom_id"))
        .values("seat_ref", "room")
        .annotate(total=Sum("amount"))
        .order_by()
    )
    seats: dict[int, dict] = {}
    for r in rows:
        if r["seat_ref"] is None:
            continue
        seat = seats.setdefault(r["seat_ref"], {"room": r["room"], "charged": 0})
        seat["charged"] += -int(r["total"] or 0)
    return seats


def _discount_moves(month: str, seats: dict[int, dict]) -> dict[int, int]:
    """Per seat, what its discounts move the teacher's base by (see the module's note). Once the ledger is ours, a seat
    whose whole month was discounted away has no charge row: it is added to ``seats`` with nothing charged."""
    start, end = month_bounds(month)
    ours = conf.ledger_is_ours()
    moves: dict[int, int] = defaultdict(int)
    touching = SeatDiscount.objects.filter(cancelled_at__isnull=True, starts__lte=end, ends__gte=start)
    if not ours:
        for d in touching.filter(seat_id__in=list(seats), teacher_share=True).select_related("seat"):
            moves[d.seat_id] -= _discount_value(d)
        return moves
    if start > timezone.localdate():
        return moves  # months still to come took nothing off
    by_seat: dict[int, list[SeatDiscount]] = defaultdict(list)
    for d in touching.order_by("id"):
        by_seat[d.seat_id].append(d)
    owed = {seat_id: rows for seat_id, rows in by_seat.items() if any(not d.teacher_share for d in rows)}
    if owed:
        for seat_id, back in _given_back(month, owed, seats).items():
            moves[seat_id] += back
    return moves


def _unticked_part(amount: int, rows, price=None) -> int:
    """What the unticked of ``rows`` took off ``amount``, each only its own part. They are applied in turn, oldest first,
    as the ledger applies them (``discounts.take_off``): a discount's part is the price before it less the price after
    it, so one that comes after the price is already nothing takes nothing. ``price`` turns a monthly amount into what is
    charged for it (a lesson's price); none for a month."""
    price = price or (lambda value: value)
    back = 0
    for d in rows:
        after = take_off(amount, [d])
        if not d.teacher_share:
            back += price(amount) - price(after)
        amount = after
    return back


def _given_back(month: str, owed: dict[int, list[SeatDiscount]], seats: dict[int, dict]) -> dict[int, int]:
    """Per seat with an unticked discount, what comes back to the teacher's base: its unticked discounts' own parts
    (``_unticked_part``), never more than the ledger actually took off. A monthly span's month: its full month (to its
    end, if it ends that month) less its charge and what came back at its end. A lesson: its full price less what it
    was charged, for the discounts holding the day it was priced at."""
    from .ledger import month_of

    start, end = month_bounds(month)
    back = _given_back_lessons(month, owed, seats)
    spans = list(
        Span.objects.filter(seat_id__in=list(owed), rule=SpanRule.MONTH, start__lte=end)
        .filter(Q(end__isnull=True) | Q(end__gte=start))
        .select_related("seat")
    )
    keys = [f"charge:{sp.pk}:{month}" for sp in spans] + [f"end:{sp.pk}:{month}" for sp in spans]
    posted = dict(Entry.objects.filter(key__in=keys, voided_at__isnull=True).values_list("key", "amount"))
    for sp in spans:
        if sp.opening_month and month <= sp.opening_month:
            continue  # lc-up charged that month: the ledger took nothing off
        seat = sp.seat
        ends_here = sp.end is not None and month_of(sp.end) == month
        whole = month_amount(seat.charge_price, seat.days, month, start=sp.start, end=sp.end if ends_here else None)
        charged = -posted.get(f"charge:{sp.pk}:{month}", 0) - posted.get(f"end:{sp.pk}:{month}", 0)
        if whole > charged:
            back[seat.pk] += min(_unticked_part(whole, owed[seat.pk]), whole - charged)
            seats.setdefault(seat.pk, {"room": seat.classroom_id, "charged": 0})
    return back


def _priced_day(row) -> date:
    """The day a lesson row was priced at. A moved lesson (``MOVED_KEY``, written on its new day) carries what its old
    day was charged at when the span had the old day, so the old day, kept in its key; else its new day
    (``ledger._bill_lessons``)."""
    from .ledger import MOVED_KEY

    if not row.key.startswith(MOVED_KEY):
        return row.day
    old = date.fromisoformat(row.key.rsplit(":", 1)[1])
    span = row.span
    return old if span.start <= old and (span.end is None or old <= span.end) else row.day


def _given_back_lessons(month: str, owed: dict[int, list[SeatDiscount]], seats: dict[int, dict]) -> dict[int, int]:
    """Per seat, what comes back for the month's lessons charged one by one (``ledger._bill_lessons``): for each lesson,
    or lesson moved, priced on a day some live discount of the seat holds, its unticked discounts' own parts of the
    lesson's price, never more than its full price less what it was charged. A first month is never discounted."""
    from .ledger import LESSON_KEY, MOVED_KEY

    back: dict[int, int] = defaultdict(int)
    rows = (
        Entry.objects.filter(
            voided_at__isnull=True, kind=EntryKind.CHARGE, month=month, span__seat_id__in=list(owed),
            span__rule=SpanRule.LESSON,
        )
        .filter(Q(key__startswith=LESSON_KEY) | Q(key__startswith=MOVED_KEY))
        .select_related("span__seat")
    )
    per_month = conf.lessons_per_month()
    lesson = lambda monthly: seat_lesson_price(monthly, per_month)  # noqa: E731
    for row in rows:
        seat = row.span.seat
        day = _priced_day(row)
        holding = [d for d in owed[seat.pk] if d.starts <= day <= d.ends]
        full = lesson(seat.charge_price)
        if not holding or full <= -row.amount:
            continue
        back[seat.pk] += min(_unticked_part(seat.charge_price, holding, lesson), full + row.amount)
        seats.setdefault(seat.pk, {"room": seat.classroom_id, "charged": 0})
    return back


def _adjustments(month: str) -> dict[int, dict]:
    start, end = month_bounds(month)
    out: dict[int, dict] = defaultdict(lambda: {"bonus": 0, "jarima": 0})
    rows = in_range(StaffAdjustment, start=start, end=end).filter(staff_id__isnull=False)
    for r in rows.values("staff_id", "kind").annotate(total=Sum("amount")).order_by():
        out[r["staff_id"]]["bonus" if r["kind"] == AdjustmentKind.BONUS else "jarima"] += int(r["total"])
    return out


def month_report(month: str) -> dict:
    """``{month, default_percent, rows, total}``: a row per teacher (every active teacher, and anyone whose group was
    charged), each with their groups; groups with no teacher have a row of their own so the totals add up."""
    seats = _seat_bases(month)
    moves = _discount_moves(month, seats)
    rooms = {
        r.pk: r
        for r in Classroom.objects.filter(pk__in={s["room"] for s in seats.values() if s["room"]}).select_related("teacher")
    }

    groups: dict[int | None, dict] = {}
    for seat_id, s in seats.items():
        room = rooms.get(s["room"])
        key = room.pk if room else None
        group = groups.setdefault(key, {
            "id": key, "name": room.name if room else "Guruhsiz", "teacher_id": room.teacher_id if room else None,
            "students": 0, "charged": 0, "discount": 0, "base": 0,
        })
        base = max(0, s["charged"] + moves.get(seat_id, 0))
        group["charged"] += s["charged"]
        group["discount"] += base - s["charged"]
        group["base"] += base
        if base > 0:
            group["students"] += 1

    User = get_user_model()
    teacher_ids = {g["teacher_id"] for g in groups.values() if g["teacher_id"]}
    teachers = User.objects.filter(Q(pk__in=teacher_ids) | Q(role=C.ROLE_TEACHER, is_active=True))
    rates, adjustments = _rates(month), _adjustments(month)

    rows = []
    for t in teachers:
        mine = sorted((g for g in groups.values() if g["teacher_id"] == t.pk), key=lambda g: g["name"].casefold())
        rows.append(_row(t.pk, _name(t), mine, rates.get(t.pk), adjustments.get(t.pk)))
    orphans = sorted((g for g in groups.values() if not g["teacher_id"]), key=lambda g: g["name"].casefold())
    if orphans:
        rows.append(_row(None, "O'qituvchisiz guruhlar", orphans, None, None))
    rows.sort(key=lambda r: (r["teacher"]["id"] is None, -r["total"], r["teacher"]["name"].casefold()))
    # Beside each share, the month's LTV (classes.teacher_ltv): the owner pays by how many students a teacher kept.
    from classes.teacher_ltv import ltv_by_teacher

    ltv = ltv_by_teacher(month)
    for r in rows:
        r["ltv"] = ltv.get(r["teacher"]["id"]) if r["teacher"]["id"] is not None else None
    return {
        "month": month,
        "default_percent": _percent_text(DEFAULT_PERCENT),
        "ledger_is_ours": conf.ledger_is_ours(),
        "rows": rows,
        "total": {k: sum(r[k] for r in rows) for k in ("charged", "base", "share", "bonus", "jarima", "total")},
    }


def _row(teacher_id, name, groups, rate, adjustment) -> dict:
    percent = rate.percent if rate else DEFAULT_PERCENT
    base = sum(g["base"] for g in groups)
    # Groups with no teacher show what was charged, and nobody's share.
    share = _round(Decimal(base) * percent / 100) if teacher_id else 0
    adjustment = adjustment or {"bonus": 0, "jarima": 0}
    return {
        "teacher": {"id": teacher_id, "name": name},
        "groups": [{k: g[k] for k in ("id", "name", "students", "charged", "discount", "base")} for g in groups],
        "students": sum(g["students"] for g in groups),
        "charged": sum(g["charged"] for g in groups),
        "discount": sum(g["discount"] for g in groups),
        "base": base,
        "percent": _percent_text(percent) if teacher_id else None,
        "percent_since": rate.since if rate else None,
        "custom": rate is not None and rate.percent != DEFAULT_PERCENT,
        "share": share,
        "bonus": adjustment["bonus"],
        "jarima": adjustment["jarima"],
        "total": share + adjustment["bonus"] - adjustment["jarima"],
    }


# ── setting a rate ─────────────────────────────────────────────────────────────────────────────────────────


def clean_percent(raw) -> Decimal:
    try:
        value = Decimal(str(raw).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        raise MoneyRefused("Foizni son bilan yozing.") from None
    if not value.is_finite() or value < 0 or value > 100:
        raise MoneyRefused("Foiz 0 dan 100 gacha bo'lsin.")
    if value != value.quantize(Decimal("0.01")):
        raise MoneyRefused("Foizda verguldan keyin ko'pi bilan 2 ta raqam bo'lsin.")
    return value.quantize(Decimal("0.01"))


def set_rate(*, teacher_id, percent, since, by) -> TeacherPayRate:
    """The teacher's percent from ``since`` (this month when empty) on. Setting it again for the same month replaces
    that month's row; a later month's row still wins from its own month."""
    User = get_user_model()
    try:
        teacher = User.objects.get(pk=int(teacher_id))
    except (TypeError, ValueError, User.DoesNotExist):
        raise MoneyRefused("O'qituvchini tanlang.") from None
    if teacher.role not in C.SUBJECT_SCOPED_STAFF_ROLES and not Classroom.objects.filter(teacher=teacher).exists():
        raise MoneyRefused("Bu odam o'qituvchi emas.")
    if since in (None, ""):
        today = timezone.localdate()
        since = f"{today.year:04d}-{today.month:02d}"
    since = str(since).strip()
    if not MONTH_RE.match(since):
        raise MoneyRefused("Oy noto'g'ri: YYYY-MM ko'rinishida bo'lsin.")
    rate, _ = TeacherPayRate.objects.update_or_create(
        teacher=teacher, since=since,
        defaults={"percent": clean_percent(percent), "set_by": by, "set_at": timezone.now()},
    )
    return rate


def rate_row(rate: TeacherPayRate) -> dict:
    return {
        "teacher": rate.teacher_id, "percent": _percent_text(rate.percent), "since": rate.since,
        "set_by": _name(rate.set_by) if rate.set_by_id else "", "set_at": rate.set_at.isoformat(),
    }


def rate_history(teacher_id: int) -> list[dict]:
    rows = TeacherPayRate.objects.filter(teacher_id=teacher_id).select_related("set_by").order_by("-since")
    return [rate_row(r) for r in rows]

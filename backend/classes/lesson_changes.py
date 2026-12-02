"""A lesson day called off, moved to another day, or a centre holiday (owner, 2026-11-25).

* **Cancel** (a reason is required): that day is not charged. A lesson already charged is voided with the reason.
* **Move** (a new day and a reason): the old day is not charged; the lesson is charged once, on the new day.
* **Centre holiday** (a day and a reason): a cancel with no class, for every group with a lesson that day.
* **Undo**: the day is as the timetable says again. Nothing is deleted; who, when and why stay on the row.

A change and its money are one transaction (``billing.lesson_money``): the change is written, then its money. A
refusal is raised as ``ChangeRefused`` in words for the admin, before anything is written.

Days are the class's own weekdays (``seat_actions.weekdays_of``: ISO, Monday = 1), never
``lesson_schedule.LESSON_WEEKDAYS`` (Python's, Monday = 0).
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import NamedTuple

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from .models_lesson_changes import LessonChange
from .seat_actions import weekdays_of
from .uz_words import uz_day

#: The days an admin may change: from a month back to two months ahead (Ruling 4 of 2026-11-25).
DAYS_BACK = 31
DAYS_AHEAD = 60
REASON_MAX = 300
#: The 409 a class delete answers when its lesson changes stop it (``LessonChange.classroom`` is PROTECT), beside
#: ``students_in_class``: they are its money's history, so it is archived instead.
DELETE_REFUSED = {
    "detail": "Bu guruhda bekor qilingan yoki ko'chirilgan darslar bor, uni o'chirib bo'lmaydi. Uning o'rniga arxivlang.",
    "code": "lesson_changes",
}


class ChangeRefused(Exception):
    """Why this lesson day cannot be changed, in words for the admin."""


class DayChanges(NamedTuple):
    #: The days with no lesson by the timetable's rule: called off, moved away, or a centre holiday.
    off: frozenset[date]
    #: Each live move's original day → its new day.
    moved: dict[date, date]


def short(day: date) -> str:
    """How the console says a day: "8-dekabr" (``uz_words.uz_day``)."""
    return uz_day(day)


def _live():
    return LessonChange.objects.filter(undone_at__isnull=True)


def _touching(classroom_id: int | None):
    """The live changes that touch a class: its own and every centre holiday; only the holidays without a class."""
    holidays = Q(classroom__isnull=True)
    return _live().filter(holidays if classroom_id is None else holidays | Q(classroom_id=classroom_id))


def day_changes(classroom_id: int | None, start: date, end: date) -> DayChanges:
    """DayChanges(off: frozenset[date], moved: dict[date, date]) for that class in [start, end]: ``off`` = its
    cancelled days + every centre holiday + its moved-away days; ``moved`` = original day → new day for its live
    moves.

    A move belongs here when either of its days is inside, so a caller checks the new day against its own range.
    Without a class (a seat lc-up never paired) only the holidays count."""
    rows = list(
        _touching(classroom_id)
        .filter(Q(day__range=(start, end)) | Q(new_day__range=(start, end)))
        .values_list("day", "kind", "new_day")
    )
    off = frozenset(day for day, _, _ in rows if start <= day <= end)
    moved = {day: new_day for day, kind, new_day in rows if kind == LessonChange.Kind.MOVE}
    return DayChanges(off, moved)


def is_lesson_day(room, day: date) -> bool:
    """Whether ``room`` holds a lesson on ``day``: its weekdays, minus its days off, plus the lessons moved in."""
    changes = day_changes(room.pk, day, day)
    if day in changes.off:
        return False
    return day.isoweekday() in weekdays_of(room) or day in changes.moved.values()


def _words(kind: str, reason: str, new_day: date | None) -> str:
    """A day off in the console's words: "Dars bekor qilindi: O'qituvchi kasal",
    "Dars 9-dekabrga ko'chirildi: Xona band"."""
    if kind == "holiday":
        head = "Dam olish kuni"
    elif kind == LessonChange.Kind.MOVE:
        head = f"Dars {short(new_day)}ga ko'chirildi" if new_day else "Dars ko'chirildi"
    else:
        head = "Dars bekor qilindi"
    return f"{head}: {reason}" if reason else head


def day_effects(classroom_ids, day: date) -> tuple[dict[int, dict], set[int]]:
    """``(off, moved_in)`` for these classes on ``day``, in one query.

    ``off``: id -> {kind, reason, new_day, text} for each class with no lesson that day by a change (kind "cancel",
    "move" = moved away with ``new_day`` in ISO, or "holiday"); a class with no change is absent, and a change of its
    own wins over a centre holiday on the same day. ``moved_in``: the classes with a live lesson moved INTO ``day``."""
    ids = list(classroom_ids)
    rows = list(
        _live()
        .filter(Q(day=day) | Q(new_day=day, kind=LessonChange.Kind.MOVE))
        .filter(Q(classroom__isnull=True) | Q(classroom_id__in=ids))
        .values_list("classroom_id", "kind", "reason", "day", "new_day")
    )
    off: dict[int, dict] = {}
    holiday = next((r for r in rows if r[0] is None and r[3] == day), None)
    if holiday:
        off = {i: {"kind": "holiday", "reason": holiday[2], "new_day": None, "text": _words("holiday", holiday[2], None)} for i in ids}
    for classroom_id, kind, reason, original, new_day in rows:
        if classroom_id is not None and original == day:
            off[classroom_id] = {
                "kind": kind,
                "reason": reason,
                "new_day": new_day.isoformat() if new_day else None,
                "text": _words(kind, reason, new_day),
            }
    moved_in = {c for c, kind, _, _, new_day in rows if c is not None and kind == LessonChange.Kind.MOVE and new_day == day}
    return off, moved_in


def off_on(classroom_ids, day: date) -> dict[int, dict]:
    """Why each of these classes has no lesson on ``day`` by a change (see ``day_effects``)."""
    return day_effects(classroom_ids, day)[0]


# ── The rules ────────────────────────────────────────────────────────────────────────────────────────────────


def _reason(reason) -> str:
    text = str(reason or "").strip()
    if not text:
        raise ChangeRefused("Sababni yozing.")
    if len(text) > REASON_MAX:
        raise ChangeRefused(f"Sabab ko'pi bilan {REASON_MAX} ta belgi bo'lishi mumkin.")
    return text


def _check_window(day: date, today: date) -> None:
    first, last = today - timedelta(days=DAYS_BACK), today + timedelta(days=DAYS_AHEAD)
    if not first <= day <= last:
        raise ChangeRefused(f"Faqat {short(first)}dan {short(last)}gacha bo'lgan kunni o'zgartirish mumkin.")


def _holiday_on(day: date) -> bool:
    return _live().filter(classroom__isnull=True, day=day).exists()


def _check_class_day(room, day: date) -> None:
    """``day`` is one of the class's weekday lesson days, and nothing has changed it yet."""
    if day.isoweekday() not in weekdays_of(room):
        raise ChangeRefused(f"{room.name} guruhida {short(day)} kuni dars yo'q.")
    if _live().filter(classroom=room, day=day).exists():
        raise ChangeRefused(
            f"{room.name} guruhining {short(day)} kungi darsi allaqachon o'zgartirilgan. Avval uni ortga qaytaring."
        )


def _create(**fields) -> LessonChange:
    try:
        with transaction.atomic():
            return LessonChange.objects.create(**fields)
    except IntegrityError:  # another admin changed the same day a moment ago
        raise ChangeRefused("Bu kun hozirgina o'zgartirildi. Sahifani yangilang.") from None


def _with_money(change: LessonChange, *, today: date, by) -> LessonChange:
    # Here, not at the top: billing imports this module too (``ledger._bill_lessons``), so neither loads the other
    # while it is itself being loaded.
    from billing import lesson_money

    change.money = lesson_money.apply(change, today=today, by=by)
    return change


@transaction.atomic
def cancel(room, day: date, reason, *, by, today: date) -> LessonChange:
    """Call off ``room``'s lesson on ``day``; ``room=None`` is a centre holiday, every group with a lesson that day.
    The change comes back with ``money``, what it gave back (``billing.lesson_money.apply``)."""
    reason = _reason(reason)
    _check_window(day, today)
    if room is None:
        if _holiday_on(day):
            raise ChangeRefused(f"{short(day)} allaqachon dam olish kuni.")
        moved_in = _live().filter(kind=LessonChange.Kind.MOVE, new_day=day).select_related("classroom").first()
        if moved_in is not None:
            # A lesson moved to a holiday would still be charged: the new day of a move is never a holiday.
            raise ChangeRefused(
                f"{moved_in.classroom.name} guruhining darsi {short(day)}ga ko'chirilgan. "
                "Avval o'sha ko'chirishni ortga qaytaring."
            )
    else:
        _check_class_day(room, day)
        if _holiday_on(day):
            raise ChangeRefused(f"{short(day)} dam olish kuni.")
    change = _create(classroom=room, day=day, kind=LessonChange.Kind.CANCEL, reason=reason, created_by=by)
    return _with_money(change, today=today, by=by)


@transaction.atomic
def move(room, day: date, new_day: date, reason, *, by, today: date) -> LessonChange:
    """Move ``room``'s lesson of ``day`` to ``new_day``: charged once, on the new day."""
    reason = _reason(reason)
    _check_window(day, today)
    _check_window(new_day, today)
    _check_class_day(room, day)
    if new_day == day:
        raise ChangeRefused("Darsni ko'chirish uchun boshqa kunni tanlang.")
    if _holiday_on(new_day):
        raise ChangeRefused(f"{short(new_day)} dam olish kuni.")
    # A class has one register a day (``uniq_attendance_session_per_day``): a second lesson on a day it already
    # meets would be charged with nowhere to be marked.
    if new_day.isoweekday() in weekdays_of(room):
        raise ChangeRefused(
            f"{room.name} guruhida {short(new_day)} kuni dars bor. Guruhning dars kuni bo'lmagan kunni tanlang."
        )
    if _live().filter(classroom=room, kind=LessonChange.Kind.MOVE, new_day=new_day).exists():
        raise ChangeRefused(
            f"{room.name} guruhining boshqa darsi allaqachon {short(new_day)}ga ko'chirilgan. Boshqa kunni tanlang."
        )
    change = _create(
        classroom=room, day=day, kind=LessonChange.Kind.MOVE, new_day=new_day, reason=reason, created_by=by
    )
    return _with_money(change, today=today, by=by)


@transaction.atomic
def undo(change: LessonChange, *, by, today: date) -> LessonChange:
    """The day is as the timetable says again; its lesson is charged by the next tick (``revert`` does it now)."""
    from billing import lesson_money

    change = LessonChange.objects.select_for_update().get(pk=change.pk)
    if change.undone_at is not None:
        raise ChangeRefused("Bu o'zgarish allaqachon ortga qaytarilgan.")
    _check_window(change.day, today)
    change.undone_at, change.undone_by = timezone.now(), by
    change.save(update_fields=["undone_at", "undone_by"])
    change.money = lesson_money.revert(change, today=today, by=by)
    return change

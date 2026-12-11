"""Homework that goes out by itself when the lesson ends (owner, 2026-12-11).

A teacher used to press "Give homework" for every journal session. With the automation on
for a group, each lesson's homework is released as that lesson ends, exactly as the button
would have released it: same Assignment, same deadline (the start of the next lesson), same
bell and mail. Only the **Foundation** journals may use it for now (:data:`LEVELS`).

Where it starts is the admin's choice per group — "from the next lesson" or "from next
week" — stored as a lesson DAY plus the journal SESSION that day teaches
(``ClassroomJournal.auto_release_from_day`` / ``auto_release_from_session``). From there
the k-th real lesson of the group teaches session ``from_session + k``. Real lessons are the
group's weekdays minus the days called off or moved away, plus the lessons moved in
(``classes.lesson_changes``), so a cancelled lesson pushes the plan back instead of
releasing homework for a lesson nobody taught. **Nothing before the start point is ever
released by this module.**

What it leaves to people, on purpose:

* midterm sessions — a midterm needs its start code in class;
* classwork — granted during the lesson by the teacher;
* a session whose homework is not ready, or holds a test not yet approved — it is skipped
  and the skip is written to the journal's log for the admin;
* a lesson whose homework would already be overdue (the next lesson has started — e.g. the
  scheduler was down) — skipped and logged, never handed out closed.

A teacher who released a session early is not overridden: the release is idempotent.

The run is cheap and idempotent, so the scheduler calls it every few minutes, and a run
missed while celery beat was stuck (``celery-beat-silent-hang``) is caught up by the next.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta

from django.db import transaction
from django.utils import timezone

from .delivery import DeliveryError, get_binding, release_homework
from .models import ClassroomJournal, ClassroomLesson, Journal, JournalAuditEvent, JournalLesson

logger = logging.getLogger(__name__)

#: Journal levels the automation may run for. Foundation only until the owner widens it.
LEVELS = ("foundation",)

MODE_NEXT_LESSON = "next_lesson"
MODE_NEXT_WEEK = "next_week"
MODES = (MODE_NEXT_LESSON, MODE_NEXT_WEEK)

EVENT_ON = "auto_release_on"
EVENT_OFF = "auto_release_off"
EVENT_RELEASED = "auto_released"
EVENT_SKIPPED = "auto_release_skipped"
LOG_EVENTS = (EVENT_ON, EVENT_OFF, EVENT_RELEASED, EVENT_SKIPPED)

# How far ahead a start point or a preview may look. Every group meets >= 3x a week, so
# three weeks is always several lessons, even around a holiday.
_SCAN_DAYS = 21


class AutoReleaseRefused(Exception):
    """Why the automation cannot be switched on for this group, in the console's words."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def level_allowed(journal: Journal) -> bool:
    return journal.level in LEVELS and journal.status == Journal.STATUS_PUBLISHED


def lesson_days(classroom, first: date, last: date) -> list[date]:
    """The days in ``[first, last]`` this group really has a lesson, in order.

    Its weekdays, minus every day called off, moved away or a centre holiday, plus the
    lessons moved into the range — the same rule as ``lesson_changes.is_lesson_day``, in
    one query for the whole range.
    """
    from classes.lesson_changes import day_changes
    from classes.lesson_schedule import lesson_days_in_range

    if first > last:
        return []
    changes = day_changes(classroom.pk, first, last)
    days = {d for d in lesson_days_in_range(classroom, first, last) if d not in changes.off}
    days |= {new for new in changes.moved.values() if new and first <= new <= last}
    return sorted(days)


def _interval(classroom, day: date) -> tuple[datetime, datetime] | None:
    from classes.lesson_schedule import lesson_interval

    return lesson_interval(classroom, day)


def _anchor(binding: ClassroomJournal) -> date | None:
    """The day the group's plan counts its first session from."""
    return binding.starts_on or binding.classroom.start_date


def first_lesson_day(classroom, mode: str, *, now: datetime | None = None,
                     not_before: date | None = None) -> date | None:
    """The lesson day a new start point falls on.

    ``next_lesson``: the first lesson that has not ended yet — today's, while it is still
    running or still to come, so switching it on during a lesson covers that lesson.
    ``next_week``: the first lesson on or after next Monday.

    Never before ``not_before`` (the plan's anchor): a group whose course has not begun starts
    at its first real lesson, not at a weekday before it.
    """
    now = now or timezone.now()
    today = timezone.localtime(now).date()
    if mode == MODE_NEXT_WEEK:
        start = today + timedelta(days=7 - today.weekday())
    else:
        start = today
    if not_before and not_before > start:
        start = not_before
    for day in lesson_days(classroom, start, start + timedelta(days=_SCAN_DAYS)):
        interval = _interval(classroom, day)
        if interval is None:
            return None
        if interval[1] > now:
            return day
    return None


def session_for_day(binding: ClassroomJournal, day: date) -> int | None:
    """The session taught on ``day`` — the default start session.

    Session N is the group's N-th lesson ACTUALLY held since the plan's anchor: lessons
    called off before ``day`` do not use up a session, and lessons moved in do. That is the
    same count ``run_group`` makes afterwards, so the start and every later release agree.
    (The teacher's plan dates — ``lesson_starts`` — keep the plain weekday rule on purpose;
    the admin sees the session number and may change it.)

    Without an anchor, falls back to the plan's dates: the first session planned on or
    after ``day``.
    """
    from classes.lesson_schedule import lesson_starts

    numbers = list(binding.journal.lessons.order_by("lesson_number").values_list("lesson_number", flat=True))
    anchor = _anchor(binding)
    if anchor is not None:
        held = len(lesson_days(binding.classroom, anchor, day - timedelta(days=1))) if day > anchor else 0
        return numbers[held] if held < len(numbers) else None
    starts = lesson_starts(binding.classroom, len(numbers), anchor=binding.starts_on)
    for number, start in zip(numbers, starts):
        if start is not None and timezone.localtime(start).date() >= day:
            return number
    return None


def upcoming(binding: ClassroomJournal, *, from_day: date, from_session: int, count: int = 3,
             now: datetime | None = None) -> list[dict]:
    """What the automation will do at the next ``count`` lessons that have not ended.

    Each item: ``day``, ``ends_at``, ``session`` number + ``title``, and ``action`` —
    ``release``, ``midterm`` (left to the teacher), ``not_ready`` (would be skipped) or
    ``released`` (a teacher already gave it).
    """
    now = now or timezone.now()
    today = timezone.localtime(now).date()
    classroom = binding.classroom
    sessions = {s.lesson_number: s for s in binding.journal.lessons.prefetch_related("assessments")}
    released = set(
        ClassroomLesson.objects.filter(classroom=classroom, homework_released_at__isnull=False)
        .values_list("journal_lesson_id", flat=True)
    )
    out: list[dict] = []
    days = lesson_days(classroom, from_day, max(today, from_day) + timedelta(days=_SCAN_DAYS))
    for k, day in enumerate(days):
        session = sessions.get(from_session + k)
        if session is None:
            break
        interval = _interval(classroom, day)
        if interval is None:
            break
        if interval[1] <= now:
            continue
        if session.is_midterm:
            action = "midterm"
        elif session.id in released:
            action = "released"
        elif session.homework_validation_reasons():
            action = "not_ready"
        else:
            action = "release"
        out.append(
            {
                "day": day,
                "ends_at": interval[1],
                "session": session.lesson_number,
                "title": session.title,
                "action": action,
            }
        )
        if len(out) >= count:
            break
    return out


# ── switching it on and off ────────────────────────────────────────────────────


def _bound(classroom, actor) -> ClassroomJournal:
    binding = get_binding(classroom, actor=actor, create=True)
    if binding is None:
        raise AutoReleaseRefused("no_journal", "Bu guruhning darajasiga nashr qilingan jurnal yo'q.")
    if not level_allowed(binding.journal):
        raise AutoReleaseRefused("level", "Avtomatika hozircha faqat Foundation jurnallari uchun.")
    return binding


def plan_start(classroom, *, mode: str, actor=None, from_session: int | None = None,
               now: datetime | None = None) -> dict:
    """Where the automation would start for ``mode``, and its first releases. Changes nothing
    except creating the journal binding a teacher's Lessons tab would create anyway."""
    if mode not in MODES:
        raise AutoReleaseRefused("mode", "Boshlanishni tanlang: keyingi darsdan yoki keyingi haftadan.")
    binding = _bound(classroom, actor)
    day = first_lesson_day(classroom, mode, now=now, not_before=_anchor(binding))
    if day is None:
        raise AutoReleaseRefused("no_schedule", "Guruhning dars kunlari yoki vaqti o'qilmadi.")
    session = from_session or session_for_day(binding, day)
    numbers = set(binding.journal.lessons.values_list("lesson_number", flat=True))
    if session is None or session not in numbers:
        raise AutoReleaseRefused("no_session", "Jurnalda bu darsga to'g'ri keladigan mashg'ulot yo'q.")
    return {
        "binding": binding,
        "from_day": day,
        "from_session": session,
        "upcoming": upcoming(binding, from_day=day, from_session=session, now=now),
    }


@transaction.atomic
def switch_on(classroom, *, mode: str, actor, from_session: int | None = None,
              now: datetime | None = None) -> dict:
    plan = plan_start(classroom, mode=mode, actor=actor, from_session=from_session, now=now)
    binding = ClassroomJournal.objects.select_for_update().get(pk=plan["binding"].pk)
    binding.auto_release_from_day = plan["from_day"]
    binding.auto_release_from_session = plan["from_session"]
    binding.auto_release_set_at = now or timezone.now()
    binding.auto_release_set_by = actor if getattr(actor, "is_authenticated", False) else None
    binding.save(update_fields=[
        "auto_release_from_day", "auto_release_from_session", "auto_release_set_at", "auto_release_set_by",
    ])
    _log(binding, EVENT_ON, actor=actor, detail={
        "mode": mode,
        "from_day": plan["from_day"].isoformat(),
        "from_session": plan["from_session"],
    })
    plan["binding"] = binding
    return plan


@transaction.atomic
def switch_off(classroom, *, actor) -> ClassroomJournal | None:
    binding = ClassroomJournal.objects.select_for_update().filter(classroom=classroom).first()
    if binding is None or not binding.auto_release_on:
        return binding
    binding.auto_release_from_day = None
    binding.auto_release_from_session = None
    binding.auto_release_set_at = timezone.now()
    binding.auto_release_set_by = actor if getattr(actor, "is_authenticated", False) else None
    binding.save(update_fields=[
        "auto_release_from_day", "auto_release_from_session", "auto_release_set_at", "auto_release_set_by",
    ])
    _log(binding, EVENT_OFF, actor=actor, detail={})
    return binding


def _log(binding: ClassroomJournal, event: str, *, actor=None, detail: dict, lesson=None) -> None:
    JournalAuditEvent.objects.create(
        journal=binding.journal,
        lesson=lesson,
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        event_type=event,
        detail={"classroom_id": binding.classroom_id, "classroom": binding.classroom.name, **detail},
    )


def _skip_once(binding: ClassroomJournal, session: JournalLesson, reason: str, message: str) -> bool:
    """Log a skip — once per group, session and reason, since the run repeats every few minutes."""
    seen = JournalAuditEvent.objects.filter(
        journal=binding.journal, lesson=session, event_type=EVENT_SKIPPED
    ).values_list("detail", flat=True)
    if any(d.get("classroom_id") == binding.classroom_id and d.get("reason") == reason for d in seen):
        return False
    _log(binding, EVENT_SKIPPED, lesson=session, detail={
        "session": session.lesson_number, "reason": reason, "message": message,
    })
    return True


# ── the scheduled run ──────────────────────────────────────────────────────────


def run(*, now: datetime | None = None) -> dict:
    """Release every homework whose lesson has ended, for every group with the automation on."""
    now = now or timezone.now()
    totals = {"groups": 0, "released": 0, "skipped": 0, "failed": 0}
    bindings = (
        ClassroomJournal.objects.filter(
            auto_release_from_day__isnull=False,
            auto_release_from_session__isnull=False,
            auto_release_from_day__lte=timezone.localtime(now).date(),
            journal__status=Journal.STATUS_PUBLISHED,
            journal__level__in=LEVELS,
            classroom__is_active=True,
        )
        .select_related("journal", "classroom", "classroom__teacher", "classroom__created_by")
        .order_by("classroom_id")
    )
    for binding in bindings:
        totals["groups"] += 1
        try:
            released, skipped = run_group(binding, now=now)
        except Exception:
            # One group's dirty data must not stop the others.
            logger.exception("journal auto-release failed for classroom %s", binding.classroom_id)
            totals["failed"] += 1
            continue
        totals["released"] += released
        totals["skipped"] += skipped
    return totals


def next_real_lesson_start(classroom, day: date) -> datetime | None:
    """When the group next really meets after ``day`` — skipping lessons called off or moved
    away, counting lessons moved in. None when nothing is found in the scan window."""
    for later in lesson_days(classroom, day + timedelta(days=1), day + timedelta(days=_SCAN_DAYS)):
        interval = _interval(classroom, later)
        return interval[0] if interval else None
    return None


def run_group(binding: ClassroomJournal, *, now: datetime) -> tuple[int, int]:
    from classes.lesson_schedule import next_lesson_start_after

    classroom = binding.classroom
    today = timezone.localtime(now).date()
    sessions = {s.lesson_number: s for s in binding.journal.lessons.prefetch_related("assessments")}
    released = skipped = 0
    for k, day in enumerate(lesson_days(classroom, binding.auto_release_from_day, today)):
        session = sessions.get(binding.auto_release_from_session + k)
        if session is None:
            break  # the journal is finished
        interval = _interval(classroom, day)
        if interval is None:
            break
        starts_at, ends_at = interval
        if ends_at > now:
            break  # this lesson is still running or still to come
        if session.is_midterm:
            continue
        if ClassroomLesson.objects.filter(
            classroom=classroom, journal_lesson=session, homework_released_at__isnull=False
        ).exists():
            continue  # given already — by a teacher, or by an earlier run
        due = next_real_lesson_start(classroom, day) or next_lesson_start_after(classroom, after=starts_at)
        if due is not None and due <= now:
            skipped += _skip_once(binding, session, "late",
                                  "Keyingi dars boshlanib bo'lgan — vazifa yopiq holda berilmadi.")
            continue
        reasons = session.homework_validation_reasons()
        if reasons:
            skipped += _skip_once(binding, session, "incomplete",
                                  "Uy vazifasi tayyor emas: " + "; ".join(reasons))
            continue
        actor = classroom.teacher or classroom.created_by
        try:
            delivery, created, warnings = release_homework(
                classroom, session, actor=actor, scheduled_for=starts_at, automatic=True, due_at=due
            )
        except DeliveryError as exc:
            skipped += _skip_once(binding, session, exc.code, exc.message)
            continue
        if created:
            released += 1
            _log(binding, EVENT_RELEASED, lesson=session, detail={
                "session": session.lesson_number,
                "day": day.isoformat(),
                "assignment_id": delivery.assignment_id,
                "warnings": warnings,
            })
    return released, skipped

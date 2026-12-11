"""A teacher's LTV for one calendar month: how many of their students they kept (owner, 2026-12-11).

    LTV = kept / (students − not the teacher's doing − no reason yet)

**Students** — everyone in the teacher's groups on the 1st, plus everyone who joined one of them during the month,
each counted once. Demo (trial) seats are not students yet.

**Left** — a student whose last seat with this teacher ended this month and who has none running after it. A move to
another teacher's group is a leave for this one; a move between this teacher's own groups is not. Each leave is one of:

* ``fault``      — the teacher's doing: it counts against them;
* ``not_fault``  — not the teacher's doing (the reason says so, or the midterm rule): shown, left out of the figure;
* ``none``       — no reason picked yet (lc-up's leaves all arrive so): shown, left out until one is picked;
* ``closed``     — the group itself closed (the course ended): not a leave at all.

**The midterm rule** (automatic, ahead of any reason picked): a student who failed the group's latest midterm in the
31 days before leaving is the teacher's doing when their performance in the midterm's month was 80% or more, and
not when it was below — a student who did not come or did not do the work failed on their own.

Reasons are Sozlamalar › Sabablar's leave reasons with their "ustozga oid" tick (``office.Reason.teacher_fault``),
kept per ended seat in ``SeatLeave``.
"""

from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from django.db.models import Max
from django.utils import timezone

from users.people_detail import display_name, iso

from .models import Classroom, ClassroomMembership
from .models_leave import SeatLeave, leaves_changed

FAULT, NOT_FAULT, NONE, CLOSED = "fault", "not_fault", "none", "closed"

#: The midterm rule looks this far back from the day a student left.
MIDTERM_WINDOW_DAYS = 31
#: Performance at or above this in the midterm's month: the failure was the teacher's.
MIDTERM_PERFORMANCE_BAR = 80.0
#: A seat ending this close to the group's last leaving day, in a closed group, ended with the group.
CLOSING_SLACK_DAYS = 7


def month_range(month: str) -> tuple[date, date]:
    """``"2026-12"`` → its first and last day."""
    year, mon = (int(x) for x in month.split("-"))
    return date(year, mon, 1), date(year, mon, calendar.monthrange(year, mon)[1])


def _start(seat) -> date | None:
    if seat.seat_start_date:
        return seat.seat_start_date
    return timezone.localdate(seat.joined_at) if seat.joined_at else None


def _end(seat) -> date | None:
    """The day the seat ended; None while it runs. A removed seat with no day ends at ``date.min`` (skipped)."""
    if seat.status == ClassroomMembership.STATUS_REMOVED:
        return seat.seat_left_on or date.min
    return None


def _seats(first: date, last: date) -> list:
    """Every student seat (not a demo) in a group with a teacher that was running at some point in the month."""
    out = []
    for seat in (
        ClassroomMembership.objects.filter(role=ClassroomMembership.ROLE_STUDENT, classroom__teacher__isnull=False)
        .exclude(seat_status=ClassroomMembership.SEAT_TRIAL)
        .select_related("classroom__teacher", "user")
    ):
        start, end = _start(seat), _end(seat)
        if end == date.min or start is None or start > last or (end is not None and end < first):
            continue
        out.append(seat)
    return out


def _closed_groups(rooms) -> dict[int, date | None]:
    """``{class id: its last leaving day}`` for the closed (archived) groups among ``rooms``."""
    ids = [r.pk for r in rooms if not r.is_active]
    if not ids:
        return {}
    last = dict(
        ClassroomMembership.objects.filter(classroom_id__in=ids, role=ClassroomMembership.ROLE_STUDENT)
        .values("classroom_id").annotate(day=Max("seat_left_on")).values_list("classroom_id", "day")
    )
    return {pk: last.get(pk) for pk in ids}


def midterm_verdict(classroom, student, left_on: date) -> dict | None:
    """The midterm rule for one leave, or None when it does not apply (no fail in the window, or no figure to judge)."""
    from django.db.models.functions import Coalesce

    from midterms.admin_report import classroom_midterm_ids
    from midterms.models import MidtermOutcome
    from midterms.stats import month_key_for

    from .performance import classroom_tallies

    ids = classroom_midterm_ids(classroom.pk)
    if not ids:
        return None
    day_end = timezone.make_aware(datetime.combine(left_on + timedelta(days=1), time.min))
    latest = (
        MidtermOutcome.objects.filter(midterm_id__in=ids, student=student)
        .annotate(sat_at=Coalesce("attempt__completed_at", "decided_at"))
        .filter(sat_at__lt=day_end)
        .select_related("midterm")
        .order_by("-sat_at", "-pk")
        .first()
    )
    if latest is None or latest.passed:
        return None
    sat_on = timezone.localdate(latest.sat_at)
    if sat_on < left_on - timedelta(days=MIDTERM_WINDOW_DAYS):
        return None
    month = month_key_for(classroom.pk, latest.midterm_id) or f"{sat_on.year:04d}-{sat_on.month:02d}"
    first, last = month_range(month)
    tally = classroom_tallies(classroom, [student], day=last).get(student.pk)
    rate = tally.as_payload(first)["rate"] if tally else None
    if rate is None:
        return None
    return {
        "midterm": latest.midterm.title,
        "score": latest.score,
        "pass_mark": latest.pass_mark,
        "month": month,
        "performance": rate,
        "teacher_fault": rate >= MIDTERM_PERFORMANCE_BAR,
    }


def _reason_payload(leave: SeatLeave | None) -> dict | None:
    if leave is None or leave.reason_id is None:
        return None
    return {"id": leave.reason_id, "text": leave.reason.text, "teacher_fault": leave.reason.teacher_fault}


def month_report(month: str, *, teacher_id: int | None = None) -> dict:
    """``{month, rows, total}`` — a row per teacher who had students this month, each with its leavers.

    ``teacher_id``: that teacher's row alone (their profile's Performans tab); the other teachers' seats are still read,
    so a move to another teacher is still seen as one.
    """
    first, last = month_range(month)
    seats = _seats(first, last)
    closed = _closed_groups({s.classroom for s in seats if teacher_id is None or s.classroom.teacher_id == teacher_id})
    leaves = {
        (r.classroom_id, r.student_id, r.left_on): r
        for r in SeatLeave.objects.filter(left_on__gte=first, left_on__lte=last).select_related("reason")
    }
    by_teacher: dict[int, dict[int, list]] = defaultdict(lambda: defaultdict(list))
    every_seat: dict[int, list] = defaultdict(list)
    for seat in seats:
        if teacher_id is None or seat.classroom.teacher_id == teacher_id:
            by_teacher[seat.classroom.teacher_id][seat.user_id].append(seat)
        every_seat[seat.user_id].append(seat)

    rows = []
    totals: dict[str, int] = defaultdict(int)
    for teacher_id, students in by_teacher.items():
        teacher = next(iter(students.values()))[0].classroom.teacher
        counts: dict[str, int] = defaultdict(int)
        leavers = []
        for student_id, mine in students.items():
            counts["total"] += 1
            counts["at_start" if any(_start(s) < first for s in mine) else "joined"] += 1
            if any(_end(s) is None or _end(s) > last for s in mine):
                continue
            seat = max(mine, key=lambda s: (_end(s), s.pk))
            left_on, room, student = _end(seat), seat.classroom, seat.user
            moved = next(
                (
                    s for s in every_seat[student_id]
                    if s.classroom.teacher_id != teacher_id
                    and left_on - timedelta(days=1) <= _start(s) <= left_on + timedelta(days=3)
                ),
                None,
            )
            leave = leaves.get((room.pk, student_id, left_on))
            midterm = None
            if closed.get(room.pk) and left_on >= closed[room.pk] - timedelta(days=CLOSING_SLACK_DAYS):
                state = CLOSED
            else:
                midterm = midterm_verdict(room, student, left_on)
                if midterm is not None:
                    state = FAULT if midterm["teacher_fault"] else NOT_FAULT
                elif leave is not None and leave.reason_id is not None:
                    state = FAULT if leave.reason.teacher_fault else NOT_FAULT
                else:
                    state = NONE
            counts[state] += 1
            leavers.append({
                "student": {"id": student_id, "name": display_name(student)},
                "classroom": {"id": room.pk, "name": room.name},
                "left_on": iso(left_on),
                "state": state,
                "reason": _reason_payload(leave),
                "note": leave.note if leave else "",
                "moved_to": (
                    {"id": moved.classroom_id, "name": moved.classroom.name, "teacher": display_name(moved.classroom.teacher)}
                    if moved else None
                ),
                "midterm": midterm,
            })
        row = _row(teacher_id, display_name(teacher), counts)
        leavers.sort(key=lambda r: (r["left_on"], r["student"]["name"].casefold()))
        row["leavers"] = leavers
        rows.append(row)
        for key in ("total", "at_start", "joined", FAULT, NOT_FAULT, NONE, CLOSED):
            totals[key] += counts[key]
    rows.sort(key=lambda r: (r["ltv"] is None, r["ltv"] if r["ltv"] is not None else 0, r["teacher"]["name"].casefold()))
    return {"month": month, "rows": rows, "total": _row(None, "Jami", totals)}


def _row(teacher_id, name, counts) -> dict:
    total, closed = counts["total"], counts[CLOSED]
    left = counts[FAULT] + counts[NOT_FAULT] + counts[NONE]
    kept = total - closed - left
    counted = kept + counts[FAULT]
    return {
        "teacher": {"id": teacher_id, "name": name},
        "at_start": counts["at_start"],
        "joined": counts["joined"],
        "total": total,
        "left": {FAULT: counts[FAULT], NOT_FAULT: counts[NOT_FAULT], NONE: counts[NONE], CLOSED: closed},
        "kept": kept,
        "counted": counted,
        "ltv": round(100.0 * kept / counted, 1) if counted else None,
    }


def ltv_by_teacher(month: str) -> dict[int, float | None]:
    """``{teacher id: LTV}`` for the month — what O'qituvchi ulushi shows beside each share."""
    return {r["teacher"]["id"]: r["ltv"] for r in month_report(month)["rows"]}


class LeaveRefused(ValueError):
    pass


def set_reason(*, classroom_id, student_id, left_on, reason_id, by) -> SeatLeave:
    """Pick (or clear, with no ``reason_id``) the reason for one ended seat, after the fact (the LTV page)."""
    from office.models import Reason

    room = Classroom.objects.filter(pk=classroom_id).first()
    if room is None:
        raise LeaveRefused("Guruh topilmadi.")
    ended = ClassroomMembership.objects.filter(
        classroom=room, user_id=student_id, role=ClassroomMembership.ROLE_STUDENT,
        status=ClassroomMembership.STATUS_REMOVED, seat_left_on=left_on,
    ).exists()
    if not ended:
        raise LeaveRefused("Bu o'quvchi shu kuni bu guruhdan chiqmagan.")
    reason = None
    if reason_id not in (None, ""):
        reason = Reason.objects.filter(pk=reason_id, kind=Reason.Kind.LEAVE).first()
        if reason is None:
            raise LeaveRefused("Sabab topilmadi.")
    row, _ = SeatLeave.objects.update_or_create(
        classroom=room, student_id=student_id, left_on=left_on,
        defaults={"reason": reason, "note": reason.text if reason else "", "set_by": by},
    )
    leaves_changed()
    return row

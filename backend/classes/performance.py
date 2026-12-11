"""A student's performance for one calendar month: attendance half, homework half (owner, 2026-12-11).

    performance = 50% x attendance%  +  50% x homework%

**Attendance** — the lessons of the month the student was there for, out of the lessons held while they were in
the group. Came and came late both count as there; an excused absence leaves the count altogether; absent is 0.
A student who joined on the 15th is measured from the 15th: seven lessons out of seven is 100, never 7 of 13.

**Homework** — every homework of the group that fell due this month, on or after the day the student joined, and
whose deadline has passed. Each one is scored by ``rewards.homework.bundle_percent``, the formula the points ledger
already pays by: its parts share it equally (three assessments: a third each) and an assessment counts the share
of its questions answered right (2 of 10 = 20% of its third). The homework half is the mean of those percents.
A homework still open does not pull the figure down while the student can still do it.

One half missing (no register yet, no homework due yet) leaves the other alone, as ``progress.combined_rate``
already decides for the student's own progress page; neither half is "—", never 0.

The registers are read whether or not they were finalized, as ``progress._attendance_for`` reads them and for the
same reason: nobody finalizes them.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from datetime import date

from django.utils import timezone

from .models import Assignment, ClassroomMembership
from .models_attendance import AttendanceRecord
from .progress import combined_rate

_CAME = frozenset({AttendanceRecord.STATUS_PRESENT, AttendanceRecord.STATUS_LATE})


@dataclass
class Tally:
    """One student's month in one group (or several groups added together)."""

    attended: int = 0
    #: Lessons that count: every marked lesson but the excused ones.
    lessons: int = 0
    homework_percents: list[float] = field(default_factory=list)

    def add(self, other: "Tally") -> None:
        self.attended += other.attended
        self.lessons += other.lessons
        self.homework_percents += other.homework_percents

    def as_payload(self, month: date) -> dict:
        attendance = round(100.0 * self.attended / self.lessons, 1) if self.lessons else None
        homework = (
            round(sum(self.homework_percents) / len(self.homework_percents), 1) if self.homework_percents else None
        )
        rate, _basis = combined_rate(attendance, homework)
        return {
            "month": month.strftime("%Y-%m"),
            "rate": rate,
            "attendance_rate": attendance,
            "attended": self.attended,
            "lessons": self.lessons,
            "homework_rate": homework,
            "homework_count": len(self.homework_percents),
        }


def month_bounds(day: date) -> tuple[date, date]:
    """The calendar month ``day`` falls in: its first and last day."""
    last = calendar.monthrange(day.year, day.month)[1]
    return day.replace(day=1), day.replace(day=last)


def _joined_on(membership) -> date | None:
    """The day the student's seat began: lc-up's start date where it keeps one, else the day they joined here."""
    if membership.seat_start_date:
        return membership.seat_start_date
    if membership.joined_at:
        return timezone.localdate(membership.joined_at)
    return None


def _homework_due(classroom, start: date, end: date, now) -> list:
    """Published homework of the group (not classwork) that fell due between ``start`` and ``end`` and is past due."""
    from .analytics import _academic_assignments

    out = []
    for a in _academic_assignments(classroom):
        if a.category == Assignment.CATEGORY_CLASSWORK or a.status != Assignment.STATUS_PUBLISHED or a.due_at is None:
            continue
        if a.due_at <= now and start <= timezone.localdate(a.due_at) <= end:
            out.append(a)
    return out


def classroom_tallies(classroom, students, *, day: date | None = None) -> dict[int, Tally]:
    """``{student id: Tally}`` for each of ``students`` in this group, over the month ``day`` falls in (today).

    ``students`` are users; the day each one's month starts is read from their seat in this group.
    """
    from rewards.homework import bundle_percent

    from .grade_composition import _settlement_cutoff

    day = day or timezone.localdate()
    now = timezone.now()
    month_start, month_end = month_bounds(day)
    end = min(month_end, day)
    by_id = {s.pk: s for s in students}
    if not by_id:
        return {}
    starts = dict.fromkeys(by_id, month_start)
    # Later seats overwrite earlier ones: a student who left and came back is measured from coming back.
    for m in ClassroomMembership.objects.filter(
        classroom=classroom, user_id__in=list(by_id), role=ClassroomMembership.ROLE_STUDENT
    ).order_by("joined_at", "id"):
        joined = _joined_on(m)
        starts[m.user_id] = max(month_start, joined) if joined else month_start

    tallies = {sid: Tally() for sid in by_id}
    for sid, status, on in AttendanceRecord.objects.filter(
        session__classroom=classroom, student_id__in=list(by_id), session__date__gte=month_start, session__date__lte=end
    ).values_list("student_id", "status", "session__date"):
        if on < starts[sid] or status == AttendanceRecord.STATUS_EXCUSED:
            continue
        tallies[sid].lessons += 1
        tallies[sid].attended += int(status in _CAME)

    homework = _homework_due(classroom, month_start, end, now)
    cutoffs = {a.pk: _settlement_cutoff(a) for a in homework}
    for sid, student in by_id.items():
        for a in homework:
            if timezone.localdate(a.due_at) < starts[sid]:
                continue
            percent = bundle_percent(a, student, cutoffs[a.pk])
            if percent is not None:
                tallies[sid].homework_percents.append(max(0.0, min(100.0, float(percent))))
    return tallies


def classroom_performance(classroom, students, *, day: date | None = None) -> dict[int, dict]:
    """``{student id: payload}`` — each student's month in this group, as the group's list shows it."""
    day = day or timezone.localdate()
    month = month_bounds(day)[0]
    return {sid: t.as_payload(month) for sid, t in classroom_tallies(classroom, students, day=day).items()}


def student_performance(student, classrooms, *, day: date | None = None) -> dict:
    """One student's month across their groups, added together: every lesson and every homework counts once."""
    day = day or timezone.localdate()
    total = Tally()
    for room in classrooms:
        tally = classroom_tallies(room, [student], day=day).get(student.pk)
        if tally:
            total.add(tally)
    return total.as_payload(month_bounds(day)[0])


# ── Every month since the student came (the profile's Performans tab, owner 2026-12-11) ─────────────────────────────


def _seat_spans(student) -> dict[int, list[tuple[date, date | None]]]:
    """``{class id: [(first day, last day or None while it runs)]}`` — each of the student's seats, demo ones too."""
    spans: dict[int, list] = {}
    for m in ClassroomMembership.objects.filter(user=student, role=ClassroomMembership.ROLE_STUDENT).order_by("joined_at", "id"):
        start = _joined_on(m)
        if start is None:
            continue
        end = m.seat_left_on if m.status == ClassroomMembership.STATUS_REMOVED else None
        if m.status == ClassroomMembership.STATUS_REMOVED and end is None:
            continue  # a seat ended on a day nobody knows: nothing to measure it by
        spans.setdefault(m.classroom_id, []).append((start, end))
    return spans


def _within(day: date, spans) -> bool:
    return any(start <= day and (end is None or day <= end) for start, end in spans)


def _months(first: date, last: date) -> list[date]:
    out, cur = [], first.replace(day=1)
    while cur <= last:
        out.append(cur)
        cur = date(cur.year + (cur.month == 12), cur.month % 12 + 1, 1)
    return out


def student_history(student, *, day: date | None = None) -> dict:
    """The student's performance month by month, from the month they first came to this one, with the facts behind
    each month: every lesson marked (and whether it counted) and every homework due (and what it scored).

    The same rules as the month figure: late = came, excused out, a seat counts from its first day to its last, a
    homework only once its deadline has passed. ``overall`` adds every month together.
    """
    from rewards.homework import bundle_percent

    from .analytics import _academic_assignments
    from .grade_composition import _settlement_cutoff
    from .models import Classroom

    day = day or timezone.localdate()
    now = timezone.now()
    spans = _seat_spans(student)
    if not spans:
        return {"since": None, "overall": None, "months": []}
    first = min(start for seats in spans.values() for start, _end in seats)
    rooms = {r.pk: r for r in Classroom.objects.filter(pk__in=list(spans))}

    months = {m: {"tally": Tally(), "groups": {}, "lessons": [], "homework": []} for m in _months(first, day)}

    def bucket(on: date, room) -> tuple[dict, Tally] | None:
        month = months.get(on.replace(day=1))
        if month is None:
            return None
        group = month["groups"].setdefault(room.pk, Tally())
        return month, group

    for record in (
        AttendanceRecord.objects.filter(student=student, session__classroom_id__in=list(rooms), session__date__gte=first,
                                        session__date__lte=day)
        .select_related("session").order_by("session__date", "pk")
    ):
        on, room = record.session.date, rooms[record.session.classroom_id]
        if not _within(on, spans[room.pk]):
            continue
        slot = bucket(on, room)
        if slot is None:
            continue
        month, group = slot
        counted = record.status != AttendanceRecord.STATUS_EXCUSED
        came = record.status in _CAME
        if counted:
            for t in (month["tally"], group):
                t.lessons += 1
                t.attended += int(came)
        month["lessons"].append({
            "date": on.isoformat(), "group": {"id": room.pk, "name": room.name}, "status": record.status, "counted": counted,
        })

    for room in rooms.values():
        for a in _academic_assignments(room):
            if a.category == Assignment.CATEGORY_CLASSWORK or a.status != Assignment.STATUS_PUBLISHED or a.due_at is None:
                continue
            due = timezone.localdate(a.due_at)
            if a.due_at > now or due < first or due > day or not _within(due, spans[room.pk]):
                continue
            slot = bucket(due, room)
            if slot is None:
                continue
            month, group = slot
            percent = bundle_percent(a, student, _settlement_cutoff(a))
            if percent is not None:
                percent = round(max(0.0, min(100.0, float(percent))), 1)
                month["tally"].homework_percents.append(percent)
                group.homework_percents.append(percent)
            month["homework"].append({
                "id": a.pk, "title": a.title, "group": {"id": room.pk, "name": room.name}, "due": due.isoformat(),
                "percent": percent,
            })

    overall = Tally()
    out = []
    for start in sorted(months, reverse=True):
        month = months[start]
        overall.add(month["tally"])
        payload = month["tally"].as_payload(start)
        payload["groups"] = sorted(
            ({"id": pk, "name": rooms[pk].name, **t.as_payload(start)} for pk, t in month["groups"].items()),
            key=lambda g: g["name"].casefold(),
        )
        payload["facts"] = {
            "lessons": sorted(month["lessons"], key=lambda r: (r["date"], r["group"]["name"]), reverse=True),
            "homework": sorted(month["homework"], key=lambda r: (r["due"], r["title"]), reverse=True),
        }
        out.append(payload)
    total = overall.as_payload(first)
    total.pop("month")
    return {"since": first.isoformat(), "overall": total, "months": out}

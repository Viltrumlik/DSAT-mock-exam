"""A teacher's month by month: their students' performance (the mean of each one's month) and the month's LTV.

The teacher profile's Performans tab (owner 2026-12-11: "o'qituvchi profiliga ham shunday tab qo'shing", answered
"O'quvchilar o'rtachasi + LTV"). A teacher has no figure of their own: they are measured by their students.

* **The months** run from the first seat in any of their groups to today, newest first: the students in the groups
  that month, and the LTV row (``classes.teacher_ltv``: this month afresh; a past month cached under a fingerprint of
  its seats, leaves and reason rules, so it is never stale).
* **A month's performance** is the dear part — every homework of every student goes through
  ``rewards.homework.bundle_percent``; 148 students over three months took 14.6 s on prod (2026-12-11). So it is its
  own request, one month at a time, and kept in the cache: a past month for a day, this month for 15 minutes.
* **Students**: the group's student seats, demo seats left out (as LTV's base). A seat counts from its first day to
  its last; the month's rules are ``classes.performance``'s (late = came, excused out, homework once past due).
* **Average**: the mean over the students who have a figure that month; a student with no lesson and no homework due
  yet is listed with "—" and left out of the mean. A student in two of the teacher's groups counts once.

The groups are the teacher's by ``Classroom.teacher`` today: a group handed to another teacher moves with its history.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone

from users.people_detail import display_name

from .models import Classroom, ClassroomMembership
from .models_attendance import AttendanceRecord
from .performance import _CAME, Tally, _homework_due, _joined_on, _months, _within, month_bounds

#: Bump when the payload's shape changes, so no stale shape is served from the cache.
CACHE_VERSION = 1
PAST_MONTH_TTL = 24 * 3600
THIS_MONTH_TTL = 15 * 60


def _room_spans(room) -> dict[int, list[tuple[date, date | None]]]:
    """``{student id: [(first day, last day or None)]}`` for the group's student seats, demo seats left out."""
    spans: dict[int, list] = defaultdict(list)
    for m in (
        ClassroomMembership.objects.filter(classroom=room, role=ClassroomMembership.ROLE_STUDENT)
        .exclude(seat_status=ClassroomMembership.SEAT_TRIAL)
        .order_by("joined_at", "id")
    ):
        start = _joined_on(m)
        end = m.seat_left_on if m.status == ClassroomMembership.STATUS_REMOVED else None
        if start is None or (m.status == ClassroomMembership.STATUS_REMOVED and end is None):
            continue
        spans[m.user_id].append((start, end))
    return dict(spans)


def _overlaps(spans, first: date, last: date) -> bool:
    return any(start <= last and (end is None or end >= first) for start, end in spans)


def room_month(room, first: date, last: date, *, day: date, now) -> dict[int, Tally]:
    """``{student id: Tally}`` for every student seated in ``room`` at some point of the month ``first``–``last``."""
    from rewards.homework import bundle_percent

    from .grade_composition import _settlement_cutoff

    spans = {sid: s for sid, s in _room_spans(room).items() if _overlaps(s, first, last)}
    if not spans:
        return {}
    end = min(last, day)
    tallies = {sid: Tally() for sid in spans}
    for sid, status, on in AttendanceRecord.objects.filter(
        session__classroom=room, student_id__in=list(spans), session__date__gte=first, session__date__lte=end
    ).values_list("student_id", "status", "session__date"):
        if status == AttendanceRecord.STATUS_EXCUSED or not _within(on, spans[sid]):
            continue
        tallies[sid].lessons += 1
        tallies[sid].attended += int(status in _CAME)

    students = {u.pk: u for u in get_user_model().objects.filter(pk__in=list(spans))}
    for a in _homework_due(room, first, end, now):
        due = timezone.localdate(a.due_at)
        cutoff = _settlement_cutoff(a)
        for sid, student in students.items():
            if not _within(due, spans[sid]):
                continue
            percent = bundle_percent(a, student, cutoff)
            if percent is not None:
                tallies[sid].homework_percents.append(max(0.0, min(100.0, float(percent))))
    return tallies


def _mean(values) -> float | None:
    values = [v for v in values if v is not None]
    return round(sum(values) / len(values), 1) if values else None


def _summary(rows: list[dict]) -> dict:
    """The mean of the students' figures (each a student's own month), and how many had one."""
    return {
        "rate": _mean(r["rate"] for r in rows),
        "attendance_rate": _mean(r["attendance_rate"] for r in rows),
        "homework_rate": _mean(r["homework_rate"] for r in rows),
        "rated": sum(1 for r in rows if r["rate"] is not None),
        "students": len(rows),
    }


def _student_row(sid: int, name: str, tally: Tally, first: date) -> dict:
    row = tally.as_payload(first)
    row.pop("month")
    return {"id": sid, "name": name, **row}


def _compute_month(teacher, month: str, day: date) -> dict:
    from .teacher_ltv import month_range

    first, last = month_range(month)
    now = timezone.now()
    groups = []
    together: dict[int, Tally] = {}
    for room in Classroom.objects.filter(teacher=teacher).order_by("name"):
        tallies = room_month(room, first, last, day=day, now=now)
        if not tallies:
            continue
        names = {u.pk: display_name(u) for u in get_user_model().objects.filter(pk__in=list(tallies))}
        rows = sorted(
            (_student_row(sid, names.get(sid, ""), t, first) for sid, t in tallies.items()),
            key=lambda r: (r["rate"] is None, r["rate"] if r["rate"] is not None else 0, r["name"].casefold()),
        )
        groups.append({"id": room.pk, "name": room.name, "active": room.is_active, **_summary(rows), "student_rows": rows})
        for sid, t in tallies.items():
            together.setdefault(sid, Tally()).add(t)
    whole = [_student_row(sid, "", t, first) for sid, t in together.items()]
    return {"month": month, **_summary(whole), "groups": groups}


def teacher_month(teacher, month: str, *, day: date | None = None) -> dict:
    """One month of the teacher's students: the means, and each group with each student's own figure. Cached."""
    day = day or timezone.localdate()
    this_month = f"{day.year:04d}-{day.month:02d}"
    key = f"teacher-perf:v{CACHE_VERSION}:{teacher.pk}:{month}:{day.isoformat() if month == this_month else 'past'}"
    hit = cache.get(key)
    if hit is not None:
        return hit
    out = _compute_month(teacher, month, day)
    cache.set(key, out, THIS_MONTH_TTL if month == this_month else PAST_MONTH_TTL)
    return out


def _ltv_fingerprint(first: date, last: date) -> str:
    """What a month's LTV is made of, cheaply: the student seats that touch it (how many, which, which ended, which
    are demo), the leaves recorded in it, and the leave-reason rules. Any change there changes the key."""
    import hashlib

    from django.db.models import Count, Max, Q, Sum

    from office.models import Reason

    from .models_leave import SeatLeave

    seats = ClassroomMembership.objects.filter(role=ClassroomMembership.ROLE_STUDENT).filter(
        Q(seat_left_on__isnull=True) | Q(seat_left_on__gte=first)
    ).aggregate(
        n=Count("id"), ids=Sum("id"), rooms=Sum("classroom_id"),
        ended=Count("id", filter=Q(status=ClassroomMembership.STATUS_REMOVED)),
        left=Max("seat_left_on"), trial=Count("id", filter=Q(seat_status=ClassroomMembership.SEAT_TRIAL)),
        late_start=Count("id", filter=Q(seat_start_date__gt=first)),
    )
    leaves = SeatLeave.objects.filter(left_on__gte=first, left_on__lte=last).aggregate(n=Count("id"), at=Max("updated_at"))
    rules = list(Reason.objects.filter(kind=Reason.Kind.LEAVE).order_by("id").values_list("id", "teacher_fault", "text"))
    return hashlib.sha1(repr((sorted(seats.items()), sorted(leaves.items()), rules)).encode()).hexdigest()[:16]


def ltv_rows(month: str, *, this_month: bool) -> dict:
    """``{teacher id: LTV row}`` for the month — every teacher's at once (``teacher_ltv.month_report``, ~0.5 s on prod).
    This month is always worked out afresh, as the LTV page does; a past month is cached under a fingerprint of what
    it is made of (``_ltv_fingerprint``), so a seat, a leave or a reason changed later is seen at once."""
    from .teacher_ltv import month_range, month_report

    def compute():
        return {row["teacher"]["id"]: row for row in month_report(month)["rows"]}

    if this_month:
        return compute()
    first, last = month_range(month)
    key = f"teacher-perf-ltv:v{CACHE_VERSION}:{month}:{_ltv_fingerprint(first, last)}"
    hit = cache.get(key)
    if hit is None:
        hit = compute()
        cache.set(key, hit, PAST_MONTH_TTL)
    return hit


def teacher_months(teacher, *, day: date | None = None, with_ltv: bool = True) -> dict:
    """``{since, months}``: each month from the first seat in the teacher's groups to today, newest first — how many
    students they had, and (``with_ltv``) the month's LTV row with its leavers. Performance comes per month."""
    day = day or timezone.localdate()
    this_month = f"{day.year:04d}-{day.month:02d}"
    spans_by_room = [_room_spans(room) for room in Classroom.objects.filter(teacher=teacher)]
    starts = [start for spans in spans_by_room for seats in spans.values() for start, _end in seats]
    if not starts:
        return {"since": None, "months": []}
    months = []
    for start in reversed(_months(min(starts), day)):
        last = month_bounds(start)[1]
        students = {sid for spans in spans_by_room for sid, seats in spans.items() if _overlaps(seats, start, last)}
        key = start.strftime("%Y-%m")
        row = ltv_rows(key, this_month=key == this_month).get(teacher.pk) if with_ltv else None
        months.append({"month": key, "students": len(students), "ltv": row})
    return {"since": min(starts).isoformat(), "months": months}

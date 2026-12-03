"""lc-up's student reports in the admin console (Hisobotlar › O'quvchilar and Student app; leaving lc-up, part 4).

Each report is one function that reads what the console already keeps and returns a plain dict. Read-only, and every
list query is bounded twice: by the period asked for and by the students or classes in scope, so a report costs the
same few queries whatever the size of the centre (``tests_students`` pins the counts).

The scope is the filter row's: a group, a teacher, a course (``"junior-ENGLISH"``). Without one it is every active
class. "A student" is a member of a class in scope whose place is live (``ClassroomMembership`` ACTIVE, any seat).

People, never money: these are ``view_people`` reports, so the risk report says that a student owes more than a
month's price and never how much.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, Max, Q, Sum
from django.utils import timezone

from access import constants as C
from classes.models import Assignment, Classroom, ClassroomMembership as M, SubmissionReview
from classes.models_attendance import AttendanceRecord as R
from classes.models_membership_audit import ClassroomMembershipEvent as Event
from users.people_detail import display_name

from .models import FollowUp, FollowUpReport

User = get_user_model()

#: The longest stretch one report covers.
MAX_DAYS = 366
#: Retention and the exam report go month by month; this many at most.
MAX_MONTHS = 12

LEVEL_LABEL = {"foundation": "Foundation", "junior": "Junior", "middle": "Middle", "senior": "Senior"}
SUBJECT_LABEL = {Classroom.SUBJECT_ENGLISH: "English", Classroom.SUBJECT_MATH: "Math"}

_STUDENT = M.ROLE_STUDENT
_ACTIVE = M.STATUS_ACTIVE


# ── scope, period, people ────────────────────────────────────────────────────


def course_key(level: str | None, subject: str | None) -> str:
    return f"{level or ''}-{subject or ''}"


def course_label(level: str | None, subject: str | None) -> str:
    """lc-up's course: "Junior English". A class with no level is its subject alone."""
    words = [LEVEL_LABEL.get(level or "", ""), SUBJECT_LABEL.get(subject or "", subject or "")]
    return " ".join(w for w in words if w) or "Kurssiz"


@dataclass(frozen=True)
class Scope:
    """The filter row: one group, one teacher, one course. Empty means every active class."""

    group: int | None = None
    teacher: int | None = None
    course: str = ""

    @property
    def narrowed(self) -> bool:
        return bool(self.group or self.teacher or self.course)

    def rooms(self, *, active_only: bool = True):
        qs = Classroom.objects.all()
        if self.group:
            qs = qs.filter(pk=self.group)
        elif active_only:
            qs = qs.filter(is_active=True)
        if self.teacher:
            qs = qs.filter(teacher_id=self.teacher)
        if self.course:
            level, _, subject = self.course.partition("-")
            qs = qs.filter(level=level, subject=subject)
        return qs


def bounds(start: date, end: date) -> tuple[datetime, datetime]:
    """The period's first moment and the moment after its last day, in the centre's time."""
    lo = timezone.make_aware(datetime.combine(start, time.min))
    hi = timezone.make_aware(datetime.combine(end + timedelta(days=1), time.min))
    return lo, hi


def month_keys(start: date, end: date) -> list[str]:
    keys, y, m = [], start.year, start.month
    while (y, m) <= (end.year, end.month):
        keys.append(f"{y:04d}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return keys


def month_bounds(key: str) -> tuple[date, date]:
    y, m = int(key[:4]), int(key[5:7])
    first = date(y, m, 1)
    nxt = date(y + (m == 12), m % 12 + 1, 1)
    return first, nxt - timedelta(days=1)


def _iso(value) -> str | None:
    return value.isoformat() if value else None


def _group(room) -> dict:
    teacher = room.teacher if room.teacher_id else None
    return {
        "id": room.pk,
        "name": room.name,
        "teacher": display_name(teacher) if teacher else "",
        "teacher_id": room.teacher_id,
        "course": course_label(room.level, room.subject),
    }


def _person(user) -> dict:
    return {"id": user.pk, "name": display_name(user), "phone": user.phone_number or ""}


def live_seats(scope: Scope) -> dict[int, dict]:
    """student id → the student and their live groups in scope, the groups by name. One query."""
    rows = (
        M.objects.filter(role=_STUDENT, status=_ACTIVE, classroom__in=scope.rooms())
        .select_related("user", "classroom__teacher")
        .order_by("classroom__name", "pk")
    )
    out: dict[int, dict] = {}
    for seat in rows:
        student = out.setdefault(seat.user_id, {**_person(seat.user), "groups": []})
        student["groups"].append(_group(seat.classroom))
    return out


def _room_ids(students: dict[int, dict]) -> set[int]:
    return {g["id"] for s in students.values() for g in s["groups"]}


def options() -> dict:
    """What the filter row offers: the active groups, their teachers and their courses. One query."""
    rooms = Classroom.objects.filter(is_active=True).select_related("teacher").order_by("name")
    groups, teachers, courses = [], {}, {}
    for room in rooms:
        groups.append({"id": room.pk, "name": room.name, "teacher_id": room.teacher_id, "course": course_key(room.level, room.subject)})
        if room.teacher_id:
            teachers[room.teacher_id] = display_name(room.teacher)
        courses[course_key(room.level, room.subject)] = course_label(room.level, room.subject)
    return {
        "groups": groups,
        "teachers": sorted(({"id": k, "name": v} for k, v in teachers.items()), key=lambda t: t["name"].lower()),
        "courses": sorted(({"key": k, "label": v} for k, v in courses.items()), key=lambda c: c["label"]),
    }


# ── 1. Ballar hisoboti (lc-up r07) ───────────────────────────────────────────

#: lc-up grades 1–5; ours are percentages. A percentage reads as lc-up's mark by these floors (5 A'lo, 4 Yaxshi,
#: 3 Qoniqarli, below that Past).
MARK_FLOORS = ((86.0, 5), (71.0, 4), (56.0, 3))


def mark_of(percent: float) -> int:
    for floor, mark in MARK_FLOORS:
        if percent >= floor:
            return mark
    return 2


def _grade(kind: str, title: str, percent: float, at) -> dict:
    percent = round(max(0.0, min(100.0, percent)), 1)
    return {"kind": kind, "title": title, "percent": percent, "mark": mark_of(percent), "at": _iso(at)}


def _grades(ids: list[int], room_ids: set[int], lo: datetime, hi: datetime) -> dict[int, list[dict]]:
    """Every score each student got in the period, as the person page shows them: homework and classwork marks,
    midterms, mocks and practice tests. Four queries."""
    from exams.models import TestAttempt
    from midterms.models import Midterm, MidtermAttempt
    from mocks.models import MockAttempt

    out: dict[int, list[dict]] = defaultdict(list)
    reviews = SubmissionReview.objects.filter(
        submission__student_id__in=ids,
        submission__assignment__classroom_id__in=room_ids,
        grade__isnull=False,
        reviewed_at__gte=lo,
        reviewed_at__lt=hi,
    ).values_list(
        "submission__student_id", "grade", "max_score", "submission__assignment__max_score",
        "submission__assignment__title", "submission__assignment__category", "reviewed_at",
    )
    for sid, grade, ceiling, fallback, title, category, at in reviews:
        top = ceiling if ceiling is not None else fallback
        if not top or float(top) <= 0:
            continue
        kind = "Sinf ishi" if category == Assignment.CATEGORY_CLASSWORK else "Uy vazifasi"
        out[sid].append(_grade(kind, title, 100.0 * float(grade) / float(top), at))

    for sid, score, paper, scale, title, at in MidtermAttempt.objects.filter(
        student_id__in=ids, is_completed=True, score__isnull=False, completed_at__gte=lo, completed_at__lt=hi
    ).values_list("student_id", "score", "paper_scale", "midterm__scoring_scale", "midterm__title", "completed_at"):
        top = 800 if (paper or scale) == Midterm.SCALE_800 else 100
        out[sid].append(_grade("Imtihon", title, 100.0 * score / top, at))

    for sid, total, title, at in MockAttempt.objects.filter(
        student_id__in=ids, is_completed=True, total_score__isnull=False, completed_at__gte=lo, completed_at__lt=hi
    ).values_list("student_id", "total_score", "mock__title", "completed_at"):
        out[sid].append(_grade("Mock", title, 100.0 * total / 1600, at))

    for sid, score, title, at in TestAttempt.objects.filter(
        student_id__in=ids, is_completed=True, score__isnull=False, completed_at__gte=lo, completed_at__lt=hi
    ).values_list("student_id", "score", "practice_test__title", "completed_at"):
        out[sid].append(_grade("Amaliy test", title or "Test", 100.0 * score / 800, at))

    for marks in out.values():
        marks.sort(key=lambda g: g["at"] or "")
    return out


RECENT_GRADES = 5


def scores_report(start: date, end: date, scope: Scope) -> dict:
    students = live_seats(scope)
    lo, hi = bounds(start, end)
    grades = _grades(list(students), _room_ids(students), lo, hi)
    rows, bands, averages = [], Counter(), []
    for sid, student in students.items():
        mine = grades.get(sid, [])
        average = round(sum(g["percent"] for g in mine) / len(mine), 1) if mine else None
        if average is not None:
            averages.append(average)
            bands[mark_of(average)] += 1
        rows.append({
            **student,
            "last": mine[-1] if mine else None,
            "average": average,
            "average_mark": mark_of(average) if average is not None else None,
            "recent": list(reversed(mine[-RECENT_GRADES:])),
            # Each mark's count, so the page asks "got a 2 at least N times" without the whole list.
            "marks": {str(k): v for k, v in sorted(Counter(g["mark"] for g in mine).items())},
            "graded": len(mine),
        })
    rows.sort(key=lambda r: (r["average"] is None, r["average"] if r["average"] is not None else 0, r["name"].lower()))
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "rows": rows,
        "summary": {
            "excellent": bands[5],
            "good": bands[4],
            "fair": bands[3],
            "poor": bands[2],
            "average": round(sum(averages) / len(averages), 1) if averages else None,
            "graded": len(averages),
            "students": len(rows),
        },
    }


# ── 2. Davomat (umumiy) (lc-up r08) ──────────────────────────────────────────

_MISSED = (R.STATUS_ABSENT, R.STATUS_EXCUSED)
_CAME = (R.STATUS_PRESENT, R.STATUS_LATE)
NO_REASON = "Sabab yo'q"
STREAK = 3


def attendance_report(start: date, end: date, scope: Scope) -> dict:
    """lc-up's "Davomat (umumiy)": per student and group, the marks of the period — the last one, how many lessons
    missed (an excused absence is a missed lesson with a reason, as lc-up's "Kelmadi · Kasal"), the reason given, and
    the longest run of missed lessons in a row. Rows are the pairs that missed at least one lesson."""
    from lcup.models import LcupAbsenceReason

    students = live_seats(scope)
    room_ids = _room_ids(students)
    records = (
        R.objects.filter(student_id__in=list(students), session__classroom_id__in=room_ids, session__date__range=(start, end))
        .order_by("session__date", "pk")
        .values_list("student_id", "session__classroom_id", "session__date", "status", "note", "lcup_reason_id")
    )
    reasons = dict(LcupAbsenceReason.objects.values_list("lcup_reason_id", "title"))
    pairs: dict[tuple[int, int], dict] = {}
    days: dict[date, Counter] = defaultdict(Counter)
    for sid, room_id, day, status, note, reason_id in records:
        p = pairs.setdefault((sid, room_id), {"missed": 0, "late": 0, "came": 0, "last": None, "reason": "", "run": 0, "streak": 0})
        p["last"] = {"date": day.isoformat(), "status": status}
        days[day][status] += 1
        if status in _MISSED:
            p["missed"] += 1
            p["run"] += 1
            p["streak"] = max(p["streak"], p["run"])
            p["reason"] = (reasons.get(reason_id, "") if reason_id else "") or note or ""
        else:
            p["run"] = 0
            p["came"] += 1
            if status == R.STATUS_LATE:
                p["late"] += 1

    rows = []
    for (sid, room_id), p in pairs.items():
        if not p["missed"]:
            continue
        student = students[sid]
        group = next((g for g in student["groups"] if g["id"] == room_id), None)
        rows.append({
            "id": sid, "name": student["name"], "phone": student["phone"], "group": group,
            "last": p["last"], "missed": p["missed"], "late": p["late"], "came": p["came"],
            "reason": p["reason"] or NO_REASON, "streak": p["streak"],
        })
    rows.sort(key=lambda r: (-r["missed"], -r["streak"], r["name"].lower()))
    marked = {sid for sid, _ in pairs}
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "rows": rows,
        "summary": {
            "missed": len({r["id"] for r in rows}),
            "came": len({sid for (sid, _), p in pairs.items() if p["came"]}),
            "unmarked": len(set(students) - marked),
            "at_risk": len({r["id"] for r in rows if r["streak"] >= STREAK}),
            "students": len(students),
        },
        "days": [
            {"date": d.isoformat(), "missed": sum(c[s] for s in _MISSED), "late": c[R.STATUS_LATE], "present": c[R.STATUS_PRESENT]}
            for d, c in sorted(days.items())
        ],
    }


# ── 3. Xavfli o'quvchilar (lc-up r09) ────────────────────────────────────────

#: The agreed rule (user, 2026-12-03): a student is at risk on ANY of these.
RISK_ABSENCES = 3  # more than this many lessons missed in the last 30 days
RISK_WINDOW_DAYS = 30
RISK_ATTENDANCE = 75.0  # this month's attendance below this, in per cent
MIDTERM_LOOKBACK_DAYS = 183  # "the last midterm" is looked for this far back

RISK_LABEL = {
    "absences": "Ko'p dars qoldirgan",
    "attendance": "Davomat past",
    "midterm": "Imtihondan o'tmagan",
    "debt": "Bir oydan ortiq qarz",
}


def _debts(ids: list[int]) -> dict[int, int]:
    """user id → what they owe, for those who owe: the ledger's balance once it is the master, lc-up's until then."""
    from billing import conf as billing_conf

    if billing_conf.ledger_is_ours():
        from billing.reads import balances_by_user

        return {uid: -total for uid, total in balances_by_user(ids).items() if total < 0}
    from lcup.models import LcupStudentLink

    return {
        uid: int(-balance)
        for uid, balance in LcupStudentLink.objects.filter(user_id__in=ids, deleted_in_lcup=False, balance__lt=0).values_list(
            "user_id", "balance"
        )
    }


def _monthly_prices(students: dict[int, dict], room_ids: set[int]) -> dict[int, int]:
    """user id → one month of every live group: the seat's own price where the ledger has the seat, else the group's."""
    from billing.models import Seat, SeatState

    rooms = dict(Classroom.objects.filter(pk__in=room_ids).values_list("pk", "monthly_price"))
    seats = {
        (uid, cid): personal if personal is not None else price
        for uid, cid, price, personal in Seat.objects.filter(account__user_id__in=list(students), classroom_id__in=room_ids)
        .exclude(state=SeatState.LEFT)
        .values_list("account__user_id", "classroom_id", "price", "personal_price")
    }
    return {
        sid: sum(seats.get((sid, g["id"]), rooms.get(g["id"]) or 0) or 0 for g in s["groups"])
        for sid, s in students.items()
    }


def _last_midterms(ids: list[int], on: date) -> dict[int, dict]:
    """Each student's latest midterm verdict, by when it was sat. One query."""
    from midterms.models import Midterm, MidtermOutcome

    since = timezone.make_aware(datetime.combine(on - timedelta(days=MIDTERM_LOOKBACK_DAYS), time.min))
    rows = MidtermOutcome.objects.filter(student_id__in=ids).filter(
        Q(attempt__completed_at__gte=since) | Q(attempt__isnull=True, decided_at__gte=since)
    ).values_list("student_id", "passed", "score", "scoring_scale", "midterm__title", "attempt__completed_at", "decided_at")
    latest: dict[int, tuple] = {}
    for sid, passed, score, scale, title, sat_at, decided_at in rows:
        when = sat_at or decided_at
        if sid not in latest or when > latest[sid][0]:
            top = 800 if scale == Midterm.SCALE_800 else 100
            latest[sid] = (when, {"title": title, "score": score, "scale": top, "passed": passed})
    return {sid: v for sid, (_, v) in latest.items()}


def risk_report(on: date, scope: Scope) -> dict:
    """lc-up's "Xavfli o'quvchilar" by the agreed rule (``RISK_*``), as of ``on``: missed lessons in the 30 days to it,
    attendance in its month, the last midterm, and a debt bigger than a month's price (said, never shown)."""
    students = live_seats(scope)
    ids = list(students)
    room_ids = _room_ids(students)
    since, month_start = on - timedelta(days=RISK_WINDOW_DAYS - 1), on.replace(day=1)
    missed_30: Counter = Counter()
    month: dict[int, Counter] = defaultdict(Counter)
    for sid, day, status in R.objects.filter(
        student_id__in=ids, session__classroom_id__in=room_ids, session__date__range=(min(since, month_start), on)
    ).values_list("student_id", "session__date", "status"):
        if day >= since and status in _MISSED:
            missed_30[sid] += 1
        if day >= month_start:
            month[sid][status] += 1
    midterms = _last_midterms(ids, on)
    debts = _debts(ids)
    prices = _monthly_prices(students, room_ids) if debts else {}

    rows, hits = [], Counter()
    for sid, student in students.items():
        c = month.get(sid, Counter())
        counted = c[R.STATUS_PRESENT] + c[R.STATUS_LATE] + c[R.STATUS_ABSENT]  # excused stays out of the rate
        rate = round(100.0 * (c[R.STATUS_PRESENT] + c[R.STATUS_LATE]) / counted, 1) if counted else None
        last = midterms.get(sid)
        reasons = []
        if missed_30[sid] > RISK_ABSENCES:
            reasons.append({"code": "absences", "label": f"{missed_30[sid]} ta dars qoldirgan"})
        if rate is not None and rate < RISK_ATTENDANCE:
            reasons.append({"code": "attendance", "label": f"Davomat {rate:g}%"})
        if last is not None and last["passed"] is False:
            reasons.append({"code": "midterm", "label": "Imtihondan o'tmagan"})
        if sid in debts and prices.get(sid, 0) > 0 and debts[sid] > prices[sid]:
            reasons.append({"code": "debt", "label": RISK_LABEL["debt"]})
        if not reasons:
            continue
        hits.update(r["code"] for r in reasons)
        rows.append({**student, "reasons": reasons, "attendance": rate, "missed_30": missed_30[sid], "midterm": last})
    rows.sort(key=lambda r: (-len(r["reasons"]), r["attendance"] if r["attendance"] is not None else 101, r["name"].lower()))
    return {
        "on": on.isoformat(),
        "rule": {
            "absences": RISK_ABSENCES, "window_days": RISK_WINDOW_DAYS, "attendance": RISK_ATTENDANCE,
        },
        "rows": rows,
        "summary": {"total": len(rows), **{code: hits[code] for code in RISK_LABEL}, "students": len(students)},
    }


# ── 4. Guruhdan chiqish sabablari (lc-up r10) ────────────────────────────────

NO_LEFT_REASON = "Sabab belgilanmagan"
TRANSFER_REASON = "Boshqa guruhga o'tdi"
#: A removal with a join to another group this close to it is a move, not a leaving.
TRANSFER_DAYS = 2
SYSTEM_ACTOR = "Tizim"


def left_report(start: date, end: date, scope: Scope) -> dict:
    """lc-up's "Guruhdan o'chirilgan talabalar": every removal of a student from a group in the period (the
    membership history, ``ClassroomMembershipEvent``), who did it, the seat's state, and why.

    lc-up asks for a reason when a student leaves; we never did. So the reason is what a member of staff wrote on the
    row (the ``chiqish`` follow-up of that month), else the history's note, else a move to another group when the
    student joined one within two days, else "Sabab belgilanmagan"."""
    lo, hi = bounds(start, end)
    events = Event.objects.filter(action=Event.ACTION_REMOVED, new_role=_STUDENT, created_at__gte=lo, created_at__lt=hi)
    if scope.narrowed:
        events = events.filter(classroom__in=scope.rooms(active_only=False))
    events = list(events.select_related("classroom__teacher", "student").order_by("-created_at", "-pk"))
    student_ids = {e.student_id for e in events if e.student_id}
    room_ids = {e.classroom_id for e in events if e.classroom_id}
    seats = {
        (cid, uid): (status, seat)
        for cid, uid, status, seat in M.objects.filter(classroom_id__in=room_ids, user_id__in=student_ids).values_list(
            "classroom_id", "user_id", "status", "seat_status"
        )
    }
    joins: dict[int, list[tuple[int | None, datetime]]] = defaultdict(list)
    for uid, cid, at in Event.objects.filter(
        action__in=(Event.ACTION_ADDED, Event.ACTION_REINSTATED), new_role=_STUDENT, student_id__in=student_ids,
        created_at__gte=lo - timedelta(days=TRANSFER_DAYS), created_at__lt=hi + timedelta(days=TRANSFER_DAYS),
    ).values_list("student_id", "classroom_id", "created_at"):
        joins[uid].append((cid, at))
    notes = {
        (uid, month): note
        for uid, month, note in FollowUp.objects.filter(
            report=FollowUpReport.LEFT, student_id__in=student_ids, month__in=month_keys(start, end)
        ).values_list("student_id", "month", "note")
    }

    rows, reasons, states = [], Counter(), Counter()
    for e in events:
        local = timezone.localtime(e.created_at)
        month = local.strftime("%Y-%m")
        status, seat = seats.get((e.classroom_id, e.student_id), (None, None))
        state = "returned" if status == _ACTIVE else (seat or M.SEAT_ACTIVE)
        moved = any(
            cid != e.classroom_id and abs((at - e.created_at).total_seconds()) <= TRANSFER_DAYS * 86400
            for cid, at in joins.get(e.student_id, ())
        )
        written = (notes.get((e.student_id, month)) or "").strip()
        reason = written or (e.note or "").strip() or (TRANSFER_REASON if moved else NO_LEFT_REASON)
        group = _group(e.classroom) if e.classroom_id else {"id": None, "name": e.classroom_name, "teacher": "", "teacher_id": None, "course": ""}
        person = _person(e.student) if e.student_id else {"id": None, "name": e.student_name, "phone": ""}
        rows.append({
            "event": e.pk, **person, "group": group, "at": local.isoformat(), "month": month,
            "state": state, "reason": reason, "reason_written": bool(written), "by": e.actor_name or SYSTEM_ACTOR,
        })
        reasons[reason] += 1
        states[state] += 1
    by_reason = [{"label": k, "count": v} for k, v in sorted(reasons.items(), key=lambda kv: (-kv[1], kv[0]))]
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "rows": rows,
        "summary": {
            "total": len(rows),
            "active": states[M.SEAT_ACTIVE],
            "trial": states[M.SEAT_TRIAL],
            "frozen": states[M.SEAT_FROZEN],
            "returned": states["returned"],
            "students": len({r["id"] or f"n:{r['name']}" for r in rows}),
            "top_reason": by_reason[0] if by_reason else None,
        },
        "by_reason": by_reason,
    }


# ── 5. Retention (lc-up r11) ─────────────────────────────────────────────────

TENURE_BUCKETS = (("1 oydan kam", 0, 1), ("1–3 oy", 1, 3), ("3–6 oy", 3, 6), ("6–12 oy", 6, 12), ("1 yil+", 12, 10_000))


@dataclass
class _Stay:
    start: date
    end: date | None  # the day they left; gone from then on
    course: str
    teacher_id: int | None

    def holds(self, day: date) -> bool:
        return self.start <= day and (self.end is None or day < self.end)


def _stays(scope: Scope, until: date) -> dict[int, list[_Stay]]:
    """student id → their stays in the classes in scope that began by ``until``. Two queries: the places, and the day
    each place without a leaving date was taken away (the membership history)."""
    rows = list(
        M.objects.filter(role=_STUDENT, classroom__in=scope.rooms(active_only=False), joined_at__lt=bounds(until, until)[1])
        .values_list(
            "user_id", "classroom_id", "status", "seat_status", "seat_start_date", "joined_at", "seat_left_on",
            "classroom__level", "classroom__subject", "classroom__teacher_id",
        )
    )
    missing = {(cid, uid) for uid, cid, status, _s, _d, _j, left, *_ in rows if status == M.STATUS_REMOVED and left is None}
    removed = {}
    if missing:
        removed = {
            (cid, uid): timezone.localtime(at).date()
            for cid, uid, at in Event.objects.filter(
                action=Event.ACTION_REMOVED, new_role=_STUDENT, classroom_id__in={c for c, _ in missing}, student_id__in={u for _, u in missing}
            ).values("classroom_id", "student_id").annotate(at=Max("created_at")).values_list("classroom_id", "student_id", "at")
        }
    stays: dict[int, list[_Stay]] = defaultdict(list)
    for uid, cid, status, seat, began, joined, left, level, subject, teacher in rows:
        if status == M.STATUS_REMOVED and seat == M.SEAT_TRIAL:
            continue  # a trial that never became a place: a lead lost, not a student
        start = began or timezone.localtime(joined).date()
        end = left if left is not None else (removed.get((cid, uid)) if status == M.STATUS_REMOVED else None)
        if status == M.STATUS_REMOVED and end is None:
            continue  # removed with no date anywhere: nothing to place it on
        stays[uid].append(_Stay(start, max(end, start) if end else None, course_key(level, subject), teacher))
    return stays


def _in_on(stays: dict[int, list[_Stay]], day: date) -> set[int]:
    return {uid for uid, mine in stays.items() if any(s.holds(day) for s in mine)}


def _rate(part: int, whole: int) -> float | None:
    return round(100.0 * part / whole, 1) if whole else None


def retention_report(start: date, end: date, scope: Scope, *, today: date, left_reasons: list[dict] | None = None) -> dict:
    """lc-up's Retention, month by month: how many were studying on the 1st, how many came, how many left, how many
    were there at the month's end, and the share of the first who stayed. Then who left by course and by teacher, how
    long the leavers had studied, and of each month's newcomers the share still studying now."""
    keys = month_keys(start, end)[-MAX_MONTHS:]
    end = min(end, today)
    stays = _stays(scope, end)
    months = []
    left_all: dict[int, date] = {}
    still = _in_on(stays, end)
    for key in keys:
        first, last = month_bounds(key)
        last = min(last, today)
        if first > today:
            break
        at_start, at_end = _in_on(stays, first), _in_on(stays, last)
        during = {uid for uid, mine in stays.items() if any(s.start <= last and (s.end is None or s.end > first) for s in mine)}
        new = during - at_start
        left = (at_start | new) - at_end
        for uid in left:
            left_all.setdefault(uid, last)
        months.append({
            "month": key,
            "start": len(at_start),
            "new": len(new),
            "left": len(left),
            "end": len(at_end),
            "retention": _rate(len(at_start & at_end), len(at_start)),
            "cohort_kept": _rate(len(new & still), len(new)),
        })

    first_day = month_bounds(keys[0])[0] if keys else start
    at_first, at_last = _in_on(stays, first_day), _in_on(stays, end)
    by_course, labels = Counter(), {}
    by_teacher: dict[int | None, dict] = defaultdict(lambda: {"students": set(), "left": set()})
    tenure = []
    for uid, mine in stays.items():
        touched = [s for s in mine if s.start <= end and (s.end is None or s.end > first_day)]
        for s in touched:
            by_teacher[s.teacher_id]["students"].add(uid)
        if uid not in left_all:
            continue
        for s in touched:
            if s.end is not None:
                by_course[s.course] += 1
                by_teacher[s.teacher_id]["left"].add(uid)
        began = min(s.start for s in mine)
        gone = max((s.end for s in mine if s.end), default=end)
        tenure.append(max(0.0, (gone - began).days / 30.44))
    teacher_names = {
        u.pk: display_name(u) for u in User.objects.filter(pk__in=[t for t in by_teacher if t])
    }
    for key in by_course:
        level, _, subject = key.partition("-")
        labels[key] = course_label(level, subject)
    teachers = [
        {
            "id": tid, "name": teacher_names.get(tid, "O'qituvchisiz"),
            "students": len(v["students"]), "left": len(v["left"]),
            "kept": _rate(len(v["students"]) - len(v["left"]), len(v["students"])),
        }
        for tid, v in by_teacher.items()
        if v["students"]
    ]
    teachers.sort(key=lambda t: (-(t["kept"] or 0), t["name"].lower()))
    kept = _rate(len(at_first & at_last), len(at_first))
    return {
        "from": first_day.isoformat(),
        "to": end.isoformat(),
        "months": months,
        "summary": {
            "retention": kept,
            "churn": round(100.0 - kept, 1) if kept is not None else None,
            "left": len(left_all),
            "new": sum(m["new"] for m in months),
            "start": len(at_first),
            "end": len(at_last),
            "tenure_months": round(sum(tenure) / len(tenure), 1) if tenure else None,
        },
        "by_course": [{"key": k, "label": labels[k], "count": v} for k, v in by_course.most_common()],
        "by_teacher": teachers,
        "tenure": [
            {"label": label, "count": sum(1 for t in tenure if lo <= t < hi)} for label, lo, hi in TENURE_BUCKETS
        ],
        "by_reason": left_reasons or [],
    }


# ── 6. Imtihon hisoboti (lc-up r12) ──────────────────────────────────────────


def exams_report(start: date, end: date, scope: Scope) -> dict:
    """lc-up's Imtihon hisoboti: each group's midterms dated in the period — the average score, how many passed and
    the pass rate by ``midterms.stats``' one formula (the roster is the 100 %, a retake pass is a pass) — and the mock
    sittings held in it with their average. Then the same pooled by teacher, and who failed."""
    from midterms.admin_report import STATUS_FAILED, final_status_for, resolve_retake, sitting_for
    from midterms.models import Midterm
    from midterms.stats import Tally, _prefetch, _tally_from, month_index
    from mocks.models import MockAttempt, MockSession
    from classes.models_schedule import MidtermSchedule

    rooms = {room.pk: room for room in scope.rooms(active_only=False).select_related("teacher")}
    wanted = set(month_keys(start, end)[-MAX_MONTHS:])
    index = month_index(list(rooms)) if rooms else {}
    pairs = sorted((cid, mid) for (cid, mid), (key, _basis) in index.items() if key in wanted and cid in rooms)
    pair_rooms = {cid for cid, _ in pairs}
    rosters: dict[int, list[int]] = defaultdict(list)
    for cid, uid in M.objects.filter(
        classroom_id__in=pair_rooms, role=_STUDENT, status__in=M.NON_REMOVED_STATUSES
    ).values_list("classroom_id", "user_id"):
        rosters[cid].append(uid)
    midterm_ids = {mid for _, mid in pairs}
    midterms = {m.pk: m for m in Midterm.objects.filter(pk__in=midterm_ids)}
    retakes: dict[int, list] = defaultdict(list)
    for retake in Midterm.objects.filter(retake_of_id__in=midterm_ids).order_by("pk") if midterm_ids else ():
        retakes[retake.retake_of_id].append(retake)
    every = list(midterm_ids) + [r.pk for group in retakes.values() for r in group]
    attempts, outcomes = _prefetch(every, {uid for ids in rosters.values() for uid in ids})
    dates = {
        (cid, mid): starts
        for cid, mid, starts in MidtermSchedule.objects.filter(classroom_id__in=pair_rooms, midterm_id__in=midterm_ids)
        .exclude(starts_at__isnull=True)
        .values_list("classroom_id", "midterm_id", "starts_at")
    } if pairs else {}

    rows, failed_pairs = [], []
    by_teacher: dict[int | None, dict] = defaultdict(lambda: {"tally": Tally(), "percents": [], "exams": 0, "groups": set()})
    for cid, mid in pairs:
        midterm = midterms.get(mid)
        if midterm is None:
            continue
        roster = rosters.get(cid, [])
        tally = _tally_from(midterm, roster, retakes.get(mid, []), attempts, outcomes)
        sat = [a for uid in roster if (a := attempts.get(mid, {}).get(uid)) is not None and a.is_completed and a.score is not None]
        ceiling = midterm.score_ceiling
        average = round(sum(a.score for a in sat) / len(sat), 1) if sat else None
        percent = round(100.0 * average / ceiling, 1) if average is not None else None
        for uid in roster:
            best, _took, _rescued = resolve_retake(retakes.get(mid, []), uid, attempts, outcomes)
            sitting = sitting_for(midterm, uid, attempts.get(mid, {}), outcomes.get(mid, {}))
            if final_status_for(sitting, best) == STATUS_FAILED:
                a = attempts.get(mid, {}).get(uid)
                failed_pairs.append((uid, cid, midterm, a.score if a is not None else None))
        room = rooms[cid]
        when = dates.get((cid, mid))
        rows.append({
            "kind": "midterm", "group": _group(room), "title": midterm.title,
            "date": timezone.localtime(when).date().isoformat() if when else None,
            "month": index[(cid, mid)][0],
            "average": average, "scale": ceiling, "percent": percent,
            "roster": tally.roster, "sat": tally.attended, "passed": tally.passed, "failed": tally.failed,
            "absent": tally.absent, "pass_rate": tally.pass_rate,
        })
        t = by_teacher[room.teacher_id]
        t["tally"] = t["tally"].merged(tally)
        t["exams"] += 1
        t["groups"].add(cid)
        if percent is not None:
            t["percents"].append(percent)

    sessions = MockSession.objects.filter(session_date__range=(start, end)).exclude(status=MockSession.STATUS_CANCELLED)
    if scope.narrowed:
        sessions = sessions.filter(classroom_id__in=list(rooms))
    sessions = list(sessions.select_related("mock", "classroom__teacher").order_by("-session_date", "-pk"))
    scores = {
        sid: (avg, n)
        for sid, avg, n in MockAttempt.objects.filter(
            session_id__in=[s.pk for s in sessions], is_completed=True, total_score__isnull=False
        ).values("session_id").annotate(avg=Avg("total_score"), n=Count("id")).values_list("session_id", "avg", "n")
    } if sessions else {}
    for s in sessions:
        avg, n = scores.get(s.pk, (None, 0))
        rows.append({
            "kind": "mock", "group": _group(s.classroom) if s.classroom_id else None, "title": s.display_title,
            "date": s.session_date.isoformat(), "month": s.session_date.strftime("%Y-%m"),
            "average": round(float(avg), 1) if avg is not None else None, "scale": 1600,
            "percent": round(100.0 * float(avg) / 1600, 1) if avg is not None else None,
            "roster": None, "sat": n, "passed": None, "failed": None, "absent": None, "pass_rate": None,
        })
    rows.sort(key=lambda r: (r["date"] or f"{r['month']}-00"), reverse=True)

    names = {u.pk: display_name(u) for u in User.objects.filter(pk__in={uid for uid, *_ in failed_pairs})} if failed_pairs else {}
    teacher_names = {room.teacher_id: _group(room)["teacher"] for room in rooms.values() if room.teacher_id}
    failed = [
        {"id": uid, "name": names.get(uid, ""), "group": _group(rooms[cid]), "title": m.title, "score": score, "scale": m.score_ceiling}
        for uid, cid, m, score in failed_pairs
    ]
    failed.sort(key=lambda f: (f["name"].lower(), f["title"]))
    teachers = [
        {
            "id": tid, "name": teacher_names.get(tid, "O'qituvchisiz"), "exams": v["exams"], "groups": len(v["groups"]),
            "roster": v["tally"].roster, "passed": v["tally"].passed, "failed": v["tally"].failed,
            "pass_rate": v["tally"].pass_rate,
            "percent": round(sum(v["percents"]) / len(v["percents"]), 1) if v["percents"] else None,
        }
        for tid, v in by_teacher.items()
    ]
    teachers.sort(key=lambda t: (-(t["pass_rate"] or 0), t["name"].lower()))
    total = Tally()
    for v in by_teacher.values():
        total = total.merged(v["tally"])
    percents = [r["percent"] for r in rows if r["kind"] == "midterm" and r["percent"] is not None]
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "rows": rows,
        "teachers": teachers,
        "failed": failed,
        "summary": {
            "groups": len({r["group"]["id"] for r in rows if r["group"]}),
            "students": len({uid for cid in pair_rooms for uid in rosters.get(cid, [])}),
            "percent": round(sum(percents) / len(percents), 1) if percents else None,
            "passed": total.passed,
            "failed": total.failed,
            "pass_rate": total.pass_rate,
        },
    }


# ── 7. Tanga hisoboti (lc-up r13) ────────────────────────────────────────────

COIN_KIND_LABEL = {"EARN": "Ballardan", "SPEND": "Sarflangan", "ADMIN_GRANT": "Berilgan", "ADMIN_REVOKE": "Olib qo'yilgan"}
COIN_PAGE = 50
COIN_EXPORT_MAX = 5000


def coins_report(start: date, end: date, scope: Scope, *, kind: str = "", actor: str = "", page: int = 1, export: bool = False) -> dict:
    """lc-up's "Tanga/Kristall hisoboti" for our coins (the wallet ledger, ``rewards.CoinTransaction``): every coin given
    or taken in the period, a page at a time, newest first, with the period's totals."""
    from rewards.models import CoinTransaction as T

    lo, hi = bounds(start, end)
    period = T.objects.filter(created_at__gte=lo, created_at__lt=hi)
    if scope.narrowed:
        period = period.filter(
            wallet__student_id__in=M.objects.filter(role=_STUDENT, status=_ACTIVE, classroom__in=scope.rooms()).values("user_id")
        )
    qs = period
    if kind == "plus":
        qs = qs.filter(amount__gt=0)
    elif kind == "minus":
        qs = qs.filter(amount__lt=0)
    elif kind in COIN_KIND_LABEL:
        qs = qs.filter(kind=kind)
    if actor == "system":
        qs = qs.filter(actor__isnull=True)
    elif actor.isdigit():
        qs = qs.filter(actor_id=int(actor))
    totals = qs.aggregate(
        given=Sum("amount", filter=Q(amount__gt=0)), spent=Sum("amount", filter=Q(amount__lt=0)),
        students=Count("wallet__student_id", distinct=True), count=Count("id"),
    )
    count = totals["count"] or 0
    size = COIN_EXPORT_MAX if export else COIN_PAGE
    pages = max(1, -(-count // COIN_PAGE))
    page = 1 if export else min(max(1, page), pages)
    rows = list(qs.select_related("wallet__student", "actor").order_by("-created_at", "-pk")[(page - 1) * size : page * size])
    seat_names: dict[int, list[str]] = defaultdict(list)
    for uid, name in M.objects.filter(
        role=_STUDENT, status=_ACTIVE, user_id__in={t.wallet.student_id for t in rows}
    ).order_by("classroom__name").values_list("user_id", "classroom__name"):
        seat_names[uid].append(name)
    actors = [
        {"id": aid, "name": display_name(User(pk=aid, first_name=f, last_name=l, username=u))}
        for aid, f, l, u in period.filter(actor__isnull=False)
        .values_list("actor_id", "actor__first_name", "actor__last_name", "actor__username").distinct().order_by("actor_id")
    ]
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "page": page,
        "pages": pages,
        "count": count,
        "rows": [
            {
                "id": t.pk,
                "student": {"id": t.wallet.student_id, "name": display_name(t.wallet.student), "groups": seat_names.get(t.wallet.student_id, [])},
                "kind": t.kind,
                "kind_label": COIN_KIND_LABEL.get(t.kind, t.kind),
                "amount": t.amount,
                "reason": t.reference or COIN_KIND_LABEL.get(t.kind, t.kind),
                "by": display_name(t.actor) if t.actor_id else SYSTEM_ACTOR,
                "automatic": t.actor_id is None,
                "at": timezone.localtime(t.created_at).isoformat(),
            }
            for t in rows
        ],
        "summary": {"given": totals["given"] or 0, "spent": -(totals["spent"] or 0), "students": totals["students"] or 0, "count": count},
        "actors": actors,
    }


# ── 8. Student app (lc-up r25) ───────────────────────────────────────────────


def app_report(scope: Scope, *, now: datetime) -> dict:
    """lc-up's "Student app": the centre's students by when they were last in the app — never first, then the longest
    away. "Last online" is the newest of the account's sessions (``RefreshSession.last_seen_at``) and its last sign-in."""
    seats = live_seats(scope)
    users = User.objects.filter(role=C.ROLE_STUDENT, is_active=True)
    if scope.narrowed:
        users = users.filter(pk__in=list(seats))
    users = users.annotate(seen=Max("refresh_sessions__last_seen_at")).order_by("pk")
    today = timezone.localdate(now)
    rows, buckets = [], Counter()
    for u in users:
        last = max((t for t in (u.seen, u.last_login) if t), default=None)
        ago = (today - timezone.localtime(last).date()).days if last else None
        if ago is not None:
            buckets["ever"] += 1
            for days, key in ((0, "today"), (2, "days3"), (6, "days7")):
                if ago <= days:
                    buckets[key] += 1
        rows.append({
            **_person(u),
            "groups": seats.get(u.pk, {}).get("groups", []),
            "last_online": timezone.localtime(last).isoformat() if last else None,
            "days_ago": ago,
        })
    rows.sort(key=lambda r: (r["days_ago"] is not None, -(r["days_ago"] or 0), r["name"].lower()))
    return {
        "rows": rows,
        "summary": {
            "today": buckets["today"], "days3": buckets["days3"], "days7": buckets["days7"],
            "ever": buckets["ever"], "never": len(rows) - buckets["ever"], "students": len(rows),
        },
    }

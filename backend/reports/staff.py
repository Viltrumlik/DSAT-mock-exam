"""lc-up's teacher, communication and staff reports, from what this platform keeps (leaving lc-up, part 4).

Read only. Every query is bounded: by the period asked for, or by what is live now (active groups, their seats), and
none runs once per row. What each report counts, and what it cannot:

* **O'qituvchilar reytingi** (lc-up r18): teachers ranked by one measure — their students now, how full their groups
  are now, their registers marked on time this month, or their students' exam score this month.
* **Ushlab turish** (r19, "O'qituvchilar samaradorligi"): for a month, from the student seats of each teacher's groups.
  A seat *starts* on ``seat_start_date`` (the seat actions and lc-up's copy fill it), else the day the membership was
  made; it *ends* on the archive's leaving day (``classes.ops_archive``). Activating a trial moves ``seat_start_date``
  to the day it started paying, and no other record of the trial's own start is kept, so a trial activated this month
  counts as new this month. "Faollashtirilgan" is a new seat that is paying (not a trial); lc-up's "+N" of trials
  from earlier months that started paying is not kept and is left out.
* **Davomat sifati** (r20): a register is on time when its first mark was saved inside the marking window
  (``classes.attendance_window``: the lesson and two hours after it). A mark keeps only the time it was LAST saved,
  so a register corrected later reads as marked when it was corrected.
* **Guruh dolzarbligi** (r21): students now over ``max_students``, per group, per teacher and per course. A group with
  no capacity set has no fill.
* **Imtihon baholash sifati** (r22): midterm sittings (``MidtermSchedule``) of the period, each student's latest
  completed attempt as a percentage; results released within :data:`RELEASE_DAYS` days of the sitting's deadline (or
  its start, when it has none) are on time.
* **SMS xabarlar** (r23): the SMS journal (``sms.SmsMessage``) of the period, with lc-up's filters and the totals.
* **Telegram guruhlar** (r24): each active group's Telegram group: linked or not, its students against the members the
  bot saw join, the bot's posts there in the period and the last problem the nightly sweep logged. A live check of one
  group (``group_health``) is asked for one group at a time, never for the list: it calls Telegram three times.
* **Xodimlar faolligi** (r27): what a member of staff did, from the records that name who did it — the group history,
  account edits, test access, money rows, attendance marks, SMS sent by hand and midterm results released.
"""

from __future__ import annotations

import calendar
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from django.db.models import Count, F, Max, Min, OuterRef, Q, Subquery, Sum
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone

from access import constants as C
from classes.attendance_window import marking_window
from classes.lesson_schedule import lesson_interval
from classes.models import Classroom, ClassroomMembership as M
from classes.models_attendance import AttendanceRecord, AttendanceSession
from classes.models_membership_audit import ClassroomMembershipEvent as MembershipEvent
from users.changelist import apply_search, paginate
from users.models import User
from users.people_detail import display_name

# ── periods ──────────────────────────────────────────────────────────────────

MONTH_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")
#: The longest period a report reads at once.
MAX_DAYS = 366
#: Staff activity reads at most a quarter: its list is every row, not a total.
MAX_ACTIVITY_DAYS = 92


class BadPeriod(ValueError):
    """The period asked for cannot be read; the message is the console's words."""


def month_key(day: date) -> str:
    return f"{day.year:04d}-{day.month:02d}"


def month_bounds(key: str) -> tuple[date, date]:
    year, month = int(key[:4]), int(key[5:7])
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def parse_month(raw, today: date) -> str:
    """``YYYY-MM``; this month when none is given."""
    raw = str(raw or "").strip()
    if not raw:
        return month_key(today)
    if not MONTH_RE.match(raw):
        raise BadPeriod("Oy noto'g'ri: YYYY-MM ko'rinishida bo'lsin.")
    return raw


def _day(raw, default: date) -> date:
    raw = str(raw or "").strip()
    if not raw:
        return default
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise BadPeriod("Sana noto'g'ri: YYYY-MM-DD ko'rinishida bo'lsin.") from None


def parse_range(params, today: date, *, default: tuple[date, date] | None = None, max_days: int = MAX_DAYS):
    """``from``/``to``, inclusive; this month when neither is given."""
    first, last = default or month_bounds(month_key(today))
    start, end = _day(params.get("from"), first), _day(params.get("to"), last)
    if end < start:
        raise BadPeriod("Tugash sanasi boshlanishidan oldin bo'lmasin.")
    if (end - start).days + 1 > max_days:
        raise BadPeriod(f"Hisobot ko'pi bilan {max_days} kunni qamraydi.")
    return start, end


def _aware(day: date) -> datetime:
    return timezone.make_aware(datetime.combine(day, time.min))


def _window(start: date, end: date) -> tuple[datetime, datetime]:
    """The period as ``[start, end+1)`` in school time, for datetime columns."""
    return _aware(start), _aware(end + timedelta(days=1))


def _iso(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return timezone.localtime(value).isoformat()
    return value.isoformat()


def _pct(part: float, whole: float) -> float | None:
    """A percentage with one decimal; ``None`` over nobody (a rate over nobody is not 0%)."""
    return round(100 * part / whole, 1) if whole else None


def _money(amount) -> str:
    return f"{abs(int(amount or 0)):,} so'm"


# ── teachers ─────────────────────────────────────────────────────────────────

TEACHER_SEARCH = ["first_name", "last_name", "username", "phone_number"]


def teacher_brief(user) -> dict:
    return {"id": user.pk, "name": display_name(user), "phone": getattr(user, "phone_number", "") or ""}


def teachers(q: str = "") -> list:
    """Everyone a teacher report lists: a teacher by role, or anyone teaching an active group (lc-up lists its teachers
    with no group too, at zero)."""
    qs = User.objects.filter(Q(role=C.ROLE_TEACHER) | Q(teaching_classes__is_active=True), is_active=True).distinct()
    return list(apply_search(qs, q, TEACHER_SEARCH).order_by("first_name", "last_name", "id"))


def _student_seats():
    return M.objects.filter(role=M.ROLE_STUDENT)


def _live_seats():
    """Seats in an active group now, trials left out: a trial is not yet a student of the group."""
    return _student_seats().filter(status=M.STATUS_ACTIVE, classroom__is_active=True).exclude(seat_status=M.SEAT_TRIAL)


def _groups_per_teacher() -> dict[int, int]:
    rows = Classroom.objects.filter(is_active=True, teacher__isnull=False).values("teacher_id").annotate(n=Count("id"))
    return {r["teacher_id"]: r["n"] for r in rows}


def _students_per_teacher() -> dict[int, int]:
    rows = _live_seats().filter(classroom__teacher__isnull=False).values("classroom__teacher_id").annotate(
        n=Count("user_id", distinct=True)
    )
    return {r["classroom__teacher_id"]: r["n"] for r in rows}


def verdict(value: float | None, good: float, fair: float) -> str | None:
    """lc-up's three words: ``yaxshi`` at ``good`` or more, ``ortacha`` from ``fair``, else ``zaif``."""
    if value is None:
        return None
    if value >= good:
        return "yaxshi"
    if value >= fair:
        return "ortacha"
    return "zaif"


# ── O'qituvchilar reytingi (r18) ─────────────────────────────────────────────

RATING_BY = ("oquvchilar", "toldirilganlik", "davomat", "imtihon")


def _ranked(rows: list[dict]) -> list[dict]:
    """Biggest first, a teacher with nothing to rank on last; equal values share a place (1, 2, 2, 4)."""
    rows.sort(key=lambda r: (r["value"] is None, -(r["value"] or 0), r["teacher"]["name"].casefold()))
    place, last = 0, object()
    for i, row in enumerate(rows, start=1):
        if row["value"] != last:
            place, last = i, row["value"]
        row["rank"] = place
    return rows


def teacher_rating(by: str, month: str, today: date, q: str = "") -> dict:
    people = teachers(q)
    groups, students = _groups_per_teacher(), _students_per_teacher()
    values: dict[int, float | None]
    if by == "toldirilganlik":
        report = group_relevance(today)
        values = {t["teacher"]["id"]: t["fill"] for t in report["teachers"]}
    elif by == "davomat":
        report = attendance_quality(month, today)
        values = {t["teacher"]["id"]: t["on_time_pct"] for t in report["teachers"]}
    elif by == "imtihon":
        start, end = month_bounds(month)
        report = exam_quality(start, end, today)
        values = {t["teacher"]["id"]: t["score"] for t in report["teachers"]}
    else:
        by = "oquvchilar"
        values = {t.pk: students.get(t.pk, 0) for t in people}
    rows = [
        {
            "teacher": teacher_brief(t),
            "value": values.get(t.pk),
            "students": students.get(t.pk, 0),
            "groups": groups.get(t.pk, 0),
        }
        for t in people
    ]
    return {"by": by, "month": month, "teachers": _ranked(rows)}


# ── Ushlab turish (r19) ──────────────────────────────────────────────────────


def _removal_day():
    """The day the newest REMOVED event of this seat was written (``classes.ops_archive``'s fallback)."""
    events = MembershipEvent.objects.filter(
        classroom_id=OuterRef("classroom_id"), student_id=OuterRef("user_id"), action=MembershipEvent.ACTION_REMOVED
    ).order_by("-created_at", "-pk")
    return TruncDate(Subquery(events.values("created_at")[:1]))


def retention(month: str, today: date, q: str = "") -> dict:
    start, end = month_bounds(month)
    seats = (
        _student_seats()
        .filter(classroom__teacher__isnull=False)
        .exclude(status=M.STATUS_INVITED)
        .annotate(start_day=Coalesce("seat_start_date", TruncDate("joined_at")))
        .annotate(removed_day=_removal_day())
        .filter(start_day__lte=end)
        .values(
            "classroom__teacher_id", "user_id", "user__first_name", "user__last_name", "user__username", "classroom__name",
            "status", "seat_status", "start_day", "seat_left_on", "removed_day",
        )
    )
    tally: dict[int, dict] = defaultdict(lambda: {k: [] for k in ("new", "activated", "left_new", "steady", "left_steady")})
    for s in seats:
        left = (s["seat_left_on"] or s["removed_day"]) if s["status"] == M.STATUS_REMOVED else None
        if left is not None and left < start:
            continue  # gone before the month began
        who = {
            "id": s["user_id"],
            "name": f"{s['user__first_name'] or ''} {s['user__last_name'] or ''}".strip() or s["user__username"] or "",
            "group": s["classroom__name"],
        }
        t = tally[s["classroom__teacher_id"]]
        left_now = left is not None and left <= end
        if s["start_day"] >= start:
            t["new"].append(who)
            if s["seat_status"] != M.SEAT_TRIAL:
                t["activated"].append(who)
            if left_now:
                t["left_new"].append(who)
        elif s["seat_status"] != M.SEAT_TRIAL:
            t["steady"].append(who)
            if left_now:
                t["left_steady"].append(who)
    groups = _groups_per_teacher()
    rows = []
    for teacher in teachers(q):
        t = tally.get(teacher.pk) or {k: [] for k in ("new", "activated", "left_new", "steady", "left_steady")}
        new, steady = len(t["new"]), len(t["steady"])
        left = len(t["left_new"]) + len(t["left_steady"])
        rows.append({
            "teacher": teacher_brief(teacher),
            "groups": groups.get(teacher.pk, 0),
            "new": new,
            "activated": len(t["activated"]),
            "left_new": len(t["left_new"]),
            "conversion": _pct(len(t["activated"]), new),
            "steady": steady,
            "left_steady": len(t["left_steady"]),
            "kept": _pct(steady - len(t["left_steady"]), steady),
            "retention": _pct(new + steady - left, new + steady),
            "students": {k: sorted(v, key=lambda w: w["name"].casefold()) for k, v in t.items() if k != "steady"},
        })
    total_new = sum(r["new"] for r in rows)
    total_steady = sum(r["steady"] for r in rows)
    total_left = sum(r["left_new"] + r["left_steady"] for r in rows)
    return {
        "month": month,
        "summary": {
            "teachers": len(rows),
            "new": total_new,
            "activated": sum(r["activated"] for r in rows),
            "conversion": _pct(sum(r["activated"] for r in rows), total_new),
            "steady": total_steady,
            "left": total_left,
            "retention": _pct(total_new + total_steady - total_left, total_new + total_steady),
        },
        "teachers": rows,
    }


# ── Davomat sifati (r20) ─────────────────────────────────────────────────────

#: lc-up's legend: Yaxshi (≥ 90%), O'rtacha (70–89%), Zaif (< 70%).
ATTENDANCE_GOOD, ATTENDANCE_FAIR = 90, 70


def attendance_quality(month: str, today: date, q: str = "", *, now: datetime | None = None) -> dict:
    start, end = month_bounds(month)
    now = now or timezone.now()
    last = min(end, today)
    sessions = (
        AttendanceSession.objects.filter(date__gte=start, date__lte=last, classroom__teacher__isnull=False)
        .select_related("classroom")
        .annotate(
            marks=Count("records"),
            first_mark=Min("records__marked_at"),
            by_teacher=Count("records", filter=Q(records__marked_by_id=F("classroom__teacher_id"))),
        )
        .order_by("date", "classroom_id")
    )
    per: dict[int, dict] = defaultdict(lambda: {"total": 0, "marked": 0, "on_time": 0, "self": 0, "delays": [], "problems": []})
    for s in sessions:
        room = s.classroom
        # Lc-up's lead (five minutes) is left out: it would cost a query per group, for five minutes.
        _opens, closes = marking_window(room, s.date, pushes_lcup=False)
        if not s.marks and now <= closes:
            continue  # still open: nothing to judge yet
        t = per[room.teacher_id]
        t["total"] += 1
        if not s.marks:
            t["problems"].append({"group": room.name, "group_id": room.pk, "date": s.date.isoformat(), "state": "unmarked", "delay": None})
            continue
        t["marked"] += 1
        if s.by_teacher:
            t["self"] += 1
        interval = lesson_interval(room, s.date)
        delay = None
        if interval is not None:
            delay = max(0, round((s.first_mark - interval[1]).total_seconds() / 60))
            t["delays"].append(delay)
        if s.first_mark <= closes:
            t["on_time"] += 1
        else:
            t["problems"].append({"group": room.name, "group_id": room.pk, "date": s.date.isoformat(), "state": "late", "delay": delay})
    rows = []
    for teacher in teachers(q):
        t = per.get(teacher.pk)
        if not t:
            continue  # lc-up lists the teachers who had registers in the month
        on_time = _pct(t["on_time"], t["total"])
        rows.append({
            "teacher": teacher_brief(teacher),
            "total": t["total"],
            "marked": t["marked"],
            "on_time": t["on_time"],
            "on_time_pct": on_time,
            "self_marked": t["self"],
            "avg_delay": round(sum(t["delays"]) / len(t["delays"])) if t["delays"] else None,
            "status": verdict(on_time, ATTENDANCE_GOOD, ATTENDANCE_FAIR),
            "problems": t["problems"],
        })
    rows.sort(key=lambda r: (r["on_time_pct"] is None, -(r["on_time_pct"] or 0), r["teacher"]["name"].casefold()))
    total = sum(r["total"] for r in rows)
    marked = sum(r["marked"] for r in rows)
    delays = [d for t in per.values() for d in t["delays"]]
    return {
        "month": month,
        "summary": {
            "total": total,
            "on_time": sum(r["on_time"] for r in rows),
            "on_time_pct": _pct(sum(r["on_time"] for r in rows), total),
            "marked": marked,
            "self_marked": sum(r["self_marked"] for r in rows),
            "self_pct": _pct(sum(r["self_marked"] for r in rows), marked),
            "avg_delay": round(sum(delays) / len(delays)) if delays else None,
            "unmarked": total - marked,
        },
        "teachers": rows,
    }


# ── Guruh dolzarbligi (r21) ──────────────────────────────────────────────────

LEVEL_LABEL = dict(Classroom.LEVEL_CHOICES)
SUBJECT_LABEL = {Classroom.SUBJECT_ENGLISH: "English", Classroom.SUBJECT_MATH: "Math"}


def course_of(room) -> str:
    """lc-up's course: "Junior English"."""
    level = LEVEL_LABEL.get(room.level, "")
    return " ".join(p for p in (level, SUBJECT_LABEL.get(room.subject, room.subject)) if p)


def fill_state(pct: float | None) -> str | None:
    """lc-up's legend: To'lib ketgan (> 100%), Optimal (≥ 80%), Kam (50–79%), Kritik (< 50%)."""
    if pct is None:
        return None
    if pct > 100:
        return "toliq"
    if pct >= 80:
        return "optimal"
    if pct >= 50:
        return "kam"
    return "kritik"


def _pooled(groups: list[dict]) -> tuple[int, int]:
    """(students, seats) over the groups that have a capacity."""
    sized = [g for g in groups if g["capacity"]]
    return sum(g["students"] for g in sized), sum(g["capacity"] for g in sized)


def group_relevance(today: date, q: str = "") -> dict:
    live = Q(memberships__role=M.ROLE_STUDENT, memberships__status=M.STATUS_ACTIVE) & ~Q(memberships__seat_status=M.SEAT_TRIAL)
    rooms = (
        Classroom.objects.filter(is_active=True, teacher__isnull=False)
        .annotate(students=Count("memberships", filter=live))
        .order_by("name", "id")
    )
    by_teacher: dict[int, list[dict]] = defaultdict(list)
    by_course: dict[str, list[dict]] = defaultdict(list)
    for room in rooms:
        cap = room.max_students or 0
        pct = _pct(room.students, cap)
        g = {"id": room.pk, "name": room.name, "course": course_of(room), "students": room.students, "capacity": cap,
             "fill": pct, "state": fill_state(pct)}
        by_teacher[room.teacher_id].append(g)
        by_course[g["course"]].append(g)
    rows = []
    for teacher in teachers(q):
        groups = by_teacher.get(teacher.pk)
        if not groups:
            continue
        seated, seats = _pooled(groups)
        pct = _pct(seated, seats)
        rows.append({
            "teacher": teacher_brief(teacher),
            "courses": sorted({g["course"] for g in groups}),
            "students": sum(g["students"] for g in groups),
            "capacity": sum(g["capacity"] for g in groups),
            "fill": pct,
            "state": fill_state(pct),
            "critical": sum(1 for g in groups if g["state"] == "kritik"),
            "groups": groups,
        })
    rows.sort(key=lambda r: (r["fill"] is None, r["fill"] or 0, r["teacher"]["name"].casefold()))
    courses = []
    for name, groups in by_course.items():
        seated, seats = _pooled(groups)
        pct = _pct(seated, seats)
        courses.append({
            "course": name,
            "groups": len(groups),
            "students": seated,
            "capacity": seats,
            "fill": pct,
            "problems": sum(1 for g in groups if g["state"] in ("kritik", "kam")),
            "verdict": None if pct is None else ("oson" if pct >= 80 else "ortacha" if pct >= 50 else "qiyin"),
        })
    courses.sort(key=lambda c: (c["fill"] is None, c["fill"] or 0, c["course"]))
    every = [g for groups in by_teacher.values() for g in groups]
    seated, seats = _pooled(every)
    return {
        "summary": {
            "teachers": len(rows),
            "groups": len(every),
            "students": sum(g["students"] for g in every),
            "capacity": seats,
            "fill": _pct(seated, seats),
            "free": max(0, seats - seated),
            "critical": sum(1 for g in every if g["state"] == "kritik"),
            "critical_teachers": sum(1 for r in rows if r["critical"]),
        },
        "teachers": rows,
        "courses": courses,
    }


# ── Imtihon baholash sifati (r22) ────────────────────────────────────────────

#: Results released within this many days of the sitting's deadline (or start) are on time.
RELEASE_DAYS = 3
#: lc-up's legend: Yaxshi (≥ 80%), O'rtacha (70–79%), Zaif (< 70%).
EXAM_GOOD, EXAM_FAIR = 80, 70


def score_pct(score: int, scale: str) -> float:
    """A midterm score as a percentage: the 100-point scale is one already; 800 maps 200…800 onto 0…100."""
    from midterms.scoring import SCALE_800

    if scale == SCALE_800:
        return max(0.0, min(100.0, (score - 200) / 6))
    return float(score)


def exam_quality(start: date, end: date, today: date, q: str = "", *, now: datetime | None = None) -> dict:
    from classes.models_schedule import MidtermSchedule
    from midterms.models import MidtermAttempt

    now = now or timezone.now()
    lo, hi = _window(start, end)
    in_period = Q(starts_at__gte=lo, starts_at__lt=hi) | Q(starts_at__isnull=True, created_at__gte=lo, created_at__lt=hi)
    schedules = list(
        MidtermSchedule.objects.filter(in_period, midterm__isnull=False, classroom__teacher__isnull=False)
        .select_related("classroom", "midterm")
        .order_by("starts_at", "id")
    )
    room_ids = {s.classroom_id for s in schedules}
    roster: dict[int, set[int]] = defaultdict(set)
    for cid, uid in _student_seats().filter(classroom_id__in=room_ids).values_list("classroom_id", "user_id"):
        roster[cid].add(uid)
    student_ids = set().union(*roster.values()) if roster else set()
    latest: dict[tuple[int, int], float] = {}
    attempts = (
        MidtermAttempt.objects.filter(
            midterm_id__in={s.midterm_id for s in schedules}, student_id__in=student_ids, is_completed=True, score__isnull=False
        )
        .order_by("completed_at", "id")
        .values_list("midterm_id", "student_id", "score", "paper_scale", "midterm__scoring_scale")
    )
    for mid, sid, score, paper_scale, scale in attempts:
        latest[(mid, sid)] = score_pct(score, paper_scale or scale)  # the latest wins: ordered oldest first
    per: dict[int, dict] = defaultdict(lambda: {"scores": [], "sittings": []})
    for s in schedules:
        scores = [latest[(s.midterm_id, sid)] for sid in roster.get(s.classroom_id, ()) if (s.midterm_id, sid) in latest]
        due = (s.deadline or s.starts_at or s.created_at) + timedelta(days=RELEASE_DAYS)
        if s.results_released:
            release = "on_time" if s.results_released_at and s.results_released_at <= due else "late"
        else:
            release = "overdue" if now > due else "waiting"
        t = per[s.classroom.teacher_id]
        t["scores"].extend(scores)
        t["sittings"].append({
            "id": s.pk,
            "group": s.classroom.name,
            "midterm": s.midterm.title,
            "starts_at": _iso(s.starts_at),
            "deadline": _iso(s.deadline),
            "sat": len(scores),
            "roster": len(roster.get(s.classroom_id, ())),
            "score": round(sum(scores) / len(scores), 1) if scores else None,
            "released_at": _iso(s.results_released_at) if s.results_released else None,
            "release": release,
        })
    rows = []
    for teacher in teachers(q):
        t = per.get(teacher.pk)
        if not t:
            continue
        score = round(sum(t["scores"]) / len(t["scores"]), 1) if t["scores"] else None
        judged = [x for x in t["sittings"] if x["release"] != "waiting"]
        on_time = sum(1 for x in judged if x["release"] == "on_time")
        rows.append({
            "teacher": teacher_brief(teacher),
            "score": score,
            "sat": len(t["scores"]),
            "sittings": t["sittings"],
            "released_on_time": on_time,
            "release_judged": len(judged),
            "release_pct": _pct(on_time, len(judged)),
            "status": verdict(score, EXAM_GOOD, EXAM_FAIR),
        })
    rows.sort(key=lambda r: (r["score"] is None, -(r["score"] or 0), r["teacher"]["name"].casefold()))
    scored = [r for r in rows if r["score"] is not None]
    every = [x for t in per.values() for x in t["scores"]]
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "release_days": RELEASE_DAYS,
        "summary": {
            "teachers": len(rows),
            "score": round(sum(every) / len(every), 1) if every else None,
            "stable": sum(1 for r in scored if r["score"] >= EXAM_GOOD),
            "danger": sum(1 for r in scored if r["score"] < EXAM_FAIR),
        },
        "teachers": rows,
    }


# ── SMS xabarlar (r23) ───────────────────────────────────────────────────────

SMS_SEARCH = ["phone", "text", "user__first_name", "user__last_name", "user__username"]
#: lc-up's "Yuborilmagan": it never reached an operator (eskiz not reached, no balance, refused).
SMS_NOT_SENT = ("FAILED", "REJECTED")
SMS_STATUS_WORDS = {
    "PENDING": "Kutilmoqda",
    "SENT": "Yuborildi",
    "DELIVERED": "Yetkazildi",
    "UNDELIVERED": "Yetkazilmadi",
    "REJECTED": "Rad etildi",
    "FAILED": "Yuborilmadi",
    "UNCERTAIN": "Noaniq",
}
SMS_KIND_WORDS = {
    "debt_warning": "Qarz eslatmasi",
    "campaign": "Kampaniya",
    "test": "Test",
    "balance_low": "Balans kam",
    "balance_frozen": "Qarz uchun muzlatilgan",
}
#: The most rows one export writes.
SMS_EXPORT_MAX = 5_000


def _sms_rows(msgs) -> list[dict]:
    from sms import switchboard
    from sms import templates as T
    from sms.stats import CHARGED

    price = switchboard.price_per_part()
    out = []
    for m in msgs:
        parts = m.parts or T.parts(m.text)
        out.append({
            "id": m.pk,
            "at": _iso(m.created_at),
            "name": display_name(m.user) if m.user_id else "",
            "phone": m.phone,
            "text": m.text,
            "kind": m.kind,
            "kind_label": SMS_KIND_WORDS.get(m.kind, m.kind),
            "status": m.status,
            "status_label": SMS_STATUS_WORDS.get(m.status, m.status),
            "sent": m.status not in SMS_NOT_SENT,
            "parts": parts,
            "cost": parts * (m.unit_price or price) if m.status in CHARGED else 0,
            "template": bool(m.template_eskiz_id),
            "by": display_name(m.created_by) if m.created_by_id else "",
        })
    return out


def sms_report(params, today: date) -> dict:
    from sms.models import SmsMessage
    from sms.stats import cost_expr

    start, end = parse_range(params, today)
    lo, hi = _window(start, end)
    qs = apply_search(SmsMessage.objects.filter(created_at__gte=lo, created_at__lt=hi), params.get("q") or "", SMS_SEARCH)
    status = params.get("status") or ""
    if status == "sent":
        qs = qs.exclude(status__in=SMS_NOT_SENT)
    elif status == "failed":
        qs = qs.filter(status__in=SMS_NOT_SENT)
    template = params.get("template") or ""
    if template == "with":
        qs = qs.filter(template_eskiz_id__isnull=False)
    elif template == "without":
        qs = qs.filter(template_eskiz_id__isnull=True)
    sums = qs.aggregate(
        n=Count("id"),
        n_delivered=Count("id", filter=Q(status=SmsMessage.STATUS_DELIVERED)),
        n_undelivered=Count("id", filter=Q(status=SmsMessage.STATUS_UNDELIVERED)),
        n_failed=Count("id", filter=Q(status__in=SMS_NOT_SENT)),
        n_parts=Sum(Coalesce("parts", 1)),
        n_cost=Sum(cost_expr()),
    )
    totals = {k: int(sums[f"n_{k}" if k != "count" else "n"] or 0) for k in ("count", "delivered", "undelivered", "failed", "parts", "cost")}
    totals["sent"] = totals["count"] - totals["failed"]
    ordered = qs.select_related("user", "created_by").order_by("-created_at", "-id")
    if params.get("export") == "1":
        window, meta = ordered[:SMS_EXPORT_MAX], {"count": totals["count"], "page": 1, "page_size": SMS_EXPORT_MAX, "pages": 1}
    else:
        window, meta = paginate(ordered, params)
    return {"from": start.isoformat(), "to": end.isoformat(), "totals": totals, **meta, "results": _sms_rows(window)}


# ── Telegram guruhlar (r24) ──────────────────────────────────────────────────


def telegram_report(start: date, end: date, today: date, q: str = "") -> dict:
    from classes import telegram_group_api as tg_api
    from classes.models_telegram import ClassroomTelegramEvent as TgEvent, ClassroomTelegramMember as TgMember
    from telegram_posts.models import GroupPostDelivery as Delivery

    lo, hi = _window(start, end)
    live = Q(memberships__role=M.ROLE_STUDENT, memberships__status=M.STATUS_ACTIVE) & ~Q(memberships__seat_status=M.SEAT_TRIAL)
    rooms = list(
        apply_search(Classroom.objects.filter(is_active=True), q, ["name", "teacher__first_name", "teacher__last_name"])
        .select_related("teacher")
        .annotate(
            students=Count("memberships", filter=live, distinct=True),
            members=Count("telegram_members", filter=Q(telegram_members__status=TgMember.STATUS_JOINED), distinct=True),
        )
        .order_by("name", "id")
    )
    chats = {str(r.telegram_chat_id or "").strip() for r in rooms} - {""}
    posts = {
        p["chat_id"]: p
        for p in Delivery.objects.filter(chat_id__in=chats, run_on__gte=start, run_on__lte=end)
        .values("chat_id")
        .annotate(
            sent=Count("id", filter=Q(status=Delivery.STATUS_SENT)),
            failed=Count("id", filter=Q(status__in=(Delivery.STATUS_FAILED, Delivery.STATUS_MISSED))),
            last=Max("sent_at", filter=Q(status=Delivery.STATUS_SENT)),
        )
    }
    problems: dict[int, dict] = {}
    for ev in (
        TgEvent.objects.filter(classroom_id__in=[r.pk for r in rooms], action=TgEvent.ACTION_CONFIG_ERROR, created_at__gte=lo, created_at__lt=hi)
        .order_by("-created_at", "-id")
        .values("classroom_id", "detail", "created_at")
    ):
        problems.setdefault(ev["classroom_id"], {"detail": ev["detail"], "at": _iso(ev["created_at"])})
    configured = tg_api.is_configured()
    rows = []
    for r in rooms:
        chat = str(r.telegram_chat_id or "").strip()
        p = posts.get(chat) or {}
        problem = problems.get(r.pk)
        if not chat:
            state = "ulanmagan"
        elif problem or p.get("failed"):
            state = "muammo"
        else:
            state = "yaxshi"
        rows.append({
            "group": {"id": r.pk, "name": r.name},
            "teacher": display_name(r.teacher) if r.teacher_id else "",
            "linked": bool(chat),
            "managed": bool(chat) and configured,
            "link": bool(r.telegram_group_url),
            "students": r.students,
            "members": r.members,
            "coverage": _pct(min(r.members, r.students), r.students),
            "posts": p.get("sent", 0),
            "failed_posts": p.get("failed", 0),
            "last_post": _iso(p.get("last")),
            "problem": problem,
            "state": state,
        })
    linked = [r for r in rows if r["linked"]]
    students = sum(r["students"] for r in linked)
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "bot": configured,
        "summary": {
            "groups": len(rows),
            "linked": len(linked),
            "coverage": _pct(sum(min(r["members"], r["students"]) for r in linked), students),
            "problems": sum(1 for r in rows if r["state"] == "muammo"),
            "posts": sum(r["posts"] for r in rows),
        },
        "groups": rows,
    }


def telegram_health(room) -> dict:
    """One group's live check (``group_health``): three calls to Telegram, so one group at a time."""
    from classes.telegram_group import group_health

    h = group_health(room)
    return {
        "ok": h.ok, "title": h.title, "member_count": h.member_count, "bot_status": h.bot_status,
        "can_invite": h.can_invite, "can_restrict": h.can_restrict, "problem": h.problem,
    }


# ── Xodimlar faolligi (r27) ──────────────────────────────────────────────────

STAFF_ROLES = (
    C.ROLE_SUPER_ADMIN, C.ROLE_ADMIN, C.ROLE_ACCOUNTANT, C.ROLE_TEACHER, C.ROLE_SUPPORT_TEACHER, C.ROLE_TEST_ADMIN,
    C.ROLE_TEST_AUDITOR,
)
ROLE_LABEL = {
    C.ROLE_SUPER_ADMIN: "Ega",
    C.ROLE_ADMIN: "Administrator",
    C.ROLE_ACCOUNTANT: "Buxgalter",
    C.ROLE_TEACHER: "O'qituvchi",
    C.ROLE_SUPPORT_TEACHER: "Yordamchi o'qituvchi",
    C.ROLE_TEST_ADMIN: "Test admin",
    C.ROLE_TEST_AUDITOR: "Test auditor",
}
ACTIVITY_KINDS = {
    "guruh": "Guruhlar",
    "akkaunt": "Akkauntlar",
    "ruxsat": "Ruxsatlar",
    "tolov": "To'lovlar",
    "moliya": "Moliya",
    "davomat": "Davomat",
    "sms": "SMS",
    "imtihon": "Imtihonlar",
}
#: Rows read per source: a quarter of one person's work is far below it; past it the answer says it was cut.
SOURCE_CAP = 3_000
#: Rows one person's list shows (the counts cover them all).
ITEMS_SHOWN = 500

_MEMBERSHIP_WORDS = {
    "ADDED": "Guruhga qo'shdi", "REMOVED": "Guruhdan chiqardi", "REINSTATED": "Guruhga qaytardi",
    "ROLE_CHANGED": "Rolini o'zgartirdi", "STATUS_CHANGED": "Holatini o'zgartirdi", "DELETED": "A'zolikni o'chirdi",
}
_ADMIN_WORDS = {
    "admin_user_update": "Akkauntni tahrirladi",
    "admin_freeze": "Akkauntni muzlatdi",
    "admin_unfreeze": "Akkauntni muzdan chiqardi",
    "admin_revoke_sessions": "Barcha qurilmalardan chiqardi",
    "admin_one_time_password": "Bir martalik parol berdi",
    "admin_permissions": "Ruxsatlarini o'zgartirdi",
    "admin_access_off": "Kirishni o'chirdi",
    "admin_access_on": "Kirishni qayta yoqdi",
}
_GRANT_WORDS = {
    "GRANTED": "Test ruxsatini berdi", "REVOKED": "Test ruxsatini oldi", "EXPIRED": "Test ruxsati tugadi",
    "EXTENDED": "Test ruxsatini uzaytirdi", "RESTORED": "Test ruxsatini qaytardi", "BACKFILLED": "Test ruxsatini tikladi",
}
_ENTRY_WORDS = {"payment": "To'lov qabul qildi", "refund": "Pulni qaytardi", "adjust": "Balansni tuzatdi", "extra": "Qo'shimcha to'lov oldi"}


def staff_members() -> list:
    return list(
        User.objects.filter(Q(role__in=STAFF_ROLES) | Q(is_superuser=True), is_active=True).order_by("first_name", "last_name", "id")
    )


def staff_brief(user) -> dict:
    role = C.ROLE_SUPER_ADMIN if user.is_superuser and user.role not in STAFF_ROLES else user.role
    return {"id": user.pk, "name": display_name(user), "role": role, "role_label": ROLE_LABEL.get(role, role)}


@dataclass
class _Act:
    actor: int
    at: datetime
    kind: str
    title: str


def _name(first, last, username) -> str:
    return f"{first or ''} {last or ''}".strip() or username or ""


def _activity(ids: set[int], lo: datetime, hi: datetime) -> tuple[list[_Act], bool]:
    """Every recorded action of these people in ``[lo, hi)``; whether a source was cut at :data:`SOURCE_CAP`."""
    from access.models import AccessGrantEvent
    from billing.models import Entry, ExtraIncome, Expense, SalaryPayment, SeatDiscount, SeatPriceChange, StaffAdjustment
    from classes.models_schedule import MidtermSchedule
    from sms.models import SmsMessage
    from users.admin_audit import ADMIN_EVENT_TYPES
    from users.models import SecurityAuditEvent

    acts: list[_Act] = []
    cut = False

    def take(qs):
        nonlocal cut
        rows = list(qs[: SOURCE_CAP + 1])
        if len(rows) > SOURCE_CAP:
            cut = True
        return rows[:SOURCE_CAP]

    def when(field):
        return {f"{field}__gte": lo, f"{field}__lt": hi}

    for e in take(
        MembershipEvent.objects.filter(actor_id__in=ids, **when("created_at"))
        .values("actor_id", "created_at", "action", "student_name", "classroom_name", "note")
        .order_by("-created_at")
    ):
        title = f"{_MEMBERSHIP_WORDS.get(e['action'], e['action'])}: {e['student_name']} · {e['classroom_name']}"
        acts.append(_Act(e["actor_id"], e["created_at"], "guruh", title + (f" ({e['note']})" if e["note"] else "")))

    for e in take(
        SecurityAuditEvent.objects.filter(event_type__in=ADMIN_EVENT_TYPES, **when("created_at"))
        .values("created_at", "event_type", "detail", "user__first_name", "user__last_name", "user__username")
        .order_by("-created_at")
    ):
        actor = (e["detail"] or {}).get("actor_id")
        if actor in ids:
            who = _name(e["user__first_name"], e["user__last_name"], e["user__username"])
            acts.append(_Act(actor, e["created_at"], "akkaunt", f"{_ADMIN_WORDS.get(e['event_type'], e['event_type'])}: {who}"))

    for e in take(
        AccessGrantEvent.objects.filter(actor_id__in=ids, **when("created_at"))
        .values("actor_id", "created_at", "action", "grant__user__first_name", "grant__user__last_name", "grant__user__username")
        .order_by("-created_at")
    ):
        who = _name(e["grant__user__first_name"], e["grant__user__last_name"], e["grant__user__username"])
        acts.append(_Act(e["actor_id"], e["created_at"], "ruxsat", f"{_GRANT_WORDS.get(e['action'], e['action'])}: {who}"))

    for e in take(
        Entry.objects.filter(created_by_id__in=ids, kind__in=tuple(_ENTRY_WORDS), **when("created_at"))
        .values("created_by_id", "created_at", "kind", "amount", "account__name")
        .order_by("-created_at")
    ):
        acts.append(_Act(e["created_by_id"], e["created_at"], "tolov", f"{_ENTRY_WORDS[e['kind']]}: {_money(e['amount'])} · {e['account__name']}"))
    for e in take(
        Entry.objects.filter(voided_by_id__in=ids, **when("voided_at")).values("voided_by_id", "voided_at", "amount", "account__name").order_by("-voided_at")
    ):
        acts.append(_Act(e["voided_by_id"], e["voided_at"], "tolov", f"To'lovni bekor qildi: {_money(e['amount'])} · {e['account__name']}"))

    for e in take(
        Expense.objects.filter(created_by_id__in=ids, **when("created_at")).values("created_by_id", "created_at", "amount", "category__name").order_by("-created_at")
    ):
        acts.append(_Act(e["created_by_id"], e["created_at"], "moliya", f"Xarajat kiritdi: {_money(e['amount'])} · {e['category__name']}"))
    for e in take(
        Expense.objects.filter(voided_by_id__in=ids, **when("voided_at")).values("voided_by_id", "voided_at", "amount", "category__name").order_by("-voided_at")
    ):
        acts.append(_Act(e["voided_by_id"], e["voided_at"], "moliya", f"Xarajatni bekor qildi: {_money(e['amount'])} · {e['category__name']}"))
    for e in take(
        SalaryPayment.objects.filter(created_by_id__in=ids, **when("created_at")).values("created_by_id", "created_at", "amount", "staff_name").order_by("-created_at")
    ):
        acts.append(_Act(e["created_by_id"], e["created_at"], "moliya", f"Ish haqi berdi: {_money(e['amount'])} · {e['staff_name']}"))
    for e in take(
        StaffAdjustment.objects.filter(created_by_id__in=ids, **when("created_at"))
        .values("created_by_id", "created_at", "amount", "staff_name", "kind")
        .order_by("-created_at")
    ):
        word = "Bonus yozdi" if e["kind"] == "bonus" else "Jarima yozdi"
        acts.append(_Act(e["created_by_id"], e["created_at"], "moliya", f"{word}: {_money(e['amount'])} · {e['staff_name']}"))
    for e in take(
        ExtraIncome.objects.filter(created_by_id__in=ids, **when("created_at")).values("created_by_id", "created_at", "amount", "buyer_name").order_by("-created_at")
    ):
        acts.append(_Act(e["created_by_id"], e["created_at"], "moliya", f"Qo'shimcha daromad kiritdi: {_money(e['amount'])}" + (f" · {e['buyer_name']}" if e["buyer_name"] else "")))
    for e in take(
        SeatDiscount.objects.filter(created_by_id__in=ids, **when("created_at"))
        .values("created_by_id", "created_at", "amount", "percent", "seat__account__name")
        .order_by("-created_at")
    ):
        size = _money(e["amount"]) if e["amount"] else f"{e['percent']:g}%"
        acts.append(_Act(e["created_by_id"], e["created_at"], "moliya", f"Chegirma berdi: {size} · {e['seat__account__name']}"))
    for e in take(
        SeatPriceChange.objects.filter(changed_by_id__in=ids, **when("changed_at"))
        .values("changed_by_id", "changed_at", "new_price", "seat__account__name")
        .order_by("-changed_at")
    ):
        price = _money(e["new_price"]) if e["new_price"] is not None else "guruh narxi"
        acts.append(_Act(e["changed_by_id"], e["changed_at"], "moliya", f"Narxni o'zgartirdi: {price} · {e['seat__account__name']}"))

    # A register is one action, however many students it marks.
    for e in take(
        AttendanceRecord.objects.filter(marked_by_id__in=ids, **when("marked_at"))
        .values("marked_by_id", "session_id", "session__date", "session__classroom__name")
        .annotate(n=Count("id"), at=Max("marked_at"))
        .order_by("-at")
    ):
        acts.append(_Act(
            e["marked_by_id"], e["at"], "davomat",
            f"Davomat belgiladi: {e['session__classroom__name']} · {e['session__date'].isoformat()} ({e['n']} o'quvchi)",
        ))

    # A campaign (or a day's tests) is one action, however many SMS it sends.
    for e in take(
        SmsMessage.objects.filter(created_by_id__in=ids, **when("created_at"))
        .values("created_by_id", "campaign_id", "kind", "run_on")
        .annotate(n=Count("id"), at=Max("created_at"))
        .order_by("-at")
    ):
        what = f"SMS kampaniya #{e['campaign_id']}" if e["campaign_id"] else SMS_KIND_WORDS.get(e["kind"], "SMS")
        acts.append(_Act(e["created_by_id"], e["at"], "sms", f"{what} yubordi ({e['n']} ta)"))

    for e in take(
        MidtermSchedule.objects.filter(released_by_id__in=ids, results_released=True, **when("results_released_at"))
        .values("released_by_id", "results_released_at", "classroom__name", "midterm__title")
        .order_by("-results_released_at")
    ):
        acts.append(_Act(
            e["released_by_id"], e["results_released_at"], "imtihon",
            f"Imtihon natijalarini e'lon qildi: {e['midterm__title'] or 'midterm'} · {e['classroom__name']}",
        ))
    return acts, cut


def staff_activity_list(start: date, end: date) -> dict:
    people = staff_members()
    lo, hi = _window(start, end)
    acts, cut = _activity({p.pk for p in people}, lo, hi)
    counts = Counter(a.actor for a in acts)
    rows = [{**staff_brief(p), "count": counts.get(p.pk, 0)} for p in people]
    rows.sort(key=lambda r: (-r["count"], r["name"].casefold()))
    return {"from": start.isoformat(), "to": end.isoformat(), "truncated": cut, "staff": rows}


def staff_activity(person, start: date, end: date) -> dict:
    lo, hi = _window(start, end)
    acts, cut = _activity({person.pk}, lo, hi)
    acts.sort(key=lambda a: a.at, reverse=True)
    per_day = Counter(timezone.localtime(a.at).date() for a in acts)
    days = []
    d = start
    while d <= end:
        days.append({"day": d.isoformat(), "count": per_day.get(d, 0)})
        d += timedelta(days=1)
    kinds = Counter(a.kind for a in acts)
    return {
        "staff": staff_brief(person),
        "from": start.isoformat(),
        "to": end.isoformat(),
        "total": len(acts),
        "truncated": cut or len(acts) > ITEMS_SHOWN,
        "by_kind": [{"kind": k, "label": ACTIVITY_KINDS[k], "count": kinds[k]} for k in ACTIVITY_KINDS if kinds.get(k)],
        "by_day": days,
        "items": [
            {"at": _iso(a.at), "kind": a.kind, "kind_label": ACTIVITY_KINDS[a.kind], "title": a.title} for a in acts[:ITEMS_SHOWN]
        ],
    }

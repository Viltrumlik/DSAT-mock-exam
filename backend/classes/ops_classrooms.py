"""/ops Classrooms as a Django-admin changelist and change form (plan 2026-10-15-ops-detail-pages)."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta

from django.db.models import Count, F, Q
from django.utils import timezone

from users.changelist import to_int
from users.models import User
from users.people_detail import display_name, iso, section_of

from .models import Assignment, Classroom, ClassroomMembership

STUDENT, TA, ACTIVE = (
    ClassroomMembership.ROLE_STUDENT, ClassroomMembership.ROLE_TA, ClassroomMembership.STATUS_ACTIVE,
)
SESSIONS_LIMIT = 20
HOMEWORK_LIMIT = 20
HISTORY_LIMIT = 200
LEFT_LIMIT = 50

SEAT_TRIAL = ClassroomMembership.SEAT_TRIAL
#: A class's students: active STUDENT seats. TAs, teachers and removed seats are not students, and neither is a demo
#: (trial) seat: it holds a chair (the capacity check counts everyone) but is counted apart, as ``demo``.
STUDENT_SEATS = Count(
    "memberships",
    filter=Q(memberships__role=ClassroomMembership.ROLE_STUDENT, memberships__status=ClassroomMembership.STATUS_ACTIVE)
    & ~Q(memberships__seat_status=SEAT_TRIAL),
    distinct=True,
)
#: Paired with lc-up: a confirmed link whose group lc-up has not deleted (lcup.guards.is_lcup_managed,
#: without its LCUP_ENABLED switch). A class with no link at all is unpaired.
PAIRED = Q(lcup_group_link__status="confirmed", lcup_group_link__deleted_in_lcup_at__isnull=True)

_SUBJECTS = dict(Classroom.SUBJECT_CHOICES)
_LEVELS = dict(Classroom.LEVEL_CHOICES)
#: The Days filter's words, the console's own (the model's choices stay as they are; a new choice shows its own label).
_DAYS = {**dict(Classroom.DAYS_CHOICES), Classroom.DAYS_ODD: "Toq kunlar", Classroom.DAYS_EVEN: "Juft kunlar"}


def _present(qs, field, labels=None, blank=None):
    """The values ``field`` holds in ``qs``, each with its count; a blank one becomes ``blank`` or is left out."""
    rows = qs.order_by().values(field).annotate(n=Count("pk", distinct=True))
    out = []
    for r in rows:
        v = r[field]
        if v in (None, ""):
            if blank:
                out.append((blank[0], blank[1], r["n"]))
            continue
        out.append((str(v), str((labels or {}).get(v, v)), r["n"]))
    return sorted(out, key=lambda c: c[1].casefold())


def _teacher_choices(qs):
    rows = (
        qs.exclude(teacher__isnull=True).order_by()
        .values("teacher_id", "teacher__first_name", "teacher__last_name", "teacher__username")
        .annotate(n=Count("pk", distinct=True))
    )
    out = [
        (str(r["teacher_id"]),
         f"{r['teacher__first_name'] or ''} {r['teacher__last_name'] or ''}".strip() or r["teacher__username"], r["n"])
        for r in rows
    ]
    return sorted(out, key=lambda c: c[1].casefold())


def _branch_choices(qs):
    rows = (
        qs.exclude(branch__isnull=True).order_by().values("branch_id", "branch__name")
        .annotate(n=Count("pk", distinct=True))
    )
    return sorted(((str(r["branch_id"]), r["branch__name"], r["n"]) for r in rows), key=lambda c: c[1].casefold())


CLASS_FILTERS = {
    "subject": ("Fan", lambda qs: _present(qs, "subject", _SUBJECTS), lambda v: Q(subject=v)),
    "level": ("Daraja", lambda qs: _present(qs, "level", _LEVELS, blank=("untagged", "Darajasiz")),
              lambda v: (Q(level="") | Q(level__isnull=True)) if v == "untagged" else Q(level=v)),
    "teacher": ("O'qituvchi", _teacher_choices, lambda v: Q(teacher_id=to_int(v)) if to_int(v) else None),
    "branch": ("Filial", _branch_choices, lambda v: Q(branch_id=to_int(v)) if to_int(v) else None),
    "days": ("Dars kunlari", lambda qs: _present(qs, "lesson_days", _DAYS), lambda v: Q(lesson_days=v)),
    "lcup": ("lc-up",
             lambda qs: [("paired", "Bog'langan", qs.filter(PAIRED).count()),
                         ("unpaired", "Bog'lanmagan", qs.exclude(PAIRED).count())],
             lambda v: {"paired": PAIRED, "unpaired": ~PAIRED}.get(v)),
    "status": ("Holat",
               lambda qs: [("active", "Faol", qs.filter(is_active=True).count()),
                           ("archived", "Arxivlangan", qs.filter(is_active=False).count())],
               lambda v: {"active": Q(is_active=True), "archived": Q(is_active=False)}.get(v)),
}

CLASS_ORDERING = {
    "name": (F("name").asc(),), "-name": (F("name").desc(),),
    "students": (F("students").asc(),), "-students": (F("students").desc(),),
    "created": (F("created_at").asc(),), "-created": (F("created_at").desc(),),
}
CLASS_SEARCH = ["name", "room_number", "teacher__first_name", "teacher__last_name", "teacher__username"]


def class_row(room, managed: set[int]) -> dict:
    return {
        "id": room.pk, "name": room.name, "subject": room.subject, "level": room.level or "",
        "teacher": {"id": room.teacher_id, "name": display_name(room.teacher)} if room.teacher_id else None,
        "students": getattr(room, "students", 0) or 0, "lesson_days": room.lesson_days or "",
        "lesson_time": room.lesson_time or "", "room_number": room.room_number or "",
        "branch": room.branch.name if room.branch_id else "", "lcup": room.pk in managed,
        "is_active": room.is_active, "created_at": iso(room.created_at),
    }


# ── change form ───────────────────────────────────────────────────────────


def _person(u):
    return {"id": u.pk, "name": display_name(u)} if u is not None else None


def _student_seats(room):
    """Every active student seat, a demo one included: the roster lists them (the page puts the demo apart)."""
    return ClassroomMembership.objects.filter(classroom=room, role=STUDENT, status=ACTIVE).select_related("user")


def _demo_count(room) -> int:
    return _student_seats(room).filter(seat_status=SEAT_TRIAL).count()


def _lcup_block(room):
    from lcup.guards import LCUP_OWNED_CLASS_FIELDS, is_lcup_managed
    from lcup.models import LcupGroupLink

    link = LcupGroupLink.objects.filter(classroom=room).first()
    if link is None:
        return None
    managed = is_lcup_managed(room)
    return {
        "managed": managed,
        "group_name": link.name,
        "status": link.status,
        "locked_fields": list(LCUP_OWNED_CLASS_FIELDS) if managed else [],
    }


def classroom_core(room) -> dict:
    """What the class's change form opens with: its fields, its staff, its size and its lc-up pairing."""
    from lcup.guards import seats_locked

    tas = (
        ClassroomMembership.objects.filter(classroom=room, role=TA, status__in=ClassroomMembership.NON_REMOVED_STATUSES)
        .select_related("user")
    )
    return {
        "id": room.pk,
        "name": room.name,
        "subject": room.subject,
        "level": room.level or "",
        "description": room.description or "",
        "lesson_days": room.lesson_days or "",
        "lesson_time": room.lesson_time or "",
        "lesson_hours": room.lesson_hours,
        "start_date": iso(room.start_date),
        "room_number": room.room_number or "",
        "branch": {"id": room.branch_id, "name": room.branch.name} if room.branch_id else None,
        "telegram_chat_id": room.telegram_chat_id or "",
        "telegram_group_url": room.telegram_group_url or "",
        "max_students": room.max_students,
        "monthly_price": room.monthly_price,
        # Seats are billed per lesson (first month whole, then each lesson day): the Activate dialog says so.
        "lesson_billing": _billed_per_lesson(),
        "seats_open": not seats_locked(),
        "schedule_summary": room.schedule_summary or "",
        "is_active": room.is_active,
        "join_code": room.join_code,
        "created_at": iso(room.created_at),
        "teacher": _person(room.teacher) if room.teacher_id else None,
        "tas": sorted((_person(m.user) for m in tas), key=lambda p: p["name"].casefold()),
        "students": _student_seats(room).exclude(seat_status=SEAT_TRIAL).count(),
        "demo": _demo_count(room),
        "lcup": _lcup_block(room),
        "glance": _glance(room),
    }


def _billed_per_lesson() -> bool:
    from billing import conf

    return conf.lesson_billing() and conf.ledger_is_ours()


def _glance(room) -> dict:
    """
    The figures the change form's header shows on its Overview: attendance over every marked
    lesson and the last lesson's day, homework handed in over everything published to the students
    sitting now, and how many of them owe lc-up — each the same reading as its tab.
    """
    from lcup.models import LcupStudentLink

    from .analytics import _completion_map
    from .attendance import compute_attendance_score
    from .models_attendance import AttendanceRecord, AttendanceSession

    every = list(AttendanceRecord.objects.filter(session__classroom=room).values_list("status", flat=True))
    last = AttendanceSession.objects.filter(classroom=room).order_by("-date").values_list("date", flat=True).first()
    seats = _student_seats(room)
    # A demo seat is not a student: it is not expected to hand homework in, and its mark is not a student marked.
    ids = list(seats.exclude(seat_status=SEAT_TRIAL).values_list("user_id", flat=True))
    work = [a for a in _homework_work(room) if a.status == Assignment.STATUS_PUBLISHED]
    published = {a.pk for a in work}
    done = _completion_map(room, ids, work) if ids and work else {}
    return {
        "attendance_rate": compute_attendance_score(every) if every else None,
        "last_lesson": iso(last),
        "homework": {
            "assignments": len(published),
            "handed_in": sum(len(done.get(u, set()) & published) for u in ids),
            "expected": len(ids) * len(published),
        },
        "owing": sum(1 for b in _owed_balances(ids).values() if b is not None and b < 0) if ids else 0,
        "today": _today(room, ids),
    }


#: Today's register in the header's words, in this order.
_MARKS = (("present", "PRESENT"), ("late", "LATE"), ("absent", "ABSENT"), ("excused", "EXCUSED"))


def _today(room, student_ids: list) -> dict | None:
    """
    "Does it meet today, and is the register done?" (design handoff, scenario 5: "header shows today's
    lesson and the roster count"). None when the class has no lesson today — by its days once it has
    begun (a live class only), or a register opened today on any day. ``marked`` is None while no
    register is open, else today's marks by kind, of ``student_ids`` only (a demo seat's mark is not a student's).
    Its days are the timetable's less a day called off or moved away, plus a lesson moved in
    (``lesson_changes.is_lesson_day``).
    """
    from .lesson_changes import is_lesson_day, off_on
    from .lesson_schedule import has_begun
    from .models_attendance import AttendanceRecord, AttendanceSession
    from .seat_actions import weekdays_of

    day = timezone.localdate()
    register = AttendanceSession.objects.filter(classroom=room, date=day).exists()
    scheduled = room.is_active and is_lesson_day(room, day) and has_begun(room, day)
    # A lesson called off or moved away is not today's lesson, even when a register was opened for it: the header
    # says so, with the reason, instead of counting marks.
    off = off_on([room.pk], day).get(room.pk)
    if off and room.is_active and day.isoweekday() in weekdays_of(room):
        return {"lesson_time": room.lesson_time or "", "students": len(student_ids), "marked": None, "change": off}
    if not (register or scheduled):
        return None
    marked = None
    if register:
        counts = dict(
            AttendanceRecord.objects.filter(session__classroom=room, session__date=day, student_id__in=student_ids)
            .order_by().values("status").annotate(n=Count("pk")).values_list("status", "n")
        )
        marked = {word: counts.get(status, 0) for word, status in _MARKS}
    return {"lesson_time": room.lesson_time or "", "students": len(student_ids), "marked": marked}


def _homework_work(room):
    """Graded homework-type work (no classwork, no drafts) — the same reading as the person page's homework."""
    from .analytics import _academic_assignments

    return [a for a in _academic_assignments(room) if a.category != Assignment.CATEGORY_CLASSWORK]


def _owed_balances(ids) -> dict:
    """user id -> balance for the roster's Owes: the ledger's once it is the master (leaving lc-up, 1 Dec 2026), else lc-up's."""
    from billing.conf import ledger_is_ours

    if ledger_is_ours():
        from billing.reads import balances_by_user

        return balances_by_user(ids)
    from lcup.models import LcupStudentLink

    return dict(LcupStudentLink.objects.filter(user_id__in=ids).values_list("user_id", "balance"))


def roster_part(room, request=None) -> dict:
    from lcup.models import LcupStudentLink
    from users.photos import profile_image_url

    from .analytics import _completion_map
    from .attendance import compute_attendance_score
    from .models_attendance import AttendanceRecord
    from .seat_actions import frozen_on

    seats = sorted(_student_seats(room), key=lambda s: display_name(s.user).casefold())
    ids = [s.user_id for s in seats]
    froze = frozen_on(room) if any(s.seat_status == ClassroomMembership.SEAT_FROZEN for s in seats) else {}
    came = (AttendanceRecord.STATUS_PRESENT, AttendanceRecord.STATUS_LATE)
    statuses = defaultdict(list)
    for student_id, status in AttendanceRecord.objects.filter(
        session__classroom=room, student_id__in=ids
    ).values_list("student_id", "status"):
        statuses[student_id].append(status)
    balances = _owed_balances(ids)
    work = _homework_work(room)
    published = {a.pk for a in work if a.status == Assignment.STATUS_PUBLISHED}
    done = _completion_map(room, ids, work) if ids and work else {}

    def homework_rate(user_id):
        if not published:
            return None
        return round(100.0 * len(done.get(user_id, set()) & published) / len(published), 1)

    def owes(user_id):
        balance = balances.get(user_id)
        return int(-balance) if balance is not None and balance < 0 else None

    return {
        "students": [
            {
                "id": s.user_id,
                "name": display_name(s.user),
                "username": s.user.username,
                # The photo beside the name, as on every people list (owner, 2026-10-15).
                "avatar_url": profile_image_url(s.user, request),
                "section": section_of(s.user),
                # Under the name in the group page's roster, as lc-up lists a group (22 Nov 2026).
                "phone": s.user.phone_number or "",
                "joined_at": iso(s.joined_at),
                "seat_status": s.seat_status,
                "seat_start_date": iso(s.seat_start_date),
                # What Fix date puts right on a frozen seat; a seat that is not frozen has no such date.
                "seat_frozen_on": iso(froze.get(s.user_id)) if s.seat_status == ClassroomMembership.SEAT_FROZEN else None,
                "owes": owes(s.user_id),
                "attendance_rate": compute_attendance_score(statuses[s.user_id]) if statuses[s.user_id] else None,
                "homework_rate": homework_rate(s.user_id),
                # A demo's own figure: the lessons they came to here (present or late); None for any other seat.
                "demo_lessons": sum(1 for st in statuses[s.user_id] if st in came) if s.seat_status == SEAT_TRIAL else None,
            }
            for s in seats
        ],
        # Whose seat ended here on a known day, so a leaving date typed wrong can be put right.
        "left": [
            {"id": s.user_id, "name": display_name(s.user), "section": section_of(s.user), "seat_left_on": iso(s.seat_left_on)}
            for s in ClassroomMembership.objects.filter(
                classroom=room, role=STUDENT, status=ClassroomMembership.STATUS_REMOVED, seat_left_on__isnull=False
            ).select_related("user").order_by("-seat_left_on")[:LEFT_LIMIT]
        ],
    }


def class_attendance_part(room, request=None) -> dict:
    from lcup.models import LcupAttendancePush

    from .attendance import compute_attendance_score
    from .models_attendance import AttendanceRecord, AttendanceSession

    sessions = list(AttendanceSession.objects.filter(classroom=room).order_by("-date", "-pk")[:SESSIONS_LIMIT])
    counts = defaultdict(dict)
    for r in (
        AttendanceRecord.objects.filter(session_id__in=[s.pk for s in sessions]).order_by()
        .values("session_id", "status").annotate(n=Count("pk"))
    ):
        counts[r["session_id"]][r["status"]] = r["n"]
    pushes = dict(
        LcupAttendancePush.objects.filter(group__classroom=room, date__in=[s.date for s in sessions])
        .values_list("date", "state")
    )
    every = list(AttendanceRecord.objects.filter(session__classroom=room).values_list("status", flat=True))
    return {
        "sessions": [
            {
                "date": iso(s.date),
                "present": counts[s.pk].get(AttendanceRecord.STATUS_PRESENT, 0),
                "late": counts[s.pk].get(AttendanceRecord.STATUS_LATE, 0),
                "absent": counts[s.pk].get(AttendanceRecord.STATUS_ABSENT, 0),
                "excused": counts[s.pk].get(AttendanceRecord.STATUS_EXCUSED, 0),
                "lcup_push": pushes.get(s.date),
            }
            for s in sessions
        ],
        "rate": compute_attendance_score(every) if every else None,
    }


def homework_part(room, request=None) -> dict:
    from .analytics import _completion_map

    work = [a for a in _homework_work(room) if a.status == Assignment.STATUS_PUBLISHED]
    work.sort(key=lambda a: a.created_at, reverse=True)
    work.sort(key=lambda a: (a.due_at is not None, a.due_at), reverse=True)  # by due date, undated last
    work = work[:HOMEWORK_LIMIT]
    ids = list(_student_seats(room).values_list("user_id", flat=True))
    done = _completion_map(room, ids, work) if ids and work else {}
    turned_in = defaultdict(int)
    for completed in done.values():
        for assignment_id in completed:
            turned_in[assignment_id] += 1
    return {
        "assignments": [
            {"id": a.pk, "title": a.title, "due_at": iso(a.due_at), "turned_in": turned_in[a.pk], "students": len(ids)}
            for a in work
        ]
    }


#: The class side of a membership event — the person page's ``MEMBERSHIP_ACTIONS`` read "Added to <class>". In the
#: admin console's Uzbek (owner, 2026-12-02).
CLASS_MEMBERSHIP_ACTIONS = {
    "ADDED": "Qo'shildi", "REMOVED": "Chiqarildi", "REINSTATED": "Qaytdi", "ROLE_CHANGED": "Lavozimi o'zgardi",
    "STATUS_CHANGED": "Holati o'zgardi", "DELETED": "O'rni o'chirildi",
}
_ROLE_WORDS = {"ADMIN": "ega", "OWNER": "ega", "TEACHER": "o'qituvchi", "TA": "yordamchi o'qituvchi"}


def class_history_part(room, request=None) -> dict:
    from .models_membership_audit import ClassroomMembershipEvent

    events = list(
        ClassroomMembershipEvent.objects.filter(classroom=room).order_by("-created_at", "-pk")[: HISTORY_LIMIT + 1]
    )
    items = []
    for ev in events[:HISTORY_LIMIT]:
        title = CLASS_MEMBERSHIP_ACTIONS.get(ev.action, ev.action.replace("_", " ").capitalize())
        if ev.student_name:
            title += f" — {ev.student_name}"
        role = _ROLE_WORDS.get(ev.new_role)  # a staff seat says so; a student's is the default
        if role:
            title += f" ({role})"
        if ev.note:
            title += f": {ev.note}"
        items.append({"at": iso(timezone.localtime(ev.created_at)), "title": title, "by": ev.actor_name or ""})
    return {"items": items, "truncated": len(events) > HISTORY_LIMIT}


def class_telegram_part(room, request=None) -> dict:
    """The class Telegram group for /ops (plan 2026-10-16): the bot's health in it, who the site
    knows is inside, which of them the bot looks after, and who is frozen — the admin's list
    for removing old members by hand. Telegram gives a head count, never a list, so "in_group"
    and "known" differ until everybody has signed in."""
    from users.audience import FROZEN_LCUP_DEBT

    from . import telegram_group as tg
    from .models_telegram import ClassroomTelegramMember

    if not tg.chat_id_for(room):
        return {
            "configured": False,
            "health": None,
            "counts": {"in_group": None, "known": 0, "managed": 0, "frozen_in_group": 0},
            "members": [],
        }
    health = tg.group_health(room)
    rows = (
        ClassroomTelegramMember.objects.filter(classroom=room)
        .select_related("user")
        .order_by("status", "-updated_at")[:500]
    )
    members = []
    for r in rows:
        u = r.user
        members.append({
            "id": r.pk,
            "user_id": r.user_id,
            "name": display_name(u),
            "telegram_user_id": r.telegram_user_id,
            "telegram_username": r.telegram_username,
            "telegram_display_name": r.telegram_display_name,
            "status": r.status,
            "managed": r.is_managed,
            "frozen": bool(u and u.is_frozen),
            "frozen_for_debt": bool(u and u.is_frozen and u.frozen_reason == FROZEN_LCUP_DEBT),
            "joined_at": iso(r.joined_at) if r.joined_at else None,
        })
    inside = [m for m in members if m["status"] == ClassroomTelegramMember.STATUS_JOINED]
    return {
        "configured": True,
        "health": {
            "ok": health.ok, "title": health.title,
            "member_count": health.member_count, "problem": health.problem,
        },
        "counts": {
            "in_group": health.member_count,
            "known": len(inside),
            "managed": sum(1 for m in inside if m["managed"]),
            "frozen_in_group": sum(1 for m in inside if m["frozen"]),
        },
        "members": members,
    }


def _register_month(request, today):
    """The month the register grid shows: ``?month=YYYY-MM``, else this month."""
    raw = str(request.query_params.get("month") or "") if request is not None else ""
    try:
        year, month = (int(part) for part in raw.split("-"))
        return date(year, month, 1)
    except ValueError:
        return today.replace(day=1)


def _changed_days(room, first, last) -> dict:
    """Each day of ``[first, last]`` a lesson change touches for this class, and how (``lesson_changes``, 2026-11-25):
    a day it called off or moved away (``new_day``), a lesson moved to it (``from_day``), or a centre holiday on one
    of its weekdays. Its own change wins over a holiday the same day."""
    from .lesson_schedule import has_begun
    from .models_lesson_changes import LessonChange
    from .seat_actions import weekdays_of

    rows = (
        LessonChange.objects.filter(undone_at__isnull=True)
        .filter(Q(classroom=room) | Q(classroom__isnull=True))
        .filter(Q(day__range=(first, last)) | Q(new_day__range=(first, last)))
        .order_by("pk")
    )
    weekdays = weekdays_of(room)
    out = {}
    for change in rows:
        said = {"id": change.pk, "kind": change.kind, "reason": change.reason, "holiday": change.classroom_id is None}
        if change.classroom_id is None:
            day = change.day
            if room.is_active and first <= day <= last and day.isoweekday() in weekdays and has_begun(room, day):
                out.setdefault(day, said)
            continue
        if first <= change.day <= last:
            out[change.day] = {**said, "new_day": iso(change.new_day)} if change.new_day else said
        if change.new_day and first <= change.new_day <= last:
            out[change.new_day] = {**said, "from_day": iso(change.day)}
    return out


def register_part(room, request=None) -> dict:
    """``…/register/?month=YYYY-MM`` — the group page's register grid, lc-up's "Davomat" (22 Nov 2026): every
    lesson date of one month (the registers held, and the days it meets that are still ahead) by every student, with
    each mark. Read-only; marking stays the classroom register's (``views_attendance``).

    A student sitting now is listed with the day they joined (a lesson before it is not theirs) and, for a frozen
    seat, the day it froze. Someone marked that month who has since left is listed too, flagged ``left``.

    Each date says its lesson ``change`` (``_changed_days``), else null. A day called off or moved away stays a
    column, gone by or not, so it can be undone; a lesson moved in is a column of its own.
    """
    from .lesson_schedule import has_begun, lesson_days_in_range
    from .models_attendance import AttendanceRecord, AttendanceSession
    from .seat_actions import frozen_on

    today = timezone.localdate()
    first = _register_month(request, today)
    last = (first + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    sessions = list(AttendanceSession.objects.filter(classroom=room, date__range=(first, last)))
    held = {s.date for s in sessions}
    # The days it meets from today on: today's lesson is a column before its register opens (to cancel or move it).
    scheduled = (
        [d for d in lesson_days_in_range(room, max(first, today), last) if has_begun(room, d)]
        if room.is_active
        else []
    )
    marks = defaultdict(dict)
    for student_id, day, status in AttendanceRecord.objects.filter(session__in=sessions).values_list(
        "student_id", "session__date", "status"
    ):
        marks[student_id][iso(day)] = status

    # Paying and frozen seats first, a demo seat after them, each block by name.
    seats = sorted(_student_seats(room), key=lambda s: (s.seat_status == SEAT_TRIAL, display_name(s.user).casefold()))
    sitting = {s.user_id for s in seats}
    froze = frozen_on(room) if any(s.seat_status == ClassroomMembership.SEAT_FROZEN for s in seats) else {}
    students = [
        {
            "id": s.user_id,
            "name": display_name(s.user),
            "section": section_of(s.user),
            "joined": iso(timezone.localdate(s.joined_at)) if s.joined_at else None,
            "seat_status": s.seat_status,
            "is_demo": s.seat_status == SEAT_TRIAL,
            "frozen_on": iso(froze.get(s.user_id)) if s.seat_status == ClassroomMembership.SEAT_FROZEN else None,
            "left": False,
            "marks": marks.get(s.user_id, {}),
        }
        for s in seats
    ]
    gone = User.objects.filter(pk__in=[pk for pk in marks if pk not in sitting])
    students += sorted(
        (
            {
                "id": u.pk, "name": display_name(u), "section": section_of(u), "joined": None,
                "seat_status": None, "is_demo": False, "frozen_on": None, "left": True, "marks": marks[u.pk],
            }
            for u in gone
        ),
        key=lambda row: row["name"].casefold(),
    )
    months = {d.strftime("%Y-%m") for d in AttendanceSession.objects.filter(classroom=room).dates("date", "month")}
    months |= {today.strftime("%Y-%m"), first.strftime("%Y-%m")}
    changed = _changed_days(room, first, last)
    return {
        "month": first.strftime("%Y-%m"),
        "months": sorted(months),
        "today": iso(today),
        "dates": [
            {"date": iso(d), "held": d in held, "change": changed.get(d)}
            for d in sorted(held | set(scheduled) | set(changed))
        ],
        "students": students,
    }


CLASS_PARTS = {
    "roster": roster_part,
    "register": register_part,
    "attendance": class_attendance_part,
    "homework": homework_part,
    "history": class_history_part,
    "telegram": class_telegram_part,
}

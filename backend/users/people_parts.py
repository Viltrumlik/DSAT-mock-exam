"""The person page's slower parts, one request each (plan 2026-10-15-ops-detail-pages)."""

from __future__ import annotations

from datetime import datetime, time, timedelta

from django.conf import settings
from django.utils import timezone

from access import constants as C
from classes.models import Assignment, Classroom, ClassroomMembership
from classes.models_attendance import AttendanceRecord
from classes.models_membership_audit import ClassroomMembershipEvent

from .admin_audit import ADMIN_EVENT_TYPES
from .models import RefreshSession, RoleChange, SecurityAuditEvent
from .people_detail import iso

RESULTS_LIMIT = 20
HISTORY_LIMIT = 200
NOISE = {"ping", "hello", "refresh_reuse_grace"}


def _student_rooms(user, *, live_only=False):
    seats = ClassroomMembership.objects.filter(user=user, role=ClassroomMembership.ROLE_STUDENT)
    if live_only:
        seats = seats.filter(status=ClassroomMembership.STATUS_ACTIVE, classroom__is_active=True)
    return list(Classroom.objects.filter(pk__in=seats.values("classroom_id")).order_by("name"))


def attendance_part(user) -> dict:
    from classes.progress import _attendance_for  # ungated on FINALIZED: prod never finalizes a session
    from lcup.models import LcupAbsenceReason, LcupAttendancePush

    live_ids = set(
        ClassroomMembership.objects.filter(
            user=user, role=ClassroomMembership.ROLE_STUDENT, status=ClassroomMembership.STATUS_ACTIVE,
            classroom__is_active=True,
        ).values_list("classroom_id", flat=True)
    )
    from classes.lesson_schedule import lesson_weekdays

    classes = []
    for room in _student_rooms(user):
        stats = _attendance_for(room, user)
        if stats:
            classes.append({
                "id": room.pk, "name": room.name, "active": room.pk in live_ids, **stats,
                # The days it meets (0 = Monday) and when: the attendance pattern draws weeks × these days.
                "weekdays": sorted(lesson_weekdays(room)), "lesson_time": room.lesson_time or "",
            })

    # Nine weeks (this one and the eight before): the pattern's span. No row cap: a cap shared by every class
    # dropped the oldest marks of a learner in many classes, and the pattern read them as unmarked (Codex,
    # #380). The window bounds the reply anyway — at most one mark per class per day.
    since = timezone.localdate() - timedelta(days=62)
    rows = list(
        AttendanceRecord.objects.filter(student=user, session__date__gte=since)
        .select_related("session__classroom").order_by("-session__date", "-pk")
    )
    reasons = dict(LcupAbsenceReason.objects.values_list("lcup_reason_id", "title"))
    pushes = {
        (p["group__classroom_id"], p["date"]): p["state"]
        for p in LcupAttendancePush.objects.filter(
            group__classroom_id__in={r.session.classroom_id for r in rows}, date__gte=since
        ).values("group__classroom_id", "date", "state")
    }
    recent = [
        {
            "date": r.session.date.isoformat(),
            "class_id": r.session.classroom_id,
            "class_name": r.session.classroom.name,
            "status": r.status,
            "note": r.note or "",
            "reason": reasons.get(r.lcup_reason_id, "") if r.lcup_reason_id else "",
            "lcup_push": pushes.get((r.session.classroom_id, r.session.date)),
        }
        for r in rows
    ]
    return {"classes": classes, "recent": recent}


def _homework(user):
    from classes.analytics import _academic_assignments, _completion_map
    from classes.progress import _homework_for

    per_class, overdue = [], []
    now = timezone.now()
    for room in _student_rooms(user, live_only=True):
        stats = _homework_for(room, user)
        if stats:
            per_class.append({"class_id": room.pk, "class_name": room.name, **stats})
        work = [a for a in _academic_assignments(room) if a.category != Assignment.CATEGORY_CLASSWORK]
        done = _completion_map(room, [user.pk], work).get(user.pk, set())
        overdue += [
            {"id": a.pk, "title": a.title, "class_name": room.name, "due_at": iso(a.due_at)}
            for a in work
            if a.status == Assignment.STATUS_PUBLISHED and a.due_at and a.due_at < now and a.pk not in done
        ]
    overdue.sort(key=lambda o: o["due_at"], reverse=True)
    return per_class, overdue[:RESULTS_LIMIT]


def results_part(user) -> dict:
    from assessments.models import AssessmentAttempt
    from events.models import EventRegistration
    from exams.models import TestAttempt
    from midterms.models import MidtermAttempt, MidtermOutcome
    from mocks.models import MockAttempt
    from rewards.models import StudentWallet
    from rewards.services import xp_balance

    homework, overdue = _homework(user)
    assessments = (
        AssessmentAttempt.objects.filter(
            student=user, status__in=[AssessmentAttempt.STATUS_SUBMITTED, AssessmentAttempt.STATUS_GRADED]
        ).select_related("result", "homework__assessment_set").order_by("-submitted_at")[:RESULTS_LIMIT]
    )
    outcomes = dict(MidtermOutcome.objects.filter(student=user).values_list("midterm_id", "passed"))

    def _result_percent(a):
        result = getattr(a, "result", None)  # the reverse one-to-one raises when missing; getattr's default catches it
        return float(result.percent) if result is not None else None

    return {
        "homework": homework,
        "overdue": overdue,
        "assessments": [
            {
                "title": getattr(getattr(a.homework, "assessment_set", None), "title", "") or "Assessment",
                "percent": _result_percent(a),
                "at": iso(a.submitted_at),
            }
            for a in assessments
        ],
        "mocks": [
            {"title": m.mock.title if m.mock_id else "Mock", "english": m.english_score, "math": m.math_score,
             "total": m.total_score, "at": iso(m.completed_at)}
            for m in MockAttempt.objects.filter(student=user, is_completed=True)
            .select_related("mock").order_by("-completed_at")[:RESULTS_LIMIT]
        ],
        "practice": [
            {"title": str(t.practice_test) if t.practice_test_id else "Test", "score": t.score, "at": iso(t.completed_at)}
            for t in TestAttempt.objects.filter(student=user, is_completed=True)
            # PracticeTest.__str__ reads mock_exam: without it, one query per row.
            .select_related("practice_test__mock_exam").order_by("-completed_at")[:RESULTS_LIMIT]
        ],
        "midterms": [
            # A sitting pins its scale when it starts; blank means it follows the midterm's.
            {"title": m.midterm.title, "score": m.score, "scale": str(m.paper_scale or m.midterm.scoring_scale),
             "passed": outcomes.get(m.midterm_id), "at": iso(m.completed_at)}
            for m in MidtermAttempt.objects.filter(student=user, is_completed=True)
            .select_related("midterm").order_by("-completed_at")[:RESULTS_LIMIT]
        ],
        "events": [
            {"title": r.event.title, "starts_at": iso(r.event.starts_at), "status": r.status,
             "attendance": r.attendance}
            for r in EventRegistration.objects.filter(student=user).select_related("event")
            .order_by("-registered_at")[:RESULTS_LIMIT]
        ],
        "rewards": {
            "xp": xp_balance(user),
            # Read, never get_or_create: a page view must not write a wallet.
            "coins": StudentWallet.objects.filter(student=user).values_list("coins_balance", flat=True).first() or 0,
        },
    }


def security_part(user) -> dict:
    # The same "signed in right now" as the account's own device list (users.views.SessionListView):
    # unrevoked, and young enough that its refresh token can still renew.
    lifetime = settings.SIMPLE_JWT.get("REFRESH_TOKEN_LIFETIME") or timedelta(weeks=1)
    sessions = RefreshSession.objects.filter(
        user=user, revoked_at__isnull=True, created_at__gte=timezone.now() - lifetime
    ).order_by("-last_seen_at", "-id")[:20]
    return {
        "sessions": [
            {"id": s.pk, "created_at": iso(s.created_at), "last_seen_at": iso(s.last_seen_at), "ip": s.ip or "",
             # Whole (the column holds ≤ 512): the page names it, and a browser's tell can come last.
             "device": (s.user_agent or "").strip()}
            for s in sessions
        ],
        "telegram_linked": bool(user.telegram_id),
        "email_verified": bool(user.email_verified),
        "last_password_change": iso(user.last_password_change),
    }


ROLE_REASONS = {
    "initial_split": "guruhda joyi yo'q",
    "lcup_joined": "lc-up'da guruhga qo'shildi",
    "lcup_left": "lc-up'dagi barcha guruhlardan chiqdi",
    "lcup_left_with_debt": "lc-up'dan qarz bilan chiqdi",
    "lcup_debt_paid": "qarz to'landi",
}
EVENT_TITLES = {
    "admin_freeze": "Admin muzlatdi",
    "admin_unfreeze": "Admin muzdan chiqardi",
    "admin_revoke_sessions": "Admin barcha qurilmalardan chiqardi",
    "admin_one_time_password": "Admin bir martalik parol berdi",
    "admin_permissions": "Ega ruxsatlarni o'zgartirdi",
    "admin_access_off": "Kirish o'chirildi",
    "admin_access_on": "Kirish qayta yoqildi",
    "password_change": "Parolini o'zgartirdi",
    "session_revoke_all": "Barcha qurilmalardan chiqdi",
    "session_revoke_others": "Boshqa qurilmalardan chiqdi",
    "lcup_phone_confirmed": "Telefon raqamini tasdiqladi",
    "lcup_phone_moved": "Telefon raqami yangi lc-up akkauntiga o'tkazildi",
    "centre_phone_moved": "Telefon raqami o'quv markazining yangi akkauntiga o'tkazildi",
    "lcup_claim_login": "lc-up kodi bilan birinchi kirish",
    "email_verify_confirmed": "Emailini tasdiqladi",
    "auto_revoke_all_sessions": "Xavf tekshiruvi barcha qurilmalardan chiqardi",
}
#: Each is followed by the class name: "Qo'shildi: Junior G21 | Math".
MEMBERSHIP_ACTIONS = {
    "ADDED": "Qo'shildi:", "REMOVED": "Chiqarildi:", "REINSTATED": "Qaytdi:",
    "ROLE_CHANGED": "Roli o'zgardi:", "STATUS_CHANGED": "Holati o'zgardi:", "DELETED": "Joyi o'chirildi:",
}
FIELD_LABELS = {"first_name": "ism", "last_name": "familiya", "phone_number": "telefon", "is_frozen": "muzlatish"}
#: A role as History says it: "talaba → ommaviy foydalanuvchi", not "student → public_student". The console's words,
#: not ``C.ROLE_CHOICES``'s labels (a migration records those).
ROLE_NAMES = {
    **{code: label.lower() for code, label in C.ROLE_CHOICES},
    C.ROLE_STUDENT: "talaba",
    C.ROLE_PUBLIC_STUDENT: "ommaviy foydalanuvchi",
    C.ROLE_TEACHER: "o'qituvchi",
    C.ROLE_SUPPORT_TEACHER: "yordamchi o'qituvchi",
    C.ROLE_ACCOUNTANT: "buxgalter",
    C.ROLE_ADMIN: "administrator",
    C.ROLE_SUPER_ADMIN: "ega",
}
LCUP_SYNC = "lc-up sinxronlash"


def _role_name(code: str) -> str:
    return ROLE_NAMES.get(code, code)


def _event_title(ev) -> str:
    detail = ev.detail or {}
    if ev.event_type == "admin_user_update":
        fields = [FIELD_LABELS.get(f, f.replace("_", " ")) for f in detail.get("changes", {})]
        if detail.get("password_changed"):
            fields.append("parol")
        return "Admin tahrirladi: " + (", ".join(fields) or "maydon yo'q")
    if ev.event_type == "lcup_profile_sync":
        # "lc-up'dan yangilandi: ism, telefon, login" — the login follows the phone it is named after.
        labels = {**FIELD_LABELS, "username": "login"}
        return "lc-up'dan yangilandi: " + ", ".join(labels.get(f, f.replace("_", " ")) for f in detail.get("changes", {}))
    return EVENT_TITLES.get(ev.event_type) or ev.event_type.replace("_", " ").capitalize()


def _day(d):
    return timezone.make_aware(datetime.combine(d, time.min)) if d else None


def history_part(user) -> dict:
    from lcup.models import LcupPayment, LcupStudentLink

    # (when, item): sorted on the datetime, not its text — a payment day is local midnight and the
    # rest come back from the database in UTC, and "+05:00" strings do not sort against "+00:00" ones.
    rows = []
    for rc in RoleChange.objects.filter(user=user).order_by("-created_at")[:HISTORY_LIMIT]:
        extra = " va muzlatildi" if rc.froze else (" va muzdan chiqarildi" if rc.unfroze else "")
        why = ROLE_REASONS.get(rc.reason, rc.reason.replace("_", " "))
        roles = f"{_role_name(rc.from_role)} → {_role_name(rc.to_role)}"
        rows.append((rc.created_at, {"kind": "role", "title": f"Lavozim {roles}{extra} ({why})",
                                     "by": LCUP_SYNC if rc.source == "lcup_sync" else rc.source}))
    for ev in ClassroomMembershipEvent.objects.filter(student=user).order_by("-created_at")[:HISTORY_LIMIT]:
        rows.append((ev.created_at, {"kind": "group",
                                     "title": f"{MEMBERSHIP_ACTIONS.get(ev.action, ev.action)} {ev.classroom_name}"
                                              + (f": {ev.note}" if ev.note else ""),
                                     "by": ev.actor_name or ""}))
    for ev in SecurityAuditEvent.objects.filter(user=user).exclude(event_type__in=NOISE)[:HISTORY_LIMIT]:
        admin = ev.event_type in ADMIN_EVENT_TYPES
        by = (ev.detail or {}).get("actor", "") if admin else (LCUP_SYNC if ev.event_type == "lcup_profile_sync" else "")
        rows.append((ev.created_at, {"kind": "admin" if admin else "security", "title": _event_title(ev), "by": by}))
    from billing.conf import ledger_is_ours

    link = None if ledger_is_ours() else LcupStudentLink.objects.filter(user=user).first()
    if ledger_is_ours():
        from billing.reads import person_payments

        for e in person_payments(user, HISTORY_LIMIT):
            # A payment from before the ledger opened is lc-up's (``billing.PastPayment``: no ``created_by``).
            by = getattr(e, "created_by", None)
            rows.append((_day(e.day), {"kind": "payment",
                                       "title": f"{_PAYMENT_WORD.get(e.kind) or e.get_kind_display()} {abs(int(e.amount)):,} so'm"
                                       + (f" ({e.method})" if e.method else ""),
                                       "by": by.username if by else ("lc-up" if hasattr(e, "lcup_payment_id") else ""),
                                       "all_day": True}))
    if link:
        for p in LcupPayment.objects.filter(lcup_student_id=link.lcup_student_id).order_by("-paid_on")[:HISTORY_LIMIT]:
            # "To'lov 650,000 so'm · 2026-yil oktabr uchun" (owner 2026-12-02: plain Uzbek); a payment has a day, not a time.
            rows.append((_day(p.paid_on), {"kind": "payment",
                                           "title": f"{_PAYMENT_WORD.get(p.kind) or p.kind.capitalize()} {abs(int(p.amount)):,} so'm"
                                           + (f" · {_month_words(p.month)} uchun" if p.month else ""),
                                           "by": "lc-up", "all_day": True}))
    rows = [(t, item) for t, item in rows if t]
    rows.sort(key=lambda r: r[0], reverse=True)
    items = [{"at": iso(timezone.localtime(t)), **item} for t, item in rows[:HISTORY_LIMIT]]
    return {"items": items, "truncated": len(rows) > HISTORY_LIMIT}


#: A payment's kind in the History's words (the ledger's ``EntryKind`` and lc-up's ``type``).
_PAYMENT_WORD = {"payment": "To'lov", "refund": "Qaytarilgan to'lov", "extra": "Qo'shimcha to'lov", "adjust": "Tuzatish"}
_UZ_MONTHS = ("yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr")


def _month_words(month: str) -> str:
    """"2026-10" → "2026-yil oktabr"; anything else stays as it is."""
    try:
        year, m = month.split("-")
        return f"{int(year)}-yil {_UZ_MONTHS[int(m) - 1]}"
    except (ValueError, IndexError):
        return month


PURCHASES_LIMIT = 100


def purchases_part(user) -> dict:
    """What the learner bought in the shop with coins or strikes, newest first — the profile's Purchases tab (lc-up's
    "Xaridlar", 22 Nov 2026). Read-only: an order is handed over or cancelled in the shop's own queue."""
    from shop.models import ShopOrder
    from shop.serializers import order_status_label

    orders = list(ShopOrder.objects.filter(student=user).order_by("-created_at", "-id")[: PURCHASES_LIMIT + 1])
    return {
        "orders": [
            {
                "id": o.pk, "item": o.item_name, "currency": o.currency, "price": o.price, "status": o.status,
                "status_label": order_status_label(o), "note": o.note or "",
                "at": iso(o.created_at), "settled_at": iso(o.settled_at),
            }
            for o in orders[:PURCHASES_LIMIT]
        ],
        "truncated": len(orders) > PURCHASES_LIMIT,
    }


def performance_part(user) -> dict:
    """Every month since the student came: attendance half, homework half, and the lessons and homework behind each."""
    from classes.performance import student_history

    return student_history(user)


PARTS = {
    "attendance": attendance_part,
    "performance": performance_part,
    "results": results_part,
    "security": security_part,
    "history": history_part,
    "purchases": purchases_part,
}

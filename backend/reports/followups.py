"""lc-up's "GAPLASHILDIMI" (``reports.FollowUp``): a member of staff marks that they called a student about what a report
found — "Ko'tardi" (talked) or "Ko'tarmadi" (no answer) — with a note, once per student, month and report. Unmarking
takes the row away, so the student reads "Bog'lanilmagan" again.

The Guruhdan chiqish report keeps the reason a student left the same way (``report="chiqish"``): the note is the
reason.
"""

from __future__ import annotations

import re

from django.contrib.auth import get_user_model
from django.utils import timezone

from access import constants as C
from users.people_detail import display_name

from .models import FollowUp, FollowUpReport

User = get_user_model()

MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
NOTE_MAX = 500
#: Whose follow-ups a report may hold: the centre's students and those who left it (now public).
STUDENT_ROLES = (C.ROLE_STUDENT, C.ROLE_PUBLIC_STUDENT)


class Invalid(ValueError):
    """A request the API answers with 400 and these words."""


def parse_report(raw) -> str:
    raw = str(raw or "").strip()
    if raw not in FollowUpReport.values:
        raise Invalid("Hisobot noto'g'ri.")
    return raw


def parse_month(raw) -> str:
    raw = str(raw or "").strip()
    if not MONTH.match(raw):
        raise Invalid("Oy YYYY-MM ko'rinishida bo'lsin.")
    return raw


def payload(f: FollowUp) -> dict:
    return {
        "student": f.student_id,
        "report": f.report,
        "month": f.month,
        "talked": f.talked,
        "note": f.note,
        "by": display_name(f.by) if f.by_id else "",
        "at": timezone.localtime(f.at).isoformat(),
    }


def marks(report: str, month: str) -> list[dict]:
    """Every mark of one report's month. One query."""
    rows = FollowUp.objects.filter(report=report, month=month).select_related("by").order_by("student_id")
    return [payload(f) for f in rows]


def mark(*, student_id, report: str, month: str, talked, note, by) -> FollowUp:
    """Writes the mark (a second one replaces the first: one per student, month and report)."""
    try:
        student_id = int(student_id)
    except (TypeError, ValueError):
        raise Invalid("O'quvchi tanlanmagan.") from None
    if not User.objects.filter(pk=student_id, role__in=STUDENT_ROLES).exists():
        raise Invalid("Bunday o'quvchi topilmadi.")
    if not isinstance(talked, bool):
        raise Invalid("Ko'tardi yoki ko'tarmadi tanlansin.")
    note = str(note or "").strip()
    if len(note) > NOTE_MAX:
        raise Invalid(f"Izoh {NOTE_MAX} belgidan oshmasin.")
    row, _ = FollowUp.objects.update_or_create(
        student_id=student_id, report=report, month=month,
        defaults={"talked": talked, "note": note, "by": by, "at": timezone.now()},
    )
    return row


def unmark(*, student_id, report: str, month: str) -> bool:
    try:
        student_id = int(student_id)
    except (TypeError, ValueError):
        raise Invalid("O'quvchi tanlanmagan.") from None
    deleted, _ = FollowUp.objects.filter(student_id=student_id, report=report, month=month).delete()
    return bool(deleted)

"""Why a student's seat in a group ended — the record the teacher's LTV reads (``classes.teacher_ltv``).

One row per ended seat: the group, the student and the day they left. ``reason`` is one of Sozlamalar › Sabablar's
leave reasons (kind ``chiqish``), whose ``teacher_fault`` decides whether this leave counts against the teacher; a
reason typed that is not on the list keeps its words in ``note`` and no ``reason`` — "sabab kiritilmagan" until one
is picked on the LTV page. Written by ``seat_actions.leave`` / ``move`` and by that page; lc-up's leaves arrive with
none.
"""

from django.conf import settings
from django.db import models


class SeatLeave(models.Model):
    classroom = models.ForeignKey("classes.Classroom", on_delete=models.CASCADE, related_name="seat_leaves")
    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="seat_leaves")
    left_on = models.DateField()
    reason = models.ForeignKey(
        "office.Reason", on_delete=models.SET_NULL, null=True, blank=True, related_name="seat_leaves"
    )
    note = models.CharField(max_length=240, blank=True, default="")
    set_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["classroom", "student", "left_on"], name="classes_seatleave_one_per_end"),
        ]
        indexes = [models.Index(fields=["left_on"])]

    def __str__(self) -> str:
        return f"SeatLeave(classroom={self.classroom_id}, student={self.student_id}, {self.left_on})"


def reason_for(text: str):
    """The live leave reason whose words these are (case and spaces aside), or None for free text."""
    from office.models import Reason

    words = " ".join(str(text or "").split()).casefold()
    if not words:
        return None
    for reason in Reason.objects.filter(kind=Reason.Kind.LEAVE, archived=False):
        if " ".join(reason.text.split()).casefold() == words:
            return reason
    return None


def record_leave(classroom, student, left_on, text: str, *, by) -> "SeatLeave | None":
    """Keep why this seat ended. Nothing is written when nothing was said."""
    note = " ".join(str(text or "").split())[:240]
    if not note:
        return None
    row, _ = SeatLeave.objects.update_or_create(
        classroom=classroom, student=student, left_on=left_on,
        defaults={"reason": reason_for(note), "note": note, "set_by": by},
    )
    leaves_changed()
    return row


#: Bumped on every leave written, so a cached LTV (``classes.teacher_performance``) is read afresh.
LEAVES_STAMP_KEY = "classes:leaves-stamp"


def leaves_changed() -> None:
    from django.core.cache import cache

    try:
        cache.incr(LEAVES_STAMP_KEY)
    except ValueError:
        cache.set(LEAVES_STAMP_KEY, 1, None)


def leaves_stamp() -> int:
    from django.core.cache import cache

    return int(cache.get(LEAVES_STAMP_KEY) or 0)

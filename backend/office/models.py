"""The lists behind lc-up's Sozlamalar (part 5 of leaving lc-up, owner 2026-12-03): what the desk's forms offer.

Nothing here is ever deleted. A name that is no longer wanted is archived: it stays on what was recorded under it and
is no longer offered for something new. Centre holidays are not here: they are ``classes.LessonChange`` rows without
a class (``classes.lesson_changes``), which the timetable and the ledger already read.
"""

from __future__ import annotations

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from billing.models import PaymentMethod


class Listed(models.Model):
    """A name on one of the lists: archived, never deleted; who added it and when."""

    archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        abstract = True


class Room(Listed):
    """lc-up's "Xonalar": a room the groups meet in. Its name is what a group's ``Classroom.room_number`` holds
    ("301", read as "301-xona"), so the group form offers it and the list finds the groups that meet there."""

    name = models.CharField(max_length=30)
    capacity = models.PositiveSmallIntegerField(null=True, blank=True)
    branch = models.ForeignKey(
        "classes.Branch", null=True, blank=True, on_delete=models.SET_NULL, related_name="office_rooms"
    )

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["name"], condition=Q(archived=False), name="office_room_live_name"),
        ]

    def __str__(self) -> str:
        return self.name


class PaymentMethodSetting(models.Model):
    """lc-up's "To'lov turlari": whether the forms offer one of ``billing.PaymentMethod``'s three methods. A method
    without a row is on. Payments already recorded with a method keep it."""

    method = models.CharField(max_length=20, choices=PaymentMethod.choices, unique=True)
    active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(default=timezone.now)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    def __str__(self) -> str:
        return f"{self.method}: {'on' if self.active else 'off'}"


class Reason(Listed):
    """lc-up's "Sabablar": a ready reason a form offers for one kind of step. Free text is still allowed there."""

    class Kind(models.TextChoices):
        LEAVE = "chiqish", "Guruhdan chiqish"
        ABSENCE = "kelmaslik", "Darsga kelmaslik"
        REFUND = "qaytarish", "Pulni qaytarish"
        DISCOUNT = "chegirma", "Chegirma"

    kind = models.CharField(max_length=12, choices=Kind.choices)
    text = models.CharField(max_length=120)
    #: A leave reason only (kind ``chiqish``): whether a student leaving for it counts against their teacher's LTV
    #: (``classes.teacher_ltv``). Owner, 2026-12-11: SAT taken, the camp — not the teacher's doing.
    teacher_fault = models.BooleanField(default=True, db_default=True)

    class Meta:
        ordering = ["kind", "text", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["kind", "text"], condition=Q(archived=False), name="office_reason_live_text"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.kind}: {self.text}"


class Tag(Listed):
    """lc-up's "Teglar": a coloured label put on students ("#Telefonni olmadi")."""

    name = models.CharField(max_length=40)
    color = models.CharField(max_length=7, default="#2f6fed")

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["name"], condition=Q(archived=False), name="office_tag_live_name"),
        ]

    def __str__(self) -> str:
        return self.name


class StudentTag(models.Model):
    """One tag on one student. Taking it off removes the row: it is a label, not a record of money or of lessons."""

    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="office_tags")
    tag = models.ForeignKey(Tag, on_delete=models.PROTECT, related_name="assignments")
    added_at = models.DateTimeField(default=timezone.now)
    added_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        constraints = [models.UniqueConstraint(fields=["student", "tag"], name="office_student_tag_once")]

    def __str__(self) -> str:
        return f"{self.student_id}: {self.tag_id}"


class DiscountType(Listed):
    """lc-up's "Chegirma kategoriyalari": a named discount the student's Chegirma dialog fills in — a sum or a percent
    off the monthly charge, and whether it touches the teacher's share (``billing.SeatDiscount``'s own fields)."""

    name = models.CharField(max_length=80)
    amount = models.PositiveIntegerField(null=True, blank=True)
    percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    teacher_share = models.BooleanField(default=False)

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["name"], condition=Q(archived=False), name="office_discount_type_live_name"),
            models.CheckConstraint(
                condition=Q(amount__isnull=False, amount__gt=0, percent__isnull=True)
                | Q(amount__isnull=True, percent__isnull=False, percent__gt=0, percent__lte=100),
                name="office_discount_type_amount_or_percent",
            ),
        ]

    def __str__(self) -> str:
        return self.name


class Note(models.Model):
    """lc-up's "Eslatma" on a student and "Izoh" on a group (owner 2026-12-04: "eslatmalar kerak"): a line a member of
    staff leaves for the others, with who wrote it and when. A note is never edited. Taking it off hides it
    (``hidden_at``) and keeps the row; only its author or the owner can do that."""

    student = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="office_notes"
    )
    classroom = models.ForeignKey(
        "classes.Classroom", null=True, blank=True, on_delete=models.CASCADE, related_name="office_notes"
    )
    text = models.TextField(max_length=500)
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    hidden_at = models.DateTimeField(null=True, blank=True)
    hidden_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(student__isnull=False, classroom__isnull=True)
                | Q(student__isnull=True, classroom__isnull=False),
                name="office_note_student_or_group",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.student_id or '-'}/{self.classroom_id or '-'}: {self.text[:30]}"

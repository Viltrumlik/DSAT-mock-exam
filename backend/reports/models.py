"""The two things the reports need that nothing else keeps (user, 2026-12-03).

* ``MonthlyPlan``: lc-up's "REJA" — a month's plan for money in, money out, or one course's revenue. The Pul oqimi
  and Kurs bo'yicha daromad reports set it beside the fact.
* ``FollowUp``: lc-up's "GAPLASHILDIMI" — a member of staff marks that they talked to a student about a report's
  finding (attendance, risk, the app), with a note, once per student, month and report.
"""

from django.conf import settings
from django.db import models
from django.utils import timezone


class PlanKind(models.TextChoices):
    INCOME = "kirim", "Kirim"
    EXPENSE = "chiqim", "Chiqim"
    COURSE = "kurs", "Kurs daromadi"


class MonthlyPlan(models.Model):
    month = models.CharField(max_length=7, db_index=True)  # "2026-12"
    kind = models.CharField(max_length=10, choices=PlanKind.choices)
    #: The course's name for a ``kurs`` plan ("Junior English"); empty for kirim/chiqim.
    course = models.CharField(max_length=120, blank=True, default="")
    amount = models.PositiveBigIntegerField()
    updated_at = models.DateTimeField(default=timezone.now)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["month", "kind", "course"], name="reports_plan_unique")]

    def __str__(self) -> str:
        return f"{self.month} {self.kind} {self.course} {self.amount}"


class FollowUpReport(models.TextChoices):
    ATTENDANCE = "davomat", "Davomat"
    RISK = "xavfli", "Xavfli o'quvchilar"
    APP = "app", "Student app"
    SCORES = "ballar", "Ballar"
    LEFT = "chiqish", "Guruhdan chiqish"


class FollowUp(models.Model):
    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="report_followups")
    month = models.CharField(max_length=7, db_index=True)
    report = models.CharField(max_length=10, choices=FollowUpReport.choices)
    talked = models.BooleanField(default=True)
    note = models.CharField(max_length=500, blank=True, default="")
    by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["student", "month", "report"], name="reports_followup_unique")]

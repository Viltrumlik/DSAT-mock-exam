"""Sozlamalar › O'quv bo'limi (leaving lc-up, part 5).

``Course`` is lc-up's "Kurslar": what the centre sells, keyed the way the console already names a group's course —
level + subject ("Junior Math", ``reports.moliya.course_of``). The Kurs bo'yicha daromad report and the dashboard
still key by a group's own level and subject; a course here only adds the price and the lesson facts lc-up kept
beside that name, and the group form prefills its price from it.

``CoinSetting`` holds the coin amounts that were constants in ``rewards.constants`` (the rest already live in
``rewards.RewardRule`` and ``RewardSeason.points_per_coin``). A missing row means the code's value, so a fresh
database behaves exactly as before.
"""

from __future__ import annotations

from django.conf import settings
from django.db import models
from django.db.models import Q

LEVEL_CHOICES = [
    ("foundation", "Foundation"),
    ("junior", "Junior"),
    ("middle", "Middle"),
    ("senior", "Senior"),
]
SUBJECT_CHOICES = [
    ("ENGLISH", "English"),
    ("MATH", "Math"),
]


class Course(models.Model):
    """One course: its level and subject (the key), the name lc-up shows, and what a month of it is."""

    name = models.CharField(max_length=80)
    # Blank for a course outside the four levels (lc-up's "Individualniy Math"): it names no group's course.
    level = models.CharField(max_length=16, choices=LEVEL_CHOICES, blank=True, default="")
    subject = models.CharField(max_length=20, choices=SUBJECT_CHOICES)
    monthly_price = models.PositiveIntegerField(help_text="So'm a month.")
    lessons_per_month = models.PositiveSmallIntegerField(default=12)
    lesson_minutes = models.PositiveSmallIntegerField(default=90)
    description = models.TextField(blank=True, default="")
    # Archived, never deleted: a course a report or a group once named keeps its row.
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        db_table = "catalog_courses"
        ordering = ["is_archived", "subject", "level", "name", "id"]
        constraints = [
            # One live course per level and subject: the group form takes its price from it.
            models.UniqueConstraint(
                fields=["level", "subject"],
                condition=Q(is_archived=False) & ~Q(level=""),
                name="catalog_course_one_live_per_level_subject",
            ),
        ]

    def __str__(self) -> str:
        return self.name


class CoinSetting(models.Model):
    """A coin amount that used to be a constant in code. No row: the code's value (``catalog.coins.DEFAULTS``)."""

    SUPPORT_GROUP_STEP = "support_group_step"
    KEY_CHOICES = [
        (SUPPORT_GROUP_STEP, "Support: each extra student in the session adds"),
    ]

    key = models.CharField(max_length=40, choices=KEY_CHOICES, unique=True)
    value = models.IntegerField()
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "catalog_coin_settings"
        ordering = ["key"]

    def __str__(self) -> str:
        return f"{self.key} = {self.value}"

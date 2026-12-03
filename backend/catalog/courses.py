"""Sozlamalar › Kurslar (lc-up's "Kurslar ro'yhati"): the centre's courses, added, edited and archived here.

A course is named by its level and subject the way the console names a group's course ("Junior Math";
``reports.moliya.course_of``), so a course and the live groups that teach it are matched without any link between
them: the reports and the dashboard keep keying by the group's own level and subject, untouched.
"""

from __future__ import annotations

from collections import Counter

from django.db import IntegrityError, transaction

from .models import LEVEL_CHOICES, SUBJECT_CHOICES, Course

LEVELS = tuple(code for code, _ in LEVEL_CHOICES)
SUBJECTS = tuple(code for code, _ in SUBJECT_CHOICES)
#: Which levels each subject teaches (``classes.Classroom.LEVELS_BY_SUBJECT``): English has no Foundation.
LEVELS_BY_SUBJECT = {
    "ENGLISH": ("junior", "middle", "senior"),
    "MATH": ("foundation", "junior", "middle", "senior"),
}

MAX_NAME = 80
MAX_PRICE = 1_000_000_000
MAX_DESCRIPTION = 1000
FIELDS = ("name", "level", "subject", "monthly_price", "lessons_per_month", "lesson_minutes", "description", "archived")


class CourseRefused(ValueError):
    """Why the course cannot be saved, in Uzbek for the console."""


def course_key(level: str | None, subject: str | None) -> str:
    """"Junior Math": the name the reports give a group of this level and subject; "" for a course with no level."""
    from reports.moliya import NO_COURSE, course_of

    if not level:
        return ""
    name = course_of(level, "", subject)
    return "" if name == NO_COURSE else name


def _live_groups() -> Counter:
    """How many live groups each course name has, as the reports name them. One query."""
    from classes.models import Classroom
    from reports.moliya import course_of

    return Counter(
        course_of(level, name, subject)
        for level, name, subject in Classroom.objects.filter(is_active=True).values_list("level", "name", "subject")
    )


def row(course: Course, groups: Counter | None = None) -> dict:
    key = course_key(course.level, course.subject)
    by = course.updated_by
    return {
        "id": course.id,
        "name": course.name,
        "level": course.level,
        "subject": course.subject,
        "key": key,
        "monthly_price": course.monthly_price,
        "lessons_per_month": course.lessons_per_month,
        "lesson_minutes": course.lesson_minutes,
        "description": course.description,
        "archived": course.is_archived,
        "groups": (groups or Counter()).get(key, 0) if key else 0,
        "updated_at": course.updated_at.isoformat() if course.updated_at else None,
        "updated_by": (by.get_full_name() or by.username) if by else "",
    }


def listing() -> list[dict]:
    """Every course, live first, with its live groups counted. Two queries, however many courses."""
    groups = _live_groups()
    return [row(c, groups) for c in Course.objects.select_related("updated_by")]


# ── writing ───────────────────────────────────────────────────────────────────────────────────────────────────────


def _whole(raw, *, low: int, high: int, what: str) -> int:
    if isinstance(raw, bool):
        raise CourseRefused(f"{what}: butun son kiriting.")
    if isinstance(raw, str) and raw.strip().isdigit():
        raw = int(raw.strip())
    if not isinstance(raw, int):
        raise CourseRefused(f"{what}: butun son kiriting.")
    if not low <= raw <= high:
        raise CourseRefused(f"{what}: {low:,} dan {high:,} gacha bo'lsin.")
    return raw


def _clean(data, *, current: Course | None) -> dict:
    """The fields given, checked; on create every required one must be there."""
    if not isinstance(data, dict):
        raise CourseRefused("So'rov noto'g'ri.")
    unknown = set(data) - set(FIELDS)
    if unknown:
        raise CourseRefused(f"Noma'lum maydon: {', '.join(sorted(unknown))}.")
    out: dict = {}
    if "subject" in data or current is None:
        subject = str(data.get("subject") or "").strip().upper()
        if subject not in SUBJECTS:
            raise CourseRefused("Fanni tanlang: Math yoki English.")
        out["subject"] = subject
    if "level" in data:
        level = str(data.get("level") or "").strip().lower()
        if level and level not in LEVELS:
            raise CourseRefused("Daraja noto'g'ri.")
        out["level"] = level
    subject = out.get("subject", current.subject if current else "")
    level = out.get("level", current.level if current else "")
    if level and level not in LEVELS_BY_SUBJECT.get(subject, ()):
        raise CourseRefused(f"{subject.title()} fanida {level.title()} darajasi yo'q.")
    if "name" in data or current is None:
        name = " ".join(str(data.get("name") or "").split())
        if not name:
            name = course_key(level, subject)
        if not name:
            raise CourseRefused("Kurs nomini kiriting.")
        if len(name) > MAX_NAME:
            raise CourseRefused(f"Kurs nomi {MAX_NAME} belgidan oshmasin.")
        out["name"] = name
    if "monthly_price" in data or current is None:
        if data.get("monthly_price") in (None, ""):
            raise CourseRefused("Oylik narxni kiriting.")
        out["monthly_price"] = _whole(data["monthly_price"], low=0, high=MAX_PRICE, what="Oylik narx")
    if data.get("lessons_per_month") not in (None, ""):
        out["lessons_per_month"] = _whole(data["lessons_per_month"], low=1, high=31, what="Oyiga darslar soni")
    if data.get("lesson_minutes") not in (None, ""):
        out["lesson_minutes"] = _whole(data["lesson_minutes"], low=15, high=600, what="Dars davomiyligi (daqiqa)")
    if "description" in data:
        description = str(data.get("description") or "").strip()
        if len(description) > MAX_DESCRIPTION:
            raise CourseRefused(f"Izoh {MAX_DESCRIPTION} belgidan oshmasin.")
        out["description"] = description
    if "archived" in data:
        if not isinstance(data["archived"], bool):
            raise CourseRefused("archived true yoki false bo'ladi.")
        out["is_archived"] = data["archived"]
    return out


def _clash(level: str, subject: str, archived: bool, exclude: int | None) -> None:
    if archived or not level:
        return
    clash = Course.objects.filter(level=level, subject=subject, is_archived=False).exclude(pk=exclude).first()
    if clash is not None:
        raise CourseRefused(f"{course_key(level, subject)} kursi allaqachon bor: \"{clash.name}\".")


def create(data, *, by) -> Course:
    fields = _clean(data, current=None)
    fields.setdefault("level", "")
    _clash(fields["level"], fields["subject"], fields.get("is_archived", False), None)
    try:
        with transaction.atomic():
            return Course.objects.create(**fields, updated_by=by)
    except IntegrityError:  # two saves at once
        raise CourseRefused("Bu daraja va fan uchun kurs allaqachon bor.") from None


def update(course: Course, data, *, by) -> Course:
    fields = _clean(data, current=course)
    for name, value in fields.items():
        setattr(course, name, value)
    _clash(course.level, course.subject, course.is_archived, course.pk)
    course.updated_by = by
    try:
        with transaction.atomic():
            course.save()
    except IntegrityError:
        raise CourseRefused("Bu daraja va fan uchun kurs allaqachon bor.") from None
    return course

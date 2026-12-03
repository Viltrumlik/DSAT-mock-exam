"""The Talabalar list's Teg filter (``users.views_people``): ``?tag=<id>`` and its options with counts."""

from __future__ import annotations

from django.db.models import Count, Q

from .models import StudentTag


def tag_filter(value: str):
    """Students carrying that tag; None for a value that is not a tag id (the filter is then ignored)."""
    text = str(value or "").strip()
    if not text.isdigit():
        return None
    return Q(pk__in=StudentTag.objects.filter(tag_id=int(text)).values("student_id"))


def tag_choices(qs):
    """The tags on the students in ``qs``, each with how many carry it."""
    rows = (
        StudentTag.objects.filter(student_id__in=qs.values("pk"))
        .values("tag_id", "tag__name")
        .annotate(n=Count("student_id", distinct=True))
        .order_by("tag__name", "tag_id")
    )
    return [(str(r["tag_id"]), f"#{r['tag__name']}", r["n"]) for r in rows]

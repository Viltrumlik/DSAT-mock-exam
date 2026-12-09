"""/api/office/notes/… — lc-up's "Eslatma" on a student and "Izoh" on a group (owner 2026-12-04).

Whoever can open the student or the group (``view_people``) reads its notes and adds one. Only the note's author or
the owner (``manage_staff``) takes one off, and taking it off only hides it.
"""

from __future__ import annotations

from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status as http
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires
from access.services import authorize
from classes.models import Classroom
from users.people_detail import display_name, iso

from .models import Note

User = get_user_model()

MAX_TEXT = 500
NO_TEXT = "Eslatma matnini yozing."
NO_OWNER = "Qaysi o'quvchi yoki guruh uchun ekanini ko'rsating."


def _bad(detail: str) -> Response:
    return Response({"detail": detail}, status=http.HTTP_400_BAD_REQUEST)


def _id(value) -> int | None:
    text = str(value if value is not None else "").strip()
    return int(text) if text.isdigit() else None


def is_owner(user) -> bool:
    return authorize(user, C.PERM_MANAGE_STAFF)


def can_hide(user, note: Note, owner: bool | None = None) -> bool:
    """The author, or the owner. ``owner`` is ``is_owner(user)`` worked out once for a whole list."""
    if note.created_by_id == user.pk:
        return True
    return is_owner(user) if owner is None else owner


def _row(note: Note, user, owner: bool | None = None) -> dict:
    return {
        "id": note.pk,
        "text": note.text,
        "author": display_name(note.created_by) if note.created_by_id else "",
        "created_at": iso(note.created_at),
        "can_delete": can_hide(user, note, owner),
    }


def _owner(data) -> dict | None:
    """``{"student": user}`` or ``{"classroom": group}`` from ``student=<id>`` / ``classroom=<id>`` (exactly one)."""
    student, classroom = _id(data.get("student")), _id(data.get("classroom"))
    if (student is None) == (classroom is None):
        return None
    if student is not None:
        return {"student": get_object_or_404(User, pk=student)}
    return {"classroom": get_object_or_404(Classroom, pk=classroom)}


class NoteList(APIView):
    """``GET ?student=<id>`` or ``?classroom=<id>`` {rows}, newest first; ``POST`` {student | classroom, text}."""

    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def get(self, request):
        owner = _owner(request.query_params)
        if owner is None:
            return _bad(NO_OWNER)
        notes = Note.objects.filter(hidden_at__isnull=True, **owner).select_related("created_by")
        owner_view = is_owner(request.user)
        return Response({"rows": [_row(n, request.user, owner_view) for n in notes]})

    def post(self, request):
        owner = _owner(request.data)
        if owner is None:
            return _bad(NO_OWNER)
        text = str(request.data.get("text") or "").strip()
        if not text:
            return _bad(NO_TEXT)
        if len(text) > MAX_TEXT:
            return _bad(f"Ko'pi bilan {MAX_TEXT} ta belgi bo'lsin.")
        note = Note.objects.create(text=text, created_by=request.user, **owner)
        return Response(_row(note, request.user), status=http.HTTP_201_CREATED)


class NoteDetail(APIView):
    """``DELETE /api/office/notes/<id>/``: hides the note (its author or the owner). The row stays."""

    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def delete(self, request, pk: int):
        note = get_object_or_404(Note, pk=pk, hidden_at__isnull=True)
        if not can_hide(request.user, note):
            return Response(
                {"detail": "Eslatmani faqat uni yozgan xodim yoki markaz egasi o'chiradi."},
                status=http.HTTP_403_FORBIDDEN,
            )
        note.hidden_at = timezone.now()
        note.hidden_by = request.user
        note.save(update_fields=["hidden_at", "hidden_by"])
        return Response(status=http.HTTP_204_NO_CONTENT)

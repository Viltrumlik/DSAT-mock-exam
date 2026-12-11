"""/api/office/… — lc-up's Sozlamalar lists (part 5): Xonalar, Bayram kunlari, To'lov turlari, Sabablar, Teglar and
Chegirma turlari, and what the desk's forms read from them (``options/``).

Reading a list needs ``view_people``; changing one needs ``manage_staff`` (the owner's). Putting tags on a student
needs ``edit_people``, as the student's other details do. ``options/`` is read by the forms of every desk role, so any
CRM permission reads it. Nothing is deleted: a name is archived (``{"archived": true}``) and can come back.
"""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status as http
from rest_framework.permissions import SAFE_METHODS
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires
from billing.kassa import METHOD_KEYS
from users.people_detail import display_name, iso

from . import services as S
from .models import DiscountType, Reason, Room, StudentTag, Tag

User = get_user_model()

READ = Requires(C.PERM_VIEW_PEOPLE)
WRITE = Requires(C.PERM_MANAGE_STAFF)
TAG_STUDENTS = Requires(C.PERM_EDIT_PEOPLE)
ANY_DESK = Requires(*C.CRM_PERMISSION_CODENAMES)

COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}\Z")
TAKEN = "Bu nom ro'yxatda bor."
NO_NAME = "Nomini yozing."


class Invalid(Exception):
    """A field the admin has to put right, in words."""


def _bad(detail: str) -> Response:
    return Response({"detail": detail}, status=http.HTTP_400_BAD_REQUEST)


def _text(data, key: str, max_length: int, *, required: str = NO_NAME) -> str:
    value = " ".join(str(data.get(key) or "").split())
    if not value:
        raise Invalid(required)
    if len(value) > max_length:
        raise Invalid(f"Ko'pi bilan {max_length} ta belgi bo'lsin.")
    return value


def _flag(value) -> bool:
    return value is True or str(value).strip().lower() in ("1", "true", "yes", "on")


def _free(model, obj, **same) -> None:
    """No other live row has this name (letter case aside)."""
    field, value = next(iter(same.items()))
    rows = model.objects.filter(archived=False, **{f"{field}__iexact": value})
    for key, extra in same.items():
        if key != field:
            rows = rows.filter(**{key: extra})
    if obj is not None:
        rows = rows.exclude(pk=obj.pk)
    if rows.exists():
        raise Invalid(TAKEN)


class _Office(APIView):
    """Reading with ``view_people``, writing with ``manage_staff``."""

    def get_permissions(self):
        return [READ if self.request.method in SAFE_METHODS else WRITE]


class _ListedList(_Office):
    """``GET`` the rows (archived ones last), ``POST`` a new one."""

    model = None

    def rows(self, request):  # pragma: no cover - each list says
        raise NotImplementedError

    def fields(self, data, obj=None) -> dict:  # pragma: no cover
        raise NotImplementedError

    def row(self, obj) -> dict:  # pragma: no cover
        raise NotImplementedError

    def get(self, request):
        return Response(self.rows(request))

    def post(self, request):
        try:
            with transaction.atomic():
                fields = self.fields(request.data)
                obj = self.model.objects.create(created_by=request.user, **fields)
        except Invalid as invalid:
            return _bad(str(invalid))
        return Response(self.row(self.model.objects.get(pk=obj.pk)), status=http.HTTP_201_CREATED)


class _ListedDetail(_Office):
    """``PATCH`` a row: its fields, or ``{"archived": true|false}``."""

    list_view = None

    def patch(self, request, pk: int):
        view = self.list_view()
        obj = get_object_or_404(view.model, pk=pk)
        data = request.data
        try:
            with transaction.atomic():
                if "archived" in data:
                    obj.archived = _flag(data.get("archived"))
                    if not obj.archived:
                        view.check_free(obj)
                fields = view.fields(data, obj) if set(data) - {"archived"} else {}
                for key, value in fields.items():
                    setattr(obj, key, value)
                obj.save()
        except Invalid as invalid:
            return _bad(str(invalid))
        return Response(view.row(view.model.objects.get(pk=obj.pk)))


# ── Xonalar ──────────────────────────────────────────────────────────────────────────────────────────────────


def _groups_by_room() -> dict[str, list[dict]]:
    """The active groups that meet in each room, by the room's name in lower case (``Classroom.room_number``)."""
    from classes.models import Classroom

    out: dict[str, list[dict]] = {}
    rooms = (
        Classroom.objects.filter(is_active=True)
        .exclude(room_number="")
        .select_related("teacher")
        .only(
            "id", "name", "lesson_days", "lesson_time", "room_number", "teacher__id", "teacher__first_name",
            "teacher__last_name", "teacher__username",
        )
        .order_by("lesson_time", "name")
    )
    for room in rooms:
        out.setdefault(room.room_number.strip().casefold(), []).append({
            "id": room.pk,
            "name": room.name,
            "days": room.lesson_days,
            "time": room.lesson_time,
            "teacher": display_name(room.teacher) if room.teacher_id else "",
        })
    return out


class RoomList(_ListedList):
    """``GET /api/office/rooms/`` {rows, branches}; ``POST`` {name, capacity?, branch?}."""

    model = Room

    def row(self, obj, groups=None) -> dict:
        found = (groups if groups is not None else _groups_by_room()).get(obj.name.casefold(), [])
        return {
            "id": obj.pk,
            "name": obj.name,
            "capacity": obj.capacity,
            "branch": {"id": obj.branch_id, "name": obj.branch.name} if obj.branch_id else None,
            "archived": obj.archived,
            "groups": found,
        }

    def rows(self, request):
        from classes.models_org import Branch

        groups = _groups_by_room()
        rooms = Room.objects.select_related("branch").order_by("archived", "name", "pk")
        return {
            "rows": [self.row(room, groups) for room in rooms],
            "branches": list(Branch.objects.filter(is_active=True).order_by("name").values("id", "name")),
        }

    def check_free(self, obj):
        _free(Room, obj, name=obj.name)

    def fields(self, data, obj=None) -> dict:
        from classes.models_org import Branch

        out = {}
        if obj is None or "name" in data:
            out["name"] = _text(data, "name", 30)
            _free(Room, obj, name=out["name"])
        if obj is None or "capacity" in data:
            raw = str(data.get("capacity") if data.get("capacity") is not None else "").strip()
            if raw and not (raw.isdigit() and 0 < int(raw) <= 500):
                raise Invalid("Sig'im 1 dan 500 gacha son bo'lsin.")
            out["capacity"] = int(raw) if raw else None
        if obj is None or "branch" in data:
            raw = str(data.get("branch") or "").strip()
            branch = Branch.objects.filter(pk=int(raw), is_active=True).first() if raw.isdigit() else None
            if raw and branch is None:
                raise Invalid("Filial topilmadi.")
            out["branch"] = branch
        return out


class RoomDetail(_ListedDetail):
    list_view = RoomList


# ── Sabablar ─────────────────────────────────────────────────────────────────────────────────────────────────


class ReasonList(_ListedList):
    """``GET /api/office/reasons/`` {rows, kinds}; ``POST`` {kind, text}."""

    model = Reason

    def row(self, obj) -> dict:
        return {
            "id": obj.pk,
            "kind": obj.kind,
            "text": obj.text,
            "teacher_fault": obj.teacher_fault,
            "archived": obj.archived,
            "created_at": iso(obj.created_at),
        }

    def rows(self, request):
        return {
            "rows": [self.row(r) for r in Reason.objects.order_by("kind", "archived", "text", "pk")],
            "kinds": [{"value": v, "label": label} for v, label in Reason.Kind.choices],
        }

    def check_free(self, obj):
        _free(Reason, obj, text=obj.text, kind=obj.kind)

    def fields(self, data, obj=None) -> dict:
        kind = obj.kind if obj is not None else str(data.get("kind") or "").strip()
        if kind not in Reason.Kind.values:
            raise Invalid("Sabab turini tanlang.")
        text = _text(data, "text", 120, required="Sababni yozing.") if obj is None or "text" in data else obj.text
        _free(Reason, obj, text=text, kind=kind)
        out = {"kind": kind, "text": text}
        if "teacher_fault" in data:
            # "Ustozga oid": a leave reason's say in the teacher's LTV. Sent as a JSON bool or a form string.
            out["teacher_fault"] = str(data.get("teacher_fault")).strip().lower() in {"true", "1", "yes", "on"}
        return out


class ReasonDetail(_ListedDetail):
    list_view = ReasonList


# ── Teglar ───────────────────────────────────────────────────────────────────────────────────────────────────


def _tag_cell(tag) -> dict:
    return {"id": tag.pk, "name": tag.name, "color": tag.color, "archived": tag.archived}


class TagList(_ListedList):
    """``GET /api/office/tags/`` {rows}: each with how many students carry it; ``POST`` {name, color}."""

    model = Tag

    def row(self, obj) -> dict:
        students = getattr(obj, "students", None)
        if students is None:
            students = obj.assignments.count()
        return {**_tag_cell(obj), "students": students, "created_at": iso(obj.created_at)}

    def rows(self, request):
        tags = Tag.objects.annotate(students=Count("assignments")).order_by("archived", "name", "pk")
        return {"rows": [self.row(t) for t in tags]}

    def check_free(self, obj):
        _free(Tag, obj, name=obj.name)

    def fields(self, data, obj=None) -> dict:
        out = {}
        if obj is None or "name" in data:
            out["name"] = _text(data, "name", 40).lstrip("#").strip()
            if not out["name"]:
                raise Invalid(NO_NAME)
            _free(Tag, obj, name=out["name"])
        if obj is None or "color" in data:
            color = str(data.get("color") or "").strip()
            if not COLOR_RE.match(color):
                raise Invalid("Rangni tanlang.")
            out["color"] = color.lower()
        return out


class TagDetail(_ListedDetail):
    list_view = TagList


class StudentTags(APIView):
    """``GET /api/office/students/<id>/tags/`` the student's tags; ``PUT`` {tags: [id, …]} the whole set
    (``edit_people``). Only a live tag can be put on; one archived since stays until it is taken off."""

    def get_permissions(self):
        return [READ if self.request.method in SAFE_METHODS else TAG_STUDENTS]

    def _answer(self, student):
        tags = Tag.objects.filter(assignments__student=student).order_by("name", "pk")
        return Response({"student": student.pk, "tags": [_tag_cell(t) for t in tags]})

    def get(self, request, pk: int):
        return self._answer(get_object_or_404(User, pk=pk))

    def put(self, request, pk: int):
        student = get_object_or_404(User, pk=pk)
        raw = request.data.get("tags")
        if not isinstance(raw, list) or not all(str(v).isdigit() for v in raw):
            return _bad("Teglar ro'yxati noto'g'ri.")
        wanted = {int(v) for v in raw}
        with transaction.atomic():
            had = set(StudentTag.objects.select_for_update().filter(student=student).values_list("tag_id", flat=True))
            adding = wanted - had
            live = set(Tag.objects.filter(pk__in=adding, archived=False).values_list("pk", flat=True))
            if live != adding:
                return _bad("Bu teg arxivlangan yoki topilmadi.")
            StudentTag.objects.filter(student=student, tag_id__in=had - wanted).delete()
            StudentTag.objects.bulk_create(
                [StudentTag(student=student, tag_id=tag_id, added_by=request.user) for tag_id in sorted(adding)]
            )
        return self._answer(student)


# ── Chegirma turlari ─────────────────────────────────────────────────────────────────────────────────────────


def _percent_text(value) -> str | None:
    return None if value is None else format(value.normalize(), "f")


class DiscountTypeList(_ListedList):
    """``GET /api/office/discount-types/`` {rows}; ``POST`` {name, amount | percent, teacher_share}."""

    model = DiscountType

    def row(self, obj) -> dict:
        return {
            "id": obj.pk,
            "name": obj.name,
            "amount": obj.amount,
            "percent": _percent_text(obj.percent),
            "teacher_share": obj.teacher_share,
            "archived": obj.archived,
            "created_at": iso(obj.created_at),
        }

    def rows(self, request):
        return {"rows": [self.row(d) for d in DiscountType.objects.order_by("archived", "name", "pk")]}

    def check_free(self, obj):
        _free(DiscountType, obj, name=obj.name)

    def fields(self, data, obj=None) -> dict:
        out = {}
        if obj is None or "name" in data:
            out["name"] = _text(data, "name", 80)
            _free(DiscountType, obj, name=out["name"])
        if obj is None or "amount" in data or "percent" in data:
            amount, percent = data.get("amount"), data.get("percent")
            if amount not in (None, "") and percent not in (None, ""):
                raise Invalid("Summa yoki foizdan bittasini yozing.")
            if amount not in (None, ""):
                text = str(amount).strip()
                if not text.isdigit() or int(text) <= 0:
                    raise Invalid("Summa 0 dan katta butun son bo'lsin.")
                out["amount"], out["percent"] = int(text), None
            elif percent not in (None, ""):
                try:
                    value = Decimal(str(percent).strip().replace(",", "."))
                except InvalidOperation:
                    value = None
                if value is None or not value.is_finite() or not Decimal("0") < value <= Decimal("100") or value != value.quantize(Decimal("0.01")):
                    raise Invalid("Foiz 0 dan katta va 100 dan oshmasin.")
                out["amount"], out["percent"] = None, value
            else:
                raise Invalid("Summa yoki foizni yozing.")
        if obj is None or "teacher_share" in data:
            out["teacher_share"] = _flag(data.get("teacher_share"))
        return out


class DiscountTypeDetail(_ListedDetail):
    list_view = DiscountTypeList


# ── To'lov turlari ───────────────────────────────────────────────────────────────────────────────────────────


def _methods_answer(states: dict[str, bool]) -> dict:
    return {
        "rows": [
            {"method": method, "key": METHOD_KEYS[method], "label": method, "system": True, "active": active}
            for method, active in states.items()
        ],
        "active_methods": S.active_methods(),
    }


class PaymentTypeList(_Office):
    """``GET /api/office/payment-types/``: the three methods ("Tizim") and whether the forms offer each."""

    def get(self, request):
        return Response(_methods_answer(S.method_states()))


class PaymentTypeDetail(_Office):
    """``PATCH /api/office/payment-types/<cash|card|bank>/`` {active}: at least one stays on."""

    def patch(self, request, key: str):
        method = S.METHOD_BY_KEY.get(key)
        if method is None:
            return Response({"detail": "Topilmadi."}, status=http.HTTP_404_NOT_FOUND)
        if "active" not in request.data:
            return _bad("Holatini yuboring.")
        try:
            states = S.set_method(method, _flag(request.data.get("active")), by=request.user)
        except S.Refused as refused:
            return _bad(str(refused))
        return Response(_methods_answer(states))


# ── Bayram kunlari ───────────────────────────────────────────────────────────────────────────────────────────


def _day(value):
    try:
        return parse_date(str(value or "").strip())
    except ValueError:  # well-formed but impossible, e.g. 2026-02-30
        return None


class HolidayList(_Office):
    """``GET /api/office/holidays/`` the centre holidays a year back on; ``POST`` {name, from, to?}: each day becomes a
    centre holiday through ``classes.lesson_changes`` (no lesson in any group, the day not charged)."""

    def get(self, request):
        from classes import lesson_changes as L

        today = timezone.localdate()
        return Response({
            "rows": S.holidays(today=today),
            "window": {"days_back": L.DAYS_BACK, "days_ahead": L.DAYS_AHEAD},
        })

    def post(self, request):
        data = request.data
        try:
            name = _text(data, "name", 120, required="Bayram nomini yozing.")
        except Invalid as invalid:
            return _bad(str(invalid))
        start = _day(data.get("from"))
        end = _day(data.get("to")) if data.get("to") else start
        if start is None or end is None:
            return _bad("Sana noto'g'ri.")
        try:
            changes = S.add_holiday(name, start, end, by=request.user, today=timezone.localdate())
        except S.Refused as refused:
            return _bad(str(refused))
        return Response({"days": len(changes), "ids": [c.pk for c in changes]}, status=http.HTTP_201_CREATED)


class HolidayUndo(_Office):
    """``POST /api/office/holidays/undo/`` {ids}: those holiday days are lesson days again (the rows stay, undone)."""

    def post(self, request):
        ids = request.data.get("ids")
        if not isinstance(ids, list) or not ids or not all(str(i).isdigit() for i in ids):
            return _bad("Bayram kuni topilmadi. Sahifani yangilang.")
        try:
            undone = S.remove_holiday(ids, by=request.user, today=timezone.localdate())
        except S.Refused as refused:
            return _bad(str(refused))
        return Response({"days": undone})


# ── What the forms read ──────────────────────────────────────────────────────────────────────────────────────


class Options(APIView):
    """``GET /api/office/options/``: the live rooms, reasons by kind, discount types and tags, and the payment methods
    the forms offer. Any desk permission reads it: the forms are every desk role's."""

    permission_classes = [ANY_DESK]

    def get(self, request):
        reasons: dict[str, list[str]] = {kind: [] for kind in Reason.Kind.values}
        for kind, text in Reason.objects.filter(archived=False).order_by("text").values_list("kind", "text"):
            reasons[kind].append(text)
        discount_types = [DiscountTypeList().row(d) for d in DiscountType.objects.filter(archived=False).order_by("name")]
        return Response({
            "rooms": list(Room.objects.filter(archived=False).order_by("name").values("id", "name", "capacity")),
            "reasons": reasons,
            "discount_types": discount_types,
            "tags": [_tag_cell(t) for t in Tag.objects.filter(archived=False).order_by("name")],
            "active_methods": S.active_methods(),
        })

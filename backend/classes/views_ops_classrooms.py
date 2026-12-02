"""/ops Classrooms: changelist, change form and its parts (plan 2026-10-15-ops-detail-pages), and the
lessons of a day for the ops Today board (plan PR4-lessons-today)."""

from __future__ import annotations

from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires
from users.changelist import apply_search, facets, paginate

from .lessons_today import lessons_today
from .models import Classroom
from .ops_classrooms import CLASS_ORDERING, CLASS_PARTS, CLASS_SEARCH, STUDENT_SEATS, classroom_core
from .ops_groups_list import TRIAL_SEATS, lessons_for, list_filters, list_row, price_filter


#: Reading the classes and their lessons; changing one is ``manage_groups``. The 403's words are the ones these views
#: answered before they moved to permissions ("Admins only."), in Uzbek like the rest of the console.
ADMINS_ONLY = "Faqat administratorlar uchun."
READ = Requires(C.PERM_VIEW_PEOPLE, message=ADMINS_ONLY)


class ClassroomChangeListView(APIView):
    """``GET /api/classes/admin/classrooms/`` — every class: search, filters with counts, ordering, pages."""

    permission_classes = [READ]

    def get(self, request):
        from lcup.guards import lcup_managed_ids

        params = request.query_params
        today = timezone.localdate()
        qs = Classroom.objects.all()
        # A teacher-name search joins one teacher per class (a foreign key), so it cannot repeat a row.
        qs = apply_search(qs, params.get("q") or "", CLASS_SEARCH)
        qs = price_filter(qs, params)
        qs, filters = facets(qs, list_filters(today), params)
        # Seats are counted after the facets, so no facet query carries the memberships join.
        qs = qs.select_related("teacher", "branch").annotate(students=STUDENT_SEATS, trial=TRIAL_SEATS)
        ordering = params.get("o") or "-created"
        if ordering not in CLASS_ORDERING:
            ordering = "-created"
        window, meta = paginate(qs.order_by(*CLASS_ORDERING[ordering], "-pk"), params)
        rooms = list(window)
        managed = lcup_managed_ids(r.pk for r in rooms)
        lessons = lessons_for(rooms, today)
        return Response({**meta, "ordering": ordering, "results": [list_row(r, managed, lessons) for r in rooms],
                         "filters": filters})


class ClassroomDetailView(APIView):
    """``GET /api/classes/admin/classrooms/<pk>/`` — what the class's change form opens with."""

    permission_classes = [READ]

    def get(self, request, pk: int):
        room = Classroom.objects.select_related("teacher", "branch").filter(pk=pk).first()
        if room is None:
            return Response({"detail": "Guruh topilmadi."}, status=404)
        return Response(classroom_core(room))


class ClassroomPartView(APIView):
    """``GET /api/classes/admin/classrooms/<pk>/<part>/`` — roster, attendance, homework or history, each on its
    own, so a slow or failing part never blanks the page."""

    permission_classes = [READ]

    def get(self, request, pk: int, part: str):
        build = CLASS_PARTS.get(part)
        room = Classroom.objects.filter(pk=pk).first() if build else None
        if room is None:
            return Response({"detail": "Guruh topilmadi."}, status=404)
        return Response(build(room, request=request))


class ClassroomTelegramRemoveView(APIView):
    """``POST /api/classes/admin/classrooms/<pk>/telegram/remove/`` {member_id} — an admin takes one
    person out of the class Telegram group by hand. Forced: the bot's own rules keep it away
    from members it never watched arrive and from accounts it cannot place, and this is the
    admin deciding about exactly those (decision 3). A chat administrator is never removed."""

    permission_classes = [Requires(C.PERM_MANAGE_GROUPS, message=ADMINS_ONLY)]

    def post(self, request, pk: int):
        from . import telegram_group as tg
        from .models_telegram import ClassroomTelegramMember

        try:
            member_id = int(request.data.get("member_id"))
        except (TypeError, ValueError):
            return Response({"detail": "member_id majburiy."}, status=400)
        row = (
            ClassroomTelegramMember.objects.select_related("classroom", "user")
            .filter(classroom_id=pk, pk=member_id)
            .first()
        )
        if row is None:
            return Response({"detail": "Topilmadi."}, status=404)
        if not tg.remove_member(row, reason=ClassroomTelegramMember.REASON_MANUAL, force=True):
            return Response(
                {
                    "detail": (
                        "Telegram uni guruhdan chiqarmadi: u allaqachon chiqib ketgan, guruh administratori "
                        "yoki Telegram bilan aloqa bo'lmagan bo'lishi mumkin. Qayta urinib ko'ring."
                    )
                },
                status=409,
            )
        return Response({"removed": True})


class LessonsTodayView(APIView):
    """``GET /api/classes/admin/lessons/today/[?date=YYYY-MM-DD]`` — every active class that meets that day
    (today by the school's clock when left out), its teacher, and what its register says
    (``classes.lessons_today``). The same people as the classroom changelist: admins only."""

    permission_classes = [READ]

    def get(self, request):
        raw = (request.query_params.get("date") or "").strip()
        if not raw:
            return Response(lessons_today(timezone.localdate()))
        try:
            day = parse_date(raw)
        except ValueError:  # well-formed but impossible, e.g. 2026-02-30
            day = None
        if day is None:
            return Response({"detail": "Sana YYYY-MM-DD ko'rinishida bo'lishi kerak."}, status=400)
        return Response(lessons_today(day))

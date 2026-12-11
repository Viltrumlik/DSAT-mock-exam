"""The teacher profile's Performans tab (``classes.teacher_performance``): the months, then each month's figures."""

from __future__ import annotations

import re

from rest_framework import status as http
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires
from access.services import authorize

from . import teacher_performance as T

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _teacher(request, pk):
    """A person this viewer may open (the profile's own rule) who teaches; None otherwise."""
    from users.views_people_detail import scoped_person

    return scoped_person(request, pk)


class TeacherMonthsView(APIView):
    """``GET /api/classes/ops/teachers/<id>/performance/`` — the months since the teacher's first student came, each
    with how many students and its LTV row (only for whoever reads money or reports, as the LTV page)."""

    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def get(self, request, pk: int):
        teacher = _teacher(request, pk)
        if teacher is None:
            return Response({"detail": "Not found."}, status=http.HTTP_404_NOT_FOUND)
        sees_ltv = authorize(request.user, C.PERM_VIEW_MONEY) or authorize(request.user, C.PERM_VIEW_REPORTS)
        out = T.teacher_months(teacher, with_ltv=sees_ltv)
        out["ltv_shown"] = sees_ltv
        return Response(out)


class TeacherMonthView(APIView):
    """``GET /api/classes/ops/teachers/<id>/performance/<YYYY-MM>/`` — that month's students: the teacher's means and
    each group with each student's own figure. Computed once and cached (``teacher_performance.teacher_month``)."""

    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def get(self, request, pk: int, month: str):
        if not MONTH_RE.match(month):
            return Response({"detail": "Oyni YYYY-MM ko'rinishida bering."}, status=http.HTTP_400_BAD_REQUEST)
        teacher = _teacher(request, pk)
        if teacher is None:
            return Response({"detail": "Not found."}, status=http.HTTP_404_NOT_FOUND)
        return Response(T.teacher_month(teacher, month))

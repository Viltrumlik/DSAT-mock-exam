"""The teachers' LTV (``classes.teacher_ltv``): the month's report, and a reason picked for one leave after the fact."""

from __future__ import annotations

import re

from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status as http
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires
from users.changelist import to_int

from . import teacher_ltv as L

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


class TeacherLtvView(APIView):
    """``GET /api/classes/ops/ltv/?month=YYYY-MM`` (this month by default): a row per teacher, each with its leavers.
    Moliya › Ish haqi and Hisobotlar read the same report."""

    permission_classes = [Requires(C.PERM_VIEW_MONEY, C.PERM_VIEW_REPORTS)]

    def get(self, request):
        raw = str(request.query_params.get("month") or "").strip()
        if not raw:
            today = timezone.localdate()
            raw = f"{today.year:04d}-{today.month:02d}"
        if not MONTH_RE.match(raw):
            return Response({"detail": "Oyni YYYY-MM ko'rinishida bering."}, status=http.HTTP_400_BAD_REQUEST)
        from office.models import Reason

        report = L.month_report(raw)
        # The picker's choices: Sozlamalar › Sabablar's live leave reasons (that list itself is the owner's to read).
        report["reasons"] = [
            {"id": r.pk, "text": r.text, "teacher_fault": r.teacher_fault}
            for r in Reason.objects.filter(kind=Reason.Kind.LEAVE, archived=False).order_by("text")
        ]
        return Response(report)


class LeaveReasonView(APIView):
    """``POST /api/classes/ops/ltv/reason/`` {classroom, student, left_on, reason (id, or null to clear)}: why one
    student left one group — Sozlamalar › Sabablar's leave reasons; whoever records leaves (``manage_seats``)."""

    permission_classes = [Requires(C.PERM_MANAGE_SEATS)]

    def post(self, request):
        data = request.data
        left_on = parse_date(str(data.get("left_on") or ""))
        if left_on is None:
            return Response({"detail": "Chiqqan kunini bering."}, status=http.HTTP_400_BAD_REQUEST)
        try:
            row = L.set_reason(
                classroom_id=to_int(data.get("classroom")), student_id=to_int(data.get("student")),
                left_on=left_on, reason_id=to_int(data.get("reason")) if data.get("reason") not in (None, "") else None,
                by=request.user,
            )
        except L.LeaveRefused as refused:
            return Response({"detail": str(refused)}, status=http.HTTP_400_BAD_REQUEST)
        return Response({"classroom": row.classroom_id, "student": row.student_id, "left_on": row.left_on.isoformat(), "reason": row.reason_id})

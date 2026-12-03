"""``/api/reports/staff/…``: lc-up's teacher, communication and staff reports (``reports.staff``).

The people reports need ``view_people``, as ``features/reports/registry.ts`` says; staff activity is the owner's alone
(``IsSuperAdmin``: super_admin or a Django superuser). Read only.
"""

from __future__ import annotations

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import IsSuperAdmin, Requires
from classes.models import Classroom

from . import staff as S


def _bad(exc: Exception) -> Response:
    return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class _PeopleReport(APIView):
    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def get(self, request, *args, **kwargs):
        try:
            return Response(self.report(request.query_params, timezone.localdate(), *args, **kwargs))
        except S.BadPeriod as exc:
            return _bad(exc)

    def report(self, params, today, *args, **kwargs):  # pragma: no cover - each report defines it
        raise NotImplementedError


class TeacherRatingView(_PeopleReport):
    def report(self, params, today):
        by = params.get("by") or "oquvchilar"
        return S.teacher_rating(by if by in S.RATING_BY else "oquvchilar", S.parse_month(params.get("month"), today), today, params.get("q") or "")


class RetentionView(_PeopleReport):
    def report(self, params, today):
        return S.retention(S.parse_month(params.get("month"), today), today, params.get("q") or "")


class AttendanceQualityView(_PeopleReport):
    def report(self, params, today):
        return S.attendance_quality(S.parse_month(params.get("month"), today), today, params.get("q") or "")


class GroupRelevanceView(_PeopleReport):
    def report(self, params, today):
        return S.group_relevance(today, params.get("q") or "")


class ExamQualityView(_PeopleReport):
    def report(self, params, today):
        start, end = S.parse_range(params, today)
        return S.exam_quality(start, end, today, params.get("q") or "")


class SmsReportView(_PeopleReport):
    # The messages' text and phone numbers: the same people as the SMS journal (/ops/sms), not every view_people holder.
    permission_classes = [Requires(C.PERM_SEND_SMS, C.PERM_SEND_DEBT_SMS)]

    def report(self, params, today):
        return S.sms_report(params, today)


class TelegramReportView(_PeopleReport):
    def report(self, params, today):
        start, end = S.parse_range(params, today)
        return S.telegram_report(start, end, today, params.get("q") or "")


class TelegramHealthView(APIView):
    """One group's live check: it asks Telegram, so it is its own request, never part of the list."""

    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def get(self, request, pk):
        return Response(S.telegram_health(get_object_or_404(Classroom, pk=pk)))


def _activity_period(params, today):
    return S.parse_range(params, today, default=(today - timedelta(days=6), today), max_days=S.MAX_ACTIVITY_DAYS)


class StaffActivityListView(APIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request):
        try:
            start, end = _activity_period(request.query_params, timezone.localdate())
        except S.BadPeriod as exc:
            return _bad(exc)
        return Response(S.staff_activity_list(start, end))


class StaffActivityView(APIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request, pk):
        person = get_object_or_404(get_user_model(), pk=pk)
        try:
            start, end = _activity_period(request.query_params, timezone.localdate())
        except S.BadPeriod as exc:
            return _bad(exc)
        return Response(S.staff_activity(person, start, end))

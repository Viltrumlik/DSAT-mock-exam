"""``/api/reports/students/…``: the student reports (``reports.students``) and their follow-ups (``reports.followups``).

People reports, so ``view_people`` (as ``registry.ts`` says); writing a follow-up also needs ``edit_people``.
Every report takes the filter row: ``group`` (a class id), ``teacher`` (a user id), ``course`` (``junior-ENGLISH``),
and, where it has a period, ``from`` and ``to`` (this month by default, a year at most).
"""

from __future__ import annotations

from datetime import date

from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires, require

from . import followups as F
from . import students as S

NOT_A_DATE = "Sana YYYY-MM-DD ko'rinishida bo'lsin."
END_BEFORE_START = "Gacha sanasi Dan sanasidan oldin bo'lmasin."
TOO_LONG = "Hisobot ko'pi bilan bir yilni qamraydi."
NOT_AN_ID = "Guruh yoki o'qituvchi noto'g'ri."
WRITE_REFUSED = "Gaplashildimi belgisini qo'yish uchun talabalarni tahrirlash ruxsati kerak."


class Bad(ValueError):
    pass


def _bad(text: str) -> Response:
    return Response({"detail": text}, status=status.HTTP_400_BAD_REQUEST)


def _day(raw, default: date) -> date:
    raw = str(raw or "").strip()
    if not raw:
        return default
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise Bad(NOT_A_DATE) from None


def _period(params, today: date) -> tuple[date, date]:
    first, last = S.month_bounds(today.strftime("%Y-%m"))
    start, end = _day(params.get("from"), first), _day(params.get("to"), last)
    if end < start:
        raise Bad(END_BEFORE_START)
    if (end - start).days + 1 > S.MAX_DAYS:
        raise Bad(TOO_LONG)
    return start, end


def _id(raw) -> int | None:
    raw = str(raw or "").strip()
    if not raw:
        return None
    if not raw.isdigit():
        raise Bad(NOT_AN_ID)
    return int(raw)


def _scope(params) -> S.Scope:
    course = str(params.get("course") or "").strip()
    return S.Scope(group=_id(params.get("group")), teacher=_id(params.get("teacher")), course=course[:40])


class _Report(APIView):
    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def build(self, params, today: date, scope: S.Scope):  # pragma: no cover - each report says
        raise NotImplementedError

    def get(self, request):
        try:
            return Response(self.build(request.query_params, timezone.localdate(), _scope(request.query_params)))
        except Bad as e:
            return _bad(str(e))


class OptionsView(_Report):
    def build(self, params, today, scope):
        return S.options()


class ScoresView(_Report):
    def build(self, params, today, scope):
        return S.scores_report(*_period(params, today), scope)


class AttendanceView(_Report):
    def build(self, params, today, scope):
        return S.attendance_report(*_period(params, today), scope)


class RiskView(_Report):
    def build(self, params, today, scope):
        on = min(_day(params.get("on"), today), today)
        return S.risk_report(on, scope)


class LeftView(_Report):
    def build(self, params, today, scope):
        return S.left_report(*_period(params, today), scope)


class RetentionView(_Report):
    def build(self, params, today, scope):
        # Six months to this one by default, as lc-up opens it on a stretch rather than one month.
        first = today.replace(day=1)
        y, m = first.year, first.month - 5
        while m < 1:
            y, m = y - 1, m + 12
        start, end = _period({"from": params.get("from") or date(y, m, 1).isoformat(), "to": params.get("to") or ""}, today)
        reasons = S.left_report(start, min(end, today), scope)["by_reason"]
        return S.retention_report(start, end, scope, today=today, left_reasons=reasons)


class ExamsView(_Report):
    def build(self, params, today, scope):
        return S.exams_report(*_period(params, today), scope)


class CoinsView(_Report):
    def build(self, params, today, scope):
        start, end = _period(params, today)
        try:
            page = max(1, int(params.get("page") or 1))
        except ValueError:
            page = 1
        return S.coins_report(
            start, end, scope,
            kind=str(params.get("kind") or "").strip(), actor=str(params.get("actor") or "").strip(),
            page=page, export=params.get("export") in ("1", "true"),
        )


class AppView(_Report):
    def build(self, params, today, scope):
        return S.app_report(scope, now=timezone.now())


class FollowUpsView(APIView):
    """``GET ?report=&month=`` the marks; ``POST {student, report, month, talked, note}`` sets one;
    ``DELETE ?student=&report=&month=`` takes one away."""

    permission_classes = [Requires(C.PERM_VIEW_PEOPLE)]

    def get(self, request):
        try:
            report, month = F.parse_report(request.query_params.get("report")), F.parse_month(request.query_params.get("month"))
        except F.Invalid as e:
            return _bad(str(e))
        return Response(F.marks(report, month))

    def post(self, request):
        require(request.user, C.PERM_EDIT_PEOPLE, WRITE_REFUSED)
        data = request.data
        try:
            row = F.mark(
                student_id=data.get("student"), report=F.parse_report(data.get("report")), month=F.parse_month(data.get("month")),
                talked=data.get("talked"), note=data.get("note"), by=request.user,
            )
        except F.Invalid as e:
            return _bad(str(e))
        return Response(F.payload(row))

    def delete(self, request):
        require(request.user, C.PERM_EDIT_PEOPLE, WRITE_REFUSED)
        params = request.query_params
        try:
            F.unmark(student_id=params.get("student"), report=F.parse_report(params.get("report")), month=F.parse_month(params.get("month")))
        except F.Invalid as e:
            return _bad(str(e))
        return Response(status=status.HTTP_204_NO_CONTENT)

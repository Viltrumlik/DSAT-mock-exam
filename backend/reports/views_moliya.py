"""/api/reports/moliya/… — lc-up's money reports and its monthly plan (``reports.moliya``; part 4, user 2026-12-03).

Reading any of them needs ``view_reports`` (money totals; ``features/reports/registry.ts`` says the same). Writing the
plan needs ``manage_expenses`` too, the permission the Moliya pages write with: the owner's and the accountant's.
"""

from __future__ import annotations

import re
from datetime import date

from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires, require
from access.services import authorize
from billing.models import MoneySource

from . import moliya as M

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
NOT_A_DATE = "Sana noto'g'ri."
NOT_A_MONTH = "Oy noto'g'ri: YYYY-MM ko'rinishida bo'lsin."
END_BEFORE_START = "Tugash sanasi boshlanish sanasidan oldin."
TOO_LONG = "Hisobot ko'pi bilan bir yilni qamraydi."


def _bad(detail: str) -> Response:
    return Response({"detail": detail}, status=status.HTTP_400_BAD_REQUEST)


def _this_month() -> str:
    return M.month_key(timezone.localdate())


def _month(raw, fallback: str) -> str | None:
    if raw in (None, ""):
        return fallback
    raw = str(raw).strip()
    return raw if MONTH_RE.match(raw) else None


def _day(raw, fallback: date) -> date | None:
    if raw in (None, ""):
        return fallback
    try:
        return parse_date(str(raw))
    except ValueError:  # well-formed but impossible, e.g. 2026-02-30
        return None


def _id(raw) -> int | None:
    text = str(raw or "").strip()
    return int(text) if text.isdigit() else None


def _period(params, *, default_months: int) -> tuple[date, date] | Response:
    """``?from=&to=`` (days); by default the last ``default_months`` months, this one included, to its end."""
    this = _this_month()
    first = M.month_bounds(M.shift_month(this, -(default_months - 1)))[0]
    last = M.month_bounds(this)[1]
    start, end = _day(params.get("from"), first), _day(params.get("to"), last)
    if start is None or end is None:
        return _bad(NOT_A_DATE)
    if end < start:
        return _bad(END_BEFORE_START)
    if (end - start).days + 1 > M.MAX_DAYS:
        return _bad(TOO_LONG)
    return start, end


class _ReportView(APIView):
    permission_classes = [Requires(C.PERM_VIEW_REPORTS)]


class CashFlowView(_ReportView):
    """``GET …/pul-oqimi/?from=YYYY-MM&to=YYYY-MM`` — the last six months by default, at most 24."""

    def get(self, request):
        this = _this_month()
        last = _month(request.query_params.get("to"), this)
        first = _month(request.query_params.get("from"), M.shift_month(last, -5) if last else this)
        if first is None or last is None:
            return _bad(NOT_A_MONTH)
        if last < first:
            return _bad(END_BEFORE_START)
        if len(M.months_between(first, last)) > M.MAX_MONTHS:
            return _bad(f"Pul oqimi ko'pi bilan {M.MAX_MONTHS} oyni qamraydi.")
        return Response(M.cash_flow(first, last))


class ExpenseAnalysisView(_ReportView):
    """``GET …/xarajatlar/?from=&to=&category=&source=kassa|hisob`` — the last six months by default."""

    def get(self, request):
        period = _period(request.query_params, default_months=6)
        if isinstance(period, Response):
            return period
        source = str(request.query_params.get("source") or "").strip()
        if source and source not in MoneySource.values:
            return _bad("Pul qayerdan olinganini tanlang: kassa yoki hisob.")
        return Response(
            M.expense_analysis(*period, category_id=_id(request.query_params.get("category")), source=source)
        )


class IncomeAnalysisView(_ReportView):
    """``GET …/daromadlar/?from=&to=&type=`` — this month by default, as lc-up opens it."""

    def get(self, request):
        period = _period(request.query_params, default_months=1)
        if isinstance(period, Response):
            return period
        return Response(M.income_analysis(*period, type_id=_id(request.query_params.get("type"))))


class DiscountReportView(_ReportView):
    """``GET …/chegirmalar/?month=YYYY-MM&status=all|active|cancelled`` — this month by default."""

    def get(self, request):
        month = _month(request.query_params.get("month"), _this_month())
        if month is None:
            return _bad(NOT_A_MONTH)
        state = str(request.query_params.get("status") or "all").strip()
        if state not in M.STATUSES:
            return _bad("Holat noto'g'ri: all, active yoki cancelled.")
        return Response(M.discount_report(month, status=state, today=timezone.localdate()))


class CourseRevenueView(_ReportView):
    """``GET …/kurslar/?month=YYYY-MM`` — this month by default."""

    def get(self, request):
        month = _month(request.query_params.get("month"), _this_month())
        if month is None:
            return _bad(NOT_A_MONTH)
        return Response(M.course_revenue(month))


class PlanView(_ReportView):
    """``GET …/reja/?month=`` the month's plan; ``PUT …/reja/ {month, kirim?, chiqim?, courses?: [{course, amount}]}``
    upserts it (null removes one). Writing needs ``manage_expenses`` as well."""

    def get(self, request):
        month = _month(request.query_params.get("month"), _this_month())
        if month is None:
            return _bad(NOT_A_MONTH)
        return Response({**M.plans(month), "can_edit": authorize(request.user, C.PERM_MANAGE_EXPENSES)})

    def put(self, request):
        require(request.user, C.PERM_MANAGE_EXPENSES)
        data = request.data if isinstance(request.data, dict) else {}
        month = _month(data.get("month"), "")
        if not month:
            return _bad(NOT_A_MONTH)
        try:
            body = M.set_plans(month, data, by=request.user)
        except M.PlanRefused as refused:
            return _bad(str(refused))
        return Response({**body, "can_edit": True})

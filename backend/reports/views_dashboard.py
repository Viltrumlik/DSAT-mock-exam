"""``GET /api/reports/dashboard/?period=today|week|month|range&from=&to=&year=`` — the console's Dashboard (lc-up's).

Anyone who may read people or money opens it; each half is sent only to whom it belongs: the people tiles and bars
to ``view_people``, the money tiles, revenue bars and the year's chart to ``view_reports``. The other half is null,
never zero.
"""

from __future__ import annotations

from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires
from access.services import authorize

from .dashboard import PeriodRefused, dashboard, parse_period, parse_year


class DashboardView(APIView):
    permission_classes = [Requires(C.PERM_VIEW_PEOPLE, C.PERM_VIEW_REPORTS)]

    def get(self, request):
        today = timezone.localdate()
        params = request.query_params
        try:
            period = parse_period(params.get("period"), params.get("from"), params.get("to"), today=today)
        except PeriodRefused as refused:
            return Response({"detail": str(refused)}, status=400)
        return Response(
            dashboard(
                period,
                year=parse_year(params.get("year"), today=today),
                show_people=authorize(request.user, C.PERM_VIEW_PEOPLE),
                show_money=authorize(request.user, C.PERM_VIEW_REPORTS),
            )
        )

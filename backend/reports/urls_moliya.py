"""Report endpoints: moliya (part 4) — lc-up's five money reports and the monthly plan (``reports.views_moliya``)."""

from django.urls import path

from . import views_moliya as V

urlpatterns = [
    path("pul-oqimi/", V.CashFlowView.as_view(), name="reports-cash-flow"),
    path("xarajatlar/", V.ExpenseAnalysisView.as_view(), name="reports-expense-analysis"),
    path("daromadlar/", V.IncomeAnalysisView.as_view(), name="reports-income-analysis"),
    path("chegirmalar/", V.DiscountReportView.as_view(), name="reports-discounts"),
    path("kurslar/", V.CourseRevenueView.as_view(), name="reports-course-revenue"),
    path("reja/", V.PlanView.as_view(), name="reports-plan"),
]

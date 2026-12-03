"""/api/reports/… — each group of reports keeps its own urls module, so the groups grow apart."""

from django.urls import include, path

urlpatterns = [
    path("moliya/", include("reports.urls_moliya")),
    path("students/", include("reports.urls_students")),
    path("staff/", include("reports.urls_staff")),
    path("dashboard/", include("reports.urls_dashboard")),
]

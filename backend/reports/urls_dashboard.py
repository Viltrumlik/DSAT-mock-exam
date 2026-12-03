"""Report endpoints: dashboard (part 4)."""

from django.urls import path

from .views_dashboard import DashboardView

urlpatterns: list = [
    path("", DashboardView.as_view(), name="reports-dashboard"),
]

"""/api/catalog/ — Sozlamalar › Kurslar and Ball va tangalar (``catalog.views``)."""

from django.urls import path

from . import views

urlpatterns = [
    path("courses/", views.CourseListView.as_view(), name="catalog-courses"),
    path("courses/<int:pk>/", views.CourseDetailView.as_view(), name="catalog-course"),
    path("coins/", views.CoinSettingsView.as_view(), name="catalog-coins"),
]

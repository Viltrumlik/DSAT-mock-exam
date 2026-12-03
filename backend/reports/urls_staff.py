"""Report endpoints: staff (part 4) — the teachers' reports, SMS and Telegram, and staff activity (``views_staff``)."""

from django.urls import path

from . import views_staff as V

urlpatterns = [
    path("teacher-rating/", V.TeacherRatingView.as_view(), name="reports-teacher-rating"),
    path("retention/", V.RetentionView.as_view(), name="reports-teacher-retention"),
    path("attendance-quality/", V.AttendanceQualityView.as_view(), name="reports-attendance-quality"),
    path("group-relevance/", V.GroupRelevanceView.as_view(), name="reports-group-relevance"),
    path("exam-quality/", V.ExamQualityView.as_view(), name="reports-exam-quality"),
    path("sms/", V.SmsReportView.as_view(), name="reports-sms"),
    path("telegram/", V.TelegramReportView.as_view(), name="reports-telegram"),
    path("telegram/<int:pk>/health/", V.TelegramHealthView.as_view(), name="reports-telegram-health"),
    path("activity/", V.StaffActivityListView.as_view(), name="reports-staff-activity"),
    path("activity/<int:pk>/", V.StaffActivityView.as_view(), name="reports-staff-activity-detail"),
]

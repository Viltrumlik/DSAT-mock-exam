"""Report endpoints: students (part 4) — lc-up's O'quvchilar reports, Student app and the follow-ups."""

from django.urls import path

from . import views_students as V

urlpatterns = [
    path("options/", V.OptionsView.as_view()),
    path("ballar/", V.ScoresView.as_view()),
    path("davomat/", V.AttendanceView.as_view()),
    path("xavfli/", V.RiskView.as_view()),
    path("chiqish/", V.LeftView.as_view()),
    path("retention/", V.RetentionView.as_view()),
    path("imtihonlar/", V.ExamsView.as_view()),
    path("tangalar/", V.CoinsView.as_view()),
    path("app/", V.AppView.as_view()),
    path("followups/", V.FollowUpsView.as_view()),
]

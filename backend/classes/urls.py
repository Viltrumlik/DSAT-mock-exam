from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views_ltv import LeaveReasonView, TeacherLtvView
from .views_teacher_performance import TeacherMonthView, TeacherMonthsView
from .views import (
    ClassroomViewSet,
    JoinClassView,
    ClassPostViewSet,
    AssignmentViewSet,
    SubmissionAdminViewSet,
    ClassCommentListCreateView,
    OpsStatsView,
    OpsAttentionView,
)
from .views_rankings import RankingsView, RankingRecomputeView, RankingConfigView, RankingHistoryView
from .views_attendance import (
    AttendanceSessionsView,
    AttendanceSessionDetailView,
    AttendanceMarkView,
    AttendanceMarkAllPresentView,
    AttendanceFinalizeView,
    AttendanceSummaryView,
    AttendanceMeView,
    AttendanceStudentView,
)
from .views_telegram import (
    ClassroomTelegramBotLinkView,
    ClassroomTelegramJoinView,
    ClassroomTelegramMembersView,
    ClassroomTelegramView,
    ClassroomTelegramWebhookView,
)
from .views_gradebook import GradebookOverviewView, GradebookAssignmentView
from .views_materials import ClassroomMaterialsView, ClassroomMaterialDetailView
from .views_support import (
    SupportAvailabilityDetailView,
    SupportAvailabilityView,
    SupportBookingDetailView,
    SupportBookingRateView,
    SupportBookingInviteView,
    SupportBookingSettleView,
    SupportBookingsView,
    SupportCalendarView,
    SupportDiaryView,
    SupportHourView,
    SupportWorkingHoursView,
    SupportSlotsView,
    SupportTeacherCalendarView,
)
from .views_support_report import SupportReportMonthlyView, SupportReportSessionsView
from .views_assign import (
    AssignMidtermView,
    AssignTeacherView,
    ClassroomGovernanceDeleteView,
    ClassroomGovernanceUpdateView,
    SupportTeacherAssignView,
    TeacherChoicesView,
    TransferOwnershipView,
)
from .views_lessons import (
    ClassroomClassworkAwardsView,
    ClassroomLessonClassworkAwardView,
    ClassroomLessonClassworkView,
    ClassroomLessonDetailView,
    ClassroomLessonGrantView,
    ClassroomLessonReleaseView,
    ClassroomLessonRescheduleView,
    ClassroomLessonRevokeView,
    ClassroomLessonsView,
)
from .views_results import ClassroomMidtermResultsView, ClassroomUnifiedResultsView
from .views_org import (
    BranchDetailView,
    BranchListCreateView,
    ClassroomBranchView,
    RegionDetailView,
    RegionListCreateView,
)
from .views_pastpaper_certificates import (
    AttemptCertificatePdfView,
    AttemptErrorReportView,
    PastpaperCertificateDetailView,
    PastpaperCertificateDownloadView,
    PastpaperCertificateReissueView,
    PastpaperErrorReportPdfView,
)
from .views_pastpaper_retake import ReopenedPastpapersView
from .views_certificates import (
    IssueMidtermCertificatesView,
    MidtermCertificatesDownloadAllView,
    MidtermCertificateDownloadView,
    MidtermCertificateDetailView,
)
from .views_midterm_panel import MidtermPanelView, MyMidtermsView
from .views_midterm_v2 import (
    AssignMidtermV2View,
    AssignVersionsView,
    ClassroomMidtermsV2ListView,
    IssueMidtermV2CertificatesView,
    MidtermV2CertificatesDownloadAllView,
    MidtermV2PanelView,
    MidtermV2StartCodeView,
)
from .views_roster import MemberManageView, ClassroomRosterView
from .views_ops_classrooms import (
    ClassroomChangeListView,
    ClassroomDetailView,
    ClassroomPartView,
    ClassroomTelegramRemoveView,
    LessonsTodayView,
)
from .views_seats import SeatActionView, SeatAddView, SeatNewStudentView
from .views_lesson_changes import (
    HolidayView,
    LessonCancelView,
    LessonChangeListView,
    LessonChangeUndoView,
    LessonMoveView,
)
from .views_ops_archive import ArchiveGroupsView, ArchiveStudentsView
from .views_teacher import TeacherTodayView
from .views_media import AssignmentVideoUploadUrlView
from .views_roadmap import RoadmapReadingView, StudentPeerProgressView, StudentProgressView, StudentRoadmapView


router = DefaultRouter()
router.register(r"", ClassroomViewSet, basename="classroom")

posts_router = DefaultRouter()
posts_router.register(r"", ClassPostViewSet, basename="class-posts")

assignments_router = DefaultRouter()
assignments_router.register(r"", AssignmentViewSet, basename="class-assignments")

submissions_router = DefaultRouter()
submissions_router.register(r"", SubmissionAdminViewSet, basename="class-submissions")


urlpatterns = [
    path("join/", JoinClassView.as_view(), name="class-join"),
    # Student-facing per-subject level ladder. A fixed literal, so it resolves before the
    # router's <int:pk> classroom detail and the collection routes below.
    path("roadmap/", StudentRoadmapView.as_view(), name="student-roadmap"),
    path("progress/", StudentProgressView.as_view(), name="student-progress"),
    path("progress/peers/", StudentPeerProgressView.as_view(), name="student-progress-peers"),
    # Above the router include, like every other literal segment here — the
    # classroom detail route's <int:pk> would otherwise swallow "roadmap".
    path(
        "roadmap/<int:delivery_id>/reading/",
        RoadmapReadingView.as_view(),
        name="student-roadmap-reading",
    ),
    # Telegram's own callback. A literal segment, so it resolves ahead of the router's
    # <int:pk> classroom detail — "telegram" is not an int, but keeping it up here with
    # the other literals is the convention this file already follows.
    path(
        "telegram/webhook/",
        ClassroomTelegramWebhookView.as_view(),
        name="classroom-telegram-webhook",
    ),
    path("ops/ltv/", TeacherLtvView.as_view(), name="class-ops-ltv"),
    path("ops/teachers/<int:pk>/performance/", TeacherMonthsView.as_view(), name="class-ops-teacher-months"),
    path("ops/teachers/<int:pk>/performance/<str:month>/", TeacherMonthView.as_view(), name="class-ops-teacher-month"),
    path("ops/ltv/reason/", LeaveReasonView.as_view(), name="class-ops-ltv-reason"),
    path("ops/stats/", OpsStatsView.as_view(), name="class-ops-stats"),
    path("ops/attention/", OpsAttentionView.as_view(), name="class-ops-attention"),
    # The /ops Classrooms changelist. A literal "admin" segment up here with the others, so the router's
    # <pk> classroom routes below never read it as a classroom id.
    path("admin/classrooms/", ClassroomChangeListView.as_view(), name="ops-classrooms"),
    # The ops Today board's "Lessons today": every active class that meets on a day, and its register.
    path("admin/lessons/today/", LessonsTodayView.as_view(), name="ops-lessons-today"),
    # A lesson day cancelled or moved, a centre holiday, and undoing them (views_lesson_changes).
    path("admin/lessons/holiday/", HolidayView.as_view(), name="ops-lesson-holiday"),
    path("admin/lesson-changes/", LessonChangeListView.as_view(), name="ops-lesson-changes"),
    path("admin/lesson-changes/<int:change_id>/undo/", LessonChangeUndoView.as_view(), name="ops-lesson-change-undo"),
    path("admin/classrooms/<int:pk>/lessons/cancel/", LessonCancelView.as_view(), name="ops-classroom-lesson-cancel"),
    path("admin/classrooms/<int:pk>/lessons/move/", LessonMoveView.as_view(), name="ops-classroom-lesson-move"),
    # The /ops Archive: students who left a group, and archived groups. Read-only.
    path("admin/archive/students/", ArchiveStudentsView.as_view(), name="ops-archive-students"),
    path("admin/archive/groups/", ArchiveGroupsView.as_view(), name="ops-archive-groups"),
    path("admin/classrooms/<int:pk>/", ClassroomDetailView.as_view(), name="ops-classroom"),
    path("admin/classrooms/<int:pk>/seats/", SeatAddView.as_view(), name="ops-classroom-seat-add"),
    path("admin/classrooms/<int:pk>/seats/new-student/", SeatNewStudentView.as_view(), name="ops-classroom-seat-new"),
    path(
        "admin/classrooms/<int:pk>/seats/<int:user_id>/<str:action>/",
        SeatActionView.as_view(),
        name="ops-classroom-seat-action",
    ),
    path("admin/classrooms/<int:pk>/<str:part>/", ClassroomPartView.as_view(), name="ops-classroom-part"),
    path(
        "admin/classrooms/<int:pk>/telegram/remove/",
        ClassroomTelegramRemoveView.as_view(),
        name="ops-classroom-telegram-remove",
    ),
    # The teacher Dashboard's "today". Up here with the other literal collection segments,
    # ABOVE the router include: the classroom detail route matches <pk> as `[^/.]+`, not as
    # an int, so "teacher" left below it would be read as a classroom id.
    path("teacher/today/", TeacherTodayView.as_view(), name="teacher-today"),
    path("<int:classroom_pk>/telegram/", ClassroomTelegramView.as_view(), name="class-telegram"),
    path("<int:classroom_pk>/telegram/join/", ClassroomTelegramJoinView.as_view(), name="class-telegram-join"),
    path("<int:classroom_pk>/telegram/bot-link/", ClassroomTelegramBotLinkView.as_view(), name="class-telegram-bot-link"),
    path("<int:classroom_pk>/telegram/members/", ClassroomTelegramMembersView.as_view(), name="class-telegram-members"),
    path("<int:classroom_pk>/comments/", ClassCommentListCreateView.as_view(), name="class-comments"),
    path("<int:classroom_pk>/members/", ClassroomRosterView.as_view(), name="class-roster"),
    path("<int:classroom_pk>/members/<int:user_id>/", MemberManageView.as_view(), name="class-member-manage"),
    path("<int:classroom_pk>/rankings/recompute/", RankingRecomputeView.as_view(), name="class-rankings-recompute"),
    path("<int:classroom_pk>/rankings/config/", RankingConfigView.as_view(), name="class-rankings-config"),
    path("<int:classroom_pk>/rankings/<str:kind>/history/", RankingHistoryView.as_view(), name="class-rankings-history"),
    path("<int:classroom_pk>/rankings/<str:kind>/", RankingsView.as_view(), name="class-rankings"),
    # Attendance
    path("<int:classroom_pk>/attendance/sessions/", AttendanceSessionsView.as_view(), name="attendance-sessions"),
    path("<int:classroom_pk>/attendance/sessions/<int:session_id>/", AttendanceSessionDetailView.as_view(), name="attendance-session-detail"),
    path("<int:classroom_pk>/attendance/sessions/<int:session_id>/mark/", AttendanceMarkView.as_view(), name="attendance-mark"),
    path("<int:classroom_pk>/attendance/sessions/<int:session_id>/mark-all-present/", AttendanceMarkAllPresentView.as_view(), name="attendance-mark-all-present"),
    path("<int:classroom_pk>/attendance/sessions/<int:session_id>/finalize/", AttendanceFinalizeView.as_view(), name="attendance-finalize"),
    path("<int:classroom_pk>/attendance/summary/", AttendanceSummaryView.as_view(), name="attendance-summary"),
    path("<int:classroom_pk>/attendance/me/", AttendanceMeView.as_view(), name="attendance-me"),
    path("<int:classroom_pk>/attendance/students/<int:student_id>/", AttendanceStudentView.as_view(), name="attendance-student"),
    # Teacher assignment + admin governance
    path("<int:classroom_pk>/assign-midterm/", AssignMidtermView.as_view(), name="class-assign-midterm"),
    path("<int:classroom_pk>/assign-teacher/", AssignTeacherView.as_view(), name="class-assign-teacher"),
    path("<int:classroom_pk>/transfer-ownership/", TransferOwnershipView.as_view(), name="class-transfer-ownership"),
    # Support teachers are a MEMBERSHIP (ROLE_TA), never the Classroom.teacher FK — routing
    # them through assign-teacher/ would evict the real teacher.
    # Support-teacher booking. Collection routes sit ABOVE the <int:pk> classroom routes
    # so "support" is never parsed as a classroom id.
    path("teacher-choices/", TeacherChoicesView.as_view(), name="class-teacher-choices"),
    path("support/calendar/", SupportCalendarView.as_view(), name="support-calendar"),
    path("support/slots/", SupportSlotsView.as_view(), name="support-slots"),
    path("support/availability/", SupportAvailabilityView.as_view(), name="support-availability"),
    path("support/availability/<int:slot_id>/", SupportAvailabilityDetailView.as_view(), name="support-availability-detail"),
    path("support/bookings/", SupportBookingsView.as_view(), name="support-bookings"),
    path("support/bookings/<int:booking_id>/", SupportBookingDetailView.as_view(), name="support-booking-detail"),
    path("support/bookings/<int:booking_id>/invite/", SupportBookingInviteView.as_view(), name="support-booking-invite"),
    path("support/bookings/<int:booking_id>/settle/", SupportBookingSettleView.as_view(), name="support-booking-settle"),
    path("support/bookings/<int:booking_id>/rate/", SupportBookingRateView.as_view(), name="support-booking-rate"),
    path("support/my-calendar/", SupportTeacherCalendarView.as_view(), name="support-my-calendar"),
    # <str:action> is constrained to close|open inside the view; a path converter here would
    # 404 a typo instead of saying which actions exist.
    path("support/hours/<str:action>/", SupportHourView.as_view(), name="support-hour-action"),
    # The STANDING weekly schedule, as opposed to the dated hours above it. Placed next
    # to them because the two are read together and it must be obvious they are not the
    # same thing: this one is entered once and keeps applying.
    path("support/working-hours/", SupportWorkingHoursView.as_view(), name="support-working-hours"),
    path("support/diary/", SupportDiaryView.as_view(), name="support-diary"),
    # The ops report on the desk: every session that has happened, and the month's numbers.
    # A literal "report" segment among the other support literals, so nothing here can be
    # read as a booking id. Gated on IsGlobalScopeStaff, NOT on the support-teacher-or-admin
    # guard the rest of this block uses — see views_support_report's docstring.
    path("support/report/sessions/", SupportReportSessionsView.as_view(), name="support-report-sessions"),
    path("support/report/monthly/", SupportReportMonthlyView.as_view(), name="support-report-monthly"),
    path("<int:classroom_pk>/branch/", ClassroomBranchView.as_view(), name="class-branch"),
    path("<int:classroom_pk>/support-teachers/", SupportTeacherAssignView.as_view(), name="class-support-teachers"),
    path("<int:classroom_pk>/support-teachers/<int:user_id>/", SupportTeacherAssignView.as_view(), name="class-support-teacher-detail"),
    path("<int:classroom_pk>/governance-delete/", ClassroomGovernanceDeleteView.as_view(), name="class-governance-delete"),
    # Admin edits a classroom's information. Its own route because the generic detail PATCH
    # is membership-scoped — see the view's docstring.
    path("<int:classroom_pk>/details/", ClassroomGovernanceUpdateView.as_view(), name="class-governance-details"),
    # Classroom materials (downloadable PDF/DOCX)
    path("<int:classroom_pk>/materials/", ClassroomMaterialsView.as_view(), name="class-materials"),
    path("<int:classroom_pk>/materials/<int:material_id>/", ClassroomMaterialDetailView.as_view(), name="class-material-detail"),
    # Midterm control panel + certificates + scheduling
    path("my-midterms/", MyMidtermsView.as_view(), name="my-midterms"),
    path("certificates/midterm/<str:code>/download/", MidtermCertificateDownloadView.as_view(), name="midterm-certificate-download"),
    path("certificates/midterm/<str:code>/", MidtermCertificateDetailView.as_view(), name="midterm-certificate-detail"),
    # Pastpaper certificates. `download/` above the bare code route, the house rule.
    # Regions and branches. Static "org/" segments sit above anything taking an <int:...>.
    path("org/regions/", RegionListCreateView.as_view(), name="org-regions"),
    path("org/regions/<int:region_id>/", RegionDetailView.as_view(), name="org-region"),
    path("org/branches/", BranchListCreateView.as_view(), name="org-branches"),
    path("org/branches/<int:branch_id>/", BranchDetailView.as_view(), name="org-branch"),
    path("certificates/pastpaper/<str:code>/download/", PastpaperCertificateDownloadView.as_view(), name="pastpaper-certificate-download"),
    path("certificates/pastpaper/<str:code>/", PastpaperCertificateDetailView.as_view(), name="pastpaper-certificate-detail"),
    path("pastpapers/attempts/<int:attempt_id>/report/pdf/", PastpaperErrorReportPdfView.as_view(), name="pastpaper-error-report-pdf"),
    path("pastpapers/attempts/<int:attempt_id>/report/", AttemptErrorReportView.as_view(), name="pastpaper-error-report"),
    path("pastpapers/attempts/<int:attempt_id>/certificate/reissue/", PastpaperCertificateReissueView.as_view(), name="pastpaper-certificate-reissue"),
    path("pastpapers/attempts/<int:attempt_id>/certificate/pdf/", AttemptCertificatePdfView.as_view(), name="pastpaper-attempt-certificate-pdf"),
    path("pastpapers/reopened/", ReopenedPastpapersView.as_view(), name="pastpaper-reopened"),
    path("<int:classroom_pk>/midterms/<int:mock_exam_id>/panel/", MidtermPanelView.as_view(), name="class-midterm-panel"),
    path("<int:classroom_pk>/midterms/<int:mock_exam_id>/certificates/issue/", IssueMidtermCertificatesView.as_view(), name="class-midterm-certificates-issue"),
    path("<int:classroom_pk>/midterms/<int:mock_exam_id>/certificates/download-all/", MidtermCertificatesDownloadAllView.as_view(), name="class-midterm-certificates-download-all"),
    # New separated-midterm (midterms.Midterm) classroom flavor
    path("<int:classroom_pk>/midterms-v2/", ClassroomMidtermsV2ListView.as_view(), name="class-midterm-v2-list"),
    path("<int:classroom_pk>/midterms-v2/assign/", AssignMidtermV2View.as_view(), name="class-midterm-v2-assign"),
    path("<int:classroom_pk>/midterms-v2/<int:midterm_id>/certificates/download-all/", MidtermV2CertificatesDownloadAllView.as_view(), name="class-midterm-v2-download-all"),
    path("<int:classroom_pk>/midterms-v2/<int:midterm_id>/panel/", MidtermV2PanelView.as_view(), name="class-midterm-v2-panel"),
    path("<int:classroom_pk>/midterms-v2/<int:midterm_id>/start-code/", MidtermV2StartCodeView.as_view(), name="class-midterm-v2-start-code"),
    path("<int:classroom_pk>/midterms-v2/<int:midterm_id>/versions/", AssignVersionsView.as_view(), name="class-midterm-v2-versions"),
    path("<int:classroom_pk>/midterms-v2/<int:midterm_id>/certificates/issue/", IssueMidtermV2CertificatesView.as_view(), name="class-midterm-v2-issue"),
    # Journal lesson plan delivered into this classroom (teacher panel). Lives here rather
    # than under /api/journals/ because that namespace is host-guarded to the admin
    # subdomain and its permission class excludes teachers.
    path("<int:classroom_pk>/lessons/", ClassroomLessonsView.as_view(), name="class-lessons"),
    path("<int:classroom_pk>/lessons/reschedule/", ClassroomLessonRescheduleView.as_view(), name="class-lessons-reschedule"),
    path("<int:classroom_pk>/lessons/<int:lesson_id>/", ClassroomLessonDetailView.as_view(), name="class-lesson-detail"),
    path("<int:classroom_pk>/lessons/<int:lesson_id>/release/", ClassroomLessonReleaseView.as_view(), name="class-lesson-release"),
    path("<int:classroom_pk>/lessons/<int:lesson_id>/grant/", ClassroomLessonGrantView.as_view(), name="class-lesson-grant"),
    # Classwork: student-visible, handed out by hand, and paid only by a teacher's hand.
    # `classwork/award/` sits above the bare `classwork/` route, the house ordering rule.
    path("<int:classroom_pk>/lessons/<int:lesson_id>/classwork/award/", ClassroomLessonClassworkAwardView.as_view(), name="class-lesson-classwork-award"),
    path("<int:classroom_pk>/lessons/<int:lesson_id>/classwork/", ClassroomLessonClassworkView.as_view(), name="class-lesson-classwork"),
    path("<int:classroom_pk>/lessons/<int:lesson_id>/grants/<int:grant_id>/revoke/", ClassroomLessonRevokeView.as_view(), name="class-lesson-revoke"),
    # Classwork XP addressed by the CARRIER, not by a lesson. Classwork authored from the
    # Classwork tab has no lesson behind it, so the lesson-scoped route above cannot reach
    # it; both write the same one row per (classwork, student).
    path("<int:classroom_pk>/classwork/<int:assignment_id>/awards/", ClassroomClassworkAwardsView.as_view(), name="class-classwork-awards"),
    # Teacher gradebook
    path("<int:classroom_pk>/midterm-results/", ClassroomMidtermResultsView.as_view(), name="class-midterm-results"),
    path("<int:classroom_pk>/results/", ClassroomUnifiedResultsView.as_view(), name="class-unified-results"),
    path("<int:classroom_pk>/gradebook/", GradebookOverviewView.as_view(), name="gradebook-overview"),
    path("<int:classroom_pk>/gradebook/assignments/<int:assignment_id>/", GradebookAssignmentView.as_view(), name="gradebook-assignment"),
    path("submissions/", include(submissions_router.urls)),
    # Presigned R2 upload URL for a homework lesson video (browser uploads direct to R2).
    path(
        "<int:classroom_pk>/assignments/video-upload-url/",
        AssignmentVideoUploadUrlView.as_view(),
        name="class-assignment-video-upload-url",
    ),
    path("<int:classroom_pk>/posts/", include(posts_router.urls)),
    path("<int:classroom_pk>/assignments/", include(assignments_router.urls)),
    path("", include(router.urls)),
]


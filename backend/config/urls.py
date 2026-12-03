from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

from users.views import (
    ChangePasswordView,
    ClientAuthTelemetryIngestView,
    ConfirmEmailCodeView,
    CookieLogoutView,
    CookieTokenObtainPairView,
    CookieTokenRefreshView,
    RequestEmailCodeView,
    RevokeAllSessionsView,
    RevokeSessionView,
    SessionListView,
)
from config.health import LiveHealthView, ReadyHealthView
from config.client_errors import ClientErrorReportView
from config.ops_alerting import AlertmanagerWebhookView
from config.csrf_api import CsrfTokenView
from config.csp_report import CSPReportView
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView


urlpatterns = [
    path('django-admin/', admin.site.urls),
    path('api/auth/login/', CookieTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/auth/refresh/', CookieTokenRefreshView.as_view(), name='token_refresh'),
    path('api/auth/logout/', CookieLogoutView.as_view(), name='token_logout'),
    path('api/auth/csrf/', CsrfTokenView.as_view(), name='csrf-token'),
    path('api/auth/client-telemetry/', ClientAuthTelemetryIngestView.as_view(), name='auth-client-telemetry'),
    # Email verification lives under /api/auth/ so host_guard lets it through on every
    # console; /api/users/ is blocked on questions.* and all-but-/me/ on teacher.*.
    path('api/auth/email/request-code/', RequestEmailCodeView.as_view(), name='auth-email-request-code'),
    path('api/auth/email/confirm-code/', ConfirmEmailCodeView.as_view(), name='auth-email-confirm-code'),
    path('api/auth/sessions/', SessionListView.as_view(), name='auth-sessions'),
    path('api/auth/sessions/revoke_all/', RevokeAllSessionsView.as_view(), name='auth-revoke-all'),
    path('api/auth/sessions/<int:session_id>/revoke/', RevokeSessionView.as_view(), name='auth-revoke-session'),
    path('api/auth/password/change/', ChangePasswordView.as_view(), name='auth-password-change'),
    path('api/ops/alertmanager/webhook/', AlertmanagerWebhookView.as_view(), name='alertmanager-webhook'),
    path('api/health/live/', LiveHealthView.as_view(), name='health-live'),
    path('api/health/ready/', ReadyHealthView.as_view(), name='health-ready'),
    path('api/health/client-error/', ClientErrorReportView.as_view(), name='client-error-report'),
    path('api/csp-report/', CSPReportView.as_view(), name='csp-report'),
    path("api/schema/", SpectacularAPIView.as_view(), name="openapi-schema"),
    path("api/schema/swagger/", SpectacularSwaggerView.as_view(url_name="openapi-schema"), name="openapi-swagger"),
    path('api/users/', include('users.urls')),
    path('api/exams/', include('exams.urls')),
    path('api/classes/', include('classes.urls')),
    path('api/access/', include('access.urls')),
    path('api/realtime/', include('realtime.urls')),
    path('api/vocabulary/', include('vocabulary.urls')),
    path('api/assessments/', include('assessments.urls')),
    path('api/questionbank/', include('questionbank.urls')),
    path('api/midterms/', include('midterms.urls')),
    path('api/mocks/', include('mocks.urls')),
    path('api/question-reports/', include('question_reports.urls')),
    path('api/journals/', include('journals.urls')),
    path('api/rewards/', include('rewards.urls')),
    path('api/annotations/', include('annotations.urls')),
    path('api/surveys/', include('surveys.urls')),
    path('api/shop/', include('shop.urls')),
    path('api/stories/', include('stories.urls')),
    path('api/events/', include('events.urls')),
    path('api/daily-questions/', include('daily_questions.urls')),
    path('api/telegram-posts/', include('telegram_posts.urls')),
    path('api/livequiz/', include('livequiz.urls')),
    path('api/notifications/', include('notifications.urls')),
    path('api/mobile/', include('mobile.urls')),
    path('api/desktop/', include('desktop.urls')),
    path('api/lcup/', include('lcup.urls')),
    path('api/billing/', include('billing.urls')),
    path('api/reports/', include('reports.urls')),
    path('api/catalog/', include('catalog.urls')),
    path('api/office/', include('office.urls')),
    path('api/sms/', include('sms.urls')),
    # The test copy's toolbox: every view answers 404 anywhere else (staging.guard.toolbox_on).
    path('api/staging/', include('staging.urls')),
] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

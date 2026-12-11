"""
Django settings for MockExam production project.
Reads all configuration from environment variables.
"""

import os
import sys
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv
from celery.schedules import crontab

BASE_DIR = Path(__file__).resolve().parent.parent

# Load .env file (dev) or system environment variables (prod)
load_dotenv(os.path.join(BASE_DIR, '.env'))


# ─── Security ────────────────────────────────────────────────────────────────

SECRET_KEY = os.getenv('SECRET_KEY')
if not SECRET_KEY:
    raise ValueError("SECRET_KEY environment variable is not set!")

DEBUG = os.getenv('DEBUG', 'False').lower() == 'true'


def _env_bool(name: str, *, default_when_unset: bool) -> bool:
    v = os.getenv(name)
    if v is None:
        return default_when_unset
    return v.lower() == 'true'


#: Accounts the freeze does NOT lock out of the site — the owner's own test accounts (the
#: owner, 2026-10-21: "u mening test akkauntlarim, testlarni shu akkauntda qilaman").
#: Comma-separated emails, matched case-insensitively. The freeze itself is left exactly as
#: lc-up and the ops screens set it: ``is_frozen`` and ``frozen_reason`` stay, the debt stays,
#: every staff screen and report still shows the account frozen for debt. Only the
#: "may this account use the site" checks read this (``users.permissions.is_frozen_for_access``).
#: Kept in the environment, not the database, so no screen can grant it by mistake.
FREEZE_ACCESS_EXEMPT_EMAILS = frozenset(
    e.strip().lower()
    for e in os.getenv('FREEZE_ACCESS_EXEMPT_EMAILS', '').split(',')
    if e.strip()
)

# ─── The test copy (/var/www/satapp-staging) ──────────────────────────────────
# The toolbox (/ops/toolbox, /api/staging/) and the capture of every outgoing SMS, Telegram message, e-mail and
# push exist only where BOTH hold: STAGING_TOOLBOX is true AND the database in use is STAGING_DB_NAME
# (``staging.guard.toolbox_on``). Prod sets neither, so it behaves exactly as before.
STAGING_TOOLBOX = _env_bool('STAGING_TOOLBOX', default_when_unset=False)
STAGING_DB_NAME = os.getenv('STAGING_DB_NAME', 'mastersat_staging')
# Where the time machine (deploy/staging/stg_timemachine.py, root) and the toolbox meet: requests/, state.json, clock.
STAGING_TM_DIR = os.getenv('STAGING_TM_DIR', '/var/www/satapp-staging/shared/timemachine')


# access.services — fail loud in dev (override with env in CI/prod)
LMS_AUTHZ_RAISE_ON_MISSING_SUBJECT = _env_bool(
    'LMS_AUTHZ_RAISE_ON_MISSING_SUBJECT', default_when_unset=DEBUG
)
LMS_AUTHZ_CONSISTENCY_CHECKS = _env_bool(
    'LMS_AUTHZ_CONSISTENCY_CHECKS', default_when_unset=DEBUG
)
LMS_AUTHZ_RAISE_ON_CONSISTENCY_DRIFT = _env_bool(
    'LMS_AUTHZ_RAISE_ON_CONSISTENCY_DRIFT', default_when_unset=DEBUG
)
# Log role/subject and queryset counts around test-library filters (set True to debug prod issues).
LMS_AUTHZ_DEBUG_FILTERS = _env_bool('LMS_AUTHZ_DEBUG_FILTERS', default_when_unset=False)

# Centralized access engine (Phase 2) rollout flags — all default OFF so the new
# engine is inert in production until explicitly enabled. See docs/access-redesign/.
ACCESS_ENGINE_DUAL_WRITE = _env_bool('ACCESS_ENGINE_DUAL_WRITE', default_when_unset=False)
ACCESS_ENGINE_READ = _env_bool('ACCESS_ENGINE_READ', default_when_unset=False)
ACCESS_ENGINE_SHADOW_READ = _env_bool('ACCESS_ENGINE_SHADOW_READ', default_when_unset=False)

ALLOWED_HOSTS = os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')
GOOGLE_CLIENT_ID = os.getenv('GOOGLE_CLIENT_ID', '')
# Telegram bot HTTP API token (used for getMe to discover bot username, and as the default OIDC client_id source).
TELEGRAM_BOT_TOKEN = os.getenv('TELEGRAM_BOT_TOKEN', '')
# Optional: bot username without @. If empty, the API may call Telegram getMe once (cached) to discover it.
TELEGRAM_BOT_USERNAME = os.getenv('TELEGRAM_BOT_USERNAME', '').strip().lstrip('@')
# Telegram OIDC (https://core.telegram.org/bots/telegram-login) confidential-client credentials.
# client_id is the bot id (digits before ":" in TELEGRAM_BOT_TOKEN) unless overridden.
TELEGRAM_OIDC_CLIENT_ID = os.getenv('TELEGRAM_OIDC_CLIENT_ID', '').strip()
TELEGRAM_OIDC_CLIENT_SECRET = os.getenv('TELEGRAM_OIDC_CLIENT_SECRET', '').strip()
# Absolute https URL registered with Telegram OIDC as redirect_uri.
TELEGRAM_OIDC_REDIRECT_URI = os.getenv(
    'TELEGRAM_OIDC_REDIRECT_URI',
    'https://mastersat.uz/api/users/telegram/callback/',
).strip()
# Synthetic email domain for users without email (must stay unique per Telegram user id).
TELEGRAM_SYNTHETIC_EMAIL_DOMAIN = os.getenv(
    'TELEGRAM_SYNTHETIC_EMAIL_DOMAIN',
    'telegram.mastersat.local',
)

# ─── Email (Mailgun SMTP) ─────────────────────────────────────────────────────
# Verified from the production host: of the SMTP ports only 587 is reachable (25 and
# 465 are blocked outbound), so submission + STARTTLS is the transport. api.mailgun.net
# on 443 is also open, which is the fallback if 587 is ever closed.
# EMAIL_TIMEOUT is not optional: delivery happens inside the request, and without it a
# hung SMTP connection holds a worker until the OS gives up.
EMAIL_BACKEND = os.getenv('EMAIL_BACKEND', 'django.core.mail.backends.smtp.EmailBackend')
EMAIL_HOST = os.getenv('EMAIL_HOST', 'smtp.mailgun.org')
EMAIL_PORT = int(os.getenv('EMAIL_PORT', '587'))
EMAIL_USE_TLS = _env_bool('EMAIL_USE_TLS', default_when_unset=True)
EMAIL_HOST_USER = os.getenv('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD = os.getenv('EMAIL_HOST_PASSWORD', '')
EMAIL_TIMEOUT = int(os.getenv('EMAIL_TIMEOUT', '10'))
# From an address on the ROOT domain, not the mg. sending subdomain: DMARC alignment is
# relaxed (root _dmarc has no adkim=s), and Mailgun's DKIM signature carries
# d=mg.mastersat.uz, which shares the organizational domain — so this aligns and passes.
# Nothing receives mail at this address: mastersat.uz has no working MX, and students
# are not meant to reply. Every template says so explicitly.
DEFAULT_FROM_EMAIL = os.getenv('DEFAULT_FROM_EMAIL', 'MasterSAT <support@mastersat.uz>')

# Absolute origin every link and image in an email is built against. A mail client has
# no page origin to resolve "/static/..." against, so this cannot be left relative or
# the logo breaks in every inbox. See core/mail.py.
EMAIL_SITE_URL = os.getenv('EMAIL_SITE_URL', 'https://mastersat.uz')

# Mailgun lets this domain send ~26 recipients per 30 s and answers 421 past that. Bulk
# senders (core/mail_delivery.py) leave this gap between messages in each process — 24 per
# 30 s — and retry a 421 up to EMAIL_SEND_MAX_ATTEMPTS times after the wait Mailgun names.
# The gap is forced to 0 under tests below, so no suite sleeps.
EMAIL_SEND_INTERVAL_SECONDS = float(os.getenv('EMAIL_SEND_INTERVAL_SECONDS', '1.25'))
EMAIL_SEND_MAX_ATTEMPTS = int(os.getenv('EMAIL_SEND_MAX_ATTEMPTS', '5'))

# Where the ops console lives. The QR on an event ticket points here, because `host_guard`
# only allows the ops pages' API calls on the admin host — a QR aimed at the apex opens a
# page that 403s the moment it loads. Set per environment; the default is production's.
OPS_SITE_URL = os.getenv('OPS_SITE_URL', 'https://admin.mastersat.uz')

# Django ALWAYS supplies EMAIL_BACKEND (smtp), EMAIL_HOST ("localhost"), EMAIL_PORT (25)
# and DEFAULT_FROM_EMAIL ("webmaster@localhost") defaults, so their presence proves
# nothing about whether mail can actually be delivered — checking for them is how you
# end up opening an SMTP connection to a host with no MTA on every request. Sending is
# opt-in and stays off until the Mailgun domain is verified.
EMAIL_SENDING_ENABLED = _env_bool('EMAIL_SENDING_ENABLED', default_when_unset=False)


def _email_settings_for(staging_toolbox: bool, backend: str, sending: bool) -> tuple[str, bool]:
    """The test copy captures every e-mail, as it does every SMS, Telegram message and push: the capture backend, and
    sending on so each mail reaches it. ``staging.mail`` still captures only on the copy's own database and sends
    nothing anywhere else. Off the copy, as configured above."""
    if staging_toolbox:
        return 'staging.mail.CaptureEmailBackend', True
    return backend, sending


EMAIL_BACKEND, EMAIL_SENDING_ENABLED = _email_settings_for(STAGING_TOOLBOX, EMAIL_BACKEND, EMAIL_SENDING_ENABLED)

# Email address claim: when someone proves control of an address that another account
# holds UNVERIFIED, the address moves to them and the other account is left with NULL.
# An unverified address is an unproven claim, so it belongs to whoever can show they
# read the mailbox. The losing account keeps every result and signs in with its username
# instead, and is told so by mail at the address being taken.
# users.email_verification still refuses the release for a VERIFIED address, for staff
# accounts, and for an account with no username — that last one would otherwise be left
# with no way in at all, since this codebase has no password-reset flow.
EMAIL_TRANSFER_ENABLED = _env_bool('EMAIL_TRANSFER_ENABLED', default_when_unset=True)

# Question error-report bot (separate, dedicated bot; NOT the login/OIDC bot).
# Students report a bad question -> stored + pushed to this bot, which forwards to a
# staff group and to everyone who pressed /start (see question_reports app).
QUESTION_REPORT_TELEGRAM_BOT_TOKEN = os.getenv('QUESTION_REPORT_TELEGRAM_BOT_TOKEN', '').strip()
# Fixed staff group/channel chat id (optional; subscribers via /start also receive reports).
QUESTION_REPORT_TELEGRAM_CHAT_ID = os.getenv('QUESTION_REPORT_TELEGRAM_CHAT_ID', '').strip()
# Forum topic (message_thread_id) inside that group to post reports into (optional).
QUESTION_REPORT_TELEGRAM_TOPIC_ID = os.getenv('QUESTION_REPORT_TELEGRAM_TOPIC_ID', '').strip()
# Shared secret echoed by Telegram as X-Telegram-Bot-Api-Secret-Token on the inbound webhook.
QUESTION_REPORT_TELEGRAM_WEBHOOK_SECRET = os.getenv('QUESTION_REPORT_TELEGRAM_WEBHOOK_SECRET', '').strip()

# ── Class Telegram groups (classes.telegram_group) ───────────────────────────
# The bot that administers the per-class Telegram groups. Blank means "use
# TELEGRAM_BOT_TOKEN" — the same bot students already link their account through, which is
# the deployment that needs no new secret. Set this only when that bot's single webhook slot
# is already spoken for and a second bot is required.
CLASSROOM_TELEGRAM_BOT_TOKEN = os.getenv('CLASSROOM_TELEGRAM_BOT_TOKEN', '').strip()
# Telegram echoes this back in the X-Telegram-Bot-Api-Secret-Token header. The webhook fails
# closed without it: an unauthenticated update stream would let anyone forge a join.
CLASSROOM_TELEGRAM_WEBHOOK_SECRET = os.getenv('CLASSROOM_TELEGRAM_WEBHOOK_SECRET', '').strip()
# How long a single-use invite stays usable. The link IS the credential.
CLASSROOM_TELEGRAM_INVITE_TTL_MINUTES = int(os.getenv('CLASSROOM_TELEGRAM_INVITE_TTL_MINUTES', '30'))
# Classrooms per sweep. A cap, not a target: the sweep is polite to the Bot API and a school
# with hundreds of groups should spread the work over several runs rather than one long one.
CLASSROOM_TELEGRAM_AUDIT_BATCH = int(os.getenv('CLASSROOM_TELEGRAM_AUDIT_BATCH', '60'))
# The class bot's own sign-in (login + password in the chat) and its groups menu (plan
# 2026-10-16). Off: the bot keeps its old /start reply and the class page keeps the join dialog.
CLASSROOM_TELEGRAM_BOT_LOGIN_ENABLED = os.getenv('CLASSROOM_TELEGRAM_BOT_LOGIN_ENABLED', 'False').lower() == 'true'
# From when lc-up payments are announced in the bot (ISO date-time, e.g.
# 2026-10-20T00:00:00+05:00). Empty = off. Only payments lc-up created after this moment are
# announced, so switching it on never replays the history.
CLASSROOM_TELEGRAM_PAYMENT_MESSAGES_FROM = os.getenv('CLASSROOM_TELEGRAM_PAYMENT_MESSAGES_FROM', '').strip()
# Posts the class bot makes into the class Telegram groups: event announcements, the evening-
# before reminder, and the posts written in /ops/telegram-posts (plan 2026-10-17). Off: nothing
# is sent and publishing an event creates no posts.
TELEGRAM_GROUP_POSTS_ENABLED = os.getenv('TELEGRAM_GROUP_POSTS_ENABLED', 'False').lower() == 'true'
# Optional passcode to gate /start (empty = anyone who messages the bot can subscribe).
QUESTION_REPORT_BOT_JOIN_CODE = os.getenv('QUESTION_REPORT_BOT_JOIN_CODE', '').strip()


# ─── Application Definition ───────────────────────────────────────────────────

INSTALLED_APPS = [
    'jazzmin',
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    # Third party
    'rest_framework',
    'drf_spectacular',
    'corsheaders',

    # Local apps
    'access',
    'users',
    'exams',
    'classes',
    'realtime',
    'vocabulary',
    'assessments.apps.AssessmentsConfig',
    'questionbank.apps.QuestionBankConfig',
    'midterms.apps.MidtermsConfig',
    'mocks.apps.MocksConfig',
    'livequiz.apps.LiveQuizConfig',
    'question_reports.apps.QuestionReportsConfig',
    'journals.apps.JournalsConfig',
    'rewards.apps.RewardsConfig',
    'surveys.apps.SurveysConfig',
    'shop.apps.ShopConfig',
    'stories.apps.StoriesConfig',
    'events.apps.EventsConfig',
    'telegram_posts.apps.TelegramPostsConfig',
    'notifications.apps.NotificationsConfig',
    'annotations.apps.AnnotationsConfig',
    'mobile.apps.MobileConfig',
    'desktop.apps.DesktopConfig',
    'lcup.apps.LcupConfig',
    'billing.apps.BillingConfig',
    'reports.apps.ReportsConfig',
    'catalog.apps.CatalogConfig',
    'office.apps.OfficeConfig',
    'sms.apps.SmsConfig',
    'daily_questions.apps.DailyQuestionsConfig',
    # Always installed, so its two tables exist (empty) on prod; it acts only on the test copy (STAGING_* above).
    'staging.apps.StagingConfig',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',  # Serve static files efficiently
    # Trace id + request timing (safe in prod).
    'core.tracing.RequestTraceMiddleware',
    'core.tracing.RequestTimingMiddleware',
    # Canary bucketing (for edge routing).
    'core.canary.CanarySamplingMiddleware',
    # Security headers (CSP report-only by default).
    'config.security_headers.CSPMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.common.CommonMiddleware',
    # Detect legacy per-subdomain csrftoken/JWT cookies left over from a DEBUG=True period.
    # Listed BEFORE CsrfViewMiddleware so it runs LAST in the response phase — Django CSRF
    # middleware first writes its csrftoken Set-Cookie with Domain=.mastersat.uz, then this
    # middleware overrides it with a no-Domain deletion only when a duplicate was detected.
    'core.cookie_cleanup.LegacyCookieCleanupMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    # Refuse iOS builds older than the release policy's minimum (426), BEFORE the CSRF check so
    # an old build's POST is told "update" rather than "Bad origin". Only requests declaring an
    # app build are judged; /api/mobile/ is never refused. See mobile/middleware.py.
    'mobile.middleware.NativeClientVersionGateMiddleware',
    # Enforce CSRF for cookie-authenticated API requests (DRF APIViews are CSRF-exempt by default).
    'config.csrf_api.APICSRFEnforceMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    # Publishes request.user for signal receivers that have no request in scope —
    # the roster audit is the first consumer. MUST stay after AuthenticationMiddleware
    # or every change is recorded as a system change. See core/actor.py.
    'core.actor.CurrentActorMiddleware',
    # Populate JWT user before host-based API guards (DRF auth runs later per-view).
    'access.middleware.JWTUserMiddleware',
    'config.auth_correlation_middleware.AuthCorrelationMiddleware',
    'access.middleware.StaffSubjectRequiredMiddleware',
    'access.host_guard.SubdomainAPIGuardMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'

# ─── ASGI / WebSockets ─────────────────────────────────────────────────────────
# Gunicorn keeps serving every HTTP request from config.wsgi. This entrypoint is used ONLY
# by the separate uvicorn process that terminates /ws/ (deploy/ecosystem.config.js:
# sat-livequiz). The separation is the point: a socket in the gunicorn process would park
# one of its three sync workers, which is exactly how the SSE endpoint took the site down.
ASGI_APPLICATION = 'config.asgi.application'

# Live Quiz. Off unless explicitly switched on, and only the literal "true" counts — the
# same idiom as the REALTIME_* flags, so a stray "1" does not quietly enable it.
LIVE_QUIZ_ENABLED = os.getenv("LIVE_QUIZ_ENABLED", "False").lower() == "true"

# Windows exam app (desktop/). While on, a midterm can only be STARTED from the app's
# locked-down window, and a sitting the app has opened answers only to that window — Chrome or a
# second laptop gets a 403 instead of the questions. Students with a browser exemption are
# outside it. Off is the rollback lever: it releases every sitting at once. Same "only the
# literal true" idiom as the flag above.
MIDTERM_DESKTOP_REQUIRED = os.getenv("MIDTERM_DESKTOP_REQUIRED", "False").lower() == "true"
# The keys app builds sign their lockdown proof with: "key_id:hexsecret,key_id2:hexsecret".
# Every key still listed is accepted, so a release that rotates the key keeps older builds
# working until the old key is removed here. See desktop/proof.py.
from desktop.proof import parse_keys as _parse_desktop_keys  # noqa: E402

DESKTOP_PROOF_KEYS = _parse_desktop_keys(os.getenv("DESKTOP_PROOF_KEYS", ""))

# The native Windows app's own API, /api/desktop/v1/ (desktop/v1/). Off by default: every v1
# path answers 503 {"code": "desktop_v1_disabled"} until it is switched on, and switching it
# off again is the kill switch — the app keeps its answers on the laptop and retries, because a
# 5xx is "try later" to its outbox. Nothing outside v1 reads this. Literal "true" only.
DESKTOP_V1_ENABLED = os.getenv("DESKTOP_V1_ENABLED", "False").lower() == "true"

# lc-up, the centre's CRM (backend/lcup): groups, members and accounts follow it. Off by default —
# with it off nothing calls lc-up, the claim sign-in backend refuses everyone and the roster
# guards do not apply. Literal "true" only, like DESKTOP_V1_ENABLED.
LCUP_ENABLED = os.getenv("LCUP_ENABLED", "False").lower() == "true"
LCUP_BASE_URL = os.getenv("LCUP_BASE_URL", "https://master-sat.lc-up.com").strip()
LCUP_DOMAIN = os.getenv("LCUP_DOMAIN", "").strip()
LCUP_MOBILE = os.getenv("LCUP_MOBILE", "").strip()
LCUP_PASSWORD = os.getenv("LCUP_PASSWORD", "")
# Attendance (docs/superpowers/plans/2026-10-14-lcup-attendance.md). PULL: closed registers of paired
# classes take lc-up's marks and become read-only here. PUSH: what lc-up lacks is sent to lc-up —
# which charges the day's fee and messages parents — but never for a day before PUSH_FROM.
LCUP_ATTENDANCE_PULL_ENABLED = os.getenv("LCUP_ATTENDANCE_PULL_ENABLED", "False").lower() == "true"
LCUP_ATTENDANCE_PUSH_ENABLED = os.getenv("LCUP_ATTENDANCE_PUSH_ENABLED", "False").lower() == "true"
LCUP_ATTENDANCE_PUSH_FROM = os.getenv("LCUP_ATTENDANCE_PUSH_FROM", "").strip()
# Finance (docs/superpowers/plans/2026-10-14-lcup-finance.md): from DAY of each month a student whose
# lc-up balance is below zero is frozen; paying lifts it. Off by default; off lets go every student it froze.
LCUP_DEBT_FREEZE_ENABLED = os.getenv("LCUP_DEBT_FREEZE_ENABLED", "False").lower() == "true"
LCUP_DEBT_FREEZE_DAY = int(os.getenv("LCUP_DEBT_FREEZE_DAY", "6") or 6)
# Follow-ups (docs/superpowers/plans/2026-10-20-attendance-followups.md): as a paired class's lesson ends, its
# teachers get one notification — absent without a reason, the free trial used, lc-up members missing from the
# list. Off by default; literal "true" only. The free trial is this many lessons (the owner: one).
LCUP_ATTENDANCE_CHECKS_ENABLED = os.getenv("LCUP_ATTENDANCE_CHECKS_ENABLED", "False").lower() == "true"
LCUP_FREE_TRIAL_LESSONS = int(os.getenv("LCUP_FREE_TRIAL_LESSONS", "1") or 1)
# A linked learner's name and phone follow lc-up on every sync and are not edited here (lcup.profiles;
# owner, 2026-10-28: "To'liq lc-up bo'yicha"). Off by default; literal "true" only.
LCUP_PROFILE_SYNC_ENABLED = os.getenv("LCUP_PROFILE_SYNC_ENABLED", "False").lower() == "true"
# The archive (backend/lcup/archive.py; owner, 2026-10-30: the centre is leaving lc-up, so everything its API
# gives goes into our database first): every night a read-only copy of every lc-up record, with history.
# Attendance and payments from SINCE. Off by default; literal "true" only.
LCUP_ARCHIVE_ENABLED = os.getenv("LCUP_ARCHIVE_ENABLED", "False").lower() == "true"
LCUP_ARCHIVE_SINCE = os.getenv("LCUP_ARCHIVE_SINCE", "2025-01-01").strip()
# The money ledger beside lc-up (backend/billing; owner, 2026-11-04, the centre is leaving lc-up): it follows
# lc-up and is compared with it each day. Off by default; literal "true" only.
BILLING_SHADOW_ENABLED = os.getenv("BILLING_SHADOW_ENABLED", "False").lower() == "true"
# Admins enter payments in the Ledger tab: for the cutover, and never while BILLING_SHADOW_ENABLED is on (a payment
# entered here and in lc-up would count twice). Off by default; literal "true" only.
BILLING_PAYMENTS_OPEN = os.getenv("BILLING_PAYMENTS_OPEN", "False").lower() == "true"
# How the ledger charges (owner, 2026-11-22): "month" = the group price on each 1st (lc-up's rule); "lesson" = a
# new student's first month in full, then each lesson from a balance topped up in advance, frozen below zero
# (billing.lessons). Anything but the literal "lesson" is "month".
BILLING_MODE = os.getenv("BILLING_MODE", "month").strip().lower()
# One lesson = the seat's monthly price ÷ this, to the nearest 500 so'm (owner, 2026-11-22: 500,000 → 38,500).
BILLING_LESSONS_PER_MONTH = int(os.getenv("BILLING_LESSONS_PER_MONTH", "13"))
BILLING_MIN_TOPUP = int(os.getenv("BILLING_MIN_TOPUP", "160000"))

# SMS through eskiz.uz (backend/sms, docs/superpowers/plans/2026-10-18-eskiz-sms-debt-warnings.md): days
# 1..LCUP_DEBT_FREEZE_DAY-1 at 10:00, everyone the freeze would take gets one SMS on their lc-up phone.
# The eskiz account is shared with lc-up. Off by default; literal "true" only.
ESKIZ_BASE_URL = os.getenv("ESKIZ_BASE_URL", "https://notify.eskiz.uz/api").strip()
ESKIZ_EMAIL = os.getenv("ESKIZ_EMAIL", "").strip()
ESKIZ_SECRET_KEY = os.getenv("ESKIZ_SECRET_KEY", "")
ESKIZ_FROM = os.getenv("ESKIZ_FROM", "4546").strip()
SMS_DEBT_WARNINGS_ENABLED = os.getenv("SMS_DEBT_WARNINGS_ENABLED", "False").lower() == "true"
# "Balance low" and "frozen for debt" SMS to the parent (backend/sms.balance_warnings). Off by default; the panel's
# switch (/ops/sms → Balance) is a second one, and both need the ledger to be ours and billing per lesson.
SMS_BALANCE_WARNINGS_ENABLED = os.getenv('SMS_BALANCE_WARNINGS_ENABLED', 'False').lower() == 'true'
# The welcome SMS - the site, the login and the first password - after a new student's first payment
# (backend/sms.welcome). Off by default; the panel's switch (/ops/sms -> Avto SMS) is a second one.
SMS_WELCOME_ENABLED = os.getenv('SMS_WELCOME_ENABLED', 'False').lower() == 'true'
# What /ops/sms counts an estimate at: so'm per SMS part (measured 2026-10-18). The panel's costs only.
SMS_PRICE_PER_PART = int(os.getenv("SMS_PRICE_PER_PART", "170") or 170)

# Public vs learning-center learners (docs/superpowers/plans/2026-10-13-public-vs-centre-users.md).
# Off: sign-ups are "student" and the lc-up sync changes no role. On: sign-ups are "public_student"
# and the sync moves linked learners between the two roles (users.audience, lcup.audience).
PUBLIC_SPLIT_ENABLED = os.getenv("PUBLIC_SPLIT_ENABLED", "False").lower() == "true"
# Question of the Day (backend/daily_questions, owner 2026-10-30). Off: the card is hidden and the API
# deals nothing. The month's lists are still built on the 1st, so turning it on mid-month has questions.
DAILY_QUESTIONS_ENABLED = os.getenv("DAILY_QUESTIONS_ENABLED", "False").lower() == "true"
# Past papers ship BOTH modules in the open response (no network wait at the module boundary,
# fully offline sittings). Past papers are not adaptive and carry no answer key, so the only cost
# is that a determined student could pre-read module 2 of a practice paper. Off: module 2 comes
# back as {"questions": null, "deferred": true} and arrives with the module-1 submit instead.
# DESKTOP_PASTPAPER_M2_UPFRONT is the design document's name for the same switch.
DESKTOP_V1_SHIP_MODULE_2 = os.getenv(
    "DESKTOP_V1_SHIP_MODULE_2", os.getenv("DESKTOP_PASTPAPER_M2_UPFRONT", "True")
).lower() == "true"
# Lifetimes of the signed image URLs v1 hands out. Images are cached on the laptop by storage
# key, so a URL only has to live until it is fetched. Midterm URLs are short on purpose.
DESKTOP_MEDIA_URL_TTL_SECONDS = int(os.getenv("DESKTOP_MEDIA_URL_TTL_SECONDS", "21600"))
DESKTOP_MIDTERM_MEDIA_URL_TTL_SECONDS = int(os.getenv("DESKTOP_MIDTERM_MEDIA_URL_TTL_SECONDS", "900"))
# Where "Update" sends a Windows build when the console's Windows release policy has no URL.
DESKTOP_UPDATE_URL = os.getenv(
    "DESKTOP_UPDATE_URL", "https://mastersat.uz/downloads/desktop/MasterSAT-Setup.exe"
).strip()


# ─── Database ─────────────────────────────────────────────────────────────────
# Uses PostgreSQL in production (when DATABASE_URL is set), SQLite locally.

DATABASE_URL = os.getenv('DATABASE_URL', '')

# Local test safety: allow forcing SQLite even if DATABASE_URL points to Postgres
# (useful when psycopg isn't installed locally).
FORCE_SQLITE_FOR_TESTS = os.getenv("LMS_FORCE_SQLITE_FOR_TESTS", "").lower() in ("1", "true", "yes")
RUNNING_TESTS = any(a in ("test", "pytest") for a in sys.argv)
if RUNNING_TESTS and FORCE_SQLITE_FOR_TESTS:
    DATABASE_URL = ""
if RUNNING_TESTS:
    # The test runner swaps in locmem mail; there is no relay to pace for.
    EMAIL_SEND_INTERVAL_SECONDS = 0.0

if not DEBUG and not DATABASE_URL:
    raise ValueError("DATABASE_URL must be set in production")

if DATABASE_URL:
    import dj_database_url
    DATABASES = {
        'default': dj_database_url.config(
            default=DATABASE_URL,
            conn_max_age=600,
            ssl_require=os.getenv('DB_SSL', 'False').lower() == 'true',
        )
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
        }
    }


# Realtime + shared cache (throttles, homework metrics, alert dedupe): set in production.
REDIS_URL = os.getenv("REDIS_URL", "").strip()

# ─── Cache ─────────────────────────────────────────────────────────────────────
# Use Redis when REDIS_URL is set so throttles and homework counters are consistent across workers.
if REDIS_URL:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_URL,
        }
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "unique-snowflake",
        }
    }

# ─── Channel layer (Live Quiz WebSockets) ──────────────────────────────────────
# Redis in production, so every daphne process sees the same room and a student connected
# to one worker still receives a question opened on another.
#
# In-memory otherwise, so a developer and the test suite need no Redis at all. That layer
# does NOT reach across processes: never run more than one ASGI worker without REDIS_URL,
# or half the class will sit in a lobby that has already started.
if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {"hosts": [REDIS_URL]},
        }
    }
else:
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

# Production: fail fast if Redis is not configured (LocMem breaks cross-worker throttles and metrics).
CLASSROOM_ENFORCE_REDIS_CACHE = _env_bool(
    "CLASSROOM_ENFORCE_REDIS_CACHE",
    default_when_unset=(not DEBUG),
)
# Assessments: same contract — assignment throttles + abuse counters require shared Redis in prod.
ASSESSMENT_ENFORCE_REDIS_CACHE = _env_bool(
    "ASSESSMENT_ENFORCE_REDIS_CACHE",
    default_when_unset=(not DEBUG),
)
# Homework submit counters require a shared backend; disable only for single-process local dev.
CLASSROOM_METRICS_REQUIRE_SHARED_CACHE = _env_bool(
    "CLASSROOM_METRICS_REQUIRE_SHARED_CACHE",
    default_when_unset=(not DEBUG),
)
# Suppress duplicate CRITICAL webhook/email for the same fingerprint (seconds).
CLASSROOM_ALERT_COOLDOWN_SECONDS = int(os.getenv("CLASSROOM_ALERT_COOLDOWN_SECONDS", "900"))

# Dedupe windows (seconds): longer for low priority reduces write amplification for chatty traffic.
REALTIME_DEFAULT_DEDUPE_SECONDS = int(os.getenv("REALTIME_DEFAULT_DEDUPE_SECONDS", "2"))
REALTIME_LOW_PRIORITY_DEDUPE_SECONDS = int(os.getenv("REALTIME_LOW_PRIORITY_DEDUPE_SECONDS", "5"))
# 1.0 = persist all low-priority rows; <1.0 drops some low events before outbox (no durable replay for skipped).
REALTIME_LOW_PRIORITY_DB_SAMPLE_RATE = float(os.getenv("REALTIME_LOW_PRIORITY_DB_SAMPLE_RATE", "1.0"))
REALTIME_BULK_BATCH_SIZE = int(os.getenv("REALTIME_BULK_BATCH_SIZE", "500"))

# Backpressure (self-regulating realtime) — safe defaults, tune per environment.
REALTIME_BACKPRESSURE_ENABLED = os.getenv("REALTIME_BACKPRESSURE_ENABLED", "True").lower() == "true"
REALTIME_BP_MIN_LOW_SAMPLE_RATE = float(os.getenv("REALTIME_BP_MIN_LOW_SAMPLE_RATE", "0.05"))
REALTIME_BP_MAX_LOW_DEDUPE_SECONDS = int(os.getenv("REALTIME_BP_MAX_LOW_DEDUPE_SECONDS", "20"))
REALTIME_BP_DROP_LOW_AT_CRITICAL = os.getenv("REALTIME_BP_DROP_LOW_AT_CRITICAL", "True").lower() == "true"
REALTIME_BP_DROP_MEDIUM_AT_CRITICAL = os.getenv("REALTIME_BP_DROP_MEDIUM_AT_CRITICAL", "False").lower() == "true"

# Pressure thresholds.
REALTIME_BP_PERSISTED_PER_S_ELEVATED = float(os.getenv("REALTIME_BP_PERSISTED_PER_S_ELEVATED", "80"))
REALTIME_BP_PERSISTED_PER_S_HIGH = float(os.getenv("REALTIME_BP_PERSISTED_PER_S_HIGH", "160"))
REALTIME_BP_PERSISTED_PER_S_CRITICAL = float(os.getenv("REALTIME_BP_PERSISTED_PER_S_CRITICAL", "260"))

REALTIME_BP_LATENCY_MS_ELEVATED = float(os.getenv("REALTIME_BP_LATENCY_MS_ELEVATED", "250"))
REALTIME_BP_LATENCY_MS_HIGH = float(os.getenv("REALTIME_BP_LATENCY_MS_HIGH", "600"))
REALTIME_BP_LATENCY_MS_CRITICAL = float(os.getenv("REALTIME_BP_LATENCY_MS_CRITICAL", "1200"))

REALTIME_BP_RESYNC_PER_S_ELEVATED = float(os.getenv("REALTIME_BP_RESYNC_PER_S_ELEVATED", "0.2"))
REALTIME_BP_RESYNC_PER_S_HIGH = float(os.getenv("REALTIME_BP_RESYNC_PER_S_HIGH", "0.6"))
REALTIME_BP_RESYNC_PER_S_CRITICAL = float(os.getenv("REALTIME_BP_RESYNC_PER_S_CRITICAL", "1.2"))

REALTIME_BP_REDIS_FAIL_RATIO_ELEVATED = float(os.getenv("REALTIME_BP_REDIS_FAIL_RATIO_ELEVATED", "0.02"))
REALTIME_BP_REDIS_FAIL_RATIO_HIGH = float(os.getenv("REALTIME_BP_REDIS_FAIL_RATIO_HIGH", "0.05"))
REALTIME_BP_REDIS_FAIL_RATIO_CRITICAL = float(os.getenv("REALTIME_BP_REDIS_FAIL_RATIO_CRITICAL", "0.12"))

# Alert thresholds (used by realtime.alerts + Prometheus scrape hooks; tune per environment).
REALTIME_ALERT_MAX_RESYNC_RATIO = float(os.getenv("REALTIME_ALERT_MAX_RESYNC_RATIO", "0.12"))
REALTIME_ALERT_MIN_RESYNC_EVENTS = int(os.getenv("REALTIME_ALERT_MIN_RESYNC_EVENTS", "5"))
REALTIME_ALERT_MAX_DEDUPE_SUPPRESSION_RATIO = float(os.getenv("REALTIME_ALERT_MAX_DEDUPE_SUPPRESSION_RATIO", "0.85"))
REALTIME_ALERT_MIN_DEDUPE_EVENTS = int(os.getenv("REALTIME_ALERT_MIN_DEDUPE_EVENTS", "50"))
REALTIME_ALERT_MAX_REDIS_FAILURE_RATIO = float(os.getenv("REALTIME_ALERT_MAX_REDIS_FAILURE_RATIO", "0.05"))
REALTIME_ALERT_MIN_REDIS_FAILURES = int(os.getenv("REALTIME_ALERT_MIN_REDIS_FAILURES", "3"))

# Optional: expose emit→receive traces in logs when True or DEBUG.
REALTIME_DEBUG_TRACE = os.getenv("REALTIME_DEBUG_TRACE", "False").lower() == "true"

# SSE: DB replay polling interval per connection (seconds).
REALTIME_SSE_DB_POLL_EVERY_S = float(os.getenv("REALTIME_SSE_DB_POLL_EVERY_S", "0.8"))

# SSE: max lifetime of a single stream before the server ends it cleanly and the
# browser's EventSource reconnects (seconds). MUST stay well below the gunicorn
# worker --timeout (120s): a sync worker stays inside the streaming generator for
# the whole connection, so if the stream outlives the timeout the arbiter kills
# the worker (logged as a 500) and recycles it. Ending well before that yields a
# clean 200 + graceful reconnect, and bounds how long each sync worker is tied up.
# No events are lost: they are persisted and re-fetched via last_id on reconnect.
REALTIME_SSE_MAX_STREAM_S = float(os.getenv("REALTIME_SSE_MAX_STREAM_S", "25"))

# SSE: whether GET /api/realtime/events/ streams at all. Off unless a deployment opts in with
# REALTIME_SSE_ENABLED=true; off, the view answers 204 No Content at once (the view says why 204).
# Each stream holds a sync worker for up to REALTIME_SSE_MAX_STREAM_S and production runs three,
# so any logged-in user with three tabs, or a loop, could stop the site answering for everyone:
# the 2026-08-23 freeze. deploy/nginx.conf caps the endpoint at one request at a time: turned on
# with sync workers, it holds at most one of them and serves one stream at a time. Serve it from
# async workers, and raise that cap, before relying on it.
REALTIME_SSE_ENABLED = os.getenv("REALTIME_SSE_ENABLED", "False").lower() == "true"

# ─── Celery (optional in dev; required for scale) ─────────────────────────────
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", "")
CELERY_RESULT_BACKEND = os.getenv("CELERY_RESULT_BACKEND", "")
CELERY_TASK_ALWAYS_EAGER = os.getenv("CELERY_TASK_ALWAYS_EAGER", "False").lower() == "true"
CELERY_TASK_EAGER_PROPAGATES = True
# Nothing reads a task's result, and asking for one is what hung beat. The Redis result backend
# subscribes every SENDING process (beat, gunicorn) to a pub/sub channel per task unless the
# result is ignored. redis-py 6.2.0's PubSub re-enters its own non-reentrant lock when it
# reconnects (redis/redis-py#3640). So each apt-driven redis-server restart deadlocked beat, 4
# times since August and for up to 46 h, and deadlocked gunicorn workers until the 120 s timeout
# killed them. Ignored, no sender ever opens that PubSub. Applies to `.delay()`/`apply_async`
# only: `app.send_task` never reads it, and beat falls back to `send_task` for a scheduled task
# missing from its registry. config/tests_celery_results.py pins both paths.
CELERY_TASK_IGNORE_RESULT = True

# Exams: when Celery broker is not configured (local/dev), score inline so attempts can complete.
EXAMS_SCORE_INLINE_IF_NO_CELERY = _env_bool("EXAMS_SCORE_INLINE_IF_NO_CELERY", default_when_unset=DEBUG)
# Stored idempotency responses: floor TTL (seconds). Actual TTL also considers summed module time limits + slack.
EXAM_ATTEMPT_IDEMPOTENCY_TTL_SECONDS = int(os.getenv("EXAM_ATTEMPT_IDEMPOTENCY_TTL_SECONDS", str(24 * 60 * 60)))
# Persist ``AttemptEngineAudit`` rows for exam state transitions (debugging / forensic replay).
EXAM_ENGINE_AUDIT_DB = _env_bool("EXAM_ENGINE_AUDIT_DB", default_when_unset=True)
# Exam ``Question.order`` is dense (0..n-1) under a per-module lock — see ``exams.question_ordering``.
# If True, ``post_delete`` on questions compacts the module (O(n); default off).
EXAM_QUESTION_COMPACT_ON_DELETE = _env_bool("EXAM_QUESTION_COMPACT_ON_DELETE", default_when_unset=False)

# Deadlock / serialization retries for classroom submission transactions.
CLASSROOM_DB_DEADLOCK_MAX_ATTEMPTS = int(os.getenv("CLASSROOM_DB_DEADLOCK_MAX_ATTEMPTS", "4"))
# Log CRITICAL when a StaleStorageBlob row fails this many times in a row.
CLASSROOM_STALE_STORAGE_ALERT_AFTER = int(os.getenv("CLASSROOM_STALE_STORAGE_ALERT_AFTER", "8"))

# Celery Beat (optional): stale homework file cleanup. Requires celery-beat and broker.
CELERY_BEAT_SCHEDULE = {
    # Journal homework goes out by itself as each lesson ends (Foundation groups an admin
    # switched on). Idempotent and catches up, so a missed run only delays a release.
    "journals-auto-release-homework": {
        "task": "journals.tasks.auto_release_homework",
        "schedule": crontab(minute="*/5"),
    },
    "cleanup-stale-homework-storage": {
        "task": "classes.tasks.cleanup_stale_homework_storage",
        "schedule": crontab(minute="*/15"),
    },
    "prune-homework-staged-uploads": {
        "task": "classes.tasks.prune_homework_staged_uploads",
        "schedule": crontab(hour=3, minute=15),
    },
    "assessments-abandon-inactive-attempts": {
        "task": "assessments.tasks.abandon_inactive_attempts",
        "schedule": crontab(minute="*/10"),
    },
    "assessments-prune-audit-events": {
        "task": "assessments.tasks.prune_assessment_audit_events",
        "schedule": crontab(hour=4, minute=10),
    },
    "assessments-dispatch-pending-grading": {
        "task": "assessments.tasks.dispatch_pending_grading",
        "schedule": crontab(minute="*/1"),
    },
    "assessments-alert-on-slo": {
        "task": "assessments.tasks.alert_on_assessment_slo",
        "schedule": crontab(minute="*/5"),
    },
    "assessments-homework-abuse-db": {
        "task": "assessments.tasks.alert_homework_assignment_abuse_db",
        "schedule": crontab(minute="*/5"),
    },
    "assessments-prune-security-alerts": {
        "task": "assessments.tasks.prune_security_alerts",
        "schedule": crontab(hour=4, minute=40),
    },
    # The classroom leaderboards. Nothing computed them before this entry existed — the only
    # writer was a POST endpoint with no button wired to it, so every board read "No rankings
    # yet" permanently. 20 minutes keeps a pastpaper or quiz visible on the board within the
    # same lesson without hammering the DB.
    "classroom-recompute-rankings": {
        "task": "classes.tasks.recompute_classroom_rankings",
        "schedule": crontab(minute="*/20"),
    },
    # Homework points now settle at the deadline: a bundle short of 100% writes nothing until
    # its due date passes, so this sweep is the ONLY thing that ever pays it. Every 10 minutes,
    # not hourly — the deadline is what the student was told, and up to an hour's lag is not
    # "at the deadline". Re-runs are free (recompute_bundle upserts and writes nothing when the
    # percentage is unchanged), so the extra passes cost queries, not correctness.
    "rewards-settle-due-homework": {
        "task": "rewards.tasks.settle_due_homework",
        "schedule": crontab(minute="*/10"),
    },
    # The day-before reminder for an event. Every 10 minutes, so the message lands within ten
    # minutes of the 24-hour mark; the sweep claims `reminder_sent_at` before it sends, so a
    # re-run costs queries rather than a second message. Nothing else raises this: a day
    # passing is not something anybody does.
    "events-send-due-reminders": {
        "task": "events.send_due_event_reminders",
        "schedule": crontab(minute="*/10"),
    },
    # Telegram group posts (plan 2026-10-17): whatever is due, every minute. A no-op while
    # TELEGRAM_GROUP_POSTS_ENABLED is off.
    "telegram-posts-sweep": {
        "task": "telegram_posts.sweep",
        "schedule": crontab(),
    },
    # Full mocks never pause, so an attempt whose student closed the tab mid-module sits
    # ACTIVE with a dead clock forever — never scored, and blocking that student from ever
    # starting the mock again (uniq_active_mock_attempt_per_student). The reaper existed
    # from day one but nothing was scheduled to call it.
    "mocks-sweep-attempts": {
        "task": "mocks.tasks.sweep_mock_attempts_task",
        "schedule": crontab(minute="*/20"),
    },
    # HOMEWORK_DUE_SOON had a constant, a category and a push entry from day one, and no
    # producer at all — a deadline is newsworthy because time passed, not because anybody did
    # anything, so nothing could ever have hooked it. This sweep is the only thing that raises
    # it. Every 30 minutes rather than hourly: homework is routinely published a few hours
    # before it is due, and a reminder that arrives after the deadline is worse than none.
    # Re-runs are free — the task reads back the dedupe keys it has already written and tells
    # each student about each assignment exactly once.
    "notifications-homework-due-soon": {
        "task": "notifications.notify_homework_due_soon",
        "schedule": crontab(minute="*/30"),
    },
    # Push subscriptions the browser has thrown away (404/410 from the push service) are
    # stamped `failed_at` and kept for a while so "why did my phone stop buzzing?" stays
    # answerable. "For a while" was the intent; the reaper existed from day one with nothing
    # scheduled to call it, so in practice the dead rows were kept forever and the table only
    # ever grew — one row per browser any student has ever cleared their data on.
    "notifications-prune-push-subscriptions": {
        "task": "notifications.prune_push_subscriptions",
        "schedule": crontab(hour=4, minute=25),
    },
    # iOS crash and error reports older than 90 days (mobile/tasks.py).
    "mobile-prune-diagnostics": {
        "task": "mobile.prune_diagnostics",
        "schedule": crontab(hour=4, minute=35),
    },
    # Reconcile every class Telegram group with the site. The webhook is the fast path and
    # handles the ordinary join and leave; this is what catches everything the webhook could
    # not tell us — an update dropped while the app was deploying, a student frozen while the
    # worker was down, somebody removed from a class by hand. Half-hourly because the thing
    # being enforced (a frozen account is out of the group) is measured in minutes, not days.
    "classroom-telegram-audit": {
        "task": "classes.tasks.audit_classroom_telegram_groups",
        "schedule": crontab(minute="*/30"),
    },
    # Today's attendance register, already there when the lesson starts. `ensure_sessions`
    # has existed since attendance shipped and its management command says "run it from
    # cron" — nothing ever did, so the register was created by a teacher opening the
    # Attendance tab. Attendance is the most-used thing in this panel; it should be waiting.
    #
    # Every ten minutes, all day — NOT once in the early morning, which is the obvious slot
    # and the wrong one. A register opens when its lesson STARTS, never before (a register
    # for a room that is still empty invites a teacher to guess — see attendance_auto), so a
    # 05:00 Asia/Tashkent run would find nothing due for a 14:00 lesson and open nothing at
    # all. Ten minutes is the most a teacher should wait for the register after walking in,
    # and it covers the early classes too: `lesson_time` is free text and production carries
    # starts from 08:00 to 18:00. Re-runs are free — `ensure_sessions` is idempotent and
    # costs one SELECT per active class — so the extra passes buy punctuality with queries
    # rather than correctness.
    "classroom-open-attendance-registers": {
        "task": "classes.tasks.open_todays_attendance_registers",
        "schedule": crontab(minute="*/10"),
    },
    # lc-up: groups, members and accounts follow the centre's CRM (backend/lcup). Returns at once
    # while LCUP_ENABLED is off.
    "lcup-sync": {
        "task": "lcup.tasks.sync",
        "schedule": crontab(minute="*/15"),
    },
    # The lesson-end check (lcup.followups, owner 2026-10-20): each paired class's teachers are told who is
    # absent without a reason, who has had the free trial and whom lc-up lists but the register cannot show —
    # once, as the lesson ends. Returns at once while LCUP_ATTENDANCE_CHECKS_ENABLED is off.
    # Registers of paired classes close 5 minutes before lc-up's window does, and go at that minute
    # (lcup.tasks.push_closed_registers). Runs a sync only when one has just closed; off with the push switch.
    "lcup-push-closed-registers": {
        "task": "lcup.tasks.push_closed_registers",
        "schedule": crontab(minute="*"),
    },
    "lcup-attendance-checks": {
        "task": "lcup.tasks.attendance_checks",
        "schedule": crontab(minute="*/5"),
    },
    # The lc-up archive (lcup.archive): a read-only copy of everything lc-up's API serves, at 03:05 Tashkent,
    # when nobody is marking attendance. Returns at once while LCUP_ENABLED or LCUP_ARCHIVE_ENABLED is off.
    "lcup-archive": {
        "task": "lcup.tasks.archive",
        "schedule": crontab(hour=3, minute=5),
    },
    # The money ledger (billing.shadow): five minutes after each lc-up sync, and each day's comparison with
    # lc-up after the 23:30 sync. Both return at once while BILLING_SHADOW_ENABLED is off.
    "billing-shadow-tick": {
        "task": "billing.tasks.shadow_tick",
        "schedule": crontab(minute="5,20,35,50"),
    },
    "billing-compare": {
        "task": "billing.tasks.compare",
        "schedule": crontab(hour=23, minute=40),
    },
    # The ledger once it is ours (shadow off, payments open): each lesson's and each month's charge, then the debt
    # freeze. Returns at once while BILLING_SHADOW_ENABLED is on or BILLING_PAYMENTS_OPEN is off.
    "billing-own-tick": {
        "task": "billing.tasks.own_tick",
        "schedule": crontab(minute="7,22,37,52"),
    },
    # SMS before the debt freeze (backend/sms): every hour at :00 (CELERY_TIMEZONE is Tashkent), and the
    # code decides — at the hour set in /ops/sms (10:00 by default) it warns on days 1..LCUP_DEBT_FREEZE_DAY-1,
    # the next two hours it sends again only what could not get out, every other hour nothing. Returns at
    # once while SMS_DEBT_WARNINGS_ENABLED (the master) or the panel's switch is off.
    "sms-debt-warnings-tick": {
        "task": "sms.tasks.debt_warnings_tick",
        "schedule": crontab(minute=0),
    },
    # "Balance low" and "frozen" SMS to the parent (backend/sms.balance_warnings): every hour at :10, and the
    # code decides - at the hour set in /ops/sms -> Balance (10:00 by default) it runs once. Returns at once
    # while SMS_BALANCE_WARNINGS_ENABLED or the panel's switch is off, the ledger is not ours or billing is monthly.
    "sms-balance-warnings-tick": {
        "task": "sms.tasks.balance_warnings_tick",
        "schedule": crontab(minute=10),
    },
    # The welcome SMS after a new student's first payment (backend/sms.welcome): every 10 minutes, sent only
    # 08:00-20:59. While SMS_WELCOME_ENABLED or the panel's switch is off it only moves the "since" line to now,
    # so switching it on never reaches back to earlier payments.
    "sms-welcome-tick": {
        "task": "sms.tasks.welcome_tick",
        "schedule": crontab(minute="3,13,23,33,43,53"),
    },
    # eskiz's template list into /ops/sms, so one moderated overnight can be picked in the morning.
    "sms-sync-templates": {
        "task": "sms.tasks.sync_templates",
        "schedule": crontab(hour=9, minute=0),
    },
    # Campaigns from /ops/sms whose time has come (each claimed once). Nothing due: one SELECT, no request.
    "sms-send-due-campaigns": {
        "task": "sms.tasks.send_due_campaigns",
        "schedule": crontab(),
    },
    # eskiz's delivery status for what went out in the last 48 h. Nothing sent, no request.
    "sms-check-statuses": {
        "task": "sms.tasks.check_statuses",
        "schedule": crontab(minute=30),
    },
    # Question of the Day: this month's lists, from last month's assessment answers, just after midnight
    # on the 1st (CELERY_TIMEZONE is Tashkent). The card builds them itself if this did not run.
    "daily-questions-build-pools": {
        "task": "daily_questions.tasks.build_pools",
        "schedule": crontab(day_of_month=1, hour=0, minute=5),
    },
}

# Assessments: attempt inactivity timeout (seconds) before auto-abandon.
ASSESSMENT_ATTEMPT_INACTIVITY_TIMEOUT_SECONDS = int(
    os.getenv("ASSESSMENT_ATTEMPT_INACTIVITY_TIMEOUT_SECONDS", "3600")
)

# Assessments: require an answer for every question before submit.
ASSESSMENT_ENFORCE_COMPLETENESS = os.getenv("ASSESSMENT_ENFORCE_COMPLETENESS", "False").lower() == "true"

# Assessments: active time tracking (seconds). We only count time between server-observed events,
# capped per interaction and ignored after idle gaps.
ASSESSMENT_ACTIVE_IDLE_THRESHOLD_SECONDS = int(os.getenv("ASSESSMENT_ACTIVE_IDLE_THRESHOLD_SECONDS", "90"))
ASSESSMENT_ACTIVE_SLICE_CAP_SECONDS = int(os.getenv("ASSESSMENT_ACTIVE_SLICE_CAP_SECONDS", "45"))

# Assessments: maximum lifetime for an attempt (seconds) before rejecting writes/submission.
ASSESSMENT_MAX_ATTEMPT_LIFETIME_SECONDS = int(os.getenv("ASSESSMENT_MAX_ATTEMPT_LIFETIME_SECONDS", str(6 * 60 * 60)))

# Assessments: grading retry policy (Celery).
ASSESSMENT_GRADING_MAX_RETRIES = int(os.getenv("ASSESSMENT_GRADING_MAX_RETRIES", "3"))
ASSESSMENT_GRADING_RETRY_COUNTDOWN_SECONDS = int(os.getenv("ASSESSMENT_GRADING_RETRY_COUNTDOWN_SECONDS", "10"))

# Assessments: backpressure and dispatcher.
ASSESSMENT_GRADING_MAX_INFLIGHT = int(os.getenv("ASSESSMENT_GRADING_MAX_INFLIGHT", "500"))
ASSESSMENT_GRADING_DISPATCH_BATCH = int(os.getenv("ASSESSMENT_GRADING_DISPATCH_BATCH", "50"))
ASSESSMENT_GRADING_MAX_ENQUEUE_PER_MINUTE = int(os.getenv("ASSESSMENT_GRADING_MAX_ENQUEUE_PER_MINUTE", "2000"))

# Assessments: admin safety rails.
ASSESSMENT_ADMIN_REQUEUE_COOLDOWN_SECONDS = int(os.getenv("ASSESSMENT_ADMIN_REQUEUE_COOLDOWN_SECONDS", "60"))
ASSESSMENT_ADMIN_REQUEUE_MAX_PER_ATTEMPT = int(os.getenv("ASSESSMENT_ADMIN_REQUEUE_MAX_PER_ATTEMPT", "6"))

# Assessments: ops alerting (optional). If unset, falls back to CLASSROOM_OPS_WEBHOOK_URL.
ASSESSMENT_OPS_WEBHOOK_URL = os.getenv("ASSESSMENT_OPS_WEBHOOK_URL", "").strip()

# Assessments: alert thresholds (SLO-based defaults).
ASSESSMENT_ALERT_P90_LATENCY_SECONDS = float(os.getenv("ASSESSMENT_ALERT_P90_LATENCY_SECONDS", "30"))
ASSESSMENT_ALERT_FAILURE_RATE_PCT = float(os.getenv("ASSESSMENT_ALERT_FAILURE_RATE_PCT", "0.5"))
ASSESSMENT_ALERT_PENDING_OLDER_THAN_SECONDS = int(os.getenv("ASSESSMENT_ALERT_PENDING_OLDER_THAN_SECONDS", "600"))
ASSESSMENT_ALERT_PENDING_OLDER_THAN_COUNT = int(os.getenv("ASSESSMENT_ALERT_PENDING_OLDER_THAN_COUNT", "200"))

# Homework assignment abuse detection (cache buckets + optional DB backstop).
ASSESSMENT_HW_ABUSE_WINDOW_SECONDS = int(os.getenv("ASSESSMENT_HW_ABUSE_WINDOW_SECONDS", "300"))
ASSESSMENT_HW_ABUSE_ALERT_USER_COUNT = int(os.getenv("ASSESSMENT_HW_ABUSE_ALERT_USER_COUNT", "25"))
ASSESSMENT_HW_ABUSE_ALERT_CLASS_COUNT = int(os.getenv("ASSESSMENT_HW_ABUSE_ALERT_CLASS_COUNT", "80"))
ASSESSMENT_HW_ABUSE_ALERT_GLOBAL_COUNT = int(os.getenv("ASSESSMENT_HW_ABUSE_ALERT_GLOBAL_COUNT", "400"))
ASSESSMENT_HW_ABUSE_DB_LOOKBACK_MINUTES = int(os.getenv("ASSESSMENT_HW_ABUSE_DB_LOOKBACK_MINUTES", "5"))
ASSESSMENT_HW_ABUSE_DB_GLOBAL_THRESHOLD = int(os.getenv("ASSESSMENT_HW_ABUSE_DB_GLOBAL_THRESHOLD", "500"))

# Optional auto-mitigation when sliding-window abuse thresholds fire (requires shared Redis cache).
ASSESSMENT_HW_AUTO_MITIGATE = _env_bool("ASSESSMENT_HW_AUTO_MITIGATE", default_when_unset=False)
ASSESSMENT_HW_MITIGATE_USER_BLOCK_SECONDS = int(os.getenv("ASSESSMENT_HW_MITIGATE_USER_BLOCK_SECONDS", "900"))
ASSESSMENT_HW_MITIGATE_CLASS_STRICT_SECONDS = int(os.getenv("ASSESSMENT_HW_MITIGATE_CLASS_STRICT_SECONDS", "1800"))
ASSESSMENT_HW_MITIGATE_GLOBAL_COOLDOWN_SECONDS = int(os.getenv("ASSESSMENT_HW_MITIGATE_GLOBAL_COOLDOWN_SECONDS", "120"))
ASSESSMENT_HW_MITIGATE_GLOBAL_BLOCK_ASSIGN = _env_bool(
    "ASSESSMENT_HW_MITIGATE_GLOBAL_BLOCK_ASSIGN",
    default_when_unset=False,
)

# Sliding-window Redis ZSET memory cap (events per key).
ASSESSMENT_SW_ZSET_MAX_EVENTS = int(os.getenv("ASSESSMENT_SW_ZSET_MAX_EVENTS", "5000"))

# SecurityAlert retention (days).
ASSESSMENT_SECURITY_ALERT_RETENTION_DAYS = int(os.getenv("ASSESSMENT_SECURITY_ALERT_RETENTION_DAYS", "180"))

# Assessments: audit retention (days). Old rows are pruned by a periodic task (or cron).
ASSESSMENT_AUDIT_RETENTION_DAYS = int(os.getenv("ASSESSMENT_AUDIT_RETENTION_DAYS", "180"))


# ─── Password Validation ──────────────────────────────────────────────────────

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]


# ─── Internationalisation ─────────────────────────────────────────────────────

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'Asia/Tashkent'
USE_I18N = True
USE_TZ = True

# Celery has its OWN timezone setting and defaults to UTC — it does not inherit TIME_ZONE.
# Nothing set this until now, so every hour-pinned entry in CELERY_BEAT_SCHEDULE above has been
# firing 5h off its intent: crontab(hour=3, minute=15), written to run in the dead of night,
# actually ran at 08:15 Asia/Tashkent — the start of the school day.
#
# Setting the timezone IS the fix. The hours above are deliberately left alone: re-pinning them
# as well would move each entry twice and land it 5h the other side of where it was meant to be.
CELERY_TIMEZONE = TIME_ZONE


# ─── Static & Media Files ─────────────────────────────────────────────────────

STATIC_URL = '/static/'
STATIC_ROOT = os.path.join(BASE_DIR, 'staticfiles')

# backend/static/ was never on the finder path: with no STATICFILES_DIRS, staticfiles
# only searches each installed app's own static/ dir, and no app has one. So the files
# already sitting there (the certificate logos) were reachable by absolute filesystem
# path — which is all Playwright needs — but 404ed over /static/. Email cannot work that
# way: an inbox can only fetch the logo over HTTPS.
STATICFILES_DIRS = [BASE_DIR / 'static']

MEDIA_URL = '/media/'
MEDIA_ROOT = os.path.join(BASE_DIR, 'media')

# WhiteNoise compression & caching
# NOTE: this setting is inert on Django 5.1+, which removed STATICFILES_STORAGE in favour
# of STORAGES["staticfiles"]. It is left here only so the intent stays visible; the
# compressed-manifest backend is NOT active today. Wiring it up is a separate change —
# ManifestStaticFilesStorage hard-fails on any asset it cannot resolve — so nothing below
# switches it on silently.
STATICFILES_STORAGE = 'whitenoise.storage.CompressedManifestStaticFilesStorage'

# ─── Object storage: Cloudflare R2 (opt-in) ───────────────────────────────────
# With R2_BUCKET unset the app keeps writing to MEDIA_ROOT on local disk exactly as
# before, so this block is inert until a bucket is configured.
#
# ORDER MATTERS: copy the existing shared/media tree into the bucket BEFORE setting
# R2_BUCKET. The database stores bare relative keys ("question_images/foo.png") which
# simply mean "wherever the default storage is" — flipping the backend first would 404
# every file already uploaded, while changing no rows.
#
# The bucket is PRIVATE. querystring_auth signs every ``.url`` with an expiring token,
# so question images and student submissions stop being readable by anyone who guesses
# a path — which is how they are served today, straight off nginx with no auth.
#
# The TTL is an hour on purpose, not seconds: the signed URL has to stay byte-identical
# long enough for the browser and Cloudflare's cache to reuse it. Re-signing per request
# would make every exam page re-download all of its figures.
R2_BUCKET = os.getenv('R2_BUCKET', '').strip()

if R2_BUCKET:
    STORAGES = {
        'default': {
            'BACKEND': 'storages.backends.s3.S3Storage',
            'OPTIONS': {
                'bucket_name': R2_BUCKET,
                'endpoint_url': os.getenv('R2_ENDPOINT_URL', '').strip(),
                'access_key': os.getenv('R2_ACCESS_KEY_ID', '').strip(),
                'secret_key': os.getenv('R2_SECRET_ACCESS_KEY', '').strip(),
                # R2 has no regions, but boto3 still requires a non-empty value.
                'region_name': 'auto',
                'signature_version': 's3v4',
                # R2 does not implement ACLs; sending one makes every upload fail.
                'default_acl': None,
                'querystring_auth': True,
                'querystring_expire': int(os.getenv('R2_URL_TTL_SECONDS', '3600')),
                # Match FileSystemStorage: never silently overwrite someone else's upload.
                'file_overwrite': False,
            },
        },
        # Left at the framework default, i.e. what is actually running today (see the
        # STATICFILES_STORAGE note above). Static files keep being served by nginx from
        # staticfiles/ and are untouched by the move to R2.
        'staticfiles': {
            'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage',
        },
    }


# ─── Auth & JWT ───────────────────────────────────────────────────────────────

AUTH_USER_MODEL = 'users.User'

AUTHENTICATION_BACKENDS = [
    'users.backends.EmailOrUsernameModelBackend',
    'django.contrib.auth.backends.ModelBackend',
    # Last on purpose: a real password is always tried first (backend/lcup/auth_backend.py).
    'lcup.auth_backend.LcupClaimBackend',
]

SIMPLE_JWT = {
    # Short-lived access; browser uses refresh cookie to renew.
    'ACCESS_TOKEN_LIFETIME': timedelta(hours=3),
    # Session lifetime (1 week). Rotation re-issues this on every refresh, so an active
    # user never ages out; it only ends a session that went unused for a full week.
    # NOTE: keep in step with users.auth_cookies.REFRESH_MAX_AGE — the browser drops the
    # cookie at ITS max_age, so a shorter cookie would end the session early regardless
    # of this value — and with _revocation_ttl_seconds() in users/views.py, which must
    # stay >= this (a revoked token must not outlive its revocation marker).
    'REFRESH_TOKEN_LIFETIME': timedelta(weeks=1),
    'AUTH_HEADER_TYPES': ('Bearer',),
    # An account with is_active=False (only reachable via Django admin now that the
    # app-level "deactivate" feature is removed) must never authenticate a request.
    # This is SimpleJWT's default, but pin it explicitly: it is now the single
    # load-bearing guard, so a future config change must not silently drop it.
    'CHECK_USER_IS_ACTIVE': True,
}

# A native app whose refresh reply is lost on the way back (a network blip) still holds the
# refresh token the server just rotated away, and its retry would 401 — signing a student out
# mid-exam. For this many seconds after a rotation, the FIRST re-presentation of that token
# from the same device is handed the successor pair instead, provided the successor is still
# live and unused. Anything else stays a replay. 0 turns the grace off. Browsers never get it.
AUTH_REFRESH_REUSE_GRACE_SECONDS = int(os.getenv("AUTH_REFRESH_REUSE_GRACE_SECONDS", "60"))


# ─── CORS ─────────────────────────────────────────────────────────────────────

CORS_ALLOW_ALL_ORIGINS = DEBUG  # Only allow all in debug mode
CORS_ALLOWED_ORIGINS = os.getenv(
    'CORS_ALLOWED_ORIGINS', 'http://localhost:3000'
).split(',')

CSRF_TRUSTED_ORIGINS = [
    'http://mastersat.uz',
    'https://mastersat.uz',
    'http://www.mastersat.uz',
    'https://www.mastersat.uz',
    'https://admin.mastersat.uz',
    'https://questions.mastersat.uz',
    'https://teacher.mastersat.uz',
    'http://65.109.100.104',
]

# Allow extra trusted origins from env (e.g. http://localhost:3000 in dev)
_extra_csrf = os.getenv('CSRF_TRUSTED_ORIGINS_EXTRA', '')
if _extra_csrf:
    CSRF_TRUSTED_ORIGINS += [o.strip() for o in _extra_csrf.split(',') if o.strip()]

# Always trust localhost in DEBUG mode so `npm run dev` works without extra config
if DEBUG:
    CSRF_TRUSTED_ORIGINS += ['http://localhost:3000', 'http://127.0.0.1:3000',
                              'http://localhost:8000', 'http://127.0.0.1:8000']

# Cookie-based JWT auth still requires CSRF defenses for unsafe requests.
# Lax is more resilient across subdomain navigations while still preventing most CSRF vectors.
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_HTTPONLY = False

# Share CSRF + session cookies across subdomains in production so the admin/questions/teacher
# consoles can complete login/refresh flows after navigating from the apex domain.
if not DEBUG:
    # A copy of the site on another host (the test copy) sets COOKIE_DOMAIN to its own, or to "" for host-only:
    # a browser drops a cookie whose Domain is not the host's.
    _COOKIE_DOMAIN = os.getenv("COOKIE_DOMAIN", ".mastersat.uz").strip() or None
    SESSION_COOKIE_DOMAIN = _COOKIE_DOMAIN
    CSRF_COOKIE_DOMAIN = _COOKIE_DOMAIN


# ─── Classroom homework (submissions) ─────────────────────────────────────────
# Max size per file; comma-separated lower-case extensions including the dot (e.g. ".pdf,.png").
CLASSROOM_SUBMISSION_MAX_FILE_BYTES = int(
    os.getenv("CLASSROOM_SUBMISSION_MAX_FILE_BYTES", str(50 * 1024 * 1024))
)

# Max size for an uploaded lesson video (browser uploads direct to R2; see
# classes.media_uploads). Default 2 GB. Enforced client-side and re-checked on save.
HOMEWORK_VIDEO_MAX_BYTES = int(
    os.getenv("HOMEWORK_VIDEO_MAX_BYTES", str(2 * 1024 * 1024 * 1024))
)
CLASSROOM_SUBMISSION_ALLOWED_FILE_EXTENSIONS = frozenset(
    x.strip().lower()
    for x in os.getenv(
        "CLASSROOM_SUBMISSION_ALLOWED_FILE_EXTENSIONS",
        ".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt",
    ).split(",")
    if x.strip()
)
CLASSROOM_SUBMISSION_GRADE_MIN = int(os.getenv("CLASSROOM_SUBMISSION_GRADE_MIN", "0"))
CLASSROOM_SUBMISSION_GRADE_MAX = int(os.getenv("CLASSROOM_SUBMISSION_GRADE_MAX", "100"))

# Homework grade leaderboard: minimum reviewed submissions before assigning a confident rank (null rank below).
CLASSROOM_LEADERBOARD_MIN_REVIEWED_FOR_RANK = int(os.getenv("CLASSROOM_LEADERBOARD_MIN_REVIEWED_FOR_RANK", "2"))

# Homework submission: caps and per-user submit throttle (DRF scope ``homework_submit``).
CLASSROOM_SUBMISSION_MAX_FILES_PER_SUBMISSION = int(os.getenv("CLASSROOM_SUBMISSION_MAX_FILES_PER_SUBMISSION", "50"))
CLASSROOM_SUBMISSION_MAX_BATCH_BYTES = int(
    os.getenv("CLASSROOM_SUBMISSION_MAX_BATCH_BYTES", str(100 * 1024 * 1024))
)

# The largest request body Nginx will pass through to Django: ``client_max_body_size`` in the
# ``location /api/`` block (deploy/nginx.conf, and 60M on the deployed host today). A batch over
# it never reaches the view at all — Nginx answers 413 with its own HTML page, which the client
# shows verbatim — so it, not the batch cap above, is what an upload can really carry. The
# assignment payload advertises the smaller of the two so a student is stopped while picking
# rather than after the upload. Keep in step with the deployed Nginx value.
CLASSROOM_SUBMISSION_MAX_REQUEST_BYTES = int(
    os.getenv("CLASSROOM_SUBMISSION_MAX_REQUEST_BYTES", str(60 * 1024 * 1024))
)

# Prune ``HomeworkStagedUpload`` rows (status=attached) older than this many days.
CLASSROOM_HOMEWORK_STAGED_RETENTION_DAYS = int(os.getenv("CLASSROOM_HOMEWORK_STAGED_RETENTION_DAYS", "30"))

# Ops alerting: Slack/webhook + optional email for CRITICAL homework/storage events.
# Dedupe / cooldown uses default cache (Redis in prod); see CLASSROOM_ALERT_COOLDOWN_SECONDS.
CLASSROOM_OPS_WEBHOOK_URL = os.getenv("CLASSROOM_OPS_WEBHOOK_URL", "").strip()
CLASSROOM_OPS_EMAIL_RECIPIENTS = os.getenv("CLASSROOM_OPS_EMAIL_RECIPIENTS", "").strip()


# JWT: optionally hard-reject authenticated API tokens when ``security_step_up_required_until``
# is active. Default False: rely on refresh/login/session flows instead of denying every JWT.
SECURITY_STEP_UP_ENFORCE_ON_JWT = _env_bool(
    "SECURITY_STEP_UP_ENFORCE_ON_JWT", default_when_unset=False
)

# ─── Django REST Framework ────────────────────────────────────────────────────

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        # Cookie + header (defense-in-depth and backward compatibility for non-browser clients).
        'users.authentication.CookieOrHeaderJWTAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'users.permissions.IsAuthenticatedAndNotFrozen',
    ),
    'DEFAULT_THROTTLE_CLASSES': [],
    'DEFAULT_THROTTLE_RATES': {
        'anon': None,
        'user': None,
        'burst': None,
        'sustained': None,
        # Login brute-force / credential-stuffing guard (per-IP). Scope applied only
        # to the login endpoint via users.views.LoginRateThrottle, not globally.
        'login': os.getenv('LOGIN_THROTTLE', '10/min'),
        # Public self-registration (per-IP). Applied via users.views.RegistrationRateThrottle.
        'register': os.getenv('REGISTER_THROTTLE', '10/hour'),
        # Email verification (see users.throttles). Keyed on the target mailbox, on the
        # requesting account, and on confirm attempts respectively.
        'email_verify_target': os.getenv('EMAIL_VERIFY_TARGET_THROTTLE', '5/hour'),
        'email_verify_user': os.getenv('EMAIL_VERIFY_USER_THROTTLE', '10/hour'),
        'email_verify_confirm': os.getenv('EMAIL_VERIFY_CONFIRM_THROTTLE', '20/hour'),
        # Changing your own password from the profile (users.throttles.PasswordChangeThrottle).
        'password_change': os.getenv('PASSWORD_CHANGE_THROTTLE', '10/hour'),
        'homework_submit': os.getenv('CLASSROOM_HOMEWORK_SUBMIT_THROTTLE', '120/hour'),
        # Minting a class-group invite: one Bot API call and one live credential each.
        'telegram_group_join': os.getenv('CLASSROOM_TELEGRAM_JOIN_THROTTLE', '10/hour'),
        'homework_submit_global': os.getenv('CLASSROOM_HOMEWORK_SUBMIT_GLOBAL_THROTTLE', '5000/hour'),
        'homework_submit_class': os.getenv('CLASSROOM_HOMEWORK_SUBMIT_PER_CLASS_THROTTLE', '800/hour'),
        # Assessments: per-attempt answer writes.
        'assessment_answer': os.getenv('ASSESSMENT_ANSWER_THROTTLE', '60/minute'),
        # Assessments: staff homework assignment actions.
        'assessment_assign': os.getenv('ASSESSMENT_ASSIGN_THROTTLE', '30/minute'),
        # Per classroom (all staff combined) and global (entire system).
        'assessment_assign_classroom': os.getenv('ASSESSMENT_ASSIGN_CLASSROOM_THROTTLE', '120/hour'),
        'assessment_assign_global': os.getenv('ASSESSMENT_ASSIGN_GLOBAL_THROTTLE', '2000/hour'),
        # SPA auth client telemetry (batched; default allows ~1 flush/min + beacons + retries).
        'client_auth_telemetry': os.getenv('AUTH_CLIENT_TELEMETRY_THROTTLE', '120/hour'),
        # The frontend crash screen's report (config.client_errors), per IP.
        'client_error': os.getenv('CLIENT_ERROR_THROTTLE', '30/hour'),
        # iOS crash/error reports (mobile.views.DiagnosticsUploadView), per client address. A
        # class behind one school NAT uploads together after a bad build, hence the headroom.
        'mobile_diagnostics': os.getenv('MOBILE_DIAGNOSTICS_THROTTLE', '240/hour'),
        # Windows app "Sign in with browser" code exchange, per client address. A whole class
        # signs in at once from behind one school NAT, hence the headroom.
        'desktop_auth': os.getenv('DESKTOP_AUTH_THROTTLE', '300/hour'),
        # Windows app password sign-in (desktop.views.DesktopPasswordLoginView): per client
        # address with the same NAT headroom, and per account typed — the cap that actually
        # bounds guessing one student's password. "10/15m" = ten tries per fifteen minutes
        # (desktop.throttles parses the multiple; DRF's own parser takes only 1 unit).
        'desktop_login': os.getenv('DESKTOP_LOGIN_THROTTLE', '300/hour'),
        'desktop_login_identifier': os.getenv('DESKTOP_LOGIN_IDENTIFIER_THROTTLE', '10/15m'),
        # Windows app v1 midterm prepare (per student), and — counted separately — the
        # prepares that carry a 6-digit access code, so the code cannot be guessed through it.
        'desktop_v1_prepare': os.getenv('DESKTOP_V1_PREPARE_THROTTLE', '120/hour'),
        'desktop_v1_code': os.getenv('DESKTOP_V1_CODE_THROTTLE', '20/hour'),
        # Student-submitted question error reports (per user).
        'question_report': os.getenv('QUESTION_REPORT_THROTTLE', '20/hour'),
        # Tighter limit when a classroom is under mitigation (auto after abuse spike).
        'assessment_assign_classroom_mitigated': os.getenv(
            'ASSESSMENT_ASSIGN_CLASSROOM_MITIGATED_THROTTLE',
            '40/hour',
        ),
    }
    ,
    # Standardize core AppError responses.
    "EXCEPTION_HANDLER": "core.errors.drf.core_exception_handler",
    # OpenAPI schema generator (used for frontend type generation).
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

SPECTACULAR_SETTINGS = {
    "TITLE": "MasterSAT LMS API",
    "VERSION": "1.0.0",
    # Cookie auth: documented as such (clients are same-origin on subdomains).
    "SERVE_AUTHENTICATION": [],
    "SERVE_PERMISSIONS": [],
}


# ─── Django Admin Theme ───────────────────────────────────────────────────────

JAZZMIN_SETTINGS = {
    "site_title": "MasterSAT Admin",
    "site_header": "MasterSAT Portal",
    "site_brand": "MasterSAT",
    "welcome_sign": "Welcome to the MasterSAT Admin",
    "copyright": "MasterSAT Center",
    "user_avatar": None,
    "show_ui_builder": False,
    "changeform_format": "single",
    "related_modal_active": True,
}


# ─── Security Hardening (Production only) ─────────────────────────────────────

if not DEBUG:
    # Behind Nginx/SSL termination
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_CONTENT_TYPE_NOSNIFF = True

    # HSTS is powerful and can be hard to roll back.
    # Enable explicitly only after confirming HTTPS is correct for all subdomains.
    ENABLE_HSTS = os.getenv("ENABLE_HSTS", "False").lower() == "true"
    if ENABLE_HSTS:
        SECURE_HSTS_SECONDS = int(os.getenv("SECURE_HSTS_SECONDS", "31536000"))
        SECURE_HSTS_INCLUDE_SUBDOMAINS = os.getenv("SECURE_HSTS_INCLUDE_SUBDOMAINS", "False").lower() == "true"
        SECURE_HSTS_PRELOAD = os.getenv("SECURE_HSTS_PRELOAD", "False").lower() == "true"

# Telegram OIDC login opens a popup at oauth.telegram.org and posts back via window.opener.
# Django defaults to "same-origin" which blocks cross-origin opener access — break the popup callback.
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin-allow-popups"


# ─── Logging ──────────────────────────────────────────────────────────────────

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'verbose',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': 'WARNING' if not DEBUG else 'DEBUG',
    },
    'loggers': {
        'django': {
            'handlers': ['console'],
            'level': 'WARNING' if not DEBUG else 'INFO',
            'propagate': False,
        },
    },
}


DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'


# ── Web Push (optional) ───────────────────────────────────────────────────────
#
# Absent keys are not an error: `notifications.push.is_configured()` returns False, the client
# never asks the browser for permission, and the in-app bell works exactly as it does with
# them. That matters because a REFUSED notification permission is permanent per origin — a
# deployment that asks and then cannot deliver has burned its one chance.
#
# Generate a pair with:  python -m py_vapid --gen
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "")
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "")
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:admin@mastersat.uz")

# ── Apple Push, for the iOS app (optional) ────────────────────────────────────
#
# Inert until all of KEY_ID, TEAM_ID and a key are set (`notifications.apns.is_configured()`),
# exactly like VAPID above. Needs an Apple Developer Program membership: create an APNs auth key
# (.p8) at developer.apple.com → Keys. APNS_AUTH_KEY takes the key text ("\n" for newlines is
# accepted); APNS_AUTH_KEY_PATH takes a path to the .p8 instead. Restart gunicorn AND the celery
# worker after setting them — the worker is what sends.
APNS_KEY_ID = os.getenv("APNS_KEY_ID", "")
APNS_TEAM_ID = os.getenv("APNS_TEAM_ID", "")
APNS_AUTH_KEY = os.getenv("APNS_AUTH_KEY", "")
APNS_AUTH_KEY_PATH = os.getenv("APNS_AUTH_KEY_PATH", "")
APNS_TOPIC = os.getenv("APNS_TOPIC", "uz.mastersat.app")

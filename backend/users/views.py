import hashlib
import logging
import secrets
from urllib.parse import urlencode

from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.views import TokenRefreshView
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework import generics
from rest_framework.permissions import IsAuthenticated, SAFE_METHODS
from rest_framework.response import Response
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.throttling import AnonRateThrottle, ScopedRateThrottle
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import JSONParser, MultiPartParser, FormParser
from rest_framework_simplejwt.tokens import RefreshToken
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.db.models import Prefetch, Q
from .models import ExamDateOption, User
from classes.models import Classroom, ClassroomMembership
from access import constants as acc_const
from access.permissions import HasManageUsers, HasManageUsersOrAssignTestAccess
from access.services import (
    actor_subject_probe_for_domain_perm,
    authorize,
    get_effective_permission_codenames,
    is_global_scope_staff,
    normalized_role,
    user_domain_subject,
)

from .activity import blocking_protected_relations, with_activity_counts
from .audience import NATIVE_APP_REFUSAL, refused_on_native_app, self_signup_role
from .email_utils import normalize_email
from .profile_completeness import missing_profile_fields
from .email_verification import (
    ERR_NOT_DELIVERABLE,
    ERR_BAD_CODE,
    ERR_EXPIRED,
    ERR_NO_CLAIM,
    ERR_TAKEN_UNVERIFIED,
    ERR_TAKEN_VERIFIED,
    OK,
    confirm_code,
    deliver_code,
    issue_code,
)
from .models import EmailClaim
from .throttles import (
    EmailConfirmThrottle,
    EmailVerifyPerTargetThrottle,
    EmailVerifyPerUserThrottle,
    PasswordChangeThrottle,
)
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from .serializers import (
    ExamDateOptionPublicSerializer,
    ExamDateOptionSerializer,
    MyTokenObtainPairSerializer,
    SecurityAuditEventSerializer,
    UserBulkActionSerializer,
    UserMeSerializer,
    UserSerializer,
)
from .permissions import IsAuthenticatedAndNotFrozen, is_frozen_for_access
from django.conf import settings
from django.http import HttpResponseRedirect
from django.utils import timezone
import re
import time
from datetime import timedelta
from django.core.cache import cache
from time import monotonic

from .security_audit import log_security_event
from . import admin_audit
from .account_rank import may_change_account, refuse_unless_may_change
from .security_risk import clear_security_step_up, record_failed_refresh_attempt
from .telegram_oidc import (
    TelegramOIDCError,
    build_authorize_url,
    exchange_code_for_tokens,
    telegram_user_id_from_claims,
    verify_telegram_id_token,
)
from .phone_utils import normalize_phone
from .telegram_bot_info import telegram_bot_username_for_token
from .authentication import CookieOrHeaderJWTAuthentication
from .auth_cookies import clear_auth_cookies, is_native_client, set_access_cookie, set_auth_cookies, REFRESH_COOKIE
from .auth_correlation_controls import escalate_on_telemetry_anomaly
from .client_auth_telemetry import score_telemetry_anomalies, validate_client_auth_telemetry_body
from .security_metrics import incr as security_metric_incr
from core.metrics import incr as metric_incr, incr_role as metric_incr_role
from core.drills import env_flag
from .security_churn import observe_new_session, observe_refresh_rotation
from .models import RefreshSession
from django.utils import timezone

logger = logging.getLogger("security.users")


def _subject_for_auth_response(user: User) -> str:
    """Domain subject for staff (math|english); empty for students without subject."""
    return getattr(user, "subject", None) or ""


def _prefetch_user_directory(qs):
    """Avoid N+1 when serializing ``bulk_assign_profile`` for list views."""
    return qs.prefetch_related(
        "access_grants",
        Prefetch(
            "class_memberships",
            queryset=ClassroomMembership.objects.filter(role=ClassroomMembership.ROLE_STUDENT).select_related(
                "classroom"
            ),
        ),
    )


def manageable_users_queryset(actor):
    """Users that ``actor`` is authorized to see/manage in the admin console.

    Shared by the directory list view and the bulk-action endpoint so that
    row-level scope (super_admin/global admin see everyone; a subject-scoped
    admin/teacher only their math|english students+teachers) is enforced
    identically for reads and writes. Raises ``PermissionDenied`` when a
    scoped actor lacks a valid domain subject.
    """
    qs = User.objects.all().order_by("-date_joined")
    # The desk reads the whole directory (``view_people``: the administrator, the accountant). Writes are
    # gated apart: user management (``manage_users``) and the account-rank rule.
    if authorize(actor, acc_const.PERM_VIEW_PEOPLE):
        return _prefetch_user_directory(qs)
    probe = actor_subject_probe_for_domain_perm(actor)
    if not probe:
        return qs.none()
    # Full directory: super_admin / global admin. Subject-scoped: teachers.
    if authorize(actor, acc_const.PERM_MANAGE_USERS, subject=probe):
        if getattr(actor, "is_superuser", False) or normalized_role(actor) == acc_const.ROLE_SUPER_ADMIN:
            return _prefetch_user_directory(qs)
        if is_global_scope_staff(actor) and normalized_role(actor) != acc_const.ROLE_TEACHER:
            return _prefetch_user_directory(qs)
        dom = user_domain_subject(actor)
        if not dom:
            raise PermissionDenied(
                detail="A valid subject (math or english) is required to list users for this account."
            )
        clsub = (
            Classroom.SUBJECT_MATH
            if dom == acc_const.DOMAIN_MATH
            else Classroom.SUBJECT_ENGLISH
        )
        return _prefetch_user_directory(
            qs.filter(
                Q(role=acc_const.ROLE_STUDENT)
                & (
                    Q(access_grants__subject=dom)
                    | Q(class_memberships__classroom__subject=clsub)
                )
                # Support teachers are listed alongside teachers of the same subject: they
                # are the pool an ops/teacher picker assigns to a classroom. A "both" support
                # teacher belongs in BOTH pickers — without this they appear in neither, and
                # ops could never assign the account they just created.
                | Q(
                    subject__in=(dom, acc_const.DOMAIN_BOTH),
                    role__in=acc_const.SUBJECT_SCOPED_STAFF_ROLES,
                )
            ).distinct()
        )
    if authorize(actor, acc_const.PERM_ASSIGN_ACCESS, subject=probe):
        if is_global_scope_staff(actor) and normalized_role(actor) != acc_const.ROLE_TEACHER:
            return _prefetch_user_directory(qs.filter(role=acc_const.ROLE_STUDENT))
        dom = user_domain_subject(actor)
        q = Q(role=acc_const.ROLE_STUDENT)
        if not dom:
            raise PermissionDenied(
                detail="A valid subject (math or english) is required to list users for this account."
            )
        clsub = (
            Classroom.SUBJECT_MATH
            if dom == acc_const.DOMAIN_MATH
            else Classroom.SUBJECT_ENGLISH
        )
        q &= Q(access_grants__subject=dom) | Q(class_memberships__classroom__subject=clsub)
        return _prefetch_user_directory(qs.filter(q).distinct())
    return qs.none()


def _apply_telegram_phone(user, data) -> Response | None:
    """Persist verified phone from Telegram payload; return error Response or None."""
    raw_phone = data.get("phone_number")
    if raw_phone is None or not str(raw_phone).strip():
        return None
    try:
        normalized = normalize_phone(raw_phone)
    except ValueError:
        return Response({"detail": "Invalid phone number."}, status=status.HTTP_400_BAD_REQUEST)
    if not normalized:
        return None
    if User.objects.filter(phone_number=normalized).exclude(pk=user.pk).exists():
        return Response(
            {"detail": "This phone number is already in use."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    user.phone_number = normalized
    user.save(update_fields=["phone_number"])
    return None


def _effective_telegram_bot_username() -> str:
    u = getattr(settings, "TELEGRAM_BOT_USERNAME", "") or ""
    if u:
        return u
    token = getattr(settings, "TELEGRAM_BOT_TOKEN", "") or ""
    if not token:
        return ""
    return telegram_bot_username_for_token(token)


def _telegram_oidc_client_id() -> str:
    """The OIDC ``client_id`` (== Telegram bot id). Prefers explicit setting, falls back to bot token prefix."""
    explicit = (getattr(settings, "TELEGRAM_OIDC_CLIENT_ID", "") or "").strip()
    if explicit:
        return explicit
    token = (getattr(settings, "TELEGRAM_BOT_TOKEN", "") or "").strip().strip('"').strip("'")
    if not token or ":" not in token:
        return ""
    bot_id = token.split(":", 1)[0].strip()
    return bot_id if bot_id.isdigit() else ""


def _telegram_oidc_client_secret() -> str:
    return (getattr(settings, "TELEGRAM_OIDC_CLIENT_SECRET", "") or "").strip()


def _telegram_oidc_redirect_uri() -> str:
    return (getattr(settings, "TELEGRAM_OIDC_REDIRECT_URI", "") or "").strip()


def _verified_telegram_oidc_payload(request_data):
    # type: (object) -> tuple
    """Verify the ``id_token`` from the request body. Returns (claims, None) on success
    or (None, error_response) on failure. Caller can then read tg_id / name / phone from claims.
    """
    client_id = _telegram_oidc_client_id()
    if not client_id:
        return None, Response(
            {"detail": "Telegram sign-in is not configured on the server."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    id_token = str(request_data.get("id_token") or "").strip()
    if not id_token:
        return None, Response({"detail": "Missing id_token."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        claims = verify_telegram_id_token(id_token, expected_audience=client_id)
    except TelegramOIDCError as exc:
        return None, Response(
            {"detail": "Invalid or expired Telegram sign-in.", "code": "oidc_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return claims, None


def _apply_telegram_phone_from_claims(user, claims) -> Response | None:
    """OIDC variant of _apply_telegram_phone. Reads phone_number directly from verified claims."""
    raw_phone = claims.get("phone_number") if claims else None
    if raw_phone is None or not str(raw_phone).strip():
        return None
    return _apply_telegram_phone(user, {"phone_number": raw_phone})

class LoginRateThrottle(AnonRateThrottle):
    """Per-IP brute-force / credential-stuffing guard for the login endpoint.

    Anonymous login attempts are keyed by client IP (``AnonRateThrottle`` keys by
    ``get_ident`` when the request is unauthenticated). The rate is read from the
    ``login`` scope in ``REST_FRAMEWORK['DEFAULT_THROTTLE_RATES']`` (env-tunable);
    a ``None`` rate disables it.
    """

    scope = "login"


class RegistrationRateThrottle(AnonRateThrottle):
    """Per-IP cap on public self-registration.

    ``UserRegistrationView`` is deliberately unauthenticated, which also makes it an
    unmetered account-creation endpoint. Keyed by client IP like ``LoginRateThrottle``;
    the rate comes from the ``register`` scope (env-tunable, ``None`` disables it).
    """

    scope = "register"


class ThrottledTokenObtainPairView(TokenObtainPairView):
    serializer_class = MyTokenObtainPairSerializer
    throttle_classes = [LoginRateThrottle]


def _revoked_key(jti: str) -> str:
    return f"auth.revoked_refresh_jti.{jti}"


def _is_refresh_revoked(refresh: str) -> bool:
    try:
        tok = RefreshToken(refresh)
        jti = str(tok.get("jti") or "")
        if not jti:
            return False
        return bool(cache.get(_revoked_key(jti)))
    except Exception:
        return False


def _revoke_refresh(refresh: str) -> None:
    """
    Lightweight refresh revoke without DB migrations:
    store refresh jti in shared cache until its exp.
    """
    try:
        tok = RefreshToken(refresh)
        jti = str(tok.get("jti") or "")
        exp = int(tok.get("exp") or 0)
        if not jti or not exp:
            return
        ttl = max(1, exp - int(time.time()))
        cache.set(_revoked_key(jti), "1", timeout=ttl)
    except Exception:
        # Log the failure — silent swallow here meant a successful logout could leave the
        # refresh token usable if the cache was unreachable. We still don't re-raise
        # (logout endpoints should remain idempotent and best-effort).
        logger.exception("refresh_revoke_failed")


def _jti_of_refresh(refresh: str) -> str:
    tok = RefreshToken(refresh)
    return str(tok.get("jti") or "")


def _user_id_of_refresh(refresh: str) -> int | None:
    tok = RefreshToken(refresh)
    uid = tok.get("user_id")
    try:
        return int(uid)
    except Exception:
        return None


def _audit_refresh_failure(*, user_id: int | None, request, kind: str) -> None:
    record_failed_refresh_attempt(user_id)
    if user_id is not None and kind in (
        "replay_revoked_cache",
        "replay_no_session",
        "concurrent_rotation",
    ):
        log_security_event(
            user_id=user_id,
            event_type="refresh_replay_blocked",
            request=request,
            detail={"kind": kind},
            severity="warning",
        )


def _session_fingerprint(request) -> tuple[str, str]:
    ip = str(request.META.get("REMOTE_ADDR") or "")[:64]
    ua = str(request.META.get("HTTP_USER_AGENT") or "")[:512]
    return ip, ua


def _step_up_refusal(user) -> Response | None:
    try:
        step_until = getattr(user, "security_step_up_required_until", None)
        if step_until and step_until > timezone.now():
            security_metric_incr("refresh_fail", 1)
            return Response(
                {"detail": "Re-authentication required.", "code": "security_step_up"},
                status=status.HTTP_401_UNAUTHORIZED,
            )
    except Exception:
        pass
    return None


# ── Lost-reply grace for native refresh ───────────────────────────────────────
# Rotation retires the presented refresh token inside the request, so a native app whose
# reply is lost (a network blip) is left holding a revoked token, and its retry 401s — a
# definite sign-out, mid-exam, through no fault of the student's. A rotation therefore
# remembers its successor for a short window, and the FIRST re-presentation of the retired
# token gets that same successor back instead of a 401.
#
# The grace is deliberately narrow, so replay detection outside it is exactly what it was:
#   * native clients only, both when the token was rotated and when it is re-presented;
#   * one-shot — the first re-presentation spends it whether or not it qualifies;
#   * same user, and the same device as the rotation: User-Agent AND the client's real
#     address (_client_address — not _session_fingerprint, whose REMOTE_ADDR is the proxy);
#   * the successor must still be live and unused: once the app has renewed with it, or the
#     session was signed out (also by signing out with the retired token itself), the old
#     token is a plain replay again.


def _client_address(request) -> str:
    """
    The caller's own address. Behind the deployed nginx, REMOTE_ADDR is the proxy itself
    (gunicorn listens on 127.0.0.1 only) and nginx overwrites X-Real-IP with the peer it
    accepted the connection from — so X-Real-IP is the trustworthy one. It is believed only
    when the direct peer is loopback: a request reaching Django any other way could set it.
    """
    remote = str(request.META.get("REMOTE_ADDR") or "")
    if remote in ("127.0.0.1", "::1"):
        real = str(request.META.get("HTTP_X_REAL_IP") or "").strip()
        if real:
            return real[:64]
    return remote[:64]


def _grace_fingerprint(request) -> str:
    ua = str(request.META.get("HTTP_USER_AGENT") or "")[:512]
    return hashlib.sha256(f"{_client_address(request)}\n{ua}".encode()).hexdigest()


def _rotation_grace_seconds() -> int:
    try:
        return max(0, int(getattr(settings, "AUTH_REFRESH_REUSE_GRACE_SECONDS", 0)))
    except Exception:
        return 0


def _rotation_grace_key(jti: str) -> str:
    return f"auth.refresh_rotation_grace.{jti}"


def _rotation_grace_claim_key(jti: str) -> str:
    return f"auth.refresh_rotation_grace_claimed.{jti}"


def _remember_rotation(
    *, old_jti: str, user_id: int, successor_jti: str, successor_refresh: str, fingerprint: str
) -> None:
    window = _rotation_grace_seconds()
    if not window or not old_jti or not successor_jti:
        return
    try:
        cache.set(
            _rotation_grace_key(old_jti),
            {
                "user_id": int(user_id),
                "successor_jti": successor_jti,
                "successor_refresh": successor_refresh,
                "fingerprint": fingerprint,
                "rotated_at": time.time(),
            },
            timeout=window,
        )
    except Exception:
        # No grace is today's behaviour, not a failure: the rotation itself still stands.
        logger.exception("refresh_rotation_grace_store_failed")


def _rotation_grace_reply(*, refresh: str, request) -> Response | None:
    """
    The successor pair for a token rotated away moments ago whose reply never arrived — or
    None, and then the caller treats the presentation as the replay it otherwise is.
    """
    window = _rotation_grace_seconds()
    if not window:
        return None
    try:
        tok = RefreshToken(refresh)
        jti = str(tok.get("jti") or "")
        user_id = int(tok.get("user_id"))
        if not jti:
            return None
        rec = cache.get(_rotation_grace_key(jti))
        if not isinstance(rec, dict):
            return None
        # Spend the grace before judging it: a second re-presentation is a replay even when
        # the first one did not qualify.
        if not cache.add(_rotation_grace_claim_key(jti), "1", timeout=window):
            return None
        if time.time() - float(rec.get("rotated_at") or 0) > window:
            return None
        if int(rec.get("user_id") or 0) != user_id:
            return None
        if rec.get("fingerprint") != _grace_fingerprint(request):
            return None
        successor_jti = str(rec.get("successor_jti") or "")
        successor_refresh = str(rec.get("successor_refresh") or "")
        if not successor_jti or not successor_refresh:
            return None
        if cache.get(_revoked_key(successor_jti)):
            return None
        if not RefreshSession.objects.filter(
            refresh_jti=successor_jti, user_id=user_id, revoked_at__isnull=True
        ).exists():
            return None
        user = User.objects.filter(pk=user_id).first()
        if user is None:
            return None
        refused = _step_up_refusal(user)
        if refused is not None:
            return refused
        # Same checks a normal refresh runs on the token it is handed (signature, expiry,
        # inactive account), and the fresh access token comes from the successor itself.
        serializer = TokenRefreshSerializer(data={"refresh": successor_refresh})
        if not serializer.is_valid():
            return None
        access = str(serializer.validated_data["access"])
    except Exception:
        logger.exception("refresh_rotation_grace_failed")
        return None

    security_metric_incr("refresh_reuse_grace", 1)
    log_security_event(
        user_id=user_id,
        event_type="refresh_reuse_grace",
        request=request,
        detail={"age_seconds": round(time.time() - float(rec.get("rotated_at") or 0), 1)},
        severity="info",
    )
    return Response({"access": access, "refresh": successor_refresh}, status=status.HTTP_200_OK)


def _end_rotation_successor(refresh: str) -> None:
    """
    Signing out with a token rotated away moments ago — all an app holds when the rotation's
    reply was lost — must end the session that token now lives on as. Otherwise the grace
    would hand that still-live successor to the next re-presentation and undo the sign-out.
    """
    try:
        jti = _jti_of_refresh(refresh)
        rec = cache.get(_rotation_grace_key(jti)) if jti else None
        if not isinstance(rec, dict):
            return
        cache.delete(_rotation_grace_key(jti))
        successor_refresh = str(rec.get("successor_refresh") or "")
        if successor_refresh:
            _revoke_refresh(successor_refresh)
        successor_jti = str(rec.get("successor_jti") or "")
        if successor_jti:
            RefreshSession.objects.filter(refresh_jti=successor_jti, revoked_at__isnull=True).update(
                revoked_at=timezone.now()
            )
    except Exception:
        logger.exception("refresh_rotation_successor_logout_failed")


class CookieTokenObtainPairView(ThrottledTokenObtainPairView):
    """
    Browser auth: set HttpOnly cookies for access+refresh.
    Response body omits raw tokens to avoid JS-readable auth.
    """

    def post(self, request, *args, **kwargs):
        t0 = monotonic()
        # A native app has no cookie jar we want to use: it stores the pair in the Keychain
        # and sends `Authorization: Bearer`. Give it the tokens and set NO cookie at all —
        # that is also what makes the CSRF exemption safe, since a login that plants no
        # cookie cannot be used to log a browser into an attacker's account.
        native = is_native_client(request)
        # Legacy clients may still read JSON tokens; keep compatibility via opt-in.
        include_tokens = native or str(request.query_params.get("include_tokens") or "").lower() in ("1", "true", "yes")
        remember_me = str(request.data.get("remember_me") or "1").lower() in ("1", "true", "yes")
        serializer = self.get_serializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except Exception:
            # Best-effort reason classification for staff consoles (admin/questions).
            # Keep the external "detail" stable to avoid account enumeration on the main domain.
            reason = "invalid_credentials"
            console = str(getattr(request, "lms_console", "") or "").strip().lower()
            ident = str(request.data.get("email") or request.data.get("username") or "").strip()
            if console in ("admin", "questions") and ident:
                try:
                    from django.contrib.auth import get_user_model
                    from django.db.models import Q

                    U = get_user_model()
                    u = U.objects.filter(Q(email__iexact=ident) | Q(username__iexact=ident)).first()
                    if not u:
                        reason = "user_not_found"
                    elif not bool(getattr(u, "is_active", True)):
                        reason = "inactive"
                    elif not u.check_password(str(request.data.get("password") or "")):
                        reason = "bad_password"
                    else:
                        reason = "auth_failed"
                except Exception:
                    reason = "auth_failed"

            security_metric_incr("failed_login", 1)
            metric_incr("slo_login_fail_total")
            metric_incr_role("slo_login_fail_total", actor=getattr(serializer, "user", None) or getattr(request, "user", None))
            logger.info(
                "login_failed reason=%s host=%s ident=%s",
                reason,
                str(request.get_host() or ""),
                ident[:128],
            )
            body = {"detail": "Invalid credentials."}
            if console in ("admin", "questions"):
                body["code"] = reason
            return Response(body, status=status.HTTP_401_UNAUTHORIZED)

        # Login funnel: enforce the teacher-portal access boundary at the auth layer.
        # Credentials are already valid here; this is an authorization gate, not enumeration.
        #   - teacher.* : only teacher + super_admin may obtain a session.
        #   - main domain: teacher accounts must use the Teacher Portal; refuse here so a
        #     teacher can only enter via teacher.mastersat.uz.
        # Returning before set_auth_cookies means no cookies and no session row are created.
        denied = _console_refusal_for(request, getattr(serializer, "user", None))
        if denied is not None:
            return denied

        data = dict(serializer.validated_data)
        access = str(data.get("access") or "")
        refresh = str(data.get("refresh") or "")

        resp = Response(data, status=status.HTTP_200_OK)
        if access and refresh:
            if not native:
                set_auth_cookies(response=resp, request=request, access=access, refresh=refresh, remember_me=remember_me)
            # The session row is recorded for BOTH client kinds — it is what /api/auth/sessions/
            # lists and what revoke kills, and a phone is exactly the device a student most
            # needs to be able to sign out remotely.
            try:
                user = getattr(serializer, "user", None)
                jti = _jti_of_refresh(refresh)
                if user is not None and jti:
                    ip, ua = _session_fingerprint(request)
                    RefreshSession.objects.update_or_create(
                        refresh_jti=jti,
                        defaults={"user": user, "revoked_at": None, "ip": ip, "user_agent": ua},
                    )
                    observe_new_session(user_id=int(user.pk), ip=ip, request=request)
            except Exception:
                pass

        if not include_tokens:
            resp.data.pop("access", None)
            resp.data.pop("refresh", None)
        metric_incr("slo_login_ok_total")
        metric_incr_role("slo_login_ok_total", actor=getattr(serializer, "user", None))
        metric_incr("slo_login_latency_ms_sum", int((monotonic() - t0) * 1000))
        metric_incr("slo_login_latency_ms_count")
        return resp


class CookieTokenRefreshView(TokenRefreshView):
    """
    Refresh using HttpOnly refresh cookie; sets new HttpOnly access cookie.
    """

    def post(self, request, *args, **kwargs):
        if env_flag("DRILL_REFRESH_OUTAGE"):
            return Response(
                {"detail": "Token refresh temporarily unavailable (drill)."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        native = is_native_client(request)
        include_tokens = native or str(request.query_params.get("include_tokens") or "").lower() in ("1", "true", "yes")

        refresh_cookie = request.COOKIES.get(REFRESH_COOKIE) if hasattr(request, "COOKIES") else None
        refresh_body = (request.data or {}).get("refresh") if hasattr(request, "data") else None
        refresh = str(refresh_cookie or refresh_body or "")
        if not refresh:
            security_metric_incr("refresh_fail", 1)
            return Response({"detail": "Missing refresh token."}, status=status.HTTP_400_BAD_REQUEST)

        def replay(kind: str, detail: str) -> Response:
            # A native app re-presenting the token it just rotated away gets the successor
            # back once (see _rotation_grace_reply); everything else is refused as a replay.
            if native:
                granted = _rotation_grace_reply(refresh=refresh, request=request)
                if granted is not None:
                    return granted
            _audit_refresh_failure(user_id=_user_id_of_refresh(refresh), request=request, kind=kind)
            security_metric_incr("refresh_fail", 1)
            return Response({"detail": detail}, status=status.HTTP_401_UNAUTHORIZED)

        if _is_refresh_revoked(refresh):
            return replay("replay_revoked_cache", "Refresh token revoked.")

        # Server-side session allowlist. A plain existence probe — do NOT lock here: the
        # request runs in autocommit (ATOMIC_REQUESTS is off), and select_for_update()
        # outside a transaction raises TransactionManagementError on Postgres while being
        # a silent no-op on SQLite. That combination 401'd EVERY refresh on prod for ~2.5
        # months while every test passed. The authoritative locked read is below, inside
        # `with transaction.atomic()`.
        try:
            jti = _jti_of_refresh(refresh)
            if not jti:
                raise ValueError("missing jti")
            s = RefreshSession.objects.filter(refresh_jti=jti, revoked_at__isnull=True).first()
            if not s:
                return replay("replay_no_session", "Session revoked.")
        except Exception:
            # Never let a BUG masquerade as "your session is invalid" without a trace —
            # that silence is exactly what hid the outage above. Still 401 (a refresh we
            # cannot validate must not succeed), but log it loudly so it can't hide again.
            logger.exception("refresh: session validation crashed (jti probe)")
            security_metric_incr("refresh_fail", 1)
            return Response({"detail": "Session validation failed."}, status=status.HTTP_401_UNAUTHORIZED)

        # Validate the provided refresh token cryptographically.
        try:
            serializer = TokenRefreshSerializer(data={"refresh": refresh})
            serializer.is_valid(raise_exception=True)
        except Exception:
            _audit_refresh_failure(user_id=_user_id_of_refresh(refresh), request=request, kind="invalid_token")
            security_metric_incr("refresh_fail", 1)
            return Response({"detail": "Invalid refresh token."}, status=status.HTTP_401_UNAUTHORIZED)

        # Full rotation: old revoked + new created atomically.
        from django.db import transaction
        from users.models import User

        ip, ua = _session_fingerprint(request)
        with transaction.atomic():
            s = RefreshSession.objects.select_for_update().filter(pk=s.pk, revoked_at__isnull=True).first()
            if not s:
                # Typically a client retry that raced a rotation still in flight: it waited
                # on the row lock, and the rotation it lost to recorded its grace before
                # committing, so the retry finds it here.
                return replay("concurrent_rotation", "Session revoked.")

            user = User.objects.get(pk=s.user_id)
            refused = _step_up_refusal(user)
            if refused is not None:
                return refused
            new_refresh = RefreshToken.for_user(user)
            new_refresh_s = str(new_refresh)
            new_access = str(new_refresh.access_token)
            new_jti = str(new_refresh.get("jti") or "")
            if not new_jti:
                _audit_refresh_failure(user_id=int(s.user_id), request=request, kind="rotation_no_jti")
                security_metric_incr("refresh_fail", 1)
                return Response({"detail": "Refresh rotation failed."}, status=status.HTTP_401_UNAUTHORIZED)

            # Mark old revoked in DB first.
            RefreshSession.objects.filter(pk=s.pk).update(revoked_at=timezone.now())

            # Create new session row (unique on refresh_jti prevents duplicates).
            RefreshSession.objects.update_or_create(
                refresh_jti=new_jti,
                defaults={"user": user, "revoked_at": None, "ip": ip, "user_agent": ua},
            )

            if native:
                # Before commit, so a retry parked on the row lock above finds it on waking.
                # Should this transaction roll back instead, the record names a successor
                # that does not exist, and the grace refuses it.
                _remember_rotation(
                    old_jti=jti, user_id=int(s.user_id), successor_jti=new_jti,
                    successor_refresh=new_refresh_s, fingerprint=_grace_fingerprint(request),
                )

        # After commit: revoke old jti in cache (best-effort) and touch churn counters.
        try:
            _revoke_refresh(refresh)
        except Exception:
            pass
        observe_refresh_rotation(user_id=int(s.user_id), ip=ip, request=request)
        security_metric_incr("refresh_rotations", 1)

        body = {}
        if include_tokens:
            body["access"] = new_access
        if native:
            # Rotation revoked the refresh the app just spent, so the NEW one has to travel
            # back or the app is locked out at the next renewal — it has no cookie jar to
            # pick it up from. A browser deliberately still gets refresh via HttpOnly cookie
            # only: keeping it out of JS reach is the entire point of the cookie transport.
            body["refresh"] = new_refresh_s
        resp = Response(body, status=status.HTTP_200_OK)
        if not native:
            set_auth_cookies(response=resp, request=request, access=new_access, refresh=new_refresh_s, remember_me=True)
        return resp


class CookieLogoutView(APIView):
    """
    Clear cookies and revoke the current refresh token (best-effort).
    """

    permission_classes = []

    def post(self, request):
        refresh = request.COOKIES.get(REFRESH_COOKIE) if hasattr(request, "COOKIES") else None
        if not refresh:
            # A native app holds the token itself, so "log out" can only mean the one it
            # sends here. Without this the app could clear its Keychain but leave the
            # session alive server-side — a signed-out phone that still appears under
            # /api/auth/sessions/ and whose refresh token keeps working.
            try:
                refresh = (request.data or {}).get("refresh")
            except Exception:
                refresh = None
        if refresh:
            try:
                _revoke_refresh(str(refresh))
            except Exception:
                security_metric_incr("logout_revoke_fail", 1)
            try:
                jti = _jti_of_refresh(str(refresh))
                if jti:
                    RefreshSession.objects.filter(refresh_jti=jti, revoked_at__isnull=True).update(revoked_at=timezone.now())
            except Exception:
                pass
            _end_rotation_successor(str(refresh))
        resp = Response({"ok": True}, status=status.HTTP_200_OK)
        clear_auth_cookies(response=resp, request=request)
        return resp


def _current_refresh_jti(request) -> str | None:
    """The session row this browser renews with, by the jti in its refresh cookie.

    The cookie is HttpOnly on path "/", so it rides along on every API request. A native app
    authenticates with a bearer access token that names no session, and an expired or forged
    cookie decodes to nothing — either way there is no "this device", and callers must cope.
    """
    try:
        raw = request.COOKIES.get(REFRESH_COOKIE)
    except Exception:
        return None
    if not raw:
        return None
    try:
        return _jti_of_refresh(raw) or None
    except Exception:
        return None


def _revoke_session_rows(qs) -> int:
    """Revoke every row in ``qs``: stamp it in the database and mark its jti in the cache.

    The cache mark is what stops a revoked refresh token at its next renewal without a
    database round trip; the stamp is what takes the row off the device list.
    """
    jtis = list(qs.values_list("refresh_jti", flat=True)[:500])
    for jti in jtis:
        try:
            cache.set(_revoked_key(str(jti)), "1", timeout=int(timedelta(days=8).total_seconds()))
        except Exception:
            pass
    qs.update(revoked_at=timezone.now())
    return len(jtis)


class SessionListView(APIView):
    """GET ``/api/auth/sessions/`` — the devices signed in to this account right now.

    Live rows only. A refresh ROTATES on every renewal: the old row is revoked and a new one
    written, so an account's history is one row per renewal, not one per device — 176 students
    on production had thirteen or more, one had 342, and the profile listed fifty of them with
    raw user-agent strings. The unrevoked row at the head of each chain is the device. A row
    older than the refresh lifetime is a device that stopped coming back: its token can no
    longer renew, so it is not signed in anywhere and is left off too.

    ``is_current`` marks the row this browser holds, listed first.
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]

    def get(self, request):
        lifetime = settings.SIMPLE_JWT.get("REFRESH_TOKEN_LIFETIME") or timedelta(weeks=1)
        current = _current_refresh_jti(request)
        qs = RefreshSession.objects.filter(
            user=request.user,
            revoked_at__isnull=True,
            created_at__gte=timezone.now() - lifetime,
        ).order_by("-last_seen_at", "-id")[:50]
        rows = []
        for s in qs:
            rows.append(
                {
                    "id": s.id,
                    "created_at": s.created_at.isoformat() if s.created_at else None,
                    "last_seen_at": s.last_seen_at.isoformat() if s.last_seen_at else None,
                    "ip": s.ip,
                    "user_agent": s.user_agent,
                    "revoked_at": s.revoked_at.isoformat() if s.revoked_at else None,
                    "is_current": bool(current) and s.refresh_jti == current,
                }
            )
        # Stable: the current device first, the rest still most recently seen first.
        rows.sort(key=lambda row: not row["is_current"])
        return Response({"sessions": rows}, status=status.HTTP_200_OK)


class RevokeAllSessionsView(APIView):
    """POST ``/api/auth/sessions/revoke_all/`` — sign out everywhere, or everywhere else.

    ``{"keep_current": true}`` signs out every OTHER device: the row this browser renews with
    stays live and its cookies are left alone. Without it every session goes, this one
    included, and the response clears this browser's cookies — the original behaviour.

    If the current session cannot be identified (no refresh cookie), "everywhere else" cannot
    be told apart from "everywhere", and the safe reading of a sign-out is the wider one: all
    rows are revoked, the cookies cleared, and ``kept_current`` says false so the client knows
    it has been signed out too.
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]

    def post(self, request):
        keep_value = (request.data or {}).get("keep_current")
        keep_current = keep_value is True or str(keep_value).strip().lower() in ("1", "true", "yes")
        current = _current_refresh_jti(request) if keep_current else None
        qs = RefreshSession.objects.filter(user=request.user, revoked_at__isnull=True)
        if current:
            qs = qs.exclude(refresh_jti=current)
        revoked = _revoke_session_rows(qs)
        log_security_event(
            user_id=int(request.user.pk),
            event_type="session_revoke_others" if current else "session_revoke_all",
            request=request,
            detail={"sessions": revoked},
            severity="info",
        )
        resp = Response({"ok": True, "revoked": revoked, "kept_current": bool(current)}, status=status.HTTP_200_OK)
        if not current:
            clear_auth_cookies(response=resp, request=request)
        return resp


class RevokeSessionView(APIView):
    permission_classes = [IsAuthenticatedAndNotFrozen]

    def post(self, request, session_id: int):
        s = RefreshSession.objects.filter(pk=session_id, user=request.user).first()
        if not s:
            return Response({"detail": "Session not found."}, status=status.HTTP_404_NOT_FOUND)
        if s.revoked_at is None:
            RefreshSession.objects.filter(pk=s.pk).update(revoked_at=timezone.now())
            try:
                cache.set(_revoked_key(str(s.refresh_jti)), "1", timeout=int(timedelta(days=8).total_seconds()))
            except Exception:
                pass
            log_security_event(
                user_id=int(request.user.pk),
                event_type="session_revoke",
                request=request,
                detail={"session_id": int(session_id), "jti": str(s.refresh_jti)[:16]},
                severity="info",
            )
        return Response({"ok": True}, status=status.HTTP_200_OK)


class ChangePasswordView(APIView):
    """POST ``/api/auth/password/change/`` — a signed-in user replaces their own password.

    Body: ``{"current_password": "...", "new_password": "..."}``. Errors come back keyed by
    field, the shape DRF serializers use, so the form can put each message under its input.

    Under ``/api/auth/`` for the same reason as email verification: ``access.host_guard`` lets
    that prefix through on every console.

    The current password is required even though the request is already authenticated: a
    session left open on a shared classroom computer must not be enough to take the account for
    good. The new one goes through ``AUTH_PASSWORD_VALIDATORS``, like every other place a
    password is set.

    On success every OTHER device is signed out — whoever else holds a session is exactly who a
    password change is meant to lock out — and this browser stays in. Signed-out devices stop at
    their next renewal. A native app, which carries no refresh cookie, cannot be told apart from
    the others and is signed out with them.
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]
    throttle_classes = [PasswordChangeThrottle]

    def post(self, request):
        user = request.user
        data = request.data or {}
        current_password = str(data.get("current_password") or "")
        new_password = str(data.get("new_password") or "")

        missing = {}
        if not current_password:
            missing["current_password"] = ["Enter your current password."]
        if not new_password:
            missing["new_password"] = ["Enter a new password."]
        if missing:
            return Response(missing, status=status.HTTP_400_BAD_REQUEST)

        if not user.has_usable_password() or not user.check_password(current_password):
            log_security_event(
                user_id=int(user.pk),
                event_type="password_change_failed",
                request=request,
                detail={"reason": "current_password"},
                severity="warning",
            )
            return Response(
                {"current_password": ["That isn't your current password."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if new_password == current_password:
            return Response(
                {"new_password": ["Choose a password that is different from your current one."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as exc:
            return Response({"new_password": list(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        current = _current_refresh_jti(request)
        with transaction.atomic():
            user.set_password(new_password)
            user.last_password_change = timezone.now()
            user.security_step_up_required_until = None
            user.save(update_fields=["password", "last_password_change", "security_step_up_required_until"])
            others = RefreshSession.objects.filter(user=user, revoked_at__isnull=True)
            if current:
                others = others.exclude(refresh_jti=current)
            signed_out = _revoke_session_rows(others)

        log_security_event(
            user_id=int(user.pk),
            event_type="password_change",
            request=request,
            detail={"signed_out_sessions": signed_out},
            severity="info",
        )
        return Response(
            {
                "ok": True,
                "signed_out_sessions": signed_out,
                "last_password_change": user.last_password_change.isoformat(),
            },
            status=status.HTTP_200_OK,
        )


class ClientAuthTelemetryIngestView(APIView):
    """
    Best-effort batch sink for SPA auth concurrency telemetry (logs + Prometheus-friendly counters).

    Responses are deliberately tiny; ingestion is gated by Api CSRF middleware for /api/auth/*.
    Payload is aggregates + recent client events — no persisted PII requirement.
    """

    # Truly anonymous best-effort ingest. Stale JWT cookies generated thousands of
    # 401 log entries on every page navigation while logged-out users had the SPA open
    # — auth provides no value here (no user identity used downstream).
    authentication_classes = []
    permission_classes = []
    parser_classes = [JSONParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "client_auth_telemetry"
    MAX_BODY_BYTES = 262_144

    def post(self, request):
        try:
            declared = int(request.META.get("CONTENT_LENGTH") or "0") or 0
        except (TypeError, ValueError):
            declared = 0
        raw_len = declared if declared > 0 else len(request.body or b"")

        if raw_len > self.MAX_BODY_BYTES:
            return Response(
                {"detail": "Payload too large."},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )

        body = request.data if isinstance(request.data, dict) else {}
        ok, err_code = validate_client_auth_telemetry_body(body)
        if not ok:
            security_metric_incr("client_auth_telemetry_rejected_total")
            return Response({"detail": "Invalid payload.", "code": err_code}, status=status.HTTP_400_BAD_REQUEST)

        events = body.get("events") or []
        events_len = len(events) if isinstance(events, list) else 0
        client_ts = int(body.get("client_ts") or 0)
        now_ms = int(time.time() * 1000)
        anomaly_flags = score_telemetry_anomalies(body, events_len, client_ts, now_ms)

        security_metric_incr("client_auth_telemetry_batches_total")

        correlation_headers = {
            "x_mastersat_auth_boot": request.META.get("HTTP_X_MASTERSAT_AUTH_BOOT"),
            "x_mastersat_auth_loss_active": request.META.get("HTTP_X_MASTERSAT_AUTH_LOSS_ACTIVE"),
            "x_mastersat_auth_loss_ver": request.META.get("HTTP_X_MASTERSAT_AUTH_LOSS_VER"),
            "x_mastersat_auth_recovery_ver": request.META.get("HTTP_X_MASTERSAT_AUTH_RECOVERY_VER"),
            "x_mastersat_auth_loss_reason": request.META.get("HTTP_X_MASTERSAT_AUTH_LOSS_REASON"),
            "x_mastersat_me_guard_depth": request.META.get("HTTP_X_MASTERSAT_ME_GUARD_DEPTH"),
        }
        log_payload = {
            "schema": body.get("schema"),
            "events_len": events_len,
            "client_ts": client_ts,
            "snapshot": body.get("snapshot"),
            "correl": body.get("correl"),
            "headers": correlation_headers,
            "anomaly_flags": anomaly_flags,
        }
        if anomaly_flags:
            security_metric_incr("client_auth_telemetry_anomaly_batches_total")
            escalate_on_telemetry_anomaly(request, anomaly_flags)
            logger.warning("client_auth_telemetry ingest suspicious %s", log_payload)
        else:
            logger.info("client_auth_telemetry ingest ok %s", log_payload)

        return Response(status=status.HTTP_204_NO_CONTENT)


_KIND_FILTERS = {
    "centre": Q(role=acc_const.ROLE_STUDENT, is_frozen=False),
    "public": Q(role=acc_const.ROLE_PUBLIC_STUDENT, is_frozen=False),
    "frozen_debt": Q(is_frozen=True, frozen_reason="lcup_debt"),
    "frozen_admin": Q(is_frozen=True, role__in=acc_const.LEARNER_ROLES) & ~Q(frozen_reason="lcup_debt"),
}


class UserListView(generics.ListAPIView):
    serializer_class = UserSerializer
    permission_classes = [HasManageUsersOrAssignTestAccess]

    def list(self, request, *args, **kwargs):
        """
        Defensive wrapper: this endpoint is heavily used by the admin console.
        If a production schema/config drift causes an exception, return a structured 500 so
        staff can report the exact failure quickly (backend logs also capture traceback).
        """
        try:
            return super().list(request, *args, **kwargs)
        except Exception as exc:
            actor = getattr(request, "user", None)
            role = normalized_role(actor)
            logger.exception(
                "users.list failed actor_id=%s role=%s host=%s path=%s",
                getattr(actor, "pk", None),
                role,
                getattr(request, "get_host", lambda: "")(),
                getattr(request, "path", ""),
            )
            # Only reveal exception details to superusers / super_admin (staff console only).
            reveal = bool(getattr(actor, "is_superuser", False) or role == acc_const.ROLE_SUPER_ADMIN)
            body = {"detail": "Xatolik yuz berdi: foydalanuvchilar yuklanmadi."}
            if reveal:
                body["error"] = exc.__class__.__name__
                body["message"] = str(exc)
            return Response(body, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def get_queryset(self):
        # Annotated so the ops console can show how much work each account holds without
        # five queries per row — it is the only signal that separates two same-name rows
        # before verifications accumulate, and it is the delete blast radius.
        qs = with_activity_counts(manageable_users_queryset(self.request.user))

        # `?role=` narrows the directory. It is filtered HERE rather than by the caller
        # because a client-side filter over an unpaginated directory ships every account in
        # the school to draw a list of two — and because a query parameter this endpoint
        # silently ignored is a trap: the support console asked for support teachers, got
        # everybody, and looked like a UI bug rather than a missing filter.
        #
        # Unknown values narrow to nothing rather than being ignored, for the same reason:
        # answering a filter you did not apply with a full directory is the failure mode
        # this exists to remove.
        role = (self.request.query_params.get("role") or "").strip().lower()
        if role:
            qs = qs.filter(role=role)
        # `?kind=` is the /ops split (users.audience.kind_of), and like `?role=` an unknown value
        # narrows to nothing rather than being ignored.
        kind = (self.request.query_params.get("kind") or "").strip().lower()
        if kind:
            qs = qs.filter(_KIND_FILTERS[kind]) if kind in _KIND_FILTERS else qs.none()
        return qs

class UserCreateView(generics.CreateAPIView):
    serializer_class = UserSerializer
    permission_classes = [HasManageUsers]

    def perform_create(self, serializer):
        user = serializer.save()
        actor = self.request.user
        logger.info(
            "user_created target_id=%s email=%s role=%s actor_id=%s is_superuser=%s",
            user.pk,
            user.email,
            user.role,
            getattr(actor, "pk", None),
            getattr(actor, "is_superuser", False)
            or normalized_role(actor) == acc_const.ROLE_SUPER_ADMIN,
        )


class UserUpdateView(generics.UpdateAPIView):
    serializer_class = UserSerializer
    permission_classes = [HasManageUsers]
    queryset = User.objects.all()

    def get_queryset(self):
        # Scope to the actor's manageable set so a subject-scoped manager cannot
        # update users outside their subject (out-of-scope targets 404).
        return manageable_users_queryset(self.request.user)

    def get_object(self):
        # Seeing an account is not changing it: an admin sees the owner in the Staff list, but only
        # the owner changes an owner's (or another admin's) password, phone, role or freeze.
        target = super().get_object()
        refuse_unless_may_change(self.request.user, target)
        return target

    def perform_update(self, serializer):
        before = admin_audit.snapshot(serializer.instance)
        super().perform_update(serializer)
        inst = serializer.instance
        admin_audit.log_admin_update(
            request=self.request, user=inst, before=before,
            password_changed=bool(serializer.validated_data.get("password")),
        )
        actor = self.request.user
        logger.info(
            "user_updated target_id=%s role=%s subject=%s actor_id=%s is_superuser=%s",
            inst.pk,
            inst.role,
            getattr(inst, "subject", None),
            getattr(actor, "pk", None),
            getattr(actor, "is_superuser", False)
            or normalized_role(actor) == acc_const.ROLE_SUPER_ADMIN,
        )


class UserDeleteView(generics.DestroyAPIView):
    permission_classes = [HasManageUsers]
    queryset = User.objects.all()

    def get_queryset(self):
        # Scope to the actor's manageable set so a subject-scoped manager cannot
        # delete users outside their subject (out-of-scope targets 404).
        return manageable_users_queryset(self.request.user)

    def get_object(self):
        target = super().get_object()
        refuse_unless_may_change(self.request.user, target)
        return target

    def perform_destroy(self, instance):
        actor = self.request.user
        logger.info(
            "user_deleted target_id=%s email=%s actor_id=%s is_superuser=%s",
            instance.pk,
            instance.email,
            getattr(actor, "pk", None),
            getattr(actor, "is_superuser", False)
            or normalized_role(actor) == acc_const.ROLE_SUPER_ADMIN,
        )
        super().perform_destroy(instance)


class UserBulkActionView(APIView):
    """Apply a management action to many users at once (admin console).

    Body: ``{"action": "freeze|unfreeze|delete", "ids": [..]}``.
    Scope-safe: an actor may only affect users that ``manageable_users_queryset``
    would return for them, so a subject-scoped teacher cannot touch out-of-scope
    accounts. Returns a per-id ``results`` list so the UI can report partial
    outcomes; out-of-scope and missing ids are reported identically (no leak).
    """

    permission_classes = [HasManageUsers]

    def post(self, request, *args, **kwargs):
        ser = UserBulkActionSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        action = ser.validated_data["action"]
        ids = ser.validated_data["ids"]

        actor = request.user
        actor_id = getattr(actor, "pk", None)
        is_super = getattr(actor, "is_superuser", False) or normalized_role(actor) == acc_const.ROLE_SUPER_ADMIN
        allowed = manageable_users_queryset(actor)

        # De-duplicate while preserving request order.
        ordered_ids = list(dict.fromkeys(ids))

        results = []
        affected = 0
        skipped = 0
        for uid in ordered_ids:
            if uid == actor_id:
                results.append({"id": uid, "ok": False, "error": "o'z akkauntingizga bu amalni qo'llab bo'lmaydi"})
                skipped += 1
                continue
            target = allowed.filter(pk=uid).first()
            if target is None:
                results.append({"id": uid, "ok": False, "error": "topilmadi yoki ruxsatingiz doirasida emas"})
                skipped += 1
                continue
            if not may_change_account(actor, target):
                results.append({"id": uid, "ok": False, "error": "bu akkauntni faqat ega o'zgartira oladi"})
                skipped += 1
                continue
            try:
                # Recorded only when the state actually changed, and after the commit: a failed audit
                # write inside the block would mark it for rollback and silently undo the freeze.
                audit = None
                with transaction.atomic():
                    # A staff freeze is the staff's: clearing frozen_reason keeps the lc-up
                    # sync from lifting it as "debt paid".
                    if action == "freeze":
                        was = target.is_frozen
                        target.is_frozen, target.frozen_reason = True, ""
                        target.save(update_fields=["is_frozen", "frozen_reason"])
                        if not was:
                            audit = (admin_audit.ADMIN_FREEZE, {})
                        results.append({"id": uid, "ok": True, "is_frozen": True})
                    elif action == "unfreeze":
                        was, was_reason = target.is_frozen, target.frozen_reason
                        target.is_frozen, target.frozen_reason = False, ""
                        target.save(update_fields=["is_frozen", "frozen_reason"])
                        if was:
                            audit = (admin_audit.ADMIN_UNFREEZE, {"was_reason": was_reason or ""})
                        results.append({"id": uid, "ok": True, "is_frozen": False})
                    else:  # delete
                        email = target.email
                        target.delete()
                        logger.info(
                            "user_deleted target_id=%s email=%s actor_id=%s is_superuser=%s bulk=1",
                            uid,
                            email,
                            actor_id,
                            is_super,
                        )
                        results.append({"id": uid, "ok": True, "deleted": True})
                if audit:
                    admin_audit.log_admin_action(request=request, user_id=uid, event_type=audit[0], **audit[1])
                affected += 1
            except ProtectedError:
                # A user who authored a classroom, assignment, journal or question bank
                # entry cannot be hard-deleted. Reporting the generic message below sent
                # staff hunting with no idea what was holding the row.
                blocking = blocking_protected_relations(target)
                logger.info(
                    "user_bulk_action delete blocked uid=%s actor_id=%s blocking=%s",
                    uid, actor_id, blocking,
                )
                results.append({
                    "id": uid,
                    "ok": False,
                    "error": (
                        "o'chirib bo'lmaydi: bu akkauntga bog'langan yozuvlar bor ("
                        + (", ".join(blocking) if blocking else "himoyalangan yozuvlar")
                        + "). Uning o'rniga muzlating."
                    ),
                })
                skipped += 1
            except Exception:  # defensive: one bad row must not fail the batch
                logger.exception("user_bulk_action item failed uid=%s action=%s", uid, action)
                results.append({"id": uid, "ok": False, "error": "amal bajarilmadi"})
                skipped += 1

        logger.info(
            "user_bulk_action actor_id=%s is_superuser=%s action=%s requested=%s affected=%s skipped=%s",
            actor_id,
            is_super,
            action,
            len(ordered_ids),
            affected,
            skipped,
        )
        return Response({"action": action, "results": results}, status=status.HTTP_200_OK)


class UserRegistrationView(generics.CreateAPIView):
    serializer_class = UserSerializer
    # Truly public: stale/invalid JWT cookies must not 401 this — the /register page polls it.
    authentication_classes = []
    permission_classes = []
    throttle_classes = [RegistrationRateThrottle]


class UserMeView(generics.RetrieveUpdateAPIView):
    serializer_class = UserMeSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_permissions(self):
        # A FROZEN student must still be able to READ their own identity: the
        # frontend boots the dashboard shell from ``/users/me`` and, seeing
        # ``is_frozen=True``, renders the non-dismissible frozen overlay. Every
        # *other* endpoint stays blocked by the global ``IsAuthenticatedAndNotFrozen``
        # default, and WRITES to ``/users/me`` (profile edits) remain blocked for
        # frozen users — the overlay is the only thing they may interact with.
        if self.request.method in SAFE_METHODS:
            return [IsAuthenticated()]
        return [IsAuthenticatedAndNotFrozen()]

    def get_object(self):
        return self.request.user


class ExamDateOptionListView(generics.ListAPIView):
    """Active exam dates for student profile dropdown."""

    permission_classes = [IsAuthenticatedAndNotFrozen]
    serializer_class = ExamDateOptionPublicSerializer

    def get_queryset(self):
        # Only upcoming dates are offered to students — past exams are filtered out.
        today = timezone.localdate()
        return (
            ExamDateOption.objects.filter(is_active=True, exam_date__gte=today)
            .order_by("sort_order", "exam_date")
        )


class ExamDateOptionAdminListCreateView(generics.ListCreateAPIView):
    permission_classes = [HasManageUsers]
    serializer_class = ExamDateOptionSerializer
    queryset = ExamDateOption.objects.all().order_by("sort_order", "exam_date")


class ExamDateOptionAdminDetailView(generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [HasManageUsers]
    serializer_class = ExamDateOptionSerializer
    queryset = ExamDateOption.objects.all()


def _console_refusal_for(request, user):
    """Refuse a sign-in that lands on the wrong console, or ``None`` to let it through.

    Extracted because this rule was enforced on the PASSWORD path only. Google and Telegram
    sign-in minted tokens without ever asking, so a support teacher signing in with Google on
    the main site sailed through and landed on the student experience — which is what "I still
    cannot get into the teacher panel" turned out to be. They were signed in the whole time, on
    the wrong site, with nothing telling them the portal existed.

    Every path that mints a token has to answer this the same way, or the rule is decoration
    and the one that skips it becomes the way in.
    """
    console = str(getattr(request, "lms_console", "") or "").strip().lower()
    role = str(getattr(user, "role", "") or "").strip().lower()
    if console == "teacher" and role not in acc_const.TEACHER_PORTAL_ROLES:
        return Response(
            {"detail": "You do not have permission to access the Teacher Portal."},
            status=status.HTTP_403_FORBIDDEN,
        )
    # Support teachers belong on the portal for the same reason teachers do: the main site is
    # the student experience, and its classroom pages force the consumer view.
    if console == "main" and role in acc_const.SUBJECT_SCOPED_STAFF_ROLES:
        return Response(
            {"detail": "Teachers must sign in at the Teacher Portal: https://teacher.mastersat.uz"},
            status=status.HTTP_403_FORBIDDEN,
        )
    # The admin panel is the desk's (owner, 2026-11-12: teachers do not enter it). Their classes,
    # homework and grading are all in the Teacher Portal.
    if console == "admin" and role in acc_const.SUBJECT_SCOPED_STAFF_ROLES and not getattr(user, "is_superuser", False):
        return Response(
            {"detail": "The admin panel is for the desk. Teachers sign in at the Teacher Portal: https://teacher.mastersat.uz"},
            status=status.HTTP_403_FORBIDDEN,
        )
    if refused_on_native_app(request, user):
        return Response({"detail": NATIVE_APP_REFUSAL}, status=status.HTTP_403_FORBIDDEN)
    return None


class GoogleAuthView(APIView):
    # Truly public: must not 401 on stale JWT (the /login page polls this).
    authentication_classes = []
    permission_classes = []

    def post(self, request):
        try:
            from google.oauth2 import id_token
            from google.auth.transport import requests as google_requests
        except Exception:
            return Response(
                {"detail": "Google auth dependencies are not installed on server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        credential = request.data.get("credential")
        if not credential:
            return Response({"detail": "Missing Google credential."}, status=status.HTTP_400_BAD_REQUEST)

        # An unset client id must DISABLE Google sign-in, never weaken it: passing
        # audience=None makes verify_oauth2_token skip the audience check entirely, so
        # any Google-signed token minted for any other OAuth client would be accepted
        # and logged in as whoever owns the matching email. Same contract as the
        # Telegram path (_verified_telegram_oidc_payload).
        client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
        if not client_id:
            return Response(
                {"detail": "Google sign-in is not configured on the server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        try:
            payload = id_token.verify_oauth2_token(credential, google_requests.Request(), audience=client_id)
        except Exception:
            return Response({"detail": "Invalid Google token."}, status=status.HTTP_400_BAD_REQUEST)

        email = (payload.get("email") or "").strip().lower()
        if not email:
            return Response({"detail": "Google account has no email."}, status=status.HTTP_400_BAD_REQUEST)

        if payload.get("email_verified") is False:
            return Response({"detail": "Google email is not verified."}, status=status.HTTP_400_BAD_REQUEST)

        first_name = (request.data.get("first_name") or payload.get("given_name") or "").strip()
        last_name = (request.data.get("last_name") or payload.get("family_name") or "").strip()
        username = (request.data.get("username") or "").strip()

        missing_fields = []
        if len(first_name) < 3:
            missing_fields.append("first_name")
        if len(last_name) < 3:
            missing_fields.append("last_name")

        if missing_fields:
            return Response(
                {
                    "detail": "Missing required profile fields.",
                    "missing_fields": missing_fields,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = User.objects.filter(email__iexact=email).first()
        if not user:
            if username and len(username) < 3:
                return Response({"detail": "Username must be at least 3 characters."}, status=status.HTTP_400_BAD_REQUEST)

            if not username:
                local = re.sub(r"[^a-zA-Z0-9_]", "", email.split("@")[0]) or "student"
                base = local[:30]
                candidate = base
                i = 1
                while User.objects.filter(username__iexact=candidate).exists():
                    candidate = f"{base}{i}"
                    i += 1
                username = candidate
            elif User.objects.filter(username__iexact=username).exists():
                return Response({"detail": "Username already exists."}, status=status.HTTP_400_BAD_REQUEST)

            user = User.objects.create_user(
                email=email,
                username=username,
                first_name=first_name,
                last_name=last_name,
                role=self_signup_role(),
                password=__import__("secrets").token_urlsafe(32),
            )
        else:
            updated = False
            if not user.first_name and first_name:
                user.first_name = first_name
                updated = True
            if not user.last_name and last_name:
                user.last_name = last_name
                updated = True
            if updated:
                user.save(update_fields=["first_name", "last_name"])

        # Same console rule the password path applies — see `_console_refusal_for`. Checked
        # after the account is resolved and BEFORE any token is minted, so a refusal never
        # hands out credentials it is about to reject.
        denied = _console_refusal_for(request, user)
        if denied is not None:
            return denied

        clear_security_step_up(user_id=user.pk)

        refresh = RefreshToken.for_user(user)
        body = {
            "refresh": str(refresh),
            "access": str(refresh.access_token),
            "is_admin": user.is_admin,
            "role": user.role,
            "subject": _subject_for_auth_response(user),
            # The access reading — the owner's test accounts sign in unfrozen (#309).
            "is_frozen": is_frozen_for_access(user),
            "permissions": sorted(get_effective_permission_codenames(user)),
        }
        resp = Response(body, status=status.HTTP_200_OK)
        try:
            set_auth_cookies(
                response=resp,
                request=request,
                access=str(body["access"]),
                refresh=str(body["refresh"]),
                remember_me=True,
            )
            include_tokens = str(request.query_params.get("include_tokens") or "").lower() in ("1", "true", "yes")
            if not include_tokens:
                resp.data.pop("access", None)
                resp.data.pop("refresh", None)
        except Exception:
            pass
        return resp


class TelegramWidgetConfigView(APIView):
    """Public: tells the frontend whether Telegram OIDC login is configured and
    exposes the ``client_id`` (== Telegram bot id) and ``start_url`` for the OAuth flow.

    Truly public — must not 401 on stale cookies (the /login page polls this and an old
    JWT cookie would otherwise put the page into a refresh loop).
    """

    authentication_classes = []
    permission_classes = []

    def get(self, request):
        token = getattr(settings, "TELEGRAM_BOT_TOKEN", "") or ""
        if not token:
            return Response({"enabled": False, "bot_username": None, "client_id": None, "start_url": None})
        client_id = _telegram_oidc_client_id()
        client_secret = _telegram_oidc_client_secret()
        if not client_id:
            return Response({"enabled": False, "bot_username": None, "client_id": None, "start_url": None})
        username = _effective_telegram_bot_username()
        # If the client_secret + redirect_uri are configured, server-mediated OAuth is available.
        start_url = "/api/users/telegram/start/" if (client_secret and _telegram_oidc_redirect_uri()) else None
        return Response({
            "enabled": True,
            "bot_username": username or None,
            "client_id": client_id,
            "start_url": start_url,
        })


class TelegramLinkView(APIView):
    """Link Telegram to the currently logged-in account (profile «Connect Telegram»).
    Accepts ``{id_token}`` from the new OIDC SDK."""

    permission_classes = [IsAuthenticatedAndNotFrozen]

    def post(self, request):
        claims, err = _verified_telegram_oidc_payload(request.data)
        if err is not None:
            return err
        try:
            tg_id = telegram_user_id_from_claims(claims)
        except TelegramOIDCError:
            return Response({"detail": "Invalid Telegram user id."}, status=status.HTTP_400_BAD_REQUEST)

        if User.objects.filter(telegram_id=tg_id).exclude(pk=request.user.pk).exists():
            return Response(
                {"detail": "This Telegram account is already linked to another user."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = request.user
        if user.telegram_id is not None and user.telegram_id != tg_id:
            return Response(
                {"detail": "Your account is already linked to a different Telegram account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        phone_err = _apply_telegram_phone_from_claims(user, claims)
        if phone_err is not None:
            return phone_err
        user.telegram_id = tg_id
        user.save(update_fields=["telegram_id"])
        return Response(UserMeSerializer(user, context={"request": request}).data, status=status.HTTP_200_OK)


class TelegramAuthView(APIView):
    """Telegram OIDC login: verify ``id_token`` (oauth.telegram.org JWT), upsert user, issue JWT cookies."""

    # Truly public: must not 401 on stale JWT — same reason as the other auth-entry endpoints.
    authentication_classes = []
    permission_classes = []

    def post(self, request):
        # New OIDC path: verify the id_token signed by oauth.telegram.org against JWKS.
        claims, err = _verified_telegram_oidc_payload(request.data)
        if err is not None:
            return err

        try:
            tg_id = telegram_user_id_from_claims(claims)
        except TelegramOIDCError:
            return Response({"detail": "Invalid Telegram user id."}, status=status.HTTP_400_BAD_REQUEST)

        # OIDC claims: "name" is the display name, "preferred_username" is the @handle.
        raw_fn, raw_ln = _telegram_names_from_claims(claims)
        tg_username = (str(claims.get("preferred_username") or "")).strip()
        username = (request.data.get("username") or "").strip()
        if username and len(username) < 3:
            return Response({"detail": "Username must be at least 3 characters."}, status=status.HTTP_400_BAD_REQUEST)

        # telegram_id is the only identity Telegram gives us — it supplies no address, so
        # a new account starts with email=None and is asked for one by the completion
        # form. Mirrors _upsert_user_from_telegram_claims.
        user = User.objects.filter(telegram_id=tg_id).first()
        if not user:
            if username and User.objects.filter(username__iexact=username).exists():
                return Response({"detail": "Username already exists."}, status=status.HTTP_400_BAD_REQUEST)
            try:
                user = _create_telegram_user(
                    email=None,
                    base_username=username or tg_username or f"tg{tg_id}",
                    first_name=raw_fn,
                    last_name=raw_ln,
                )
            except IntegrityError:
                return Response(
                    {"detail": "Could not create the account. Please try again."},
                    status=status.HTTP_409_CONFLICT,
                )
        else:
            _backfill_telegram_names(user, raw_fn, raw_ln)

        phone_err = _apply_telegram_phone_from_claims(user, claims)
        if phone_err is not None:
            return phone_err
        user.telegram_id = tg_id
        user.save(update_fields=["telegram_id"])

        # Same console rule the password path applies — see `_console_refusal_for`. Checked
        # after the account is resolved and BEFORE any token is minted, so a refusal never
        # hands out credentials it is about to reject.
        denied = _console_refusal_for(request, user)
        if denied is not None:
            return denied

        clear_security_step_up(user_id=user.pk)

        refresh = RefreshToken.for_user(user)
        body = {
            "refresh": str(refresh),
            "access": str(refresh.access_token),
            "is_admin": user.is_admin,
            "role": user.role,
            "subject": _subject_for_auth_response(user),
            # The access reading — the owner's test accounts sign in unfrozen (#309).
            "is_frozen": is_frozen_for_access(user),
            "permissions": sorted(get_effective_permission_codenames(user)),
        }
        resp = Response(body, status=status.HTTP_200_OK)
        try:
            set_auth_cookies(
                response=resp,
                request=request,
                access=str(body["access"]),
                refresh=str(body["refresh"]),
                remember_me=True,
            )
            include_tokens = str(request.query_params.get("include_tokens") or "").lower() in ("1", "true", "yes")
            if not include_tokens:
                resp.data.pop("access", None)
                resp.data.pop("refresh", None)
        except Exception:
            pass
        return resp


# ─── Telegram OIDC authorization-code flow (server-mediated) ──────────────────

_TELEGRAM_OAUTH_STATE_COOKIE = "tg_oauth_state"
_TELEGRAM_OAUTH_STATE_TTL_S = 300  # 5 minutes


def _telegram_names_from_claims(claims) -> tuple[str, str]:
    """Split the OIDC ``name`` display string into ``(first, last)``.

    Returns ``""`` for anything Telegram did not give us. We deliberately do **not**
    substitute placeholders here. The old code wrote a literal ``"Telegram"`` /
    ``"User"`` (and copied ``first_name`` into ``last_name`` for one-word names), which
    is indistinguishable from a real name to every downstream emptiness check — so the
    row read as complete forever and the user was never asked to fix it. A blank field
    is honest and prompts the completion flow.
    """
    raw_name = (str(claims.get("name") or "")).strip()
    if " " in raw_name:
        raw_fn, raw_ln = raw_name.split(" ", 1)
        return raw_fn.strip(), raw_ln.strip()
    return raw_name, ""


def _unique_username(base: str, *, max_length: int = 30) -> str:
    """A username derived from ``base`` that no row holds case-insensitively."""
    base = (base or "").strip()[:max_length] or "user"
    candidate = base
    i = 1
    while User.objects.filter(username__iexact=candidate).exists():
        i += 1
        suffix = str(i)
        candidate = (base[: max(1, max_length - len(suffix))] + suffix)[:max_length]
    return candidate


def _create_telegram_user(*, email: str, base_username: str, first_name: str, last_name: str):
    """Create a Telegram-origin account, retrying when the username is taken mid-flight.

    ``_unique_username`` is check-then-insert, so two concurrent Telegram logins can
    resolve to the same candidate and one of them loses on the unique index. Retrying
    re-derives against the now-taken name instead of surfacing a 500.
    """
    last_error: IntegrityError | None = None
    for _ in range(3):
        try:
            with transaction.atomic():
                return User.objects.create_user(
                    email=email,
                    username=_unique_username(base_username),
                    first_name=first_name,
                    last_name=last_name,
                    role=self_signup_role(),
                    password=secrets.token_urlsafe(32),
                )
        except IntegrityError as exc:
            last_error = exc
    raise last_error


def _backfill_telegram_names(user, raw_fn: str, raw_ln: str) -> None:
    """Fill in names Telegram supplied, but only where ours are still blank."""
    updated = []
    if not (user.first_name or "").strip() and len(raw_fn) >= 3:
        user.first_name = raw_fn
        updated.append("first_name")
    if not (user.last_name or "").strip() and len(raw_ln) >= 3:
        user.last_name = raw_ln
        updated.append("last_name")
    if updated:
        user.save(update_fields=updated)


def _upsert_user_from_telegram_claims(claims, request):
    """Shared logic for TelegramAuthView.post and TelegramOAuthCallbackView.get.

    Returns (user, None) on success or (None, error_response) on failure.
    """
    try:
        tg_id = telegram_user_id_from_claims(claims)
    except TelegramOIDCError:
        return None, Response({"detail": "Invalid Telegram user id."}, status=status.HTTP_400_BAD_REQUEST)

    raw_fn, raw_ln = _telegram_names_from_claims(claims)
    tg_username = (str(claims.get("preferred_username") or "")).strip()
    # telegram_id is the only identity Telegram gives us; it supplies no address, so a
    # new account starts with email=None and the completion form asks for one.
    user = User.objects.filter(telegram_id=tg_id).first()
    if not user:
        try:
            user = _create_telegram_user(
                email=None,
                base_username=tg_username if len(tg_username) >= 3 else f"tg{tg_id}",
                first_name=raw_fn,
                last_name=raw_ln,
            )
        except IntegrityError:
            return None, Response(
                {"detail": "Could not create the account. Please try again."},
                status=status.HTTP_409_CONFLICT,
            )
    else:
        _backfill_telegram_names(user, raw_fn, raw_ln)

    phone_err = _apply_telegram_phone_from_claims(user, claims)
    if phone_err is not None:
        return None, phone_err
    user.telegram_id = tg_id
    user.save(update_fields=["telegram_id"])
    clear_security_step_up(user_id=user.pk)
    return user, None


class TelegramOAuthStartView(APIView):
    """Server-mediated OIDC start: redirect the browser to oauth.telegram.org with our client_id.

    If the request is already authenticated, the current user's id is embedded into the
    short-lived state cookie. The callback will then *link* Telegram to that account
    instead of creating a brand-new synthetic ``tg<id>@…`` user.
    """

    # Truly public — do not let a stale/invalid JWT cookie 401 the start endpoint.
    # The view soft-detects an authenticated user below via try/except so that anonymous
    # browsers still get redirected to Telegram without an error.
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        client_id = _telegram_oidc_client_id()
        client_secret = _telegram_oidc_client_secret()
        redirect_uri = _telegram_oidc_redirect_uri()
        if not (client_id and client_secret and redirect_uri):
            return Response(
                {"detail": "Telegram OIDC is not configured on the server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        import secrets as _secrets
        from django.core import signing

        state = _secrets.token_urlsafe(24)
        nonce = _secrets.token_urlsafe(24)
        next_path = request.GET.get("next") or "/"
        if not isinstance(next_path, str) or not next_path.startswith("/") or next_path.startswith("//"):
            next_path = "/"

        # Soft-detect an existing session WITHOUT raising on invalid cookies.
        # If valid → link mode (attach Telegram to that user).
        # If invalid/missing → login mode (find/create via Telegram id).
        link_user_id = None
        try:
            auth_result = CookieOrHeaderJWTAuthentication().authenticate(request)
            if auth_result is not None:
                u, _ = auth_result
                if u is not None and getattr(u, "is_authenticated", False):
                    link_user_id = int(u.pk)
        except Exception:
            link_user_id = None

        url = build_authorize_url(
            client_id=client_id,
            redirect_uri=redirect_uri,
            state=state,
            nonce=nonce,
        )
        resp = HttpResponseRedirect(url)
        # Signed payload so the callback can trust link_user_id (and detect tampering).
        signed = signing.dumps(
            {"s": state, "n": nonce, "next": next_path, "link_user_id": link_user_id},
            salt="telegram-oauth",
        )
        resp.set_cookie(
            _TELEGRAM_OAUTH_STATE_COOKIE,
            signed,
            max_age=_TELEGRAM_OAUTH_STATE_TTL_S,
            httponly=True,
            secure=not settings.DEBUG,
            samesite="Lax",
            path="/",
        )
        return resp


class TelegramOAuthCallbackView(APIView):
    """Server-mediated OIDC callback: exchange code → id_token, upsert user, set JWT cookies, redirect."""

    authentication_classes = []
    permission_classes = []

    def get(self, request):
        from django.core import signing

        cookie_val = request.COOKIES.get(_TELEGRAM_OAUTH_STATE_COOKIE) or ""
        try:
            saved = signing.loads(cookie_val, salt="telegram-oauth", max_age=_TELEGRAM_OAUTH_STATE_TTL_S) if cookie_val else {}
        except signing.BadSignature:
            saved = {}
        except Exception:
            saved = {}
        saved_state = str(saved.get("s") or "")
        next_path = saved.get("next") or "/"
        link_user_id = saved.get("link_user_id")
        if not isinstance(next_path, str) or not next_path.startswith("/") or next_path.startswith("//"):
            next_path = "/"

        if request.GET.get("error"):
            err_resp = HttpResponseRedirect(f"/login?tg_error={request.GET.get('error')}")
            err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
            return err_resp

        got_state = str(request.GET.get("state") or "")
        code = str(request.GET.get("code") or "")
        if not got_state or not saved_state or got_state != saved_state:
            err_resp = HttpResponseRedirect("/login?tg_error=state_mismatch")
            err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
            return err_resp
        if not code:
            err_resp = HttpResponseRedirect("/login?tg_error=missing_code")
            err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
            return err_resp

        client_id = _telegram_oidc_client_id()
        client_secret = _telegram_oidc_client_secret()
        redirect_uri = _telegram_oidc_redirect_uri()
        if not (client_id and client_secret and redirect_uri):
            err_resp = HttpResponseRedirect("/login?tg_error=server_misconfigured")
            err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
            return err_resp

        try:
            tokens = exchange_code_for_tokens(
                code=code,
                client_id=client_id,
                client_secret=client_secret,
                redirect_uri=redirect_uri,
            )
            claims = verify_telegram_id_token(
                str(tokens.get("id_token") or ""),
                expected_audience=client_id,
            )
        except TelegramOIDCError as exc:
            logger.warning("telegram_oidc_callback_failed reason=%s", str(exc)[:200])
            err_resp = HttpResponseRedirect("/login?tg_error=token_exchange_failed")
            err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
            return err_resp

        # Link mode: started while already authenticated → attach Telegram to existing account
        # instead of creating/finding a synthetic tg-user.
        if link_user_id is not None:
            try:
                tg_id = telegram_user_id_from_claims(claims)
            except TelegramOIDCError:
                err_resp = HttpResponseRedirect("/login?tg_error=invalid_tg_id")
                err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
                return err_resp

            existing_owner = User.objects.filter(telegram_id=tg_id).exclude(pk=int(link_user_id)).first()
            if existing_owner:
                err_resp = HttpResponseRedirect(f"{next_path}?tg_error=already_linked_to_another_account")
                err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
                return err_resp

            user = User.objects.filter(pk=int(link_user_id)).first()
            if not user:
                err_resp = HttpResponseRedirect("/login?tg_error=session_lost")
                err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
                return err_resp
            if user.telegram_id is not None and user.telegram_id != tg_id:
                err_resp = HttpResponseRedirect(f"{next_path}?tg_error=account_already_linked")
                err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
                return err_resp

            phone_err = _apply_telegram_phone_from_claims(user, claims)
            # Don't bail on phone collisions in link mode — just skip phone update.
            user.telegram_id = tg_id
            user.save(update_fields=["telegram_id"])
            resp = HttpResponseRedirect(f"{next_path}?tg_linked=1")
            resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
            return resp

        # Login mode: no current session — find or create the synthetic user.
        user, err = _upsert_user_from_telegram_claims(claims, request)
        if err is not None or user is None:
            err_resp = HttpResponseRedirect("/login?tg_error=user_upsert_failed")
            err_resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
            return err_resp

        refresh = RefreshToken.for_user(user)
        access = str(refresh.access_token)
        refresh_str = str(refresh)

        # A Telegram signup usually arrives with almost nothing: often no surname, some-
        # times not even a first name, and never an email — Telegram does not supply one.
        # Send those to the completion form instead of a dashboard, so the first thing a
        # new user does is give us a way to reach them. The AuthGuard banner would catch
        # them anyway; this just makes it the landing page rather than a strip on top of
        # a screen they have never seen. ``next_path`` is already constrained to a
        # site-relative path above, so round-tripping it here cannot open a redirect.
        landing = next_path
        if missing_profile_fields(user):
            landing = f"/complete-profile?{urlencode({'next': next_path})}"

        resp = HttpResponseRedirect(landing)
        try:
            set_auth_cookies(
                response=resp,
                request=request,
                access=access,
                refresh=refresh_str,
                remember_me=True,
            )
            jti = _jti_of_refresh(refresh_str)
            if jti:
                ip, ua = _session_fingerprint(request)
                RefreshSession.objects.update_or_create(
                    refresh_jti=jti,
                    defaults={"user": user, "revoked_at": None, "ip": ip, "user_agent": ua},
                )
        except Exception:
            pass
        resp.delete_cookie(_TELEGRAM_OAUTH_STATE_COOKIE, path="/")
        return resp


class RequestEmailCodeView(APIView):
    """POST ``/api/auth/email/request-code/`` — mail a 6-digit code to an address.

    Authenticated: you are claiming an address *for your own account*. Mounted under
    ``/api/auth/`` because ``access.host_guard`` lets that prefix through on every
    console unconditionally, while ``/api/users/`` is 403'd on the questions console
    and all but ``/me/`` on the teacher one.
    """

    throttle_classes = [EmailVerifyPerTargetThrottle, EmailVerifyPerUserThrottle]

    def post(self, request):
        target = normalize_email((request.data or {}).get("email"))
        if not target:
            return Response({"detail": "Email is required."}, status=status.HTTP_400_BAD_REQUEST)

        outcome, code, claim = issue_code(request.user, target)
        if outcome == ERR_NOT_DELIVERABLE:
            return Response(
                {"detail": "Enter a real email address.", "code": ERR_NOT_DELIVERABLE},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if outcome == ERR_TAKEN_VERIFIED:
            return Response(
                {
                    "detail": "This email is already confirmed on another account. "
                              "Sign in with it, or ask an administrator for help.",
                    "code": ERR_TAKEN_VERIFIED,
                },
                status=status.HTTP_409_CONFLICT,
            )

        delivered = deliver_code(claim, code)
        # 202 regardless of delivery: reporting per-address success would turn this into
        # a mailbox-existence oracle, and the client's next step is the same either way.
        return Response(
            {"detail": "If that address can receive mail, a code is on its way.",
             "expires_in_minutes": EmailClaim.TTL_MINUTES,
             "delivered": bool(delivered) if settings.DEBUG else None},
            status=status.HTTP_202_ACCEPTED,
        )


class ConfirmEmailCodeView(APIView):
    """POST ``/api/auth/email/confirm-code/`` — prove control and take the address."""

    throttle_classes = [EmailConfirmThrottle]

    def post(self, request):
        data = request.data or {}
        target = normalize_email(data.get("email"))
        code = str(data.get("code") or "").strip()
        if not target or not code:
            return Response(
                {"detail": "Email and code are required."}, status=status.HTTP_400_BAD_REQUEST
            )

        outcome, detail = confirm_code(request.user, target, code)
        if outcome == OK:
            return Response(
                {"detail": "Email confirmed.", "email": detail.get("email"), "email_verified": True},
                status=status.HTTP_200_OK,
            )

        bodies = {
            ERR_NO_CLAIM: ("No pending request for that address. Request a new code.", status.HTTP_400_BAD_REQUEST),
            ERR_EXPIRED: ("That code has expired. Request a new one.", status.HTTP_400_BAD_REQUEST),
            ERR_BAD_CODE: ("That code is not correct.", status.HTTP_400_BAD_REQUEST),
            ERR_TAKEN_UNVERIFIED: (
                "This email belongs to another account. An administrator has to move it.",
                status.HTTP_409_CONFLICT,
            ),
        }
        message, http_status = bodies.get(outcome, ("Could not confirm that code.", status.HTTP_400_BAD_REQUEST))
        body = {"detail": message, "code": outcome}
        if "attempts_remaining" in detail:
            body["attempts_remaining"] = detail["attempts_remaining"]
        return Response(body, status=http_status)

"""Sozlamalar › Lavozimlar and Umumiy (part 5 of leaving lc-up, owner 2026-12-03): read-only views of what the centre
already keeps. Nothing here is a new setting: the roles and their presets are ``role_permissions_matrix``, the switches
are the server's environment (each read through its app's ``conf``), the branches are ``classes.Branch``. Changing any
of them happens where it already does — a person's ticks on their staff page, the SMS switches on /ops/sms, the
branches on /ops/branches, the rest in the server's ``.env``. Both views are the owner's (``manage_staff``).
"""

from __future__ import annotations

from email.utils import parseaddr
from types import SimpleNamespace

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from rest_framework.response import Response
from rest_framework.views import APIView

from . import constants as C
from .models import UserPermission
from .permissions import Requires
from .services import normalized_role, role_permissions_matrix

User = get_user_model()

#: The staff roles in the order the page lists them: the owner, the desk, the teaching team, the test staff.
STAFF_ROLE_ORDER = (
    C.ROLE_SUPER_ADMIN,
    C.ROLE_ADMIN,
    C.ROLE_ACCOUNTANT,
    C.ROLE_TEACHER,
    C.ROLE_SUPPORT_TEACHER,
    C.ROLE_TEST_ADMIN,
    C.ROLE_TEST_AUDITOR,
)
#: Every permission a role can carry: the CRM's, then the platform's (the admin console, tests, classrooms).
ALL_CODES = (*C.CRM_PERMISSION_CODENAMES, *C.ALL_PERMISSION_CODENAMES)


def _canonical(raw: str) -> str:
    """A stored role string as the permission engine reads it (a legacy ``math_teacher`` is a teacher)."""
    return normalized_role(SimpleNamespace(is_authenticated=True, role=raw))


class RoleListView(APIView):
    """``GET /api/access/roles/`` — each staff role (lc-up's Lavozimlar): how many accounts hold it (as the Staff list
    counts them, so the number and the list it links to agree), how many are frozen, how many carry a per-person tick,
    and what the role gives. Two queries, whatever the staff count."""

    permission_classes = [Requires(C.PERM_MANAGE_STAFF)]

    def get(self, request):
        matrix = role_permissions_matrix()
        staff = User.objects.exclude(role__in=C.LEARNER_ROLES)
        counted = {
            row["role"]: row
            for row in staff.order_by().values("role").annotate(total=Count("pk"), frozen=Count("pk", filter=Q(is_frozen=True)))
        }
        ticked = dict(
            UserPermission.objects.filter(permission__codename__in=C.TICKABLE_PERMISSION_CODENAMES)
            .exclude(user__role__in=C.LEARNER_ROLES)
            .order_by()
            .values_list("user__role")
            .annotate(n=Count("user", distinct=True))
        )
        # The canonical roles first, in the page's order, even with nobody in them; then any other stored role string.
        extra = sorted(r for r in counted if r and r not in STAFF_ROLE_ORDER)
        roles = []
        for role in (*STAFF_ROLE_ORDER, *extra):
            preset = matrix.get(_canonical(role), frozenset())
            everything = C.WILDCARD in preset
            row = counted.get(role) or {}
            roles.append({
                "role": role,
                "known": role in STAFF_ROLE_ORDER,
                "count": row.get("total", 0),
                "frozen": row.get("frozen", 0),
                "customized": ticked.get(role, 0),
                "all": everything,
                "preset": [code for code in ALL_CODES if everything or code in preset],
            })
        return Response({
            "crm": list(C.CRM_PERMISSION_CODENAMES),
            "platform": list(C.ALL_PERMISSION_CODENAMES),
            "tickable": list(C.TICKABLE_PERMISSION_CODENAMES),
            "roles": roles,
        })


def _host(url: str) -> str:
    return str(url or "").split("://", 1)[-1].rstrip("/")


def _iso(value):
    return value.isoformat() if value else None


class CentreSettingsView(APIView):
    """``GET /api/access/centre/`` — the centre's general settings as they stand (lc-up's Umumiy sozlamalar): the
    name its mail goes out under, its addresses, time zone and currency; the branches; how money is kept and where
    the cutover stands; the debt freeze and its SMS; the lc-up link's switches. Read only: none is stored here."""

    permission_classes = [Requires(C.PERM_MANAGE_STAFF)]

    def get(self, request):
        from billing import conf as billing
        from billing.models import BillingState
        from classes.models_org import Branch
        from lcup import conf as lcup
        from sms import conf as sms
        from sms.models import SmsSettings

        # Read without creating: a GET writes nothing, and a row nobody saved yet holds the model's defaults.
        state = BillingState.objects.filter(pk=1).first()
        panel = SmsSettings.objects.filter(pk=1).first() or SmsSettings()
        branches = [
            {
                "id": b.pk,
                "name": b.name,
                "region": b.region.name,
                "address": b.address,
                "is_active": b.is_active,
                "groups": b.groups,
            }
            for b in Branch.objects.select_related("region")
            .annotate(groups=Count("classrooms", filter=Q(classrooms__is_active=True)))
            .order_by("-is_active", "region__name", "name")
        ]
        if billing.ledger_is_ours():
            cutover = "ours"
        elif billing.shadow_enabled():
            cutover = "shadow"
        else:
            cutover = "lcup"
        push_from = lcup.attendance_push_from()
        return Response({
            "centre": {
                "name": parseaddr(getattr(settings, "DEFAULT_FROM_EMAIL", "") or "")[0],
                "site": _host(getattr(settings, "EMAIL_SITE_URL", "")),
                "admin": _host(getattr(settings, "OPS_SITE_URL", "")),
                "time_zone": settings.TIME_ZONE,
                "currency": "so'm",
            },
            "branches": branches,
            "billing": {
                "cutover": cutover,
                "shadow": billing.shadow_enabled(),
                "payments_open": billing.payments_open(),
                "mode": billing.default_rule(),
                "lessons_per_month": billing.lessons_per_month(),
                "min_topup": billing.min_topup(),
                "opened_at": _iso(state and state.opened_at),
                "last_tick_at": _iso(state and state.last_tick_at),
            },
            "debt": {
                "freeze": lcup.debt_freeze_enabled(),
                "freeze_day": lcup.debt_freeze_day(),
                "sms_env": sms.debt_warnings_enabled(),
                "sms_panel": bool(panel.debt_enabled),
                "sms_hour": panel.debt_hour,
                "balance_env": sms.balance_warnings_enabled(),
                "balance_panel": bool(panel.balance_enabled),
                "balance_hour": panel.balance_hour,
            },
            "lcup": {
                "enabled": lcup.lcup_enabled(),
                "attendance_pull": lcup.attendance_pull_enabled(),
                "attendance_push": lcup.attendance_push_enabled(),
                "attendance_push_from": _iso(push_from),
                "attendance_checks": lcup.attendance_checks_enabled(),
                "free_trial_lessons": lcup.free_trial_lessons(),
                "profile_sync": lcup.profile_sync_enabled(),
                "archive": lcup.archive_enabled(),
                "archive_since": _iso(lcup.archive_since()),
            },
        })

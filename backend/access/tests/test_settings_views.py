"""Sozlamalar › Lavozimlar and Umumiy (/api/access/roles/, /api/access/centre/): read-only, the owner's alone."""

from __future__ import annotations

from datetime import datetime, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from access import constants as C
from access.models import Permission, UserPermission
from access.services import role_permissions_matrix
from billing.models import BillingState
from classes.models import Classroom
from classes.models_org import Branch, Region
from sms.models import SmsSettings

User = get_user_model()
ADMIN_HOST = "admin.mastersat.uz"


def _user(username: str, role: str, **extra):
    subject = C.DOMAIN_MATH if role in C.SUBJECT_SCOPED_STAFF_ROLES else None
    return User.objects.create_user(None, password=None, username=username, role=role, subject=subject, **extra)


def _tick(user, codename: str, granted: bool) -> None:
    permission, _ = Permission.objects.get_or_create(codename=codename, defaults={"name": codename})
    UserPermission.objects.create(user=user, permission=permission, granted=granted)


class _Case(TestCase):
    path = ""

    def setUp(self):
        self.owner = _user("owner", C.ROLE_SUPER_ADMIN)

    def get(self, user, path=None):
        api = APIClient()
        api.force_authenticate(user)
        with override_settings(ALLOWED_HOSTS=[ADMIN_HOST]):
            return api.get(path or self.path, HTTP_HOST=ADMIN_HOST)


class RoleListTests(_Case):
    path = "/api/access/roles/"

    def test_only_the_owner_reads_it(self):
        admin = _user("desk", C.ROLE_ADMIN)
        accountant = _user("money", C.ROLE_ACCOUNTANT)
        teacher = _user("teach", C.ROLE_TEACHER)
        for user in (admin, accountant, teacher):
            self.assertEqual(self.get(user).status_code, 403, user.role)
        self.assertEqual(self.get(self.owner).status_code, 200)
        # One tick of manage_staff opens it, as it opens the Staff page's writes.
        _tick(admin, C.PERM_MANAGE_STAFF, True)
        self.assertEqual(self.get(admin).status_code, 200)

    def test_lists_the_staff_roles_in_order_with_their_counts_and_presets(self):
        _user("a1", C.ROLE_ADMIN)
        _user("a2", C.ROLE_ADMIN, is_frozen=True)
        t1 = _user("t1", C.ROLE_TEACHER)
        _user("t2", C.ROLE_TEACHER)
        _user("t3", C.ROLE_TEACHER)
        _user("s1", C.ROLE_STUDENT)
        _user("p1", C.ROLE_PUBLIC_STUDENT)
        _tick(t1, C.PERM_VIEW_PEOPLE, True)
        _tick(t1, C.PERM_ENROLL, True)
        body = self.get(self.owner).json()
        roles = {r["role"]: r for r in body["roles"]}
        self.assertEqual(
            [r["role"] for r in body["roles"]],
            ["super_admin", "admin", "accountant", "teacher", "support_teacher", "test_admin", "test_auditor"],
        )
        self.assertNotIn(C.ROLE_STUDENT, roles)
        self.assertEqual((roles["admin"]["count"], roles["admin"]["frozen"]), (2, 1))
        self.assertEqual((roles["teacher"]["count"], roles["teacher"]["customized"]), (3, 1))
        self.assertEqual((roles["super_admin"]["count"], roles["accountant"]["count"]), (1, 0))
        # The owner holds everything; the others what role_permissions_matrix gives them, CRM codes first.
        self.assertTrue(roles["super_admin"]["all"])
        self.assertEqual(roles["super_admin"]["preset"], [*C.CRM_PERMISSION_CODENAMES, *C.ALL_PERMISSION_CODENAMES])
        matrix = role_permissions_matrix()
        for role in ("admin", "accountant", "teacher", "support_teacher", "test_admin", "test_auditor"):
            self.assertFalse(roles[role]["all"], role)
            self.assertEqual(set(roles[role]["preset"]), set(matrix[role]), role)
        self.assertNotIn(C.PERM_MANAGE_STAFF, roles["admin"]["preset"])
        self.assertIn(C.PERM_MANAGE_EXPENSES, roles["accountant"]["preset"])
        self.assertEqual(body["crm"], list(C.CRM_PERMISSION_CODENAMES))
        self.assertEqual(body["platform"], list(C.ALL_PERMISSION_CODENAMES))
        self.assertEqual(body["tickable"], list(C.TICKABLE_PERMISSION_CODENAMES))

    def test_a_legacy_role_string_is_listed_with_the_role_it_counts_as(self):
        User.objects.create_user(None, password=None, username="old", role="math_teacher", subject=C.DOMAIN_MATH)
        roles = {r["role"]: r for r in self.get(self.owner).json()["roles"]}
        self.assertFalse(roles["math_teacher"]["known"])
        self.assertEqual(roles["math_teacher"]["count"], 1)
        self.assertEqual(set(roles["math_teacher"]["preset"]), set(role_permissions_matrix()[C.ROLE_TEACHER]))

    def test_two_queries_however_many_staff(self):
        for i in range(12):
            u = _user(f"t{i}", C.ROLE_TEACHER)
            _tick(u, C.PERM_VIEW_PEOPLE, True)
        api = APIClient()
        api.force_authenticate(self.owner)
        # The owner's permission check reads their ticks once; then the two counts.
        with override_settings(ALLOWED_HOSTS=[ADMIN_HOST]):
            api.get(self.path, HTTP_HOST=ADMIN_HOST)  # warm any per-process cache
            with self.assertNumQueries(3):
                response = api.get(self.path, HTTP_HOST=ADMIN_HOST)
        self.assertEqual(response.status_code, 200)


class CentreSettingsTests(_Case):
    path = "/api/access/centre/"

    def test_only_the_owner_reads_it(self):
        self.assertEqual(self.get(_user("desk", C.ROLE_ADMIN)).status_code, 403)
        self.assertEqual(self.get(_user("money", C.ROLE_ACCOUNTANT)).status_code, 403)
        self.assertEqual(self.get(self.owner).status_code, 200)

    @override_settings(
        DEFAULT_FROM_EMAIL="MasterSAT <support@mastersat.uz>",
        EMAIL_SITE_URL="https://mastersat.uz",
        OPS_SITE_URL="https://admin.mastersat.uz/",
        BILLING_SHADOW_ENABLED=True,
        BILLING_PAYMENTS_OPEN=False,
        BILLING_MODE="lesson",
        BILLING_LESSONS_PER_MONTH=13,
        BILLING_MIN_TOPUP=160000,
        LCUP_ENABLED=True,
        LCUP_DEBT_FREEZE_ENABLED=True,
        LCUP_DEBT_FREEZE_DAY=6,
        LCUP_ATTENDANCE_PUSH_FROM="2026-11-01",
        LCUP_ARCHIVE_SINCE="2025-01-01",
        SMS_DEBT_WARNINGS_ENABLED=True,
        SMS_BALANCE_WARNINGS_ENABLED=False,
    )
    def test_shows_what_is_set(self):
        body = self.get(self.owner).json()
        self.assertEqual(
            body["centre"],
            {"name": "MasterSAT", "site": "mastersat.uz", "admin": "admin.mastersat.uz", "time_zone": "Asia/Tashkent", "currency": "so'm"},
        )
        billing = body["billing"]
        self.assertEqual(billing["cutover"], "shadow")
        self.assertEqual((billing["shadow"], billing["payments_open"], billing["mode"]), (True, False, "lesson"))
        self.assertEqual((billing["lessons_per_month"], billing["min_topup"]), (13, 160000))
        self.assertIsNone(billing["opened_at"])
        self.assertEqual(body["debt"]["freeze"], True)
        self.assertEqual(body["debt"]["freeze_day"], 6)
        self.assertEqual((body["debt"]["sms_env"], body["debt"]["balance_env"]), (True, False))
        self.assertEqual(body["lcup"]["enabled"], True)
        self.assertEqual(body["lcup"]["attendance_push_from"], "2026-11-01")
        self.assertEqual(body["lcup"]["archive_since"], "2025-01-01")

    @override_settings(BILLING_SHADOW_ENABLED=False, BILLING_PAYMENTS_OPEN=True, BILLING_MODE="month")
    def test_the_cutover_reads_ours_once_payments_are_entered_here(self):
        opened = datetime(2026, 12, 1, 0, 5, tzinfo=dt_timezone.utc)
        BillingState.objects.create(pk=1, opened_at=opened)
        billing = self.get(self.owner).json()["billing"]
        self.assertEqual((billing["cutover"], billing["mode"]), ("ours", "month"))
        self.assertEqual(billing["opened_at"], opened.isoformat())

    @override_settings(BILLING_SHADOW_ENABLED=False, BILLING_PAYMENTS_OPEN=False)
    def test_the_cutover_reads_lcup_with_both_off(self):
        self.assertEqual(self.get(self.owner).json()["billing"]["cutover"], "lcup")

    def test_the_sms_panel_switches_and_a_get_writes_nothing(self):
        debt = self.get(self.owner).json()["debt"]
        # Nobody saved the panel yet: the model's defaults, and no row made by reading.
        self.assertEqual((debt["sms_panel"], debt["balance_panel"]), (SmsSettings().debt_enabled, SmsSettings().balance_enabled))
        self.assertFalse(SmsSettings.objects.exists())
        self.assertFalse(BillingState.objects.exists())
        SmsSettings.objects.create(pk=1, debt_enabled=False, debt_hour=11, balance_enabled=True, balance_hour=12)
        debt = self.get(self.owner).json()["debt"]
        self.assertEqual((debt["sms_panel"], debt["sms_hour"], debt["balance_panel"], debt["balance_hour"]), (False, 11, True, 12))

    def test_lists_the_branches_with_their_active_groups(self):
        region = Region.objects.create(name="Toshkent")
        main = Branch.objects.create(region=region, name="Chilonzor", address="Bunyodkor 1")
        closed = Branch.objects.create(region=region, name="Yunusobod", is_active=False)
        teacher = _user("t", C.ROLE_TEACHER)
        for name, active in (("G1", True), ("G2", True), ("G3", False)):
            Classroom.objects.create(name=name, subject="MATH", teacher=teacher, created_by=teacher, branch=main, is_active=active)
        branches = self.get(self.owner).json()["branches"]
        self.assertEqual(
            branches,
            [
                {"id": main.pk, "name": "Chilonzor", "region": "Toshkent", "address": "Bunyodkor 1", "is_active": True, "groups": 2},
                {"id": closed.pk, "name": "Yunusobod", "region": "Toshkent", "address": "", "is_active": False, "groups": 0},
            ],
        )

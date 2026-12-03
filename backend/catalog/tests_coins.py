"""Sozlamalar › Ball va tangalar (/api/catalog/coins/).

The point of these tests is that nothing a student earns changes until the owner changes it: with no setting saved the
page shows, and the rewards code pays, exactly the numbers the code always had. Then each change lands where the rewards
code reads it: an earning's RewardRule row, the current season's points per coin, and the support ladder's step.
"""

from __future__ import annotations

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as C
from classes import support as support_service
from classes.models import Classroom, ClassroomMembership
from classes.models_support import SupportAvailability, SupportBooking
from rewards import constants as R
from rewards.models import PointAward, RewardRule
from rewards.services import current_season, pricing_for

from . import coins
from .models import CoinSetting

User = get_user_model()
URL = "/api/catalog/coins/"


class CoinFixture(TestCase):
    def setUp(self):
        # The rewards migrations seed a rule row per earning (prod has them). These tests start from the code's own
        # numbers; a seeded row is just a saved rule, which `test_the_page_shows_a_saved_rule…` covers.
        RewardRule.objects.all().delete()
        self.owner = User.objects.create_user(None, password=None, username="owner", role="super_admin")
        self.desk = User.objects.create_user(None, password=None, username="desk", role="admin")
        self.teacher = User.objects.create_user(None, password=None, username="t", role="teacher", subject="math")

    def api(self, user) -> APIClient:
        client = APIClient()
        client.force_authenticate(user)
        return client


class DefaultsTests(CoinFixture):
    def test_with_nothing_saved_the_page_shows_the_codes_numbers(self):
        body = self.api(self.desk).get(URL).json()
        shown = {r["event"]: r["points"] for r in body["attendance"] + body["reasons"]}
        self.assertEqual(shown, {e: R.DEFAULT_POINTS[e] for e in coins.EDITABLE})
        self.assertEqual(body["support_group_step"], R.SUPPORT_GROUP_STEP)
        self.assertEqual(body["support_group_max"], R.SUPPORT_GROUP_MAX)
        self.assertEqual(body["support_ladder"], [10, 15])
        self.assertEqual(body["points_per_coin"], R.DEFAULT_POINTS_PER_COIN)
        self.assertFalse(body["can_manage"])
        self.assertEqual([r["label"] for r in body["attendance"]], ["Vaqtida qatnashganlar", "Kech qolib qatnashganlar"])

    def test_with_nothing_saved_the_ladder_pays_as_before(self):
        self.assertFalse(CoinSetting.objects.exists())
        self.assertEqual(R.support_group_step(), 5)
        self.assertEqual([R.support_session_points(10, n) for n in range(0, 5)], [0, 10, 15, 15, 15])
        self.assertEqual(R.support_session_ladder(10), [10, 15])

    def test_the_page_shows_a_saved_rule_as_the_rewards_code_prices_it(self):
        RewardRule.objects.create(event=R.EVENT_HOMEWORK, points=20)
        RewardRule.objects.create(event=R.EVENT_MIDTERM_PASS, points=99, is_active=False)  # inactive: the default pays
        body = self.api(self.desk).get(URL).json()
        shown = {r["event"]: r for r in body["reasons"]}
        self.assertEqual(shown["HOMEWORK"]["points"], pricing_for(R.EVENT_HOMEWORK)[0])
        self.assertEqual(shown["MIDTERM_PASS"]["points"], pricing_for(R.EVENT_MIDTERM_PASS)[0])
        self.assertEqual(shown["MIDTERM_PASS"]["points"], 20)
        self.assertFalse(shown["MIDTERM_PASS"]["saved"])

    def test_the_page_reads_in_a_fixed_number_of_queries(self):
        current_season()
        api = self.api(self.desk)
        api.get(URL)
        before = self._queries(api)
        RewardRule.objects.create(event=R.EVENT_HOMEWORK, points=20)
        RewardRule.objects.create(event=R.EVENT_ATTENDED, points=12)
        CoinSetting.objects.create(key=CoinSetting.SUPPORT_GROUP_STEP, value=6)
        self.assertEqual(self._queries(api), before)

    def _queries(self, api) -> int:
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        with CaptureQueriesContext(connection) as ctx:
            api.get(URL)
        return len(ctx.captured_queries)


class PermissionTests(CoinFixture):
    def test_only_the_owner_writes(self):
        for user in (self.desk,):
            self.assertEqual(self.api(user).patch(URL, {"points_per_coin": 20}, format="json").status_code, 403)
        self.assertEqual(self.api(self.teacher).get(URL).status_code, 403)
        self.assertEqual(current_season().points_per_coin, 10)


class SaveTests(CoinFixture):
    def test_an_edited_earning_is_what_the_rewards_code_pays(self):
        got = self.api(self.owner).patch(URL, {"points": {"ATTENDANCE_PRESENT": 6, "HOMEWORK": 18}}, format="json")
        self.assertEqual(got.status_code, 200, got.content)
        self.assertEqual(pricing_for(R.EVENT_ATTENDANCE_PRESENT), (6, True))
        self.assertEqual(pricing_for(R.EVENT_HOMEWORK)[0], 18)
        self.assertEqual(RewardRule.objects.get(event=R.EVENT_HOMEWORK).updated_by, self.owner)
        shown = {r["event"]: r["points"] for r in got.json()["attendance"] + got.json()["reasons"]}
        self.assertEqual(shown["ATTENDANCE_PRESENT"], 6)
        # Untouched earnings are not written: their default still pays from the code.
        self.assertFalse(RewardRule.objects.filter(event=R.EVENT_ATTENDANCE_LATE).exists())

    def test_an_inactive_rule_edited_here_is_switched_on(self):
        RewardRule.objects.create(event=R.EVENT_MIDTERM_PASS, points=99, is_active=False, grants_xp=False)
        self.api(self.owner).patch(URL, {"points": {"MIDTERM_PASS": 25}}, format="json")
        rule = RewardRule.objects.get(event=R.EVENT_MIDTERM_PASS)
        self.assertTrue(rule.is_active)
        self.assertEqual(rule.points, 25)
        self.assertFalse(rule.grants_xp)  # the XP flag is not this page's to change

    def test_a_new_rule_keeps_the_codes_xp_answer(self):
        self.api(self.owner).patch(URL, {"points": {"DAILY_QUESTION": 3}}, format="json")
        self.assertTrue(RewardRule.objects.get(event=R.EVENT_DAILY_QUESTION).grants_xp)

    def test_points_per_coin_is_the_current_seasons(self):
        self.api(self.owner).patch(URL, {"points_per_coin": 20}, format="json")
        self.assertEqual(current_season().points_per_coin, 20)

    def test_the_support_step_moves_the_ladder_the_hook_pays(self):
        got = self.api(self.owner).patch(URL, {"support_group_step": 7}, format="json")
        self.assertEqual(got.json()["support_ladder"], [10, 17])
        self.assertEqual(R.support_session_points(10, 2), 17)
        self.assertEqual(R.support_session_ladder(10), [10, 17])
        self.assertEqual(CoinSetting.objects.get().updated_by, self.owner)

    def test_refusals_save_nothing(self):
        api = self.api(self.owner)
        cases = [
            ({"points": {"MANUAL": 5}}, "o'zgartirilmaydi"),
            ({"points": {"SURVEY": 5}}, "o'zgartirilmaydi"),
            ({"points": {"HOMEWORK": -1}}, "0 dan"),
            ({"points": {"HOMEWORK": "x"}}, "butun son"),
            ({"points_per_coin": 0}, "1 dan"),
            ({"support_group_step": 500}, "0 dan"),
            ({"bonus": 1}, "Noma'lum maydon"),
        ]
        for body, words in cases:
            got = api.patch(URL, body, format="json")
            self.assertEqual(got.status_code, 400, body)
            self.assertIn(words, got.json()["detail"], body)
        self.assertFalse(RewardRule.objects.exists())
        self.assertFalse(CoinSetting.objects.exists())
        self.assertEqual(current_season().points_per_coin, 10)

    def test_a_partly_bad_request_saves_none_of_it(self):
        got = self.api(self.owner).patch(URL, {"points": {"HOMEWORK": 18}, "points_per_coin": 0}, format="json")
        self.assertEqual(got.status_code, 400)
        self.assertFalse(RewardRule.objects.exists())


class SupportHookTests(TestCase):
    """End to end through ``classes.support.settle``: two students in one hour hold the pair rung, with the code's step
    and then with the owner's."""

    def setUp(self):
        admin = User.objects.create_user("cs_admin@t.com", "secret123", role=C.ROLE_ADMIN)
        self.support = User.objects.create_user("cs_sup@t.com", "secret123", role=C.ROLE_SUPPORT_TEACHER, subject=C.DOMAIN_MATH)
        classroom = Classroom.objects.create(name="Maths", subject=Classroom.SUBJECT_MATH, lesson_days=Classroom.DAYS_ODD, created_by=admin)
        ClassroomMembership.objects.create(classroom=classroom, user=self.support, role=ClassroomMembership.ROLE_TA)
        starts = timezone.now() + timedelta(days=3)
        slot = SupportAvailability.objects.create(
            support_teacher=self.support, starts_at=starts, ends_at=starts + timedelta(hours=1), capacity=2
        )
        self.bookings = []
        for i in range(2):
            student = User.objects.create_user(f"cs_s{i}@t.com", "secret123")
            ClassroomMembership.objects.create(classroom=classroom, user=student, role=ClassroomMembership.ROLE_STUDENT)
            self.bookings.append(SupportBooking.objects.create(availability=slot, student=student, classroom=classroom))

    def settle_both(self):
        for booking in self.bookings:
            support_service.settle(booking, SupportBooking.STATUS_HELD, actor=self.support, now=booking.availability.ends_at)

    def held(self) -> list[int]:
        return [
            int(PointAward.objects.get(idempotency_key=R.support_session_key(b.id)).points) for b in self.bookings
        ]

    def test_by_default_a_pair_holds_fifteen_each(self):
        self.settle_both()
        self.assertEqual(self.held(), [15, 15])

    def test_with_the_owners_step_a_pair_holds_base_plus_step(self):
        CoinSetting.objects.create(key=CoinSetting.SUPPORT_GROUP_STEP, value=8)
        self.settle_both()
        self.assertEqual(self.held(), [18, 18])


class AsSeededTests(TestCase):
    """Whatever rule rows the database holds (the migrations seed one per earning, as on prod), the page shows each
    earning at exactly what ``pricing_for`` pays."""

    def test_the_page_matches_pricing_for(self):
        owner = User.objects.create_user(None, password=None, username="owner", role="super_admin")
        client = APIClient()
        client.force_authenticate(owner)
        body = client.get(URL).json()
        shown = {r["event"]: (r["points"], r["grants_xp"]) for r in body["attendance"] + body["reasons"]}
        self.assertEqual(shown, {e: pricing_for(e) for e in coins.EDITABLE})

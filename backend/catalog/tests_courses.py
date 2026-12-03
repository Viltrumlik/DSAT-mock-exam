"""Sozlamalar › Kurslar (/api/catalog/courses/): who reads and writes, what is refused, the groups a course counts the
way the reports name them, and that the list does not grow a query per course."""

from __future__ import annotations

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from classes.models import Classroom
from reports.moliya import course_of

from .models import Course

User = get_user_model()
URL = "/api/catalog/courses/"
ADMIN_HOST = "admin.mastersat.uz"


class CourseFixture(TestCase):
    def setUp(self):
        # catalog.0002 seeds lc-up's courses wherever migrations run (CI's full suite); these tests start empty.
        Course.objects.all().delete()
        self.owner = User.objects.create_user(None, password=None, username="owner", role="super_admin", first_name="Owner")
        self.desk = User.objects.create_user(None, password=None, username="desk", role="admin")
        self.accountant = User.objects.create_user(None, password=None, username="acc", role="accountant")
        self.teacher = User.objects.create_user(None, password=None, username="t", role="teacher", subject="math")
        self.student = User.objects.create_user(None, password=None, username="s", role="student")

    def api(self, user) -> APIClient:
        client = APIClient()
        client.force_authenticate(user)
        return client

    def group(self, name, level, subject, active=True):
        return Classroom.objects.create(
            name=name, level=level, subject=subject, lesson_days="ODD", created_by=self.owner, is_active=active
        )

    def course(self, **kw):
        fields = {"name": "Junior Math", "level": "junior", "subject": "MATH", "monthly_price": 500_000}
        fields.update(kw)
        return Course.objects.create(**fields)


class PermissionTests(CourseFixture):
    def test_the_desk_reads_but_cannot_write(self):
        self.course()
        for user in (self.desk, self.accountant):
            got = self.api(user).get(URL)
            self.assertEqual(got.status_code, 200)
            self.assertFalse(got.json()["can_manage"])
            self.assertEqual(self.api(user).post(URL, {"subject": "MATH", "level": "senior", "monthly_price": 1}, format="json").status_code, 403)

    def test_a_teacher_and_a_student_read_nothing(self):
        for user in (self.teacher, self.student):
            self.assertEqual(self.api(user).get(URL).status_code, 403)

    def test_the_owner_manages(self):
        got = self.api(self.owner).get(URL)
        self.assertEqual(got.status_code, 200)
        self.assertTrue(got.json()["can_manage"])

    def test_signed_out_is_refused(self):
        self.assertIn(APIClient().get(URL).status_code, (401, 403))

    @override_settings(ALLOWED_HOSTS=[ADMIN_HOST])
    def test_reachable_on_the_admin_host(self):
        got = self.api(self.owner).get(URL, HTTP_HOST=ADMIN_HOST)
        self.assertEqual(got.status_code, 200)


class WriteTests(CourseFixture):
    def test_create_names_it_like_the_reports_when_no_name_is_given(self):
        got = self.api(self.owner).post(
            URL,
            {"subject": "MATH", "level": "junior", "monthly_price": 500_000, "lessons_per_month": 12, "lesson_minutes": 120},
            format="json",
        )
        self.assertEqual(got.status_code, 201, got.content)
        body = got.json()
        self.assertEqual(body["name"], "Junior Math")
        self.assertEqual(body["key"], course_of("junior", "", "MATH"))
        self.assertEqual(body["monthly_price"], 500_000)
        self.assertEqual(body["lesson_minutes"], 120)
        self.assertEqual(body["updated_by"], "Owner")
        course = Course.objects.get()
        self.assertEqual(course.updated_by, self.owner)

    def test_a_course_with_no_level_needs_a_name_and_counts_no_group(self):
        self.group("Individual 1", "", "MATH")
        api = self.api(self.owner)
        self.assertEqual(api.post(URL, {"subject": "MATH", "monthly_price": 3_000_000}, format="json").status_code, 400)
        got = api.post(URL, {"name": "Individualniy Math", "subject": "MATH", "monthly_price": 3_000_000}, format="json")
        self.assertEqual(got.status_code, 201, got.content)
        self.assertEqual(got.json()["key"], "")
        self.assertEqual(got.json()["groups"], 0)

    def test_refusals_are_in_uzbek(self):
        api = self.api(self.owner)
        cases = [
            ({"subject": "HISTORY", "monthly_price": 1}, "Fanni tanlang"),
            ({"subject": "ENGLISH", "level": "foundation", "monthly_price": 1}, "darajasi yo'q"),
            ({"subject": "MATH", "level": "junior"}, "Oylik narxni kiriting"),
            ({"subject": "MATH", "level": "junior", "monthly_price": -5}, "Oylik narx"),
            ({"subject": "MATH", "level": "junior", "monthly_price": True}, "butun son"),
            ({"subject": "MATH", "level": "junior", "monthly_price": 1, "lessons_per_month": 40}, "Oyiga darslar"),
            ({"subject": "MATH", "level": "junior", "monthly_price": 1, "lesson_minutes": 5}, "davomiyligi"),
            ({"subject": "MATH", "level": "junior", "monthly_price": 1, "colour": "red"}, "Noma'lum maydon"),
        ]
        for body, words in cases:
            got = api.post(URL, body, format="json")
            self.assertEqual(got.status_code, 400, body)
            self.assertIn(words, got.json()["detail"], body)
        self.assertFalse(Course.objects.exists())

    def test_one_live_course_per_level_and_subject(self):
        first = self.course()
        api = self.api(self.owner)
        got = api.post(URL, {"subject": "MATH", "level": "junior", "monthly_price": 1}, format="json")
        self.assertEqual(got.status_code, 400)
        self.assertIn("allaqachon bor", got.json()["detail"])
        # Archived, it makes room for a new one; bringing it back while the new one lives is refused.
        self.assertEqual(api.patch(f"{URL}{first.pk}/", {"archived": True}, format="json").status_code, 200)
        self.assertEqual(api.post(URL, {"subject": "MATH", "level": "junior", "monthly_price": 2}, format="json").status_code, 201)
        back = api.patch(f"{URL}{first.pk}/", {"archived": False}, format="json")
        self.assertEqual(back.status_code, 400)
        first.refresh_from_db()
        self.assertTrue(first.is_archived)

    def test_edit_changes_only_what_is_sent(self):
        course = self.course(description="Eski")
        got = self.api(self.owner).patch(f"{URL}{course.pk}/", {"monthly_price": 650_000}, format="json")
        self.assertEqual(got.status_code, 200, got.content)
        course.refresh_from_db()
        self.assertEqual(course.monthly_price, 650_000)
        self.assertEqual(course.description, "Eski")
        self.assertEqual(course.name, "Junior Math")

    def test_edit_of_a_missing_course_is_404(self):
        self.assertEqual(self.api(self.owner).patch(f"{URL}999/", {"monthly_price": 1}, format="json").status_code, 404)


class ListTests(CourseFixture):
    def test_groups_are_counted_as_the_reports_name_them(self):
        junior = self.course()
        self.course(name="Junior English", subject="ENGLISH", monthly_price=500_000)
        self.group("Junior G1", "junior", "MATH")
        self.group("Junior G2 by name only", "", "MATH")  # the reports read the level off the name's first word
        self.group("Junior G3 closed", "junior", "MATH", active=False)
        self.group("Middle G1", "middle", "MATH")
        rows = {r["name"]: r for r in self.api(self.desk).get(URL).json()["courses"]}
        self.assertEqual(rows["Junior Math"]["groups"], 2)
        self.assertEqual(rows["Junior English"]["groups"], 0)
        self.assertEqual(rows["Junior Math"]["id"], junior.pk)

    def test_live_courses_come_before_archived_ones(self):
        self.course(name="Old", level="senior", is_archived=True)
        self.course(name="Junior Math")
        names = [r["name"] for r in self.api(self.desk).get(URL).json()["courses"]]
        self.assertEqual(names, ["Junior Math", "Old"])

    def test_the_list_reads_in_a_fixed_number_of_queries(self):
        for level in ("foundation", "junior", "middle", "senior"):
            self.course(name=f"{level} Math", level=level, updated_by=self.owner)
            self.group(f"{level} G", level, "MATH")
        api = self.api(self.desk)
        api.get(URL)  # warm the session and permission lookups
        # The user's permission ticks (2), the courses with who changed them (1), and the live groups (1).
        with self.assertNumQueries(4):
            got = api.get(URL)
        self.assertEqual(len(got.json()["courses"]), 4)


class SeedTests(TestCase):
    """catalog.0002: lc-up's eight courses, added once, never over a course already there, and only its own taken back."""

    def setUp(self):
        import importlib

        from django.apps import apps

        self.migration = importlib.import_module("catalog.migrations.0002_seed_lcup_courses")
        self.apps = apps
        Course.objects.all().delete()

    def test_adds_lcup_courses_once(self):
        self.migration.seed(self.apps, None)
        self.migration.seed(self.apps, None)
        self.assertEqual(Course.objects.count(), 8)
        junior = Course.objects.get(level="junior", subject="MATH")
        self.assertEqual((junior.name, junior.monthly_price, junior.lessons_per_month), ("Junior Math", 500_000, 13))
        self.assertEqual(Course.objects.get(name="Individualniy Math").monthly_price, 3_000_000)

    def test_leaves_a_course_already_there(self):
        Course.objects.create(name="Kichik matematika", level="junior", subject="MATH", monthly_price=450_000)
        self.migration.seed(self.apps, None)
        self.assertEqual(Course.objects.filter(level="junior", subject="MATH").count(), 1)
        self.assertEqual(Course.objects.get(level="junior", subject="MATH").monthly_price, 450_000)

    def test_going_back_keeps_courses_changed_since(self):
        self.migration.seed(self.apps, None)
        Course.objects.filter(name="Senior Math").update(monthly_price=550_000)
        self.migration.unseed(self.apps, None)
        self.assertEqual(list(Course.objects.values_list("name", flat=True)), ["Senior Math"])

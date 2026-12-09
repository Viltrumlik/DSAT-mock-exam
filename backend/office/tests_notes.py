"""Eslatmalar: notes on a student (lc-up's "Eslatma") and on a group (lc-up's "Izoh")."""

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from classes.models import Classroom

from .models import Note

User = get_user_model()
ADMIN_HOST = "admin.mastersat.uz"


@override_settings(ALLOWED_HOSTS=["testserver", ADMIN_HOST])
class NoteCase(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(None, password=None, username="owner", role="super_admin")
        self.admin = User.objects.create_user(None, password=None, username="adm", role="admin", first_name="Aziza")
        self.admin2 = User.objects.create_user(None, password=None, username="adm2", role="admin")
        self.accountant = User.objects.create_user(None, password=None, username="acc", role="accountant")
        self.teacher = User.objects.create_user(None, password=None, username="t", role="teacher", subject="math")
        self.student = User.objects.create_user(None, password=None, username="s1", role="student", first_name="Ali")
        self.group = Classroom.objects.create(
            name="G1", subject=Classroom.SUBJECT_MATH, lesson_days="ODD", teacher=self.teacher, created_by=self.teacher,
        )

    def call(self, method, path, data=None, user=None):
        client = APIClient()
        client.force_authenticate(user or self.admin)
        return getattr(client, method)(f"/api/office/{path}", data, format="json", HTTP_HOST=ADMIN_HOST)

    def add(self, user=None, **data):
        return self.call("post", "notes/", data, user)

    def test_a_note_on_a_student_shows_text_author_and_time_newest_first(self):
        self.assertEqual(self.add(student=self.student.pk, text="  ertaga keladi ").status_code, 201)
        self.add(student=self.student.pk, text="Onasi qo'ng'iroq qildi\nkeyingi hafta to'laydi", user=self.accountant)
        rows = self.call("get", f"notes/?student={self.student.pk}").json()["rows"]
        self.assertEqual([r["text"] for r in rows], ["Onasi qo'ng'iroq qildi\nkeyingi hafta to'laydi", "ertaga keladi"])
        self.assertEqual(rows[1]["author"], "Aziza")
        self.assertTrue(rows[1]["created_at"])
        self.assertEqual([r["can_delete"] for r in rows], [False, True])

    def test_group_notes_and_student_notes_stay_apart(self):
        self.add(classroom=self.group.pk, text="Xona 301 ga ko'chdi")
        self.add(student=self.student.pk, text="Ali haqida")
        group_rows = self.call("get", f"notes/?classroom={self.group.pk}").json()["rows"]
        self.assertEqual([r["text"] for r in group_rows], ["Xona 301 ga ko'chdi"])
        self.assertEqual(len(self.call("get", f"notes/?student={self.student.pk}").json()["rows"]), 1)

    def test_a_note_needs_text_and_exactly_one_owner(self):
        for data in ({"student": self.student.pk, "text": "  "}, {"text": "x"},
                     {"student": self.student.pk, "classroom": self.group.pk, "text": "x"},
                     {"student": "abc", "text": "x"}, {"student": self.student.pk, "text": "a" * 501}):
            self.assertEqual(self.add(**data).status_code, 400, data)
        self.assertEqual(self.add(student=999999, text="x").status_code, 404)
        self.assertEqual(self.add(classroom=999999, text="x").status_code, 404)
        self.assertEqual(self.add(student=self.student.pk, text="a" * 500).status_code, 201)
        self.assertEqual(self.call("get", "notes/").status_code, 400)

    def test_only_the_author_or_the_owner_takes_a_note_off_and_the_row_stays(self):
        note_id = self.add(student=self.student.pk, text="ertaga keladi").json()["id"]
        self.assertEqual(self.call("delete", f"notes/{note_id}/", user=self.admin2).status_code, 403)
        self.assertEqual(self.call("delete", f"notes/{note_id}/").status_code, 204)
        self.assertEqual(self.call("get", f"notes/?student={self.student.pk}").json()["rows"], [])
        note = Note.objects.get(pk=note_id)
        self.assertEqual(note.hidden_by, self.admin)
        self.assertEqual(self.call("delete", f"notes/{note_id}/").status_code, 404)

        other = self.add(classroom=self.group.pk, text="izoh").json()["id"]
        rows = self.call("get", f"notes/?classroom={self.group.pk}", user=self.owner).json()["rows"]
        self.assertTrue(rows[0]["can_delete"])
        self.assertEqual(self.call("delete", f"notes/{other}/", user=self.owner).status_code, 204)

    def test_learners_and_teachers_cannot_read_or_write_notes(self):
        self.add(student=self.student.pk, text="ichki")
        for user in (self.student, self.teacher):
            self.assertEqual(self.call("get", f"notes/?student={self.student.pk}", user=user).status_code, 403)
            self.assertEqual(self.add(student=self.student.pk, text="x", user=user).status_code, 403)

    def test_reading_many_notes_costs_the_same_queries_as_reading_one(self):
        self.add(student=self.student.pk, text="birinchi", user=self.admin2)
        url = f"notes/?student={self.student.pk}"
        self.call("get", url)
        with CaptureQueriesContext(connection) as one:
            self.call("get", url)
        for i in range(4):
            self.add(student=self.student.pk, text=f"yana {i}", user=self.admin2)
        with CaptureQueriesContext(connection) as many:
            rows = self.call("get", url).json()["rows"]
        self.assertEqual(len(rows), 5)
        self.assertEqual(len(many), len(one))

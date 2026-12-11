"""The teacher profile's Performans tab (classes.teacher_performance, owner 2026-12-11: "O'quvchilar o'rtachasi + LTV").

  * the months run from the first seat in the teacher's groups to today, newest first, each with its LTV row;
  * a month's means are over the students who have a figure; a student in two of the teacher's groups counts once;
  * demo seats are no students; a seat counts from its first day to its last;
  * LTV shows only to whoever reads money or reports; a month is cached.
"""

from __future__ import annotations

from datetime import date, datetime

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as C
from classes.models import Assignment, Classroom, ClassroomMembership, Submission
from classes.models_attendance import AttendanceRecord, AttendanceSession
from classes.teacher_performance import teacher_month, teacher_months

User = get_user_model()
TODAY = date(2026, 3, 20)


def _at(day: date, hour=18):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour, 0))


class TeacherPerformanceTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_user("tp_admin@t.com", "secret123", role=C.ROLE_ADMIN)
        self.teacher = User.objects.create_user("tp_t@t.com", "secret123", role=C.ROLE_TEACHER, subject="math", first_name="Aziza")
        self.a = self._room("Junior A")
        self.b = self._room("Middle B")
        self.n = 0

    def _room(self, name):
        return Classroom.objects.create(
            name=name, subject=Classroom.SUBJECT_MATH, level=Classroom.LEVEL_JUNIOR, lesson_days=Classroom.DAYS_ODD,
            created_by=self.admin, teacher=self.teacher,
        )

    def student(self, room, start=date(2026, 2, 1), left=None, trial=False):
        self.n += 1
        s = User.objects.create_user(f"tp_s{self.n}@t.com", "secret123", first_name=f"S{self.n}")
        self.seat(room, s, start, left, trial)
        return s

    def seat(self, room, s, start, left=None, trial=False):
        ClassroomMembership.objects.create(
            classroom=room, user=s, role=ClassroomMembership.ROLE_STUDENT,
            status=ClassroomMembership.STATUS_REMOVED if left else ClassroomMembership.STATUS_ACTIVE,
            seat_start_date=start, seat_left_on=left,
            seat_status=ClassroomMembership.SEAT_TRIAL if trial else ClassroomMembership.SEAT_ACTIVE,
        )

    def mark(self, room, day, student, status):
        session, _ = AttendanceSession.objects.get_or_create(classroom=room, date=day, defaults={"created_by": self.admin})
        AttendanceRecord.objects.create(session=session, student=student, status=status)

    def homework(self, room, due, handed_in=()):
        a = Assignment.objects.create(
            classroom=room, title=f"HW {due}", status=Assignment.STATUS_PUBLISHED, allow_file_upload=True,
            category=Assignment.CATEGORY_HOMEWORK, created_by=self.admin, due_at=_at(due),
        )
        for s in handed_in:
            Submission.objects.create(assignment=a, student=s, status=Submission.STATUS_SUBMITTED, submitted_at=_at(due, 9))
        return a

    def test_the_months_since_the_first_student_newest_first(self):
        self.student(self.a, start=date(2026, 1, 15))
        self.student(self.b, start=date(2026, 3, 2))
        self.student(self.a, start=date(2026, 3, 2), trial=True)
        data = teacher_months(self.teacher, day=TODAY)
        self.assertEqual(data["since"], "2026-01-15")
        self.assertEqual([(m["month"], m["students"]) for m in data["months"]], [("2026-03", 2), ("2026-02", 1), ("2026-01", 1)])
        self.assertEqual(data["months"][0]["ltv"]["teacher"]["id"], self.teacher.pk)

    def test_a_month_is_the_mean_of_the_students_figures(self):
        good, poor, new = self.student(self.a), self.student(self.a), self.student(self.b, start=date(2026, 3, 19))
        for d in (2, 4):
            self.mark(self.a, date(2026, 3, d), good, AttendanceRecord.STATUS_PRESENT)
            self.mark(self.a, date(2026, 3, d), poor, AttendanceRecord.STATUS_ABSENT)
        self.homework(self.a, date(2026, 3, 5), handed_in=[good])
        month = teacher_month(self.teacher, "2026-03", day=TODAY)
        # good 100, poor 0; the newcomer has nothing yet: listed, left out of the mean.
        self.assertEqual((month["rate"], month["rated"], month["students"]), (50.0, 2, 3))
        a, b = month["groups"]
        self.assertEqual((a["name"], a["rate"], b["name"], b["rate"]), ("Junior A", 50.0, "Middle B", None))
        self.assertEqual([(r["name"], r["rate"]) for r in a["student_rows"]], [("S2", 0.0), ("S1", 100.0)])

    def test_a_student_in_two_of_the_groups_counts_once(self):
        both = self.student(self.a)
        self.seat(self.b, both, date(2026, 2, 1))
        self.mark(self.a, date(2026, 3, 2), both, AttendanceRecord.STATUS_PRESENT)
        self.mark(self.b, date(2026, 3, 3), both, AttendanceRecord.STATUS_ABSENT)
        month = teacher_month(self.teacher, "2026-03", day=TODAY)
        self.assertEqual((month["students"], month["attendance_rate"]), (1, 50.0))

    def test_homework_after_leaving_is_never_owed(self):
        gone = self.student(self.a, left=date(2026, 3, 3))
        self.mark(self.a, date(2026, 3, 2), gone, AttendanceRecord.STATUS_PRESENT)
        self.homework(self.a, date(2026, 3, 10))
        row = teacher_month(self.teacher, "2026-03", day=TODAY)["groups"][0]["student_rows"][0]
        self.assertEqual((row["homework_count"], row["rate"]), (0, 100.0))

    def test_a_month_is_kept_in_the_cache(self):
        s = self.student(self.a)
        self.mark(self.a, date(2026, 3, 2), s, AttendanceRecord.STATUS_PRESENT)
        self.assertEqual(teacher_month(self.teacher, "2026-03", day=TODAY)["rate"], 100.0)
        self.mark(self.a, date(2026, 3, 4), s, AttendanceRecord.STATUS_ABSENT)
        self.assertEqual(teacher_month(self.teacher, "2026-03", day=TODAY)["rate"], 100.0)

    def test_the_api(self):
        self.student(self.a)
        api = APIClient()
        api.force_authenticate(self.admin)
        res = api.get(f"/api/classes/ops/teachers/{self.teacher.pk}/performance/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.json()["ltv_shown"])
        res = api.get(f"/api/classes/ops/teachers/{self.teacher.pk}/performance/2026-03/")
        self.assertEqual((res.status_code, res.json()["month"]), (200, "2026-03"))
        self.assertEqual(api.get(f"/api/classes/ops/teachers/{self.teacher.pk}/performance/2026-13/").status_code, 400)

    def test_ltv_only_for_money_or_reports(self):
        from access.models import Permission, UserPermission

        viewer = User.objects.create_user("tp_view@t.com", "secret123", role=C.ROLE_ADMIN)
        for code in (C.PERM_VIEW_MONEY, C.PERM_VIEW_REPORTS):
            perm, _ = Permission.objects.get_or_create(codename=code, defaults={"name": code})
            UserPermission.objects.create(user=viewer, permission=perm, granted=False)
        self.student(self.a)
        api = APIClient()
        api.force_authenticate(viewer)
        res = api.get(f"/api/classes/ops/teachers/{self.teacher.pk}/performance/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.json()["ltv_shown"])
        self.assertTrue(all(m["ltv"] is None for m in res.json()["months"]))

    def test_a_picked_reason_reaches_the_cached_ltv(self):
        from classes.teacher_ltv import set_reason
        from office.models import Reason

        fault = Reason.objects.create(kind=Reason.Kind.LEAVE, text="Ustozni yoqtirmadi", teacher_fault=True)
        gone = self.student(self.a, start=date(2026, 2, 1), left=date(2026, 3, 5))
        self.student(self.a)
        before = teacher_months(self.teacher, day=TODAY)["months"][0]["ltv"]
        self.assertEqual((before["left"]["none"], before["left"]["fault"]), (1, 0))
        set_reason(classroom_id=self.a.pk, student_id=gone.pk, left_on=date(2026, 3, 5), reason_id=fault.pk, by=self.admin)
        after = teacher_months(self.teacher, day=TODAY)["months"][0]["ltv"]
        self.assertEqual((after["left"]["none"], after["left"]["fault"]), (0, 1))

    def test_a_past_month_ltv_sees_a_seat_changed_later(self):
        stays = self.student(self.a, start=date(2026, 1, 5))
        self.student(self.a, start=date(2026, 1, 5))
        february = lambda: next(m for m in teacher_months(self.teacher, day=TODAY)["months"] if m["month"] == "2026-02")["ltv"]
        self.assertEqual(february()["kept"], 2)
        ClassroomMembership.objects.filter(user=stays).update(status=ClassroomMembership.STATUS_REMOVED, seat_left_on=date(2026, 2, 10))
        self.assertEqual(february()["kept"], 1)


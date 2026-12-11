"""A student's monthly performance: attendance half, homework half (classes.performance).

The owner's rules (2026-12-11) these hold:
  * came and came late both count as there; excused leaves the count; absent is 0;
  * a student who joined mid-month is measured from the day they joined (7 of 7, never 7 of 13);
  * a homework counts in the month it fell due, once its deadline has passed, scored by the points ledger's formula;
  * one half missing leaves the other; neither is None, never 0;
  * the teacher's list carries each student's figure; a classmate's view does not.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as C
from classes.models import Assignment, Classroom, ClassroomMembership, Submission
from classes.models_attendance import AttendanceRecord, AttendanceSession
from classes.performance import classroom_performance, month_bounds, student_performance

User = get_user_model()

MARCH_END = date(2026, 3, 31)


def _at(day: date, hour=18):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour, 0))


class PerformanceFixture(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user("pf_admin@t.com", "secret123", role=C.ROLE_ADMIN)
        self.student = User.objects.create_user("pf_student@t.com", "secret123")
        self.room = Classroom.objects.create(
            name="Junior A", subject=Classroom.SUBJECT_MATH, level=Classroom.LEVEL_JUNIOR,
            lesson_days=Classroom.DAYS_ODD, created_by=self.admin,
        )
        self.seat = self._enrol(self.student)

    def _enrol(self, student, start=date(2026, 1, 1)):
        return ClassroomMembership.objects.create(
            classroom=self.room, user=student, role=ClassroomMembership.ROLE_STUDENT,
            status=ClassroomMembership.STATUS_ACTIVE, seat_start_date=start,
        )

    def _mark(self, day: date, status, student=None):
        session, _ = AttendanceSession.objects.get_or_create(
            classroom=self.room, date=day, defaults={"created_by": self.admin}
        )
        AttendanceRecord.objects.create(session=session, student=student or self.student, status=status)

    def _homework(self, due: date, *, handed_in=(), status=Assignment.STATUS_PUBLISHED, category=None):
        """A hand-in homework due on ``due``: 100 for whoever handed it in, 0 for the rest."""
        a = Assignment.objects.create(
            classroom=self.room, title=f"HW {due}", status=status, allow_file_upload=True,
            category=category or Assignment.CATEGORY_HOMEWORK, created_by=self.admin, due_at=_at(due),
        )
        for s in handed_in:
            Submission.objects.create(
                assignment=a, student=s, status=Submission.STATUS_SUBMITTED, submitted_at=_at(due, 9)
            )
        return a

    def month(self, day=MARCH_END):
        return classroom_performance(self.room, [self.student], day=day)[self.student.pk]


class MonthBoundsTests(TestCase):
    def test_a_calendar_month(self):
        self.assertEqual(month_bounds(date(2026, 2, 14)), (date(2026, 2, 1), date(2026, 2, 28)))
        self.assertEqual(month_bounds(date(2026, 12, 31)), (date(2026, 12, 1), date(2026, 12, 31)))


class AttendanceHalfTests(PerformanceFixture):
    def test_late_counts_as_there_and_excused_leaves_the_count(self):
        self._mark(date(2026, 3, 2), AttendanceRecord.STATUS_PRESENT)
        self._mark(date(2026, 3, 4), AttendanceRecord.STATUS_LATE)
        self._mark(date(2026, 3, 6), AttendanceRecord.STATUS_ABSENT)
        self._mark(date(2026, 3, 9), AttendanceRecord.STATUS_EXCUSED)
        row = self.month()
        self.assertEqual((row["attended"], row["lessons"]), (2, 3))
        self.assertEqual(row["attendance_rate"], 66.7)
        # No homework fell due: the figure is attendance alone.
        self.assertEqual((row["homework_rate"], row["rate"]), (None, 66.7))

    def test_only_this_months_lessons(self):
        self._mark(date(2026, 2, 27), AttendanceRecord.STATUS_ABSENT)
        self._mark(date(2026, 3, 2), AttendanceRecord.STATUS_PRESENT)
        self._mark(date(2026, 4, 1), AttendanceRecord.STATUS_ABSENT)
        self.assertEqual(self.month()["attendance_rate"], 100.0)

    def test_joined_mid_month_is_measured_from_joining(self):
        self.seat.seat_start_date = date(2026, 3, 15)
        self.seat.save(update_fields=["seat_start_date"])
        # A mark before the seat began (a register copied over, a trial) does not count.
        self._mark(date(2026, 3, 2), AttendanceRecord.STATUS_ABSENT)
        for d in (16, 18, 20, 23, 25, 27, 30):
            self._mark(date(2026, 3, d), AttendanceRecord.STATUS_PRESENT)
        row = self.month()
        self.assertEqual((row["attended"], row["lessons"], row["attendance_rate"]), (7, 7, 100.0))


class HomeworkHalfTests(PerformanceFixture):
    def test_the_months_homework_by_the_ledgers_formula(self):
        self._homework(date(2026, 3, 3), handed_in=[self.student])
        self._homework(date(2026, 3, 5), handed_in=[self.student])
        self._homework(date(2026, 3, 7))
        self._homework(date(2026, 3, 10), handed_in=[self.student])
        row = self.month()
        self.assertEqual((row["homework_count"], row["homework_rate"]), (4, 75.0))

    def test_left_out_drafts_classwork_other_months(self):
        self._homework(date(2026, 3, 3), handed_in=[self.student])
        self._homework(date(2026, 3, 4), status=Assignment.STATUS_DRAFT)
        self._homework(date(2026, 3, 5), category=Assignment.CATEGORY_CLASSWORK)
        self._homework(date(2026, 2, 26))
        self._homework(date(2026, 4, 2))
        row = self.month()
        self.assertEqual((row["homework_count"], row["homework_rate"]), (1, 100.0))

    def test_a_deadline_still_ahead_does_not_count_yet(self):
        Assignment.objects.create(
            classroom=self.room, title="Open", status=Assignment.STATUS_PUBLISHED, allow_file_upload=True,
            category=Assignment.CATEGORY_HOMEWORK, created_by=self.admin, due_at=timezone.now() + timedelta(hours=2),
        )
        row = classroom_performance(self.room, [self.student])[self.student.pk]
        self.assertEqual(row["homework_count"], 0)

    def test_homework_due_before_joining_is_not_owed(self):
        self.seat.seat_start_date = date(2026, 3, 15)
        self.seat.save(update_fields=["seat_start_date"])
        self._homework(date(2026, 3, 10))
        self._homework(date(2026, 3, 20), handed_in=[self.student])
        self.assertEqual(self.month()["homework_rate"], 100.0)


class CombinedTests(PerformanceFixture):
    def test_half_and_half(self):
        self._mark(date(2026, 3, 2), AttendanceRecord.STATUS_PRESENT)
        self._mark(date(2026, 3, 4), AttendanceRecord.STATUS_ABSENT)
        self._homework(date(2026, 3, 3), handed_in=[self.student])
        row = self.month()
        self.assertEqual((row["attendance_rate"], row["homework_rate"], row["rate"]), (50.0, 100.0, 75.0))
        self.assertEqual(row["month"], "2026-03")

    def test_nothing_is_none_not_zero(self):
        self.assertIsNone(self.month()["rate"])

    def test_across_groups_every_lesson_counts_once(self):
        other = Classroom.objects.create(
            name="English A", subject=Classroom.SUBJECT_ENGLISH, level=Classroom.LEVEL_JUNIOR,
            lesson_days=Classroom.DAYS_EVEN, created_by=self.admin,
        )
        ClassroomMembership.objects.create(
            classroom=other, user=self.student, role=ClassroomMembership.ROLE_STUDENT,
            status=ClassroomMembership.STATUS_ACTIVE, seat_start_date=date(2026, 1, 1),
        )
        self._mark(date(2026, 3, 2), AttendanceRecord.STATUS_PRESENT)
        session = AttendanceSession.objects.create(classroom=other, date=date(2026, 3, 3), created_by=self.admin)
        AttendanceRecord.objects.create(session=session, student=self.student, status=AttendanceRecord.STATUS_ABSENT)
        row = student_performance(self.student, [self.room, other], day=MARCH_END)
        self.assertEqual((row["attended"], row["lessons"], row["rate"]), (1, 2, 50.0))


class TeacherListTests(PerformanceFixture):
    def setUp(self):
        super().setUp()
        self.teacher = User.objects.create_user("pf_teacher@t.com", "secret123", role=C.ROLE_TEACHER, subject="math")
        self.room.teacher = self.teacher
        self.room.save(update_fields=["teacher"])
        ClassroomMembership.objects.create(
            classroom=self.room, user=self.teacher, role=ClassroomMembership.ROLE_TEACHER,
            status=ClassroomMembership.STATUS_ACTIVE,
        )
        self._mark(timezone.localdate(), AttendanceRecord.STATUS_PRESENT)
        self.client = APIClient()

    def rows(self, user):
        self.client.force_authenticate(user)
        res = self.client.get(f"/api/classes/{self.room.pk}/people/")
        self.assertEqual(res.status_code, 200, res.content)
        return {r["user"]["id"]: r for r in res.json()}

    def test_the_teacher_sees_each_students_month(self):
        rows = self.rows(self.teacher)
        perf = rows[self.student.pk]["performance"]
        self.assertEqual((perf["attendance_rate"], perf["rate"]), (100.0, 100.0))
        self.assertIsNone(rows[self.teacher.pk]["performance"])

    def test_a_classmate_does_not(self):
        rows = self.rows(self.student)
        self.assertIsNone(rows[self.student.pk]["performance"])


class HistoryTests(PerformanceFixture):
    """The profile's Performans tab: every month since the student came, with the lessons and homework behind it."""

    def history(self, day=date(2026, 3, 20)):
        from classes.performance import student_history

        return student_history(self.student, day=day)

    def test_every_month_since_coming_newest_first_with_its_facts(self):
        self._mark(date(2026, 1, 5), AttendanceRecord.STATUS_PRESENT)
        self._mark(date(2026, 1, 7), AttendanceRecord.STATUS_ABSENT)
        self._mark(date(2026, 3, 2), AttendanceRecord.STATUS_LATE)
        self._mark(date(2026, 3, 4), AttendanceRecord.STATUS_EXCUSED)
        self._homework(date(2026, 3, 3), handed_in=[self.student])
        self._homework(date(2026, 3, 5))
        data = self.history()
        self.assertEqual(data["since"], "2026-01-01")
        self.assertEqual([m["month"] for m in data["months"]], ["2026-03", "2026-02", "2026-01"])
        march, february, january = data["months"]
        self.assertEqual((march["attendance_rate"], march["homework_rate"], march["rate"]), (100.0, 50.0, 75.0))
        self.assertEqual(
            [(r["date"], r["status"], r["counted"]) for r in march["facts"]["lessons"]],
            [("2026-03-04", "EXCUSED", False), ("2026-03-02", "LATE", True)],
        )
        self.assertEqual([(h["due"], h["percent"]) for h in march["facts"]["homework"]], [("2026-03-05", 0.0), ("2026-03-03", 100.0)])
        self.assertEqual(march["groups"][0]["name"], "Junior A")
        self.assertIsNone(february["rate"])
        self.assertEqual((january["attended"], january["lessons"], january["rate"]), (1, 2, 50.0))
        # Every month added together: 2 of 3 lessons, homework 50.
        self.assertEqual((data["overall"]["attendance_rate"], data["overall"]["homework_rate"]), (66.7, 50.0))

    def test_a_seat_counts_from_its_first_day_to_its_last(self):
        self.seat.seat_start_date = date(2026, 2, 10)
        self.seat.status = ClassroomMembership.STATUS_REMOVED
        self.seat.seat_left_on = date(2026, 3, 3)
        self.seat.save(update_fields=["seat_start_date", "status", "seat_left_on"])
        self._mark(date(2026, 2, 2), AttendanceRecord.STATUS_ABSENT)  # before the seat began
        self._mark(date(2026, 2, 16), AttendanceRecord.STATUS_PRESENT)
        self._homework(date(2026, 3, 10))  # after the seat ended: never owed
        data = self.history()
        self.assertEqual([m["month"] for m in data["months"]], ["2026-03", "2026-02"])
        self.assertEqual(data["months"][0]["facts"]["homework"], [])
        self.assertEqual((data["months"][1]["attended"], data["months"][1]["lessons"]), (1, 1))

    def test_an_open_homework_is_not_listed_yet(self):
        self._homework(date(2026, 3, 25))
        self.assertEqual(self.history(day=date(2026, 3, 20))["months"][0]["facts"]["homework"], [])

    def test_never_in_a_group_has_nothing(self):
        other = User.objects.create_user("pf_none@t.com", "secret123")
        from classes.performance import student_history

        self.assertEqual(student_history(other), {"since": None, "overall": None, "months": []})

    def test_the_profiles_part(self):
        self._mark(timezone.localdate(), AttendanceRecord.STATUS_PRESENT)
        api = APIClient()
        api.force_authenticate(self.admin)
        res = api.get(f"/api/users/admin/people/{self.student.pk}/performance/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["months"][0]["facts"]["lessons"][0]["status"], "PRESENT")

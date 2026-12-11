"""The teacher's monthly LTV (classes.teacher_ltv) and the leave reasons behind it (owner, 2026-12-11).

  * students = in the teacher's groups on the 1st + joined during the month, once each; demo seats are not students;
  * a move to another teacher's group is a leave; between the teacher's own groups it is not;
  * a reason's "ustozga oid" tick decides a leave; not the teacher's doing and no reason yet are shown, left out of the %;
  * a closed group's last leavers are not leaves;
  * the midterm rule (failed in the 31 days before leaving) decides by the midterm month's performance, ahead of a reason.
"""

from __future__ import annotations

from datetime import date, datetime

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as C
from classes.models import Classroom, ClassroomMembership, MidtermSchedule
from classes.models_attendance import AttendanceRecord, AttendanceSession
from classes.models_leave import SeatLeave, reason_for, record_leave
from classes.teacher_ltv import LeaveRefused, month_report, set_reason
from midterms.models import Midterm, MidtermOutcome
from office.models import Reason

User = get_user_model()

MONTH = "2026-03"


def _at(day: date, hour=10):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour, 0))


class LtvFixture(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user("ltv_admin@t.com", "secret123", role=C.ROLE_ADMIN)
        self.teacher = self._teacher("ltv_t1@t.com", "Aziza")
        self.other = self._teacher("ltv_t2@t.com", "Bobur")
        self.room = self._room("Junior A", self.teacher)
        self.fault = Reason.objects.create(kind=Reason.Kind.LEAVE, text="Ustozni yoqtirmadi", teacher_fault=True)
        self.not_fault = Reason.objects.create(kind=Reason.Kind.LEAVE, text="SAT topshirdi", teacher_fault=False)
        self.n = 0

    def _teacher(self, email, first):
        return User.objects.create_user(email, "secret123", role=C.ROLE_TEACHER, subject="math", first_name=first)

    def _room(self, name, teacher, active=True):
        return Classroom.objects.create(
            name=name, subject=Classroom.SUBJECT_MATH, level=Classroom.LEVEL_JUNIOR, lesson_days=Classroom.DAYS_ODD,
            created_by=self.admin, teacher=teacher, is_active=active,
        )

    def student(self):
        self.n += 1
        return User.objects.create_user(f"ltv_s{self.n}@t.com", "secret123", first_name=f"S{self.n}")

    def seat(self, room, student, start, left=None, trial=False):
        return ClassroomMembership.objects.create(
            classroom=room, user=student, role=ClassroomMembership.ROLE_STUDENT,
            status=ClassroomMembership.STATUS_REMOVED if left else ClassroomMembership.STATUS_ACTIVE,
            seat_start_date=start, seat_left_on=left,
            seat_status=ClassroomMembership.SEAT_TRIAL if trial else ClassroomMembership.SEAT_ACTIVE,
        )

    def row(self, teacher=None):
        teacher = teacher or self.teacher
        return next(r for r in month_report(MONTH)["rows"] if r["teacher"]["id"] == teacher.pk)


class CountsTests(LtvFixture):
    def test_kept_over_the_counted(self):
        """Left out of the figure: not the teacher's doing, and no reason yet. Counted: the kept and the teacher's."""
        kept = [self.student() for _ in range(3)]
        for s in kept:
            self.seat(self.room, s, date(2026, 1, 10))
        late = self.student()
        self.seat(self.room, late, date(2026, 3, 16))
        quit_ = self.student()
        self.seat(self.room, quit_, date(2026, 1, 10), left=date(2026, 3, 5))
        record_leave(self.room, quit_, date(2026, 3, 5), "ustozni  yoqtirmadi", by=self.admin)
        sat = self.student()
        self.seat(self.room, sat, date(2026, 1, 10), left=date(2026, 3, 9))
        record_leave(self.room, sat, date(2026, 3, 9), "SAT topshirdi", by=self.admin)
        lcup = self.student()
        self.seat(self.room, lcup, date(2026, 1, 10), left=date(2026, 3, 12))

        row = self.row()
        self.assertEqual((row["total"], row["at_start"], row["joined"]), (7, 6, 1))
        self.assertEqual(row["left"], {"fault": 1, "not_fault": 1, "none": 1, "closed": 0})
        self.assertEqual((row["kept"], row["counted"], row["ltv"]), (4, 5, 80.0))
        states = {r["student"]["id"]: r["state"] for r in row["leavers"]}
        self.assertEqual(states, {quit_.pk: "fault", sat.pk: "not_fault", lcup.pk: "none"})

    def test_demo_seats_and_other_months_are_not_counted(self):
        self.seat(self.room, self.student(), date(2026, 3, 2), trial=True)
        self.seat(self.room, self.student(), date(2026, 1, 10), left=date(2026, 2, 20))
        self.seat(self.room, self.student(), date(2026, 4, 2))
        self.seat(self.room, self.student(), date(2026, 1, 10))
        row = self.row()
        self.assertEqual((row["total"], row["kept"], row["ltv"]), (1, 1, 100.0))

    def test_a_move_between_the_teachers_own_groups_is_no_leave(self):
        second = self._room("Middle A", self.teacher)
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 10))
        self.seat(second, s, date(2026, 3, 10))
        row = self.row()
        self.assertEqual((row["total"], row["kept"], row["leavers"]), (1, 1, []))

    def test_a_move_to_another_teacher_is_a_leave_for_this_one(self):
        theirs = self._room("Junior B", self.other)
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 10))
        self.seat(theirs, s, date(2026, 3, 10))
        record_leave(self.room, s, date(2026, 3, 10), "Ustozni yoqtirmadi", by=self.admin)
        mine = self.row()
        self.assertEqual(mine["left"]["fault"], 1)
        self.assertEqual(mine["leavers"][0]["moved_to"], {"id": theirs.pk, "name": "Junior B", "teacher": "Bobur"})
        theirs_row = self.row(self.other)
        self.assertEqual((theirs_row["joined"], theirs_row["kept"]), (1, 1))

    def test_a_closed_groups_last_leavers_are_not_leaves(self):
        done = self._room("Senior Z", self.teacher, active=False)
        for _ in range(2):
            self.seat(done, self.student(), date(2026, 1, 10), left=date(2026, 3, 20))
        self.seat(self.room, self.student(), date(2026, 1, 10))
        row = self.row()
        self.assertEqual(row["left"]["closed"], 2)
        self.assertEqual((row["kept"], row["counted"], row["ltv"]), (1, 1, 100.0))

    def test_nobody_left_to_count_is_none(self):
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 12))
        self.assertIsNone(self.row()["ltv"])


class MidtermRuleTests(LtvFixture):
    def setUp(self):
        super().setUp()
        self.midterm = Midterm.objects.create(title="Month 2 midterm", subject=Midterm.MATH)
        MidtermSchedule.objects.create(classroom=self.room, midterm=self.midterm, starts_at=_at(date(2026, 2, 25)))

    def failed(self, student, on: date):
        outcome = MidtermOutcome.objects.create(midterm=self.midterm, student=student, score=40, pass_mark=60, passed=False)
        MidtermOutcome.objects.filter(pk=outcome.pk).update(decided_at=_at(on))

    def attended(self, student, statuses):
        for i, status in enumerate(statuses):
            session, _ = AttendanceSession.objects.get_or_create(
                classroom=self.room, date=date(2026, 2, 2 + 2 * i), defaults={"created_by": self.admin}
            )
            AttendanceRecord.objects.create(session=session, student=student, status=status)

    def test_failed_while_doing_the_work_is_the_teachers(self):
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 3))
        self.attended(s, [AttendanceRecord.STATUS_PRESENT] * 5)
        self.failed(s, date(2026, 2, 25))
        # A reason saying otherwise does not beat the rule.
        record_leave(self.room, s, date(2026, 3, 3), "SAT topshirdi", by=self.admin)
        leaver = self.row()["leavers"][0]
        self.assertEqual(leaver["state"], "fault")
        self.assertEqual((leaver["midterm"]["month"], leaver["midterm"]["performance"]), ("2026-02", 100.0))

    def test_failed_without_doing_the_work_is_not(self):
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 3))
        self.attended(s, [AttendanceRecord.STATUS_PRESENT, AttendanceRecord.STATUS_ABSENT, AttendanceRecord.STATUS_ABSENT])
        self.failed(s, date(2026, 2, 25))
        leaver = self.row()["leavers"][0]
        self.assertEqual((leaver["state"], leaver["midterm"]["performance"]), ("not_fault", 33.3))

    def test_a_fail_long_before_leaving_does_not_decide(self):
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 30))
        self.attended(s, [AttendanceRecord.STATUS_PRESENT] * 3)
        self.failed(s, date(2026, 2, 25))
        self.assertEqual(self.row()["leavers"][0]["state"], "none")


class ReasonTests(LtvFixture):
    def test_typed_words_find_the_listed_reason(self):
        self.assertEqual(reason_for("  sat   TOPSHIRDI "), self.not_fault)
        self.assertIsNone(reason_for("Boshqa shaharga ko'chdi"))

    def test_free_text_keeps_its_words_and_no_reason(self):
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 5))
        record_leave(self.room, s, date(2026, 3, 5), "Boshqa shaharga ko'chdi", by=self.admin)
        leaver = self.row()["leavers"][0]
        self.assertEqual((leaver["state"], leaver["note"], leaver["reason"]), ("none", "Boshqa shaharga ko'chdi", None))

    def test_a_reason_picked_after_the_fact(self):
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10), left=date(2026, 3, 5))
        set_reason(classroom_id=self.room.pk, student_id=s.pk, left_on=date(2026, 3, 5), reason_id=self.not_fault.pk, by=self.admin)
        self.assertEqual(self.row()["leavers"][0]["state"], "not_fault")
        set_reason(classroom_id=self.room.pk, student_id=s.pk, left_on=date(2026, 3, 5), reason_id=None, by=self.admin)
        self.assertEqual(self.row()["leavers"][0]["state"], "none")
        self.assertEqual(SeatLeave.objects.count(), 1)

    def test_only_a_real_leave_takes_a_reason(self):
        s = self.student()
        self.seat(self.room, s, date(2026, 1, 10))
        with self.assertRaises(LeaveRefused):
            set_reason(classroom_id=self.room.pk, student_id=s.pk, left_on=date(2026, 3, 5), reason_id=self.fault.pk, by=self.admin)


class ApiTests(LtvFixture):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.s = self.student()
        self.seat(self.room, self.s, date(2026, 1, 10), left=date(2026, 3, 5))

    def test_the_report_and_a_reason_through_the_api(self):
        self.client.force_authenticate(self.admin)
        res = self.client.get("/api/classes/ops/ltv/", {"month": MONTH})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["total"]["left"]["none"], 1)
        res = self.client.post(
            "/api/classes/ops/ltv/reason/",
            {"classroom": self.room.pk, "student": self.s.pk, "left_on": "2026-03-05", "reason": self.fault.pk},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self.row()["left"]["fault"], 1)

    def test_a_teacher_may_not_read_it(self):
        self.client.force_authenticate(self.teacher)
        self.assertEqual(self.client.get("/api/classes/ops/ltv/", {"month": MONTH}).status_code, 403)

    def test_a_bad_month_is_refused(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get("/api/classes/ops/ltv/", {"month": "2026-13"}).status_code, 400)

    def test_the_reasons_list_carries_the_tick(self):
        # Sozlamalar is the owner's.
        owner = User.objects.create_user(None, password=None, username="ltv_owner", role="super_admin")
        self.client.force_authenticate(owner)
        res = self.client.patch(f"/api/office/reasons/{self.fault.pk}/", {"teacher_fault": False}, format="json")
        self.assertIn(res.status_code, (200, 204), res.content)
        self.fault.refresh_from_db()
        self.assertFalse(self.fault.teacher_fault)
        rows = self.client.get("/api/office/reasons/").json()["rows"]
        self.assertFalse(next(r for r in rows if r["id"] == self.fault.pk)["teacher_fault"])

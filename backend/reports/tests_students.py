"""The student reports (lc-up's O'quvchilar reports and Student app) and the follow-ups.

    python manage.py test reports --settings=config.settings_test_nomigrations
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from classes.models import Assignment, Classroom, ClassroomMembership as M, Submission, SubmissionReview
from classes.models_attendance import AttendanceRecord as R, AttendanceSession
from classes.models_membership_audit import ClassroomMembershipEvent as Event
from classes.models_schedule import MidtermSchedule
from exams.models import Module
from lcup.models import LcupStudentLink
from midterms.models import Midterm, MidtermAttempt, MidtermOutcome
from mocks.models import Mock, MockAttempt, MockSession
from rewards.models import CoinTransaction, StudentWallet
from users.models import RefreshSession

from reports import students as S
from reports.models import FollowUp

User = get_user_model()
DEC = (date(2026, 12, 1), date(2026, 12, 31))


def at(day: date, hour: int = 10):
    return timezone.make_aware(datetime.combine(day, time(hour)))


class Base(TestCase):
    def setUp(self):
        self.admin = User.objects.create(username="adm", role="admin", first_name="Ali", last_name="Admin")
        self.teacher = User.objects.create(username="t1", role="teacher", first_name="Nodir", last_name="Ustoz")
        self.room = self.make_room("Junior G1 | Math | Nodir", teacher=self.teacher)
        self.n = 0

    def make_room(self, name, *, teacher=None, level=Classroom.LEVEL_JUNIOR, subject=Classroom.SUBJECT_MATH, price=None):
        return Classroom.objects.create(
            name=name, subject=subject, level=level, lesson_days=Classroom.DAYS_ODD, teacher=teacher,
            created_by=self.admin, monthly_price=price,
        )

    def student(self, room=None, *, name=None, status=M.STATUS_ACTIVE, **extra):
        self.n += 1
        user = User.objects.create(
            username=f"s{self.n}", role="student", first_name=name or f"Talaba{self.n}", last_name="X",
            phone_number=f"99890000{self.n:04d}", **extra,
        )
        if room is not False:
            M.objects.create(classroom=room or self.room, user=user, role=M.ROLE_STUDENT, status=status)
        return user

    def mark(self, student, day, status, room=None, **extra):
        session, _ = AttendanceSession.objects.get_or_create(classroom=room or self.room, date=day)
        return R.objects.create(session=session, student=student, status=status, **extra)

    def same_queries(self, build, grow):
        """``build`` costs as many queries after ``grow`` adds more of everything: no query per row."""
        with CaptureQueriesContext(connection) as small:
            build()
        grow()
        with self.assertNumQueries(len(small.captured_queries)):
            build()


def make_midterm(title, *, pass_mark=500, retake_of=None):
    return Midterm.objects.create(
        title=title, subject=Midterm.MATH, scoring_scale=Midterm.SCALE_800,
        midterm_type=Midterm.TYPE_RETAKE if retake_of else Midterm.TYPE_MIDTERM, pass_mark=pass_mark, retake_of=retake_of,
        duration_minutes=30, question_module=Module.objects.create(practice_test=None, module_order=1, time_limit_minutes=30),
        is_published=True,
    )


def sit(midterm, student, *, score, when):
    attempt = MidtermAttempt.objects.create(
        midterm=midterm, student=student, current_state=MidtermAttempt.STATE_COMPLETED, is_completed=True, score=score,
        started_at=when, submitted_at=when, completed_at=when,
    )
    MidtermOutcome.record_for(attempt)
    return attempt


# ── Ballar ───────────────────────────────────────────────────────────────────


class ScoresTests(Base):
    def grade(self, student, percent, day, *, category=Assignment.CATEGORY_HOMEWORK, room=None):
        work = Assignment.objects.create(
            classroom=room or self.room, created_by=self.admin, title=f"HW {percent}", category=category, max_score=Decimal("10"),
        )
        sub = Submission.objects.create(assignment=work, student=student, status="SUBMITTED")
        review = SubmissionReview.objects.create(submission=sub, teacher=self.teacher, grade=Decimal(percent) / 10)
        SubmissionReview.objects.filter(pk=review.pk).update(reviewed_at=at(day))

    def test_marks_average_and_bands(self):
        good, weak, none = self.student(name="Good"), self.student(name="Weak"), self.student(name="None")
        self.grade(good, 90, date(2026, 12, 3))
        self.grade(good, 80, date(2026, 12, 5), category=Assignment.CATEGORY_CLASSWORK)
        self.grade(weak, 40, date(2026, 12, 4))
        self.grade(weak, 90, date(2026, 11, 4))  # before the period
        sit(make_midterm("Midterm 1"), weak, score=400, when=at(date(2026, 12, 6)))  # 400/800 = 50 %
        r = S.scores_report(*DEC, S.Scope())
        rows = {row["name"]: row for row in r["rows"]}
        self.assertEqual(rows["Good X"]["average"], 85.0)
        self.assertEqual(rows["Good X"]["average_mark"], 4)
        self.assertEqual(rows["Good X"]["last"]["kind"], "Sinf ishi")
        self.assertEqual([g["percent"] for g in rows["Good X"]["recent"]], [80.0, 90.0])  # newest first
        self.assertEqual(rows["Weak X"]["average"], 45.0)
        self.assertEqual(rows["Weak X"]["marks"], {"2": 2})
        self.assertEqual(rows["Weak X"]["last"]["kind"], "Imtihon")
        self.assertIsNone(rows["None X"]["average"])
        self.assertEqual(r["summary"], {"excellent": 0, "good": 1, "fair": 0, "poor": 1, "average": 65.0, "graded": 2, "students": 3})
        self.assertEqual(r["rows"][0]["name"], "Weak X")  # the weakest first, the ungraded last
        self.assertEqual(r["rows"][-1]["name"], "None X")

    def test_the_group_filter(self):
        other = self.make_room("Senior G2 | English | Zara", level=Classroom.LEVEL_SENIOR, subject=Classroom.SUBJECT_ENGLISH)
        self.student(name="Here")
        self.student(other, name="There")
        names = [r["name"] for r in S.scores_report(*DEC, S.Scope(group=other.pk))["rows"]]
        self.assertEqual(names, ["There X"])
        names = [r["name"] for r in S.scores_report(*DEC, S.Scope(course="junior-MATH"))["rows"]]
        self.assertEqual(names, ["Here X"])
        names = [r["name"] for r in S.scores_report(*DEC, S.Scope(teacher=self.teacher.pk))["rows"]]
        self.assertEqual(names, ["Here X"])

    def test_no_query_per_student(self):
        s = self.student()
        self.grade(s, 70, date(2026, 12, 2))

        def grow():
            for _ in range(4):
                more = self.student()
                self.grade(more, 60, date(2026, 12, 3))
                sit(make_midterm(f"M{more.pk}"), more, score=600, when=at(date(2026, 12, 4)))

        self.same_queries(lambda: S.scores_report(*DEC, S.Scope()), grow)


# ── Davomat ──────────────────────────────────────────────────────────────────


class AttendanceTests(Base):
    def test_rows_streaks_reasons_and_cards(self):
        a, b, c = self.student(name="Absent"), self.student(name="Present"), self.student(name="Unmarked")
        for d in (2, 4, 7):
            self.mark(a, date(2026, 12, d), R.STATUS_ABSENT)
        self.mark(a, date(2026, 12, 9), R.STATUS_EXCUSED, note="Kasal")
        self.mark(b, date(2026, 12, 2), R.STATUS_PRESENT)
        self.mark(b, date(2026, 12, 4), R.STATUS_LATE)
        self.mark(b, date(2026, 11, 30), R.STATUS_ABSENT)  # before the period
        r = S.attendance_report(*DEC, S.Scope())
        self.assertEqual(len(r["rows"]), 1)
        row = r["rows"][0]
        self.assertEqual((row["name"], row["missed"], row["streak"], row["reason"]), ("Absent X", 4, 4, "Kasal"))
        self.assertEqual(row["last"], {"date": "2026-12-09", "status": R.STATUS_EXCUSED})
        self.assertEqual(row["group"]["teacher"], "Nodir Ustoz")
        self.assertEqual(r["summary"], {"missed": 1, "came": 1, "unmarked": 1, "at_risk": 1, "students": 3})
        self.assertEqual(r["days"][0], {"date": "2026-12-02", "missed": 1, "late": 0, "present": 1})
        self.assertNotIn(c.pk, [x["id"] for x in r["rows"]])

    def test_a_reasonless_absence_says_so(self):
        a = self.student()
        self.mark(a, date(2026, 12, 2), R.STATUS_ABSENT)
        self.assertEqual(S.attendance_report(*DEC, S.Scope())["rows"][0]["reason"], S.NO_REASON)

    def test_no_query_per_student(self):
        self.mark(self.student(), date(2026, 12, 2), R.STATUS_ABSENT)

        def grow():
            for i in range(4):
                s = self.student()
                self.mark(s, date(2026, 12, 2), R.STATUS_ABSENT)
                self.mark(s, date(2026, 12, 4 + i), R.STATUS_PRESENT)

        self.same_queries(lambda: S.attendance_report(*DEC, S.Scope()), grow)


# ── Xavfli ───────────────────────────────────────────────────────────────────


class RiskTests(Base):
    ON = date(2026, 12, 20)

    def test_each_rule(self):
        priced = self.make_room("Senior G4 | Math | Nodir", teacher=self.teacher, price=500_000)
        absent = self.student(name="Absent")  # 4 missed in 30 days, and this month's attendance 0 %
        for d in (1, 3, 5, 8):
            self.mark(absent, date(2026, 12, d), R.STATUS_ABSENT)
        low = self.student(name="Low")  # 2 of 4 this month = 50 %
        for d, st in ((1, R.STATUS_PRESENT), (3, R.STATUS_PRESENT), (5, R.STATUS_ABSENT), (8, R.STATUS_ABSENT)):
            self.mark(low, date(2026, 12, d), st)
        failed = self.student(name="Failed")
        sit(make_midterm("Month 3"), failed, score=300, when=at(date(2026, 12, 10)))
        owes = self.student(priced, name="Owes")
        LcupStudentLink.objects.create(lcup_student_id=1, name="Owes", user=owes, balance=Decimal("-600000"))
        small = self.student(priced, name="Small")
        LcupStudentLink.objects.create(lcup_student_id=2, name="Small", user=small, balance=Decimal("-100000"))
        fine = self.student(name="Fine")
        for d in (1, 3, 5, 8):
            self.mark(fine, date(2026, 12, d), R.STATUS_PRESENT)
        passed = self.student(name="Passed")  # failed, then passed a later one: the last one counts
        sit(make_midterm("Month 2"), passed, score=300, when=at(date(2026, 11, 10)))
        sit(make_midterm("Month 3b"), passed, score=600, when=at(date(2026, 12, 10)))

        r = S.risk_report(self.ON, S.Scope())
        codes = {row["name"]: [x["code"] for x in row["reasons"]] for row in r["rows"]}
        self.assertEqual(codes, {
            "Absent X": ["absences", "attendance"],
            "Low X": ["attendance"],
            "Failed X": ["midterm"],
            "Owes X": ["debt"],
        })
        self.assertEqual(r["rows"][0]["name"], "Absent X")  # most reasons first
        self.assertEqual(r["summary"]["total"], 4)
        self.assertEqual(r["summary"]["debt"], 1)
        self.assertEqual(r["summary"]["students"], 7)
        low_row = next(row for row in r["rows"] if row["name"] == "Low X")
        self.assertEqual(low_row["attendance"], 50.0)
        # People, not money: no amount anywhere.
        self.assertNotIn("600000", str(r))

    def test_three_absences_is_not_more_than_three(self):
        s = self.student()
        for d in (22, 24, 26):  # inside the 30 days, outside December: the month's rate has nothing to say
            self.mark(s, date(2026, 11, d), R.STATUS_ABSENT)
        r = S.risk_report(self.ON, S.Scope())
        self.assertEqual((r["summary"]["absences"], r["summary"]["total"]), (0, 0))
        self.mark(s, date(2026, 11, 28), R.STATUS_ABSENT)
        self.assertEqual(S.risk_report(self.ON, S.Scope())["summary"]["absences"], 1)

    def test_no_query_per_student(self):
        first = self.student()
        self.mark(first, date(2026, 12, 2), R.STATUS_ABSENT)
        LcupStudentLink.objects.create(lcup_student_id=99, name="x", user=first, balance=Decimal("-1"))

        def grow():
            for i in range(4):
                s = self.student()
                self.mark(s, date(2026, 12, 2), R.STATUS_ABSENT)
                sit(make_midterm(f"M{i}"), s, score=100, when=at(date(2026, 12, 3)))
                LcupStudentLink.objects.create(lcup_student_id=100 + i, name="x", user=s, balance=Decimal("-1"))

        self.same_queries(lambda: S.risk_report(self.ON, S.Scope()), grow)


# ── Guruhdan chiqish ─────────────────────────────────────────────────────────


class LeftTests(Base):
    def remove(self, user, room=None, *, day, seat=M.SEAT_ACTIVE):
        m = M.objects.get(classroom=room or self.room, user=user)
        m.seat_status = seat
        m.status = M.STATUS_REMOVED
        m.save()
        Event.objects.filter(student=user, action=Event.ACTION_REMOVED).update(created_at=at(day))

    def test_rows_reasons_states_and_who(self):
        other = self.make_room("Junior G2 | Math | Nodir", teacher=self.teacher)
        left, moved, frozen, back = (self.student(name=n) for n in ("Left", "Moved", "Frozen", "Back"))
        self.remove(left, day=date(2026, 12, 3))
        FollowUp.objects.create(student=left, month="2026-12", report="chiqish", note="Bitiruvchi")
        self.remove(moved, day=date(2026, 12, 4))
        M.objects.create(classroom=other, user=moved, role=M.ROLE_STUDENT)
        Event.objects.filter(student=moved, action=Event.ACTION_ADDED, classroom=other).update(created_at=at(date(2026, 12, 5)))
        self.remove(frozen, day=date(2026, 12, 6), seat=M.SEAT_FROZEN)
        self.remove(back, day=date(2026, 12, 7))
        M.objects.filter(classroom=self.room, user=back).update(status=M.STATUS_ACTIVE)
        old = self.student(name="Old")
        self.remove(old, day=date(2026, 11, 7))  # before the period

        r = S.left_report(*DEC, S.Scope())
        rows = {row["name"]: row for row in r["rows"]}
        self.assertEqual(set(rows), {"Left X", "Moved X", "Frozen X", "Back X"})
        self.assertEqual((rows["Left X"]["reason"], rows["Left X"]["reason_written"]), ("Bitiruvchi", True))
        self.assertEqual(rows["Moved X"]["reason"], S.TRANSFER_REASON)
        self.assertEqual(rows["Frozen X"]["reason"], S.NO_LEFT_REASON)
        self.assertEqual(rows["Frozen X"]["state"], M.SEAT_FROZEN)
        self.assertEqual(rows["Back X"]["state"], "returned")
        self.assertEqual(rows["Left X"]["by"], S.SYSTEM_ACTOR)
        self.assertEqual(r["rows"][0]["name"], "Back X")  # newest first
        self.assertEqual(r["summary"]["total"], 4)
        self.assertEqual(r["summary"]["top_reason"], {"label": S.NO_LEFT_REASON, "count": 2})
        self.assertEqual(r["by_reason"][0]["count"], 2)

    def test_scoped_to_a_group(self):
        other = self.make_room("Senior G9 | English | X", subject=Classroom.SUBJECT_ENGLISH, level=Classroom.LEVEL_SENIOR)
        a, b = self.student(name="A"), self.student(other, name="B")
        self.remove(a, day=date(2026, 12, 3))
        self.remove(b, other, day=date(2026, 12, 3))
        self.assertEqual([r["name"] for r in S.left_report(*DEC, S.Scope(group=other.pk))["rows"]], ["B X"])

    def test_no_query_per_row(self):
        self.remove(self.student(), day=date(2026, 12, 3))

        def grow():
            for i in range(4):
                room = self.make_room(f"G{i}", teacher=self.teacher)
                self.remove(self.student(room), room, day=date(2026, 12, 4 + i))

        self.same_queries(lambda: S.left_report(*DEC, S.Scope()), grow)


# ── Retention ────────────────────────────────────────────────────────────────


class RetentionTests(Base):
    def seat(self, user, *, start, left=None, room=None):
        m = M.objects.get(classroom=room or self.room, user=user)
        m.seat_start_date = start
        if left:
            m.status, m.seat_left_on = M.STATUS_REMOVED, left
        m.save()

    def test_month_by_month(self):
        stay, go, new = self.student(name="Stay"), self.student(name="Go"), self.student(name="New")
        self.seat(stay, start=date(2026, 9, 1))
        self.seat(go, start=date(2026, 9, 1), left=date(2026, 11, 15))
        self.seat(new, start=date(2026, 11, 10))
        M.objects.filter(user__in=[stay, go, new]).update(joined_at=at(date(2026, 9, 1)))
        trial = self.student(name="Trial", status=M.STATUS_REMOVED)  # a trial that never stayed
        M.objects.filter(user=trial).update(seat_status=M.SEAT_TRIAL, seat_start_date=date(2026, 11, 2), seat_left_on=date(2026, 11, 5))

        r = S.retention_report(date(2026, 10, 1), date(2026, 12, 31), S.Scope(), today=date(2026, 12, 20))
        months = {m["month"]: m for m in r["months"]}
        self.assertEqual(
            {k: (m["start"], m["new"], m["left"], m["end"]) for k, m in months.items()},
            {"2026-10": (2, 0, 0, 2), "2026-11": (2, 1, 1, 2), "2026-12": (2, 0, 0, 2)},
        )
        self.assertEqual(months["2026-11"]["retention"], 50.0)
        self.assertEqual(months["2026-11"]["cohort_kept"], 100.0)
        self.assertEqual(r["summary"]["left"], 1)
        self.assertEqual(r["summary"]["retention"], 50.0)
        self.assertEqual(r["summary"]["churn"], 50.0)
        self.assertEqual(r["by_course"], [{"key": "junior-MATH", "label": "Junior Math", "count": 1}])
        self.assertEqual(r["by_teacher"][0]["name"], "Nodir Ustoz")
        self.assertEqual(sum(b["count"] for b in r["tenure"]), 1)
        self.assertEqual(r["tenure"][1], {"label": "1–3 oy", "count": 1})  # 1 Sep → 15 Nov: two and a half months

    def test_a_removal_without_a_date_takes_the_historys_day(self):
        gone = self.student(name="Gone")
        self.seat(gone, start=date(2026, 9, 1))
        M.objects.filter(user=gone).update(joined_at=at(date(2026, 9, 1)))
        m = M.objects.get(user=gone)
        m.status = M.STATUS_REMOVED
        m.save()  # seat_left_on stays empty, as before the field existed
        Event.objects.filter(student=gone, action=Event.ACTION_REMOVED).update(created_at=at(date(2026, 10, 20)))
        r = S.retention_report(date(2026, 10, 1), date(2026, 10, 31), S.Scope(), today=date(2026, 12, 20))
        self.assertEqual((r["months"][0]["start"], r["months"][0]["left"]), (1, 1))


# ── Imtihonlar ───────────────────────────────────────────────────────────────


class ExamsTests(Base):
    def test_midterms_mocks_teachers_and_who_failed(self):
        a, b, c = self.student(name="A"), self.student(name="B"), self.student(name="C")
        midterm = make_midterm("Month 3", pass_mark=500)
        MidtermSchedule.objects.create(classroom=self.room, midterm=midterm, starts_at=at(date(2026, 12, 10)))
        sit(midterm, a, score=700, when=at(date(2026, 12, 10)))
        sit(midterm, b, score=300, when=at(date(2026, 12, 10)))  # c never sat: absent
        mock = Mock.objects.create(title="Mock 5", is_published=True)
        session = MockSession.objects.create(mock=mock, session_date=date(2026, 12, 12), classroom=self.room)
        MockAttempt.objects.create(mock=mock, student=a, session=session, is_completed=True, total_score=1200)
        MockAttempt.objects.create(mock=mock, student=b, session=session, is_completed=True, total_score=1000)

        r = S.exams_report(*DEC, S.Scope())
        mid = next(row for row in r["rows"] if row["kind"] == "midterm")
        self.assertEqual((mid["roster"], mid["sat"], mid["passed"], mid["failed"], mid["absent"]), (3, 2, 1, 1, 1))
        self.assertEqual(mid["pass_rate"], 33.3)
        self.assertEqual((mid["average"], mid["scale"], mid["date"]), (500.0, 800, "2026-12-10"))
        mock_row = next(row for row in r["rows"] if row["kind"] == "mock")
        self.assertEqual((mock_row["average"], mock_row["sat"], mock_row["date"]), (1100.0, 2, "2026-12-12"))
        self.assertEqual([f["name"] for f in r["failed"]], ["B X"])
        self.assertEqual(r["teachers"][0]["name"], "Nodir Ustoz")
        self.assertEqual(r["summary"]["groups"], 1)
        self.assertEqual(r["summary"]["students"], 3)
        self.assertEqual(r["summary"]["pass_rate"], 33.3)

    def test_another_month_is_not_shown(self):
        midterm = make_midterm("Month 2")
        MidtermSchedule.objects.create(classroom=self.room, midterm=midterm, starts_at=at(date(2026, 11, 10)))
        self.assertEqual(S.exams_report(*DEC, S.Scope())["rows"], [])

    def test_no_query_per_group(self):
        def add(i):
            room = self.make_room(f"G{i}", teacher=self.teacher)
            midterm = make_midterm(f"M{i}")
            MidtermSchedule.objects.create(classroom=room, midterm=midterm, starts_at=at(date(2026, 12, 10)))
            s = self.student(room)
            sit(midterm, s, score=300, when=at(date(2026, 12, 10)))

        add(0)
        self.same_queries(lambda: S.exams_report(*DEC, S.Scope()), lambda: [add(i) for i in range(1, 4)])


# ── Tangalar ─────────────────────────────────────────────────────────────────


class CoinsTests(Base):
    def coin(self, student, amount, *, kind=CoinTransaction.KIND_ADMIN_GRANT, actor=None, day=date(2026, 12, 3), reference=""):
        wallet, _ = StudentWallet.objects.get_or_create(student=student)
        t = CoinTransaction.objects.create(wallet=wallet, kind=kind, amount=amount, balance_after=0, actor=actor, reference=reference)
        CoinTransaction.objects.filter(pk=t.pk).update(created_at=at(day))
        return t

    def test_totals_filters_and_rows(self):
        a, b = self.student(name="A"), self.student(name="B")
        self.coin(a, 2, kind=CoinTransaction.KIND_EARN, reference="Attendance")
        self.coin(a, 5, actor=self.admin)
        self.coin(b, -3, kind=CoinTransaction.KIND_SPEND, reference="Shop: pen")
        self.coin(b, 9, day=date(2026, 11, 3))  # before the period
        r = S.coins_report(*DEC, S.Scope())
        self.assertEqual(r["summary"], {"given": 7, "spent": 3, "students": 2, "count": 3})
        self.assertEqual(r["rows"][0]["student"]["groups"], [self.room.name])
        by_reason = {row["reason"]: row for row in r["rows"]}
        self.assertEqual(by_reason["Attendance"]["by"], S.SYSTEM_ACTOR)
        self.assertTrue(by_reason["Attendance"]["automatic"])
        self.assertEqual(by_reason["Berilgan"]["by"], "Ali Admin")
        self.assertEqual(r["actors"], [{"id": self.admin.pk, "name": "Ali Admin"}])
        self.assertEqual(S.coins_report(*DEC, S.Scope(), kind="minus")["summary"]["count"], 1)
        self.assertEqual(S.coins_report(*DEC, S.Scope(), kind="EARN")["summary"]["given"], 2)
        self.assertEqual(S.coins_report(*DEC, S.Scope(), actor="system")["summary"]["count"], 2)
        self.assertEqual(S.coins_report(*DEC, S.Scope(), actor=str(self.admin.pk))["summary"]["count"], 1)

    def test_pages(self):
        a = self.student()
        for i in range(S.COIN_PAGE + 3):
            self.coin(a, 1)
        r = S.coins_report(*DEC, S.Scope(), page=2)
        self.assertEqual((r["page"], r["pages"], len(r["rows"])), (2, 2, 3))
        self.assertEqual(len(S.coins_report(*DEC, S.Scope(), export=True)["rows"]), S.COIN_PAGE + 3)

    def test_no_query_per_row(self):
        self.coin(self.student(), 1, actor=self.admin)

        def grow():
            for _ in range(4):
                self.coin(self.student(), 2, actor=self.teacher)

        self.same_queries(lambda: S.coins_report(*DEC, S.Scope()), grow)


# ── Student app ──────────────────────────────────────────────────────────────


class AppTests(Base):
    NOW = at(date(2026, 12, 20), 15)

    def seen(self, user, day):
        s = RefreshSession.objects.create(user=user, refresh_jti=f"j{user.pk}-{day}")
        RefreshSession.objects.filter(pk=s.pk).update(last_seen_at=at(day))

    def test_never_first_then_longest_away(self):
        today, week, never, long_ago = (self.student(name=n) for n in ("Today", "Week", "Never", "Long"))
        self.seen(today, date(2026, 12, 20))
        self.seen(week, date(2026, 12, 15))
        long_ago.last_login = at(date(2026, 10, 1))
        long_ago.save(update_fields=["last_login"])
        r = S.app_report(S.Scope(), now=self.NOW)
        self.assertEqual([row["name"] for row in r["rows"]], ["Never X", "Long X", "Week X", "Today X"])
        self.assertEqual(r["summary"], {"today": 1, "days3": 1, "days7": 2, "ever": 3, "never": 1, "students": 4})
        self.assertEqual(r["rows"][2]["days_ago"], 5)
        self.assertEqual(r["rows"][0]["groups"][0]["name"], self.room.name)

    def test_a_group_narrows_it(self):
        other = self.make_room("Other")
        self.student(name="Here")
        self.student(other, name="There")
        self.student(False, name="Seatless")
        self.assertEqual(len(S.app_report(S.Scope(), now=self.NOW)["rows"]), 3)
        self.assertEqual([r["name"] for r in S.app_report(S.Scope(group=other.pk), now=self.NOW)["rows"]], ["There X"])

    def test_no_query_per_student(self):
        self.seen(self.student(), date(2026, 12, 1))

        def grow():
            for _ in range(4):
                self.seen(self.student(), date(2026, 12, 2))

        self.same_queries(lambda: S.app_report(S.Scope(), now=self.NOW), grow)


# ── The API ──────────────────────────────────────────────────────────────────


class ApiTests(Base):
    """On ``testserver``: the admin host's guard (``access.host_guard``) does not list ``/api/reports/`` yet (a shared
    file; said in the hand-off), and what these pin is the views' own rules."""

    PATHS = ("options", "ballar", "davomat", "xavfli", "chiqish", "retention", "imtihonlar", "tangalar", "app")

    def api(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def get(self, user, path, **params):
        return self.api(user).get(f"/api/reports/students/{path}/", params)

    def test_who_may_read_them(self):
        self.student()
        for role, code in (("super_admin", 200), ("admin", 200), ("accountant", 200), ("teacher", 403), ("student", 403)):
            user = User.objects.create(username=f"u_{role}", role=role)
            for path in self.PATHS:
                self.assertEqual(self.get(user, path).status_code, code, (role, path))

    def test_the_filter_row_and_a_bad_one(self):
        self.student()
        r = self.get(self.admin, "ballar", **{"from": "2026-12-01", "to": "2026-12-31", "group": str(self.room.pk)})
        self.assertEqual((r.status_code, len(r.data["rows"])), (200, 1))
        self.assertEqual(self.get(self.admin, "ballar", **{"from": "12/01"}).status_code, 400)
        self.assertEqual(self.get(self.admin, "ballar", **{"from": "2026-12-05", "to": "2026-12-01"}).status_code, 400)
        self.assertEqual(self.get(self.admin, "ballar", **{"from": "2025-01-01", "to": "2026-12-01"}).status_code, 400)
        self.assertEqual(self.get(self.admin, "davomat", group="abc").status_code, 400)

    def test_options(self):
        Classroom.objects.filter(pk=self.make_room("Archived", teacher=self.teacher).pk).update(is_active=False)
        r = self.get(self.admin, "options")
        self.assertEqual([g["name"] for g in r.data["groups"]], [self.room.name])
        self.assertEqual(r.data["teachers"], [{"id": self.teacher.pk, "name": "Nodir Ustoz"}])
        self.assertEqual(r.data["courses"], [{"key": "junior-MATH", "label": "Junior Math"}])

    def test_follow_ups(self):
        s = self.student()
        url = "/api/reports/students/followups/"
        body = {"student": s.pk, "report": "davomat", "month": "2026-12", "talked": True, "note": "Kasal ekan"}
        r = self.api(self.admin).post(url, body, format="json")
        self.assertEqual((r.status_code, r.data["talked"], r.data["by"]), (200, True, "Ali Admin"))
        r = self.api(self.admin).post(url, {**body, "talked": False, "note": ""}, format="json")
        self.assertEqual(FollowUp.objects.get().talked, False)  # one per student, month and report
        got = self.api(self.admin).get(url, {"report": "davomat", "month": "2026-12"})
        self.assertEqual([(m["student"], m["talked"]) for m in got.data], [(s.pk, False)])
        self.assertEqual(self.api(self.admin).get(url, {"report": "app", "month": "2026-12"}).data, [])
        r = self.api(self.admin).delete(f"{url}?student={s.pk}&report=davomat&month=2026-12")
        self.assertEqual(r.status_code, 204)
        self.assertFalse(FollowUp.objects.exists())

    def test_follow_up_refusals(self):
        s = self.student()
        url = "/api/reports/students/followups/"
        body = {"student": s.pk, "report": "davomat", "month": "2026-12", "talked": True}
        reader = User.objects.create(username="acc", role="accountant")  # view_people without edit_people
        self.assertEqual(self.api(reader).post(url, body, format="json").status_code, 403)
        self.assertEqual(self.api(reader).delete(f"{url}?student={s.pk}&report=davomat&month=2026-12").status_code, 403)
        self.assertEqual(self.api(reader).get(url, {"report": "davomat", "month": "2026-12"}).status_code, 200)
        teacher = self.api(self.teacher)
        self.assertEqual(teacher.get(url, {"report": "davomat", "month": "2026-12"}).status_code, 403)
        admin = self.api(self.admin)
        for bad in ({"report": "nope"}, {"month": "2026-13"}, {"talked": "yes"}, {"student": self.teacher.pk}, {"note": "x" * 501}):
            self.assertEqual(admin.post(url, {**body, **bad}, format="json").status_code, 400, bad)
        self.assertFalse(FollowUp.objects.exists())

    def test_a_written_reason_shows_on_the_leaving_report(self):
        s = self.student(name="Leaver")
        m = M.objects.get(user=s)
        m.status = M.STATUS_REMOVED
        m.save()
        month = timezone.localdate().strftime("%Y-%m")
        self.api(self.admin).post(
            "/api/reports/students/followups/",
            {"student": s.pk, "report": "chiqish", "month": month, "talked": True, "note": "Transfer"}, format="json",
        )
        r = self.get(self.admin, "chiqish")
        self.assertEqual(r.data["rows"][0]["reason"], "Transfer")

    def test_coins_page_and_export(self):
        r = self.get(self.admin, "tangalar", page="x", export="1")
        self.assertEqual((r.status_code, r.data["page"]), (200, 1))

"""lc-up's teacher, communication and staff reports (``reports.staff``, ``/api/reports/staff/…``)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as C

from classes.models import Classroom, ClassroomMembership as M
from classes.models_attendance import AttendanceRecord, AttendanceSession
from classes.models_membership_audit import ClassroomMembershipEvent
from reports import staff as S

User = get_user_model()
#: Not the admin host: ``access.host_guard`` does not list ``/api/reports/`` for it yet (a shared change, reported).
HOST = "testserver"
TODAY = date(2026, 12, 20)
DEC = "2026-12"


def at(day: date, hh: int = 12, mm: int = 0) -> datetime:
    return timezone.make_aware(datetime.combine(day, time(hh, mm)))


class Base(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(None, password=None, username="owner", role="super_admin")
        self.admin = User.objects.create_user(None, password=None, username="desk", first_name="Dilnoza", last_name="Desk", role="admin")
        self.t1 = self.teacher("Aziza", "Karimova")
        self.t2 = self.teacher("Bekzod", "Toshmatov")
        self.idle = self.teacher("Sevara", "Ismoilova")  # a teacher with no group: listed at zero
        self.n = 0

    def teacher(self, first, last):
        return User.objects.create_user(
            None, password=None, username=f"t_{first.lower()}", first_name=first, last_name=last, role="teacher", subject="math"
        )

    def student(self, name=None):
        self.n += 1
        return User.objects.create_user(None, password=None, username=f"s{self.n}", first_name=name or f"Talaba{self.n}", role="student")

    def room(self, name, teacher, *, max_students=None, level=Classroom.LEVEL_JUNIOR, subject=Classroom.SUBJECT_MATH, **extra):
        return Classroom.objects.create(
            name=name, subject=subject, level=level, lesson_days=Classroom.DAYS_ODD, teacher=teacher, created_by=self.admin,
            max_students=max_students, **extra,
        )

    def seat(self, room, user=None, *, start=None, seat_status=M.SEAT_ACTIVE, left_on=None):
        user = user or self.student()
        m = M.objects.create(classroom=room, user=user, role=M.ROLE_STUDENT, seat_status=seat_status, seat_start_date=start)
        if left_on:
            M.objects.filter(pk=m.pk).update(status=M.STATUS_REMOVED, seat_left_on=left_on)
        return m


@override_settings(ALLOWED_HOSTS=[HOST, "testserver"])
class AccessTests(Base):
    PEOPLE = ("teacher-rating", "retention", "attendance-quality", "group-relevance", "exam-quality", "sms", "telegram")

    def get(self, user, path, **params):
        api = APIClient()
        api.force_authenticate(user)
        with mock.patch("reports.views_staff.timezone.localdate", return_value=TODAY):
            return api.get(f"/api/reports/staff/{path}/", params, HTTP_HOST=HOST)

    def test_the_people_reports_are_view_peoples(self):
        accountant = User.objects.create_user(None, password=None, username="acc", role="accountant")
        student = self.student()
        for path in self.PEOPLE:
            for user, code in ((self.owner, 200), (self.admin, 200), (accountant, 200), (self.t1, 403), (student, 403)):
                self.assertEqual(self.get(user, path).status_code, code, (path, user.username))

    def test_the_sms_report_is_the_sms_journals_people(self):
        # The messages' text and phones: whoever opens /ops/sms's journal, not every view_people holder.
        from reports.views_staff import SmsReportView

        self.assertEqual(SmsReportView.permission_classes[0].codenames, (C.PERM_SEND_SMS, C.PERM_SEND_DEBT_SMS))

    def test_staff_activity_is_the_owners_alone(self):
        for user, code in ((self.owner, 200), (self.admin, 403), (self.t1, 403)):
            self.assertEqual(self.get(user, "activity").status_code, code, user.username)
            self.assertEqual(self.get(user, f"activity/{self.admin.pk}").status_code, code, user.username)
        superuser = User.objects.create_user(None, password=None, username="root", role="admin", is_superuser=True)
        self.assertEqual(self.get(superuser, "activity").status_code, 200)

    def test_a_period_that_cannot_be_read_is_a_400_in_uzbek(self):
        self.assertEqual(self.get(self.admin, "retention", month="2026-13").status_code, 400)
        r = self.get(self.admin, "exam-quality", **{"from": "2026-12-10", "to": "2026-12-01"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("Tugash sanasi", r.json()["detail"])
        self.assertEqual(self.get(self.admin, "sms", **{"from": "x"}).status_code, 400)
        self.assertEqual(self.get(self.owner, "activity", **{"from": "2026-01-01", "to": "2026-12-01"}).status_code, 400)

    def test_defaults_to_this_month_and_the_last_seven_days(self):
        self.assertEqual(self.get(self.admin, "retention").json()["month"], DEC)
        body = self.get(self.admin, "exam-quality").json()
        self.assertEqual((body["from"], body["to"]), ("2026-12-01", "2026-12-31"))
        body = self.get(self.owner, "activity").json()
        self.assertEqual((body["from"], body["to"]), ("2026-12-14", "2026-12-20"))


class RatingTests(Base):
    def test_ranks_by_students_now_ties_share_a_place_and_trials_do_not_count(self):
        a, b = self.room("A1", self.t1), self.room("B1", self.t2)
        for _ in range(3):
            self.seat(a)
        self.seat(a, seat_status=M.SEAT_TRIAL)
        self.seat(a, left_on=date(2026, 12, 1))
        for _ in range(3):
            self.seat(b)
        body = S.teacher_rating("oquvchilar", DEC, TODAY)
        rows = [(r["rank"], r["teacher"]["name"], r["value"], r["groups"]) for r in body["teachers"]]
        self.assertEqual(rows, [(1, "Aziza Karimova", 3, 1), (1, "Bekzod Toshmatov", 3, 1), (3, "Sevara Ismoilova", 0, 0)])

    def test_ranks_by_fill_and_names_the_measure(self):
        a, b = self.room("A1", self.t1, max_students=4), self.room("B1", self.t2, max_students=10)
        for _ in range(3):
            self.seat(a)
            self.seat(b)
        body = S.teacher_rating("toldirilganlik", DEC, TODAY)
        self.assertEqual(body["by"], "toldirilganlik")
        self.assertEqual([(r["teacher"]["name"], r["value"]) for r in body["teachers"]][:2], [("Aziza Karimova", 75.0), ("Bekzod Toshmatov", 30.0)])
        # A teacher with no group has nothing to rank on: last, with no value.
        self.assertIsNone(body["teachers"][-1]["value"])

    def test_the_query_count_does_not_grow_with_the_teachers(self):
        def count():
            with CaptureQueriesContext(connection) as ctx:
                S.teacher_rating("oquvchilar", DEC, TODAY)
            return len(ctx.captured_queries)

        self.seat(self.room("A1", self.t1))
        before = count()
        for i in range(5):
            self.seat(self.room(f"X{i}", self.teacher(f"New{i}", "T")))
        self.assertEqual(count(), before)


class RetentionTests(Base):
    def test_new_activated_left_and_the_steady_ones_of_a_month(self):
        room = self.room("A1", self.t1)
        self.seat(room, start=date(2026, 12, 3))  # new, paying
        self.seat(room, start=date(2026, 12, 4), seat_status=M.SEAT_TRIAL)  # new, still a trial
        self.seat(room, start=date(2026, 12, 2), left_on=date(2026, 12, 10))  # new, left
        for _ in range(3):
            self.seat(room, start=date(2026, 10, 1))  # steady
        self.seat(room, start=date(2026, 10, 1), left_on=date(2026, 12, 5))  # steady, left
        self.seat(room, start=date(2026, 9, 1), left_on=date(2026, 11, 20))  # gone before December: not counted
        self.seat(room, start=date(2027, 1, 5))  # starts after the month: not counted
        row = next(r for r in S.retention(DEC, TODAY)["teachers"] if r["teacher"]["id"] == self.t1.pk)
        self.assertEqual((row["groups"], row["new"], row["activated"], row["left_new"]), (1, 3, 2, 1))
        self.assertEqual(row["conversion"], 66.7)
        self.assertEqual((row["steady"], row["left_steady"], row["kept"]), (4, 1, 75.0))
        # (3 new + 4 steady − 2 left) / 7.
        self.assertEqual(row["retention"], 71.4)
        self.assertEqual(len(row["students"]["left_new"]), 1)

    def test_a_removed_seat_without_a_day_leaves_on_the_day_history_wrote_it(self):
        room = self.room("A1", self.t1)
        m = self.seat(room, start=date(2026, 10, 1))
        M.objects.filter(pk=m.pk).update(status=M.STATUS_REMOVED)
        ev = ClassroomMembershipEvent.objects.create(classroom=room, student=m.user, action=ClassroomMembershipEvent.ACTION_REMOVED)
        ClassroomMembershipEvent.objects.filter(pk=ev.pk).update(created_at=at(date(2026, 12, 8)))
        row = next(r for r in S.retention(DEC, TODAY)["teachers"] if r["teacher"]["id"] == self.t1.pk)
        self.assertEqual((row["steady"], row["left_steady"]), (1, 1))

    def test_every_teacher_is_listed_and_search_narrows(self):
        self.assertEqual(len(S.retention(DEC, TODAY)["teachers"]), 3)
        self.assertEqual([r["teacher"]["name"] for r in S.retention(DEC, TODAY, "bekzod")["teachers"]], ["Bekzod Toshmatov"])


class AttendanceQualityTests(Base):
    def register(self, room, day, *, marked_at=None, by=None, students=2):
        session = AttendanceSession.objects.create(classroom=room, date=day)
        for _ in range(students if marked_at else 0):
            rec = AttendanceRecord.objects.create(session=session, student=self.student(), status=AttendanceRecord.STATUS_PRESENT, marked_by=by)
            AttendanceRecord.objects.filter(pk=rec.pk).update(marked_at=marked_at)
        return session

    def test_on_time_late_unmarked_and_still_open(self):
        room = self.room("A1", self.t1, lesson_time="14:00-16:00")
        self.register(room, date(2026, 12, 1), marked_at=at(date(2026, 12, 1), 15), by=self.t1)  # during the lesson
        self.register(room, date(2026, 12, 3), marked_at=at(date(2026, 12, 3), 17, 30), by=self.t1)  # 90 min after: on time
        self.register(room, date(2026, 12, 5), marked_at=at(date(2026, 12, 6), 9), by=self.admin)  # next morning: late
        self.register(room, date(2026, 12, 8))  # never marked
        self.register(room, date(2026, 12, 20))  # today, still open: not judged
        body = S.attendance_quality(DEC, TODAY, now=at(date(2026, 12, 20), 15))
        row = body["teachers"][0]
        self.assertEqual((row["total"], row["marked"], row["on_time"], row["self_marked"]), (4, 3, 2, 2))
        self.assertEqual(row["on_time_pct"], 50.0)
        self.assertEqual(row["status"], "zaif")
        self.assertEqual(row["avg_delay"], round((0 + 90 + 17 * 60) / 3))
        self.assertEqual([(p["date"], p["state"]) for p in row["problems"]], [("2026-12-05", "late"), ("2026-12-08", "unmarked")])
        self.assertEqual(body["summary"]["unmarked"], 1)
        self.assertEqual(body["summary"]["self_pct"], 66.7)
        # Only teachers with registers in the month are listed.
        self.assertEqual(len(body["teachers"]), 1)

    def test_the_query_count_does_not_grow_with_the_registers(self):
        room = self.room("A1", self.t1, lesson_time="14:00")

        def count():
            with CaptureQueriesContext(connection) as ctx:
                S.attendance_quality(DEC, TODAY, now=at(TODAY, 23))
            return len(ctx.captured_queries)

        self.register(room, date(2026, 12, 1), marked_at=at(date(2026, 12, 1), 15), by=self.t1)
        before = count()
        for d in (3, 5, 8, 10):
            self.register(self.room(f"R{d}", self.t2, lesson_time="10:00"), date(2026, 12, d), marked_at=at(date(2026, 12, d), 11), by=self.t2)
        self.assertEqual(count(), before)


class GroupRelevanceTests(Base):
    def test_fill_per_group_teacher_and_course(self):
        low = self.room("Junior 1", self.t1, max_students=10)
        full = self.room("Junior 2", self.t1, max_students=10)
        over = self.room("Senior 1", self.t2, max_students=2, level=Classroom.LEVEL_SENIOR, subject=Classroom.SUBJECT_ENGLISH)
        for _ in range(4):
            self.seat(low)
        self.seat(low, seat_status=M.SEAT_TRIAL)  # a trial holds no seat yet
        for _ in range(9):
            self.seat(full)
        for _ in range(3):
            self.seat(over)
        self.room("No size", self.t2)  # no capacity: no fill
        body = S.group_relevance(TODAY)
        t1 = next(r for r in body["teachers"] if r["teacher"]["id"] == self.t1.pk)
        self.assertEqual((t1["students"], t1["capacity"], t1["fill"], t1["state"], t1["critical"]), (13, 20, 65.0, "kam", 1))
        self.assertEqual([(g["name"], g["state"]) for g in t1["groups"]], [("Junior 1", "kritik"), ("Junior 2", "optimal")])
        t2 = next(r for r in body["teachers"] if r["teacher"]["id"] == self.t2.pk)
        self.assertEqual((t2["fill"], t2["state"]), (150.0, "toliq"))
        courses = {c["course"]: c for c in body["courses"]}
        self.assertEqual((courses["Junior Math"]["fill"], courses["Junior Math"]["verdict"], courses["Junior Math"]["problems"]), (65.0, "ortacha", 1))
        self.assertEqual(courses["Senior English"]["verdict"], "oson")
        s = body["summary"]
        self.assertEqual((s["teachers"], s["groups"], s["students"], s["capacity"], s["critical"], s["critical_teachers"]), (2, 4, 16, 22, 1, 1))
        self.assertEqual(s["free"], 6)

    def test_the_query_count_does_not_grow_with_the_groups(self):
        def count():
            with CaptureQueriesContext(connection) as ctx:
                S.group_relevance(TODAY)
            return len(ctx.captured_queries)

        self.seat(self.room("A", self.t1, max_students=5))
        before = count()
        for i in range(4):
            self.seat(self.room(f"B{i}", self.t2, max_students=5))
        self.assertEqual(count(), before)


class ExamQualityTests(Base):
    def setUp(self):
        super().setUp()
        from exams.models import Module
        from midterms.models import Midterm

        self.Module, self.Midterm = Module, Midterm

    def midterm(self, title):
        return self.Midterm.objects.create(
            title=title, subject=self.Midterm.MATH, scoring_scale=self.Midterm.SCALE_800, midterm_type=self.Midterm.TYPE_MIDTERM,
            pass_mark=500, duration_minutes=30, is_published=True,
            question_module=self.Module.objects.create(practice_test=None, module_order=1, time_limit_minutes=30),
        )

    def sit(self, midterm, student, score, when):
        from midterms.models import MidtermAttempt

        return MidtermAttempt.objects.create(
            midterm=midterm, student=student, current_state=MidtermAttempt.STATE_COMPLETED, is_completed=True, score=score,
            started_at=when, submitted_at=when, completed_at=when,
        )

    def test_score_and_release_per_teacher(self):
        from classes.models_schedule import MidtermSchedule

        room, other = self.room("A1", self.t1), self.room("B1", self.t2)
        a, b, c = self.student(), self.student(), self.student()
        for s in (a, b):
            self.seat(room, s)
        self.seat(other, c)
        paper = self.midterm("December midterm")
        when = at(date(2026, 12, 5), 10)
        MidtermSchedule.objects.create(
            classroom=room, midterm=paper, starts_at=when, deadline=when + timedelta(hours=2), results_released=True,
            results_released_at=when + timedelta(days=1),
        )
        MidtermSchedule.objects.create(classroom=other, midterm=paper, starts_at=when, deadline=when + timedelta(hours=2))
        self.sit(paper, a, 500, when)  # an earlier try, replaced by the later one
        self.sit(paper, a, 800, when + timedelta(hours=1))
        self.sit(paper, b, 620, when)
        self.sit(paper, c, 380, when)
        body = S.exam_quality(date(2026, 12, 1), date(2026, 12, 31), TODAY, now=at(TODAY))
        rows = {r["teacher"]["id"]: r for r in body["teachers"]}
        self.assertEqual(rows[self.t1.pk]["score"], 85.0)  # 800 → 100%, 620 → 70%
        self.assertEqual(rows[self.t1.pk]["status"], "yaxshi")
        self.assertEqual((rows[self.t1.pk]["released_on_time"], rows[self.t1.pk]["release_pct"]), (1, 100.0))
        self.assertEqual(rows[self.t2.pk]["score"], 30.0)
        self.assertEqual(rows[self.t2.pk]["sittings"][0]["release"], "overdue")
        self.assertEqual((body["summary"]["stable"], body["summary"]["danger"]), (1, 1))
        self.assertNotIn(self.idle.pk, rows)
        # A sitting outside the period is not read.
        self.assertEqual(S.exam_quality(date(2026, 11, 1), date(2026, 11, 30), TODAY)["teachers"], [])

    def test_the_100_point_scale_is_already_a_percentage(self):
        self.assertEqual(S.score_pct(72, "SCALE_100"), 72.0)
        self.assertEqual(S.score_pct(200, "SCALE_800"), 0.0)


@override_settings(ALLOWED_HOSTS=[HOST, "testserver"])
class SmsReportTests(Base):
    def sms(self, day, status, *, template=None, user=None, parts=1, by=None, text="Salom"):
        from sms.models import SmsMessage

        m = SmsMessage.objects.create(
            kind="campaign" if by else "debt_warning", run_on=day, dedupe_key=f"k{uuid.uuid4().hex[:10]}", phone="998901234567",
            text=text, status=status, template_eskiz_id=template, user=user, parts=parts, unit_price=100, created_by=by,
        )
        SmsMessage.objects.filter(pk=m.pk).update(created_at=at(day))
        return m

    def get(self, **params):
        api = APIClient()
        api.force_authenticate(self.admin)
        with mock.patch("reports.views_staff.timezone.localdate", return_value=TODAY):
            return api.get("/api/reports/staff/sms/", params, HTTP_HOST=HOST).json()

    def test_the_journal_of_a_period_with_its_totals_and_filters(self):
        ali = self.student("Ali")
        self.sms(date(2026, 12, 2), "DELIVERED", template=5, user=ali, parts=2, by=self.admin)
        self.sms(date(2026, 12, 3), "UNDELIVERED", template=5)
        self.sms(date(2026, 12, 4), "FAILED")
        self.sms(date(2026, 11, 30), "DELIVERED")  # November: outside
        body = self.get()
        self.assertEqual(body["totals"], {"count": 3, "delivered": 1, "undelivered": 1, "failed": 1, "parts": 4, "cost": 300, "sent": 2})
        self.assertEqual(body["count"], 3)
        first = body["results"][0]
        self.assertEqual((first["status_label"], first["sent"]), ("Yuborilmadi", False))
        last = body["results"][-1]
        self.assertEqual((last["name"], last["by"], last["cost"], last["template"]), ("Ali", "Dilnoza Desk", 200, True))
        self.assertEqual(self.get(status="failed")["count"], 1)
        self.assertEqual(self.get(status="sent")["count"], 2)
        self.assertEqual(self.get(template="without")["count"], 1)
        self.assertEqual(self.get(q="ali")["count"], 1)
        self.assertEqual(self.get(**{"from": "2026-11-01", "to": "2026-11-30"})["count"], 1)
        self.assertEqual(len(self.get(export="1")["results"]), 3)

    def test_the_query_count_does_not_grow_with_the_page(self):
        api = APIClient()
        api.force_authenticate(self.admin)

        def count():
            with CaptureQueriesContext(connection) as ctx, mock.patch("reports.views_staff.timezone.localdate", return_value=TODAY):
                api.get("/api/reports/staff/sms/", HTTP_HOST=HOST)
            return len(ctx.captured_queries)

        self.sms(date(2026, 12, 2), "DELIVERED", user=self.student(), by=self.admin)
        before = count()
        for d in range(3, 9):
            self.sms(date(2026, 12, d), "DELIVERED", user=self.student(), by=self.admin)
        self.assertEqual(count(), before)


@override_settings(ALLOWED_HOSTS=[HOST, "testserver"])
class TelegramReportTests(Base):
    def test_linked_members_posts_and_problems(self):
        from classes.models_telegram import ClassroomTelegramEvent, ClassroomTelegramMember
        from telegram_posts.models import GroupPost, GroupPostDelivery

        linked = self.room("A1", self.t1, telegram_chat_id="-1001")
        bare = self.room("B1", self.t2)
        students = [self.student() for _ in range(4)]
        for s in students:
            self.seat(linked, s)
        self.seat(bare)
        for s in students[:3]:
            ClassroomTelegramMember.objects.create(classroom=linked, user=s, status=ClassroomTelegramMember.STATUS_JOINED)
        post = GroupPost.objects.create(text="Salom")
        GroupPostDelivery.objects.create(post=post, run_on=date(2026, 12, 2), chat_id="-1001", status="SENT", sent_at=at(date(2026, 12, 2), 9))
        GroupPostDelivery.objects.create(post=post, run_on=date(2026, 12, 9), chat_id="-1001", status="FAILED")
        GroupPostDelivery.objects.create(post=post, run_on=date(2026, 11, 9), chat_id="-1001", status="SENT", sent_at=at(date(2026, 11, 9)))
        ev = ClassroomTelegramEvent.objects.create(classroom=linked, action=ClassroomTelegramEvent.ACTION_CONFIG_ERROR, detail="Bot guruhda, lekin administrator emas.")
        ClassroomTelegramEvent.objects.filter(pk=ev.pk).update(created_at=at(date(2026, 12, 10)))
        body = S.telegram_report(date(2026, 12, 1), date(2026, 12, 31), TODAY)
        rows = {r["group"]["name"]: r for r in body["groups"]}
        a = rows["A1"]
        self.assertEqual((a["linked"], a["students"], a["members"], a["coverage"]), (True, 4, 3, 75.0))
        self.assertEqual((a["posts"], a["failed_posts"], a["state"]), (1, 1, "muammo"))
        self.assertEqual(a["problem"]["detail"], "Bot guruhda, lekin administrator emas.")
        self.assertTrue(a["last_post"].startswith("2026-12-02"))
        self.assertEqual((rows["B1"]["linked"], rows["B1"]["state"], rows["B1"]["coverage"]), (False, "ulanmagan", 0.0))
        self.assertEqual(body["summary"], {"groups": 2, "linked": 1, "coverage": 75.0, "problems": 1, "posts": 1})

    def test_one_groups_live_check_asks_group_health(self):
        from classes.telegram_group import GroupHealth

        room = self.room("A1", self.t1, telegram_chat_id="-1001")
        api = APIClient()
        api.force_authenticate(self.admin)
        with mock.patch("classes.telegram_group.group_health", return_value=GroupHealth(False, chat_id="-1001", problem="Bot endi guruhda yo'q.")) as health:
            body = api.get(f"/api/reports/staff/telegram/{room.pk}/health/", HTTP_HOST=HOST).json()
        health.assert_called_once()
        self.assertEqual((body["ok"], body["problem"]), (False, "Bot endi guruhda yo'q."))
        self.assertEqual(api.get("/api/reports/staff/telegram/99999/health/", HTTP_HOST=HOST).status_code, 404)


class StaffActivityTests(Base):
    def test_what_a_member_of_staff_did_counted_per_day_and_kind(self):
        from billing.models import Expense, ExpenseCategory

        room = self.room("A1", self.t1, lesson_time="14:00")
        kid = self.student("Vali")
        ev = ClassroomMembershipEvent.objects.create(
            classroom=room, classroom_name="A1", student=kid, student_name="Vali", actor=self.admin, action=ClassroomMembershipEvent.ACTION_ADDED
        )
        ClassroomMembershipEvent.objects.filter(pk=ev.pk).update(created_at=at(date(2026, 12, 15), 10))
        rent = ExpenseCategory.objects.get_or_create(name="Ijara")[0]
        Expense.objects.create(
            day=date(2026, 12, 16), amount=1_500_000, category=rent, method="Naqd pul", reason="ijara", request_id=uuid.uuid4(),
            created_by=self.admin, created_at=at(date(2026, 12, 16), 11),
        )
        session = AttendanceSession.objects.create(classroom=room, date=date(2026, 12, 16))
        for _ in range(3):  # one register, three marks: one action
            rec = AttendanceRecord.objects.create(session=session, student=self.student(), status=AttendanceRecord.STATUS_PRESENT, marked_by=self.admin)
            AttendanceRecord.objects.filter(pk=rec.pk).update(marked_at=at(date(2026, 12, 16), 15))
        old = Expense.objects.create(
            day=date(2026, 11, 1), amount=1, category=rent, method="Naqd pul", reason="eski", request_id=uuid.uuid4(),
            created_by=self.admin, created_at=at(date(2026, 11, 1)),
        )
        self.assertTrue(old.pk)  # outside the week: not counted

        week = (date(2026, 12, 14), date(2026, 12, 20))
        listing = S.staff_activity_list(*week)
        counts = {r["id"]: r["count"] for r in listing["staff"]}
        self.assertEqual(counts[self.admin.pk], 3)
        self.assertEqual(listing["staff"][0]["id"], self.admin.pk)  # the busiest first
        self.assertEqual(listing["staff"][0]["role_label"], "Administrator")
        self.assertEqual(counts[self.t1.pk], 0)

        body = S.staff_activity(self.admin, *week)
        self.assertEqual(body["total"], 3)
        self.assertEqual([(k["kind"], k["count"]) for k in body["by_kind"]], [("guruh", 1), ("moliya", 1), ("davomat", 1)])
        self.assertEqual([d["count"] for d in body["by_day"]], [0, 1, 2, 0, 0, 0, 0])
        titles = [i["title"] for i in body["items"]]
        self.assertEqual(titles[0], "Davomat belgiladi: A1 · 2026-12-16 (3 o'quvchi)")
        self.assertIn("Xarajat kiritdi: 1,500,000 so'm · Ijara", titles)
        self.assertIn("Guruhga qo'shdi: Vali · A1", titles)

    def test_an_admins_account_edits_are_read_from_the_audit_detail(self):
        from users.models import SecurityAuditEvent

        kid = self.student("Ali")
        ev = SecurityAuditEvent.objects.create(user=kid, event_type="admin_freeze", detail={"actor_id": self.admin.pk, "actor": "Dilnoza"})
        SecurityAuditEvent.objects.filter(pk=ev.pk).update(created_at=at(date(2026, 12, 15)))
        SecurityAuditEvent.objects.create(user=kid, event_type="admin_freeze", detail={"actor_id": self.owner.pk})
        body = S.staff_activity(self.admin, date(2026, 12, 14), date(2026, 12, 20))
        self.assertEqual([i["title"] for i in body["items"]], ["Akkauntni muzlatdi: Ali"])

    def test_teachers_and_the_owner_are_staff_students_are_not(self):
        ids = {r["id"] for r in S.staff_activity_list(date(2026, 12, 14), date(2026, 12, 20))["staff"]}
        self.assertTrue({self.owner.pk, self.admin.pk, self.t1.pk} <= ids)
        self.assertNotIn(self.student().pk, ids)

    def test_the_query_count_does_not_grow_with_the_staff(self):
        def count():
            with CaptureQueriesContext(connection) as ctx:
                S.staff_activity_list(date(2026, 12, 14), date(2026, 12, 20))
            return len(ctx.captured_queries)

        before = count()
        for i in range(4):
            User.objects.create_user(None, password=None, username=f"a{i}", role="admin")
        self.assertEqual(count(), before)

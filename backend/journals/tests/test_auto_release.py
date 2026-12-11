"""Homework that goes out by itself as each lesson ends (journals.auto_release)."""
from __future__ import annotations

from datetime import date, datetime

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as acc_const
from classes.models import Classroom, ClassroomMembership
from classes.models_lesson_changes import LessonChange
from journals import auto_release, services
from journals.models import ClassroomJournal, ClassroomLesson, Journal, JournalAuditEvent, JournalLesson

User = get_user_model()


def at(day: date, hh: int, mm: int = 0) -> datetime:
    return timezone.make_aware(datetime(day.year, day.month, day.day, hh, mm), timezone.get_current_timezone())


# ODD group (Mon/Wed/Fri) from Mon 2 Nov 2026, 16:00-18:00. The plan puts session N on its
# N-th meeting: 1 = 2 Nov, 2 = 4 Nov, 3 = 6 Nov, 4 = 9 Nov, 5 = 11 Nov, 6 = 13 Nov, 7 = 16 Nov.
WED = date(2026, 11, 11)
FRI = date(2026, 11, 13)
MON = date(2026, 11, 16)


class AutoReleaseBase(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email="ar_admin@test.com", password="x", role=acc_const.ROLE_SUPER_ADMIN)
        self.teacher = User.objects.create_user(
            email="ar_teacher@test.com", password="x", role=acc_const.ROLE_TEACHER, subject="math"
        )
        self.student = User.objects.create_user(email="ar_student@test.com", password="x", role=acc_const.ROLE_STUDENT)
        self.classroom = Classroom.objects.create(
            name="G13",
            subject=Classroom.SUBJECT_MATH,
            level=Classroom.LEVEL_FOUNDATION,
            lesson_days=Classroom.DAYS_ODD,
            lesson_time="16:00-18:00",
            start_date=date(2026, 11, 2),
            created_by=self.admin,
            teacher=self.teacher,
        )
        ClassroomMembership.objects.create(
            classroom=self.classroom, user=self.teacher,
            role=ClassroomMembership.ROLE_TEACHER, status=ClassroomMembership.STATUS_ACTIVE,
        )
        ClassroomMembership.objects.create(
            classroom=self.classroom, user=self.student,
            role=ClassroomMembership.ROLE_STUDENT, status=ClassroomMembership.STATUS_ACTIVE,
        )
        self.journal, _ = services.create_journal(subject="MATH", level="foundation", actor=self.admin)
        self.sessions = [self._session(n) for n in range(1, 11)]
        self.journal.status = Journal.STATUS_PUBLISHED
        self.journal.save(update_fields=["status"])

    def _session(self, n):
        lesson = services.add_session(self.journal, actor=self.admin)
        lesson.title = f"Topic {n}"
        lesson.instructions = f"Exercises for lesson {n}"
        lesson.allow_file_upload = True
        lesson.save()
        return lesson

    def released(self) -> list[int]:
        return sorted(
            ClassroomLesson.objects.filter(classroom=self.classroom, homework_released_at__isnull=False)
            .values_list("lesson_number", flat=True)
        )

    def switch_on(self, *, now, mode=auto_release.MODE_NEXT_LESSON, **kw):
        return auto_release.switch_on(self.classroom, mode=mode, actor=self.admin, now=now, **kw)


class StartPointTests(AutoReleaseBase):
    def test_next_lesson_starts_at_todays_lesson_and_the_session_the_plan_gives_it(self):
        plan = self.switch_on(now=at(WED, 10))
        self.assertEqual(plan["from_day"], WED)
        self.assertEqual(plan["from_session"], 5)
        binding = ClassroomJournal.objects.get(classroom=self.classroom)
        self.assertTrue(binding.auto_release_on)
        self.assertEqual([u["session"] for u in plan["upcoming"]], [5, 6, 7])

    def test_next_lesson_after_todays_lesson_ended_is_the_next_one(self):
        plan = self.switch_on(now=at(WED, 19))
        self.assertEqual((plan["from_day"], plan["from_session"]), (FRI, 6))

    def test_next_week_starts_on_monday(self):
        plan = self.switch_on(now=at(WED, 10), mode=auto_release.MODE_NEXT_WEEK)
        self.assertEqual((plan["from_day"], plan["from_session"]), (MON, 7))

    def test_the_admin_may_name_the_session(self):
        plan = self.switch_on(now=at(WED, 10), from_session=3)
        self.assertEqual(plan["from_session"], 3)

    def test_a_group_not_started_yet_starts_at_its_first_lesson(self):
        # The course begins Mon 16 Nov: switching on during the week before must not pick a
        # weekday before the course and hand out session 1 early.
        self.classroom.start_date = MON
        self.classroom.save(update_fields=["start_date"])
        plan = auto_release.plan_start(self.classroom, mode=auto_release.MODE_NEXT_LESSON, actor=self.admin,
                                       now=at(WED, 10))
        self.assertEqual((plan["from_day"], plan["from_session"]), (MON, 1))

    def test_lessons_called_off_earlier_do_not_use_up_a_session(self):
        # 4 Nov called off: 11 Nov is only the 4th lesson held, so it teaches session 4, not 5.
        auto_release.plan_start(self.classroom, mode=auto_release.MODE_NEXT_LESSON, actor=self.admin,
                                now=at(date(2026, 11, 3), 10))  # makes the binding, anchored 2 Nov
        LessonChange.objects.create(
            classroom=self.classroom, day=date(2026, 11, 4), kind=LessonChange.Kind.CANCEL,
            reason="Holiday", created_by=self.admin,
        )
        plan = auto_release.plan_start(self.classroom, mode=auto_release.MODE_NEXT_LESSON, actor=self.admin,
                                       now=at(WED, 10))
        self.assertEqual((plan["from_day"], plan["from_session"]), (WED, 4))

    def test_only_foundation_journals(self):
        self.classroom.level = Classroom.LEVEL_JUNIOR
        self.classroom.save(update_fields=["level"])
        junior, _ = services.create_journal(subject="MATH", level="junior", actor=self.admin)
        junior.status = Journal.STATUS_PUBLISHED
        junior.save(update_fields=["status"])
        services.add_session(junior, actor=self.admin)
        with self.assertRaises(auto_release.AutoReleaseRefused) as ctx:
            self.switch_on(now=at(WED, 10))
        self.assertEqual(ctx.exception.code, "level")


class RunTests(AutoReleaseBase):
    def test_nothing_before_the_lesson_ends_then_exactly_that_session(self):
        self.switch_on(now=at(WED, 10))
        auto_release.run(now=at(WED, 17))
        self.assertEqual(self.released(), [])

        totals = auto_release.run(now=at(WED, 18, 5))
        self.assertEqual(totals["released"], 1)
        self.assertEqual(self.released(), [5])  # never 1-4

        row = ClassroomLesson.objects.get(classroom=self.classroom, lesson_number=5)
        self.assertTrue(row.released_automatically)
        self.assertIsNone(row.released_by)
        self.assertEqual(row.assignment.created_by, self.teacher)
        self.assertEqual(row.scheduled_for, at(WED, 16))
        self.assertEqual(row.assignment.due_at, at(FRI, 16))
        self.assertTrue(JournalAuditEvent.objects.filter(event_type=auto_release.EVENT_RELEASED).exists())

    def test_repeated_runs_release_once(self):
        self.switch_on(now=at(WED, 10))
        for minute in (5, 10, 15):
            auto_release.run(now=at(WED, 18, minute))
        self.assertEqual(ClassroomLesson.objects.filter(classroom=self.classroom).count(), 1)

    def test_a_cancelled_lesson_moves_the_plan_back(self):
        self.switch_on(now=at(WED, 10))
        auto_release.run(now=at(WED, 18, 5))
        LessonChange.objects.create(
            classroom=self.classroom, day=FRI, kind=LessonChange.Kind.CANCEL, reason="Sick", created_by=self.admin
        )
        auto_release.run(now=at(FRI, 18, 5))
        self.assertEqual(self.released(), [5])
        auto_release.run(now=at(MON, 18, 5))
        self.assertEqual(self.released(), [5, 6])  # session 6 was taught on Monday

    def test_a_teachers_early_release_is_kept(self):
        self.switch_on(now=at(WED, 10))
        from journals import delivery

        delivery.release_homework(self.classroom, self.sessions[4], actor=self.teacher)
        auto_release.run(now=at(WED, 18, 5))
        row = ClassroomLesson.objects.get(classroom=self.classroom, lesson_number=5)
        self.assertFalse(row.released_automatically)
        self.assertEqual(row.released_by, self.teacher)

    def test_midterm_sessions_are_left_to_the_teacher(self):
        midterm = self.sessions[4]
        midterm.lesson_type = JournalLesson.TYPE_MIDTERM
        midterm.save(update_fields=["lesson_type"])
        self.switch_on(now=at(WED, 10), from_session=5)
        auto_release.run(now=at(FRI, 18, 5))
        self.assertEqual(self.released(), [6])

    def test_a_session_not_ready_is_skipped_and_logged_once(self):
        lesson = self.sessions[4]
        lesson.allow_file_upload = False
        lesson.save(update_fields=["allow_file_upload"])
        self.switch_on(now=at(WED, 10))
        auto_release.run(now=at(WED, 18, 5))
        auto_release.run(now=at(WED, 18, 10))
        self.assertEqual(self.released(), [])
        skips = JournalAuditEvent.objects.filter(event_type=auto_release.EVENT_SKIPPED)
        self.assertEqual(skips.count(), 1)
        self.assertEqual(skips.get().detail["reason"], "incomplete")

    def test_homework_that_would_be_overdue_is_not_given(self):
        # The scheduler was down from Wednesday's lesson until Friday's had begun.
        self.switch_on(now=at(WED, 10))
        auto_release.run(now=at(FRI, 18, 5))
        self.assertEqual(self.released(), [6])
        self.assertEqual(
            JournalAuditEvent.objects.get(event_type=auto_release.EVENT_SKIPPED).detail["reason"], "late"
        )

    def test_a_cancelled_next_lesson_moves_the_deadline_not_skips_the_homework(self):
        # Friday is called off, so Wednesday's homework is due Monday. Beat is down until
        # Friday evening: the homework is still given, due at Monday's lesson.
        self.switch_on(now=at(WED, 10))
        LessonChange.objects.create(
            classroom=self.classroom, day=FRI, kind=LessonChange.Kind.CANCEL, reason="Sick", created_by=self.admin
        )
        auto_release.run(now=at(FRI, 19))
        self.assertEqual(self.released(), [5])
        delivery = ClassroomLesson.objects.get(classroom=self.classroom, lesson_number=5)
        self.assertEqual(delivery.assignment.due_at, at(MON, 16))

    def test_switched_off_releases_nothing(self):
        self.switch_on(now=at(WED, 10))
        auto_release.switch_off(self.classroom, actor=self.admin)
        auto_release.run(now=at(WED, 18, 5))
        self.assertEqual(self.released(), [])

    def test_an_inactive_group_is_left_alone(self):
        self.switch_on(now=at(WED, 10))
        self.classroom.is_active = False
        self.classroom.save(update_fields=["is_active"])
        auto_release.run(now=at(WED, 18, 5))
        self.assertEqual(self.released(), [])


class ApiTests(AutoReleaseBase):
    def setUp(self):
        super().setUp()
        # These go through the real clock: start the group this week so the plan has room.
        self.classroom.start_date = timezone.localdate()
        self.classroom.save(update_fields=["start_date"])
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.url = f"/api/journals/{self.journal.id}/groups/{self.classroom.id}/auto-release/"

    def test_groups_lists_the_class_with_its_state(self):
        res = self.client.get(f"/api/journals/{self.journal.id}/groups/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["eligible"])
        row = res.data["groups"][0]
        self.assertEqual((row["name"], row["students"], row["auto"]["on"]), ("G13", 1, False))

    def test_preview_saves_nothing_then_switch_on_and_off(self):
        res = self.client.post(self.url, {"mode": "next_week", "preview": True}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["preview"])
        self.assertFalse(ClassroomJournal.objects.get(classroom=self.classroom).auto_release_on)

        res = self.client.post(self.url, {"mode": "next_week"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(ClassroomJournal.objects.get(classroom=self.classroom).auto_release_on)
        data = self.client.get(f"/api/journals/{self.journal.id}/groups/").data
        self.assertEqual(data["log"][0]["type"], auto_release.EVENT_ON)
        # Who switched it on is shown — an email-only admin by their email, never an empty cell.
        self.assertEqual(data["groups"][0]["auto"]["set_by"], "ar_admin@test.com")

        res = self.client.delete(self.url)
        self.assertEqual(res.status_code, 204)
        self.assertFalse(ClassroomJournal.objects.get(classroom=self.classroom).auto_release_on)

    def test_a_bad_mode_is_refused(self):
        res = self.client.post(self.url, {"mode": "whenever"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["code"], "mode")

    def test_a_teacher_cannot_switch_it(self):
        client = APIClient()
        client.force_authenticate(self.teacher)
        self.assertEqual(client.post(self.url, {"mode": "next_week"}, format="json").status_code, 403)

    def test_teacher_plan_marks_automatic_homework(self):
        self.client.post(self.url, {"mode": "next_week"}, format="json")
        client = APIClient()
        client.force_authenticate(self.teacher)
        res = client.get(f"/api/classes/{self.classroom.id}/lessons/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data["auto_release"]["on"])
        self.assertIn("homework_released_automatically", res.data["lessons"][0])

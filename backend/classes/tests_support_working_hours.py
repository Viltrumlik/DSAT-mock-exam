"""The standing weekly schedule: does it govern the calendar, and does it govern the POST.

The bug this feature answers was not that the old grid was ugly. It was that the only way to
express "I work 10–4 on Wednesdays" was to click hours on a rolling four-day window, forever —
so nobody did, and the desk ran on an 08:00–18:00 default nobody had agreed to.

Two properties matter more than the CRUD and are tested hardest:

  * **A teacher nobody has configured must not disappear.** No rows means the old behaviour,
    not an empty calendar. Getting this wrong empties every support calendar in the school on
    deploy day and the symptom is "support is broken", with nothing in the logs.
  * **The schedule is enforced on the write path, not just painted on the read path.** The
    booking endpoint takes a teacher id and a timestamp from the client; a rendered "off" that
    a POST ignores is decoration.
"""

from __future__ import annotations

from datetime import date, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as acc_const
from classes import support as support_service
from classes.models import Classroom, ClassroomMembership
from classes.models_support import SupportAvailability, SupportBooking, SupportWorkingHours

User = get_user_model()

WEEKDAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

#: The date every test here believes is today. A Monday, but any weekday works.
#:
#: The calendar is a rolling window of ``CALENDAR_DAYS`` days from today. This suite used to
#: read the real clock and then pick its day by name, "next Wednesday", which can sit seven
#: days out. On five days of the week that was past the window, and the tests failed with
#: "You can book up to 4 days ahead.", a refusal that has nothing to do with the schedule.
#: So the clock is pinned (see ``setUp``) and the days under test follow from it.
FROZEN_TODAY = date(2026, 10, 12)


class SupportWorkingHoursBase(TestCase):
    def setUp(self):
        # Noon on FROZEN_TODAY in the school's timezone, for everything that reads
        # `timezone.now()`: the service, the calendar, and the rows the tests create.
        self.now = support_service._hour_start(FROZEN_TODAY, 12)
        clock = mock.patch("django.utils.timezone.now", return_value=self.now)
        clock.start()
        self.addCleanup(clock.stop)
        # The days under test: tomorrow and the day after. Never today, because today's
        # morning is already past, and a slot in the past is refused for a reason that has
        # nothing to do with the schedule. Both fall inside the window whatever weekday today
        # is, and on two different weekdays, so one can be working while the other is not.
        self.day = FROZEN_TODAY + timedelta(days=1)
        self.other_day = FROZEN_TODAY + timedelta(days=2)
        # Fail here, by name, if the window ever shrinks below what these tests assume.
        self.assertIn(self.other_day, support_service.calendar_dates())

        # `APIClient`, not the default Django test client: DRF does not pick the session up
        # from the plain client here and answers every request 401, which would make the
        # endpoint tests below fail for a reason that has nothing to do with the endpoint.
        # Matches how the other support suites in this app are set up.
        self.client = APIClient()
        self.support = User.objects.create_user(
            username="sup", email="sup@example.com", password="x",
            role=acc_const.ROLE_SUPPORT_TEACHER, subject="both",
        )
        self.student = User.objects.create_user(
            username="stu", email="stu@example.com", password="x",
            role=acc_const.ROLE_STUDENT,
        )
        self.admin = User.objects.create_user(
            username="adm", email="adm@example.com", password="x",
            role=acc_const.ROLE_SUPER_ADMIN, is_superuser=True,
        )
        self.classroom = Classroom.objects.create(
            name="Math A", subject=Classroom.SUBJECT_MATH,
            lesson_days=Classroom.DAYS_ODD, created_by=self.admin,
        )
        ClassroomMembership.objects.create(
            classroom=self.classroom, user=self.student,
            role=ClassroomMembership.ROLE_STUDENT, status=ClassroomMembership.STATUS_ACTIVE,
        )
        ClassroomMembership.objects.create(
            classroom=self.classroom, user=self.support,
            role=ClassroomMembership.ROLE_TA, status=ClassroomMembership.STATUS_ACTIVE,
        )

    def set_schedule(self, **per_weekday):
        """`set_schedule(mon=(9, 12), tue=None)` — a tuple opens the day, None closes it.

        Days not named are written as NOT working, because a real save always writes all seven
        and the partial state is not one the UI can produce.
        """
        days = []
        for i, name in enumerate(WEEKDAY_NAMES):
            window = per_weekday.get(name)
            days.append({
                "weekday": i,
                "is_working": window is not None,
                "start_hour": window[0] if window else 8,
                "end_hour": window[1] if window else 18,
            })
        return support_service.write_weekly_schedule(self.support, days)

    def work_only(self, day, start_hour: int, end_hour: int):
        """Open the weekday ``day`` falls on, ``start_hour``–``end_hour``; close the other six."""
        return self.set_schedule(**{WEEKDAY_NAMES[day.weekday()]: (start_hour, end_hour)})

    def hour_state(self, day, hour: int) -> str:
        """What the STUDENT's calendar says about one hour of one day."""
        for entry in support_service.open_calendar_for(self.student):
            if entry["teacher"].id != self.support.id:
                continue
            for d in entry["days"]:
                if d["date"] != day:
                    continue
                for h in d["hours"]:
                    if timezone.localtime(h["starts_at"]).hour == hour:
                        return h["state"]
        return "absent"


class UnconfiguredTeacherKeepsWorking(SupportWorkingHoursBase):
    """No rows must mean "as before", never "closed"."""

    def test_no_rows_leaves_every_hour_open(self):
        self.assertEqual(SupportWorkingHours.objects.count(), 0)
        self.assertEqual(self.hour_state(self.day, 9), "open")
        self.assertEqual(self.hour_state(self.day, 17), "open")

    def test_no_rows_still_allows_booking(self):
        starts_at = support_service._hour_start(self.day, 10)
        booking = support_service.book_at(self.student, self.support, starts_at)
        self.assertEqual(booking.status, SupportBooking.STATUS_BOOKED)

    def test_read_reports_defaults_and_says_they_are_defaults(self):
        days, configured = support_service.read_weekly_schedule(self.support)
        self.assertFalse(configured)
        self.assertEqual(len(days), 7)
        self.assertTrue(all(d["is_working"] for d in days))
        self.assertTrue(all(d["start_hour"] == 8 and d["end_hour"] == 18 for d in days))


class ScheduleGovernsTheStudentCalendar(SupportWorkingHoursBase):
    def test_hours_outside_the_window_read_off_not_closed(self):
        self.work_only(self.day, 10, 14)
        self.assertEqual(self.hour_state(self.day, 9), "off")
        self.assertEqual(self.hour_state(self.day, 10), "open")
        self.assertEqual(self.hour_state(self.day, 13), "open")
        # end_hour is EXCLUSIVE — 14:00 is when the last session ENDS.
        self.assertEqual(self.hour_state(self.day, 14), "off")

    def test_a_non_working_weekday_is_off_all_day(self):
        self.work_only(self.day, 10, 14)
        self.assertTrue(all(
            self.hour_state(self.other_day, h) == "off" for h in range(8, 18)
        ))

    def test_off_is_distinct_from_a_withdrawn_hour(self):
        """A teacher who withdrew an hour and one who never worked it are different facts,
        and the student is owed the difference: one reads "he cancelled", the other "he's
        not in"."""
        self.work_only(self.day, 8, 18)
        SupportAvailability.objects.create(
            support_teacher=self.support,
            starts_at=support_service._hour_start(self.day, 11),
            ends_at=support_service._hour_start(self.day, 12),
            capacity=1, is_cancelled=True,
        )
        self.assertEqual(self.hour_state(self.day, 11), "closed")

    def test_a_configured_teacher_with_a_missing_weekday_fails_closed(self):
        """A half-written schedule must not open a day nobody chose. Written by hand — the
        UI always saves seven — because failing OPEN here puts a student in front of an
        empty desk."""
        SupportWorkingHours.objects.create(
            support_teacher=self.support, weekday=self.day.weekday(), is_working=True,
            start_hour=9, end_hour=15,
        )
        self.assertEqual(self.hour_state(self.day, 10), "open")
        self.assertEqual(self.hour_state(self.other_day, 10), "off")


class ScheduleIsEnforcedOnTheWritePath(SupportWorkingHoursBase):
    """The read path painting "off" is worth nothing if the POST still accepts the hour."""

    def test_booking_outside_working_hours_is_refused(self):
        self.work_only(self.day, 10, 14)
        with self.assertRaises(ValidationError):
            support_service.book_at(
                self.student, self.support, support_service._hour_start(self.day, 9)
            )

    def test_booking_on_a_non_working_day_is_refused(self):
        self.work_only(self.day, 10, 14)
        with self.assertRaises(ValidationError):
            support_service.book_at(
                self.student, self.support,
                support_service._hour_start(self.other_day, 11),
            )

    def test_booking_inside_working_hours_still_works(self):
        self.work_only(self.day, 10, 14)
        booking = support_service.book_at(
            self.student, self.support,
            support_service._hour_start(self.day, 11),
        )
        self.assertEqual(booking.status, SupportBooking.STATUS_BOOKED)

    def test_a_refused_booking_leaves_no_availability_row_behind(self):
        """`book_at` is one transaction precisely so a refusal does not litter the teacher's
        calendar with rows they never published and cannot see."""
        self.work_only(self.day, 10, 14)
        before = SupportAvailability.objects.count()
        with self.assertRaises(ValidationError):
            support_service.book_at(
                self.student, self.support,
                support_service._hour_start(self.day, 16),
            )
        self.assertEqual(SupportAvailability.objects.count(), before)


class ExistingBookingsSurviveAScheduleChange(SupportWorkingHoursBase):
    def test_narrowing_the_week_does_not_cancel_or_hide_a_booking(self):
        booking = support_service.book_at(
            self.student, self.support, support_service._hour_start(self.day, 9)
        )
        self.work_only(self.day, 10, 14)   # 09:00 is now outside the schedule

        booking.refresh_from_db()
        self.assertEqual(booking.status, SupportBooking.STATUS_BOOKED)
        # The student still sees their own appointment; "mine" outranks "off".
        self.assertEqual(self.hour_state(self.day, 9), "mine")

    def test_the_clash_is_reported_so_a_human_can_act_on_it(self):
        support_service.book_at(
            self.student, self.support, support_service._hour_start(self.day, 9)
        )
        self.work_only(self.day, 10, 14)
        clashes = support_service.bookings_outside_schedule(self.support)
        self.assertEqual(len(clashes), 1)
        self.assertEqual(clashes[0].student_id, self.student.id)

    def test_a_booking_inside_the_new_schedule_is_not_reported(self):
        support_service.book_at(
            self.student, self.support, support_service._hour_start(self.day, 11)
        )
        self.work_only(self.day, 10, 14)
        self.assertEqual(support_service.bookings_outside_schedule(self.support), [])


class WriteValidation(SupportWorkingHoursBase):
    def test_end_before_start_is_refused(self):
        with self.assertRaises(ValidationError):
            support_service.write_weekly_schedule(
                self.support,
                [{"weekday": 0, "is_working": True, "start_hour": 15, "end_hour": 9}],
            )

    def test_equal_start_and_end_is_refused(self):
        """A zero-length day would store as valid and silently never be bookable."""
        with self.assertRaises(ValidationError):
            support_service.write_weekly_schedule(
                self.support,
                [{"weekday": 0, "is_working": True, "start_hour": 9, "end_hour": 9}],
            )

    def test_a_second_save_replaces_rather_than_accumulates(self):
        self.set_schedule(mon=(9, 12), tue=(9, 12))
        self.set_schedule(mon=(10, 11))
        rows = SupportWorkingHours.objects.filter(support_teacher=self.support)
        self.assertEqual(rows.count(), 7)
        monday = rows.get(weekday=0)
        self.assertEqual((monday.start_hour, monday.end_hour), (10, 11))
        self.assertFalse(rows.get(weekday=1).is_working)

    def test_days_omitted_entirely_are_deleted(self):
        self.set_schedule(mon=(9, 12))
        support_service.write_weekly_schedule(
            self.support,
            [{"weekday": 0, "is_working": True, "start_hour": 9, "end_hour": 12}],
        )
        self.assertEqual(
            list(
                SupportWorkingHours.objects
                .filter(support_teacher=self.support)
                .values_list("weekday", flat=True)
            ),
            [0],
        )

    def test_an_empty_schedule_is_refused(self):
        with self.assertRaises(ValidationError):
            support_service.write_weekly_schedule(self.support, [])

    def test_switching_a_day_off_keeps_the_hours_it_had(self):
        """So that switching it back on restores what the teacher chose rather than the
        platform default."""
        self.set_schedule(mon=(10, 15))
        self.set_schedule()  # every day off
        monday = SupportWorkingHours.objects.get(support_teacher=self.support, weekday=0)
        self.assertFalse(monday.is_working)
        self.assertEqual((monday.start_hour, monday.end_hour), (8, 18))


class WorkingHoursEndpoint(SupportWorkingHoursBase):
    """`force_authenticate`, matching AdminSetsHoursTests next door.

    Not `force_login`: DRF answers a session-logged client 401 here, so every test in this
    class failed for a reason that had nothing to do with the endpoint. The sibling suite
    reaches for `force_login` only where the thing under test is Django MIDDLEWARE, which has
    already run by the time DRF attaches a user — that is not what these check.
    """

    url = "/api/classes/support/working-hours/"

    def test_teacher_reads_their_own(self):
        self.client.force_authenticate(self.support)
        res = self.client.get(self.url)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()["days"]), 7)
        self.assertFalse(res.json()["configured"])

    def test_admin_reads_somebody_elses(self):
        self.client.force_authenticate(self.admin)
        res = self.client.get(self.url, {"support_teacher": self.support.id})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["support_teacher"]["id"], self.support.id)

    def test_admin_saves_somebody_elses(self):
        self.client.force_authenticate(self.admin)
        res = self.client.put(
            self.url,
            data={
                "support_teacher": self.support.id,
                "days": [
                    {"weekday": i, "is_working": i == 2, "start_hour": 10, "end_hour": 14}
                    for i in range(7)
                ],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.json()["configured"])
        row = SupportWorkingHours.objects.get(support_teacher=self.support, weekday=2)
        self.assertTrue(row.is_working)
        self.assertEqual((row.start_hour, row.end_hour), (10, 14))

    def test_a_student_is_refused(self):
        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_a_teacher_cannot_edit_another_teachers_hours(self):
        other = User.objects.create_user(
            username="sup2", email="sup2@example.com", password="x",
            role=acc_const.ROLE_SUPPORT_TEACHER, subject="both",
        )
        self.client.force_authenticate(self.support)
        res = self.client.put(
            self.url,
            data={
                "support_teacher": other.id,
                "days": [{"weekday": 0, "is_working": True, "start_hour": 9, "end_hour": 12}],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(
            SupportWorkingHours.objects.filter(support_teacher=other).count(), 0
        )

    def test_a_bad_window_is_a_400_with_the_day_named(self):
        self.client.force_authenticate(self.support)
        res = self.client.put(
            self.url,
            data={"days": [
                {"weekday": 0, "is_working": True, "start_hour": 15, "end_hour": 9}
            ]},
            format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("Dushanba", res.json()["detail"])


class EligibilityConsistency(SupportWorkingHoursBase):
    """Two places where support eligibility disagreed with the rest of the platform.

    Neither had any account in the affected state on production, which is exactly why they
    were worth closing rather than leaving: a latent rule that contradicts the documented one
    surfaces later as "support is broken for this one student" with nothing to grep for.
    """

    def test_an_invited_student_can_still_book(self):
        """`ClassroomMembership` states the rule: only REMOVED is excluded from "may they see
        or enter this classroom". Support was the one query using ACTIVE alone, so an INVITED
        student got the class, its homework and its deadline reminders — and a support page
        telling them they had no teacher."""
        invited = User.objects.create_user(
            username="inv", email="inv@example.com", password="x",
            role=acc_const.ROLE_STUDENT,
        )
        ClassroomMembership.objects.create(
            classroom=self.classroom, user=invited,
            role=ClassroomMembership.ROLE_STUDENT,
            status=ClassroomMembership.STATUS_INVITED,
        )
        self.assertIn(
            self.support.id, support_service.bookable_support_teacher_ids(invited)
        )

    def test_a_removed_student_still_cannot_book(self):
        """The other half of the same rule — widening to NON_REMOVED must not open the door
        to somebody who was taken off the roster."""
        removed = User.objects.create_user(
            username="rem", email="rem@example.com", password="x",
            role=acc_const.ROLE_STUDENT,
        )
        ClassroomMembership.objects.create(
            classroom=self.classroom, user=removed,
            role=ClassroomMembership.ROLE_STUDENT,
            status=ClassroomMembership.STATUS_REMOVED,
        )
        self.assertEqual(support_service.bookable_support_teacher_ids(removed), set())

    def test_a_plain_teacher_holding_a_TA_membership_is_reported_as_unbookable(self):
        """There are two doors onto ROLE_TA and only one checks the account role. The roster's
        "Make TA" button lets an owner promote anybody, and `support.py` then refuses them —
        so the admin panel would show support staff no student can see.

        Reported rather than hidden: an assignment that silently vanishes is worse to debug
        than a row that says why it does nothing.
        """
        impostor = User.objects.create_user(
            username="imp", email="imp@example.com", password="x",
            role=acc_const.ROLE_TEACHER, subject="math",
        )
        ClassroomMembership.objects.create(
            classroom=self.classroom, user=impostor,
            role=ClassroomMembership.ROLE_TA, status=ClassroomMembership.STATUS_ACTIVE,
        )
        # Invisible to students...
        self.assertNotIn(
            impostor.id, support_service.bookable_support_teacher_ids(self.student)
        )
        # ...but present in the admin's list, flagged.
        self.client.force_authenticate(self.admin)
        res = self.client.get(f"/api/classes/{self.classroom.id}/support-teachers/")
        self.assertEqual(res.status_code, 200, res.content)
        rows = {r["user_id"]: r for r in res.json()["support_teachers"]}
        self.assertIn(impostor.id, rows)
        self.assertFalse(rows[impostor.id]["is_bookable"])
        self.assertTrue(rows[self.support.id]["is_bookable"])

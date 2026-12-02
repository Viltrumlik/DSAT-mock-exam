"""/ops Classrooms as a Django-admin changelist and change form (plan 2026-10-15-ops-detail-pages)."""

from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as C
from classes.models import Assignment, Classroom, ClassroomMembership, Submission
from classes.models_attendance import AttendanceRecord, AttendanceSession
from lcup.guards import LCUP_OWNED_CLASS_FIELDS
from lcup.models import GroupLinkStatus, LcupAttendancePush, LcupGroupLink, LcupStudentLink, LinkStatus
from users.models import User

URL = "/api/classes/admin/classrooms/"
HOST = "admin.mastersat.uz"
STUDENT, TA = ClassroomMembership.ROLE_STUDENT, ClassroomMembership.ROLE_TA
TUESDAY, WEDNESDAY, SUNDAY = date(2026, 11, 10), date(2026, 11, 11), date(2026, 11, 15)


def make(username, role=C.ROLE_STUDENT, **extra):
    return User.objects.create_user(None, password=None, username=username, role=role, **extra)


@override_settings(LCUP_ENABLED=True, ALLOWED_HOSTS=["testserver", HOST])
class ClassroomFixture(TestCase):
    def setUp(self):
        self.admin = make("boss", C.ROLE_ADMIN)
        self.teacher = make("vali", C.ROLE_TEACHER, subject="math", first_name="Vali", last_name="Aliyev")
        self.other = make("olim", C.ROLE_TEACHER, subject="english", first_name="Olim", last_name="Karimov")
        self.paired = Classroom.objects.create(
            name="G21 Math", subject="MATH", lesson_days="ODD", created_by=self.teacher, teacher=self.teacher,
            room_number="205",
        )
        self.unpaired = Classroom.objects.create(
            name="G7 Math", subject="MATH", lesson_days="EVEN", created_by=self.teacher, teacher=self.teacher,
            room_number="301", level="junior",
        )
        self.archived = Classroom.objects.create(
            name="Old English", subject="ENGLISH", lesson_days="ODD", created_by=self.other, is_active=False,
        )
        self.link = LcupGroupLink.objects.create(
            lcup_group_id=10, name="G21 Math lc-up", classroom=self.paired, status=GroupLinkStatus.CONFIRMED
        )
        self.aziz = make("aziz", first_name="Aziz", last_name="Tursunov")
        self.malika = make("malika", first_name="Malika", last_name="Karimova")
        self.gone = make("gone", first_name="Gone", last_name="Student")
        self.solo = make("solo", first_name="Solo", last_name="Learner")
        self.ta = make("ta", C.ROLE_SUPPORT_TEACHER, subject="math")
        for u in (self.aziz, self.malika):
            ClassroomMembership.objects.create(classroom=self.paired, user=u, role=STUDENT)
        ClassroomMembership.objects.create(
            classroom=self.paired, user=self.gone, role=STUDENT, status=ClassroomMembership.STATUS_REMOVED
        )
        ClassroomMembership.objects.create(classroom=self.paired, user=self.ta, role=TA)
        ClassroomMembership.objects.create(classroom=self.unpaired, user=self.solo, role=STUDENT)

    def client_for(self, user=None):
        api = APIClient()
        api.force_authenticate(user or self.admin)
        return api

    def get(self, url=URL, user=None, **params):
        return self.client_for(user).get(url, params, HTTP_HOST=HOST)


class ClassroomChangeListTests(ClassroomFixture):
    def ids(self, body):
        return [r["id"] for r in body["results"]]

    def facet(self, body, key):
        f = next(f for f in body["filters"] if f["key"] == key)
        return {o["value"]: o["count"] for o in f["options"]}

    def test_every_class_newest_first(self):
        r = self.get()
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertEqual(self.ids(body), [self.archived.pk, self.unpaired.pk, self.paired.pk])
        self.assertEqual((body["count"], body["page"], body["pages"], body["ordering"]), (3, 1, 1, "-created"))

    def test_a_teacher_is_refused(self):
        self.assertEqual(self.get(user=self.teacher).status_code, 403)

    def test_the_lcup_filter_and_its_counts(self):
        body = self.get(lcup="paired").json()
        self.assertEqual(self.ids(body), [self.paired.pk])
        self.assertEqual(self.facet(body, "lcup"), {"paired": 1, "unpaired": 2})
        self.assertEqual(self.ids(self.get(lcup="unpaired").json()), [self.archived.pk, self.unpaired.pk])

    def test_status_archived(self):
        body = self.get(status="archived").json()
        self.assertEqual(self.ids(body), [self.archived.pk])
        self.assertEqual(self.facet(body, "status"), {"active": 2, "archived": 1})

    def test_search_covers_room_and_teacher(self):
        self.assertEqual(self.ids(self.get(q="301").json()), [self.unpaired.pk])
        self.assertEqual(self.ids(self.get(q="aliyev").json()), [self.unpaired.pk, self.paired.pk])

    def test_ordering_by_students_counts_active_student_seats_only(self):
        body = self.get(o="-students").json()
        self.assertEqual(self.ids(body), [self.paired.pk, self.unpaired.pk, self.archived.pk])
        self.assertEqual([r["students"] for r in body["results"]], [2, 1, 0])

    def test_a_page_past_the_end_clamps_to_the_last(self):
        body = self.get(page_size=25, page=9).json()
        self.assertEqual((body["page"], body["page_size"], body["pages"]), (1, 25, 1))

    def test_the_row_shape(self):
        rows = {r["id"]: r for r in self.get().json()["results"]}
        self.assertEqual(rows[self.paired.pk]["teacher"], {"id": self.teacher.pk, "name": "Vali Aliyev"})
        self.assertIs(rows[self.paired.pk]["lcup"], True)
        self.assertIs(rows[self.unpaired.pk]["lcup"], False)
        self.assertIsNone(rows[self.archived.pk]["teacher"])
        self.assertEqual(rows[self.archived.pk]["branch"], "")
        self.assertEqual(
            set(rows[self.paired.pk]),
            {"id", "name", "subject", "level", "teacher", "students", "lesson_days", "lesson_time", "room_number",
             "branch", "lcup", "is_active", "created_at",
             # The Groups board's (classes/ops_groups_list.py, tested there).
             "teacher_first_name", "teacher_last_name", "lesson_hours", "monthly_price", "start_date", "trial",
             "lessons"},
        )

    def test_the_other_facets(self):
        body = self.get(subject="MATH").json()
        self.assertEqual(self.ids(body), [self.unpaired.pk, self.paired.pk])
        self.assertEqual(self.facet(body, "subject"), {"ENGLISH": 1, "MATH": 2})
        self.assertEqual(self.facet(body, "level"), {"junior": 1, "untagged": 1})
        self.assertEqual(self.facet(body, "teacher"), {str(self.teacher.pk): 2})
        self.assertEqual(self.facet(body, "days"), {"EVEN": 1, "ODD": 1})
        self.assertEqual(self.ids(self.get(level="untagged").json()), [self.archived.pk, self.paired.pk])
        self.assertEqual(self.ids(self.get(teacher=self.teacher.pk, days="ODD").json()), [self.paired.pk])


class ClassroomChangeFormTests(ClassroomFixture):
    def url(self, room_id, part=None):
        return f"{URL}{room_id}/" + (f"{part}/" if part else "")

    def part(self, room, name):
        r = self.get(self.url(room.pk, name))
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_the_core_of_a_paired_class_names_the_fields_lcup_owns(self):
        r = self.get(self.url(self.paired.pk))
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertEqual(
            body["lcup"],
            {"managed": True, "group_name": "G21 Math lc-up", "status": "confirmed",
             "locked_fields": list(LCUP_OWNED_CLASS_FIELDS)},
        )
        self.assertEqual(body["teacher"], {"id": self.teacher.pk, "name": "Vali Aliyev"})
        self.assertEqual([t["id"] for t in body["tas"]], [self.ta.pk])
        self.assertEqual(body["students"], 2)
        self.assertIsNone(body["branch"])
        self.assertIsNone(body["start_date"])
        self.assertEqual((body["room_number"], body["lesson_days"], body["join_code"]),
                         ("205", "ODD", self.paired.join_code))

    def test_the_core_glance_reads_like_the_tabs(self):
        session = AttendanceSession.objects.create(classroom=self.paired, date=date(2026, 10, 1))
        AttendanceSession.objects.create(classroom=self.paired, date=date(2026, 10, 3))
        AttendanceRecord.objects.create(session=session, student=self.aziz, status=AttendanceRecord.STATUS_PRESENT)
        AttendanceRecord.objects.create(session=session, student=self.malika, status=AttendanceRecord.STATUS_ABSENT)
        LcupStudentLink.objects.create(
            lcup_student_id=5, name="Karimova Malika", user=self.malika, status=LinkStatus.AUTO,
            balance=Decimal("-100000"),
        )
        LcupStudentLink.objects.create(  # a removed seat that owes is not this class's student
            lcup_student_id=6, name="Student Gone", user=self.gone, status=LinkStatus.AUTO, balance=Decimal("-5"),
        )
        hw = Assignment.objects.create(
            classroom=self.paired, created_by=self.teacher, title="HW1", category=Assignment.CATEGORY_HOMEWORK,
            status=Assignment.STATUS_PUBLISHED, due_at=timezone.now(),
        )
        Assignment.objects.create(classroom=self.paired, created_by=self.teacher, title="Draft", status=Assignment.STATUS_DRAFT)
        Submission.objects.create(assignment=hw, student=self.aziz, status=Submission.STATUS_SUBMITTED)

        with mock.patch("classes.ops_classrooms.timezone.localdate", return_value=SUNDAY):
            glance = self.get(self.url(self.paired.pk)).json()["glance"]
        self.assertEqual(
            glance,
            {"attendance_rate": 50.0, "last_lesson": "2026-10-03",
             "homework": {"assignments": 1, "handed_in": 1, "expected": 2}, "owing": 1, "today": None},
        )

    def test_an_empty_class_glance(self):
        glance = self.get(self.url(self.archived.pk)).json()["glance"]
        self.assertEqual(
            glance,
            {"attendance_rate": None, "last_lesson": None,
             "homework": {"assignments": 0, "handed_in": 0, "expected": 0}, "owing": 0, "today": None},
        )

    def today(self, room, day):
        with mock.patch("classes.ops_classrooms.timezone.localdate", return_value=day):
            return self.get(self.url(room.pk)).json()["glance"]["today"]

    def test_today_is_none_when_the_class_does_not_meet(self):
        self.assertIsNone(self.today(self.paired, SUNDAY))
        self.assertIsNone(self.today(self.paired, TUESDAY))  # an ODD class, an EVEN day
        self.assertIsNone(self.today(self.archived, WEDNESDAY))  # its day, but archived

    def test_today_on_its_day_before_the_register_opens(self):
        Classroom.objects.filter(pk=self.paired.pk).update(lesson_time="15:00-17:00")
        self.assertEqual(self.today(self.paired, WEDNESDAY), {"lesson_time": "15:00-17:00", "students": 2, "marked": None})

    def test_today_counts_the_register_by_mark(self):
        session = AttendanceSession.objects.create(classroom=self.paired, date=WEDNESDAY)
        AttendanceRecord.objects.create(session=session, student=self.aziz, status=AttendanceRecord.STATUS_PRESENT)
        AttendanceRecord.objects.create(session=session, student=self.malika, status=AttendanceRecord.STATUS_LATE)
        yesterday = AttendanceSession.objects.create(classroom=self.paired, date=WEDNESDAY - timedelta(days=2))
        AttendanceRecord.objects.create(session=yesterday, student=self.aziz, status=AttendanceRecord.STATUS_ABSENT)
        self.assertEqual(
            self.today(self.paired, WEDNESDAY)["marked"], {"present": 1, "late": 1, "absent": 0, "excused": 0}
        )

    def test_a_register_opened_on_an_off_day_is_todays_lesson(self):
        AttendanceSession.objects.create(classroom=self.unpaired, date=WEDNESDAY)  # an EVEN class on a Wednesday
        self.assertEqual(
            self.today(self.unpaired, WEDNESDAY),
            {"lesson_time": "", "students": 1, "marked": {"present": 0, "late": 0, "absent": 0, "excused": 0}},
        )

    def test_today_follows_a_lesson_called_off_or_moved_in(self):
        from classes import lesson_changes

        lesson_changes.cancel(self.paired, WEDNESDAY, "Teacher ill", by=self.admin, today=WEDNESDAY)
        self.assertEqual(self.today(self.paired, WEDNESDAY)["change"]["kind"], "cancel")  # said, not counted
        lesson_changes.move(self.unpaired, TUESDAY, WEDNESDAY, "Room taken", by=self.admin, today=WEDNESDAY)
        away = self.today(self.unpaired, TUESDAY)
        self.assertEqual((away["change"]["kind"], away["change"]["new_day"]), ("move", "2026-11-11"))
        self.assertEqual(self.today(self.unpaired, WEDNESDAY), {"lesson_time": "", "students": 1, "marked": None})

    def test_a_cancelled_day_with_a_register_says_cancelled_not_marks(self):
        """Walkthrough gap 15: the register had been opened, then the lesson was cancelled; the header still said
        "Today 20:00-22:00 - 0 of 4 students marked"."""
        from classes import lesson_changes

        AttendanceSession.objects.create(classroom=self.paired, date=WEDNESDAY)
        lesson_changes.cancel(self.paired, WEDNESDAY, "Teacher ill", by=self.admin, today=WEDNESDAY)
        today = self.today(self.paired, WEDNESDAY)
        self.assertIsNone(today["marked"])
        self.assertEqual(today["change"]["kind"], "cancel")
        self.assertEqual(today["change"]["text"], "Dars bekor qilindi: Teacher ill")

    def test_a_centre_holiday_and_a_move_away_say_so_on_the_header(self):
        from classes import lesson_changes

        AttendanceSession.objects.create(classroom=self.paired, date=WEDNESDAY)
        lesson_changes.cancel(None, WEDNESDAY, "New Year", by=self.admin, today=WEDNESDAY)
        self.assertEqual(self.today(self.paired, WEDNESDAY)["change"]["text"], "Dam olish kuni: New Year")

    def test_an_unpaired_class_has_no_lcup_block(self):
        self.assertIsNone(self.get(self.url(self.unpaired.pk)).json()["lcup"])

    def test_a_group_deleted_in_lcup_is_shown_but_no_longer_locks(self):
        LcupGroupLink.objects.filter(pk=self.link.pk).update(deleted_in_lcup_at=timezone.now())
        lcup = self.get(self.url(self.paired.pk)).json()["lcup"]
        self.assertEqual((lcup["managed"], lcup["locked_fields"]), (False, []))

    def test_the_roster_rates_and_debt(self):
        session_a = AttendanceSession.objects.create(classroom=self.paired, date=date(2026, 10, 1))
        session_b = AttendanceSession.objects.create(classroom=self.paired, date=date(2026, 10, 3))
        AttendanceRecord.objects.create(session=session_a, student=self.aziz, status=AttendanceRecord.STATUS_PRESENT)
        AttendanceRecord.objects.create(session=session_b, student=self.aziz, status=AttendanceRecord.STATUS_ABSENT)
        LcupStudentLink.objects.create(
            lcup_student_id=5, name="Karimova Malika", user=self.malika, status=LinkStatus.AUTO,
            balance=Decimal("-100000"),
        )
        hw = Assignment.objects.create(
            classroom=self.paired, created_by=self.teacher, title="HW1", category=Assignment.CATEGORY_HOMEWORK,
            status=Assignment.STATUS_PUBLISHED, due_at=timezone.now() - timedelta(days=1),
        )
        Submission.objects.create(assignment=hw, student=self.aziz, status=Submission.STATUS_SUBMITTED)

        students = {s["id"]: s for s in self.part(self.paired, "roster")["students"]}
        self.assertEqual(sorted(students), sorted([self.aziz.pk, self.malika.pk]))  # no TA, no removed seat
        aziz, malika = students[self.aziz.pk], students[self.malika.pk]
        self.assertEqual((aziz["attendance_rate"], aziz["owes"], aziz["homework_rate"]), (50.0, None, 100.0))
        self.assertEqual((malika["attendance_rate"], malika["owes"], malika["homework_rate"]), (None, 100000, 0.0))
        self.assertEqual((aziz["section"], aziz["username"], aziz["name"]), ("students", "aziz", "Aziz Tursunov"))
        self.assertIsNone(aziz["avatar_url"])  # no photo set

    def test_a_roster_with_nothing_published_has_no_homework_rate(self):
        student = self.part(self.unpaired, "roster")["students"][0]
        self.assertEqual((student["id"], student["homework_rate"], student["attendance_rate"]),
                         (self.solo.pk, None, None))

    def test_attendance_counts_each_session(self):
        session = AttendanceSession.objects.create(classroom=self.paired, date=date(2026, 10, 1))
        AttendanceRecord.objects.create(session=session, student=self.aziz, status=AttendanceRecord.STATUS_PRESENT)
        AttendanceRecord.objects.create(session=session, student=self.malika, status=AttendanceRecord.STATUS_ABSENT)
        AttendanceSession.objects.create(classroom=self.paired, date=date(2026, 10, 3))
        LcupAttendancePush.objects.create(group=self.link, date=date(2026, 10, 1), state=LcupAttendancePush.STATE_SENT)

        body = self.part(self.paired, "attendance")
        self.assertEqual([s["date"] for s in body["sessions"]], ["2026-10-03", "2026-10-01"])
        first = body["sessions"][1]
        self.assertEqual(
            first, {"date": "2026-10-01", "present": 1, "late": 0, "absent": 1, "excused": 0, "lcup_push": "sent"}
        )
        self.assertIsNone(body["sessions"][0]["lcup_push"])
        self.assertEqual(body["rate"], 50.0)

    def test_homework_counts_who_turned_it_in(self):
        hw = Assignment.objects.create(
            classroom=self.paired, created_by=self.teacher, title="HW2", category=Assignment.CATEGORY_HOMEWORK,
            status=Assignment.STATUS_PUBLISHED, due_at=timezone.now(),
        )
        Assignment.objects.create(
            classroom=self.paired, created_by=self.teacher, title="Draft", status=Assignment.STATUS_DRAFT,
        )
        Assignment.objects.create(
            classroom=self.paired, created_by=self.teacher, title="In class", category=Assignment.CATEGORY_CLASSWORK,
            status=Assignment.STATUS_PUBLISHED,
        )
        Submission.objects.create(assignment=hw, student=self.aziz, status=Submission.STATUS_SUBMITTED)
        Submission.objects.create(assignment=hw, student=self.malika, status=Submission.STATUS_DRAFT)

        rows = self.part(self.paired, "homework")["assignments"]
        self.assertEqual([(a["id"], a["title"], a["turned_in"], a["students"]) for a in rows], [(hw.pk, "HW2", 1, 2)])

    def test_history_lists_the_seats(self):
        body = self.part(self.paired, "history")
        titles = [i["title"] for i in body["items"]]
        self.assertIn("Qo'shildi — Aziz Tursunov", titles)
        self.assertFalse(body["truncated"])

    def test_unknown_part_missing_class_and_a_teacher(self):
        self.assertEqual(self.get(self.url(self.paired.pk, "grades")).status_code, 404)
        self.assertEqual(self.get(self.url(999999)).status_code, 404)
        self.assertEqual(self.get(self.url(999999, "roster")).status_code, 404)
        self.assertEqual(self.get(self.url(self.paired.pk), user=self.teacher).status_code, 403)
        self.assertEqual(self.get(self.url(self.paired.pk, "roster"), user=self.teacher).status_code, 403)


class DemoSeatsAreNotStudentsTests(ClassroomFixture):
    """A demo (trial) seat holds a chair but is not a student: it is counted apart, as ``demo``."""

    def setUp(self):
        super().setUp()
        self.room = Classroom.objects.create(
            name="G9 Demo", subject="MATH", lesson_days="ODD", created_by=self.teacher, teacher=self.teacher,
            max_students=3,
        )
        for name, seat in (("a1", "active"), ("f1", "frozen"), ("t1", "trial")):
            ClassroomMembership.objects.create(
                classroom=self.room, user=make(name), role=STUDENT, seat_status=seat
            )

    def test_the_list_row_counts_active_and_frozen_as_students_and_keeps_the_demo_in_trial(self):
        row = {r["id"]: r for r in self.get().json()["results"]}[self.room.pk]
        self.assertEqual((row["students"], row["trial"]), (2, 1))

    def test_ordering_by_students_leaves_the_demo_out(self):
        body = self.get(o="-students").json()
        self.assertEqual({r["id"]: r["students"] for r in body["results"]}[self.room.pk], 2)
        counts = [r["students"] for r in body["results"]]
        self.assertEqual(counts, sorted(counts, reverse=True))

    def test_the_change_form_counts_two_students_and_one_demo(self):
        body = self.get(f"{URL}{self.room.pk}/").json()
        self.assertEqual((body["students"], body["demo"]), (2, 1))

    def test_the_roster_still_lists_the_demo_seat_so_the_page_can_block_it_apart(self):
        body = self.get(f"{URL}{self.room.pk}/roster/").json()
        self.assertEqual(sorted(s["seat_status"] for s in body["students"]), ["active", "frozen", "trial"])

    def test_todays_header_counts_the_students_not_the_demo(self):
        with mock.patch("classes.ops_classrooms.timezone.localdate", return_value=WEDNESDAY):
            today = self.get(f"{URL}{self.room.pk}/").json()["glance"]["today"]
        self.assertEqual(today["students"], 2)

    def test_owes_reads_lcups_balance_until_the_ledger_is_ours_then_the_ledgers(self):
        from billing import ledger
        from billing.models import Account, EntryKind

        a1 = User.objects.get(username="a1")
        LcupStudentLink.objects.create(
            lcup_student_id=77, name="A One", user=a1, status=LinkStatus.AUTO, balance=Decimal("-100000"),
        )
        account = Account.objects.create(user=a1)
        ledger.post(account, EntryKind.CHARGE, -500000, date(2026, 11, 10), "owes-test")

        def owes():
            rows = {s["id"]: s for s in self.get(f"{URL}{self.room.pk}/roster/").json()["students"]}
            return rows[a1.pk]["owes"]

        with override_settings(BILLING_PAYMENTS_OPEN=False, BILLING_SHADOW_ENABLED=False):
            self.assertEqual(owes(), 100000)  # lc-up's, as today
        with override_settings(BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False):
            self.assertEqual(owes(), 500000)  # the ledger's, after the cutover

    def test_the_form_says_whether_seats_are_billed_per_lesson(self):
        def flag():
            return self.get(f"{URL}{self.room.pk}/").json()["lesson_billing"]

        with override_settings(BILLING_MODE="month", BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False):
            self.assertIs(flag(), False)
        with override_settings(BILLING_MODE="lesson", BILLING_PAYMENTS_OPEN=False):
            self.assertIs(flag(), False)  # the ledger is still lc-up's follower: nothing is billed here
        with override_settings(BILLING_MODE="lesson", BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False):
            self.assertIs(flag(), True)

    def test_the_header_owing_reads_the_same_source_as_the_roster_owes(self):
        from billing import ledger
        from billing.models import Account, EntryKind

        a1 = User.objects.get(username="a1")
        LcupStudentLink.objects.create(
            lcup_student_id=78, name="A One", user=a1, status=LinkStatus.AUTO, balance=Decimal("-100000"),
        )  # lc-up's frozen figure says A One owes; the ledger says paid up
        ledger.post(Account.objects.create(user=a1), EntryKind.PAYMENT, 50000, date(2026, 11, 10), "owing-test")

        def owing():
            return self.get(f"{URL}{self.room.pk}/").json()["glance"]["owing"]

        with override_settings(BILLING_PAYMENTS_OPEN=False, BILLING_SHADOW_ENABLED=False):
            self.assertEqual(owing(), 1)
        with override_settings(BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False):
            self.assertEqual(owing(), 0)
        f1 = User.objects.get(username="f1")
        ledger.post(Account.objects.create(user=f1), EntryKind.CHARGE, -500000, date(2026, 11, 10), "owing-test-2")
        with override_settings(BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False):
            self.assertEqual(owing(), 1)  # a paying student who owes in the ledger only

    def test_a_demo_mark_is_not_a_student_marked_in_the_header(self):
        session = AttendanceSession.objects.create(classroom=self.room, date=WEDNESDAY)
        for name in ("a1", "t1"):  # a paying student and the demo are marked present; the frozen one is not
            AttendanceRecord.objects.create(session=session, student=User.objects.get(username=name), status="PRESENT")
        with mock.patch("classes.ops_classrooms.timezone.localdate", return_value=WEDNESDAY):
            today = self.get(f"{URL}{self.room.pk}/").json()["glance"]["today"]
        self.assertEqual(today["students"], 2)
        self.assertEqual(sum(today["marked"].values()), 1)

    def test_homework_figures_leave_the_demo_out(self):
        hw = Assignment.objects.create(
            classroom=self.room, created_by=self.teacher, title="HW", category=Assignment.CATEGORY_HOMEWORK,
            status=Assignment.STATUS_PUBLISHED, due_at=timezone.now(),
        )
        Submission.objects.create(assignment=hw, student=User.objects.get(username="a1"), status=Submission.STATUS_SUBMITTED)
        homework = self.get(f"{URL}{self.room.pk}/").json()["glance"]["homework"]
        self.assertEqual((homework["expected"], homework["handed_in"]), (2, 1))

    def test_the_register_grid_sorts_the_demo_last_and_says_so(self):
        rows = self.get(f"{URL}{self.room.pk}/register/").json()["students"]
        self.assertEqual([r["seat_status"] for r in rows][-1], "trial")
        self.assertEqual([r["is_demo"] for r in rows], [False, False, True])

    def test_a_demo_seat_carries_the_lessons_it_came_to_and_no_other_seat_does(self):
        demo = ClassroomMembership.objects.get(classroom=self.room, seat_status="trial").user
        for day, status in ((WEDNESDAY, "PRESENT"), (TUESDAY, "LATE"), (date(2026, 11, 9), "ABSENT")):
            session = AttendanceSession.objects.create(classroom=self.room, date=day)
            AttendanceRecord.objects.create(session=session, student=demo, status=status)
        rows = {s["seat_status"]: s for s in self.get(f"{URL}{self.room.pk}/roster/").json()["students"]}
        self.assertEqual(rows["trial"]["demo_lessons"], 2)
        self.assertIsNone(rows["active"]["demo_lessons"])

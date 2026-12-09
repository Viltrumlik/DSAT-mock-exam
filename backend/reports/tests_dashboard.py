"""The console's Dashboard, lc-up's (user 2026-12-03: "hatto dashboardni ham lc-upga yaqin qiling"): each tile's sum on
known rows, the period switch, who sees which half, and a query count that does not grow with the rows."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from unittest import mock

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from access import constants as C
from access.models import Permission, UserPermission
from billing import ledger
from billing.models import Account, EntryKind, Expense, ExpenseCategory, ExtraIncome, PastPayment, SalaryPayment, Seat, SeatState
from classes.models import Classroom, ClassroomMembership as M
from classes.models_attendance import AttendanceRecord as R, AttendanceSession
from classes.models_org import Branch, Region
from lcup.models import LcupStudentLink
from users import audience as A
from users.models import RoleChange

from .dashboard import PeriodRefused, dashboard, parse_period

User = get_user_model()
URL = "/api/reports/dashboard/"
TODAY = date(2026, 12, 10)  # a Thursday


def make(username, role=C.ROLE_STUDENT, **extra):
    return User.objects.create_user(None, password=None, username=username, role=role, **extra)


def deny(user, codename):
    permission, _ = Permission.objects.get_or_create(codename=codename, defaults={"name": codename})
    UserPermission.objects.create(user=user, permission=permission, granted=False)


def aware(day: date, hour=12):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour))


class Fixture(TestCase):
    def setUp(self):
        self.boss = make("boss", C.ROLE_ADMIN)
        self.t1 = make("t1", C.ROLE_TEACHER, subject="math", first_name="Javohir", last_name="Mirzayev")
        self.t2 = make("t2", C.ROLE_TEACHER, subject="english", first_name="Madina", last_name="Sobirova")
        branch = Branch.objects.create(region=Region.objects.create(name="Toshkent"), name="Master SAT")
        self.c1 = Classroom.objects.create(name="Junior G1 · Math", subject="MATH", level="junior", lesson_days="ODD",
                                           created_by=self.boss, teacher=self.t1, branch=branch)
        self.c2 = Classroom.objects.create(name="Senior G4 · English", subject="ENGLISH", level="senior", lesson_days="EVEN",
                                           created_by=self.boss, teacher=self.t2)
        self.c3 = Classroom.objects.create(name="Old", subject="MATH", level="junior", lesson_days="ODD",
                                           created_by=self.boss, teacher=self.t2, is_active=False)
        Classroom.objects.filter(pk=self.c1.pk).update(created_at=aware(date(2026, 12, 5)))
        Classroom.objects.filter(pk__in=[self.c2.pk, self.c3.pk]).update(created_at=aware(date(2026, 1, 5)))

        s = {name: make(name) for name in ("s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8")}
        User.objects.filter(pk=s["s5"].pk).update(is_frozen=True, frozen_reason=A.FROZEN_LCUP_DEBT)
        self.s = s

        def seat(room, user, start, status=M.SEAT_ACTIVE, member=M.STATUS_ACTIVE):
            M.objects.create(classroom=room, user=user, role=M.ROLE_STUDENT, status=member, seat_status=status, seat_start_date=start)

        seat(self.c1, s["s1"], date(2026, 12, 2))  # started this month
        seat(self.c1, s["s2"], date(2026, 11, 15))  # started last month
        seat(self.c1, s["s3"], date(2025, 9, 1))
        seat(self.c3, s["s4"], date(2026, 6, 1), member=M.STATUS_REMOVED)  # moved: started long ago
        seat(self.c2, s["s4"], date(2026, 12, 5))
        seat(self.c1, s["s5"], date(2025, 9, 1))  # frozen: not active
        seat(self.c2, s["s6"], None, status=M.SEAT_TRIAL)  # demo, came
        seat(self.c1, s["s8"], None, status=M.SEAT_TRIAL)  # demo, absent

        for who, why, day, reverted in (
            ("x1", A.REASON_LEFT, date(2026, 12, 3), False),
            ("x2", A.REASON_LEFT_WITH_DEBT, date(2026, 11, 20), False),
            ("x3", A.REASON_LEFT, date(2026, 12, 4), True),
        ):
            u = make(who, C.ROLE_PUBLIC_STUDENT)
            rc = RoleChange.objects.create(user=u, from_role="student", to_role="public_student", reason=why, source="sync",
                                           reverted_at=timezone.now() if reverted else None)
            RoleChange.objects.filter(pk=rc.pk).update(created_at=aware(day))

        day1 = AttendanceSession.objects.create(classroom=self.c1, date=date(2026, 12, 8))
        day2 = AttendanceSession.objects.create(classroom=self.c2, date=date(2026, 12, 8))
        old = AttendanceSession.objects.create(classroom=self.c1, date=date(2026, 11, 20))
        for session, who, status in (
            (day1, "s1", R.STATUS_PRESENT), (day1, "s2", R.STATUS_LATE), (day1, "s3", R.STATUS_ABSENT),
            (day1, "s8", R.STATUS_ABSENT), (day1, "s5", R.STATUS_EXCUSED),
            (day2, "s6", R.STATUS_PRESENT), (day2, "s4", R.STATUS_PRESENT),
            (old, "s1", R.STATUS_ABSENT),
        ):
            R.objects.create(session=session, student=s[who], status=status)

        # Money.
        a1, a2, a3 = (Account.objects.create(name=n, user=s[u]) for n, u in (("S1", "s1"), ("S2", "s2"), ("S3", "s3")))
        seat1 = Seat.objects.create(account=a1, classroom=self.c1, group_name="Junior G1", price=500_000, state=SeatState.ACTIVE)
        post = ledger.post
        post(a1, EntryKind.PAYMENT, 500_000, date(2026, 12, 2), "p1", seat=seat1, method="Naqd pul")  # a first payment
        post(a2, EntryKind.PAYMENT, 300_000, date(2026, 11, 10), "p2", method="Naqd pul")  # first, last month
        post(a2, EntryKind.PAYMENT, 200_000, date(2026, 12, 5), "p3", method="Plastik karta")
        post(a2, EntryKind.REFUND, -50_000, date(2026, 12, 6), "r1", method="Plastik karta")
        ledger.void(post(a2, EntryKind.PAYMENT, 999_000, date(2026, 12, 3), "p4", method="Naqd pul"), "typed twice")
        post(a3, EntryKind.PAYMENT, 100_000, date(2026, 12, 4), "p5", method="Naqd pul")  # paid in lc-up before
        PastPayment.objects.create(lcup_payment_id=1, lcup_student_id=3, account=a3, kind=EntryKind.PAYMENT, amount=400_000,
                                   day=date(2026, 5, 1), method="Naqd pul")
        PastPayment.objects.create(lcup_payment_id=2, lcup_student_id=9, kind=EntryKind.PAYMENT, amount=150_000,
                                   day=date(2026, 12, 1), method="Naqd pul", classroom=self.c2)
        rid = uuid.uuid4
        ExtraIncome.objects.create(request_id=rid(), day=date(2026, 12, 3), amount=70_000, method="Naqd pul")
        ExtraIncome.objects.create(request_id=rid(), day=date(2026, 11, 3), amount=30_000, method="Naqd pul")
        rent = ExpenseCategory.objects.get_or_create(name="Rent")[0]
        for amount, voided in ((1_000_000, None), (5_000, timezone.now())):
            Expense.objects.create(request_id=rid(), day=date(2026, 12, 5), amount=amount, category=rent, method="Bank hisobi",
                                   reason="rent", voided_at=voided)
        SalaryPayment.objects.create(request_id=rid(), staff_name="T1", day=date(2026, 12, 9), amount=600_000, method="Naqd pul")
        SalaryPayment.objects.create(request_id=rid(), staff_name="T1", day=date(2026, 11, 9), amount=400_000, method="Naqd pul")

        for i, balance in enumerate((-100_000, -250_000, 40_000)):
            LcupStudentLink.objects.create(lcup_student_id=100 + i, name=f"L{i}", balance=Decimal(balance))
        LcupStudentLink.objects.create(lcup_student_id=200, name="Gone", balance=Decimal(-999), deleted_in_lcup=True)

    def month(self, **kw):
        return dashboard(parse_period("month", None, None, today=TODAY), year=2026, show_people=True, show_money=True, **kw)


class PeriodTests(TestCase):
    def test_each_period_runs_to_today_beside_the_whole_one_before(self):
        p = parse_period("today", None, None, today=TODAY)
        self.assertEqual((p.start, p.end, p.prev_start, p.prev_end), (TODAY, TODAY, date(2026, 12, 9), date(2026, 12, 9)))
        p = parse_period("week", None, None, today=TODAY)
        self.assertEqual((p.start, p.prev_start, p.prev_end), (date(2026, 12, 7), date(2026, 11, 30), date(2026, 12, 6)))
        p = parse_period("month", None, None, today=TODAY)
        self.assertEqual((p.start, p.end, p.prev_start, p.prev_end), (date(2026, 12, 1), TODAY, date(2026, 11, 1), date(2026, 11, 30)))
        p = parse_period("range", "2026-11-01", "2026-11-10", today=TODAY)
        self.assertEqual((p.prev_start, p.prev_end), (date(2026, 10, 22), date(2026, 10, 31)))
        p = parse_period("month", None, None, today=date(2026, 1, 15))
        self.assertEqual((p.prev_start, p.prev_end), (date(2025, 12, 1), date(2025, 12, 31)))

    def test_a_wrong_period_is_refused_in_words(self):
        for args in (("range", "2026-12-10", "2026-12-01"), ("range", "x", "2026-12-01"), ("range", "2025-01-01", "2026-12-01"), ("year", None, None)):
            with self.assertRaises(PeriodRefused):
                parse_period(*args, today=TODAY)


class TileTests(Fixture):
    def test_people_tiles(self):
        p = self.month()["people"]
        self.assertEqual(p["active"], {"value": 4, "total": 8})  # s1 s2 s3 s4; not frozen s5, demo s6 s8, seatless s7
        self.assertEqual(p["trial"]["value"], 2)
        self.assertEqual(p["frozen"]["value"], 1)
        self.assertEqual(p["started"], {"value": 1, "prev": 1})  # s1 now, s2 before; s4 only moved
        self.assertEqual(p["left"], {"value": 1, "prev": 1})  # the reverted one is not gone
        self.assertEqual((p["demo_came"]["value"], p["demo_missed"]["value"]), (1, 1))
        self.assertEqual(p["attendance"], {"value": 66.7, "came": 4, "marked": 6})  # excused left out, November not in
        self.assertEqual(p["groups"], {"value": 2, "new": 1, "teachers": 2})

    def test_the_two_kinds_of_frozen_are_counted_apart(self):
        """Owner 2026-12-09: frozen for not paying (the account) and stopped studying (frozen in every group)."""
        stopped, studying_elsewhere, admin_frozen = make("st1"), make("st2"), make("st3")
        for user, room, status in (
            (stopped, self.c1, M.SEAT_FROZEN),
            (studying_elsewhere, self.c1, M.SEAT_FROZEN), (studying_elsewhere, self.c2, M.SEAT_ACTIVE),
            (self.s["s5"], self.c2, M.SEAT_FROZEN),  # frozen for debt and stopped in the other group: not "stopped"
        ):
            M.objects.create(classroom=room, user=user, role=M.ROLE_STUDENT, status=M.STATUS_ACTIVE, seat_status=status)
        User.objects.filter(pk=admin_frozen.pk).update(is_frozen=True, frozen_reason="")
        p = self.month()["people"]
        self.assertEqual((p["frozen"]["value"], p["stopped"]["value"]), (1, 1))

    def test_course_branch_and_teacher_bars(self):
        body = self.month()
        self.assertEqual(body["courses"]["groups"], [{"label": "Junior Math", "value": 1}, {"label": "Senior English", "value": 1}])
        self.assertEqual(body["courses"]["students"], [{"label": "Junior Math", "value": 3}, {"label": "Senior English", "value": 1}])
        self.assertEqual(body["courses"]["revenue"], [{"label": "Junior Math", "value": 500_000}, {"label": "Senior English", "value": 150_000}])
        self.assertEqual(body["branches"]["students"], [{"label": "Master SAT", "value": 3}, {"label": "Filialsiz", "value": 1}])
        self.assertEqual(body["branches"]["revenue"], [{"label": "Master SAT", "value": 500_000}, {"label": "Filialsiz", "value": 150_000}])
        self.assertEqual(body["top_teachers"], [
            {"id": self.t1.pk, "name": "Javohir Mirzayev", "students": 3},
            {"id": self.t2.pk, "name": "Madina Sobirova", "students": 1},
        ])

    def test_money_tiles(self):
        m = self.month()["money"]
        self.assertEqual(m["payments"], {"value": 950_000, "prev": 300_000, "refunded": 50_000})  # the voided 999,000 is not money
        self.assertEqual(m["first_payment"], {"value": 1, "prev": 1})  # S1 now, S2 before; S3 paid in lc-up in May
        self.assertEqual(m["extra_income"], {"value": 70_000, "prev": 30_000})
        self.assertEqual(m["kirim"], {"value": 970_000, "prev": 330_000})  # 950,000 − 50,000 + 70,000
        self.assertEqual(m["expenses"], {"value": 1_000_000, "prev": 0})
        self.assertEqual(m["salaries"], {"value": 600_000, "prev": 400_000})
        self.assertEqual(m["chiqim"], {"value": 1_600_000, "prev": 400_000, "net": 970_000 - 1_600_000})
        self.assertEqual((m["debt"]["value"], m["debtors"]["value"]), (350_000, 2))  # lc-up's balances, not the deleted one

    def test_after_the_cutover_the_debt_is_the_ledgers(self):
        with override_settings(BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False):
            m = self.month()["money"]
        # S1 +500,000, S2 +450,000, S3 +100,000: nobody owes in the ledger.
        self.assertEqual((m["debt"]["value"], m["debtors"]["value"]), (0, 0))

    def test_the_year_of_money(self):
        months = {r["month"]: r for r in self.month()["year"]["months"]}
        self.assertEqual(len(months), 12)
        self.assertEqual(months["2026-12"], {"month": "2026-12", "kirim": 970_000, "salaries": 600_000, "expenses": 1_000_000})
        self.assertEqual(months["2026-11"], {"month": "2026-11", "kirim": 330_000, "salaries": 400_000, "expenses": 0})
        self.assertEqual(months["2026-05"]["kirim"], 400_000)
        self.assertEqual(months["2026-01"]["kirim"], 0)

    def test_switching_the_period(self):
        today = dashboard(parse_period("today", None, None, today=TODAY), year=2026, show_people=True, show_money=True)
        self.assertEqual(today["money"]["payments"]["value"], 0)
        self.assertEqual(today["money"]["salaries"]["prev"], 600_000)  # yesterday, the 9th
        week = dashboard(parse_period("week", None, None, today=TODAY), year=2026, show_people=True, show_money=True)
        self.assertEqual(week["money"]["salaries"]["value"], 600_000)
        self.assertEqual(week["money"]["payments"], {"value": 0, "prev": 950_000, "refunded": 0})  # 30 Nov – 6 Dec
        self.assertEqual(week["people"]["demo_came"]["value"], 1)
        nov = dashboard(parse_period("range", "2026-11-01", "2026-11-30", today=TODAY), year=2026, show_people=True, show_money=True)
        self.assertEqual(nov["money"]["kirim"]["value"], 330_000)
        self.assertEqual(nov["people"]["started"]["value"], 1)
        self.assertEqual(nov["people"]["attendance"], {"value": 0.0, "came": 0, "marked": 1})

    def test_the_queries_do_not_grow_with_the_rows(self):
        period = parse_period("month", None, None, today=TODAY)
        with CaptureQueriesContext(connection) as before:
            dashboard(period, year=2026, show_people=True, show_money=True)
        for i in range(6):  # more students, seats, marks and payments
            u = make(f"more{i}")
            M.objects.create(classroom=self.c2, user=u, role=M.ROLE_STUDENT, seat_start_date=date(2026, 12, 3))
            R.objects.create(session=AttendanceSession.objects.get(classroom=self.c2), student=u, status=R.STATUS_PRESENT)
            acc = Account.objects.create(name=f"M{i}", user=u)
            ledger.post(acc, EntryKind.PAYMENT, 10_000, date(2026, 12, 3), f"m{i}", method="Naqd pul")
            RoleChange.objects.create(user=u, from_role="student", to_role="public_student", reason=A.REASON_LEFT, source="sync")
        with CaptureQueriesContext(connection) as after:
            dashboard(period, year=2026, show_people=True, show_money=True)
        self.assertEqual(len(after), len(before))
        self.assertLessEqual(len(before), 40)


class ApiTests(Fixture):
    # The default test host: /api/reports/ is not yet on the admin host's allow-list (access/host_guard.py, shared; the
    # report names the one line it needs).
    def get(self, user, **params):
        api = APIClient()
        api.force_authenticate(user)
        with mock.patch("django.utils.timezone.localdate", return_value=TODAY):
            return api.get(URL, params)

    def test_an_admin_sees_both_halves(self):
        r = self.get(self.boss, period="month")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["period"]["from"], "2026-12-01")
        self.assertEqual(r.data["people"]["active"]["value"], 4)
        self.assertEqual(r.data["money"]["kirim"]["value"], 970_000)
        self.assertEqual(r.data["year"]["year"], 2026)

    def test_a_desk_admin_without_reports_gets_no_money(self):
        deny(self.boss, C.PERM_VIEW_REPORTS)
        r = self.get(self.boss, period="week")
        self.assertEqual(r.status_code, 200)
        self.assertIsNone(r.data["money"])
        self.assertNotIn("year", r.data)
        self.assertNotIn("revenue", r.data["courses"])
        self.assertNotIn("revenue", r.data["branches"])
        self.assertEqual(r.data["people"]["groups"]["value"], 2)

    def test_reports_without_people_gets_no_people(self):
        deny(self.boss, C.PERM_VIEW_PEOPLE)
        r = self.get(self.boss)
        self.assertEqual(r.status_code, 200)
        self.assertIsNone(r.data["people"])
        self.assertNotIn("top_teachers", r.data)
        self.assertNotIn("students", r.data["courses"])
        self.assertEqual(r.data["money"]["debtors"]["value"], 2)

    def test_a_teacher_and_a_student_are_refused(self):
        self.assertEqual(self.get(self.t1).status_code, 403)
        self.assertEqual(self.get(self.s["s1"]).status_code, 403)

    def test_a_wrong_range_is_a_400_in_words(self):
        r = self.get(self.boss, period="range", **{"from": "2026-12-09", "to": "2026-12-01"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("Boshlanish", r.data["detail"])
        r = self.get(self.boss, period="range", **{"from": "2026-12-01", "to": "2026-12-09"})
        self.assertEqual(r.data["period"]["prev_from"], "2026-11-22")

    def test_the_year_switch(self):
        r = self.get(self.boss, year="2025")
        self.assertEqual(r.data["year"]["months"][0]["month"], "2025-01")
        self.assertEqual(self.get(self.boss, year="nonsense").data["year"]["year"], 2026)

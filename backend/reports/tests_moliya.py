"""lc-up's money reports and the monthly plan (``reports.moliya``), through the API the console calls."""

import uuid
from datetime import date
from unittest import mock

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from billing import ledger
from billing.models import (
    Account,
    EntryKind,
    Expense,
    ExpenseCategory,
    ExtraIncome,
    FixedExpense,
    PastPayment,
    Product,
    ProductType,
    SalaryPayment,
    Seat,
    SeatDiscount,
    SeatState,
)
from classes.models import Classroom
from lcup.models import LcupGroupLink
from reports import moliya as M
from reports.models import MonthlyPlan, PlanKind

User = get_user_model()
# The apex: the admin host refuses /api/reports/ until ``access.host_guard`` lets it through (a shared file; see the report).
HOST = "testserver"
TODAY = date(2026, 12, 10)
CASH = "Naqd pul"


class Fixture(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(None, password=None, username="owner", role="super_admin", first_name="Owner")
        self.accountant = User.objects.create_user(None, password=None, username="acc", role="accountant", first_name="Dilnoza")
        self.desk = User.objects.create_user(None, password=None, username="desk", role="admin", first_name="Desk")
        self.teacher = User.objects.create_user(
            None, password=None, username="t", role="teacher", subject="math", first_name="Ali", last_name="Valiyev"
        )
        patcher = mock.patch("reports.views_moliya.timezone.localdate", return_value=TODAY)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.category = ExpenseCategory.objects.create(name="Ijara")
        self.account = Account.objects.create(name="Hamidova Madina")
        self.n = 0

    def api(self, user=None):
        client = APIClient()
        client.force_authenticate(user or self.accountant)
        return client

    def get(self, url, user=None, **params):
        return self.api(user).get(f"/api/reports/moliya/{url}", params, HTTP_HOST=HOST)

    def put(self, body, user=None):
        return self.api(user).put("/api/reports/moliya/reja/", body, format="json", HTTP_HOST=HOST)

    def key(self) -> str:
        self.n += 1
        return f"k{self.n}"

    def pay(self, amount, day, seat=None, kind=EntryKind.PAYMENT, account=None):
        return ledger.post(account or self.account, kind, amount, day, self.key(), seat=seat, method=CASH)

    def expense(self, amount, day, category=None, source="kassa", voided=False, fixed=None):
        return Expense.objects.create(
            day=day, amount=amount, category=category or self.category, method=CASH, source=source, reason="x",
            request_id=uuid.uuid4(), voided_at=timezone.now() if voided else None, fixed=fixed,
        )

    def salary(self, amount, day):
        return SalaryPayment.objects.create(staff_name="X", day=day, amount=amount, method=CASH, request_id=uuid.uuid4())

    def income(self, amount, day, product=None, voided=False):
        return ExtraIncome.objects.create(
            day=day, amount=amount, method=CASH, product=product, request_id=uuid.uuid4(),
            voided_at=timezone.now() if voided else None,
        )

    def room(self, name, level="", subject=Classroom.SUBJECT_MATH, active=True):
        return Classroom.objects.create(
            name=name, level=level, subject=subject, lesson_days="ODD", teacher=self.teacher, created_by=self.owner, is_active=active
        )

    def seat(self, room=None, account=None, state=SeatState.ACTIVE, price=500_000, lcup_group_id=None):
        return Seat.objects.create(
            account=account or Account.objects.create(name=f"S{self.key()}"), group_name=room.name if room else "G",
            classroom=room, price=price, state=state, lcup_group_id=lcup_group_id,
        )


class PermissionTests(Fixture):
    URLS = ("pul-oqimi/", "xarajatlar/", "daromadlar/", "chegirmalar/", "kurslar/", "reja/")

    def test_every_report_needs_view_reports(self):
        for url in self.URLS:
            self.assertEqual(self.get(url, self.teacher).status_code, 403, url)
            self.assertEqual(self.get(url, self.desk).status_code, 200, url)
            self.assertEqual(self.get(url, self.owner).status_code, 200, url)
            self.assertEqual(self.get(url, self.accountant).status_code, 200, url)

    def test_anonymous_is_refused(self):
        response = APIClient().get("/api/reports/moliya/pul-oqimi/", HTTP_HOST=HOST)
        self.assertIn(response.status_code, (401, 403))

    def test_writing_the_plan_needs_manage_expenses_too(self):
        body = {"month": "2026-12", "kirim": 1_000}
        self.assertEqual(self.put(body, self.desk).status_code, 403)  # reads reports, keeps no expenses
        self.assertEqual(self.put(body, self.teacher).status_code, 403)
        self.assertFalse(MonthlyPlan.objects.exists())
        self.assertEqual(self.put(body, self.accountant).status_code, 200)
        self.assertEqual(self.put(body, self.owner).status_code, 200)
        self.assertFalse(self.get("reja/", self.desk).json()["can_edit"])
        self.assertTrue(self.get("reja/", self.accountant).json()["can_edit"])


class CashFlowTests(Fixture):
    def test_each_month_fact_beside_plan(self):
        self.pay(500_000, date(2026, 11, 3))
        self.pay(-50_000, date(2026, 11, 4), kind=EntryKind.REFUND)
        ledger.void(self.pay(999, date(2026, 11, 5)), "typo")
        ledger.post(self.account, EntryKind.CHARGE, -500_000, date(2026, 11, 1), "c1")  # a charge is not money
        PastPayment.objects.create(lcup_payment_id=1, lcup_student_id=1, kind=EntryKind.PAYMENT, amount=40_000, day=date(2026, 11, 1))
        self.income(120_000, date(2026, 11, 6))
        self.income(7, date(2026, 11, 6), voided=True)
        self.expense(200_000, date(2026, 11, 7))
        self.expense(3, date(2026, 11, 7), voided=True)
        self.salary(100_000, date(2026, 11, 8))
        self.pay(10_000, date(2026, 12, 2))
        MonthlyPlan.objects.create(month="2026-11", kind=PlanKind.INCOME, amount=1_000_000)
        MonthlyPlan.objects.create(month="2026-11", kind=PlanKind.EXPENSE, amount=250_000)
        body = self.get("pul-oqimi/").json()
        self.assertEqual((body["from"], body["to"]), ("2026-07", "2026-12"))  # the last six months
        self.assertEqual([r["month"] for r in body["rows"]], ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"])
        nov = body["rows"][4]
        self.assertEqual((nov["payments"], nov["income"], nov["kirim"]), (490_000, 120_000, 610_000))
        self.assertEqual((nov["expenses"], nov["salaries"], nov["chiqim"]), (200_000, 100_000, 300_000))
        self.assertEqual((nov["kirim_plan"], nov["kirim_diff"], nov["chiqim_plan"], nov["chiqim_diff"]), (1_000_000, -390_000, 250_000, 50_000))
        self.assertEqual((nov["net"], nov["net_plan"]), (310_000, 750_000))
        dec = body["rows"][5]
        self.assertEqual((dec["kirim"], dec["kirim_plan"], dec["kirim_diff"]), (10_000, None, None))
        self.assertEqual((body["total"]["kirim"], body["total"]["kirim_plan"], body["total"]["chiqim"]), (620_000, 1_000_000, 300_000))
        self.assertEqual(body["kirim_done"], 61.0)

    def test_range_is_checked_and_bounded(self):
        self.assertEqual(self.get("pul-oqimi/", **{"from": "2026-01", "to": "2026-03"}).json()["rows"][0]["month"], "2026-01")
        self.assertEqual(self.get("pul-oqimi/", **{"from": "2026-13"}).status_code, 400)
        self.assertEqual(self.get("pul-oqimi/", **{"from": "2026-05", "to": "2026-04"}).status_code, 400)
        self.assertEqual(self.get("pul-oqimi/", **{"from": "2020-01", "to": "2026-04"}).status_code, 400)

    def test_queries_do_not_grow_with_rows_or_months(self):
        for day in range(1, 20):
            self.pay(1_000, date(2026, 11, day))
            self.expense(1_000, date(2026, 10, day))
        client = self.api()
        with CaptureQueriesContext(connection) as small:
            client.get("/api/reports/moliya/pul-oqimi/", {"from": "2026-10", "to": "2026-11"}, HTTP_HOST=HOST)
        with CaptureQueriesContext(connection) as big:
            client.get("/api/reports/moliya/pul-oqimi/", {"from": "2025-01", "to": "2026-12"}, HTTP_HOST=HOST)
        self.assertEqual(len(small), len(big))


class ExpenseAnalysisTests(Fixture):
    def test_by_category_month_and_kind_with_filters(self):
        rent, food = self.category, ExpenseCategory.objects.create(name="Oziq-ovqat")
        fixed = FixedExpense.objects.create(name="Ijara", category=rent, amount=600_000)
        self.expense(600_000, date(2026, 12, 1), fixed=fixed)
        self.expense(300_000, date(2026, 11, 5), category=food)
        self.expense(100_000, date(2026, 12, 3), category=food, source="hisob")
        self.expense(9, date(2026, 12, 3), voided=True)
        self.expense(1_000_000, date(2025, 12, 3))  # outside the six months
        body = self.get("xarajatlar/").json()
        self.assertEqual((body["from"], body["to"]), ("2026-07-01", "2026-12-31"))
        self.assertEqual((body["total"], body["count"], body["fixed"], body["variable"]), (1_000_000, 3, 600_000, 400_000))
        self.assertEqual((body["fixed_share"], body["variable_share"]), (60.0, 40.0))
        self.assertEqual(body["by_source"], {"kassa": 900_000, "hisob": 100_000})
        self.assertEqual([(c["name"], c["total"], c["count"], c["share"]) for c in body["by_category"]], [("Ijara", 600_000, 1, 60.0), ("Oziq-ovqat", 400_000, 2, 40.0)])
        self.assertEqual(body["by_category"][1]["by_month"], [0, 0, 0, 0, 300_000, 100_000])
        self.assertEqual([m["total"] for m in body["by_month"]], [0, 0, 0, 0, 300_000, 700_000])
        self.assertEqual(len(body["categories"]), 2)

        december = self.get("xarajatlar/", **{"from": "2026-12-01", "to": "2026-12-31"}).json()
        self.assertEqual((december["total"], december["previous"], december["change"]), (700_000, 300_000, 133.3))
        self.assertEqual(self.get("xarajatlar/", category=food.pk).json()["total"], 400_000)
        self.assertEqual(self.get("xarajatlar/", source="hisob").json()["total"], 100_000)

    def test_bad_filters_are_refused(self):
        self.assertEqual(self.get("xarajatlar/", source="bank").status_code, 400)
        self.assertEqual(self.get("xarajatlar/", **{"from": "2026-02-30"}).status_code, 400)
        self.assertEqual(self.get("xarajatlar/", **{"from": "2024-01-01", "to": "2026-01-01"}).status_code, 400)

    def test_queries_do_not_grow_with_rows(self):
        other = ExpenseCategory.objects.create(name="B")
        self.expense(1, date(2026, 12, 1))
        with CaptureQueriesContext(connection) as small:
            self.get("xarajatlar/")
        for day in range(1, 25):
            self.expense(1_000, date(2026, 11, day), category=other if day % 2 else self.category)
        with CaptureQueriesContext(connection) as big:
            self.get("xarajatlar/")
        self.assertEqual(len(small), len(big))


class IncomeAnalysisTests(Fixture):
    def test_by_product_type_and_month(self):
        books = ProductType.objects.create(name="Kitoblar")
        kitob = Product.objects.create(type=books, name="Kitob", price=120_000)
        daftar = Product.objects.create(type=books, name="Daftar", price=10_000)
        self.income(120_000, date(2026, 12, 2), kitob)
        self.income(120_000, date(2026, 12, 3), kitob)
        self.income(10_000, date(2026, 12, 3), daftar)
        self.income(50_000, date(2026, 12, 4))
        self.income(9, date(2026, 12, 4), kitob, voided=True)
        self.income(100_000, date(2026, 11, 4), kitob)
        body = self.get("daromadlar/").json()
        self.assertEqual((body["from"], body["to"]), ("2026-12-01", "2026-12-31"))  # this month, as lc-up opens it
        self.assertEqual((body["total"], body["count"], body["average"]), (300_000, 4, 75_000))
        self.assertEqual((body["previous"], body["change"]), (100_000, 200.0))
        self.assertEqual([(p["name"], p["total"], p["count"]) for p in body["by_product"]], [("Kitob", 240_000, 2), ("Mahsulotsiz", 50_000, 1), ("Daftar", 10_000, 1)])
        self.assertEqual([(t["name"], t["total"], t["share"]) for t in body["by_type"]], [("Kitoblar", 250_000, 83.3), ("Mahsulotsiz", 50_000, 16.7)])
        self.assertEqual(self.get("daromadlar/", type=books.pk).json()["total"], 250_000)
        two = self.get("daromadlar/", **{"from": "2026-11-01", "to": "2026-12-31"}).json()
        self.assertEqual(two["by_month"], [{"month": "2026-11", "total": 100_000}, {"month": "2026-12", "total": 300_000}])


class DiscountReportTests(Fixture):
    def discount(self, seat, starts, ends, amount=None, percent=None, reason="", teacher_share=False, cancelled=False):
        return SeatDiscount.objects.create(
            seat=seat, amount=amount, percent=percent, reason=reason, teacher_share=teacher_share, starts=starts, ends=ends,
            request_id=uuid.uuid4(), cancelled_at=timezone.now() if cancelled else None,
        )

    def test_the_month_s_discounts_their_reasons_and_weight(self):
        room = self.room("Foundation G14", level="foundation")
        a = self.seat(room, account=self.account, price=500_000)
        b = self.seat(room, price=400_000)
        self.discount(a, date(2026, 12, 1), date(2026, 12, 31), amount=100_000, reason="Aka-uka", teacher_share=True)
        self.discount(b, date(2026, 10, 1), date(2027, 1, 31), percent=25, reason="")
        self.discount(b, date(2026, 4, 1), date(2026, 12, 31), amount=50_000, cancelled=True)
        self.discount(a, date(2027, 1, 1), date(2027, 1, 31), amount=1)  # next month only
        self.pay(900_000, date(2026, 12, 2))
        body = self.get("chegirmalar/").json()
        self.assertEqual(body["month"], "2026-12")
        self.assertEqual((body["total"], body["students"], body["live"], body["cancelled"]), (200_000, 2, 2, 1))
        self.assertEqual((body["teacher_share"], body["teacher_share_count"]), (100_000, 1))
        self.assertEqual((body["revenue"], body["gross"], body["ratio"]), (900_000, 1_100_000, 18.2))
        self.assertEqual([(r["reason"], r["total"]) for r in body["by_reason"]], [("Aka-uka", 100_000), ("Sabab ko'rsatilmagan", 100_000)])
        self.assertEqual([m["total"] for m in body["by_month"]], [0, 0, 0, 100_000, 100_000, 200_000])
        self.assertEqual((body["previous"], body["change"]), (100_000, 100.0))
        self.assertEqual(len(body["rows"]), 3)
        first = next(r for r in body["rows"] if r["student"] == "Hamidova Madina")
        self.assertEqual((first["group"], first["level"], first["amount"], first["percent"], first["state_label"]), ("Foundation G14", "foundation", 100_000, 20.0, "Amalda"))
        self.assertTrue(first["teacher_share"])
        self.assertEqual(len(self.get("chegirmalar/", status="active").json()["rows"]), 2)
        cancelled = self.get("chegirmalar/", status="cancelled").json()["rows"]
        self.assertEqual([(r["state_label"], r["cancelled"]) for r in cancelled], [("Bekor qilingan", True)])
        self.assertEqual(self.get("chegirmalar/", status="x").status_code, 400)
        self.assertEqual(self.get("chegirmalar/", month="2026-1").status_code, 400)

    def test_queries_do_not_grow_with_discounts(self):
        room = self.room("Junior G1", level="junior")
        self.discount(self.seat(room), date(2026, 12, 1), date(2026, 12, 31), amount=10)
        with CaptureQueriesContext(connection) as small:
            self.get("chegirmalar/")
        for _ in range(15):
            self.discount(self.seat(room), date(2026, 9, 1), date(2026, 12, 31), percent=10)
        with CaptureQueriesContext(connection) as big:
            self.get("chegirmalar/")
        self.assertEqual(len(small), len(big))


class CourseRevenueTests(Fixture):
    def test_course_of_names_the_course_as_the_console_does(self):
        self.assertEqual(M.course_of("junior", "G1", "MATH"), "Junior Math")
        self.assertEqual(M.course_of("", "Middle G7 | Math", "ENGLISH"), "Middle English")
        self.assertEqual(M.course_of("", "G7", "MATH"), "Boshqa")

    def test_the_month_s_payments_by_course_beside_its_plan(self):
        jm1, jm2 = self.room("Junior G1", "junior"), self.room("Junior G2", "junior")
        me = self.room("Middle E1", "middle", subject=Classroom.SUBJECT_ENGLISH)
        self.room("Senior Closed", "senior", active=False)
        s1 = self.seat(jm1, account=self.account)
        self.seat(jm1)
        self.seat(jm2)
        self.seat(jm2, state=SeatState.TRIAL)  # a demo seat is no student
        self.seat(jm2, state=SeatState.FROZEN)
        s_me = self.seat(me)
        self.pay(300_000, date(2026, 12, 2), seat=s1)
        self.pay(-20_000, date(2026, 12, 3), seat=s1, kind=EntryKind.REFUND)
        self.pay(200_000, date(2026, 12, 2), seat=s_me, account=s_me.account)
        # lc-up's group, paired with a class: the seat has no class of its own yet.
        loose_seat = self.seat(None, lcup_group_id=77)
        LcupGroupLink.objects.create(lcup_group_id=77, name="Junior G2", classroom=jm2, snapshot={})
        self.pay(100_000, date(2026, 12, 4), seat=loose_seat, account=loose_seat.account)
        PastPayment.objects.create(lcup_payment_id=5, lcup_student_id=5, kind=EntryKind.PAYMENT, amount=60_000, day=date(2026, 12, 1), classroom=me)
        self.pay(40_000, date(2026, 12, 5))  # no group
        self.pay(500_000, date(2026, 11, 5), seat=s1)
        MonthlyPlan.objects.create(month="2026-12", kind=PlanKind.COURSE, course="Junior Math", amount=500_000)
        MonthlyPlan.objects.create(month="2026-12", kind=PlanKind.COURSE, course="Senior English", amount=100_000)
        body = self.get("kurslar/").json()
        rows = {r["course"]: r for r in body["rows"]}
        self.assertEqual(list(rows), ["Junior Math", "Middle English", "Senior English", "Guruhga bog'lanmagan"])
        jm = rows["Junior Math"]
        self.assertEqual((jm["groups"], jm["students"], jm["revenue"], jm["average"], jm["plan"], jm["diff"]), (2, 3, 380_000, 126_667, 500_000, -120_000))
        self.assertEqual((rows["Middle English"]["revenue"], rows["Middle English"]["students"]), (260_000, 1))
        self.assertEqual((rows["Senior English"]["revenue"], rows["Senior English"]["plan"]), (0, 100_000))
        self.assertEqual(rows["Guruhga bog'lanmagan"]["revenue"], 40_000)
        self.assertEqual((body["total"], body["students"], body["groups"], body["courses"]), (680_000, 4, 3, 2))
        self.assertEqual((body["plan"], body["diff"], body["previous"]), (600_000, 80_000, 500_000))
        self.assertEqual(jm["share"], 55.9)
        self.assertEqual([m["month"] for m in body["by_month"]][-1], "2026-12")
        self.assertEqual(body["by_month"][-2]["total"], 500_000)

    def test_queries_do_not_grow_with_groups_or_payments(self):
        room = self.room("Junior G1", "junior")
        self.pay(1, date(2026, 12, 1), seat=self.seat(room))
        with CaptureQueriesContext(connection) as small:
            self.get("kurslar/")
        for i in range(8):
            r = self.room(f"Middle G{i}", "middle")
            seat = self.seat(r)
            self.pay(1_000, date(2026, 12, 2), seat=seat, account=seat.account)
        with CaptureQueriesContext(connection) as big:
            self.get("kurslar/")
        self.assertEqual(len(small), len(big))


class PlanTests(Fixture):
    def test_upsert_is_idempotent_and_null_removes(self):
        self.room("Junior G1", "junior")
        body = {"month": "2026-12", "kirim": 5_000_000, "chiqim": 3_000_000, "courses": [{"course": "Junior Math", "amount": 2_000_000}]}
        first = self.put(body)
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(self.put(body).status_code, 200)
        self.assertEqual(MonthlyPlan.objects.count(), 3)
        plan = self.get("reja/", month="2026-12").json()
        self.assertEqual((plan["kirim"], plan["chiqim"]), (5_000_000, 3_000_000))
        self.assertEqual(plan["courses"], [{"course": "Junior Math", "amount": 2_000_000}])
        self.assertEqual(plan["known_courses"], ["Junior Math"])
        self.assertEqual(plan["updated_by"], "Dilnoza")
        # One left out stays; a null one goes.
        changed = self.put({"month": "2026-12", "chiqim": None, "courses": [{"course": "Junior Math", "amount": 2_500_000}]}).json()
        self.assertEqual((changed["kirim"], changed["chiqim"], changed["courses"][0]["amount"]), (5_000_000, None, 2_500_000))
        self.assertEqual(MonthlyPlan.objects.count(), 2)
        self.assertEqual(self.get("reja/", month="2026-11").json()["kirim"], None)

    def test_bad_plans_are_refused_and_write_nothing(self):
        for body in (
            {"kirim": 1},
            {"month": "2026-13", "kirim": 1},
            {"month": "2026-12", "kirim": -1},
            {"month": "2026-12", "kirim": "1000"},
            {"month": "2026-12", "kirim": 1, "courses": [{"course": "", "amount": 1}]},
            {"month": "2026-12", "kirim": 1, "courses": [{"course": "A", "amount": 1}, {"course": "a", "amount": 2}]},
            {"month": "2026-12", "courses": "x"},
        ):
            self.assertEqual(self.put(body).status_code, 400, body)
        self.assertFalse(MonthlyPlan.objects.exists())

"""lc-up's salaries, product types and discounts brought over from files made from its pages (plan moliya/PLAN.md)."""

import json
import os
import tempfile
from datetime import date
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import TestCase

from billing.models import ProductType, SalaryPayment, SeatDiscount
from billing.moliya_import import (
    CANCELLED_IN_LCUP,
    fill_seat_ids,
    import_lcup_discounts,
    import_lcup_product_types,
    import_lcup_salaries,
)
from billing.tests_ledger import make_seat

User = get_user_model()
TODAY = date(2026, 12, 2)


def salary_rows():
    row = {"staff_name": "Ali  Valiyev", "day": "2026-10-31", "amount": 6_260_000, "method": "Naqd pul", "source": "kassa",
           "created_by_name": "Kirituvchi", "note": ""}
    return [
        row,
        {**row, "staff_name": "Ikki Nomdosh", "amount": 1_000_000, "method": "Plastik karta"},
        {**row, "staff_name": "Faqat Lcup", "day": "2026-02-28", "amount": 500_000},
        dict(row),  # the same as the first: a second payment, not a repeat
    ]


def salaries(**extra):
    return {"expected": {"count": 4, "total": 14_020_000}, "rows": salary_rows(), **extra}


class SalaryImportTests(TestCase):
    def setUp(self):
        self.ali = User.objects.create_user(None, password=None, username="ali", role="teacher", subject="math",
                                            first_name="Ali", last_name="Valiyev")
        for n in (1, 2):  # two staff accounts share a name: neither is picked
            User.objects.create_user(None, password=None, username=f"twin{n}", role="admin", first_name="Ikki", last_name="Nomdosh")
        User.objects.create_user(None, password=None, username="pupil", role="student", first_name="Faqat", last_name="Lcup")

    def run_import(self, data=None, *, apply=True):
        return import_lcup_salaries(data or salaries(), apply=apply, today=TODAY)

    def test_a_dry_run_reports_and_writes_nothing(self):
        report = self.run_import(apply=False)
        self.assertEqual((report["applied"], report["rows_new"], report["total_new"]), (False, 4, 14_020_000))
        self.assertEqual((report["names"], report["names_matched_to_staff"], report["names_left_unmatched"]), (3, 1, 2))
        self.assertEqual(report["by_month"], {"2026-02": 500_000, "2026-10": 13_520_000})
        self.assertFalse(SalaryPayment.objects.exists())

    def test_applied_once_matched_only_on_one_exact_staff_name(self):
        report = self.run_import()
        self.assertEqual((report["rows_new"], report["rows_matched_to_staff"]), (4, 2))
        self.assertEqual(SalaryPayment.objects.filter(staff=self.ali).count(), 2)
        self.assertFalse(SalaryPayment.objects.filter(staff_name="Ikki Nomdosh", staff__isnull=False).exists())
        self.assertFalse(SalaryPayment.objects.filter(staff_name="Faqat Lcup", staff__isnull=False).exists())  # a student
        row = SalaryPayment.objects.get(staff_name="Faqat Lcup")
        self.assertEqual((row.source, row.created_by_name, row.created_by_id), ("kassa", "Kirituvchi", None))
        again = self.run_import()
        self.assertEqual((again["rows_new"], again["rows_already_here"]), (0, 4))
        self.assertEqual(SalaryPayment.objects.count(), 4)

    def test_a_later_pull_adds_only_the_new_rows(self):
        self.run_import()
        data = salaries()
        data["rows"].append({**salary_rows()[0], "day": "2026-11-30"})
        data["expected"] = {"count": 5, "total": 20_280_000}
        self.assertEqual(self.run_import(data)["rows_new"], 1)

    def test_a_bad_row_refuses_the_whole_file(self):
        for broken, words in [
            ({"amount": "6,260,000"}, "amount"), ({"day": "Oct 31, 2026"}, "not a date"), ({"day": "2026-12-03"}, "future"),
            ({"method": "cash"}, "method"), ({"source": "safe"}, "source"), ({"staff_name": " "}, "staff name"),
        ]:
            data = salaries()
            data["rows"][1] = {**data["rows"][1], **broken}
            with self.assertRaisesMessage(ValueError, words):
                self.run_import(data)
        self.assertFalse(SalaryPayment.objects.exists())

    def test_the_expected_count_and_total_must_match(self):
        with self.assertRaisesMessage(ValueError, "expected 4 rows, 1 so'm"):
            self.run_import(salaries(expected={"count": 4, "total": 1}))
        with self.assertRaisesMessage(ValueError, "no expected"):
            self.run_import(salaries(expected=None))
        self.assertFalse(SalaryPayment.objects.exists())

    def test_the_command_is_a_dry_run_unless_told(self):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
            json.dump(salaries(), handle)
        self.addCleanup(os.unlink, handle.name)
        out = StringIO()
        call_command("billing_import_lcup_salaries", handle.name, stdout=out)
        self.assertEqual(json.loads(out.getvalue())["rows_new"], 4)
        self.assertFalse(SalaryPayment.objects.exists())
        call_command("billing_import_lcup_salaries", handle.name, "--apply", stdout=StringIO())
        self.assertEqual(SalaryPayment.objects.count(), 4)
        with self.assertRaises(CommandError):
            call_command("billing_import_lcup_salaries", "/nonexistent.json", stdout=StringIO())


class ProductTypeImportTests(TestCase):
    NAMES = ["Junior english", "Middle english", "Foundation math", "Junior math", "Middle math"]

    def data(self, names=None, count=None):
        names = names or self.NAMES
        return {"expected": {"count": count if count is not None else len(names)}, "rows": [{"name": n} for n in names]}

    def test_dry_run_apply_and_rerun(self):
        ProductType.objects.create(name="junior ENGLISH")
        self.assertEqual(import_lcup_product_types(self.data(), apply=False), {"applied": False, "rows_in_file": 5, "created": 4, "already_here": 1})
        self.assertEqual(ProductType.objects.count(), 1)
        self.assertEqual(import_lcup_product_types(self.data(), apply=True)["created"], 4)
        self.assertEqual(import_lcup_product_types(self.data(), apply=True)["created"], 0)
        self.assertEqual(ProductType.objects.count(), 5)

    def test_refusals(self):
        with self.assertRaisesMessage(ValueError, "expected 6 rows"):
            import_lcup_product_types(self.data(count=6), apply=True)
        with self.assertRaisesMessage(ValueError, "twice"):
            import_lcup_product_types(self.data(["A", "a"]), apply=True)
        with self.assertRaisesMessage(ValueError, "row 2"):
            import_lcup_product_types(self.data(["A", " "]), apply=True)
        self.assertFalse(ProductType.objects.exists())


class DiscountImportTests(TestCase):
    def setUp(self):
        self.one = make_seat(name="Junior G1", group=1)
        self.two = make_seat(name="Middle G2", group=2)
        self.one.account.name = "Aziz Karimov"
        self.one.account.save()

    def rows(self):
        row = {"seat_id": self.one.pk, "student_name": "Aziz Karimov", "group_name": "Junior G1", "amount": 100_000,
               "reason": "Aka-uka", "teacher_share": True, "starts": "2026-12-01", "ends": "2026-12-31", "cancelled": False}
        return [
            row,
            {**row, "seat_id": self.two.pk},
            {**row, "amount": 50_000, "starts": "2026-04-01", "cancelled": True},
            {**row, "amount": None, "percent": 10, "seat_id": self.two.pk, "cancelled": True},
        ]

    def data(self, **extra):
        return {"expected": {"count": 4, "total": 250_000}, "rows": self.rows(), **extra}

    def test_dry_run_apply_and_rerun(self):
        report = import_lcup_discounts(self.data(), apply=False, today=TODAY)
        self.assertEqual((report["rows_new"], report["new_cancelled"], report["total_new"]), (4, 2, 250_000))
        self.assertFalse(SeatDiscount.objects.exists())
        import_lcup_discounts(self.data(), apply=True, today=TODAY)
        self.assertEqual(SeatDiscount.objects.filter(cancelled_at__isnull=True).count(), 2)
        self.assertEqual(SeatDiscount.objects.filter(cancel_reason=CANCELLED_IN_LCUP).count(), 2)
        again = import_lcup_discounts(self.data(), apply=True, today=TODAY)
        self.assertEqual((again["rows_new"], again["rows_already_here"], again["cancelled_now"]), (0, 4, 0))

    def test_one_cancelled_in_lcup_since_is_cancelled_here(self):
        import_lcup_discounts(self.data(), apply=True, today=TODAY)
        data = self.data()
        data["rows"][0]["cancelled"] = True
        self.assertEqual(import_lcup_discounts(data, apply=True, today=TODAY)["cancelled_now"], 1)
        self.assertEqual(SeatDiscount.objects.filter(cancelled_at__isnull=True).count(), 1)

    def test_a_row_without_a_seat_or_with_an_unknown_one_refuses_the_file(self):
        data = self.data()
        data["rows"][1]["seat_id"] = None
        with self.assertRaisesMessage(ValueError, "row 2: no seat id"):
            import_lcup_discounts(data, apply=True, today=TODAY)
        data["rows"][1]["seat_id"] = 99_999
        with self.assertRaisesMessage(ValueError, "no seat with id 99999"):
            import_lcup_discounts(data, apply=True, today=TODAY)
        data = self.data()
        data["rows"][2]["ends"] = "2026-03-01"
        with self.assertRaisesMessage(ValueError, "ends before"):
            import_lcup_discounts(data, apply=True, today=TODAY)
        with self.assertRaisesMessage(ValueError, "expected 4 rows, 1 so'm"):
            import_lcup_discounts(self.data(expected={"count": 4, "total": 1}), apply=True, today=TODAY)
        self.assertFalse(SeatDiscount.objects.exists())

    def test_seat_ids_are_filled_only_on_one_exact_match(self):
        twin = make_seat(name="Junior G1", group=3)  # two students called "A student" in groups called "Junior G1"
        make_seat(name="Junior G1", group=4)
        rows = [
            {"seat_id": None, "student_name": " aziz  KARIMOV", "group_name": "junior g1"},
            {"seat_id": None, "student_name": "A student", "group_name": "Junior G1"},
            {"seat_id": None, "student_name": "Nobody", "group_name": "Junior G1"},
            {"seat_id": twin.pk, "student_name": "x", "group_name": "y"},
        ]
        filled, counts = fill_seat_ids({"rows": rows})
        self.assertEqual([r["seat_id"] for r in filled["rows"]], [self.one.pk, None, None, twin.pk])
        self.assertEqual(counts, {"rows": 4, "filled": 1, "already_had": 1, "no_match": 1, "several": 1})

"""lc-up's expenses brought over once (user, 2026-12-02: "Ha, aynan lc-up'dek" — every lc-up expense type under its
own name; the six lc-up still lists stay in use, the older ones are retired, and ours that nobody used go too)."""

import json
import tempfile
from datetime import date
from io import StringIO

from django.core.management import CommandError, call_command
from django.test import TestCase

from billing.expense_import import import_lcup_expenses
from billing.models import Expense, ExpenseCategory

TODAY = date(2026, 12, 2)
CURRENT = ["Xo'jalik va gigiyena", "IT platformalar va obunalar"]


def rows():
    return [
        {"day": "2026-11-23", "amount": 35000, "category": "Xo'jalik va gigiyena", "method": "Naqd pul",
         "spent_by": "Hodim Bir ( Kirituvchi Ikki )", "reason": "Silikon keramika"},
        {"day": "2026-10-01", "amount": 120000, "category": "IT platformalar va obunalar", "method": "Plastik karta",
         "spent_by": "Hodim Bir ( Kirituvchi Ikki )", "reason": "masters.uz"},
        {"day": "2026-03-03", "amount": 50000, "category": "Farrosh", "method": "Naqd pul",
         "spent_by": "Hodim Uch", "reason": "Farrosh"},
        {"day": "2026-03-03", "amount": 50000, "category": "Farrosh", "method": "Naqd pul",
         "spent_by": "Hodim Uch", "reason": "Farrosh"},
    ]


def payload(**extra):
    data = {"current_categories": CURRENT, "rows": rows(), "expected": {"count": 4, "total": 255000}}
    data.update(extra)
    return data


class ImportTests(TestCase):
    def setUp(self):
        # Migration 0007 seeds six categories ("Rent" among them); CI (merge full) builds the test database with
        # migrations, a local run without. Start from none either way.
        ExpenseCategory.objects.all().delete()
        self.rent = ExpenseCategory.objects.create(name="Rent")
        self.marketing = ExpenseCategory.objects.create(name="Marketing")

    def run_import(self, data=None, *, apply=True):
        return import_lcup_expenses(data or payload(), apply=apply, today=TODAY)

    def test_a_dry_run_reports_and_writes_nothing(self):
        report = self.run_import(apply=False)
        self.assertEqual((report["rows_new"], report["total_new"]), (4, 255000))
        self.assertFalse(report["applied"])
        self.assertEqual(Expense.objects.count(), 0)
        self.assertEqual(sorted(ExpenseCategory.objects.values_list("name", flat=True)), ["Marketing", "Rent"])
        self.assertTrue(all(c.retired_at is None for c in ExpenseCategory.objects.all()))

    def test_every_lcup_type_keeps_its_name_and_only_the_current_ones_stay_in_use(self):
        report = self.run_import()
        live = set(ExpenseCategory.objects.filter(retired_at__isnull=True).values_list("name", flat=True))
        retired = set(ExpenseCategory.objects.filter(retired_at__isnull=False).values_list("name", flat=True))
        self.assertEqual(live, set(CURRENT))
        self.assertEqual(retired, {"Farrosh", "Rent", "Marketing"})
        self.assertEqual(report["categories_created"], ["Farrosh", "IT platformalar va obunalar", "Xo'jalik va gigiyena"])

    def test_one_of_ours_someone_used_is_kept_in_use(self):
        Expense.objects.create(
            day=date(2026, 12, 1), amount=10, category=self.rent, method="Naqd pul", reason="x",
            request_id="00000000-0000-0000-0000-000000000001",
        )
        self.run_import()
        self.rent.refresh_from_db()
        self.assertIsNone(self.rent.retired_at)

    def test_a_row_is_kept_as_lcup_showed_it(self):
        self.run_import()
        row = Expense.objects.get(reason="Silikon keramika")
        self.assertEqual(
            (row.day, row.amount, row.category.name, row.method, row.spent_by_name, row.spent_by_id, row.created_by_id),
            (date(2026, 11, 23), 35000, "Xo'jalik va gigiyena", "Naqd pul", "Hodim Bir ( Kirituvchi Ikki )", None, None),
        )

    def test_two_identical_rows_are_two_expenses(self):
        self.run_import()
        self.assertEqual(Expense.objects.filter(reason="Farrosh").count(), 2)

    def test_running_it_again_adds_only_what_is_new(self):
        self.run_import()
        again = self.run_import()
        self.assertEqual((again["rows_new"], again["rows_already_here"]), (0, 4))
        later = payload(rows=rows() + [{"day": "2026-12-01", "amount": 5000, "category": "Farrosh", "method": "Naqd pul",
                                        "spent_by": "Hodim Uch", "reason": "salfetka"}], expected={"count": 5, "total": 260000})
        third = self.run_import(later)
        self.assertEqual((third["rows_new"], third["rows_already_here"]), (1, 4))
        self.assertEqual(Expense.objects.count(), 5)

    def test_a_count_or_total_that_does_not_match_writes_nothing(self):
        with self.assertRaisesMessage(ValueError, "255,000"):
            self.run_import(payload(expected={"count": 4, "total": 999}))
        self.assertEqual(Expense.objects.count(), 0)

    def test_a_bad_row_refuses_the_whole_file(self):
        for bad, message in (
            ({"method": "Bitcoin"}, "method"),
            ({"day": "2026-12-25"}, "future"),
            ({"amount": 0}, "amount"),
            ({"category": " "}, "category"),
        ):
            data = payload()
            data["rows"][0].update(bad)
            with self.subTest(bad=bad), self.assertRaisesMessage(ValueError, message):
                self.run_import(data)
        self.assertEqual(Expense.objects.count(), 0)
        self.assertEqual(ExpenseCategory.objects.count(), 2)

    def test_a_file_without_its_checks_or_its_lists_is_refused(self):
        for broken, message in (
            ({"expected": None}, "expected"),
            ({"expected": {}}, "expected"),
            ({"expected": {"count": 4}}, "expected"),
            ({"rows": []}, "no rows"),
            ({"current_categories": []}, "no current categories"),
            ({"current_categories": [" "]}, "no current categories"),
        ):
            with self.subTest(broken=broken), self.assertRaisesMessage(ValueError, message):
                self.run_import(payload(**broken))
        self.assertEqual(Expense.objects.count(), 0)
        self.assertTrue(all(c.retired_at is None for c in ExpenseCategory.objects.all()))

    def test_the_command_reads_a_file_and_needs_apply_to_keep_it(self):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
            json.dump(payload(), handle)
        out = StringIO()
        call_command("billing_import_lcup_expenses", handle.name, stdout=out)
        self.assertEqual(json.loads(out.getvalue())["rows_new"], 4)
        self.assertEqual(Expense.objects.count(), 0)
        call_command("billing_import_lcup_expenses", handle.name, "--apply", stdout=StringIO())
        self.assertEqual(Expense.objects.count(), 4)
        with self.assertRaises(CommandError):
            call_command("billing_import_lcup_expenses", "/nonexistent.json", stdout=StringIO())

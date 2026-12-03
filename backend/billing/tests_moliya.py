"""lc-up's Moliya pages here (part 3 of leaving lc-up; plan moliya/PLAN.md, approved 2026-12-02): salaries, bonuses and
fines, extra income, fixed expenses, transfers and the debtors' notes, through the API the console calls."""

import uuid
from datetime import date
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from billing.models import (
    Account,
    CashTransfer,
    DebtorNote,
    Expense,
    ExpenseCategory,
    ExtraIncome,
    FixedExpense,
    Product,
    ProductType,
    SalaryPayment,
    StaffAdjustment,
)

User = get_user_model()
HOST = "admin.mastersat.uz"
TODAY = date(2026, 12, 10)
OURS = override_settings(BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False, ALLOWED_HOSTS=[HOST, "testserver"])
CLOSED = override_settings(BILLING_PAYMENTS_OPEN=False)


@OURS
class Fixture(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(None, password=None, username="owner", role="super_admin", first_name="Owner")
        self.accountant = User.objects.create_user(None, password=None, username="acc", role="accountant", first_name="Dilnoza")
        self.desk = User.objects.create_user(None, password=None, username="desk", role="admin", first_name="Desk")
        self.teacher = User.objects.create_user(
            None, password=None, username="t", role="teacher", subject="math", first_name="Ali", last_name="Valiyev"
        )
        self.student = User.objects.create_user(None, password=None, username="s", role="student")
        for target in ("billing.views_moliya.timezone.localdate", "billing.views_expenses.timezone.localdate"):
            patcher = mock.patch(target, return_value=TODAY)
            patcher.start()
            self.addCleanup(patcher.stop)

    def api(self, user=None):
        client = APIClient()
        client.force_authenticate(user or self.accountant)
        return client

    def post(self, url, body, user=None):
        return self.api(user).post(f"/api/billing/{url}", body, format="json", HTTP_HOST=HOST)

    def patch(self, url, body, user=None):
        return self.api(user).patch(f"/api/billing/{url}", body, format="json", HTTP_HOST=HOST)

    def get(self, url, user=None, **params):
        return self.api(user).get(f"/api/billing/{url}", params, HTTP_HOST=HOST)

    def rid(self) -> str:
        return str(uuid.uuid4())


class SalaryFixture(Fixture):
    def salary(self, user=None, **fields):
        body = {
            "staff": self.teacher.pk, "day": "2026-12-05", "amount": 6_000_000, "method": "Naqd pul", "source": "kassa",
            "note": "Noyabr", "request_id": self.rid(), **fields,
        }
        return self.post("salaries/", body, user)


class SalaryTests(SalaryFixture):
    def test_entered_listed_with_the_total_and_by_method(self):
        response = self.salary()
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual((body["staff"], body["created_by"], body["source_label"]), ({"id": self.teacher.pk, "name": "Ali Valiyev"}, "Dilnoza", "Kassa"))
        self.salary(amount=1_000_000, method="Plastik karta", source="hisob")
        listing = self.get("salaries/").json()
        self.assertEqual((listing["count"], listing["total"]), (2, 7_000_000))
        self.assertEqual({m["method"]: m["total"] for m in listing["by_method"]}["Plastik karta"], 1_000_000)

    def test_the_same_form_twice_is_one_row(self):
        request_id = self.rid()
        self.assertEqual(self.salary(request_id=request_id).status_code, 201)
        self.assertEqual(self.salary(request_id=request_id).status_code, 200)
        self.assertEqual(SalaryPayment.objects.count(), 1)

    def test_what_is_refused_in_words(self):
        cases = [
            ({"staff": self.student.pk}, "Kimga to'langanini"),
            ({"day": "2026-12-11"}, "hali kelmagan"),
            ({"day": "yesterday"}, "Sana noto'g'ri"),
            ({"amount": 0}, "noldan katta"),
            ({"amount": 60_000_000}, "juda katta"),
            ({"method": "cash"}, "To'lov usulini"),
            ({"source": "safe"}, "kassa yoki hisob"),
            ({"request_id": "x"}, "eskirgan"),
        ]
        for fields, words in cases:
            response = self.salary(**fields)
            self.assertEqual(response.status_code, 400, fields)
            self.assertIn(words, response.json()["detail"], fields)
        self.assertFalse(SalaryPayment.objects.exists())

    def test_the_filters(self):
        self.salary(day="2026-11-28")
        self.salary(staff=self.desk.pk, method="Plastik karta")
        SalaryPayment.objects.create(
            staff_name="Old Name", day=date(2026, 12, 1), amount=100, method="Naqd pul", request_id=uuid.uuid4()
        )
        self.assertEqual(self.get("salaries/").json()["count"], 2)  # this month by default
        self.assertEqual(self.get("salaries/", **{"from": "2026-11-01"}).json()["count"], 3)
        self.assertEqual(self.get("salaries/", staff=self.desk.pk).json()["count"], 1)
        self.assertEqual(self.get("salaries/", method="Plastik karta").json()["total"], 6_000_000)
        self.assertEqual(self.get("salaries/", staff_name="old name").json()["total"], 100)
        self.assertEqual(self.get("salaries/", created_by=self.accountant.pk).json()["count"], 1)
        self.assertEqual(self.get("salaries/", **{"from": "2026-12-10", "to": "2026-12-01"}).status_code, 400)

    def test_voided_it_leaves_the_total_and_waits_in_the_archive(self):
        salary_id = self.salary().json()["id"]
        self.assertEqual(self.post(f"salaries/{salary_id}/void/", {"reason": " "}).status_code, 400)
        response = self.post(f"salaries/{salary_id}/void/", {"reason": "Typed twice"})
        self.assertEqual((response.status_code, response.json()["voided_by"]), (200, "Dilnoza"))
        self.assertEqual(self.get("salaries/").json()["total"], 0)
        self.assertEqual(self.get("salaries/", archived=1).json()["rows"][0]["void_reason"], "Typed twice")
        self.assertIn("allaqachon", self.post(f"salaries/{salary_id}/void/", {"reason": "Again"}).json()["detail"])


class SalaryReportTests(SalaryFixture):
    def adjust(self, kind, amount, staff=None, day="2026-12-03"):
        return self.post("adjustments/", {
            "staff": (staff or self.teacher).pk, "kind": kind, "day": day, "amount": amount, "reason": "Oy natijasi",
            "request_id": self.rid(),
        })

    def test_per_member_of_staff_paid_bonus_and_jarima(self):
        self.salary()
        self.salary(amount=500_000)
        self.salary(staff=self.desk.pk, amount=3_000_000)
        self.salary(day="2026-11-30")  # another month
        SalaryPayment.objects.create(
            staff_name="Lc Up Only", day=date(2026, 12, 1), amount=2_000_000, method="Naqd pul", request_id=uuid.uuid4()
        )
        self.assertEqual(self.adjust("bonus", 200_000).status_code, 201)
        self.adjust("jarima", 50_000)
        self.adjust("jarima", 10_000, staff=self.desk)
        voided = self.adjust("bonus", 999_000).json()["id"]
        self.post(f"adjustments/{voided}/void/", {"reason": "wrong"})
        report = self.get("salaries/report/", month="2026-12").json()
        rows = {r["staff"]["name"]: r for r in report["rows"]}
        self.assertEqual(
            {k: rows["Ali Valiyev"][k] for k in ("paid", "payments", "bonus", "jarima")},
            {"paid": 6_500_000, "payments": 2, "bonus": 200_000, "jarima": 50_000},
        )
        self.assertEqual((rows["Desk"]["paid"], rows["Desk"]["jarima"]), (3_000_000, 10_000))
        self.assertEqual((rows["Lc Up Only"]["staff"]["id"], rows["Lc Up Only"]["paid"]), (None, 2_000_000))
        self.assertEqual(report["rows"][0]["staff"]["name"], "Ali Valiyev")  # the most paid first
        self.assertEqual(report["total"], {"paid": 11_500_000, "bonus": 200_000, "jarima": 60_000})
        self.assertEqual(self.get("salaries/report/").json()["month"], "2026-12")
        self.assertEqual(self.get("salaries/report/", month="2026-13").status_code, 400)


class AdjustmentTests(Fixture):
    def adjust(self, **fields):
        body = {"staff": self.teacher.pk, "kind": "bonus", "day": "2026-12-03", "amount": 100_000, "reason": "Yaxshi ish",
                "request_id": self.rid(), **fields}
        return self.post("adjustments/", body)

    def test_listed_with_the_bonus_and_jarima_totals_and_filters(self):
        self.assertEqual(self.adjust().json()["kind_label"], "Bonus")
        self.adjust(kind="jarima", amount=30_000)
        self.adjust(staff=self.desk.pk, kind="jarima", amount=5_000)
        body = self.get("adjustments/").json()
        self.assertEqual((body["count"], body["total"], body["bonus"], body["jarima"]), (3, 135_000, 100_000, 35_000))
        self.assertEqual(self.get("adjustments/", kind="jarima").json()["count"], 2)
        self.assertEqual(self.get("adjustments/", staff=self.desk.pk).json()["total"], 5_000)

    def test_refusals_and_idempotency(self):
        self.assertIn("Bonus yoki jarima", self.adjust(kind="gift").json()["detail"])
        self.assertIn("Sababini", self.adjust(reason="").json()["detail"])
        self.assertIn("Xodimni", self.adjust(staff=None).json()["detail"])
        request_id = self.rid()
        self.assertEqual(self.adjust(request_id=request_id).status_code, 201)
        self.assertEqual(self.adjust(request_id=request_id).status_code, 200)
        self.assertEqual(StaffAdjustment.objects.count(), 1)


class ProductTests(Fixture):
    def test_types_and_products_are_kept_retired_and_back(self):
        type_id = self.post("product-types/", {"name": " Junior  english "}).json()["id"]
        self.assertEqual(ProductType.objects.get().name, "Junior english")
        self.assertEqual(self.post("product-types/", {"name": "junior ENGLISH"}).status_code, 400)
        product = self.post("products/", {"type": type_id, "name": "Kitob", "price": 120_000})
        self.assertEqual(product.status_code, 201)
        self.assertEqual(product.json()["type"]["name"], "Junior english")
        self.assertEqual(self.get("products/", type=type_id).json()["rows"][0]["price"], 120_000)
        self.assertTrue(self.patch(f"product-types/{type_id}/", {"retired": True}).json()["retired"])
        self.assertIn("endi ishlatilmaydi", self.post("products/", {"type": type_id, "name": "Daftar"}).json()["detail"])
        self.assertFalse(self.patch(f"product-types/{type_id}/", {"retired": False}).json()["retired"])
        self.assertEqual(self.patch(f"product-types/{type_id}/", {"retired": "yes"}).status_code, 400)
        changed = self.patch(f"products/{product.json()['id']}/", {"price": 150_000, "retired": True}).json()
        self.assertEqual((changed["price"], changed["retired"]), (150_000, True))
        self.assertEqual([t["products"] for t in self.get("product-types/").json()["rows"]], [1])

    def test_lists_may_be_prepared_before_the_cutover(self):
        with CLOSED:
            self.assertEqual(self.post("product-types/", {"name": "Middle math"}).status_code, 201)

    def test_the_desk_reads_the_lists_but_does_not_change_them(self):
        self.assertEqual(self.get("product-types/", self.desk).status_code, 200)
        self.assertEqual(self.post("product-types/", {"name": "X"}, self.desk).status_code, 403)


class IncomeTests(Fixture):
    def setUp(self):
        super().setUp()
        self.book = Product.objects.create(type=ProductType.objects.create(name="Junior english"), name="Kitob", price=120_000)

    def income(self, **fields):
        body = {"product": self.book.pk, "buyer_name": "Aziz Karimov", "day": "2026-12-04", "amount": 120_000,
                "method": "Naqd pul", "note": "", "request_id": self.rid(), **fields}
        return self.post("incomes/", body)

    def test_entered_listed_filtered_and_voided(self):
        body = self.income().json()
        self.assertEqual(body["product"], {"id": self.book.pk, "name": "Kitob", "type": "Junior english"})
        self.income(product=None, note="Ijara", amount=300_000, method="Bank hisobi", buyer_name="Boshqa markaz")
        listing = self.get("incomes/").json()
        self.assertEqual((listing["count"], listing["total"]), (2, 420_000))
        self.assertEqual(self.get("incomes/", method="Bank hisobi").json()["total"], 300_000)
        self.assertEqual(self.get("incomes/", buyer="aziz").json()["count"], 1)
        self.assertEqual(self.get("incomes/", product=self.book.pk).json()["count"], 1)
        self.assertEqual(self.get("incomes/", type=self.book.type_id).json()["count"], 1)
        self.post(f"incomes/{body['id']}/void/", {"reason": "Qaytarildi"})
        self.assertEqual(self.get("incomes/").json()["total"], 300_000)
        self.assertEqual(self.get("products/").json()["rows"][0]["sold"], 0)

    def test_refusals_and_idempotency(self):
        self.assertIn("Mahsulotni tanlang yoki", self.income(product=None).json()["detail"])
        self.assertIn("Mahsulotni tanlang", self.income(product=999).json()["detail"])
        self.book.retired_at = self.book.created_at
        self.book.save()
        self.assertIn("endi sotilmaydi", self.income().json()["detail"])
        request_id = self.rid()
        self.assertEqual(self.income(product=None, note="Ijara", request_id=request_id).status_code, 201)
        self.assertEqual(self.income(product=None, note="Ijara", request_id=request_id).status_code, 200)
        self.assertEqual(ExtraIncome.objects.count(), 1)


class FixedExpenseTests(Fixture):
    def setUp(self):
        super().setUp()
        ExpenseCategory.objects.all().delete()  # migration 0007's seeded ones, when migrations run
        self.rent = ExpenseCategory.objects.create(name="Ijara")
        self.fixed = FixedExpense.objects.create(name="Ofis ijarasi", category=self.rent, amount=4_000_000)

    def pay(self, month="2026-12", **fields):
        body = {"month": month, "method": "Bank hisobi", "source": "hisob", "request_id": self.rid(), **fields}
        return self.post(f"fixed-expenses/{self.fixed.pk}/pay/", body)

    def test_paid_once_a_month_as_an_ordinary_expense(self):
        response = self.pay()
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(
            (body["amount"], body["day"], body["category"]["name"], body["reason"], body["source"], body["fixed_id"]),
            (4_000_000, "2026-12-10", "Ijara", "Ofis ijarasi", "hisob", self.fixed.pk),
        )
        self.assertEqual(body["spent_by"]["id"], self.accountant.pk)
        again = self.pay()
        self.assertEqual(again.status_code, 400)
        self.assertIn("allaqachon to'langan", again.json()["detail"])
        self.assertEqual(self.pay(month="2026-11", day="2026-11-05").status_code, 201)  # another month is its own
        self.assertEqual(Expense.objects.filter(fixed=self.fixed).count(), 2)
        listing = self.get("fixed-expenses/", month="2026-12").json()
        self.assertEqual((listing["rows"][0]["paid"]["expense_id"], listing["paid_total"], listing["unpaid_count"]), (body["id"], 4_000_000, 0))
        self.assertEqual(self.get("expenses/").json()["total"], 4_000_000)  # it is an expense like any other

    def test_a_voided_payment_lets_the_month_be_paid_again(self):
        expense_id = self.pay().json()["id"]
        self.post(f"expenses/{expense_id}/void/", {"reason": "wrong amount"})
        self.assertEqual(self.get("fixed-expenses/").json()["unpaid_count"], 1)
        self.assertEqual(self.pay(amount=4_200_000).json()["amount"], 4_200_000)

    def test_an_archived_type_does_not_stop_the_monthly_payment(self):
        # Codex on #435: archiving the category stops new expenses of that type, not a fixed expense that still runs.
        self.rent.retired_at = self.fixed.created_at
        self.rent.save()
        response = self.pay()
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["category"]["name"], "Ijara")
        refused = self.post("expenses/", {"day": "2026-12-05", "amount": 1000, "category": self.rent.pk,
                                          "method": "Naqd pul", "reason": "x", "request_id": self.rid()})
        self.assertEqual(refused.status_code, 400)
        self.assertIn("endi ishlatilmaydi", refused.json()["detail"])

    def test_the_same_form_twice_is_one_payment(self):
        request_id = self.rid()
        self.assertEqual(self.pay(request_id=request_id).status_code, 201)
        self.assertEqual(self.pay(request_id=request_id).status_code, 200)

    def test_refusals(self):
        self.assertIn("hali kelmagan", self.pay(month="2027-01").json()["detail"])
        self.assertIn("oy ichida", self.pay(day="2026-11-30").json()["detail"])
        self.assertEqual(self.pay(month="2026-1").status_code, 400)
        self.fixed.retired_at = self.fixed.created_at
        self.fixed.save()
        self.assertIn("endi ishlatilmaydi", self.pay().json()["detail"])

    def test_kept_changed_and_retired(self):
        created = self.post("fixed-expenses/", {"name": "Internet", "category": self.rent.pk, "amount": 300_000})
        self.assertEqual(created.status_code, 201)
        self.assertEqual(self.post("fixed-expenses/", {"name": "X", "category": self.rent.pk, "amount": 0}).status_code, 400)
        changed = self.patch(f"fixed-expenses/{created.json()['id']}/", {"amount": 350_000, "retired": True}).json()
        self.assertEqual((changed["amount"], changed["retired"]), (350_000, True))
        listing = self.get("fixed-expenses/").json()
        self.assertEqual((listing["total"], [r["name"] for r in listing["rows"]]), (4_000_000, ["Ofis ijarasi", "Internet"]))

    def test_paying_waits_for_the_cutover(self):
        with CLOSED:
            self.assertEqual(self.pay().status_code, 403)
            self.assertEqual(self.post("fixed-expenses/", {"name": "Svet", "category": self.rent.pk, "amount": 1}).status_code, 201)


class TransferTests(Fixture):
    def transfer(self, **fields):
        body = {"kind": "hisobga", "day": "2026-12-05", "amount": 1_000_000, "method": "Naqd pul", "reason": "Bankka",
                "request_id": self.rid(), **fields}
        return self.post("transfers/", body)

    def test_entered_listed_filtered_and_voided(self):
        body = self.transfer().json()
        self.assertEqual((body["kind_label"], body["staff"]["name"], body["to_method"]), ("Kassadagi pulni hisobga o'tkazish", "Dilnoza", None))
        self.transfer(kind="konvert", to_method="Bank hisobi", amount=500_000)
        self.assertEqual(self.get("transfers/").json()["total"], 1_500_000)
        self.assertEqual(self.get("transfers/", kind="konvert").json()["count"], 1)
        self.post(f"transfers/{body['id']}/void/", {"reason": "xato"})
        self.assertEqual(self.get("transfers/").json()["total"], 500_000)

    def test_refusals_and_idempotency(self):
        self.assertIn("O'tkazma turini", self.transfer(kind="gift").json()["detail"])
        # A konvert takes the kassa's money into an envelope (user, 2026-12-02): a second method is not kept.
        self.assertEqual(self.transfer(kind="konvert", to_method="Bank hisobi").json()["to_method"], None)
        request_id = self.rid()
        self.transfer(request_id=request_id)
        self.assertEqual(self.transfer(request_id=request_id).status_code, 200)
        self.assertEqual(CashTransfer.objects.count(), 2)  # the konvert above, and this one once
        self.assertEqual(self.transfer(kind="olish", to_method="Bank hisobi").json()["to_method"], None)


class DebtorNoteTests(Fixture):
    def test_a_note_is_set_changed_and_cleared_before_the_cutover_too(self):
        account = Account.objects.create(name="Qarzdor")
        with CLOSED:
            response = self.post(f"accounts/{account.pk}/note/", {"note": "  Dekabr oxirida  to'laydi "})
        self.assertEqual((response.status_code, response.json()["note"]), (200, "Dekabr oxirida to'laydi"))
        self.post(f"accounts/{account.pk}/note/", {"note": ""})
        self.assertEqual(DebtorNote.objects.get().note, "")
        self.assertEqual(self.post(f"accounts/{account.pk}/note/", {"note": "x"}, self.desk).status_code, 403)
        self.assertEqual(self.post("accounts/999/note/", {"note": "x"}).status_code, 404)

    def test_the_debtors_list_carries_the_note(self):
        from billing.models import EntryKind
        from billing import ledger
        from lcup.models import LcupStudentLink

        account = Account.objects.create(name="Qarzdor", lcup_student_id=77)
        ledger.post(account, EntryKind.CHARGE, -500_000, date(2026, 12, 1), "c1")
        LcupStudentLink.objects.create(lcup_student_id=77, name="Qarzdor", balance=-500_000)
        self.post(f"accounts/{account.pk}/note/", {"note": "Otasi bilan gaplashildi"})
        for settings in (override_settings(BILLING_PAYMENTS_OPEN=False), override_settings(BILLING_PAYMENTS_OPEN=True)):
            with settings:  # lc-up's table before the cutover, the ledger after
                rows = self.api().get("/api/lcup/finance/debtors/", HTTP_HOST=HOST).json()
                self.assertEqual([(r["account_id"], r["note"]) for r in rows], [(account.pk, "Otasi bilan gaplashildi")])


class WhoMayTests(SalaryFixture):
    READS = ["salaries/", "salaries/report/", "adjustments/", "incomes/", "transfers/", "fixed-expenses/", "kassa/",
             "moliya/meta/", "product-types/", "products/"]

    def test_the_desk_reads_everything_and_writes_nothing(self):
        for url in self.READS:
            self.assertEqual(self.get(url, self.desk).status_code, 200, url)
        self.assertEqual(self.salary(self.desk).status_code, 403)
        meta = self.get("moliya/meta/", self.desk).json()
        self.assertEqual((meta["can_manage"], meta["can_set_opening"]), (False, False))

    def test_a_teacher_or_a_student_sees_nothing(self):
        for user in (self.teacher, self.student):
            for url in self.READS:
                self.assertEqual(self.get(url, user).status_code, 403, (user.username, url))

    def test_the_owner_writes_too(self):
        self.assertEqual(self.salary(self.owner).status_code, 201)
        meta = self.get("moliya/meta/", self.owner).json()
        self.assertTrue(meta["can_manage"] and meta["can_set_opening"] and meta["open"])
        self.assertEqual([m["key"] for m in meta["methods"]], ["cash", "card", "bank"])

    def test_no_money_row_is_written_before_the_cutover(self):
        with CLOSED:
            writes = [
                ("salaries/", {}), ("adjustments/", {}), ("incomes/", {}), ("transfers/", {}),
                ("salaries/1/void/", {}), ("adjustments/1/void/", {}), ("incomes/1/void/", {}), ("transfers/1/void/", {}),
                ("discounts/", {}), ("discounts/1/cancel/", {}),
            ]
            for url, body in writes:
                response = self.post(url, body)
                self.assertEqual(response.status_code, 403, url)
                self.assertIn("lc-up", response.json()["detail"], url)
            self.assertEqual(self.get("salaries/").status_code, 200)  # reading is open

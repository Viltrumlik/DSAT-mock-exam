"""The kassa (lc-up's "Kassa" page): the opening, each method's kassa and hisob, Kirim and Chiqim, and the direction of
every transfer kind (``kassa.TRANSFER_MOVES``)."""

import uuid
from datetime import date

from django.test import TestCase
from django.utils import timezone

from billing import kassa as K
from billing import ledger
from billing.models import (
    Account,
    CashTransfer,
    EntryKind,
    Expense,
    ExpenseCategory,
    ExtraIncome,
    KassaOpening,
    PastPayment,
    SalaryPayment,
    TransferKind,
)
from billing.moliya import MoneyRefused
from billing.tests_moliya import CLOSED, TODAY, Fixture

CASH, CARD, BANK = "Naqd pul", "Plastik karta", "Bank hisobi"
OPEN_DAY = date(2026, 12, 1)


def opening(**numbers):
    values = {f"{pot}_{key}": 0 for pot in ("kassa", "hisob") for key in ("cash", "card", "bank")}
    values.update(numbers)
    return KassaOpening.objects.create(pk=1, on_day=OPEN_DAY, **values)


def pots(as_of=TODAY):
    return {row["key"]: (row["kassa"], row["hisob"]) for row in K.balances(as_of)}


def transfer(kind, amount, method=CASH, to_method="", day=date(2026, 12, 5), voided=False):
    return CashTransfer.objects.create(
        kind=kind, day=day, amount=amount, method=method, to_method=to_method, request_id=uuid.uuid4(),
        voided_at=timezone.now() if voided else None,
    )


class BalanceTests(TestCase):
    def setUp(self):
        self.category = ExpenseCategory.objects.get_or_create(name="Ijara")[0]
        self.account = Account.objects.create(name="Talaba")

    def expense(self, amount, method=CASH, source="kassa", day=date(2026, 12, 3), voided=False):
        Expense.objects.create(
            day=day, amount=amount, category=self.category, method=method, source=source, reason="x",
            request_id=uuid.uuid4(), voided_at=timezone.now() if voided else None,
        )

    def salary(self, amount, method=CASH, source="kassa", day=date(2026, 12, 3)):
        SalaryPayment.objects.create(staff_name="X", day=day, amount=amount, method=method, source=source, request_id=uuid.uuid4())

    def test_no_balances_before_an_opening_or_before_its_day(self):
        self.assertIsNone(K.balances(TODAY))
        opening(kassa_cash=100)
        self.assertIsNone(K.balances(date(2026, 11, 30)))
        self.assertEqual(pots(OPEN_DAY)["cash"], (100, 0))

    def test_money_in_comes_into_the_kassa_by_method(self):
        opening(kassa_cash=1_000, kassa_card=2_000, kassa_bank=3_000, hisob_cash=10, hisob_card=20, hisob_bank=30)
        ledger.post(self.account, EntryKind.PAYMENT, 500_000, date(2026, 12, 2), "p1", method=CASH)
        ledger.post(self.account, EntryKind.PAYMENT, 300_000, date(2026, 12, 2), "p2", method=CARD)
        ledger.post(self.account, EntryKind.REFUND, -50_000, date(2026, 12, 4), "r1", method=CARD)
        ledger.void(ledger.post(self.account, EntryKind.PAYMENT, 999, date(2026, 12, 4), "p3", method=CASH), "typo")
        ledger.post(self.account, EntryKind.PAYMENT, 777, date(2026, 11, 30), "p0", method=CASH)  # before the opening
        ledger.post(self.account, EntryKind.CHARGE, -500_000, date(2026, 12, 1), "c1")  # a charge is not money
        PastPayment.objects.create(
            lcup_payment_id=1, lcup_student_id=1, kind=EntryKind.PAYMENT, amount=40_000, day=date(2026, 12, 1), method=BANK
        )
        ExtraIncome.objects.create(day=date(2026, 12, 6), amount=120_000, method=CASH, request_id=uuid.uuid4())
        ExtraIncome.objects.create(day=date(2026, 12, 6), amount=5, method=CASH, request_id=uuid.uuid4(), voided_at=timezone.now())
        self.assertEqual(pots(), {
            "cash": (1_000 + 500_000 + 120_000, 10), "card": (2_000 + 300_000 - 50_000, 20), "bank": (3_000 + 40_000, 30),
        })
        self.assertEqual(pots(date(2026, 12, 2))["cash"], (501_000, 10))  # as of a day: later rows wait

    def test_money_out_leaves_the_pot_its_source_names(self):
        opening(kassa_cash=1_000_000, hisob_bank=5_000_000)
        self.expense(200_000)
        self.expense(1_000_000, method=BANK, source="hisob")
        self.expense(7, voided=True)
        self.salary(300_000)
        self.salary(2_000_000, method=BANK, source="hisob")
        self.assertEqual(pots()["cash"], (1_000_000 - 200_000 - 300_000, 0))
        self.assertEqual(pots()["bank"], (0, 5_000_000 - 1_000_000 - 2_000_000))

    def test_each_transfer_kind_moves_money_as_written_once(self):
        cases = [
            # kind, method, to_method → (cash kassa, cash hisob), (bank kassa, bank hisob)
            (TransferKind.TO_ACCOUNT, CASH, "", ((-100, +100), (0, 0))),
            (TransferKind.TAKE, CASH, "", ((0, -100), (0, 0))),
            (TransferKind.PUT, CASH, "", ((0, +100), (0, 0))),
            (TransferKind.CONVERT, CASH, BANK, ((0, -100), (0, +100))),
            (TransferKind.CONVERT, CASH, "", ((0, -100), (0, 0))),
        ]
        opening()
        for kind, method, to_method, (cash, bank) in cases:
            with self.subTest(kind=kind, to_method=to_method):
                CashTransfer.objects.all().delete()
                transfer(kind, 100, method=method, to_method=to_method)
                transfer(kind, 999, method=method, to_method=to_method, voided=True)
                got = pots()
                self.assertEqual((got["cash"], got["bank"]), (cash, bank))
        self.assertEqual(set(K.TRANSFER_MOVES), set(TransferKind.values))  # every kind has its direction

    def test_kirim_and_chiqim_by_method_with_each_share(self):
        ledger.post(self.account, EntryKind.PAYMENT, 600_000, date(2026, 12, 2), "p1", method=CASH)
        ledger.post(self.account, EntryKind.REFUND, -100_000, date(2026, 12, 2), "r1", method=CASH)
        ExtraIncome.objects.create(day=date(2026, 12, 6), amount=500_000, method=BANK, request_id=uuid.uuid4())
        ledger.post(self.account, EntryKind.PAYMENT, 1, date(2026, 11, 2), "old", method=CASH)  # outside the period
        self.expense(300_000)
        self.salary(100_000, method=CARD, source="hisob")
        start, end = date(2026, 12, 1), date(2026, 12, 31)
        kirim = K.kirim(start, end)
        self.assertEqual(kirim["total"], 1_000_000)
        cash = kirim["by_method"][0]
        self.assertEqual(
            (cash["payments"], cash["refunds"], cash["income"], cash["total"], cash["percent"]),
            (600_000, 100_000, 0, 500_000, 50.0),
        )
        self.assertEqual(kirim["by_method"][2]["percent"], 50.0)
        chiqim = K.chiqim(start, end)
        self.assertEqual(chiqim["total"], 400_000)
        self.assertEqual({r["key"]: (r["expenses"], r["salaries"], r["kassa"], r["hisob"], r["percent"]) for r in chiqim["by_method"]}, {
            "cash": (300_000, 0, 300_000, 0, 75.0), "card": (0, 100_000, 0, 100_000, 25.0), "bank": (0, 0, 0, 0, 0.0),
        })
        self.assertEqual(K.kirim(date(2026, 10, 1), date(2026, 10, 31))["by_method"][0]["percent"], 0.0)


class OpeningTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model

        self.owner = get_user_model().objects.create_user(None, password=None, username="o", role="super_admin")

    def set(self, **kw):
        body = {"on_day": OPEN_DAY, "kassa": {"cash": 5_000_000, "card": 0, "bank": 1}, "hisob": {"bank": 2},
                "replace": False, "reason": "", "by": self.owner, "today": TODAY, **kw}
        return K.set_opening(**body)

    def test_entered_once_and_replaced_only_on_purpose(self):
        row = self.set()
        self.assertEqual((row.kassa_cash, row.kassa_bank, row.hisob_bank, row.hisob_cash), (5_000_000, 1, 2, 0))
        with self.assertRaisesMessage(MoneyRefused, "allaqachon kiritilgan"):
            self.set()
        with self.assertRaisesMessage(MoneyRefused, "Nega almashtirilayotganini"):
            self.set(replace=True)
        row = self.set(replace=True, reason="lc-up yangilandi", kassa={"cash": 6_000_000})
        self.assertEqual((row.kassa_cash, row.kassa_bank, KassaOpening.objects.count()), (6_000_000, 0, 1))
        self.assertEqual((row.replaced[0]["kassa"]["cash"], row.replaced[0]["reason"]), (5_000_000, "lc-up yangilandi"))

    def test_refusals(self):
        with self.assertRaisesMessage(MoneyRefused, "hali kelmagan"):
            self.set(on_day=date(2026, 12, 11))
        with self.assertRaisesMessage(MoneyRefused, "Kassa (naqd)"):
            self.set(kassa={"cash": "5 000"})
        with self.assertRaisesMessage(MoneyRefused, "Sana"):
            self.set(on_day=None)


class KassaApiTests(Fixture):
    def body(self, **kw):
        return {"on_day": "2026-12-01", "kassa": {"cash": 1_000_000, "card": 0, "bank": 0}, "hisob": {"cash": 0, "card": 0, "bank": 500}, **kw}

    def test_the_page_reads_the_opening_balances_kirim_chiqim_and_transfers(self):
        self.assertIsNone(self.get("kassa/").json()["balances"])
        self.assertEqual(self.post("kassa/opening/", self.body(), self.owner).status_code, 201)
        self.post("transfers/", {"kind": "hisobga", "day": "2026-12-05", "amount": 400_000, "method": "Naqd pul",
                                 "reason": "", "request_id": str(uuid.uuid4())})
        page = self.get("kassa/").json()
        self.assertEqual((page["from"], page["to"], page["as_of"]), ("2026-12-01", "2026-12-31", "2026-12-10"))
        self.assertEqual(page["opening"]["kassa"]["cash"], 1_000_000)
        self.assertEqual(page["balances"][0], {"method": "Naqd pul", "key": "cash", "kassa": 600_000, "hisob": 400_000})
        self.assertEqual((page["transfers"]["count"], page["transfers"]["total"]), (1, 400_000))
        self.assertEqual(self.get("kassa/", kind="olish").json()["transfers"]["count"], 0)
        self.assertEqual(self.get("kassa/", kind="x").status_code, 400)
        self.assertEqual(set(page["kirim"]), {"total", "by_method"})

    def test_the_opening_is_the_owners_alone_and_waits_for_the_cutover(self):
        self.assertEqual(self.post("kassa/opening/", self.body()).status_code, 403)  # the accountant
        with CLOSED:
            self.assertEqual(self.post("kassa/opening/", self.body(), self.owner).status_code, 403)
        self.assertEqual(self.post("kassa/opening/", self.body(), self.owner).status_code, 201)
        second = self.post("kassa/opening/", self.body(), self.owner)
        self.assertEqual(second.status_code, 400)
        self.assertIn("allaqachon", second.json()["detail"])
        replaced = self.post("kassa/opening/", self.body(replace=True, reason="xato"), self.owner)
        self.assertEqual((replaced.status_code, len(replaced.json()["opening"]["replaced"])), (201, 1))
        self.assertEqual(self.get("kassa/opening/", self.desk).json()["opening"]["on_day"], "2026-12-01")


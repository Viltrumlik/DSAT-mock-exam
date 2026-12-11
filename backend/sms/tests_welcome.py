"""The welcome SMS (owner, 2026-12-09): a new student's first payment, once, with the site, the login and the first
password. Every time is fixed: ``now`` is passed in and every payment's ``created_at`` is set, never read from the clock."""

import itertools
import json
from datetime import date, datetime, timedelta
from io import StringIO
from unittest import mock

from django.contrib.auth import authenticate
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from billing import ledger, shadow
from billing.models import Account, BillingState, Entry, EntryKind, PastPayment, PaymentMethod, Seat, SeatState, Span
from lcup.accounts import CLAIM_DAYS, create_centre_account
from lcup.models import AccountClaim, LcupPayment
from sms import templates as T
from sms import welcome
from sms.eskiz import FAILED
from sms.models import EskizTemplate, SmsMessage, SmsSettings
from sms.testing import FakeEskiz, configure

ON = dict(SMS_WELCOME_ENABLED=True, ESKIZ_EMAIL="ops@example.uz", ESKIZ_SECRET_KEY="key")
#: eskiz #107523 as moderated (2026-12-11, service price): the text the welcome really goes out with, line breaks too.
PATTERN = (
    "\"MASTER SAT\" O'quv Markaziga xush kelibsiz!\n\nPlatforma: https://mastersat.uz\nLogin: %w\nParol: %w\n\n"
    "Kirgach, parolingizni yangilang."
)
NAMED = "%w{1,4} MASTER SAT'ga xush kelibsiz! Login: %w Parol: %w"
TODAY = date(2026, 12, 10)


def at(day=TODAY, hour=11, minute=0):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour, minute))


NOW = at()
SINCE = at(hour=9)
_keys = itertools.count(1)


def pay(account, *, amount=500_000, day=TODAY, recorded=None, kind=EntryKind.PAYMENT):
    """A ledger row as the sync or the desk writes it, recorded at ``recorded`` (ten minutes ago by default)."""
    entry = ledger.post(account, kind, amount, day, f"t:{account.pk}:{next(_keys)}")
    Entry.objects.filter(pk=entry.pk).update(created_at=recorded or NOW - timedelta(minutes=10))
    return entry


@override_settings(**ON)
class WelcomeTests(TestCase):
    def setUp(self):
        cache.clear()
        configure(welcome_enabled=True, welcome_since=SINCE, welcome_template_id=1, welcome_pattern=PATTERN,
                  welcome_slots=["login", "password"])
        self.user, self.account = self.newcomer("Karimova Malika", "998901234567")

    def newcomer(self, name, phone, **account):
        """A student the desk or the lc-up sync just made: the phone is the login, the first sign-in still open."""
        user = create_centre_account(name, phone, now=NOW - timedelta(days=2))
        return user, Account.objects.create(name=name, user=user, **account)

    def send(self, now=NOW, fake=None):
        fake = fake or FakeEskiz()
        return fake, welcome.send(fake, now)

    # ── who ─────────────────────────────────────────────────────────────────────────────────────────────────────────

    def test_a_new_students_first_payment_brings_one_sms_with_the_login_and_the_code(self):
        pay(self.account)
        fake, counts = self.send()
        self.assertEqual(counts["sent"], 1)
        [(phone, text, _)] = fake.sent
        self.assertEqual(phone, "998901234567")
        self.assertEqual(
            text,
            "\"MASTER SAT\" O'quv Markaziga xush kelibsiz!\n\nPlatforma: https://mastersat.uz\nLogin: 901234567\n"
            "Parol: 4567\n\nKirgach, parolingizni yangilang.",
        )
        self.assertEqual((T.is_gsm_safe(text), T.parts(text)), (True, 1))  # one SMS part, at the service price
        msg = SmsMessage.objects.get()
        self.assertEqual(
            (msg.kind, msg.run_on, msg.dedupe_key, msg.user, msg.template_eskiz_id, msg.status),
            (SmsMessage.KIND_WELCOME, TODAY, f"user:{self.user.pk}", self.user, 1, SmsMessage.STATUS_SENT),
        )

    def test_the_login_and_the_code_in_the_sms_really_sign_in(self):
        pay(self.account)
        fake, _ = self.send()
        lines = dict(line.split(": ", 1) for line in fake.sent[0][1].splitlines() if line.startswith(("Login: ", "Parol: ")))
        login, code = lines["Login"], lines["Parol"]
        self.assertEqual(authenticate(None, username=login, password=code), self.user)

    def test_once_a_second_tick_and_a_second_payment_send_nothing(self):
        pay(self.account)
        self.send()
        fake, counts = self.send(NOW + timedelta(minutes=10))
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"already_welcomed": 1}))
        pay(self.account, amount=160_000, day=TODAY + timedelta(days=3), recorded=at(TODAY + timedelta(days=3)))
        fake, _ = self.send(at(TODAY + timedelta(days=3), minute=10))
        self.assertEqual(fake.sent, [])

    def test_the_code_works_two_weeks_from_the_sms(self):
        AccountClaim.objects.filter(user=self.user).update(expires_at=NOW - timedelta(days=1))
        pay(self.account)
        self.send()
        claim = AccountClaim.objects.get(user=self.user)
        self.assertEqual(claim.expires_at, NOW + timedelta(days=CLAIM_DAYS))
        self.assertTrue(claim.can_attempt(NOW))

    def test_a_student_who_already_chose_a_password_gets_nothing(self):
        self.user.set_password("own-password-1")
        self.user.save()
        AccountClaim.objects.filter(user=self.user).update(password_set_at=NOW - timedelta(days=1))
        pay(self.account)
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"already_signed_in": 1}))

    def test_a_locked_code_is_not_given_out(self):
        AccountClaim.objects.filter(user=self.user).update(locked_at=NOW - timedelta(hours=1))
        pay(self.account)
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"code_locked": 1}))

    def test_two_open_codes_on_one_phone_send_nothing(self):
        # Siblings on a parent's phone, from before the desk refused a second open code on one phone: the sign-in
        # would pick either account, so neither is given the code; the admin issues each a one-time password.
        sibling, _ = self.newcomer("Karimov Aziz", "998907654321")
        AccountClaim.objects.filter(user=sibling).update(phone="998901234567")
        pay(self.account)
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"shared_phone": 1}))

    def test_an_lcup_student_not_linked_to_an_account_yet_waits(self):
        unlinked = Account.objects.create(name="Lc-up Only", lcup_student_id=777)
        pay(unlinked)
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"no_account": 1}))

    # ── never an old student, never history ─────────────────────────────────────────────────────────────────────────

    def test_an_old_student_gets_nothing(self):
        cases = {
            "opening balance": lambda a: pay(a, amount=-200_000, kind=EntryKind.OPENING, day=date(2026, 11, 4),
                                             recorded=at(date(2026, 11, 4))),
            "seat carried over at the opening": lambda a: Span.objects.create(
                seat=Seat.objects.create(account=a, group_name="G1", price=500_000, days=[1, 3, 5], state=SeatState.ACTIVE),
                start=date(2026, 10, 1), opening_month="2026-11",
            ),
            "a past payment": lambda a: PastPayment.objects.create(
                lcup_payment_id=900 + a.pk, lcup_student_id=a.lcup_student_id, account=a, kind=EntryKind.PAYMENT,
                amount=500_000, day=date(2026, 10, 2),
            ),
            "an lc-up payment inside the opening": lambda a: LcupPayment.objects.create(
                lcup_payment_id=50, lcup_student_id=a.lcup_student_id, kind="payment", amount=500_000,
                paid_on=date(2026, 10, 2), synced_at=NOW,
            ),
        }
        BillingState.objects.update_or_create(pk=1, defaults={"opening_max_payment_id": 100})
        for number, (case, make_old) in enumerate(cases.items()):
            with self.subTest(case):
                _, account = self.newcomer(f"Old Student{number}", f"99893000000{number}", lcup_student_id=500 + number)
                make_old(account)
                self.assertTrue(welcome.is_old_student(account))
                pay(account)
        fake, counts = self.send()
        self.assertEqual(fake.sent, [])
        # lc-up's own row of October already says the last one paid before, a step earlier.
        self.assertEqual(counts["skipped"], {"old_student": 3, "not_first_payment": 1})

    def test_payments_before_the_switch_came_on_are_history(self):
        pay(self.account, recorded=SINCE - timedelta(minutes=1))
        fake, _ = self.send()
        self.assertEqual(fake.sent, [])
        pay(self.account, amount=160_000)  # a top-up after it: still not the first payment
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"not_first_payment": 1}))

    def test_an_lcup_payment_rewritten_after_the_switch_keeps_its_old_day(self):
        entry = pay(self.account, day=TODAY - timedelta(days=welcome.FRESH_DAYS + 1), recorded=SINCE - timedelta(days=9))
        ledger.void(entry, "lc-up changed this payment")
        pay(self.account, day=TODAY - timedelta(days=welcome.FRESH_DAYS + 1))
        fake, _ = self.send()
        self.assertEqual(fake.sent, [])

    def test_a_voided_first_payment_recorded_before_the_line_still_counts_as_paid_before(self):
        entry = pay(self.account, recorded=SINCE - timedelta(hours=1))
        ledger.void(entry, "wrong amount")
        pay(self.account)
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"not_first_payment": 1}))

    def test_a_refund_or_a_charge_is_not_a_payment(self):
        pay(self.account, amount=-500_000, kind=EntryKind.CHARGE)
        pay(self.account, amount=-100_000, kind=EntryKind.REFUND)
        fake, _ = self.send()
        self.assertEqual(fake.sent, [])

    def test_a_payment_of_nothing_is_not_a_first_payment(self):
        pay(self.account, amount=0)
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {}))

    def test_an_lcup_payment_not_copied_yet_still_says_they_paid_before(self):
        BillingState.objects.update_or_create(pk=1, defaults={"opening_max_payment_id": 100})
        Account.objects.filter(pk=self.account.pk).update(lcup_student_id=321)
        self.account.refresh_from_db()
        cases = {
            "an old day": dict(paid_on=TODAY - timedelta(days=40), created_in_lcup=at(TODAY - timedelta(days=40))),
            "recorded in lc-up before the switch": dict(paid_on=TODAY - timedelta(days=1), created_in_lcup=SINCE - timedelta(hours=1)),
        }
        for number, (case, fields) in enumerate(cases.items()):
            with self.subTest(case):
                LcupPayment.objects.all().delete()
                LcupPayment.objects.create(
                    lcup_payment_id=150 + number, lcup_student_id=321, kind="payment", amount=500_000, synced_at=NOW,
                    **fields,
                )
                self.assertTrue(welcome.paid_before(self.account, SINCE, NOW))
        LcupPayment.objects.all().delete()
        LcupPayment.objects.create(  # a refund, or this payment's own row, is no earlier payment
            lcup_payment_id=160, lcup_student_id=321, kind="refund", amount=100_000, synced_at=NOW,
            paid_on=TODAY - timedelta(days=40), created_in_lcup=at(TODAY - timedelta(days=40)),
        )
        LcupPayment.objects.create(
            lcup_payment_id=161, lcup_student_id=321, kind="payment", amount=500_000, synced_at=NOW,
            paid_on=TODAY, created_in_lcup=NOW - timedelta(minutes=15),
        )
        self.assertFalse(welcome.paid_before(self.account, SINCE, NOW))

    # ── both modes write the same row ───────────────────────────────────────────────────────────────────────────────

    @override_settings(BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False)
    def test_after_the_cutover_a_payment_entered_at_the_desk(self):
        BillingState.objects.update_or_create(pk=1, defaults={"opened_at": at(date(2026, 11, 4))})
        seat = Seat.objects.create(account=self.account, group_name="G1", price=500_000, days=[1, 3, 5], state=SeatState.ACTIVE)
        ledger.enter_money(
            self.account, EntryKind.PAYMENT, 500_000, TODAY, request_id="desk-1", today=TODAY,
            method=PaymentMethod.CASH, seat=seat,
        )
        Entry.objects.update(created_at=NOW - timedelta(minutes=5))  # the model's default reads the real clock
        fake, counts = self.send()
        self.assertEqual((len(fake.sent), counts["sent"]), (1, 1))

    @override_settings(BILLING_SHADOW_ENABLED=True)
    def test_while_lcup_is_the_master_a_payment_the_sync_copies(self):
        BillingState.objects.update_or_create(pk=1, defaults={"opened_at": at(date(2026, 11, 4)), "opening_max_payment_id": 100})
        Account.objects.filter(pk=self.account.pk).update(lcup_student_id=321)
        LcupPayment.objects.create(
            lcup_payment_id=101, lcup_student_id=321, kind="payment", amount=500_000, paid_on=TODAY, synced_at=NOW,
            method="Naqd pul", created_in_lcup=NOW - timedelta(minutes=15),
        )
        shadow.mirror_payments(shadow.Result())
        Entry.objects.update(created_at=NOW - timedelta(minutes=5))  # the model's default reads the real clock
        self.assertEqual(Entry.objects.filter(kind=EntryKind.PAYMENT).count(), 1)
        fake, counts = self.send()
        self.assertEqual((len(fake.sent), counts["sent"]), (1, 1))

    @override_settings(BILLING_SHADOW_ENABLED=True)
    def test_a_payment_lcup_took_before_the_switch_but_the_sync_copies_after_is_history(self):
        BillingState.objects.update_or_create(pk=1, defaults={"opened_at": at(date(2026, 11, 4)), "opening_max_payment_id": 100})
        Account.objects.filter(pk=self.account.pk).update(lcup_student_id=321)
        LcupPayment.objects.create(
            lcup_payment_id=101, lcup_student_id=321, kind="payment", amount=500_000, paid_on=TODAY, synced_at=NOW,
            method="Naqd pul", created_in_lcup=SINCE - timedelta(minutes=30),
        )
        shadow.mirror_payments(shadow.Result())
        Entry.objects.update(created_at=NOW - timedelta(minutes=5))  # copied after the line
        fake, counts = self.send()
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"not_first_payment": 1}))

    # ── what goes out ───────────────────────────────────────────────────────────────────────────────────────────────

    def test_a_template_with_the_name_puts_it_in_with_what_follows_it(self):
        EskizTemplate.objects.create(
            eskiz_id=2, pattern=NAMED, status="service", synced_at=NOW,
            original="(STUDENT)! MASTER SAT'ga xush kelibsiz! Login: (LOGIN) Parol: (PAROL)",
        )
        configure(welcome_template_id=2, welcome_pattern=NAMED, welcome_slots=["student", "login", "password"])
        pay(self.account)
        fake, _ = self.send()
        self.assertEqual(fake.sent[0][1], "Karimova Malika! MASTER SAT'ga xush kelibsiz! Login: 901234567 Parol: 4567")

    def test_a_name_eskiz_forbids_loses_that_word(self):
        EskizTemplate.objects.create(
            eskiz_id=2, pattern=NAMED, status="service", synced_at=NOW,
            original="(STUDENT)! MASTER SAT'ga xush kelibsiz! Login: (LOGIN) Parol: (PAROL)",
        )
        configure(welcome_template_id=2, welcome_pattern=NAMED, welcome_slots=["student", "login", "password"])
        Account.objects.filter(pk=self.account.pk).update(name="Shavkatova Malika")
        pay(self.account)
        fake, _ = self.send(fake=FakeEskiz(forbidden=["shavkat"]))
        self.assertEqual(fake.sent[0][1], "Malika! MASTER SAT'ga xush kelibsiz! Login: 901234567 Parol: 4567")

    def test_one_that_never_left_goes_again_an_hour_later_not_sooner(self):
        pay(self.account)
        fake, counts = self.send(fake=FakeEskiz(FAILED))
        self.assertEqual(counts["failed"], 1)
        SmsMessage.objects.update(updated_at=NOW)
        fake, counts = self.send(NOW + timedelta(minutes=30))
        self.assertEqual((fake.sent, counts["skipped"]), ([], {"retry_later": 1}))
        fake, counts = self.send(NOW + timedelta(minutes=70))
        self.assertEqual(counts["sent"], 1)
        msg = SmsMessage.objects.get()
        self.assertEqual((msg.status, msg.attempts), (SmsMessage.STATUS_SENT, 2))

    def test_too_many_at_once_waits_for_a_person(self):
        _, other = self.newcomer("Aliyev Vali", "998907654321")
        pay(self.account)
        pay(other)
        with mock.patch.object(welcome, "MAX_PER_RUN", 1):
            fake, counts = self.send()
        self.assertEqual(fake.sent, [])
        self.assertIn("2 ta", counts["blocked"])
        self.assertFalse(SmsMessage.objects.exists())

    # ── the tick: switches, the line, the hours ─────────────────────────────────────────────────────────────────────

    def test_while_off_the_tick_moves_the_line_so_switching_on_never_reaches_back(self):
        pay(self.account, recorded=NOW - timedelta(minutes=30))
        with override_settings(SMS_WELCOME_ENABLED=False), mock.patch("sms.eskiz.default_client") as client:
            result = welcome.tick(NOW)
        self.assertIn("SMS_WELCOME_ENABLED", result["skipped"])
        self.assertEqual(SmsSettings.get().welcome_since, NOW)
        client.assert_not_called()
        fake = FakeEskiz()
        with mock.patch("sms.eskiz.default_client", return_value=fake):
            result = welcome.tick(NOW + timedelta(minutes=10))
        self.assertEqual((fake.sent, result["sent"]), ([], 0))

    def test_each_switch_and_the_template_hold_it(self):
        for fields, why in (
            ({"welcome_enabled": False}, "o'chirilgan"),
            ({"welcome_pattern": ""}, "shablonini tanlang"),
            ({"welcome_slots": ["login"]}, "mos emas"),
        ):
            with self.subTest(why):
                configure(**{"welcome_enabled": True, "welcome_pattern": PATTERN, "welcome_slots": ["login", "password"], **fields})
                self.assertIn(why, welcome.tick(NOW)["skipped"])
        configure(welcome_enabled=True, welcome_pattern=PATTERN, welcome_slots=["login", "password"])
        with override_settings(ESKIZ_EMAIL=""):
            self.assertIn("eskiz", welcome.tick(NOW)["skipped"])

    def test_on_inside_the_hours_the_tick_sends_and_at_night_it_waits(self):
        configure(welcome_since=at(hour=21))
        pay(self.account, recorded=at(hour=22) - timedelta(minutes=5))
        fake = FakeEskiz()
        with mock.patch("sms.eskiz.default_client", return_value=fake):
            self.assertEqual(welcome.tick(at(hour=22)), {"skipped": "not the hours"})
            self.assertEqual(fake.sent, [])
            result = welcome.tick(at(TODAY + timedelta(days=1), hour=8, minute=3))
        self.assertEqual((result["sent"], len(fake.sent)), (1, 1))

    def test_switched_on_with_no_line_yet_starts_it_and_sends_nothing(self):
        configure(welcome_since=None)
        pay(self.account)
        with mock.patch("sms.eskiz.default_client") as client:
            self.assertEqual(welcome.tick(NOW), {"skipped": "starting"})
        self.assertEqual(SmsSettings.get().welcome_since, NOW)
        client.assert_not_called()

    def test_the_task_runs_the_tick(self):
        from sms import tasks

        with mock.patch.object(welcome, "tick", return_value={"skipped": "x"}) as tick:
            self.assertEqual(tasks.welcome_tick(), {"skipped": "x"})
        tick.assert_called_once()

    # ── the report ──────────────────────────────────────────────────────────────────────────────────────────────────

    def test_the_report_names_who_would_get_it_and_hides_the_code(self):
        pay(self.account)
        out = StringIO()
        with mock.patch("django.utils.timezone.now", return_value=NOW):
            call_command("sms_welcome_report", "--days", "1", stdout=out)
        report = json.loads(out.getvalue())
        self.assertEqual(report["count"], 1)
        [row] = report["welcomes"]
        self.assertEqual(row["phone"], "99890***4567")
        self.assertNotIn("4567", row["text"])
        self.assertNotIn("901234567", row["text"])
        self.assertFalse(SmsMessage.objects.exists())

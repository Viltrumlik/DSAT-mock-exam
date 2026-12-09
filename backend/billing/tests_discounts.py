"""Dated discounts on a seat (lc-up's "Chegirmalar"): an amount or a percent off each month's charge the dates touch,
never below zero, only once the ledger is ours."""

import uuid
from datetime import date
from decimal import Decimal

from django.test import TestCase, override_settings
from django.utils import timezone

from billing import discounts as D
from billing import ledger
from billing.models import Entry, EntryKind, SeatDiscount
from billing.tests_ledger import make_seat
from billing.tests_moliya import TODAY, Fixture

OURS = override_settings(BILLING_PAYMENTS_OPEN=True, BILLING_SHADOW_ENABLED=False)
NOV_2, DEC_14 = date(2026, 11, 2), date(2026, 12, 14)


def discount(seat, *, amount=None, percent=None, starts=date(2026, 12, 1), ends=date(2026, 12, 31), cancelled=False):
    return SeatDiscount.objects.create(
        seat=seat, amount=amount, percent=None if percent is None else Decimal(percent), reason="Aka-uka",
        starts=starts, ends=ends, request_id=uuid.uuid4(), cancelled_at=timezone.now() if cancelled else None,
    )


def charges(seat) -> dict[str, int]:
    rows = Entry.objects.filter(account=seat.account, kind=EntryKind.CHARGE, voided_at__isnull=True)
    return {row.month: -row.amount for row in rows}


@OURS
class ChargeTests(TestCase):
    def setUp(self):
        self.seat = make_seat()

    def bill(self, start=NOV_2):
        ledger.start_span(self.seat, start, today=TODAY, rule="month")
        return charges(self.seat)

    def test_an_amount_off_the_months_it_touches(self):
        discount(self.seat, amount=100_000)
        self.assertEqual(self.bill(), {"2026-11": 500_000, "2026-12": 400_000})

    def test_a_percent_off(self):
        discount(self.seat, percent="20")
        self.assertEqual(self.bill()["2026-12"], 400_000)

    def test_a_fraction_of_a_percent_rounds_to_whole_som(self):
        discount(self.seat, percent="12.5")
        self.assertEqual(self.bill()["2026-12"], 437_500)

    def test_one_day_inside_a_month_is_enough_and_a_day_outside_is_not(self):
        discount(self.seat, amount=100_000, starts=date(2026, 11, 30), ends=date(2026, 11, 30))
        discount(self.seat, amount=50_000, starts=date(2026, 12, 31), ends=date(2027, 1, 31))
        self.assertEqual(self.bill(), {"2026-11": 400_000, "2026-12": 450_000})

    def test_a_cancelled_one_does_not_apply(self):
        discount(self.seat, amount=100_000, cancelled=True)
        self.assertEqual(self.bill()["2026-12"], 500_000)

    def test_never_below_zero(self):
        discount(self.seat, amount=600_000)
        self.assertNotIn("2026-12", self.bill())  # nothing to charge: no row

    def test_a_hundred_percent_is_free(self):
        discount(self.seat, percent="100")
        self.assertNotIn("2026-12", self.bill())

    def test_two_in_turn(self):
        discount(self.seat, amount=100_000)
        discount(self.seat, percent="10")
        self.assertEqual(self.bill()["2026-12"], 360_000)

    def test_another_seat_keeps_its_price(self):
        other = make_seat(self.seat.account, name="Middle G2", group=2)
        discount(other, amount=100_000)
        self.assertEqual(self.bill()["2026-12"], 500_000)

    def test_a_month_begun_part_way_is_discounted_after_its_lessons_are_counted(self):
        discount(self.seat, amount=100_000)
        self.assertEqual(self.bill(DEC_14), {"2026-12": 308_000 - 100_000})

    def test_leaving_gives_back_the_discounted_lessons_in_proportion(self):
        discount(self.seat, amount=100_000)
        self.bill()
        span = self.seat.spans.get()
        ledger.end_span(span, date(2026, 12, 15), "leave", today=TODAY)
        credit = Entry.objects.get(kind=EntryKind.CREDIT, voided_at__isnull=True)
        self.assertEqual(credit.amount, 400_000 - 185_000)  # 6 of 13 lessons kept, of 400,000

    @override_settings(BILLING_PAYMENTS_OPEN=False)
    def test_nothing_changes_while_lcup_still_charges(self):
        discount(self.seat, amount=100_000)
        self.assertEqual(self.bill()["2026-12"], 500_000)


def lessons(seat, *, voided=False) -> list[tuple[int, int]]:
    """``(day of the month, amount charged)`` of the seat's lesson rows, by day."""
    rows = Entry.objects.filter(key__startswith=ledger.LESSON_KEY, span__seat=seat, voided_at__isnull=not voided)
    return sorted((row.day.day if row.day.month == 12 else -row.day.day, -row.amount) for row in rows)


@OURS
class LessonTests(TestCase):
    """Per lesson (owner, 2026-12-09): a lesson inside the dates costs the discounted month ÷ 13, to the nearest 500. The
    group meets Mon/Wed/Fri: November 27, 30, December 2, 4, 7, 9, 11, 14."""

    def setUp(self):
        self.seat = make_seat()
        Entry.objects.create(  # came over from lc-up: no first month, every lesson is charged
            account=self.seat.account, kind=EntryKind.OPENING, amount=0, day=date(2026, 11, 1), key="open:1"
        )

    def bill(self, start=date(2026, 12, 2), today=date(2026, 12, 11)):
        return ledger.start_span(self.seat, start, today=today, rule="lesson")

    def test_an_amount_off_the_lessons_inside_its_dates(self):
        discount(self.seat, amount=100_000, starts=date(2026, 12, 7))
        self.bill()
        self.assertEqual(lessons(self.seat), [(2, 38_500), (4, 38_500), (7, 31_000), (9, 31_000), (11, 31_000)])

    def test_a_percent_off(self):
        discount(self.seat, percent="10")
        self.bill()
        self.assertEqual({amount for _, amount in lessons(self.seat)}, {34_500})  # 450,000 ÷ 13

    def test_the_lesson_price_the_desk_reads_is_the_days_own(self):
        discount(self.seat, amount=100_000, starts=date(2026, 12, 7))
        self.assertEqual(
            (ledger.lesson_price(self.seat, date(2026, 12, 4)), ledger.lesson_price(self.seat, date(2026, 12, 7))),
            (38_500, 31_000),
        )

    def test_a_lesson_taken_to_nothing_is_written_at_nothing_so_a_later_cancel_does_not_charge_it(self):
        gift = discount(self.seat, percent="100")
        span = self.bill()
        self.assertEqual({amount for _, amount in lessons(self.seat)}, {0})
        D.cancel(gift, "Xato", by=None, today=date(2027, 1, 6))
        ledger.bill_span(span, date(2027, 1, 6))
        # The lessons written while it stood stay at nothing; those first written after the cancel are charged.
        self.assertEqual(
            lessons(self.seat),
            [(-6, 38_500), (-4, 38_500), (-1, 38_500), (2, 0), (4, 0), (7, 0), (9, 0), (11, 0)]
            + [(day, 38_500) for day in (14, 16, 18, 21, 23, 25, 28, 30)],
        )

    def test_given_mid_month_it_writes_this_months_lessons_again_and_leaves_earlier_months(self):
        self.bill(start=date(2026, 11, 27), today=date(2026, 12, 9))
        given, _ = D.give(
            self.seat, amount=100_000, reason="Aka-uka", starts=date(2026, 11, 1), ends=date(2026, 12, 31),
            request_id=uuid.uuid4(), by=None, today=date(2026, 12, 9),
        )
        self.assertEqual(lessons(self.seat), [(-30, 38_500), (-27, 38_500), (2, 31_000), (4, 31_000), (7, 31_000), (9, 31_000)])
        self.assertEqual(len(lessons(self.seat, voided=True)), 4)  # the old ones stay, voided
        D.cancel(given, "Xato berilgan", by=None, today=date(2026, 12, 9))
        self.assertEqual({amount for _, amount in lessons(self.seat)}, {38_500})

    def test_another_seats_discount_or_a_cancelled_one_changes_nothing(self):
        discount(make_seat(self.seat.account, name="Middle G2", group=2), amount=100_000)
        discount(self.seat, amount=100_000, cancelled=True)
        self.bill()
        self.assertEqual({amount for _, amount in lessons(self.seat)}, {38_500})

    def test_a_new_students_first_month_stays_whole_and_the_lessons_after_it_are_discounted(self):
        Entry.objects.filter(kind=EntryKind.OPENING).delete()
        discount(self.seat, amount=100_000, starts=date(2026, 11, 1))
        self.bill(start=date(2026, 11, 2), today=date(2026, 12, 9))
        self.assertEqual(-Entry.objects.get(key__startswith=ledger.FIRST_KEY).amount, 500_000)
        self.assertEqual(lessons(self.seat), [(2, 31_000), (4, 31_000), (7, 31_000), (9, 31_000)])
        self.assertEqual(ledger.first_month_fee(self.seat.account), 500_000)

    @override_settings(BILLING_PAYMENTS_OPEN=False)
    def test_nothing_changes_while_lcup_still_charges(self):
        discount(self.seat, amount=100_000)
        self.bill()
        self.assertEqual({amount for _, amount in lessons(self.seat)}, {38_500})


class TakeOffTests(TestCase):
    def test_the_arithmetic(self):
        amount = SeatDiscount(amount=100, percent=None)
        half = SeatDiscount(amount=None, percent=Decimal("50"))
        self.assertEqual(D.take_off(1_000, [amount, half]), 450)
        self.assertEqual(D.take_off(1_000, [half, amount]), 400)
        self.assertEqual(D.take_off(50, [amount, half]), 0)
        self.assertEqual(D.take_off(1_001, [half]), 500)  # 500.5 off, rounded half up


class DiscountApiTests(Fixture):
    def setUp(self):
        super().setUp()
        self.seat = make_seat()
        ledger.start_span(self.seat, NOV_2, today=TODAY, rule="month")

    def give(self, **fields):
        body = {"seat": self.seat.pk, "amount": 100_000, "reason": "Aka-uka", "starts": "2026-11-01", "ends": "2026-12-31",
                "teacher_share": True, "request_id": str(uuid.uuid4()), **fields}
        return self.post("discounts/", body)

    def test_given_it_writes_this_months_charge_again_and_leaves_earlier_ones(self):
        response = self.give()
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual((body["state"], body["state_label"], body["teacher_share"], body["percent"]), ("active", "Amalda", True, None))
        self.assertEqual(charges(self.seat), {"2026-11": 500_000, "2026-12": 400_000})
        self.assertEqual(Entry.objects.filter(month="2026-12", voided_at__isnull=False).count(), 1)  # the old one stays
        cancelled = self.post(f"discounts/{body['id']}/cancel/", {"reason": "Xato berilgan"})
        self.assertEqual((cancelled.status_code, cancelled.json()["state"]), (200, "cancelled"))
        self.assertEqual(charges(self.seat)["2026-12"], 500_000)
        self.assertIn("allaqachon", self.post(f"discounts/{body['id']}/cancel/", {"reason": "x"}).json()["detail"])
        self.assertIn("nega bekor", self.post(f"discounts/{body['id']}/cancel/", {"reason": ""}).json()["detail"])

    def test_listed_for_a_student_or_a_seat(self):
        self.give()
        self.give(amount=None, percent=10, starts="2027-01-01", ends="2027-01-31")
        rows = self.get("discounts/", account=self.seat.account_id).json()["rows"]
        self.assertEqual([(r["state"], r["percent"]) for r in rows], [("waiting", 10.0), ("active", None)])
        self.assertEqual(len(self.get("discounts/", seat=self.seat.pk).json()["rows"]), 2)
        self.assertEqual(self.get("discounts/", seat=999).json()["rows"], [])
        self.assertEqual(self.get("discounts/").status_code, 400)

    def test_what_is_refused_in_words(self):
        cases = [
            ({"percent": 10}, "ikkalasi bilan emas"),
            ({"amount": None}, "ikkalasi bilan emas"),
            ({"amount": 0}, "noldan katta"),
            ({"amount": None, "percent": 150}, "100 dan oshmaydigan"),
            ({"amount": None, "percent": "abc"}, "100 dan oshmaydigan"),
            ({"ends": "2026-10-31"}, "oldin"),
            ({"starts": ""}, "Boshlanish"),
            ({"ends": "2030-01-01"}, "3 yilga"),
            ({"reason": " "}, "sababini"),
            ({"teacher_share": "yes"}, "ha yoki yo'q"),
            ({"seat": 999}, "Guruhni tanlang"),
            ({"request_id": "x"}, "eskirgan"),
        ]
        for fields, words in cases:
            response = self.give(**fields)
            self.assertEqual(response.status_code, 400, fields)
            self.assertIn(words.lower(), response.json()["detail"].lower(), fields)
        self.assertFalse(SeatDiscount.objects.exists())

    def test_the_same_form_twice_is_one_discount(self):
        request_id = str(uuid.uuid4())
        self.assertEqual(self.give(request_id=request_id).status_code, 201)
        self.assertEqual(self.give(request_id=request_id).status_code, 200)
        self.assertEqual(SeatDiscount.objects.count(), 1)
        other = make_seat(self.seat.account, name="Middle G2", group=2)
        self.assertIn("boshqa guruh", self.give(request_id=request_id, seat=other.pk).json()["detail"])

    def test_the_desk_reads_but_does_not_give(self):
        self.assertEqual(self.get("discounts/", self.desk, account=self.seat.account_id).status_code, 200)
        self.assertEqual(
            self.post("discounts/", {"seat": self.seat.pk, "amount": 1, "reason": "x", "starts": "2026-12-01",
                                     "ends": "2026-12-31", "request_id": str(uuid.uuid4())}, self.desk).status_code,
            403,
        )

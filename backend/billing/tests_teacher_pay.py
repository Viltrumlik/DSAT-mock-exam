"""Each teacher's share of what their students were charged (owner 2026-12-09: 35%, more or less per teacher), through
``teacher_pay`` and the API the Ish haqi page calls."""

import uuid
from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone

from billing import teacher_pay as TP
from billing.models import Account, Entry, EntryKind, Seat, SeatDiscount, SeatState, Span, SpanRule, StaffAdjustment, TeacherPayRate
from billing.tests_moliya import CLOSED, Fixture
from classes.models import Classroom

DEC = "2026-12"
SHADOW = override_settings(BILLING_PAYMENTS_OPEN=False, BILLING_SHADOW_ENABLED=True)


class PayFixture(Fixture):
    def setUp(self):
        super().setUp()
        self.n = 0
        self.math = self.room("Math G1", self.teacher)

    def room(self, name, teacher):
        self.n += 1
        return Classroom.objects.create(
            name=name, subject=Classroom.SUBJECT_MATH, lesson_days="ODD", teacher=teacher, created_by=self.owner,
            join_code=f"JC{self.n:06d}",
        )

    def make_teacher(self, name):
        return get_user_model().objects.create_user(None, password=None, username=name.lower(), role="teacher", subject="english", first_name=name)

    def seat(self, room, price=500_000, rule=SpanRule.MONTH):
        self.n += 1
        account = Account.objects.create(name=f"Student {self.n}")
        seat = Seat.objects.create(
            account=account, group_name=room.name if room else "?", lcup_group_id=self.n, classroom=room, price=price,
            days=[0, 2, 4], state=SeatState.ACTIVE,
        )
        Span.objects.create(seat=seat, start=date(2026, 12, 1), rule=rule)
        return seat

    def entry(self, seat, kind, amount, month=DEC, *, on_span=False, voided=False, key=None):
        self.n += 1
        return Entry.objects.create(
            account=seat.account, seat=None if on_span else seat, span=seat.spans.first(), kind=kind, amount=amount,
            day=date(int(month[:4]), int(month[5:]), 1), month=month, key=key or f"k{self.n}",
            voided_at=timezone.now() if voided else None,
        )

    def charge(self, seat, amount=500_000, **kw):
        return self.entry(seat, EntryKind.CHARGE, -amount, **kw)

    def report(self, month=DEC):
        return TP.month_report(month)

    def row(self, teacher, month=DEC):
        return next(r for r in self.report(month)["rows"] if r["teacher"]["id"] == teacher.pk)


class ShareTests(PayFixture):
    def test_35_percent_of_what_the_teachers_students_were_charged(self):
        self.charge(self.seat(self.math))
        self.charge(self.seat(self.math), on_span=True)  # a charge that names only its span still counts
        row = self.row(self.teacher)
        self.assertEqual(
            (row["base"], row["percent"], row["share"], row["total"], row["students"]), (1_000_000, "35", 350_000, 350_000, 2)
        )
        self.assertEqual(
            row["groups"],
            [{"id": self.math.pk, "name": "Math G1", "students": 2, "charged": 1_000_000, "discount": 0, "base": 1_000_000}],
        )

    def test_lessons_given_back_come_off_and_other_months_voided_rows_and_payments_do_not_count(self):
        seat = self.seat(self.math)
        self.charge(seat)
        self.entry(seat, EntryKind.CREDIT, 200_000)  # frozen mid-month: part given back
        self.charge(seat, 999, voided=True)
        self.charge(seat, 500_000, month="2026-11")
        self.entry(seat, EntryKind.PAYMENT, 700_000)
        self.assertEqual(self.row(self.teacher)["base"], 300_000)
        self.assertEqual(self.row(self.teacher, "2026-11")["base"], 500_000)

    def test_each_teacher_counts_only_their_own_groups(self):
        other = self.make_teacher("Bekzod")
        self.charge(self.seat(self.math), 400_000)
        self.charge(self.seat(self.room("English G2", other)), 600_000)
        self.assertEqual(self.row(self.teacher)["share"], 140_000)
        self.assertEqual(self.row(other)["share"], 210_000)

    def test_a_teacher_with_no_charges_is_listed_and_a_group_with_no_teacher_has_its_own_row(self):
        idle = self.make_teacher("Idle")
        self.charge(self.seat(self.room("Nobody's", None)), 300_000)
        report = self.report()
        self.assertEqual(self.row(idle)["total"], 0)
        orphan = report["rows"][-1]
        self.assertEqual(
            (orphan["teacher"], orphan["base"], orphan["share"], orphan["percent"]),
            ({"id": None, "name": "O'qituvchisiz guruhlar"}, 300_000, 0, None),
        )
        self.assertEqual(report["total"]["charged"], 300_000)

    def test_bonus_and_fine_of_the_month_move_the_total(self):
        self.charge(self.seat(self.math))
        for kind, amount, day in (
            ("bonus", 100_000, date(2026, 12, 3)), ("jarima", 30_000, date(2026, 12, 20)), ("bonus", 9, date(2026, 11, 30)),
        ):
            StaffAdjustment.objects.create(
                staff=self.teacher, staff_name="Ali", kind=kind, day=day, amount=amount, reason="x", request_id=uuid.uuid4()
            )
        row = self.row(self.teacher)
        self.assertEqual((row["share"], row["bonus"], row["jarima"], row["total"]), (175_000, 100_000, 30_000, 245_000))


class RateTests(PayFixture):
    def test_a_teachers_own_percent_counts_from_its_month_on_and_earlier_months_keep_theirs(self):
        seat = self.seat(self.math)
        self.charge(seat, 1_000_000, month="2026-11")
        self.charge(seat, 1_000_000)
        TP.set_rate(teacher_id=self.teacher.pk, percent="40", since=DEC, by=self.owner)
        self.assertEqual(self.row(self.teacher, "2026-11")["share"], 350_000)
        dec = self.row(self.teacher)
        self.assertEqual((dec["share"], dec["percent"], dec["percent_since"], dec["custom"]), (400_000, "40", DEC, True))

    def test_setting_the_same_month_again_replaces_it_and_a_fraction_rounds_the_share(self):
        self.charge(self.seat(self.math), 333_333)
        TP.set_rate(teacher_id=self.teacher.pk, percent="30", since=DEC, by=self.owner)
        TP.set_rate(teacher_id=self.teacher.pk, percent="32,5", since=DEC, by=self.owner)
        self.assertEqual(TeacherPayRate.objects.count(), 1)
        row = self.row(self.teacher)
        self.assertEqual((row["percent"], row["share"]), ("32.5", 108_333))

    def test_refused(self):
        for percent, since, said in (
            ("abc", DEC, "Foizni son bilan yozing."),
            ("101", DEC, "Foiz 0 dan 100 gacha bo'lsin."),
            ("-1", DEC, "Foiz 0 dan 100 gacha bo'lsin."),
            ("35.555", DEC, "Foizda verguldan keyin ko'pi bilan 2 ta raqam bo'lsin."),
            ("35", "2026-13", "Oy noto'g'ri: YYYY-MM ko'rinishida bo'lsin."),
        ):
            with self.assertRaisesMessage(TP.MoneyRefused, said):
                TP.set_rate(teacher_id=self.teacher.pk, percent=percent, since=since, by=self.owner)
        with self.assertRaisesMessage(TP.MoneyRefused, "Bu odam o'qituvchi emas."):
            TP.set_rate(teacher_id=self.desk.pk, percent="35", since=DEC, by=self.owner)


class DiscountTests(PayFixture):
    def discount(self, seat, teacher_share, amount=100_000):
        return SeatDiscount.objects.create(
            seat=seat, amount=amount, reason="Aka-uka", teacher_share=teacher_share, starts=date(2026, 12, 1),
            ends=date(2026, 12, 31), request_id=uuid.uuid4(),
        )

    @SHADOW
    def test_while_lc_up_charges_a_ticked_discount_comes_off_the_base_and_an_unticked_one_does_not(self):
        a, b = self.seat(self.math), self.seat(self.math)
        self.charge(a)
        self.charge(b)
        self.discount(a, teacher_share=True)
        self.discount(b, teacher_share=False)
        row = self.row(self.teacher)
        self.assertEqual((row["charged"], row["discount"], row["base"]), (1_000_000, -100_000, 900_000))

    def month_charge(self, seat, amount):
        """The ledger's own monthly charge row (``ledger.bill_span``), discounted as it wrote it."""
        return self.charge(seat, amount, key=f"charge:{seat.spans.first().pk}:{DEC}")

    def test_once_the_ledger_is_ours_an_unticked_discount_is_added_back(self):
        a, b = self.seat(self.math), self.seat(self.math)
        self.month_charge(a, 400_000)  # already discounted by the ledger
        self.month_charge(b, 400_000)
        self.discount(a, teacher_share=True)
        self.discount(b, teacher_share=False)
        row = self.row(self.teacher)
        self.assertEqual((row["charged"], row["discount"], row["base"]), (800_000, 100_000, 900_000))

    def test_an_unticked_discount_comes_back_only_as_far_as_the_ledger_took_it_off(self):
        # 600k off a 500k month: the ledger charged nothing (and wrote no row), so 500k comes back, not 600k.
        whole = self.seat(self.math)
        self.discount(whole, teacher_share=False, amount=600_000)
        # 100k off a 500k month the ledger charged 450k (some of it went another way): 50k comes back.
        part = self.seat(self.math)
        self.month_charge(part, 450_000)
        self.discount(part, teacher_share=False)
        row = self.row(self.teacher)
        self.assertEqual((row["charged"], row["discount"], row["base"], row["students"]), (450_000, 550_000, 1_000_000, 2))

    def lesson(self, seat, day, amount, prefix="lesson:", source=None):
        """A row ``ledger._bill_lessons`` writes, as the ledger priced it; a moved one is keyed by its ``source`` day."""
        span = seat.spans.first()
        return Entry.objects.create(
            account=seat.account, seat=seat, span=span, kind=EntryKind.CHARGE, amount=-amount, day=date(2026, 12, day),
            month=DEC, key=f"{prefix}{span.pk}:2026-12-{source or day:02d}",
        )

    def test_an_unticked_discount_comes_back_for_each_lesson_it_took_off(self):
        seat = self.seat(self.math, rule=SpanRule.LESSON)
        d = self.discount(seat, teacher_share=False)
        d.starts = date(2026, 12, 7)
        d.save()
        self.lesson(seat, 4, 38_500)  # before the discount's dates: full price
        self.lesson(seat, 7, 31_000)  # 400,000 ÷ 13
        self.lesson(seat, 9, 31_000, prefix="moved:")  # a lesson moved to the 9th
        self.charge(seat, 500_000, key=f"first:{seat.account_id}")  # a first month is never discounted
        row = self.row(self.teacher)
        self.assertEqual((row["charged"], row["discount"], row["base"]), (600_500, 15_000, 615_500))

    def test_a_moved_lesson_counts_by_the_day_it_was_priced_at(self):
        seat = self.seat(self.math, rule=SpanRule.LESSON)
        d = self.discount(seat, teacher_share=False)
        d.ends = date(2026, 12, 8)
        d.save()
        # Priced on the 7th, inside the dates, at 400,000 ÷ 13, then moved to the 9th, outside them.
        self.lesson(seat, 9, 31_000, prefix="moved:", source=7)
        row = self.row(self.teacher)
        self.assertEqual((row["charged"], row["discount"], row["base"]), (31_000, 7_500, 38_500))

    def test_an_unticked_discount_after_a_ticked_one_took_everything_brings_nothing_back(self):
        first_ticked = self.seat(self.math)  # a month: ticked 500k, then unticked 100k: nothing charged, nothing back
        self.discount(first_ticked, teacher_share=True, amount=500_000)
        self.discount(first_ticked, teacher_share=False)
        first_unticked = self.seat(self.math)  # the other way round: the unticked one took its 100k first
        self.discount(first_unticked, teacher_share=False)
        self.discount(first_unticked, teacher_share=True, amount=500_000)
        lessons = self.seat(self.math, rule=SpanRule.LESSON)  # lessons: the same as the first
        self.discount(lessons, teacher_share=True, amount=500_000)
        self.discount(lessons, teacher_share=False)
        self.lesson(lessons, 7, 0)
        report = self.row(self.teacher)
        self.assertEqual((report["charged"], report["discount"], report["base"]), (0, 100_000, 100_000))

    def test_a_ticked_discount_on_lessons_stays_off_the_base(self):
        seat = self.seat(self.math, rule=SpanRule.LESSON)
        self.discount(seat, teacher_share=True)
        self.lesson(seat, 7, 31_000)
        row = self.row(self.teacher)
        self.assertEqual((row["charged"], row["discount"], row["base"]), (31_000, 0, 31_000))

    @SHADOW
    def test_a_seats_base_never_goes_below_zero(self):
        seat = self.seat(self.math)
        self.charge(seat, 50_000)
        self.discount(seat, teacher_share=True)
        self.assertEqual(self.row(self.teacher)["base"], 0)


class ApiTests(PayFixture):
    def test_the_month_report_reads_with_view_money(self):
        self.charge(self.seat(self.math))
        response = self.get("teacher-pay/", month=DEC)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.json()["default_percent"], response.json()["total"]["share"]), ("35", 175_000))
        self.assertEqual(self.get("teacher-pay/", month="2026-1").status_code, 400)
        self.assertEqual(self.get("teacher-pay/", user=self.teacher).status_code, 403)

    def test_a_rate_is_set_by_whoever_manages_money_and_listed(self):
        response = self.post("teacher-pay/rates/", {"teacher": self.teacher.pk, "percent": "38", "since": DEC})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.json()["percent"], response.json()["set_by"]), ("38", "Dilnoza"))
        listed = self.get("teacher-pay/rates/", teacher=self.teacher.pk).json()
        self.assertEqual([r["percent"] for r in listed["rows"]], ["38"])
        self.assertEqual(self.post("teacher-pay/rates/", {"teacher": self.teacher.pk, "percent": "38"}, user=self.desk).status_code, 403)
        self.assertEqual(self.post("teacher-pay/rates/", {"teacher": self.teacher.pk, "percent": "500"}).status_code, 400)

    @CLOSED
    def test_a_rate_may_be_set_before_the_cutover(self):
        response = self.post("teacher-pay/rates/", {"teacher": self.teacher.pk, "percent": "35"})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(TeacherPayRate.objects.get().percent, Decimal("35.00"))

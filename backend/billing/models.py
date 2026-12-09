"""The ledger's tables. Money is in whole so'm; below zero, the student owes the centre."""

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class Account(models.Model):
    """One student's money. Not a user: most former students who owe or are owed have no platform account."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="billing_account"
    )
    lcup_student_id = models.PositiveIntegerField(null=True, blank=True, unique=True)
    name = models.CharField(max_length=200)
    phone = models.CharField(max_length=20, blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)

    def __str__(self) -> str:
        return self.name


class SeatState(models.TextChoices):
    ACTIVE = "active", "Active"
    TRIAL = "trial", "Trial"
    FROZEN = "frozen", "Frozen"
    LEFT = "left", "Left"


class Seat(models.Model):
    """One student's place in one group. Price and weekdays are read when a row is written; rows already
    written keep what they were."""

    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="seats")
    group_name = models.CharField(max_length=200)
    lcup_group_id = models.PositiveIntegerField(null=True, blank=True)
    #: The class of ours this seat is in. ``shadow`` keeps it from the paired group until lc-up goes; after that a
    #: seat is found by account and class. Deleting a class leaves the seat, whose money still stands.
    classroom = models.ForeignKey(
        "classes.Classroom", null=True, blank=True, on_delete=models.SET_NULL, related_name="billing_seats"
    )
    price = models.PositiveIntegerField(default=0)
    #: A price agreed for this student alone, which replaces the group's; 0 is a grant. lc-up's API does not
    #: give these, so an admin enters them (``ledger.set_personal_price``).
    personal_price = models.PositiveIntegerField(null=True, blank=True)
    days = models.JSONField(default=list, blank=True)
    state = models.CharField(max_length=10, choices=SeatState.choices)
    #: lc-up's own dates as last seen, so a later change to either is noticed.
    lcup_start_date = models.DateField(null=True, blank=True)
    lcup_left_on = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["account", "lcup_group_id"], name="billing_seat_unique"),
            models.UniqueConstraint(
                fields=["account", "classroom"], condition=Q(classroom__isnull=False), name="billing_seat_one_per_class"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.account} in {self.group_name}"

    @property
    def charge_price(self) -> int:
        return self.price if self.personal_price is None else self.personal_price


class SeatPriceChange(models.Model):
    """Who changed a personal price, when and why. A discount moves money as surely as a payment does."""

    seat = models.ForeignKey(Seat, on_delete=models.PROTECT, related_name="price_changes")
    old_price = models.PositiveIntegerField(null=True, blank=True)
    new_price = models.PositiveIntegerField(null=True, blank=True)
    reason = models.CharField(max_length=300)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    changed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-changed_at", "-id"]


class EndReason(models.TextChoices):
    LEAVE = "leave", "Left the group"
    FREEZE = "freeze", "Frozen"
    #: Ended the day before the seat began to pay per lesson (``billing_lessons_switch``); it goes on as a new span.
    SWITCH = "switch", "Moved to pay per lesson"


class SpanRule(models.TextChoices):
    """How a span is billed (owner, 2026-11-22): the month's price on each 1st, or each lesson from a balance."""

    MONTH = "month", "Monthly"
    LESSON = "lesson", "Per lesson"


class Span(models.Model):
    """A stretch of days a seat is paid for: from joining or coming back, until leaving or being frozen."""

    seat = models.ForeignKey(Seat, on_delete=models.PROTECT, related_name="spans")
    start = models.DateField()
    end = models.DateField(null=True, blank=True)
    ended_by = models.CharField(max_length=10, choices=EndReason.choices, blank=True, default="")
    #: "YYYY-MM": the charge of this month and earlier is already inside the opening balance. Empty for a
    #: span that began after the ledger opened.
    opening_month = models.CharField(max_length=7, blank=True, default="")
    #: Fixed when the span starts: a span never changes rule, it ends and a new one starts (``EndReason.SWITCH``).
    rule = models.CharField(max_length=10, choices=SpanRule.choices, default=SpanRule.MONTH, db_default=SpanRule.MONTH)

    def __str__(self) -> str:
        return f"{self.seat} from {self.start}"


class EntryKind(models.TextChoices):
    OPENING = "opening", "Opening balance"
    CHARGE = "charge", "Charge"
    CREDIT = "credit", "Lessons given back"
    PAYMENT = "payment", "Payment"
    REFUND = "refund", "Refund"
    ADJUST = "adjust", "Adjustment"


class PaymentMethod(models.TextChoices):
    """lc-up's own names, so a payment reads the same before and after the cutover."""

    CASH = "Naqd pul", "Cash"
    CARD = "Plastik karta", "Card"
    BANK = "Bank hisobi", "Bank transfer"


class Entry(models.Model):
    """One movement of money. Never edited and never deleted: a wrong row is voided, with a reason, and
    stays visible. The balance is the sum of the rows that are not voided."""

    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="entries")
    span = models.ForeignKey(Span, null=True, blank=True, on_delete=models.PROTECT, related_name="entries")
    #: The group a payment or a refund is for (owner, 22 Nov 2026: "Ha, bog'lansin"): the student's seat in it.
    #: Rows written before it existed stay empty; nothing back-fills them.
    seat = models.ForeignKey(Seat, null=True, blank=True, on_delete=models.PROTECT, related_name="entries")
    kind = models.CharField(max_length=10, choices=EntryKind.choices)
    amount = models.BigIntegerField()
    day = models.DateField()
    #: The month a charge or a credit belongs to, "YYYY-MM".
    month = models.CharField(max_length=7, blank=True, default="")
    #: What this row is for. At most one live row per key, so running anything twice writes nothing twice.
    key = models.CharField(max_length=80)
    method = models.CharField(max_length=60, blank=True, default="")
    note = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    void_reason = models.CharField(max_length=300, blank=True, default="")

    class Meta:
        ordering = ["day", "id"]
        constraints = [
            models.UniqueConstraint(fields=["key"], condition=Q(voided_at__isnull=True), name="billing_entry_live_key")
        ]
        indexes = [models.Index(fields=["account", "voided_at"], name="billing_entry_account_live")]

    def __str__(self) -> str:
        return f"{self.key} {self.amount}"


class BillingState(models.Model):
    """One row: when the ledger opened, and where lc-up's payments begin to be its own."""

    opened_at = models.DateTimeField(null=True, blank=True)
    #: lc-up payments up to this id are inside the opening balance and are never copied.
    opening_max_payment_id = models.BigIntegerField(default=0)
    last_tick_at = models.DateTimeField(null=True, blank=True)

    @classmethod
    def get(cls) -> "BillingState":
        return cls.objects.get_or_create(pk=1)[0]


class BillingRun(models.Model):
    """The opening, each day's comparison with lc-up, and any 15-minute tick where something happened."""

    class Kind(models.TextChoices):
        OPEN = "open", "Opening"
        TICK = "tick", "Tick"
        COMPARE = "compare", "Comparison"
        HISTORY = "history", "Past payments copied"
        #: A step of leaving lc-up (``billing.cutover``): prepare, finish or reverse.
        CUTOVER = "cutover", "Leaving lc-up"

    kind = models.CharField(max_length=10, choices=Kind.choices)
    #: The day a comparison speaks for.
    day = models.DateField(null=True, blank=True)
    started_at = models.DateTimeField(default=timezone.now, db_index=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    ok = models.BooleanField(default=True)
    counts = models.JSONField(default=dict, blank=True)
    errors = models.JSONField(default=list, blank=True)
    alerts = models.JSONField(default=list, blank=True)
    #: A comparison's differences, biggest first: {account_id, name, ours, lcup, diff}.
    rows = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["-started_at"]


class PastPayment(models.Model):
    """A payment or refund lc-up took before the ledger opened (owner, 2026-11-23: "1-dekabrdan o'zimizni sistemada
    ishlaymiz, api orqali barcha ma'lumotlarni ovolishingiz kerak"). History only: the opening balance already holds
    it, so it never counts toward a balance. Copied from the archive by ``billing.history``, so the student's page,
    their history and the money pages still show it once lc-up is gone."""

    lcup_payment_id = models.PositiveBigIntegerField(unique=True)
    lcup_student_id = models.PositiveIntegerField(db_index=True)
    account = models.ForeignKey(
        Account, null=True, blank=True, on_delete=models.SET_NULL, related_name="past_payments"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    #: The student's name as lc-up had it, for someone who never had an account here.
    name = models.CharField(max_length=200, blank=True, default="")
    kind = models.CharField(max_length=10, choices=EntryKind.choices)
    #: A refund is below zero, as in the ledger.
    amount = models.BigIntegerField()
    day = models.DateField(db_index=True)
    month = models.CharField(max_length=7, blank=True, default="")
    method = models.CharField(max_length=60, blank=True, default="")
    group_name = models.CharField(max_length=200, blank=True, default="")
    classroom = models.ForeignKey(
        "classes.Classroom", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    note = models.CharField(max_length=300, blank=True, default="")
    copied_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-day", "-lcup_payment_id"]


# ── Expenses (leaving lc-up, owner 2026-11-22: "No, move them too") ─────────────────────────────────────────────
# The centre's money out: rent, salaries, supplies. Nothing to do with a student's balance. lc-up's API never served
# its expenses, so the list starts on the day of the cutover.


class MoneySource(models.TextChoices):
    """Where money out was taken from (lc-up's "Qayerdan olinganligi"): the kassa (the till) or the account."""

    KASSA = "kassa", "Kassa"
    HISOB = "hisob", "Hisob"


class ExpenseCategory(models.Model):
    """A kind of expense (lc-up's "Xarajat turi"): a list whoever keeps the expenses edits. Retired, never deleted, so
    an old row keeps the category it was entered under."""

    name = models.CharField(max_length=80, unique=True)
    retired_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Expense(models.Model):
    """Money the centre paid out. Never edited and never deleted: a wrong row is voided with a reason and stays in
    the archive, like a payment."""

    day = models.DateField(db_index=True)
    #: Whole so'm, above zero.
    amount = models.PositiveBigIntegerField()
    category = models.ForeignKey(ExpenseCategory, on_delete=models.PROTECT, related_name="expenses")
    method = models.CharField(max_length=60, choices=PaymentMethod.choices)
    #: Where the money was taken from (lc-up's "Qayerdan olinganligi"): the kassa, or the account. lc-up's own rows all
    #: say "kassa"; ``db_default`` so a release still running without this column keeps writing rows.
    source = models.CharField(
        max_length=10, choices=MoneySource.choices, default=MoneySource.KASSA, db_default=MoneySource.KASSA
    )
    #: The fixed expense this row pays for one month ("Shu oy to'landi"), else empty.
    fixed = models.ForeignKey("FixedExpense", null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    #: Who spent it (lc-up's "Hodim"); their name as it was then, for when the account is gone.
    spent_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    spent_by_name = models.CharField(max_length=200, blank=True, default="")
    #: What it was for (lc-up's "Sabab").
    reason = models.CharField(max_length=300)
    #: The form's own id: a double click, or a retry after a lost answer, is one row.
    request_id = models.UUIDField(unique=True)
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    void_reason = models.CharField(max_length=300, blank=True, default="")

    class Meta:
        ordering = ["-day", "-id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="billing_expense_amount_positive")]


# ── Moliya like lc-up (part 3 of leaving lc-up; plan moliya/PLAN.md, approved 2026-12-02) ─────────────────────────────
# Salaries, bonuses and fines, extra income, fixed expenses, the kassa's transfers and opening, dated discounts and the
# debtors' notes. Each money row is written once from a form (``request_id``), never edited and never deleted: a wrong
# row is voided with a reason and stays in the archive.


class _Voidable(models.Model):
    request_id = models.UUIDField(unique=True)
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    void_reason = models.CharField(max_length=300, blank=True, default="")

    class Meta:
        abstract = True


class SalaryPayment(_Voidable):
    """A salary paid to a member of staff (lc-up's "Ish haqi"). lc-up's own rows keep the name it showed; an account
    is linked only when exactly one staff account has that full name."""

    staff = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    staff_name = models.CharField(max_length=200)
    day = models.DateField(db_index=True)
    amount = models.PositiveBigIntegerField()
    method = models.CharField(max_length=60, choices=PaymentMethod.choices)
    source = models.CharField(max_length=10, choices=MoneySource.choices, default=MoneySource.KASSA)
    note = models.CharField(max_length=300, blank=True, default="")
    #: Who entered it, as lc-up wrote it, for lc-up's rows (``created_by`` is empty for those).
    created_by_name = models.CharField(max_length=200, blank=True, default="")

    class Meta:
        ordering = ["-day", "-id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="billing_salary_amount_positive")]


class AdjustmentKind(models.TextChoices):
    BONUS = "bonus", "Bonus"
    FINE = "jarima", "Jarima"


class StaffAdjustment(_Voidable):
    """A bonus or a fine for a member of staff (lc-up's "Bonus va jarima")."""

    staff = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    staff_name = models.CharField(max_length=200)
    kind = models.CharField(max_length=10, choices=AdjustmentKind.choices)
    day = models.DateField(db_index=True)
    amount = models.PositiveBigIntegerField()
    reason = models.CharField(max_length=300)

    class Meta:
        ordering = ["-day", "-id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="billing_adjustment_amount_positive")]


class ProductType(models.Model):
    """A kind of thing the centre sells besides lessons (lc-up's "Mahsulot turi"). Retired, never deleted."""

    name = models.CharField(max_length=80, unique=True)
    retired_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Product(models.Model):
    """One thing sold (lc-up's "Mahsulotlar"), at its usual price. Retired, never deleted."""

    type = models.ForeignKey(ProductType, on_delete=models.PROTECT, related_name="products")
    name = models.CharField(max_length=120)
    price = models.PositiveBigIntegerField(default=0)
    retired_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class ExtraIncome(_Voidable):
    """Money in that is not a student's payment (lc-up's "Qo'shimcha daromadlar"). It goes into the kassa."""

    product = models.ForeignKey(Product, null=True, blank=True, on_delete=models.PROTECT, related_name="incomes")
    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    buyer_name = models.CharField(max_length=200, blank=True, default="")
    day = models.DateField(db_index=True)
    amount = models.PositiveBigIntegerField()
    method = models.CharField(max_length=60, choices=PaymentMethod.choices)
    note = models.CharField(max_length=300, blank=True, default="")

    class Meta:
        ordering = ["-day", "-id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="billing_income_amount_positive")]


class FixedExpense(models.Model):
    """An expense that comes every month (lc-up's "O'zgarmas"): rent, internet. Paying it for a month writes an
    ordinary ``Expense`` linked here, at most one live one a month."""

    name = models.CharField(max_length=120)
    category = models.ForeignKey(ExpenseCategory, on_delete=models.PROTECT, related_name="fixed_expenses")
    amount = models.PositiveBigIntegerField()
    retired_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["name"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="billing_fixed_amount_positive")]

    def __str__(self) -> str:
        return self.name


class TransferKind(models.TextChoices):
    """lc-up's "O'tkazmalar" kinds. Which pot each moves money in and out of is ``kassa.TRANSFER_MOVES``, alone."""

    TAKE = "olish", "Pul olish"
    PUT = "qoyish", "Pul qo'yish"
    TO_ACCOUNT = "hisobga", "Kassadagi pulni hisobga o'tkazish"
    CONVERT = "konvert", "Konvert"


class CashTransfer(_Voidable):
    """Money moved between the kassa and the account, taken out or put in (lc-up's "O'tkazmalar ro'yhati")."""

    kind = models.CharField(max_length=10, choices=TransferKind.choices)
    day = models.DateField(db_index=True)
    amount = models.PositiveBigIntegerField()
    method = models.CharField(max_length=60, choices=PaymentMethod.choices)
    #: A conversion's other method (cash into the bank, say); empty for every other kind.
    to_method = models.CharField(max_length=60, choices=PaymentMethod.choices, blank=True, default="")
    staff = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    staff_name = models.CharField(max_length=200, blank=True, default="")
    reason = models.CharField(max_length=300, blank=True, default="")

    class Meta:
        ordering = ["-day", "-id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="billing_transfer_amount_positive")]


class KassaOpening(models.Model):
    """One row: the six numbers lc-up's Kassa page showed on cutover day (owner, 2026-12-02: "lc-up'dagi raqamni
    kiritamiz"). The balances start from them on ``on_day``; everything dated from that day on is added."""

    on_day = models.DateField()
    kassa_cash = models.BigIntegerField(default=0)
    kassa_card = models.BigIntegerField(default=0)
    kassa_bank = models.BigIntegerField(default=0)
    hisob_cash = models.BigIntegerField(default=0)
    hisob_card = models.BigIntegerField(default=0)
    hisob_bank = models.BigIntegerField(default=0)
    entered_at = models.DateTimeField(default=timezone.now)
    entered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    #: Earlier numbers a replacement wrote over, with who, when and why.
    replaced = models.JSONField(default=list, blank=True)


class SeatDiscount(models.Model):
    """A discount on one seat's monthly charge for a stretch of months (lc-up's "Chegirmalar"): an amount or a percent
    off each month the stretch touches, never below zero. Cancelled, never deleted. It changes charges only once the
    ledger is ours (``conf.ledger_is_ours``)."""

    seat = models.ForeignKey(Seat, on_delete=models.PROTECT, related_name="discounts")
    amount = models.PositiveBigIntegerField(null=True, blank=True)
    percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    reason = models.CharField(max_length=300)
    #: Whether the teacher's share is counted from the discounted price (lc-up's "O'qituvchi ulushiga").
    teacher_share = models.BooleanField(default=False)
    starts = models.DateField()
    ends = models.DateField()
    request_id = models.UUIDField(unique=True)
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    cancel_reason = models.CharField(max_length=300, blank=True, default="")

    class Meta:
        ordering = ["-starts", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=(Q(amount__isnull=False, amount__gt=0, percent__isnull=True))
                | (Q(amount__isnull=True, percent__isnull=False, percent__gt=0, percent__lte=100)),
                name="billing_discount_amount_or_percent",
            ),
            models.CheckConstraint(condition=Q(ends__gte=models.F("starts")), name="billing_discount_ends_after_start"),
        ]


class DebtorNote(models.Model):
    """What someone wrote about a debtor (lc-up's "Izoh" on Qarzdorlar): one note per account, the latest wins."""

    account = models.OneToOneField(Account, on_delete=models.CASCADE, related_name="debtor_note")
    note = models.CharField(max_length=500, blank=True, default="")
    updated_at = models.DateTimeField(default=timezone.now)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )


class TeacherPayRate(models.Model):
    """A teacher's share of what their students were charged, from a month on (owner 2026-12-09: "o'qituvchilar 35%
    oladi … 35%dan ko'proq kamroq berish mumkin"). With no row a teacher gets ``teacher_pay.DEFAULT_PERCENT``. A new row
    from a month changes that month and the ones after; earlier months keep the rate they had."""

    teacher = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    percent = models.DecimalField(max_digits=5, decimal_places=2)
    #: "YYYY-MM": the first month this rate counts for.
    since = models.CharField(max_length=7)
    set_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    set_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["teacher_id", "since"]
        constraints = [
            models.UniqueConstraint(fields=["teacher", "since"], name="billing_teacher_rate_one_per_month"),
            models.CheckConstraint(condition=Q(percent__gte=0, percent__lte=100), name="billing_teacher_rate_percent"),
        ]

    def __str__(self) -> str:
        return f"{self.teacher_id} {self.percent}% from {self.since}"

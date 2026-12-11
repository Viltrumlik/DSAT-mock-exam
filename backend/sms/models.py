from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from . import templates as T

#: What is live since #300 (owner, 2026-10-18): on, at 10:00, #64942 on days 1..freeze day − 2 and
#: #52393 ("Bugun oxirgi kun!") on the last one. ``SmsSettings`` starts as exactly this.
DEFAULT_DEBT_HOUR = 10
DEBT_HOUR_MIN, DEBT_HOUR_MAX = 8, 20
DEFAULT_BALANCE_HOUR = 10
DEFAULT_WARNING_TEMPLATE_ID = 64942
DEFAULT_LAST_DAY_TEMPLATE_ID = 52393


def default_debt_slots() -> list:
    return ["student"]


class SmsSettings(models.Model):
    """One row: the debt warning's knobs, set from /ops/sms. ``SMS_DEBT_WARNINGS_ENABLED`` (env)
    stays the master switch over ``debt_enabled`` (``sms.switchboard``).

    A pattern is copied in from ``EskizTemplate`` when an admin picks a template, so the warning
    keeps the exact text eskiz approved even if the cache row later changes or goes."""

    debt_enabled = models.BooleanField(default=True)
    debt_hour = models.PositiveSmallIntegerField(
        default=DEFAULT_DEBT_HOUR, validators=[MinValueValidator(DEBT_HOUR_MIN), MaxValueValidator(DEBT_HOUR_MAX)]
    )
    warning_template_id = models.PositiveIntegerField(default=DEFAULT_WARNING_TEMPLATE_ID)
    warning_pattern = models.TextField(default=T.DEBT_WARNING.text)
    warning_slots = models.JSONField(default=default_debt_slots)
    last_day_template_id = models.PositiveIntegerField(default=DEFAULT_LAST_DAY_TEMPLATE_ID)
    last_day_pattern = models.TextField(default=T.DEBT_LAST_DAY.text)
    last_day_slots = models.JSONField(default=default_debt_slots)
    #: The balance SMS (owner, 2026-11-25; db_default for the same deploy reason as ``EskizTemplate.alias``): off until the owner switches it on, at its own hour. Its two templates
    #: are empty until picked in /ops/sms → Balance: nothing is sent without an approved text.
    balance_enabled = models.BooleanField(default=False, db_default=False)
    balance_hour = models.PositiveSmallIntegerField(
        default=DEFAULT_BALANCE_HOUR, db_default=DEFAULT_BALANCE_HOUR, validators=[MinValueValidator(DEBT_HOUR_MIN), MaxValueValidator(DEBT_HOUR_MAX)]
    )
    low_template_id = models.PositiveIntegerField(null=True, blank=True)
    low_pattern = models.TextField(blank=True, default="", db_default="")
    low_slots = models.JSONField(default=list, db_default=[])
    frozen_template_id = models.PositiveIntegerField(null=True, blank=True)
    frozen_pattern = models.TextField(blank=True, default="", db_default="")
    frozen_slots = models.JSONField(default=list, db_default=[])
    #: The welcome SMS (owner, 2026-12-09; ``sms.welcome``): the site, the login and the first password, once, after a
    #: new student's first payment. Off until the owner switches it on, and nothing is sent before a template is picked.
    welcome_enabled = models.BooleanField(default=False, db_default=False)
    #: Only payments recorded after this count. Moved to "now" by every tick while the welcome is off, and by the
    #: switch, so turning it on never reaches back to the payments made before.
    welcome_since = models.DateTimeField(null=True, blank=True)
    welcome_template_id = models.PositiveIntegerField(null=True, blank=True)
    welcome_pattern = models.TextField(blank=True, default="", db_default="")
    welcome_slots = models.JSONField(default=list, db_default=[])
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    #: Null until a person changes something: the row is created lazily with the live defaults.
    updated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "sms_settings"

    def save(self, *args, **kwargs):
        self.pk = 1  # one row, whoever constructs it
        super().save(*args, **kwargs)

    @classmethod
    def get(cls) -> "SmsSettings":
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class EskizTemplate(models.Model):
    """eskiz's templates as ``GET /user/templates`` last listed them (``sms.eskiz_templates.sync``).

    ``pattern`` is eskiz's moderated ``template`` (``%w``/``%d`` slots) — what a text must match;
    ``original`` is the ``original_text`` that was submitted. A row eskiz stops listing is kept
    with status ``gone``, so a campaign or setting that named it still reads."""

    STATUS_SERVICE = "service"
    STATUS_REKLAMA = "reklama"  # usable, at the advertising price
    STATUS_MODERATION = "moderation"
    STATUS_INPROCCESS = "inproccess"  # eskiz's own spelling
    STATUS_REJECTED = "rejected"
    STATUS_GONE = "gone"
    USABLE_STATUSES = (STATUS_SERVICE, STATUS_REKLAMA)

    eskiz_id = models.PositiveIntegerField(unique=True)
    # The panel's own name for it. ``sync`` writes only eskiz's fields, so it never touches this.
    # ``db_default`` here and on the campaign's two fields below is deploy safety: the deploy migrates
    # first while the old code still runs, and its INSERTs do not name the new columns.
    alias = models.CharField(max_length=80, blank=True, default="", db_default="")
    pattern = models.TextField(blank=True, default="")
    original = models.TextField(blank=True, default="")
    status = models.CharField(max_length=16, db_index=True)
    synced_at = models.DateTimeField()
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    submitted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "sms_eskiz_templates"
        ordering = ["-eskiz_id"]

    def __str__(self) -> str:
        return f"#{self.eskiz_id} [{self.status}]"

    @property
    def usable(self) -> bool:
        return self.status in self.USABLE_STATUSES

    @property
    def label(self) -> str:
        return self.alias or f"#{self.eskiz_id}"


class SmsCampaign(models.Model):
    """One manual send ("jo'natma") from /ops/sms. The pattern is a snapshot taken at create; the
    recipients are resolved when it goes out (``sms.campaigns``), so a debtor who paid meanwhile
    is skipped."""

    STATUS_SCHEDULED = "SCHEDULED"
    STATUS_SENDING = "SENDING"
    STATUS_DONE = "DONE"
    STATUS_CANCELLED = "CANCELLED"
    STATUS_FAILED = "FAILED"
    STATUS_CHOICES = [
        (STATUS_SCHEDULED, "Scheduled"),
        (STATUS_SENDING, "Sending"),
        (STATUS_DONE, "Done"),
        (STATUS_CANCELLED, "Cancelled"),
        (STATUS_FAILED, "Failed"),
    ]

    AUDIENCE_STUDENT = "student"
    AUDIENCE_GROUP = "group"
    AUDIENCE_DEBTORS = "debtors"
    AUDIENCE_FILTER = "filter"
    AUDIENCE_CHOICES = [
        (AUDIENCE_STUDENT, "Students"),
        (AUDIENCE_GROUP, "Group"),
        (AUDIENCE_DEBTORS, "Debtors"),
        (AUDIENCE_FILTER, "Filter"),
    ]

    template_eskiz_id = models.PositiveIntegerField()
    pattern = models.TextField()
    original = models.TextField(blank=True, default="")
    #: One per slot: ``student`` | ``debt`` | ``text``.
    slot_roles = models.JSONField(default=list)
    #: One per slot: the typed value of a ``text`` slot, "" for the others.
    slot_texts = models.JSONField(default=list)
    audience = models.CharField(max_length=10, choices=AUDIENCE_CHOICES)
    #: User ids (student), classroom ids (group) or [] (debtors, filter).
    audience_ids = models.JSONField(default=list, blank=True)
    #: ``campaigns.clean_filter``'s lists: subjects, levels, branches, days. Only for a filter audience.
    audience_filter = models.JSONField(default=dict, db_default={}, blank=True)
    #: People taken out by hand: skipped under ``excluded``, whatever the audience.
    excluded_user_ids = models.JSONField(default=list, db_default=[], blank=True)
    scheduled_at = models.DateTimeField()
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_SCHEDULED, db_index=True)
    #: Filled at send time: {sent, failed, rejected, uncertain, errors, skipped: {reason: [{user_id, name}]}}.
    result = models.JSONField(default=dict, blank=True)
    error = models.CharField(max_length=400, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "sms_campaigns"
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["status", "scheduled_at"])]

    def __str__(self) -> str:
        return f"campaign {self.pk} {self.audience}: {self.status}"


class SmsMessage(models.Model):
    """One SMS we asked eskiz to send: the log, and — by its unique (kind, day, key) — the claim that
    stops a second one. The row is written BEFORE the request leaves, so a run that dies half-way
    never sends the same SMS again on a re-run."""

    KIND_DEBT_WARNING = "debt_warning"
    KIND_CAMPAIGN = "campaign"
    KIND_TEST = "test"
    KIND_BALANCE_LOW = "balance_low"
    KIND_BALANCE_FROZEN = "balance_frozen"
    KIND_WELCOME = "welcome"
    KIND_CHOICES = [
        (KIND_DEBT_WARNING, "Debt warning"),
        (KIND_CAMPAIGN, "Campaign"),
        (KIND_TEST, "Test"),
        (KIND_BALANCE_LOW, "Balance low"),
        (KIND_BALANCE_FROZEN, "Frozen for debt"),
        (KIND_WELCOME, "Welcome"),
    ]

    STATUS_PENDING = "PENDING"  # claimed; the request is about to leave
    STATUS_SENT = "SENT"  # eskiz took it; delivery not known yet
    STATUS_DELIVERED = "DELIVERED"
    STATUS_UNDELIVERED = "UNDELIVERED"  # the operator gave up: blacklist, phone off for 24 h, …
    STATUS_REJECTED = "REJECTED"  # eskiz refused it and would again: not an approved text, a bad number
    STATUS_FAILED = "FAILED"  # it never left, and may go again: eskiz not reached, or no balance
    STATUS_UNCERTAIN = "UNCERTAIN"  # the request left and no answer came: it may have been sent
    STATUS_CHOICES = [
        (STATUS_PENDING, "Pending"),
        (STATUS_SENT, "Sent"),
        (STATUS_DELIVERED, "Delivered"),
        (STATUS_UNDELIVERED, "Undelivered"),
        (STATUS_REJECTED, "Rejected"),
        (STATUS_FAILED, "Failed"),
        (STATUS_UNCERTAIN, "Uncertain"),
    ]

    kind = models.CharField(max_length=24, choices=KIND_CHOICES)
    #: The local day it went out on — one warning per student per day.
    run_on = models.DateField()
    #: Who the day's limit counts: "student:<lc-up id>", "phone:<998…>" or, for a test, "test:<random>".
    dedupe_key = models.CharField(max_length=64)
    phone = models.CharField(max_length=12)
    text = models.TextField()
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    lcup_student_id = models.PositiveIntegerField(null=True, blank=True)
    campaign = models.ForeignKey(
        SmsCampaign, null=True, blank=True, on_delete=models.SET_NULL, related_name="messages"
    )
    #: The admin who sent it from /ops/sms (a campaign, a test); null for the scheduled warning.
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default=STATUS_PENDING, db_index=True)
    #: eskiz's id for the request (a UUID) — what its delivery status is read by.
    request_id = models.CharField(max_length=64, blank=True, default="")
    #: eskiz's own last word on delivery (DELIVERED, EXPIRED, ACCEPTED, …).
    eskiz_status = models.CharField(max_length=32, blank=True, default="")
    parts = models.PositiveSmallIntegerField(null=True, blank=True)
    #: The eskiz template the text was filled from (null on rows from before 2026-11, and a test of free text).
    template_eskiz_id = models.PositiveIntegerField(null=True, blank=True, db_index=True)
    #: so'm per part when it was claimed (``switchboard.price_per_part``), so a later price leaves past costs alone.
    unit_price = models.PositiveIntegerField(null=True, blank=True)
    error = models.CharField(max_length=400, blank=True, default="")
    #: 1, plus one for every later run that sent a FAILED one (it never left) again, unless that one
    #: was refused for want of balance: no operator saw it, so the next send is not another try.
    attempts = models.PositiveSmallIntegerField(default=1)
    sent_at = models.DateTimeField(null=True, blank=True)
    checked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "sms_messages"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["kind", "run_on", "dedupe_key"], name="uniq_sms_per_day"),
        ]
        indexes = [models.Index(fields=["status", "sent_at"])]

    def __str__(self) -> str:
        return f"{self.kind} {self.run_on} {self.dedupe_key}: {self.status}"


class BalanceNotice(models.Model):
    """Once per occurrence (owner, 2026-11-25): a low balance is told once per dip, a debt freeze once per freeze;
    each is armed again when it clears."""

    account = models.OneToOneField("billing.Account", on_delete=models.CASCADE, related_name="balance_notice")
    low_armed = models.BooleanField(default=True)
    frozen_armed = models.BooleanField(default=True)
    low_sent_at = models.DateTimeField(null=True, blank=True)
    frozen_sent_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "sms_balance_notices"

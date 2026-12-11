"""The welcome SMS (owner, 2026-12-09): a new student's first payment brings one SMS with the site, their login and
their first password ("eskizga yangi sms qilish kerak, bizga yangi kelgan birinchi to'lov qilgan o'quvchiga:
mastersat.uz linki, login, parol").

What the text can honestly hold. Passwords here are hashed, so it can never be the student's own. An account the
lc-up sync or the desk made signs in the first time with its phone and that phone's last four digits
(``lcup.auth_backend``), and must then choose a password before anything else opens (``lcup.claims``). So the login is
the phone and the password those four digits, only while that first sign-in is still open; the SMS keeps the code
working ``CLAIM_DAYS`` from the day it goes out. Someone who has already chosen a password gets no SMS: they are in
already, and a text without a password would be a second template to moderate and pay for, saying nothing they need.

Who. Watched from the ledger's own rows, as the other automatic SMS are. A payment is a ``PAYMENT`` entry, written by
``billing.shadow.mirror_payments`` while lc-up is the master and by ``billing.ledger.enter_money`` after the cutover,
so one rule covers both. An account is welcomed when every payment it has (voided ones too) was recorded after the
switch came on (``welcome_since``) and made within the last ``FRESH_DAYS``, and nothing says it is an old student: no
opening balance, no seat carried over at the ledger's opening, no payment lc-up took before the ledger opened.

Once. To the phone the account signs in with, once per student ever: a welcome that left (anything but FAILED) is
never sent again, and one that never left is tried again an hour later, within the same days. Sent 08:00–20:59 only;
a payment at night is welcomed in the morning. Everything goes out through ``delivery.deliver``, so it is logged in
the journal like every other SMS.
"""

from __future__ import annotations

import logging
from collections import Counter
from dataclasses import dataclass, field
from datetime import timedelta

from django.core.cache import cache
from django.db.models import Q
from django.utils import timezone

from access import constants as C
from billing.models import Account, BillingState, Entry, EntryKind, PastPayment, Span
from lcup.accounts import CLAIM_DAYS
from lcup.models import AccountClaim, LcupPayment
from lcup.phones import normalize_phone

from . import forbidden, switchboard
from . import templates as T
from .delivery import deliver
from .models import DEBT_HOUR_MAX, DEBT_HOUR_MIN, SmsMessage, SmsSettings

logger = logging.getLogger("sms.welcome")

#: One run at a time: two ticks never welcome the same student twice.
RUNNING_KEY = "sms:welcome-running"
#: How recent a first payment must be. Older than this, the student has been studying a week already.
FRESH_DAYS = 7
#: More welcomes than this in one tick is not a normal day (a mass re-post of payments, a wrong switch): nothing is
#: sent and a person looks first. Turning the welcome off and on again drops what is waiting.
MAX_PER_RUN = 30
#: A welcome that never left (FAILED: eskiz not reached, no balance) is tried again no sooner than this.
RETRY_AFTER = timedelta(hours=1)


@dataclass(frozen=True)
class Welcome:
    account: Account
    user: object
    claim: AccountClaim
    phone: str
    values: dict

    @property
    def dedupe_key(self) -> str:
        return f"user:{self.user.pk}"


@dataclass
class Plan:
    welcomes: list = field(default_factory=list)
    skipped: Counter = field(default_factory=Counter)
    blocked: str = ""


def _accounts_paid_since(since, now):
    """The accounts with a live payment of money (more than nothing) recorded since ``since`` (and within FRESH_DAYS)
    for a day within FRESH_DAYS."""
    today = timezone.localdate(now)
    start = max(since, now - timedelta(days=FRESH_DAYS))
    ids = (
        Entry.objects.filter(
            kind=EntryKind.PAYMENT, voided_at__isnull=True, amount__gt=0, created_at__gte=start,
            day__gte=today - timedelta(days=FRESH_DAYS),
        )
        .order_by()  # Entry's own ordering would put day and id into the DISTINCT
        .values_list("account_id", flat=True)
        .distinct()
    )
    return Account.objects.filter(pk__in=list(ids)).select_related("user").order_by("pk")


def paid_before(account, since, now) -> bool:
    """Whether a payment of this account, voided ones included, was recorded before ``since`` or is for a day older
    than FRESH_DAYS: then today's is not the first, or the first is history (a voided and re-written lc-up payment
    keeps its old day). lc-up's own rows answer the same, in case one is not copied into the ledger yet."""
    oldest = timezone.localdate(now) - timedelta(days=FRESH_DAYS)
    if account.entries.filter(kind=EntryKind.PAYMENT).filter(Q(created_at__lt=since) | Q(day__lt=oldest)).exists():
        return True
    if not account.lcup_student_id:
        return False
    return (
        LcupPayment.objects.filter(lcup_student_id=account.lcup_student_id, amount__gt=0)
        .exclude(kind="refund")
        .filter(Q(created_in_lcup__lt=since) | Q(paid_on__lt=oldest))
        .exists()
    )


def is_old_student(account) -> bool:
    """Anything that says this person studied here before the ledger knew them: an opening balance, a seat carried
    over at the opening (its span holds ``opening_month``), a payment lc-up took before the opening (copied into
    ``PastPayment``, or still in ``LcupPayment`` at or below the opening's last id)."""
    if account.entries.filter(kind=EntryKind.OPENING).exists():
        return True
    if Span.objects.filter(seat__account=account).exclude(opening_month="").exists():
        return True
    past = Q(account=account)
    if account.lcup_student_id:
        past |= Q(lcup_student_id=account.lcup_student_id)
    if account.user_id:
        past |= Q(user_id=account.user_id)
    if PastPayment.objects.filter(past).exists():
        return True
    if account.lcup_student_id:
        top = BillingState.get().opening_max_payment_id or 0
        if LcupPayment.objects.filter(lcup_student_id=account.lcup_student_id, lcup_payment_id__lte=top).exists():
            return True
    return False


def first_sign_in(user) -> tuple[AccountClaim | None, str]:
    """The open first-sign-in claim the SMS can give the code of, or None and why not."""
    claim = AccountClaim.objects.filter(user_id=user.pk).first()
    if user.has_usable_password() or (claim is not None and claim.password_set_at is not None):
        return None, "already_signed_in"
    if claim is None:
        return None, "no_first_password"
    if claim.locked_at is not None:
        return None, "code_locked"  # five wrong codes: the admin gives a one-time password from the person's page
    return claim, ""


def _already_welcomed(user, now) -> str:
    rows = SmsMessage.objects.filter(kind=SmsMessage.KIND_WELCOME, dedupe_key=f"user:{user.pk}")
    if rows.exclude(status=SmsMessage.STATUS_FAILED).exists():
        return "already_welcomed"
    if rows.filter(updated_at__gt=now - RETRY_AFTER).exists():
        return "retry_later"
    return ""


def _name_suffix(row) -> str:
    try:
        template = switchboard.welcome_template(row)
    except T.TemplateError:
        return ""
    if not row.welcome_template_id or T.ROLE_STUDENT not in template.slots:
        return ""
    return switchboard.name_suffix(row.welcome_template_id, template)


def values_for(account, user, phone: str, suffix: str = "") -> dict:
    """What fills the slots: the name (up to four words, with what follows it in the template), the login as the
    phone's nine local digits — the sign-in takes them as they are — and the first password, its last four."""
    name = (account.name or "").split() or user.get_full_name().split() or ["O'quvchi"]
    return {"student": " ".join(name[:4]) + suffix, "login": phone[3:], "password": phone[-4:]}


def plan(now, *, since=None, row: SmsSettings | None = None) -> Plan:
    """Who would be welcomed now, and why not the others. Writes nothing. ``since`` defaults to the switch's line;
    a report may pass an earlier one to see who the last days would have brought."""
    row = row or switchboard.current()
    since = since or row.welcome_since or now
    result = Plan()
    suffix = _name_suffix(row)
    for account in _accounts_paid_since(since, now):
        try:
            user = account.user
            if user is None:
                result.skipped["no_account"] += 1  # lc-up's student is not linked to a site account yet
                continue
            if not user.is_active or user.role not in C.LEARNER_ROLES:
                result.skipped["not_a_learner"] += 1
                continue
            if paid_before(account, since, now):
                result.skipped["not_first_payment"] += 1
                continue
            if is_old_student(account):
                result.skipped["old_student"] += 1
                continue
            if why := _already_welcomed(user, now):
                result.skipped[why] += 1
                continue
            claim, why = first_sign_in(user)
            if claim is None:
                result.skipped[why] += 1
                continue
            phone = normalize_phone(claim.phone)
            if not phone:
                result.skipped["no_phone"] += 1
                continue
            if AccountClaim.objects.filter(phone=claim.phone, password_set_at__isnull=True).exclude(pk=claim.pk).exists():
                # Two open first sign-ins on one phone (siblings on a parent's, from before the desk refused it): the
                # sign-in would pick either, so neither gets the code; the admin gives each a one-time password.
                result.skipped["shared_phone"] += 1
                continue
            result.welcomes.append(Welcome(account, user, claim, phone, values_for(account, user, phone, suffix)))
        except Exception as exc:  # the type only: the message may quote a phone
            logger.warning("welcome plan for account %s went wrong: %s", account.pk, type(exc).__name__)
            result.skipped["error"] += 1
    if len(result.welcomes) > MAX_PER_RUN:
        result.blocked = (
            f"{len(result.welcomes)} ta xush kelibsiz SMS birdaniga — {MAX_PER_RUN} tadan ko'p: avval odam tekshirsin"
        )
    return result


def keep_code_open(claim, now) -> None:
    """The code the SMS gives works ``CLAIM_DAYS`` from today, as the admin's "reissue" makes it: a claim made with
    the account weeks before the first payment would otherwise have run out. Never for a claim a password closed or
    wrong codes locked."""
    until = now + timedelta(days=CLAIM_DAYS)
    AccountClaim.objects.filter(
        pk=claim.pk, password_set_at__isnull=True, locked_at__isnull=True, expires_at__lt=until
    ).update(expires_at=until)


def send(client, now, *, row: SmsSettings | None = None) -> dict:
    """Welcome everyone the plan names. One going wrong does not stop the rest."""
    row = row or switchboard.current()
    planned = plan(now, row=row)
    counts: dict = {"skipped": dict(planned.skipped)}
    if planned.blocked:
        logger.warning("welcome SMS blocked: %s", planned.blocked)
        return {**counts, "blocked": planned.blocked}
    template = switchboard.welcome_template(row)
    today = timezone.localdate(now)
    for welcome in planned.welcomes:
        try:
            text = T.render(template, welcome.values)
            text, flagged = forbidden.scrub(client, text, welcome.account.name or welcome.user.get_full_name())
            if text is None:  # eskiz forbids a word in it: not sent; the next tick asks again
                logger.warning("welcome SMS for user %s: eskiz forbids the text (%s)", welcome.user.pk, flagged)
                counts["forbidden_text"] = counts.get("forbidden_text", 0) + 1
                continue
            keep_code_open(welcome.claim, now)
            msg = deliver(
                client, kind=SmsMessage.KIND_WELCOME, run_on=today, dedupe_key=welcome.dedupe_key, phone=welcome.phone,
                text=text, user=welcome.user, lcup_student_id=welcome.account.lcup_student_id,
                template_eskiz_id=row.welcome_template_id,
            )
        except Exception as exc:  # the type only: the message may quote the phone
            logger.warning("welcome SMS for user %s went wrong: %s", welcome.user.pk, type(exc).__name__)
            counts["error"] = counts.get("error", 0) + 1
            continue
        outcome = "already_sent" if msg is None else msg.status.lower()
        counts[outcome] = counts.get(outcome, 0) + 1
    return counts


def tick(now) -> dict:
    """Every ten minutes. While anything is off it only moves ``welcome_since`` to now; on, inside the hours, it sends.
    Returns ``send``'s counts with ``sent`` always present, or ``{"skipped": why}``."""
    row = switchboard.current()
    if why := switchboard.welcome_off_reason(row):
        SmsSettings.objects.filter(pk=row.pk).update(welcome_since=now)
        return {"skipped": why}
    if row.welcome_since is None:  # switched on before any tick saw it off: start the line here
        SmsSettings.objects.filter(pk=row.pk).update(welcome_since=now)
        return {"skipped": "starting"}
    if not DEBT_HOUR_MIN <= timezone.localtime(now).hour <= DEBT_HOUR_MAX:
        return {"skipped": "not the hours"}
    if not cache.add(RUNNING_KEY, "1", timeout=10 * 60):
        return {"skipped": "already running"}
    try:
        from . import eskiz

        counts = send(eskiz.default_client(), now, row=row)
    finally:
        cache.delete(RUNNING_KEY)
    counts.setdefault("sent", 0)
    return counts

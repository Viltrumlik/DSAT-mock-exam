"""The SMS before the debt freeze (owner, 2026-10-18).

"oyning boshidan 5-chisigacha ogohlantirilsin 6-kun shunchaki muzlatilsin sms jo'natish shart emas
6-kuni. lekin 5kun yuborish kerak": on every day of the month before ``debt_freeze_day()`` (1–5),
at 10:00, everyone the freeze would take that day gets one SMS on the phone lc-up holds for them —
usually a parent's. On the freeze day and after: nothing.

Who: exactly :func:`lcup.finance.freezable` — a linked learner who owes, is not frozen (an
already-frozen student is not warned: owner), is not exempt and is still in lc-up. Nobody, when:

* the freeze is switched off — the SMS would promise a freeze that is not coming;
* the warning is switched off — ``SMS_DEBT_WARNINGS_ENABLED`` (env, the master) or /ops/sms
  (``sms.switchboard``); the list is still worked out, so the panel can show who would get one;
* the templates set in /ops/sms are missing, do not fit their slots, or fill a slot with anything
  but the student's name and debt (nothing is typed into a warning that goes to every debtor);
* more than MAX_PER_RUN would get one — lc-up answering with wrong balances; a person looks first.

The texts, the hour and the switch live in ``SmsSettings`` since the panel (#64942 / #52393, 10:00
until an admin changes them).

And not a student whose balance is older than STALE_AFTER: lc-up's sync stopped, and they may have
paid. One SMS per student per day; when the text names nobody, one per phone, so siblings sharing
a parent's phone do not get the same words twice.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta

from django.utils import timezone

from access import constants as C
from lcup.conf import debt_freeze_day, debt_freeze_enabled
from lcup.finance import freezable
from lcup.models import LcupStudentLink
from lcup.phones import normalize_phone

from . import forbidden, switchboard
from . import templates as T
from .delivery import deliver
from .models import SmsMessage

logger = logging.getLogger("sms.debt_warnings")

STALE_AFTER = timedelta(hours=24)
#: Above every linked learner (250 on 2026-11-01), so only lc-up's numbers going wrong can reach it.
#: At 150 it held back the first real run: lc-up charges the month on the 1st, and 195 owed at once.
MAX_PER_RUN = 300
#: How far back /ops/sms lists the runs.
RUNS_DAYS = 60
#: eskiz bills what it took (or may have): not what never left (FAILED) or what it refused (REJECTED).
UNBILLED = frozenset({SmsMessage.STATUS_FAILED, SmsMessage.STATUS_REJECTED})
SWITCHED_OFF = "qarz eslatmasi o'chirilgan"


@dataclass
class Warning:
    link: LcupStudentLink
    phone: str
    text: str
    dedupe_key: str


@dataclass
class Plan:
    warnings: list = field(default_factory=list)
    skipped: dict = field(default_factory=dict)
    blocked: str = ""
    #: The eskiz template the day's warnings are filled from; recorded on each SMS.
    template_id: int | None = None


def is_warning_day(day) -> bool:
    return day.day < debt_freeze_day()


def is_last_day(day) -> bool:
    return day.day == debt_freeze_day() - 1


def switched_on() -> bool:
    """Whether a warning can go out at all: env, the panel and the freeze itself all on."""
    return switchboard.debt_enabled() and debt_freeze_enabled()


def next_warning_day(today):
    """Today when it is a warning day, else the 1st of next month; None when no day is (freeze day 1)."""
    if debt_freeze_day() <= 1:
        return None
    if is_warning_day(today):
        return today
    return date(today.year + (today.month == 12), today.month % 12 + 1, 1)


def following_warning_day(day):
    """The warning day after ``day``: tomorrow inside the warning days, else the 1st of next month."""
    if debt_freeze_day() <= 1:
        return None
    tomorrow = day + timedelta(days=1)
    if tomorrow.month == day.month and is_warning_day(tomorrow):
        return tomorrow
    return date(day.year + (day.month == 12), day.month % 12 + 1, 1)


def _template_for(today, row):
    """(template, eskiz id) — days 1..freeze day − 2 the warning, the last day before the freeze its
    own ("Bugun oxirgi kun!"). Raises ``TemplateError`` when a pattern and its slots disagree."""
    warning, last_day = switchboard.debt_templates(row)
    if is_last_day(today):
        return last_day, row.last_day_template_id
    return warning, row.warning_template_id


def _values(link, suffix: str) -> dict:
    name = link.name.split() or link.user.get_full_name().split()
    return {
        # As lc-up's own SMS names the student. eskiz moderated "(STUDENT), sizda" into "%w{1,4} sizda",
        # so the comma (or whatever followed the placeholder) travels inside the name's words.
        "student": " ".join(name[:4]) + suffix,
        "debt": int(abs(link.balance)),
    }


def plan(now, *, today=None) -> Plan:
    """Who would be warned at ``now``. ``today`` previews another day's list (the report command,
    /ops/sms); the balance's age is always measured from ``now``."""
    today = today or timezone.localdate(now)
    row = switchboard.current()
    try:
        template, template_id = _template_for(today, row)
    except T.TemplateError:
        return Plan(blocked="qarz shablonlari o'z joylariga mos emas: /ops/sms da ularni qayta tanlang")
    if not template.text.strip():
        return Plan(blocked="hali tasdiqlangan shablon yo'q")
    if not set(template.slots) <= switchboard.DEBT_ROLES:
        return Plan(blocked="qarz eslatmasi faqat talaba ismi va qarzni to'ldiradi: shablonni qayta tanlang")
    if not debt_freeze_enabled():
        return Plan(blocked="qarz uchun muzlatish o'chirilgan")
    if not is_warning_day(today):
        return Plan(blocked="bugun eslatma kuni emas")
    links = (
        LcupStudentLink.objects.filter(user__isnull=False, user__role__in=C.LEARNER_ROLES, balance__lt=0)
        .select_related("user")
        .order_by("lcup_student_id")
    )
    suffix = switchboard.name_suffix(template_id, template)
    warnings, skipped, taken = [], defaultdict(int), set()
    for link in links:
        if not freezable(link):
            skipped["not_freezable"] += 1
            continue
        if int(abs(link.balance)) == 0:  # -0.40 would read "0 so'm qarz"
            skipped["under_one_sum"] += 1
            continue
        if link.balance_seen_at is None or link.balance_seen_at < now - STALE_AFTER:
            skipped["stale_balance"] += 1
            continue
        phone = normalize_phone(link.phone)
        if not phone:
            skipped["no_phone"] += 1
            continue
        key = f"student:{link.lcup_student_id}" if template.names_a_student else f"phone:{phone}"
        if key in taken:
            skipped["same_phone"] += 1
            continue
        try:
            text = T.render(template, _values(link, suffix))
        except T.TemplateError:
            logger.warning("debt warning for lc-up student %s: the text could not be filled", link.lcup_student_id)
            skipped["bad_text"] += 1
            continue
        taken.add(key)
        warnings.append(Warning(link, phone, text, key))
    result = Plan(warnings, dict(skipped), template_id=template_id)
    if not switchboard.debt_enabled(row):
        result.blocked = SWITCHED_OFF
    elif len(warnings) > MAX_PER_RUN:
        result.blocked = f"{len(warnings)} ta eslatma {MAX_PER_RUN} tadan ko'p: avval lc-up balanslarini odam tekshiradi"
    return result


#: eskiz's word for an accepted SMS the mobile operator then turned down (``dlr_state``).
OPERATOR_REJECTED = ("REJECTED", "REJECTD")
#: An operator rejection waits this long before its one more try (the 10:30 status check finds it).
RESEND_AFTER = timedelta(minutes=30)


def _owed_one_more_try(run_on, now):
    return SmsMessage.objects.filter(
        kind=SmsMessage.KIND_DEBT_WARNING, run_on=run_on, status=SmsMessage.STATUS_UNDELIVERED,
        eskiz_status__in=OPERATOR_REJECTED, attempts=1, sent_at__lte=now - RESEND_AFTER,
    )


def owes_one_more_try(now) -> bool:
    """Whether a warning from today waits for its one more try: what brings the tick back after the
    retries are over, when a late top-up and "Send now" put it out after them."""
    return _owed_one_more_try(timezone.localdate(now), now).exists()


def give_operator_rejections_one_more_try(run_on, now) -> int:
    """Owner, 2026-11-01 ("Faqat qayta urinish"): a warning the operator rejected goes once more in the
    next retry run — that morning Uzmobile rejected 8 of the first 16 of a fast burst and took the
    slower ones. The row is set back to FAILED, so deliver() re-claims it (attempts 2) and sends it;
    a second rejection is final. Not a phone off for 24 h (EXPIRED), and not eskiz's own refusal at
    send (REJECTED status, e.g. "perfectum: Not allowed"): those would only fail again."""
    return _owed_one_more_try(run_on, now).update(
        status=SmsMessage.STATUS_FAILED, error="the operator rejected it; one more try"
    )


def send(client, now, *, retry_only: bool = False) -> dict:
    """``retry_only`` is the 11:00 and 12:00 runs: only the warnings an earlier run today could not
    get out (FAILED — eskiz unreachable, a refused login, no balance) go again, and once each, an
    SMS the operator rejected (``give_operator_rejections_one_more_try``); never a new one, never
    one that may have left. One student going wrong (the database, the cache) does not stop the rest."""
    run_on = timezone.localdate(now)
    retry = None
    if retry_only:
        give_operator_rejections_one_more_try(run_on, now)
        retry = set(
            SmsMessage.objects.filter(
                kind=SmsMessage.KIND_DEBT_WARNING, run_on=run_on, status=SmsMessage.STATUS_FAILED
            ).values_list("dedupe_key", flat=True)
        )
        if not retry:
            return {"skipped": {}, "blocked": "nothing to retry"}
    planned = plan(now)
    counts = {"skipped": planned.skipped}
    if planned.blocked:
        if planned.warnings and planned.blocked != SWITCHED_OFF:
            logger.warning("debt warnings held back: %s", planned.blocked)
        counts["blocked"] = planned.blocked
        return counts
    for warning in planned.warnings:
        if retry is not None and warning.dedupe_key not in retry:
            continue
        try:
            text, flagged = forbidden.scrub(client, warning.text, warning.link.name or warning.link.user.get_full_name())
            if text is None:
                logger.warning(
                    "debt warning for lc-up student %s: eskiz forbids the text (%s)", warning.link.lcup_student_id, flagged
                )
                counts["forbidden_text"] = counts.get("forbidden_text", 0) + 1
                continue
            msg = deliver(
                client, kind=SmsMessage.KIND_DEBT_WARNING, run_on=run_on, dedupe_key=warning.dedupe_key,
                phone=warning.phone, text=text, user=warning.link.user,
                lcup_student_id=warning.link.lcup_student_id, template_eskiz_id=planned.template_id,
            )
        except Exception as exc:  # the type only: the message may quote the phone
            logger.warning(
                "debt warning for lc-up student %s went wrong: %s", warning.link.lcup_student_id, type(exc).__name__
            )
            counts["error"] = counts.get("error", 0) + 1
            continue
        outcome = "already_sent" if msg is None else msg.status.lower()
        counts[outcome] = counts.get(outcome, 0) + 1
    return counts


def runs(days: int = RUNS_DAYS, *, now=None) -> list[dict]:
    """Each day the warning went out in the last ``days``, newest first: how many, how they ended, and
    what eskiz billed for them (parts as eskiz counted them, else as ``templates.parts`` does)."""
    since = timezone.localdate(now or timezone.now()) - timedelta(days=days)
    rows = SmsMessage.objects.filter(kind=SmsMessage.KIND_DEBT_WARNING, run_on__gte=since).values_list(
        "run_on", "status", "parts", "text"
    )
    by_day: dict = {}
    for run_on, status, parts, text in rows:
        day = by_day.setdefault(run_on, {"total": 0, "by_status": defaultdict(int), "parts": 0})
        day["total"] += 1
        day["by_status"][status] += 1
        if status not in UNBILLED:
            day["parts"] += parts or T.parts(text)
    price = switchboard.price_per_part()
    return [
        {
            "run_on": run_on.isoformat(),
            "total": day["total"],
            "by_status": dict(day["by_status"]),
            "parts": day["parts"],
            "cost": day["parts"] * price,
        }
        for run_on, day in sorted(by_day.items(), reverse=True)
    ]

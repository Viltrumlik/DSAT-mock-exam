from celery import shared_task
from django.core.cache import cache
from django.utils import timezone

from . import conf

#: One run at a time: the beat, a retry and "Send now" from /ops/sms are never doubled.
RUNNING_KEY = "sms:debt-warnings-running"
#: After the hour set in /ops/sms, this many hourly runs send again only what never left (FAILED).
RETRY_HOURS = 2


@shared_task(name="sms.tasks.debt_warnings_tick")
def debt_warnings_tick() -> dict:
    """Every hour at :00. At ``SmsSettings.debt_hour`` (10:00 unless /ops/sms changed it) the warning
    run; the next RETRY_HOURS hours only what that run could not get out — never a new warning, the
    owner's time is the hour he set. Days 1..LCUP_DEBT_FREEZE_DAY-1 it warns; on any other day the
    plan says "not a warning day" and nothing is sent — the day rule lives in one place, the code.

    Unless today has no warning at all: the hour was moved earlier after it had passed (10 → 9 at
    09:30), so its tick never ran. Then the first tick of the window is the day's run (a catch-up).

    After those hours, until DEBT_HOUR_MAX (the latest the panel lets a warning go), a tick is one more
    retry run only when an SMS the operator rejected is owed its one more try: it went out after the
    retries were over (a late top-up, then "Send now"). Whatever else is FAILED goes with it."""
    return _tick(timezone.now())


def _warned_today(now) -> bool:
    from .models import SmsMessage

    return SmsMessage.objects.filter(kind=SmsMessage.KIND_DEBT_WARNING, run_on=timezone.localdate(now)).exists()


def _tick(now) -> dict:
    from . import debt_warnings as warnings
    from . import switchboard
    from .models import DEBT_HOUR_MAX

    hour, start = timezone.localtime(now).hour, switchboard.current().debt_hour
    if hour == start:
        return _warn(retry_only=False)
    if start < hour <= start + RETRY_HOURS:
        return _warn(retry_only=_warned_today(now))
    if start + RETRY_HOURS < hour <= DEBT_HOUR_MAX and warnings.owes_one_more_try(now):
        return _warn(retry_only=True)
    return {"skipped": "not the hour"}


@shared_task(name="sms.tasks.debt_warnings_now")
def debt_warnings_now() -> dict:
    """"Send now" from /ops/sms: today's warning run, at once, through the same ``send``. Whatever it
    sent, today's later scheduled run finds the rows and sends nothing again."""
    return _send_now(timezone.now())


def _send_now(now) -> dict:
    from . import debt_warnings as warnings

    if not warnings.switched_on():
        return {"skipped": "disabled"}
    if not warnings.is_warning_day(timezone.localdate(now)):
        return {"skipped": "not a warning day"}
    return _warn(retry_only=False)


@shared_task(name="sms.tasks.debt_warnings")
def debt_warnings() -> dict:
    """The warning run by hand (``celery call``); the beat uses ``debt_warnings_tick``."""
    return _warn(retry_only=False)


@shared_task(name="sms.tasks.retry_debt_warnings")
def retry_debt_warnings() -> dict:
    """Only what today's run could not get out (FAILED) goes again — never a new warning, and never
    one that may already have left. By hand; the beat's retries are ``debt_warnings_tick``'s."""
    return _warn(retry_only=True)


def _warn(*, retry_only: bool) -> dict:
    from . import switchboard

    if not switchboard.debt_enabled():
        return {"skipped": "disabled"}
    if not conf.is_configured():
        return {"skipped": "eskiz is not configured"}
    if not cache.add(RUNNING_KEY, "1", timeout=30 * 60):
        return {"skipped": "already running"}
    try:
        from . import debt_warnings as warnings
        from . import eskiz

        return warnings.send(eskiz.default_client(), timezone.now(), retry_only=retry_only)
    finally:
        cache.delete(RUNNING_KEY)


#: The beat's balance run is claimed per local day, so a second tick in the same hour finds it taken.
BALANCE_DAY_KEY = "sms:balance-warnings-day:{day}"


@shared_task(name="sms.tasks.balance_warnings_tick")
def balance_warnings_tick() -> dict:
    """Every hour at :10. At ``SmsSettings.balance_hour`` (10:00 unless /ops/sms changed it) the day's balance run
    (``balance_warnings.daily``); every other hour, and a second tick of that hour, nothing. Returns at once
    while a switch is off (``daily`` says which)."""
    return _balance_tick(timezone.now())


def _balance_tick(now) -> dict:
    from . import switchboard

    if timezone.localtime(now).hour != switchboard.current().balance_hour:
        return {"skipped": "not the hour"}
    key = BALANCE_DAY_KEY.format(day=timezone.localdate(now).isoformat())
    if not cache.add(key, "1", timeout=36 * 3600):
        return {"skipped": "already ran today"}
    result = _balance_run(now)
    if isinstance(result.get("skipped"), str):  # the whole run was skipped (not a run's own counts): try again
        cache.delete(key)
    return result


@shared_task(name="sms.tasks.balance_warnings_now")
def balance_warnings_now() -> dict:
    """"Send now" from /ops/sms: today's balance run at once, whatever the hour. Whoever it tells is disarmed, so
    the day's scheduled run tells nobody twice."""
    return _balance_now(timezone.now())


def _balance_now(now) -> dict:
    return _balance_run(now)


def _balance_run(now) -> dict:
    if not conf.is_configured():
        return {"skipped": "eskiz is not configured"}
    from . import balance_warnings

    return balance_warnings.daily(now)


@shared_task(name="sms.tasks.welcome_tick")
def welcome_tick() -> dict:
    """Every ten minutes: the welcome SMS after a new student's first payment (``welcome.tick``). While a switch is
    off it only moves the "since" line on; on, 08:00–20:59, it welcomes whoever paid for the first time."""
    from . import welcome

    return welcome.tick(timezone.now())


@shared_task(name="sms.tasks.sync_templates")
def sync_templates() -> dict:
    """09:00: eskiz's template list into ``EskizTemplate``, so a template moderated overnight shows in
    /ops/sms. One read; a login only if no token is cached."""
    if not conf.is_configured():
        return {"skipped": "eskiz is not configured"}
    from . import eskiz, eskiz_templates

    try:
        return eskiz_templates.sync(eskiz.default_client())
    except eskiz.EskizError as exc:
        return {"error": str(exc)}


@shared_task(name="sms.tasks.send_due_campaigns")
def send_due_campaigns() -> dict:
    """Every minute, and at once after a "now" campaign is created: every campaign whose time has
    come goes out, each claimed once (``campaigns.dispatch_due``), and every one a dead worker left
    SENDING is finished (``campaigns.resume_stuck``). Neither, no client at all."""
    if not conf.is_configured():
        return {"skipped": "eskiz is not configured"}
    from . import campaigns, eskiz

    now = timezone.now()
    if not campaigns.due(now).exists() and not campaigns.stuck(now).exists():
        return {"skipped": "nothing due"}
    client = eskiz.default_client()
    return {"sent": campaigns.dispatch_due(client, now), "resumed": campaigns.resume_stuck(client, now)}


@shared_task(name="sms.tasks.retry_campaign")
def retry_campaign(campaign_id: int, only_failed: bool = False) -> dict:
    """Retry on a campaign, queued by the panel once ``campaigns.retry`` claimed it SENDING: a
    resume — the FAILED sent again, nothing that may have left, and the unreached sent too unless
    ``only_failed`` (a DONE campaign, which reached everyone it meant to)."""
    if not conf.is_configured():
        return {"skipped": "eskiz is not configured"}
    from . import campaigns, eskiz
    from .models import SmsCampaign

    if not SmsCampaign.objects.filter(pk=campaign_id, status=SmsCampaign.STATUS_SENDING).exists():
        return {"skipped": "not sending"}
    campaign = campaigns.resume(eskiz.default_client(), campaign_id, only_failed=only_failed)
    if campaign is None:
        return {"skipped": "not sending"}
    return {"status": campaign.status, "sent": campaign.result.get("sent", 0)}


@shared_task(name="sms.tasks.check_statuses")
def check_statuses() -> dict:
    """eskiz's word on what went out in the last two days. With nothing to ask about, no request at
    all — and so no login on an account lc-up shares."""
    if not conf.is_configured():
        return {"skipped": "eskiz is not configured"}
    from . import eskiz
    from .delivery import CHECK_WINDOW
    from .delivery import check_statuses as check
    from .models import SmsMessage

    now = timezone.now()
    if not SmsMessage.objects.filter(status=SmsMessage.STATUS_SENT, sent_at__gte=now - CHECK_WINDOW).exists():
        return {"skipped": "nothing to check"}
    return check(eskiz.default_client(), now)


@shared_task(name="sms.tasks.resend_messages")
def resend_messages(ids: list) -> dict:
    """Resend from the panel (the overview's undelivered list, the journal's drawer), queued after the
    request committed: each id once more through ``delivery.resend`` — only what is still RESENDABLE.
    One SMS going wrong does not stop the rest."""
    if not conf.is_configured():
        return {"skipped": "eskiz is not configured"}
    import logging

    from . import eskiz
    from .resend import resend

    client = eskiz.default_client()
    counts: dict = {}
    for pk in ids:
        try:
            msg = resend(client, pk)
        except Exception as exc:  # the type only: the message may quote the phone
            logging.getLogger("sms.tasks").warning("resend of SMS %s went wrong: %s", pk, type(exc).__name__)
            outcome = "error"
        else:
            outcome = "not_resendable" if msg is None else msg.status.lower()
        counts[outcome] = counts.get(outcome, 0) + 1
    return counts

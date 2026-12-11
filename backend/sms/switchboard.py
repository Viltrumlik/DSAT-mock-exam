"""What /ops/sms has set, read in one place: the debt warning's switch, hour and templates, and the
price an estimate is counted at.

``SMS_DEBT_WARNINGS_ENABLED`` (env) stays the master switch: with it off nothing goes out, whatever
the panel says — the one way to stop every warning without a person reaching the panel. With it on,
``SmsSettings.debt_enabled`` decides. The templates are the patterns copied into ``SmsSettings``
when an admin picked them; until then they are #64942 / #52393, the texts live since #300.
"""

from __future__ import annotations

from django.conf import settings

from . import conf
from . import templates as T
from .models import EskizTemplate, SmsSettings

#: eskiz's price for one SMS part, in so'm, measured on 2026-10-18; ``SMS_PRICE_PER_PART`` overrides it.
DEFAULT_PRICE_PER_PART = 170
#: The values a debt warning can fill: it goes to every debtor at once, so nothing is typed in.
DEBT_ROLES = frozenset({T.ROLE_STUDENT, T.ROLE_DEBT})
#: The values a balance SMS can fill: the student's name and the balance.
BALANCE_ROLES = frozenset({T.ROLE_STUDENT, T.ROLE_BALANCE})
#: The values the welcome SMS can fill: the student's name, the login and the first password.
WELCOME_ROLES = frozenset({T.ROLE_STUDENT, T.ROLE_LOGIN, T.ROLE_PASSWORD})
#: lc-up's "(STUDENT), sizda…": what #64942 and #52393 put after the name, and the answer while a
#: template's original text is not cached.
LIVE_NAME_SUFFIX = ","


def current() -> SmsSettings:
    return SmsSettings.get()


def env_enabled() -> bool:
    return conf.debt_warnings_enabled()


def debt_enabled(row: SmsSettings | None = None) -> bool:
    return env_enabled() and (row or current()).debt_enabled


def balance_off_reason(row: SmsSettings | None = None) -> str:
    """Why the balance SMS cannot go out; "" when every switch is on: env, the panel, the ledger being ours and
    billing per lesson (without both of those there is no balance to speak of)."""
    from billing import conf as billing

    if not conf.balance_warnings_enabled():
        return "serverda SMS_BALANCE_WARNINGS_ENABLED o'chirilgan"
    if not (row or current()).balance_enabled:
        return "balans SMS /ops/sms da o'chirilgan"
    if not billing.ledger_is_ours():
        return "kassa hali bizniki emas"
    if not billing.lesson_billing():
        return "to'lov har dars uchun emas"
    return ""


def balance_enabled(row: SmsSettings | None = None) -> bool:
    return not balance_off_reason(row)


def welcome_off_reason(row: SmsSettings | None = None) -> str:
    """Why the welcome SMS cannot go out; "" when it can: the env, the panel, an approved template that fits, and
    eskiz set up on this server. Any of these off and the tick moves ``welcome_since`` on (``sms.welcome``)."""
    row = row or current()
    if not conf.welcome_enabled():
        return "serverda SMS_WELCOME_ENABLED o'chirilgan"
    if not row.welcome_enabled:
        return "xush kelibsiz SMS /ops/sms da o'chirilgan"
    if not row.welcome_pattern.strip():
        return "avval /ops/sms da xush kelibsiz shablonini tanlang"
    try:
        welcome_template(row)
    except T.TemplateError:
        return "xush kelibsiz shabloni o'z joylariga mos emas: /ops/sms da uni qayta tanlang"
    if not conf.is_configured():
        return "serverda eskiz sozlanmagan"
    return ""


def welcome_template(row: SmsSettings | None = None) -> T.SmsTemplate:
    """Raises ``TemplateError`` when the pattern and its slots disagree."""
    row = row or current()
    return T.SmsTemplate("welcome", row.welcome_pattern, tuple(row.welcome_slots or ()))


def balance_templates(row: SmsSettings | None = None) -> tuple[T.SmsTemplate, T.SmsTemplate]:
    """(low, frozen). Raises ``TemplateError`` when a pattern and its slots disagree."""
    row = row or current()
    return (
        T.SmsTemplate("balance_low", row.low_pattern, tuple(row.low_slots or ())),
        T.SmsTemplate("balance_frozen", row.frozen_pattern, tuple(row.frozen_slots or ())),
    )


def debt_templates(row: SmsSettings | None = None) -> tuple[T.SmsTemplate, T.SmsTemplate]:
    """(the warning, the last day's). Raises ``TemplateError`` when a pattern and its slots disagree."""
    row = row or current()
    return (
        T.SmsTemplate("debt_warning", row.warning_pattern, tuple(row.warning_slots or ())),
        T.SmsTemplate("debt_last_day", row.last_day_pattern, tuple(row.last_day_slots or ())),
    )


def name_suffix(template_id: int, template: T.SmsTemplate) -> str:
    """The punctuation after the student's name in ``template``, read from the text lc-up submitted
    (``EskizTemplate.original``): "," for "(STUDENT), sizda", "!" for "(STUDENT)!"."""
    original = EskizTemplate.objects.filter(eskiz_id=template_id).values_list("original", flat=True).first()
    if not original or T.ROLE_STUDENT not in template.slots or not T.placeholders_match(original, template.text):
        return LIVE_NAME_SUFFIX
    return T.role_suffixes(original, template.text)[template.slots.index(T.ROLE_STUDENT)]


def price_per_part() -> int:
    try:
        price = int(getattr(settings, "SMS_PRICE_PER_PART", None) or DEFAULT_PRICE_PER_PART)
    except (TypeError, ValueError):
        return DEFAULT_PRICE_PER_PART
    return price if price > 0 else DEFAULT_PRICE_PER_PART

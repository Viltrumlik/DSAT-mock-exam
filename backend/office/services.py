"""What the office lists answer the rest of the console: the payment methods the forms offer, and the centre
holidays, which are ``classes.lesson_changes``' own (a cancel with no class), grouped the way lc-up lists them."""

from __future__ import annotations

from datetime import date, timedelta

from django.db import transaction

from billing.kassa import METHOD_KEYS
from billing.models import PaymentMethod

from .models import PaymentMethodSetting

#: lc-up's order on its "To'lov turlari" page.
METHOD_ORDER = (PaymentMethod.BANK.value, PaymentMethod.CARD.value, PaymentMethod.CASH.value)
#: The way back from a method's key in an address (``/payment-types/cash/``) to its stored word.
METHOD_BY_KEY = {key: method for method, key in METHOD_KEYS.items()}
LAST_METHOD = "Kamida bitta to'lov turi yoqilgan bo'lishi kerak."

#: How far back the holiday list reaches: a year of holidays is what the desk looks back on.
HOLIDAYS_BACK_DAYS = 365
#: One holiday is at most a month of days (lc-up's longest is a few days of Navro'z or Hayit).
HOLIDAY_MAX_DAYS = 31


def method_states() -> dict[str, bool]:
    """Each of the three methods and whether the forms offer it (no row = on)."""
    stored = dict(PaymentMethodSetting.objects.values_list("method", "active"))
    return {method: stored.get(method, True) for method in METHOD_ORDER}


def active_methods() -> list[str]:
    """The methods the payment, expense, salary and income forms offer, in ``PaymentMethod``'s order."""
    states = method_states()
    return [method for method in PaymentMethod.values if states.get(method, True)]


class Refused(Exception):
    """Why a change is not made, in words for the admin."""


@transaction.atomic
def set_method(method: str, active: bool, *, by) -> dict[str, bool]:
    """Switch a method on or off; at least one stays on. Locks the rows so two admins cannot switch off the last two."""
    list(PaymentMethodSetting.objects.select_for_update().all())
    states = method_states()
    if not active and states.get(method, True) and sum(states.values()) <= 1:
        raise Refused(LAST_METHOD)
    PaymentMethodSetting.objects.update_or_create(method=method, defaults={"active": active, "updated_by": by})
    states[method] = active
    return states


# ── Centre holidays ──────────────────────────────────────────────────────────────────────────────────────────


def _live_holidays():
    from classes.models_lesson_changes import LessonChange

    return LessonChange.objects.filter(undone_at__isnull=True, classroom__isnull=True, kind=LessonChange.Kind.CANCEL)


def holidays(*, today: date) -> list[dict]:
    """The centre holidays from a year back on, as lc-up's list: consecutive days with the same name are one
    holiday ("Navro'z, 21–23-mart"). Each carries the ids of its days, which "O'chirish" undoes together."""
    from users.people_detail import display_name, iso

    rows = list(
        _live_holidays()
        .filter(day__gte=today - timedelta(days=HOLIDAYS_BACK_DAYS))
        .select_related("created_by")
        .order_by("day", "pk")
    )
    out: list[dict] = []
    for row in rows:
        last = out[-1] if out else None
        if last and last["name"] == row.reason and date.fromisoformat(last["to"]) + timedelta(days=1) == row.day:
            last["to"] = row.day.isoformat()
            last["days"] += 1
            last["ids"].append(row.pk)
            continue
        out.append({
            "name": row.reason,
            "from": row.day.isoformat(),
            "to": row.day.isoformat(),
            "days": 1,
            "ids": [row.pk],
            "created_by": display_name(row.created_by),
            "created_at": iso(row.created_at),
        })
    for holiday in out:
        holiday["past"] = date.fromisoformat(holiday["to"]) < today
    return out


@transaction.atomic
def add_holiday(name: str, start: date, end: date, *, by, today: date) -> list:
    """Every day from ``start`` to ``end`` becomes a centre holiday through ``lesson_changes.cancel`` — its rules
    (the days that can be changed, a lesson moved onto the day) and its money. All the days or none."""
    from classes import lesson_changes as L

    if end < start:
        raise Refused("Tugash sanasi boshlanish sanasidan oldin.")
    if (end - start).days + 1 > HOLIDAY_MAX_DAYS:
        raise Refused(f"Bitta bayram ko'pi bilan {HOLIDAY_MAX_DAYS} kun bo'ladi.")
    changes, day = [], start
    try:
        while day <= end:
            changes.append(L.cancel(None, day, name, by=by, today=today))
            day += timedelta(days=1)
    except L.ChangeRefused as refused:
        raise Refused(str(refused)) from None
    return changes


@transaction.atomic
def remove_holiday(ids, *, by, today: date) -> int:
    """Undo these centre-holiday days (``lesson_changes.undo``): the days are lesson days again, the rows stay."""
    from classes import lesson_changes as L

    wanted = {int(i) for i in ids}
    changes = list(_live_holidays().filter(pk__in=wanted).order_by("day"))
    if not wanted or len(changes) != len(wanted):
        raise Refused("Bayram kuni topilmadi. Sahifani yangilang.")
    try:
        for change in changes:
            L.undo(change, by=by, today=today)
    except L.ChangeRefused as refused:
        raise Refused(str(refused)) from None
    return len(changes)

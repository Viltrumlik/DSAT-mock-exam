"""Dates and weekdays in Uzbek for the messages the admin console shows (owner, 2026-12-02: "to'liq admin panelni
o'zbek tiliga qaytaring"). The same words as the console's own ``features/console/ui/uz.ts``: month names lower case
inside a date, "1-dekabr, 2026"."""

from __future__ import annotations

from datetime import date

MONTHS = (
    "yanvar", "fevral", "mart", "aprel", "may", "iyun",
    "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr",
)
#: Monday first, as Python's ``date.weekday()`` counts.
WEEKDAYS = ("Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba")


def uz_day(day: date) -> str:
    """"8-dekabr": a day near today, where the year goes without saying. Every month ends in a consonant, so a
    suffix joins it as written: "8-dekabrga", "8-dekabrdan"."""
    return f"{day.day}-{MONTHS[day.month - 1]}"


def uz_date(day: date) -> str:
    """"1-dekabr, 2026"."""
    return f"{uz_day(day)}, {day.year}"

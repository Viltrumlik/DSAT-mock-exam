"""Sozlamalar › Ball va tangalar (lc-up's "Ballar va tangalar"): what each earning pays, how many points make a coin,
and what a support hour adds per extra student.

Every amount here already decided a reward somewhere; nothing new is invented:

* an earning's points are ``rewards.RewardRule`` rows (``rewards.services.pricing_for`` reads them; with no active row
  the code's ``DEFAULT_POINTS``), so editing one here writes that row;
* points per coin is the current season's ``RewardSeason.points_per_coin`` (``rewards.coins``);
* the support ladder's step was the constant ``rewards.constants.SUPPORT_GROUP_STEP``; it is now a ``CoinSetting``
  row, the constant staying as the value while no row exists (``support_group_step``).
"""

from __future__ import annotations

from django.db import transaction

from .models import CoinSetting


class CoinsRefused(ValueError):
    """Why the change cannot be saved, in Uzbek for the console."""


def _defaults() -> dict[str, int]:
    from rewards import constants as R

    return {CoinSetting.SUPPORT_GROUP_STEP: R.SUPPORT_GROUP_STEP}


def setting(key: str) -> int:
    """The live value of a coin setting: its row, else the code's constant."""
    value = CoinSetting.objects.filter(key=key).values_list("value", flat=True).first()
    return int(value) if value is not None else int(_defaults()[key])


def support_group_step() -> int:
    """What each extra student in a support hour adds to everyone's points (``rewards.constants``' ladder)."""
    return setting(CoinSetting.SUPPORT_GROUP_STEP)


# ── the page ──────────────────────────────────────────────────────────────────────────────────────────────────────

#: The earnings the page prices, in lc-up's order: attendance first (its own card), then the rest (the reasons table).
#: Left out: MANUAL and CLASSWORK_MANUAL (the amount is typed each time), COIN_CONVERSION (a spend), the three
#: retired homework bands, and SURVEY, whose points each survey sets for itself (``Survey.points_award``).
ATTENDANCE = ("ATTENDANCE_PRESENT", "ATTENDANCE_LATE")
REASONS = (
    "HOMEWORK",
    "MIDTERM_PASS",
    "MIDTERM_RETAKE_PASS",
    "SUPPORT_SESSION",
    "EVENT_ATTENDED",
    "DAILY_QUESTION",
)
EDITABLE = ATTENDANCE + REASONS

LABELS = {
    "ATTENDANCE_PRESENT": "Vaqtida qatnashganlar",
    "ATTENDANCE_LATE": "Kech qolib qatnashganlar",
    "HOMEWORK": "Uy vazifasi (100% bajarilganda)",
    "MIDTERM_PASS": "Midterm'dan o'tdi",
    "MIDTERM_RETAKE_PASS": "Midterm qayta topshirishda o'tdi",
    "SUPPORT_SESSION": "Support mashg'uloti (yolg'iz)",
    "EVENT_ATTENDED": "Tadbirga keldi",
    "DAILY_QUESTION": "Kun savoliga to'g'ri javob",
}

MAX_POINTS = 1000
MAX_POINTS_PER_COIN = 1000
MAX_GROUP_STEP = 100


def _rules() -> dict[str, tuple[int, bool, bool]]:
    """event → (points, grants_xp, has an active row), as ``pricing_for`` would price it, in one query."""
    from rewards import constants as R
    from rewards.models import RewardRule

    rows = {
        event: (int(points), bool(xp))
        for event, points, xp in RewardRule.objects.filter(event__in=EDITABLE, is_active=True).values_list(
            "event", "points", "grants_xp"
        )
    }
    out = {}
    for event in EDITABLE:
        if event in rows:
            out[event] = (*rows[event], True)
        else:
            out[event] = (int(R.DEFAULT_POINTS.get(event, 0)), event not in R.XP_EXCLUDED_EVENTS, False)
    return out


def page() -> dict:
    """Everything the page shows, in three queries: the rules, the season and the support step."""
    from rewards import constants as R
    from rewards.services import current_season

    rules = _rules()
    season = current_season()
    step = support_group_step()

    def row(event: str) -> dict:
        points, xp, saved = rules[event]
        return {
            "event": event,
            "label": LABELS[event],
            "points": points,
            "grants_xp": xp,
            "default": int(R.DEFAULT_POINTS.get(event, 0)),
            "saved": saved,
        }

    support_base = rules["SUPPORT_SESSION"][0]
    return {
        "attendance": [row(e) for e in ATTENDANCE],
        "reasons": [row(e) for e in REASONS],
        "points_per_coin": int(season.points_per_coin),
        "season": season.name,
        "support_group_step": step,
        "support_group_step_default": int(R.SUPPORT_GROUP_STEP),
        "support_group_max": int(R.SUPPORT_GROUP_MAX),
        "support_ladder": R.support_session_ladder(support_base, step=step),
    }


def _whole(raw, *, low: int, high: int, what: str) -> int:
    if isinstance(raw, bool) or not isinstance(raw, int):
        raise CoinsRefused(f"{what}: butun son kiriting.")
    if not low <= raw <= high:
        raise CoinsRefused(f"{what}: {low} dan {high} gacha bo'lsin.")
    return raw


@transaction.atomic
def save(data, *, by) -> None:
    """Apply what the page sent: ``points`` ({event: n}), ``points_per_coin`` and ``support_group_step``, each optional.
    Only what changed is written. A rule edited here is (re)activated, so the number saved is the number paid."""
    from rewards.models import RewardRule
    from rewards.services import current_season

    if not isinstance(data, dict):
        raise CoinsRefused("So'rov noto'g'ri.")
    unknown = set(data) - {"points", "points_per_coin", "support_group_step"}
    if unknown:
        raise CoinsRefused(f"Noma'lum maydon: {', '.join(sorted(unknown))}.")

    points = data.get("points")
    wanted: dict[str, int] = {}
    if points is not None:
        if not isinstance(points, dict):
            raise CoinsRefused("Ballar noto'g'ri.")
        for event, value in points.items():
            if event not in EDITABLE:
                raise CoinsRefused(f"Bu sabab bu yerda o'zgartirilmaydi: {event}.")
            wanted[event] = _whole(value, low=0, high=MAX_POINTS, what=LABELS[event])

    per_coin = None
    if data.get("points_per_coin") is not None:
        per_coin = _whole(data["points_per_coin"], low=1, high=MAX_POINTS_PER_COIN, what="1 tanga uchun ball")
    step = None
    if data.get("support_group_step") is not None:
        step = _whole(data["support_group_step"], low=0, high=MAX_GROUP_STEP, what="Support: qo'shimcha talaba uchun")

    if wanted:
        current = _rules()
        for event, value in wanted.items():
            if current[event][0] == value and current[event][2]:
                continue
            rule = RewardRule.objects.select_for_update().filter(event=event).first()
            if rule is None:
                RewardRule.objects.create(
                    event=event, points=value, grants_xp=current[event][1], is_active=True, updated_by=by
                )
            else:
                rule.points, rule.is_active, rule.updated_by = value, True, by
                rule.save(update_fields=["points", "is_active", "updated_by", "updated_at"])

    if per_coin is not None:
        season = current_season()
        if season.points_per_coin != per_coin:
            season.points_per_coin = per_coin
            season.save(update_fields=["points_per_coin"])

    if step is not None and step != support_group_step():
        CoinSetting.objects.update_or_create(
            key=CoinSetting.SUPPORT_GROUP_STEP, defaults={"value": step, "updated_by": by}
        )

"""lc-up's money reports (Hisobotlar › Moliyaviy; leaving lc-up, part 4, user 2026-12-03) and its monthly plan (REJA).

* ``cash_flow``: Pul oqimi — each month's money in and out, fact beside plan (lc-up's "Pul oqimi — reja va fakt").
* ``expense_analysis``: Xarajatlar tahlili — the expenses by category and by month.
* ``income_analysis``: Qo'shimcha daromadlar tahlili — the extra income by product, product type and month.
* ``discount_report``: Chegirmalar hisoboti — the discounts a month touches, their reasons, their weight on revenue.
* ``course_revenue``: Kurs bo'yicha daromad — a month's payments by course, beside each course's plan.
* ``plans`` / ``set_plans``: the month's plan for kirim, chiqim and each course.

Read only, except the plan. Money is read the way ``billing.kassa`` and ``billing.report`` read it: students' payments
less refunds are the ledger's live rows (which follow lc-up's own until the cutover) and lc-up's payments from before
the ledger opened (``PastPayment``); a refund is below zero in both. Every query is bounded by the period, and grouped
in the database: a report costs the same few queries whatever the number of rows.
"""

from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth
from django.utils import timezone

from billing.models import (
    Entry,
    EntryKind,
    Expense,
    ExpenseCategory,
    ExtraIncome,
    MoneySource,
    PastPayment,
    ProductType,
    SalaryPayment,
    Seat,
    SeatDiscount,
    SeatState,
)

from .models import MonthlyPlan, PlanKind

#: The longest stretch one report covers.
MAX_DAYS = 366
#: Pul oqimi's longest range, in months.
MAX_MONTHS = 24
#: The most one plan may be: a slip of the hand.
MAX_PLAN = 1_000_000_000_000
#: The course a payment for no known group is counted under, so the courses add up to the month's payments.
NO_GROUP = "Guruhga bog'lanmagan"
#: A group whose level is unknown (neither its own field nor its name's first word says).
NO_COURSE = "Boshqa"
#: An extra income sold no product.
NO_PRODUCT = "Mahsulotsiz"
NO_REASON = "Sabab ko'rsatilmagan"

LEVELS = ("foundation", "junior", "middle", "senior")
SUBJECT_WORD = {"math": "Math", "english": "English"}


class PlanRefused(ValueError):
    """Why this plan cannot be saved, in Uzbek for the console."""


# ── months ─────────────────────────────────────────────────────────────────────────────────────────────────────


def month_key(day: date) -> str:
    return f"{day.year:04d}-{day.month:02d}"


def month_bounds(month: str) -> tuple[date, date]:
    year, number = int(month[:4]), int(month[5:7])
    return date(year, number, 1), date(year, number, calendar.monthrange(year, number)[1])


def shift_month(month: str, delta: int) -> str:
    index = int(month[:4]) * 12 + int(month[5:7]) - 1 + delta
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def months_between(first: str, last: str) -> list[str]:
    out, month = [], first
    while month <= last:
        out.append(month)
        month = shift_month(month, 1)
    return out


def months_of(start: date, end: date) -> list[str]:
    return months_between(month_key(start), month_key(end))


def _share(part: int, whole: int) -> float:
    return round(part * 100 / whole, 1) if whole > 0 else 0.0


def _change(now: int, before: int) -> float | None:
    """The change from the period before, in percent; None when there was nothing before to compare with."""
    return round((now - before) * 100 / before, 1) if before > 0 else None


def _by_month(rows) -> dict[str, int]:
    """month "YYYY-MM" → the rows' amounts summed. ``order_by()`` drops a model's own ordering, which would split groups."""
    grouped = rows.annotate(m=TruncMonth("day")).values("m").annotate(t=Sum("amount")).order_by().values_list("m", "t")
    out: dict[str, int] = defaultdict(int)
    for m, total in grouped:
        out[month_key(m)] += total or 0
    return out


def _payments(start: date, end: date):
    """Students' payments less refunds over the period: the ledger's live rows and lc-up's from before it opened."""
    ledger = Entry.objects.filter(
        voided_at__isnull=True, day__range=(start, end), kind__in=(EntryKind.PAYMENT, EntryKind.REFUND)
    )
    return ledger, PastPayment.objects.filter(day__range=(start, end))


def _payments_by_month(start: date, end: date) -> dict[str, int]:
    out: dict[str, int] = defaultdict(int)
    for rows in _payments(start, end):
        for month, total in _by_month(rows).items():
            out[month] += total
    return out


def _payments_total(start: date, end: date) -> int:
    return sum((rows.aggregate(t=Sum("amount"))["t"] or 0) for rows in _payments(start, end))


def _live(model, start: date, end: date):
    return model.objects.filter(voided_at__isnull=True, day__range=(start, end))


def _previous(start: date, end: date) -> tuple[date, date]:
    """The stretch of the same length just before: a month before a month, else as many days."""
    if start.day == 1 and end == month_bounds(month_key(end))[1] and month_key(start) == month_key(end):
        return month_bounds(shift_month(month_key(start), -1))
    length = (end - start).days + 1
    return date.fromordinal(start.toordinal() - length), date.fromordinal(start.toordinal() - 1)


# ── Pul oqimi ──────────────────────────────────────────────────────────────────────────────────────────────────


def _plans_by_month(months: list[str], kind: str) -> dict[str, int]:
    return dict(MonthlyPlan.objects.filter(month__in=months, kind=kind, course="").values_list("month", "amount"))


def _diff(fact: int, plan: int | None) -> int | None:
    return None if plan is None else fact - plan


def cash_flow(first: str, last: str) -> dict:
    """Each month from ``first`` to ``last``: money in (payments less refunds, and extra income) and out (expenses and
    salaries), beside the month's plan. ``farq`` is fact less plan; ``net`` is kirim less chiqim (lc-up's "Sof pul
    oqimi"). A month with no plan has ``None`` there, never a zero."""
    months = months_between(first, last)
    start, end = month_bounds(first)[0], month_bounds(last)[1]
    paid = _payments_by_month(start, end)
    income = _by_month(_live(ExtraIncome, start, end))
    expenses = _by_month(_live(Expense, start, end))
    salaries = _by_month(_live(SalaryPayment, start, end))
    kirim_plan = _plans_by_month(months, PlanKind.INCOME)
    chiqim_plan = _plans_by_month(months, PlanKind.EXPENSE)
    rows = []
    for month in months:
        kirim = paid.get(month, 0) + income.get(month, 0)
        chiqim = expenses.get(month, 0) + salaries.get(month, 0)
        kp, cp = kirim_plan.get(month), chiqim_plan.get(month)
        rows.append({
            "month": month,
            "payments": paid.get(month, 0),
            "income": income.get(month, 0),
            "kirim": kirim,
            "kirim_plan": kp,
            "kirim_diff": _diff(kirim, kp),
            "salaries": salaries.get(month, 0),
            "expenses": expenses.get(month, 0),
            "chiqim": chiqim,
            "chiqim_plan": cp,
            "chiqim_diff": _diff(chiqim, cp),
            "net": kirim - chiqim,
            "net_plan": kp - cp if kp is not None and cp is not None else None,
        })

    def total(key):
        values = [r[key] for r in rows if r[key] is not None]
        return sum(values) if values else None

    totals = {key: total(key) for key in rows[0] if key != "month"} if rows else {}
    planned = [r for r in rows if r["kirim_plan"]]
    return {
        "from": first,
        "to": last,
        "rows": rows,
        "total": totals,
        # How much of the planned money in came, over the months that have a plan.
        "kirim_done": _share(sum(r["kirim"] for r in planned), sum(r["kirim_plan"] for r in planned)) if planned else None,
    }


# ── Xarajatlar tahlili ─────────────────────────────────────────────────────────────────────────────────────────


def expense_analysis(start: date, end: date, *, category_id: int | None = None, source: str = "") -> dict:
    rows = _live(Expense, start, end)
    before = _live(Expense, *_previous(start, end))
    if category_id:
        rows, before = rows.filter(category_id=category_id), before.filter(category_id=category_id)
    if source:
        rows, before = rows.filter(source=source), before.filter(source=source)
    months = months_of(start, end)
    by_cat_month = (
        rows.annotate(m=TruncMonth("day")).values("category_id", "m").annotate(t=Sum("amount")).order_by()
        .values_list("category_id", "m", "t")
    )
    cat_months: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for cid, m, t in by_cat_month:
        cat_months[cid][month_key(m)] += t
    grouped = rows.values("category_id", "category__name").annotate(t=Sum("amount"), n=Count("id")).order_by()
    split = rows.aggregate(
        total=Sum("amount"),
        count=Count("id"),
        fixed=Sum("amount", filter=Q(fixed__isnull=False)),
        kassa=Sum("amount", filter=Q(source=MoneySource.KASSA)),
        hisob=Sum("amount", filter=Q(source=MoneySource.HISOB)),
    )
    total = split["total"] or 0
    fixed = split["fixed"] or 0
    by_category = sorted(
        (
            {
                "id": g["category_id"],
                "name": g["category__name"],
                "total": g["t"],
                "count": g["n"],
                "share": _share(g["t"], total),
                "by_month": [cat_months[g["category_id"]].get(m, 0) for m in months],
            }
            for g in grouped
        ),
        key=lambda r: (-r["total"], r["name"].casefold()),
    )
    per_month = defaultdict(int)
    for months_of_cat in cat_months.values():
        for m, t in months_of_cat.items():
            per_month[m] += t
    previous = before.aggregate(t=Sum("amount"))["t"] or 0
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "months": months,
        "total": total,
        "count": split["count"],
        "fixed": fixed,
        "variable": total - fixed,
        "fixed_share": _share(fixed, total),
        "variable_share": _share(total - fixed, total),
        "by_source": {MoneySource.KASSA.value: split["kassa"] or 0, MoneySource.HISOB.value: split["hisob"] or 0},
        "previous": previous,
        "change": _change(total, previous),
        "by_category": by_category,
        "by_month": [{"month": m, "total": per_month.get(m, 0)} for m in months],
        "categories": [
            {"id": c.pk, "name": c.name, "retired": c.retired_at is not None}
            for c in ExpenseCategory.objects.order_by("name")
        ],
    }


# ── Qo'shimcha daromadlar tahlili ──────────────────────────────────────────────────────────────────────────────


def income_analysis(start: date, end: date, *, type_id: int | None = None) -> dict:
    rows = _live(ExtraIncome, start, end)
    before = _live(ExtraIncome, *_previous(start, end))
    if type_id:
        rows, before = rows.filter(product__type_id=type_id), before.filter(product__type_id=type_id)
    months = months_of(start, end)
    agg = rows.aggregate(total=Sum("amount"), count=Count("id"))
    total, count = agg["total"] or 0, agg["count"]
    products = rows.values("product_id", "product__name", "product__type__name").annotate(t=Sum("amount"), n=Count("id")).order_by()
    types = rows.values("product__type_id", "product__type__name").annotate(t=Sum("amount"), n=Count("id")).order_by()
    by_month = _by_month(rows)
    prev = before.aggregate(total=Sum("amount"), count=Count("id"))
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "months": months,
        "total": total,
        "count": count,
        "average": round(total / count) if count else 0,
        "previous": prev["total"] or 0,
        "previous_count": prev["count"],
        "change": _change(total, prev["total"] or 0),
        "by_product": sorted(
            (
                {
                    "id": p["product_id"],
                    "name": p["product__name"] or NO_PRODUCT,
                    "type": p["product__type__name"] or "",
                    "total": p["t"],
                    "count": p["n"],
                    "share": _share(p["t"], total),
                }
                for p in products
            ),
            key=lambda r: (-r["total"], r["name"].casefold()),
        ),
        "by_type": sorted(
            (
                {
                    "id": t["product__type_id"],
                    "name": t["product__type__name"] or NO_PRODUCT,
                    "total": t["t"],
                    "count": t["n"],
                    "share": _share(t["t"], total),
                }
                for t in types
            ),
            key=lambda r: (-r["total"], r["name"].casefold()),
        ),
        "by_month": [{"month": m, "total": by_month.get(m, 0)} for m in months],
        "types": [{"id": t.pk, "name": t.name, "retired": t.retired_at is not None} for t in ProductType.objects.order_by("name")],
    }


# ── Chegirmalar hisoboti ───────────────────────────────────────────────────────────────────────────────────────


def _group_price(seat: Seat) -> int:
    return seat.price or seat.charge_price or 0


def discount_value(discount: SeatDiscount) -> int:
    """What a discount takes off one month: its amount, or its percent of the group's price."""
    if discount.amount is not None:
        return discount.amount
    off = Decimal(_group_price(discount.seat)) * Decimal(discount.percent) / 100
    return int(off.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def discount_percent(discount: SeatDiscount) -> float | None:
    """lc-up's "Foiz": the discount's share of the group's price."""
    if discount.percent is not None:
        return float(discount.percent)
    price = _group_price(discount.seat)
    return round(discount.amount * 100 / price, 1) if price else None


def _touching(start: date, end: date):
    return SeatDiscount.objects.filter(starts__lte=end, ends__gte=start)


def _state(discount: SeatDiscount, today: date) -> str:
    if discount.cancelled_at:
        return "cancelled"
    if discount.ends < today:
        return "ended"
    return "waiting" if discount.starts > today else "active"


STATE_LABEL = {"active": "Amalda", "waiting": "Kutilmoqda", "ended": "Tugagan", "cancelled": "Bekor qilingan"}
STATUSES = ("all", "active", "cancelled")


def _teacher(seat: Seat) -> str:
    teacher = seat.classroom.teacher if seat.classroom_id and seat.classroom.teacher_id else None
    if teacher is None:
        return ""
    return f"{teacher.first_name} {teacher.last_name}".strip() or teacher.username


def discount_report(month: str, *, status: str = "all", today: date) -> dict:
    """The discounts whose dates touch the month. A cancelled one is listed but counts toward nothing (lc-up: "Bekor
    qilingan chegirmalar jami summaga kirmaydi")."""
    first, last = month_bounds(month)
    touching = list(
        _touching(first, last).select_related("seat__account", "seat__classroom__teacher").order_by("-starts", "-id")
    )
    live = [d for d in touching if d.cancelled_at is None]
    values = {d.pk: discount_value(d) for d in touching}
    total = sum(values[d.pk] for d in live)
    teacher = [d for d in live if d.teacher_share]
    reasons: dict[str, dict] = {}
    for d in live:
        name = d.reason.strip() or NO_REASON
        slot = reasons.setdefault(name.casefold(), {"reason": name, "total": 0, "count": 0})
        slot["total"] += values[d.pk]
        slot["count"] += 1
    by_reason = sorted(reasons.values(), key=lambda r: (-r["total"], r["reason"].casefold()))
    for r in by_reason:
        r["share"] = _share(r["total"], total)

    # The last six months, this one last: each month's live discounts, read in one query over the six.
    six = months_between(shift_month(month, -5), month)
    span_start = month_bounds(six[0])[0]
    trend = {m: 0 for m in six}
    for d in _touching(span_start, last).filter(cancelled_at__isnull=True).select_related("seat"):
        value = discount_value(d)
        for m in six:
            m_first, m_last = month_bounds(m)
            if d.starts <= m_last and d.ends >= m_first:
                trend[m] += value

    revenue = _payments_total(first, last)
    gross = revenue + total
    shown = touching if status == "all" else live if status == "active" else [d for d in touching if d.cancelled_at]
    rows = []
    for d in shown:
        seat = d.seat
        state = _state(d, today)
        rows.append({
            "id": d.pk,
            "student": seat.account.name,
            "account_id": seat.account_id,
            "user_id": seat.account.user_id,
            "group": seat.classroom.name if seat.classroom_id else seat.group_name,
            "level": (seat.classroom.level or "") if seat.classroom_id else "",
            "classroom_id": seat.classroom_id,
            "teacher": _teacher(seat),
            "amount": values[d.pk],
            "percent": discount_percent(d),
            "is_percent": d.percent is not None,
            "reason": d.reason.strip() or NO_REASON,
            "teacher_share": d.teacher_share,
            "starts": d.starts.isoformat(),
            "ends": d.ends.isoformat(),
            "state": state,
            "state_label": STATE_LABEL[state],
            "cancelled": d.cancelled_at is not None,
        })
    previous = trend.get(shift_month(month, -1), 0)
    return {
        "month": month,
        "status": status,
        "rows": rows,
        "total": total,
        "previous": previous,
        "change": _change(total, previous),
        "students": len({d.seat.account_id for d in live}),
        "live": len(live),
        "cancelled": len(touching) - len(live),
        "teacher_share": sum(values[d.pk] for d in teacher),
        "teacher_share_count": len(teacher),
        "revenue": revenue,
        "gross": gross,
        "ratio": _share(total, gross),
        "by_reason": by_reason,
        "by_month": [{"month": m, "total": trend[m]} for m in six],
    }


# ── Kurs bo'yicha daromad ──────────────────────────────────────────────────────────────────────────────────────


def course_of(level: str | None, name: str | None, subject: str | None) -> str:
    """"Junior Math", as the console names a group's course (``courseName`` in the console): the group's own level, else
    its name's first word, and its subject. ``NO_COURSE`` when the level is unknown."""
    own = str(level or "").strip().lower()
    if own not in LEVELS:
        first = str(name or "").strip().split()
        own = first[0].lower() if first and first[0].lower() in LEVELS else ""
    if not own:
        return NO_COURSE
    subject_word = SUBJECT_WORD.get(str(subject or "").strip().lower(), str(subject or "").strip().title())
    return " ".join(w for w in (own.title(), subject_word) if w)


def _classroom_revenue(start: date, end: date) -> tuple[dict[int, int], int]:
    """classroom id → payments less refunds over the period, and what came for no known group. A ledger row knows its
    group by the seat: the seat's class, else the class paired with the seat's lc-up group."""
    from lcup.models import LcupGroupLink

    ledger, past = _payments(start, end)
    by_room: dict[int, int] = defaultdict(int)
    loose = 0
    by_lcup: dict[int, int] = defaultdict(int)
    for room, lcup_group, total in (
        ledger.values("seat__classroom_id", "seat__lcup_group_id").annotate(t=Sum("amount")).order_by()
        .values_list("seat__classroom_id", "seat__lcup_group_id", "t")
    ):
        if room:
            by_room[room] += total
        elif lcup_group:
            by_lcup[lcup_group] += total
        else:
            loose += total
    if by_lcup:
        paired = dict(
            LcupGroupLink.objects.filter(lcup_group_id__in=by_lcup, classroom__isnull=False).values_list("lcup_group_id", "classroom_id")
        )
        for lcup_group, total in by_lcup.items():
            if lcup_group in paired:
                by_room[paired[lcup_group]] += total
            else:
                loose += total
    for room, total in past.values("classroom_id").annotate(t=Sum("amount")).order_by().values_list("classroom_id", "t"):
        if room:
            by_room[room] += total
        else:
            loose += total
    return by_room, loose


def known_courses() -> list[str]:
    """The courses the live groups make, for the plan's form."""
    from classes.models import Classroom

    names = {course_of(level, name, subject) for level, name, subject in Classroom.objects.filter(is_active=True).values_list("level", "name", "subject")}
    names.discard(NO_COURSE)
    return sorted(names)


def course_revenue(month: str) -> dict:
    """The month's payments by course. Revenue is by the payment's day; groups and students are as they stand today
    (lc-up: "Daromad to'lov sanasi bo'yicha, o'quvchilar soni esa joriy holat bo'yicha"). A student is a paying seat
    (not a demo one, nor frozen) in a live group."""
    from classes.models import Classroom

    first, last = month_bounds(month)
    by_room, loose = _classroom_revenue(first, last)
    seats = dict(
        Seat.objects.filter(state=SeatState.ACTIVE, classroom__isnull=False, classroom__is_active=True)
        .values("classroom_id").annotate(n=Count("id")).order_by().values_list("classroom_id", "n")
    )
    rooms = Classroom.objects.filter(Q(pk__in=list(seats)) | Q(pk__in=list(by_room))).values_list("pk", "name", "level", "subject", "is_active")
    courses: dict[str, dict] = {}

    def slot(name):
        return courses.setdefault(name, {"course": name, "groups": 0, "students": 0, "revenue": 0})

    for pk, name, level, subject, is_active in rooms:
        entry = slot(course_of(level, name, subject))
        if is_active and seats.get(pk):
            entry["groups"] += 1
            entry["students"] += seats[pk]
        entry["revenue"] += by_room.get(pk, 0)
    if loose:
        slot(NO_GROUP)["revenue"] += loose
    plans = dict(MonthlyPlan.objects.filter(month=month, kind=PlanKind.COURSE).values_list("course", "amount"))
    for name in plans:
        if name not in courses and name not in (NO_GROUP,):
            slot(name)
    total = sum(c["revenue"] for c in courses.values())
    rows = []
    for c in courses.values():
        plan = plans.get(c["course"])
        rows.append({
            **c,
            "average": round(c["revenue"] / c["students"]) if c["students"] else 0,
            "plan": plan,
            "diff": _diff(c["revenue"], plan),
            "share": _share(c["revenue"], total),
        })
    rows.sort(key=lambda r: (r["course"] == NO_GROUP, -r["revenue"], r["course"].casefold()))
    students = sum(r["students"] for r in rows)
    planned = [r for r in rows if r["plan"] is not None]
    plan_total = sum(r["plan"] for r in planned) if planned else None
    six = months_between(shift_month(month, -5), month)
    trend = _payments_by_month(month_bounds(six[0])[0], last)
    previous = trend.get(shift_month(month, -1), 0)
    return {
        "month": month,
        "rows": rows,
        "total": total,
        "students": students,
        "groups": sum(r["groups"] for r in rows),
        "courses": sum(1 for r in rows if r["groups"]),
        "average": round(total / students) if students else 0,
        "plan": plan_total,
        "diff": _diff(total, plan_total),
        "plan_done": _share(sum(r["revenue"] for r in planned), plan_total) if plan_total else None,
        "previous": previous,
        "change": _change(total, previous),
        "by_month": [{"month": m, "total": trend.get(m, 0)} for m in six],
    }


# ── the monthly plan (REJA) ────────────────────────────────────────────────────────────────────────────────────


def plans(month: str) -> dict:
    rows = MonthlyPlan.objects.filter(month=month).select_related("updated_by")
    out = {"month": month, "kirim": None, "chiqim": None, "courses": [], "updated_at": None, "updated_by": ""}
    latest = None
    for row in rows:
        if row.kind == PlanKind.COURSE:
            out["courses"].append({"course": row.course, "amount": row.amount})
        elif row.kind in (PlanKind.INCOME, PlanKind.EXPENSE):
            out[row.kind] = row.amount
        if latest is None or row.updated_at > latest.updated_at:
            latest = row
    out["courses"].sort(key=lambda c: c["course"].casefold())
    if latest is not None:
        by = latest.updated_by
        out["updated_at"] = latest.updated_at.isoformat()
        out["updated_by"] = (f"{by.first_name} {by.last_name}".strip() or by.username) if by else ""
    known = set(known_courses()) | {c["course"] for c in out["courses"]}
    out["known_courses"] = sorted(known, key=str.casefold)
    return out


def _clean_amount(raw, where: str) -> int | None:
    if raw is None or raw == "":
        return None
    if type(raw) is not int or raw < 0 or raw > MAX_PLAN:
        raise PlanRefused(f"{where}: reja butun so'm bo'lishi kerak.")
    return raw


def _clean_course(raw) -> str:
    name = " ".join(str(raw or "").split())
    if not name:
        raise PlanRefused("Kurs nomi bo'sh bo'lmasin.")
    if len(name) > 120:
        raise PlanRefused("Kurs nomi 120 belgidan oshmasin.")
    return name


def set_plans(month: str, data: dict, *, by) -> dict:
    """Upsert the month's plan: each of ``kirim``, ``chiqim`` and ``courses`` given is written, a null one is removed,
    one left out stays as it was. Sending the same plan twice changes nothing."""
    if not isinstance(data, dict):
        raise PlanRefused("Reja noto'g'ri.")
    wanted: list[tuple[str, str, int | None]] = []
    for kind, word in ((PlanKind.INCOME, "Kirim"), (PlanKind.EXPENSE, "Chiqim")):
        if kind.value in data:
            wanted.append((kind.value, "", _clean_amount(data[kind.value], word)))
    courses = data.get("courses")
    if courses is not None:
        if not isinstance(courses, list):
            raise PlanRefused("Kurslar rejasi ro'yxat bo'lishi kerak.")
        seen = set()
        for item in courses:
            if not isinstance(item, dict):
                raise PlanRefused("Kurslar rejasi noto'g'ri.")
            name = _clean_course(item.get("course"))
            if name.casefold() in seen:
                raise PlanRefused(f'"{name}" kursi ikki marta berilgan.')
            seen.add(name.casefold())
            wanted.append((PlanKind.COURSE.value, name, _clean_amount(item.get("amount"), name)))
    now = timezone.now()
    with transaction.atomic():
        for kind, course, amount in wanted:
            existing = MonthlyPlan.objects.select_for_update().filter(month=month, kind=kind, course=course).first()
            if amount is None:
                if existing is not None:
                    existing.delete()
            elif existing is None:
                MonthlyPlan.objects.create(month=month, kind=kind, course=course, amount=amount, updated_by=by, updated_at=now)
            elif existing.amount != amount:
                existing.amount, existing.updated_by, existing.updated_at = amount, by, now
                existing.save(update_fields=["amount", "updated_by", "updated_at"])
    return plans(month)

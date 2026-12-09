"""lc-up's Dashboard in the admin console (part 4 of leaving lc-up; user 2026-12-03: "hatto dashboardni ham lc-upga
yaqin qiling functionlariga ui/uxlarigacha").

One read for the whole page, for a period: today, this week, this month, or any stretch up to a year.

* **People tiles** (``view_people``): active, demo, the two kinds of frozen (frozen for an unpaid month, and stopped
  studying: owner 2026-12-09), newly started and left students, who came to a demo lesson
  and who did not, the period's attendance, and the groups with their teachers. Active, demo and frozen are as they
  stand now; the rest are counted inside the period.
* **Money tiles** (``view_reports``): payments, first payers, extra income, Kirim (payments less refunds, and extra
  income), expenses, salaries, Chiqim (expenses and salaries) with what stayed, and the debt as it stands now. Each
  period tile carries the same figure for the period before (lc-up's "−97.25%").
* **Bars**: groups and students per course, revenue per course, students and revenue per branch, the three teachers
  with the most students, and twelve months of money in and out for one year.

Read-only, every query bounded by the period (or the year), none per row: what grows is the rows each aggregate adds up,
never the number of queries. Money in is the ledger's rows plus lc-up's from before the ledger opened
(``billing.PastPayment``), as the Kassa and the period report read it; the debt is lc-up's balances until the cutover and
the ledger's after (``lcup.finance._ledger_reads``).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from django.db.models import Count, Exists, Min, OuterRef, Q, Sum
from django.db.models.functions import ExtractMonth
from django.utils import timezone

from access import constants as C
from billing.models import Entry, EntryKind, Expense, ExtraIncome, PastPayment, SalaryPayment
from classes.models import Classroom, ClassroomMembership
from classes.models_attendance import AttendanceRecord
from users import audience as A
from users.models import RoleChange, User
from users.people_detail import demo_only_q, stopped_q

M = ClassroomMembership
PERIODS = ("today", "week", "month", "range")
#: The longest stretch "Dan - gacha" covers.
MAX_DAYS = 366
CAME = (AttendanceRecord.STATUS_PRESENT, AttendanceRecord.STATUS_LATE)
_LEVEL_ORDER = {level: i for i, (level, _) in enumerate(Classroom.LEVEL_CHOICES)}
_LEVEL_WORDS = dict(Classroom.LEVEL_CHOICES)
_SUBJECT_WORDS = dict(Classroom.SUBJECT_CHOICES)


class PeriodRefused(ValueError):
    """Why the period cannot be read, in the console's words."""


@dataclass(frozen=True)
class Period:
    kind: str
    start: date
    end: date
    prev_start: date
    prev_end: date

    def as_dict(self) -> dict:
        return {
            "kind": self.kind, "from": self.start.isoformat(), "to": self.end.isoformat(),
            "prev_from": self.prev_start.isoformat(), "prev_to": self.prev_end.isoformat(),
        }


def _iso(raw, what: str) -> date:
    try:
        return date.fromisoformat(str(raw or "").strip())
    except ValueError:
        raise PeriodRefused(f"{what} sanasi noto'g'ri.") from None


def parse_period(kind, raw_from, raw_to, *, today: date) -> Period:
    """lc-up's switch. A period runs to today, and is compared with the whole period before it, as lc-up does: this
    month so far beside all of last month, this week beside last week, today beside yesterday."""
    kind = str(kind or "month").strip().lower()
    if kind == "today":
        return Period(kind, today, today, today - timedelta(days=1), today - timedelta(days=1))
    if kind == "week":
        start = today - timedelta(days=today.weekday())
        return Period(kind, start, today, start - timedelta(days=7), start - timedelta(days=1))
    if kind == "month":
        start = today.replace(day=1)
        prev_end = start - timedelta(days=1)
        return Period(kind, start, today, prev_end.replace(day=1), prev_end)
    if kind == "range":
        start, end = _iso(raw_from, "Boshlanish"), _iso(raw_to, "Tugash")
        if start > end:
            raise PeriodRefused("Boshlanish sanasi tugash sanasidan keyin bo'lmasin.")
        days = (end - start).days + 1
        if days > MAX_DAYS:
            raise PeriodRefused(f"Ko'pi bilan {MAX_DAYS} kun tanlang.")
        return Period(kind, start, end, start - timedelta(days=days), start - timedelta(days=1))
    raise PeriodRefused("Davr noto'g'ri: bugun, hafta, oy yoki sanalar.")


def course_label(level: str, subject: str) -> str:
    """"Junior Math": a course the way lc-up names it."""
    level, subject = str(level or "").lower(), str(subject or "")
    words = (_LEVEL_WORDS.get(level, level.title()), _SUBJECT_WORDS.get(subject, subject.title()))
    return " ".join(w for w in words if w) or "Kurssiz"


def _course_key(level, subject) -> tuple[int, str]:
    return (_LEVEL_ORDER.get(str(level or "").lower(), 99), str(subject or ""))


def _ranked(totals: dict[str, int]) -> list[dict]:
    rows = [{"label": label, "value": value} for label, value in totals.items() if value]
    return sorted(rows, key=lambda r: (-r["value"], r["label"]))


def _seated():
    """A student's live seat that pays: in a live class, not on demo, not frozen."""
    return M.objects.filter(
        role=M.ROLE_STUDENT, status=M.STATUS_ACTIVE, classroom__is_active=True, seat_status=M.SEAT_ACTIVE,
        user__is_frozen=False, user__role=C.ROLE_STUDENT,
    )


def _both(rows, field: str, period: Period, **extra) -> tuple[int, int]:
    """One aggregate over the period and the one before: ``(now, before)``."""
    picked = rows.filter(**{f"{field}__range": (period.prev_start, period.end)}, **extra)
    out = picked.aggregate(
        now=Sum("amount", filter=Q(**{f"{field}__gte": period.start})),
        before=Sum("amount", filter=Q(**{f"{field}__lte": period.prev_end})),
    )
    return out["now"] or 0, out["before"] or 0


# ── people ────────────────────────────────────────────────────────────────────────────────────────────────


def _students_now() -> dict:
    return User.objects.filter(is_active=True, role=C.ROLE_STUDENT).aggregate(
        total=Count("id"),
        active=Count("id", filter=Q(pk__in=_seated().values("user_id"))),
        trial=Count("id", filter=demo_only_q()),
        # Frozen for not paying: the account (``frozen_reason`` lcup_debt). Stopped studying: frozen in every group.
        frozen=Count("id", filter=Q(is_frozen=True, frozen_reason=A.FROZEN_LCUP_DEBT)),
        stopped=Count("id", filter=stopped_q()),
    )


def _started(period: Period) -> tuple[int, int]:
    """Students whose first paying seat began in the period (lc-up's "Faollashtirilgan"): a demo turned paid, or a new
    student; a move to another group keeps the first start, so it is not counted again."""
    firsts = (
        M.objects.filter(role=M.ROLE_STUDENT, seat_start_date__isnull=False)
        .exclude(seat_status=M.SEAT_TRIAL)
        .values("user_id").annotate(first=Min("seat_start_date"))
        .filter(first__range=(period.prev_start, period.end))
        .values_list("first", flat=True)
    )
    now = before = 0
    for first in firsts:
        if first >= period.start:
            now += 1
        else:
            before += 1
    return now, before


def _left(period: Period) -> tuple[int, int]:
    """Students who left the centre in the period: lc-up's sync and the desk's "leave" both write the move."""
    out = RoleChange.objects.filter(
        reason__in=(A.REASON_LEFT, A.REASON_LEFT_WITH_DEBT), reverted_at__isnull=True,
        created_at__date__range=(period.prev_start, period.end),
    ).aggregate(
        now=Count("user_id", distinct=True, filter=Q(created_at__date__gte=period.start)),
        before=Count("user_id", distinct=True, filter=Q(created_at__date__lte=period.prev_end)),
    )
    return out["now"], out["before"]


def _demo(period: Period) -> dict:
    """Students on a demo seat now, by what their register said in the period: came at least once, or only absent."""
    trial = M.objects.filter(
        role=M.ROLE_STUDENT, status=M.STATUS_ACTIVE, seat_status=M.SEAT_TRIAL,
        classroom_id=OuterRef("session__classroom_id"), user_id=OuterRef("student_id"),
    )
    marks = (
        AttendanceRecord.objects.filter(session__date__range=(period.start, period.end))
        .filter(Exists(trial))
        .values_list("student_id", "status").distinct()
    )
    came, absent = set(), set()
    for student, status in marks:
        if status in CAME:
            came.add(student)
        elif status == AttendanceRecord.STATUS_ABSENT:
            absent.add(student)
    return {"came": len(came), "missed": len(absent - came)}


def _attendance(period: Period) -> dict:
    out = AttendanceRecord.objects.filter(session__date__range=(period.start, period.end)).aggregate(
        came=Count("id", filter=Q(status__in=CAME)),
        absent=Count("id", filter=Q(status=AttendanceRecord.STATUS_ABSENT)),
    )
    marked = out["came"] + out["absent"]  # an excused absence is left out, as the registers count it
    return {"percent": round(out["came"] * 100 / marked, 1) if marked else None, "came": out["came"], "marked": marked}


def _groups(period: Period) -> dict:
    return Classroom.objects.aggregate(
        active=Count("id", filter=Q(is_active=True)),
        new=Count("id", filter=Q(created_at__date__range=(period.start, period.end))),
        teachers=Count("teacher_id", distinct=True, filter=Q(is_active=True)),
    )


def _courses() -> dict:
    groups: dict[tuple, int] = defaultdict(int)
    for level, subject, n in (
        Classroom.objects.filter(is_active=True).values_list("level", "subject").annotate(n=Count("id")).order_by()
    ):
        groups[(str(level or "").lower(), subject)] += n
    students: dict[tuple, int] = defaultdict(int)
    for level, subject, n in (
        _seated().values_list("classroom__level", "classroom__subject")
        .annotate(n=Count("user_id", distinct=True)).order_by()
    ):
        students[(str(level or "").lower(), subject)] += n

    def rows(totals):
        merged: dict[str, int] = defaultdict(int)
        for (level, subject), n in totals.items():
            merged[course_label(level, subject)] += n
        return _ranked(merged)

    return {"groups": rows(groups), "students": rows(students)}


def _top_teachers(limit: int = 3) -> list[dict]:
    rows = (
        _seated().filter(classroom__teacher__isnull=False)
        .values("classroom__teacher_id", "classroom__teacher__first_name", "classroom__teacher__last_name",
                "classroom__teacher__username")
        .annotate(n=Count("user_id", distinct=True))
        .order_by("-n", "classroom__teacher__first_name", "classroom__teacher_id")[:limit]
    )
    out = []
    for r in rows:
        name = f"{r['classroom__teacher__first_name'] or ''} {r['classroom__teacher__last_name'] or ''}".strip()
        out.append({"id": r["classroom__teacher_id"], "name": name or r["classroom__teacher__username"], "students": r["n"]})
    return out


def _branch_students() -> list[dict]:
    totals: dict[str, int] = defaultdict(int)
    for name, n in _seated().values_list("classroom__branch__name").annotate(n=Count("user_id", distinct=True)).order_by():
        totals[name or "Filialsiz"] += n
    return _ranked(totals)


def people(period: Period) -> dict:
    now = _students_now()
    started, left, groups = _started(period), _left(period), _groups(period)
    demo, attendance = _demo(period), _attendance(period)
    return {
        "active": {"value": now["active"], "total": now["total"]},
        "trial": {"value": now["trial"]},
        "frozen": {"value": now["frozen"]},
        "stopped": {"value": now["stopped"]},
        "started": {"value": started[0], "prev": started[1]},
        "left": {"value": left[0], "prev": left[1]},
        "demo_came": {"value": demo["came"]},
        "demo_missed": {"value": demo["missed"]},
        "attendance": {"value": attendance["percent"], "came": attendance["came"], "marked": attendance["marked"]},
        "groups": {"value": groups["active"], "new": groups["new"], "teachers": groups["teachers"]},
    }


# ── money ─────────────────────────────────────────────────────────────────────────────────────────────────


def _ledger_payments():
    return Entry.objects.filter(voided_at__isnull=True, kind__in=(EntryKind.PAYMENT, EntryKind.REFUND))


def _live(model):
    return model.objects.filter(voided_at__isnull=True)


def _payments(period: Period) -> dict:
    """Payments and refunds (below zero), now and before, from the ledger and lc-up's past payments."""
    out = {"paid": [0, 0], "refunded": [0, 0]}
    for rows in (_ledger_payments(), PastPayment.objects.filter(kind__in=(EntryKind.PAYMENT, EntryKind.REFUND))):
        agg = rows.filter(day__range=(period.prev_start, period.end)).aggregate(
            paid=Sum("amount", filter=Q(kind=EntryKind.PAYMENT, day__gte=period.start)),
            paid_before=Sum("amount", filter=Q(kind=EntryKind.PAYMENT, day__lte=period.prev_end)),
            refunded=Sum("amount", filter=Q(kind=EntryKind.REFUND, day__gte=period.start)),
            refunded_before=Sum("amount", filter=Q(kind=EntryKind.REFUND, day__lte=period.prev_end)),
        )
        out["paid"][0] += agg["paid"] or 0
        out["paid"][1] += agg["paid_before"] or 0
        out["refunded"][0] += agg["refunded"] or 0
        out["refunded"][1] += agg["refunded_before"] or 0
    return out


def _first_payers(period: Period) -> tuple[int, int]:
    """Accounts whose very first payment fell in the period (lc-up's "Birinchi to'lovini qilganlar")."""
    firsts: dict[int, date] = {}
    sources = (
        _live(Entry).filter(kind=EntryKind.PAYMENT),
        PastPayment.objects.filter(kind=EntryKind.PAYMENT, account__isnull=False),
    )
    for rows in sources:
        for account_id, first in (
            rows.values("account_id").annotate(first=Min("day")).filter(first__gte=period.prev_start)
            .values_list("account_id", "first")
        ):
            firsts[account_id] = min(first, firsts.get(account_id, first))
    if not firsts:
        return 0, 0
    earlier = set()
    for rows in sources:
        earlier |= set(rows.filter(account_id__in=list(firsts), day__lt=period.prev_start).values_list("account_id", flat=True).distinct())
    now = before = 0
    for account_id, first in firsts.items():
        if account_id in earlier or first > period.end:
            continue
        if first >= period.start:
            now += 1
        else:
            before += 1
    return now, before


def _debt() -> dict:
    """Everyone's debt as it stands: lc-up's balances until the cutover, the ledger's after (as /ops/finance reads)."""
    from lcup.finance import _ledger_reads

    reads = _ledger_reads()
    if reads is not None:
        owing = [total for total in reads.balances().values() if total < 0]
        return {"total": -sum(owing), "debtors": len(owing)}
    from lcup.models import LcupStudentLink

    out = LcupStudentLink.objects.filter(deleted_in_lcup=False, balance__lt=0).aggregate(total=Sum("balance"), n=Count("id"))
    return {"total": -int(out["total"] or 0), "debtors": out["n"]}


def _by_classroom(period: Period) -> dict[int, int]:
    """The period's payments less refunds, by the class they were paid for."""
    totals: dict[int, int] = defaultdict(int)
    ledger = (
        _ledger_payments().filter(day__range=(period.start, period.end), seat__classroom__isnull=False)
        .values_list("seat__classroom_id").annotate(t=Sum("amount")).order_by()
    )
    past = (
        PastPayment.objects.filter(day__range=(period.start, period.end), classroom__isnull=False)
        .values_list("classroom_id").annotate(t=Sum("amount")).order_by()
    )
    for rows in (ledger, past):
        for classroom_id, total in rows:
            totals[classroom_id] += total
    return totals


def _revenue_split(period: Period) -> dict:
    by_room = _by_classroom(period)
    courses: dict[str, int] = defaultdict(int)
    branches: dict[str, int] = defaultdict(int)
    for pk, level, subject, branch in Classroom.objects.filter(pk__in=list(by_room)).values_list(
        "pk", "level", "subject", "branch__name"
    ):
        courses[course_label(level, subject)] += by_room[pk]
        branches[branch or "Filialsiz"] += by_room[pk]
    return {"courses": _ranked(courses), "branches": _ranked(branches)}


def money(period: Period) -> dict:
    pay = _payments(period)
    extra = _both(_live(ExtraIncome), "day", period)
    expenses = _both(_live(Expense), "day", period)
    salaries = _both(_live(SalaryPayment), "day", period)
    first = _first_payers(period)
    kirim = [pay["paid"][i] + pay["refunded"][i] + extra[i] for i in (0, 1)]
    chiqim = [expenses[i] + salaries[i] for i in (0, 1)]
    debt = _debt()
    return {
        "payments": {"value": pay["paid"][0], "prev": pay["paid"][1], "refunded": -pay["refunded"][0]},
        "first_payment": {"value": first[0], "prev": first[1]},
        "extra_income": {"value": extra[0], "prev": extra[1]},
        "kirim": {"value": kirim[0], "prev": kirim[1]},
        "expenses": {"value": expenses[0], "prev": expenses[1]},
        "salaries": {"value": salaries[0], "prev": salaries[1]},
        "chiqim": {"value": chiqim[0], "prev": chiqim[1], "net": kirim[0] - chiqim[0]},
        "debt": {"value": debt["total"]},
        "debtors": {"value": debt["debtors"]},
    }


def year_series(year: int) -> list[dict]:
    """Twelve months of one year: money in (payments less refunds, and extra income), salaries and expenses."""
    first, last = date(year, 1, 1), date(year, 12, 31)
    months = {m: {"kirim": 0, "salaries": 0, "expenses": 0} for m in range(1, 13)}

    def add(rows, key):
        for month, total in (
            rows.filter(day__range=(first, last)).annotate(m=ExtractMonth("day")).values_list("m").annotate(t=Sum("amount")).order_by()
        ):
            months[month][key] += total or 0

    add(_ledger_payments(), "kirim")
    add(PastPayment.objects.filter(kind__in=(EntryKind.PAYMENT, EntryKind.REFUND)), "kirim")
    add(_live(ExtraIncome), "kirim")
    add(_live(SalaryPayment), "salaries")
    add(_live(Expense), "expenses")
    return [{"month": f"{year}-{m:02d}", **months[m]} for m in range(1, 13)]


def parse_year(raw, *, today: date) -> int:
    try:
        year = int(str(raw or "").strip() or today.year)
    except ValueError:
        return today.year
    return year if 2000 <= year <= today.year + 1 else today.year


def dashboard(period: Period, *, year: int, show_people: bool, show_money: bool) -> dict:
    body: dict = {"period": period.as_dict(), "generated_at": timezone.now().isoformat(), "people": None, "money": None}
    if show_people:
        body["people"] = people(period)
        body["courses"] = _courses()
        body["top_teachers"] = _top_teachers()
        body["branches"] = {"students": _branch_students()}
    if show_money:
        body["money"] = money(period)
        split = _revenue_split(period)
        body.setdefault("courses", {})["revenue"] = split["courses"]
        body.setdefault("branches", {})["revenue"] = split["branches"]
        body["year"] = {"year": year, "months": year_series(year)}
    return body


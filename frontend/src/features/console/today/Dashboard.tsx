"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarCheck,
  CalendarX,
  CircleAlert,
  CirclePause,
  ClipboardCheck,
  Coins,
  CreditCard,
  GraduationCap,
  Layers,
  MapPin,
  ReceiptText,
  Snowflake,
  Trophy,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  type LucideIcon,
} from "lucide-react";

import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { GroupedBarChart, ShareBars } from "../graphics/charts";
import { RollNumber } from "../RollNumber";
import { Avatar, DateField, Tabs, addDaysIso, buttonClass, tashkentToday, uzMoney, uzNumber } from "../ui";
import { changePercent, type Bar, type DashPeriod, type DashPeriodKind, type Dashboard } from "./dashboardApi";
import { Card } from "./parts";

// ─── the period switch (lc-up: Bugun · Haftalik · Oy · Dan - gacha) ───────────

const PERIODS: { kind: DashPeriodKind; label: string }[] = [
  { kind: "today", label: "Bugun" },
  { kind: "week", label: "Haftalik" },
  { kind: "month", label: "Oy" },
  { kind: "range", label: "Dan - gacha" },
];

/** The period a switch opens on: lc-up's dashboard opens on the month. */
export function defaultPeriod(today = tashkentToday()): DashPeriod {
  return { kind: "month", from: `${today.slice(0, 7)}-01`, to: today };
}

export function PeriodSwitch({ value, onChange, today = tashkentToday() }: { value: DashPeriod; onChange: (p: DashPeriod) => void; today?: string }) {
  return (
    <div role="group" aria-label="Davr" className="flex flex-wrap items-center gap-2">
      {PERIODS.map((p) => {
        const on = value.kind === p.kind;
        return (
          <button
            key={p.kind}
            type="button"
            aria-pressed={on}
            data-period={p.kind}
            onClick={() => onChange(p.kind === "range" ? { kind: "range", from: value.kind === "range" ? value.from : addDaysIso(today, -29), to: value.kind === "range" ? value.to : today } : { ...value, kind: p.kind })}
            className={buttonClass({
              variant: on ? "primary" : "ghost",
              className: cn("border", on ? "border-ms-primary" : "border-ms-primary bg-ms-card text-ms-primary-text hover:text-ms-primary-text"),
            })}
          >
            {p.kind === "range" ? <Icon name="cal" size="sm" /> : null}
            {p.label}
          </button>
        );
      })}
      {value.kind === "range" ? (
        <span className="animate-ms-fade-in flex items-center gap-2">
          <span className="w-[150px]">
            <DateField aria-label="Dan" value={value.from} max={value.to} today={today} onChange={(from) => onChange({ ...value, from })} />
          </span>
          <span className="text-ms-fg-3">–</span>
          <span className="w-[150px]">
            <DateField aria-label="Gacha" value={value.to} min={value.from} max={today} today={today} onChange={(to) => onChange({ ...value, to })} />
          </span>
        </span>
      ) : null}
    </div>
  );
}

// ─── the tiles (lc-up's 6 × 3) ──────────────────────────────────────────────

/** An icon square's colour, from the console's tokens (lc-up's "calm vivid" squares). */
type Hue = "primary" | "math" | "frozen" | "positive" | "attention" | "critical" | "rw" | "info";
const HUE: Record<Hue, string> = {
  primary: "var(--ms-primary)",
  math: "var(--ms-math)",
  frozen: "var(--ms-frozen)",
  positive: "var(--ms-positive)",
  attention: "var(--ms-attention)",
  critical: "var(--ms-critical)",
  rw: "var(--ms-rw)",
  info: "var(--ms-info)",
};

export type TileDef = {
  key: string;
  label: string;
  icon: LucideIcon;
  hue: Hue;
  value: string;
  /** Beside the number, smaller: "| 322", "+0". */
  second?: string;
  note?: string;
  /** Against the whole period before. */
  change?: number | null;
  /** Whether a rise is good news: an expense rising is not. */
  upIsGood?: boolean;
  critical?: boolean;
  href: string;
  title?: string;
};

const n = uzNumber;

/**
 * Every tile the reader may see, in lc-up's order: people first (``view_people``), then money (``view_reports``).
 * A tile whose half is null is not drawn at all — never as a zero.
 */
export function dashboardTiles(d: Dashboard): TileDef[] {
  const p = d.people;
  const m = d.money;
  const out: (TileDef | null)[] = [
    p ? { key: "active", label: "Faol o'quvchilar", icon: GraduationCap, hue: "primary", value: n(p.active.value), second: `| ${n(p.active.total)}`, href: "/ops/students?status=active", title: `Faol: ${n(p.active.value)} · jami talabalar: ${n(p.active.total)}` } : null,
    p ? { key: "trial", label: "Sinovdagi o'quvchilar", icon: UserPlus, hue: "math", value: n(p.trial.value), href: "/ops/trials" } : null,
    // The two kinds of frozen apart (owner 2026-12-09): the account frozen for an unpaid month, and the student frozen in
    // every group (stopped studying).
    p ? { key: "frozen", label: "To'lamagani uchun muzlatilgan", icon: Snowflake, hue: "frozen", value: n(p.frozen.value), href: "/ops/students?show=debt_frozen" } : null,
    p ? { key: "stopped", label: "O'qishni to'xtatgan", icon: CirclePause, hue: "frozen", value: n(p.stopped?.value ?? 0), href: "/ops/students?show=stopped" } : null,
    p ? { key: "started", label: "Faollashtirilgan o'quvchilar", icon: UserCheck, hue: "positive", value: n(p.started.value), change: changePercent(p.started.value, p.started.prev), upIsGood: true, href: "/ops/students" } : null,
    m ? { key: "first_payment", label: "Birinchi to'lovini qilganlar", icon: Banknote, hue: "math", value: n(m.first_payment.value), change: changePercent(m.first_payment.value, m.first_payment.prev), upIsGood: true, href: "/ops/finance/tolovlar" } : null,
    p ? { key: "left", label: "Ketgan o'quvchilar", icon: UserMinus, hue: "rw", value: n(p.left.value), change: changePercent(p.left.value, p.left.prev), upIsGood: false, href: "/ops/archive" } : null,

    p ? { key: "demo_came", label: "Demo darsga keldi", icon: CalendarCheck, hue: "attention", value: n(p.demo_came.value), href: "/ops/trials" } : null,
    p ? { key: "demo_missed", label: "Demo darsga kelmadi", icon: CalendarX, hue: "rw", value: n(p.demo_missed.value), href: "/ops/trials" } : null,
    p
      ? {
          key: "attendance",
          label: "Davomat",
          icon: ClipboardCheck,
          hue: "positive",
          value: p.attendance.value === null ? "—" : `${p.attendance.value}%`,
          note: p.attendance.marked ? `${n(p.attendance.came)} / ${n(p.attendance.marked)} belgi` : "Davomat qilinmagan",
          href: "/ops/reports/davomat",
        }
      : null,
    p ? { key: "groups", label: "Guruhlar soni", icon: Layers, hue: "primary", value: n(p.groups.value), second: `+${n(p.groups.new)}`, note: `${n(p.groups.teachers)} ta o'qituvchi`, href: "/ops/classrooms" } : null,
    m
      ? {
          key: "payments",
          label: "To'lovlar",
          icon: CreditCard,
          hue: "positive",
          value: n(m.payments.value),
          note: m.payments.refunded ? `Qaytarilgan: ${uzMoney(m.payments.refunded)}` : undefined,
          change: changePercent(m.payments.value, m.payments.prev),
          upIsGood: true,
          href: "/ops/finance/tolovlar",
        }
      : null,
    m ? { key: "extra_income", label: "Qo'shimcha daromadlar", icon: Coins, hue: "positive", value: n(m.extra_income.value), change: changePercent(m.extra_income.value, m.extra_income.prev), upIsGood: true, href: "/ops/finance/daromadlar" } : null,

    m ? { key: "kirim", label: "Kirim", icon: ArrowDownLeft, hue: "positive", value: n(m.kirim.value), change: changePercent(m.kirim.value, m.kirim.prev), upIsGood: true, href: "/ops/reports/pul-oqimi" } : null,
    m ? { key: "expenses", label: "Xarajatlar", icon: ReceiptText, hue: "critical", value: n(m.expenses.value), change: changePercent(m.expenses.value, m.expenses.prev), upIsGood: false, href: "/ops/finance/xarajatlar" } : null,
    m ? { key: "salaries", label: "Ish haqi", icon: Briefcase, hue: "attention", value: n(m.salaries.value), change: changePercent(m.salaries.value, m.salaries.prev), upIsGood: false, href: "/ops/finance/ish-haqi" } : null,
    m ? { key: "chiqim", label: "Chiqim", icon: ArrowUpRight, hue: "rw", value: n(m.chiqim.value), note: `Kirim − chiqim: ${uzMoney(m.chiqim.net)}`, change: changePercent(m.chiqim.value, m.chiqim.prev), upIsGood: false, href: "/ops/finance/kassa" } : null,
    m ? { key: "debt", label: "Qarzdorlik summasi", icon: CircleAlert, hue: "critical", value: n(-m.debt.value), critical: m.debt.value > 0, href: "/ops/finance/qarzdorlar" } : null,
    m ? { key: "debtors", label: "Qarzdorlar soni", icon: UserX, hue: "critical", value: n(m.debtors.value), critical: m.debtors.value > 0, href: "/ops/finance/qarzdorlar" } : null,
  ];
  return out.filter((t): t is TileDef => t !== null);
}

/** "16:18": when the numbers were read, by Tashkent's clock. */
export function updatedAt(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

function ChangePill({ change, upIsGood }: { change: number; upIsGood?: boolean }) {
  const flat = change === 0;
  const good = flat ? null : change > 0 === (upIsGood !== false);
  return (
    <span
      data-change
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-0.5 rounded-full px-2 text-[12px] font-semibold tabular-nums",
        flat ? "bg-ms-surface-2 text-ms-fg-3" : good ? "bg-ms-positive-soft text-ms-positive-fg" : "bg-ms-critical-soft text-ms-critical-fg",
      )}
    >
      {flat ? "–" : change > 0 ? "↗" : "↘"} {change > 0 ? "+" : ""}
      {change}%
    </span>
  );
}

function Tile({ t, updated, delay }: { t: TileDef; updated: string; delay: number }) {
  const Glyph = t.icon;
  return (
    <Link
      href={t.href}
      data-tile={t.key}
      title={[t.title, updated ? `Yangilangan: ${updated}` : ""].filter(Boolean).join(" · ") || undefined}
      className="animate-ms-card-in ms-transition flex min-h-[132px] min-w-0 flex-col gap-3 rounded-ms-card border border-ms-border bg-ms-card p-4 shadow-ms-1 hover:border-ms-border-strong"
      style={{ animationDelay: `${delay}ms` }}
    >
      <span className="flex items-start gap-3">
        <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-white shadow-ms-1" style={{ background: HUE[t.hue] }}>
          <Glyph className="size-[18px]" />
        </span>
        <span className="min-w-0 pt-0.5 text-[14px] font-medium leading-[18px] text-ms-fg">{t.label}</span>
      </span>
      <span className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <RollNumber value={t.value} className={cn("text-[26px] font-semibold leading-8 tracking-[-0.01em] tabular-nums", t.critical ? "text-ms-critical-fg" : "text-ms-fg")} />
          {t.second ? <span className="text-[17px] font-medium tabular-nums text-ms-fg-2">{t.second}</span> : null}
        </span>
        {typeof t.change === "number" ? <ChangePill change={t.change} upIsGood={t.upIsGood} /> : null}
      </span>
      {t.note ? <span className="-mt-1.5 truncate text-[12.5px] text-ms-fg-3">{t.note}</span> : null}
      {updated ? <span className="sr-only">Yangilangan: {updated}</span> : null}
    </Link>
  );
}

export function TileGrid({ data }: { data: Dashboard }) {
  const tiles = dashboardTiles(data);
  const updated = updatedAt(data.generated_at);
  if (!tiles.length) return null;
  return (
    <section aria-label="Ko'rsatkichlar" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
      {tiles.map((t, i) => (
        <Tile key={t.key} t={t} updated={updated} delay={Math.min(i, 17) * 20} />
      ))}
    </section>
  );
}

export function TileSkeleton({ count = 12 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="flex min-h-[132px] flex-col gap-3 rounded-ms-card border border-ms-border bg-ms-card p-4">
          <span className="animate-ms-shimmer size-9 rounded-[10px]" />
          <span className="animate-ms-shimmer mt-auto h-7 w-20 rounded-[6px]" />
        </span>
      ))}
    </div>
  );
}

// ─── course, branch and teacher cards ───────────────────────────────────────

function More({ href }: { href: string }) {
  return (
    <Link href={href} className={buttonClass({ variant: "subtle", size: "sm" })}>
      Batafsil
      <Icon name="right" size="sm" />
    </Link>
  );
}

function Bars({ rows }: { rows: Bar[] | undefined }) {
  if (!rows?.length) return <p className="text-[14px] font-medium text-ms-critical-fg">Ma&apos;lumot topilmadi</p>;
  return <ShareBars rows={rows} top={5} tone="primary" restNoun={["kurs", "kurslar"]} format={uzNumber} />;
}

export function CourseCards({ data }: { data: Dashboard }) {
  const people = Boolean(data.people);
  const money = Boolean(data.money);
  const [branchTab, setBranchTab] = useState<"students" | "revenue">(people ? "students" : "revenue");
  const [courseTab, setCourseTab] = useState<"students" | "revenue">(people ? "students" : "revenue");
  if (!people && !money) return null;
  const branchTabs = [
    ...(people ? [{ id: "students" as const, label: "Faol o'quvchilar" }] : []),
    ...(money ? [{ id: "revenue" as const, label: "Kirim (tushum)" }] : []),
  ];
  return (
    <div className="grid items-stretch gap-4 lg:grid-cols-3">
      {people ? (
        <Card title="Kurslar bo'yicha guruhlar soni" icon={<Square icon={Layers} hue="math" />} action={<More href="/ops/classrooms" />} delay={120}>
          <Bars rows={data.courses?.groups} />
        </Card>
      ) : null}
      <Card
        title={people ? "Kurslar bo'yicha o'quvchilar soni" : "Kurslar bo'yicha kirim"}
        icon={<Square icon={BookOpen} hue="positive" />}
        action={<More href="/ops/reports/kurs-daromad" />}
        delay={160}
      >
        {people && money ? (
          <Tabs
            label="Kurslar bo'yicha"
            idPrefix="dash-course"
            tabs={[
              { id: "students", label: "O'quvchilar" },
              { id: "revenue", label: "Kirim" },
            ]}
            value={courseTab}
            onChange={setCourseTab}
          />
        ) : null}
        {courseTab === "students" && people ? <Bars rows={data.courses?.students} /> : <Bars rows={data.courses?.revenue} />}
      </Card>
      <Card title="Filiallar bo'yicha" icon={<Square icon={MapPin} hue="primary" />} delay={200}>
        {branchTabs.length > 1 ? <Tabs label="Filiallar bo'yicha" idPrefix="dash-branch" tabs={branchTabs} value={branchTab} onChange={setBranchTab} /> : null}
        {branchTab === "students" && people ? <Bars rows={data.branches?.students} /> : <Bars rows={data.branches?.revenue} />}
      </Card>
    </div>
  );
}

function Square({ icon: Glyph, hue }: { icon: LucideIcon; hue: Hue }) {
  return (
    <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-white" style={{ background: HUE[hue] }}>
      <Glyph className="size-[18px]" />
    </span>
  );
}

export function TopTeachers({ data }: { data: Dashboard }) {
  if (!data.people) return null;
  const rows = data.top_teachers ?? [];
  return (
    <Card title="O'quvchi soni bo'yicha ustozlar (Top 3)" icon={<Square icon={Trophy} hue="attention" />} action={<More href="/ops/reports/oqituvchi-reytingi" />} delay={240}>
      {rows.length ? (
        <ol className="grid gap-3 sm:grid-cols-3">
          {rows.map((t, i) => (
            <li key={t.id}>
              <Link href={`/ops/staff/${t.id}`} data-teacher={t.id} className="ms-transition flex min-w-0 items-center gap-3 rounded-ms-ctl border border-ms-border bg-ms-surface px-3.5 py-3 hover:border-ms-border-strong">
                <span className="relative shrink-0">
                  <Avatar name={t.name} />
                  <span className="absolute -bottom-1 -right-1 inline-flex size-[18px] items-center justify-center rounded-full bg-ms-attention text-[11px] font-semibold text-white">{i + 1}</span>
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[14.5px] font-semibold text-ms-fg">{t.name}</span>
                  <span className="text-[13px] text-ms-fg-3">
                    <b className="font-semibold text-ms-fg">{uzNumber(t.students)}</b> nafar
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[14px] text-ms-fg-3">Ma&apos;lumot topilmadi</p>
      )}
    </Card>
  );
}

// ─── the year of money ──────────────────────────────────────────────────────

const MONTHS_SHORT = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"];

/** An axis tick the way lc-up writes it: 150 000 000 → "150 mln". */
export function mln(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `${Math.round((v / 1_000_000) * 10) / 10} mln`;
  if (Math.abs(v) >= 1_000) return `${Math.round(v / 1_000)} ming`;
  return String(Math.round(v));
}

export function YearChart({ data, year, onYear, thisYear }: { data: Dashboard; year: number; onYear: (y: number) => void; thisYear: number }) {
  if (!data.money || !data.year) return null;
  const months = data.year.months;
  const yearSwitch = (
    <span className="mt-1 inline-flex items-center gap-1">
      <button type="button" aria-label="Oldingi yil" onClick={() => onYear(year - 1)} className={buttonClass({ variant: "ghost", size: "sm", className: "px-2" })}>
        <Icon name="left" size="sm" />
      </button>
      <span data-year className="min-w-[44px] text-center text-[14px] font-semibold tabular-nums text-ms-fg">
        {year}-yil
      </span>
      <button type="button" aria-label="Keyingi yil" disabled={year >= thisYear} onClick={() => onYear(year + 1)} className={buttonClass({ variant: "ghost", size: "sm", className: "px-2 disabled:opacity-40" })}>
        <Icon name="right" size="sm" />
      </button>
    </span>
  );
  return (
    <Card title="Daromad va chiqimlar oylar kesimida" icon={<Square icon={BarChart3} hue="primary" />} delay={280}>
      <GroupedBarChart
        title={`${data.year.year}-yil`}
        sub={yearSwitch}
        series={[
          { label: "Kirim", tone: "primary" },
          { label: "Maosh", tone: "positive" },
          { label: "Xarajatlar", tone: "attention" },
        ]}
        groups={months.map((m, i) => ({ label: MONTHS_SHORT[i], full: `${MONTHS_SHORT[i]} ${data.year!.year}`, values: [m.kirim, m.salaries, m.expenses] }))}
        format={mln}
        formatValue={uzMoney}
        link={{ href: "/ops/reports/pul-oqimi", label: "Pul oqimi hisoboti" }}
      />
    </Card>
  );
}

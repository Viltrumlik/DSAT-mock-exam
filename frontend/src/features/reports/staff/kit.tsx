"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Badge, ErrorState, LoadingState, Select, StatTile, UZ_MONTHS, type BadgeTone, type Tone } from "@/features/console/ui";
import { BOX, LIST_TABLE, TD, TD_R, TH, TH_R, TR, currentMonth } from "@/features/finance/FinancePanels";
import { formatApiErrorForToast } from "@/lib/apiError";
import type { Verdict } from "../api/staff";

/**
 * What the teacher, communication and staff reports share (lc-up's report anatomy): the title over its one-line note,
 * the year and month pickers, the number cards, lc-up's coloured percent bars, the verdict pill and the strip table's
 * classes. Everything else is the console's own (`@/features/console/ui`, the finance tables).
 */

export { BOX, LIST_TABLE, TD, TD_R, TH, TH_R, TR };

/** lc-up's report head: the title, and what it shows in a line under it; the page's buttons on the right. */
export function ReportTitle({ title, note, children }: { title: string; note: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start gap-3">
      <span className="flex min-w-0 flex-col">
        <h1 className="text-[20px] font-semibold leading-7 text-ms-fg">{title}</h1>
        <p className="text-[14px] text-ms-fg-3">{note}</p>
      </span>
      <span className="flex-1" />
      {children}
    </header>
  );
}

/** lc-up's number cards: one row of up to four. */
export function Cards({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

export function Card({ label, value, unit, sub, tone }: { label: string; value: string | number; unit?: string; sub?: ReactNode; tone?: Tone }) {
  return <StatTile label={label} value={value} unit={unit} sub={sub} tone={tone} className={BOX} />;
}

/** "75.0" → "75%", one decimal only when it says something; "—" over nobody. */
export function pct(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

/** The current year, back to 2024: lc-up's "Yil". */
export function yearOptions(now: Date = new Date()): { value: string; label: string }[] {
  const out = [];
  for (let y = now.getFullYear(); y >= 2024; y--) out.push({ value: String(y), label: String(y) });
  return out;
}

const MONTH_OPTIONS = UZ_MONTHS.map((m, i) => ({ value: String(i + 1).padStart(2, "0"), label: m[0].toUpperCase() + m.slice(1) }));

/** lc-up's "Yil" and "Oy" over a month key ("2026-12"). */
export function YearMonth({ value, onChange }: { value: string; onChange: (month: string) => void }) {
  const [year, month] = value.split("-");
  return (
    <>
      <Select aria-label="Yil" value={year} options={yearOptions()} onChange={(y) => onChange(`${y}-${month}`)} />
      <Select aria-label="Oy" value={month} options={MONTH_OPTIONS} onChange={(m) => onChange(`${year}-${m}`)} />
    </>
  );
}

export { currentMonth };

const VERDICT: Record<Verdict, { tone: BadgeTone; word: string }> = {
  yaxshi: { tone: "positive", word: "Yaxshi" },
  ortacha: { tone: "attention", word: "O'rtacha" },
  zaif: { tone: "critical", word: "Zaif" },
};

export function VerdictBadge({ verdict }: { verdict: Verdict | null }) {
  if (!verdict) return <span className="text-ms-fg-3">—</span>;
  const v = VERDICT[verdict];
  return (
    <Badge tone={v.tone} dot>
      {v.word}
    </Badge>
  );
}

export type BarTone = "positive" | "attention" | "critical" | "info" | "neutral";
const BAR: Record<BarTone, string> = {
  positive: "bg-ms-positive",
  attention: "bg-ms-attention",
  critical: "bg-ms-critical",
  info: "bg-ms-info",
  neutral: "bg-ms-surface-3",
};
const BAR_TEXT: Record<BarTone, string> = {
  positive: "text-ms-positive-fg",
  attention: "text-ms-attention-fg",
  critical: "text-ms-critical-fg",
  info: "text-ms-info-fg",
  neutral: "text-ms-fg-3",
};

/** lc-up's verdict colours for a percent: at `good` or more green, from `fair` amber, below red. */
export function toneOf(value: number | null, good: number, fair: number): BarTone {
  if (value === null) return "neutral";
  return value >= good ? "positive" : value >= fair ? "attention" : "critical";
}

/**
 * lc-up's percent bars (Davomat sifati, Guruh dolzarbligi): one row per name, a bar to 100% coloured by its verdict,
 * the number on the right — zeros included, as lc-up draws them. A legend under them names the colours.
 */
export function PercentBars({
  title,
  sub,
  rows,
  legend,
}: {
  title: string;
  sub: string;
  rows: { label: string; value: number | null; tone: BarTone }[];
  legend: { tone: BarTone; label: string }[];
}) {
  return (
    <section className={cn(BOX, "flex flex-col gap-3 p-4")} aria-label={title}>
      <span className="flex flex-col">
        <span className="text-[15px] font-semibold text-ms-fg">{title}</span>
        <span className="text-[13px] text-ms-fg-3">{sub}</span>
      </span>
      <ul className="flex flex-col">
        {rows.map((r) => (
          <li key={r.label} data-bar className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_3.5rem] items-center gap-3 border-b border-ms-line py-1.5 text-[13.5px] last:border-b-0">
            <span className="truncate text-ms-fg" title={r.label}>
              {r.label}
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-ms-surface-2">
              <span className={cn("block h-full rounded-full", BAR[r.tone])} style={{ width: `${Math.min(100, Math.max(0, r.value ?? 0))}%` }} />
            </span>
            <span className={cn("text-right font-semibold tabular-nums", BAR_TEXT[r.tone])}>{pct(r.value)}</span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap gap-4 text-[12.5px] text-ms-fg-2">
        {legend.map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2.5 rounded-full", BAR[l.tone])} />
            {l.label}
          </span>
        ))}
      </p>
    </section>
  );
}

/** A small bar inside a table cell, with its percent. */
export function CellBar({ value, tone }: { value: number | null; tone: BarTone }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-ms-surface-2">
        <span className={cn("block h-full rounded-full", BAR[tone])} style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }} />
      </span>
      <span className="font-semibold tabular-nums">{pct(value)}</span>
    </span>
  );
}

/** lc-up's finding under a report: the one line that says what the numbers mean. */
export function Finding({ children }: { children: ReactNode }) {
  return <p className="rounded-ms-card border border-ms-info-line bg-ms-info-soft px-4 py-3 text-[14px] text-ms-fg">{children}</p>;
}

/** Loading, or the server's refusal as an error (never an empty list), or the report. */
export function ReportState({ query, what, children }: { query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; what: string; children: ReactNode }) {
  if (query.isPending) return <LoadingState />;
  if (query.isError) {
    const status = (query.error as { response?: { status?: number } } | null)?.response?.status;
    return (
      <div className="flex flex-col gap-2">
        <ErrorState what={what} onRetry={() => void query.refetch()} />
        {status === 400 ? <p className="text-[13px] text-ms-fg-3">{formatApiErrorForToast(query.error)}</p> : null}
      </div>
    );
  }
  return <>{children}</>;
}

/** A teacher's name with their phone under it, as lc-up lists them. */
export function TeacherCell({ name, phone }: { name: string; phone?: string }) {
  return (
    <span className="flex flex-col">
      <span className="font-medium text-ms-fg">{name}</span>
      {phone ? <span className="text-[13px] tabular-nums text-ms-fg-3">{phone}</span> : null}
    </span>
  );
}

/** "2026-12-01T11:17:00+05:00" → "2026-12-01 11:17", as lc-up prints a moment. */
export function moment(iso: string | null | undefined): string {
  if (!iso) return "—";
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ChartFrame } from "@/features/console/graphics";
import { courseColor, courseLevelOf, signedAmount } from "@/features/console/ui";

/**
 * The three graphics lc-up's money reports draw that the console had none of (r01, r03–r06): a share as a ring with
 * its legend ("Kurslar ulushi", "Sabablar bo'yicha ulush"), a month's total as a bar with its amount on top ("Oxirgi 6
 * oy"), and plan beside fact for money in and out (Pul oqimi). Each sits in `ChartFrame`, so each has its "Jadval" view
 * with the exact values. Kept here, next to the reports that use them; they can move to `console/graphics` once a
 * second place needs one.
 */

/** "5.2 mln", "200 ming", "11.8 mlrd": lc-up's short amounts over a bar and inside a ring. */
export function compactSom(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  const short = (v: number) => (v >= 1000 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, ""));
  if (abs >= 1e9) return `${sign}${short(abs / 1e9)} mlrd`;
  if (abs >= 1e6) return `${sign}${short(abs / 1e6)} mln`;
  if (abs >= 1e3) return `${sign}${Math.round(abs / 1e3)} ming`;
  return signedAmount(n);
}

/** The ring's hues when the rows are not courses: brand first, then the course hues, then the verdict-free rest. */
const PALETTE = [
  "var(--ms-primary)",
  "var(--ms-course-junior)",
  "var(--ms-course-middle)",
  "var(--ms-course-foundation)",
  "var(--ms-course-senior)",
  "var(--ms-attention)",
  "var(--ms-positive)",
  "var(--ms-neutral)",
];

/** A course's own hue ("Junior Math" → Junior's violet), else the palette's by place. */
export function shareColor(label: string, index: number, byCourse: boolean): string {
  if (byCourse) {
    const level = courseLevelOf(null, label);
    if (level) return courseColor(level);
    return "var(--ms-neutral)";
  }
  return PALETTE[index % PALETTE.length];
}

export type ShareRow = { label: string; value: number };

/**
 * A total and its parts as a ring, largest first, with the legend beside it (lc-up's "Kurslar ulushi" and "Sabablar
 * bo'yicha ulush"). Rows past `top` join one quiet "Boshqalar" slice. Nothing above zero draws no ring: the empty line.
 */
export function ShareDonut({
  title,
  sub,
  rows,
  byCourse = false,
  top = 6,
  centerLabel = "jami · so'm",
  format = signedAmount,
  empty = "Ma'lumot topilmadi",
}: {
  title: ReactNode;
  sub?: ReactNode;
  rows: ShareRow[];
  /** Colour a slice by the course its label names. */
  byCourse?: boolean;
  top?: number;
  centerLabel?: string;
  format?: (n: number) => string;
  empty?: string;
}) {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, top);
  const rest = sorted.slice(top).reduce((s, r) => s + r.value, 0);
  const slices = rest > 0 ? [...head, { label: "Boshqalar", value: rest }] : head;
  const total = slices.reduce((s, r) => s + r.value, 0);
  const R = 52;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <ChartFrame
      title={title}
      sub={sub}
      table={{ head: ["Nomi", "Summa", "Ulush"], rows: slices.map((s) => [s.label, format(s.value), `${total ? ((s.value * 100) / total).toFixed(1) : "0"}%`]) }}
    >
      {total <= 0 ? (
        <p data-chart-empty className="py-8 text-center text-[15px] font-medium text-ms-critical">
          {empty}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-6">
          <svg viewBox="0 0 140 140" role="img" aria-label={`${typeof title === "string" ? title : "Ulush"}: ${compactSom(total)}`} className="size-[150px] shrink-0 font-ms-sans">
            <circle cx={70} cy={70} r={R} fill="none" className="stroke-ms-surface-2" strokeWidth={18} />
            {slices.map((s, i) => {
              const length = (s.value / total) * C;
              const dash = `${Math.max(length - (slices.length > 1 ? 1.5 : 0), 0.5)} ${C}`;
              const el = (
                <circle
                  key={s.label}
                  cx={70}
                  cy={70}
                  r={R}
                  fill="none"
                  stroke={s.label === "Boshqalar" ? "var(--ms-surface-3)" : shareColor(s.label, i, byCourse)}
                  strokeWidth={18}
                  strokeDasharray={dash}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 70 70)"
                >
                  <title>{`${s.label}: ${format(s.value)}`}</title>
                </circle>
              );
              offset += length;
              return el;
            })}
            <text x={70} y={70} textAnchor="middle" className="fill-ms-fg text-[19px] font-bold tabular-nums">
              {compactSom(total)}
            </text>
            <text x={70} y={88} textAnchor="middle" className="fill-ms-fg-3 text-[10px]">
              {centerLabel}
            </text>
          </svg>
          <ul className="flex min-w-[220px] flex-1 flex-col gap-2 text-[14px]">
            {slices.map((s, i) => (
              <li key={s.label} className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-[3px]"
                  style={{ background: s.label === "Boshqalar" ? "var(--ms-surface-3)" : shareColor(s.label, i, byCourse) }}
                />
                <span className="min-w-0 flex-1 truncate font-medium text-ms-fg" title={s.label}>
                  {s.label}
                </span>
                <span className="font-semibold tabular-nums text-ms-fg">{format(s.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ChartFrame>
  );
}

/** One bar a month with its amount on top, the chosen (last) month marked (lc-up's "Oxirgi 6 oy"). */
export function MonthBars({
  title,
  sub,
  bars,
  current,
}: {
  title: ReactNode;
  sub?: ReactNode;
  /** Oldest first. */
  bars: { label: string; full: string; value: number }[];
  /** The label of the month the report is for: its bar and label are drawn stronger. */
  current?: string;
}) {
  const max = Math.max(0, ...bars.map((b) => b.value)) || 1;
  const slot = 72;
  const W = Math.max(bars.length * slot, 1);
  const top = 22;
  const base = 150;
  return (
    <ChartFrame title={title} sub={sub} table={{ head: ["Oy", "Summa"], rows: bars.map((b) => [b.full, signedAmount(b.value)]) }}>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} 176`} role="img" aria-label={typeof title === "string" ? title : "Oylar"} className="h-auto w-full font-ms-sans" style={{ minWidth: Math.min(W, 420) }}>
          <path d={`M0 ${base}H${W}`} className="stroke-ms-border-strong" strokeWidth={1} />
          {bars.map((b, i) => {
            const h = b.value > 0 ? Math.max(3, ((base - top) * b.value) / max) : 0;
            const x = i * slot + 16;
            const mine = b.label === current;
            return (
              <g key={b.full} className="animate-ms-fade-in" style={{ animationDelay: `${i * 40}ms` }}>
                <title>{`${b.full}: ${signedAmount(b.value)}`}</title>
                {h > 0 ? <rect x={x} y={base - h} width={slot - 32} height={h} rx={4} className={mine ? "fill-ms-primary" : "fill-ms-primary opacity-50"} /> : null}
                <text x={x + (slot - 32) / 2} y={base - h - 6} textAnchor="middle" className={cn("text-[11.5px] tabular-nums", mine ? "fill-ms-fg font-semibold" : "fill-ms-fg-3")}>
                  {compactSom(b.value)}
                </text>
                <text x={x + (slot - 32) / 2} y={base + 18} textAnchor="middle" className={cn("text-[12px]", mine ? "fill-ms-fg font-semibold" : "fill-ms-fg-3")}>
                  {b.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </ChartFrame>
  );
}

export type PlanFactBar = { label: string; full: string; kirim: number; kirimPlan: number | null; chiqim: number; chiqimPlan: number | null };

/**
 * Pul oqimi's plan beside fact: per month, money in (green) and out (red), each with its plan as a pale bar behind the
 * fact. A month with no plan has no pale bar.
 */
export function PlanFactChart({ title, sub, bars }: { title: ReactNode; sub?: ReactNode; bars: PlanFactBar[] }) {
  const max = Math.max(1, ...bars.flatMap((b) => [b.kirim, b.kirimPlan ?? 0, b.chiqim, b.chiqimPlan ?? 0]));
  const slot = 96;
  const W = Math.max(bars.length * slot, 1);
  const top = 12;
  const base = 160;
  const bw = 24;
  const h = (v: number) => (v > 0 ? Math.max(2, ((base - top) * v) / max) : 0);
  const legend = [
    { label: "Kirim · fakt", cls: "bg-ms-positive" },
    { label: "Kirim · reja", cls: "bg-ms-positive opacity-30" },
    { label: "Chiqim · fakt", cls: "bg-ms-critical" },
    { label: "Chiqim · reja", cls: "bg-ms-critical opacity-30" },
  ];
  const plan = (v: number | null) => (v === null ? "—" : signedAmount(v));
  return (
    <ChartFrame
      title={title}
      sub={sub}
      table={{
        head: ["Oy", "Kirim reja", "Kirim fakt", "Chiqim reja", "Chiqim fakt"],
        rows: bars.map((b) => [b.full, plan(b.kirimPlan), signedAmount(b.kirim), plan(b.chiqimPlan), signedAmount(b.chiqim)]),
      }}
    >
      <div className="mb-2 flex flex-wrap gap-3 text-[12.5px] text-ms-fg-2">
        {legend.map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-[3px]", l.cls)} />
            {l.label}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} 184`} role="img" aria-label={typeof title === "string" ? title : "Reja va fakt"} className="h-auto w-full font-ms-sans" style={{ minWidth: Math.min(W, 480) }}>
          <path d={`M0 ${base}H${W}`} className="stroke-ms-border-strong" strokeWidth={1} />
          {bars.map((b, i) => {
            const x = i * slot + (slot - 2 * bw - 6) / 2;
            const pair = (left: number, fact: number, target: number | null, fill: string, word: string) => (
              <g>
                {target !== null && target > 0 ? <rect x={left - 3} y={base - h(target)} width={bw + 6} height={h(target)} rx={4} className={cn(fill, "opacity-25")} /> : null}
                {fact > 0 ? <rect x={left} y={base - h(fact)} width={bw} height={h(fact)} rx={3} className={fill} /> : null}
                <title>{`${b.full} · ${word}: fakt ${signedAmount(fact)}, reja ${plan(target)}`}</title>
              </g>
            );
            return (
              <g key={b.full} className="animate-ms-fade-in" style={{ animationDelay: `${i * 40}ms` }}>
                {pair(x, b.kirim, b.kirimPlan, "fill-ms-positive", "kirim")}
                {pair(x + bw + 6, b.chiqim, b.chiqimPlan, "fill-ms-critical", "chiqim")}
                <text x={x + bw + 3} y={base + 18} textAnchor="middle" className="fill-ms-fg-3 text-[12px]">
                  {b.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </ChartFrame>
  );
}

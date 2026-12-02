"use client";

import type { ReactNode } from "react";
import { AreaChart, DonutChart, StackedBarChart } from "@/components/ui/charts";
import { cn } from "@/lib/cn";
import { OUTCOME_COLOR, outcomeSlicesMs } from "./look";
import { OUTCOME } from "./outcome";
import { monthLabel, plural, shownName } from "./format";
import { LEVEL_NOUN, isGapNode } from "./tree";
import type { MonthKey, MonthlyStats, TreeLevel, TreeNode, TrendPoint } from "./types";

/**
 * The three pictures this page earns, and no more.
 *
 * The page had exactly one chart and it drew the same percentages the table under it already
 * listed. These three each answer something a table cannot:
 *
 * * the **donut** — what the month is MADE of. "32% passed" hides whether the other 68% sat
 *   the exam and failed it or never turned up, and those are different problems.
 * * the **bars** — how the rows compare by size as well as by rate. A column of numbers reads
 *   91 and 74 as neighbours; a chart reads them as a gap, and a stacked bar shows a small
 *   class next to a large one without either pretending to be the other.
 * * the **line** — whether the school is getting better. Nothing on the page said anything
 *   about last month, so no reader could tell an unusual month from a normal one.
 */

const BAR_MAX = 12;
/**
 * Two is the floor, not three.
 *
 * The old rate chart needed three, and rightly: two bars whose only dimension is a
 * percentage say exactly what two rows of a table already said. These bars are stacked by
 * headcount, so even two of them carry something the table cannot — that this department is
 * three times the size of that one, and that its failures are absences rather than fails.
 * Three would also have meant this chart never appeared at all for a school with two
 * departments and two teachers in each, which is this one.
 */
const MIN_BARS = 2;

const STACK_SERIES = [
  { key: "passed", label: OUTCOME.passed.label, color: OUTCOME_COLOR.passed },
  { key: "failed", label: OUTCOME.failed.label, color: OUTCOME_COLOR.failed },
  { key: "absent", label: OUTCOME.absent.label, color: OUTCOME_COLOR.absent },
];

/**
 * A chart's card, in the console's look (design handoff v0.3): the title, the one line that says what
 * the picture shows, the legend, the picture. The drawings inside are the page's own.
 */
function ChartCard({
  title,
  description,
  legend,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  legend?: { key: string; label: string; color: string }[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("animate-ms-card-in flex min-w-0 flex-col rounded-ms-card bg-ms-card p-5 shadow-ms-1", className)}>
      <header className="mb-4 min-w-0">
        <h3 className="text-ms-h text-ms-fg">{title}</h3>
        {description ? <p className="mt-0.5 text-[14px] leading-5 text-ms-fg-2">{description}</p> : null}
      </header>
      {legend && legend.length > 0 ? (
        <ul className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {legend.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5 text-[13px] text-ms-fg-2">
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

/** Long names never fit under a bar; the tooltip carries the whole one. */
function shortName(name: string): string {
  return name.length <= 16 ? name : `${name.slice(0, 15)}…`;
}

export function ResultsDonut({ stats }: { stats: MonthlyStats }) {
  const t = stats.totals;
  const slices = outcomeSlicesMs(t);
  return (
    <ChartCard
      title="Bu oy nima bo'ldi"
      description={`${monthLabel(stats.month)} · imtihon topshirishi kerak bo'lgan har bir talaba.`}
    >
      <DonutChart
        data={slices}
        height={244}
        thickness={26}
        centerLabel="O'tdi"
        centerValue={t.pass_rate == null ? "—" : `${t.pass_rate}%`}
        valueFormatter={(v) => `${v} ta talaba`}
        emptyMessage={{
          title: "Ko'rsatadigan narsa yo'q",
          description: "Bu oyda hech kim imtihon topshirishi kerak emas edi.",
        }}
      />
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
        {slices.map((slice) => (
          <li key={slice.name} className="flex items-center gap-2 text-[13px] text-ms-fg-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: slice.color }} aria-hidden />
            <span className="truncate">{slice.name}</span>
            <span className="ml-auto font-semibold tabular-nums text-ms-fg">{slice.value}</span>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

export function LevelBars({
  nodes,
  level,
  month,
  scope,
}: {
  /** The rows on screen right now — the chart never plots a level the reader is not on. */
  nodes: readonly TreeNode[];
  level: TreeLevel;
  month: MonthKey | null;
  /** The node these rows are inside, named so the chart cannot be read as the whole school. */
  scope: string | null;
}) {
  const { one: noun, many: nounPlural } = LEVEL_NOUN[level];
  // "Unassigned" is a hole in the record rather than a competitor, and a chart cannot mark
  // it the way the table does — so it is counted in the caption instead of drawn.
  const plottable = nodes.filter((n) => !isGapNode(n) && (n.roster ?? 0) > 0);
  const hidden = nodes.length - plottable.length;
  const shown = plottable.slice(0, BAR_MAX);

  if (shown.length < MIN_BARS) return null;

  const data = shown.map((n) => ({
    name: shortName(shownName(n.name)),
    full: shownName(n.name),
    passed: n.passed ?? 0,
    failed: n.failed ?? 0,
    absent: (n.absent ?? 0) + (n.pending ?? 0),
  }));

  return (
    <ChartCard
      title={`Barcha ${nounPlural}${scope ? ` (${shownName(scope)})` : ""}`}
      description={
        <>
          {monthLabel(month)} · har bir {noun} uchun bitta ustun, balandligi u yerda imtihon
          topshirishi kerak bo&apos;lgan talabalar soniga teng.
          {hidden > 0 ? ` ${plural(hidden, noun)} ko'rsatilmadi: u yerda hech kim imtihon topshirishi kerak emas edi.` : ""}
          {plottable.length > shown.length
            ? ` Birinchi ${shown.length} tasi ko'rsatilgan; qolganlari quyidagi jadvalda.`
            : ""}
        </>
      }
      legend={STACK_SERIES}
    >
      <StackedBarChart
        data={data}
        xKey="name"
        series={STACK_SERIES}
        height={260}
        valueFormatter={(v) => `${v} ta talaba`}
      />
    </ChartCard>
  );
}

export function TrendChart({
  points,
  loading,
  error,
}: {
  points: TrendPoint[];
  loading: boolean;
  /** A trend that failed leaves the chart out with a reason — never an empty chart. */
  error: string | null;
}) {
  if (error) {
    return (
      <ChartCard title="Oyma-oy" description="Oldingi oylar yuklanmadi.">
        <p className="py-8 text-center text-[14px] text-ms-fg-3">{error}</p>
      </ChartCard>
    );
  }
  // One point is not a trend, and drawing it as a line says the school has been flat.
  if (!loading && points.length < 2) return null;

  // The series key becomes an SVG gradient id (`area-<key>`), so it must be a single word:
  // "Pass rate" produced `url(#area-Pass rate)`, which is not a valid reference, and the
  // area under the line rendered as the browser's default grey instead of the brand tint.
  const data = points.map((p) => ({
    name: monthLabel(p.month).replace(/ \d{4}$/, ""),
    full: monthLabel(p.month),
    rate: p.pass_rate ?? 0,
  }));

  const latest = points[points.length - 1];
  const previous = points[points.length - 2];
  const move =
    latest && previous && latest.pass_rate != null && previous.pass_rate != null
      ? Math.round((latest.pass_rate - previous.pass_rate) * 10) / 10
      : null;

  return (
    <ChartCard
      title="Oyma-oy"
      description={
        move == null
          ? "O'quv markaz imtihon o'tkazgan har bir oyda o'tgan talabalar ulushi."
          : move === 0
            ? `${monthLabel(latest.month)} natijasi ${monthLabel(previous.month)} bilan bir xil.`
            : `${monthLabel(latest.month)} natijasi ${monthLabel(previous.month)} ga nisbatan ${Math.abs(move)} punkt ${move > 0 ? "yuqori" : "past"}.`
      }
    >
      <AreaChart
        data={data}
        xKey="name"
        series={[{ key: "rate", label: "O'tish foizi", color: "var(--ms-primary)" }]}
        height={200}
        loading={loading}
        valueFormatter={(v) => `${v}%`}
        emptyMessage={{ title: "Oldingi oylar yo'q", description: "Bu natijali birinchi oy." }}
      />
    </ChartCard>
  );
}

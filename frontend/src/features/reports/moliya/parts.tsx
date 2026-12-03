"use client";

import { useState, type ReactNode } from "react";
import { Target } from "lucide-react";
import { cn } from "@/lib/cn";
import type { IconName } from "@/components/ui/Icon";
import { Field, MoneyInput, Select, StatTile, buttonClass, uzMonth } from "@/features/console/ui";
import { BOX, capitalized, currentMonth, monthLabel, shiftMonth } from "@/features/finance/FinancePanels";
import { FormDialog } from "@/features/finance/salaries/moliyaKit";
import { useMonthPlan, useSavePlan, type MonthPlan } from "../api/moliya";

/**
 * What every money report shares, in lc-up's report anatomy (r01, r03–r06): the title with its one-line note and the
 * page's buttons on the right ("Oylik reja", the export), the number cards in one row, a card around a chart or a
 * table, and the monthly plan's dialog (lc-up's "Reja kiritish").
 */

export const CARD = cn(BOX, "flex min-w-0 flex-col gap-4 p-4");

export function ReportHeader({ title, note, actions }: { title: string; note: ReactNode; actions?: ReactNode }) {
  return (
    <header className="animate-ms-fade-in flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-ms-title text-ms-fg">{title}</h1>
        <p className="mt-1 text-[14px] text-ms-fg-2">{note}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Cards({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

export function Card({
  label,
  value,
  unit,
  sub,
  icon,
  tone,
  delay,
}: {
  label: string;
  value: string | number;
  unit?: string;
  sub?: ReactNode;
  icon?: IconName;
  tone?: "positive" | "critical" | "attention";
  delay?: number;
}) {
  return <StatTile label={label} value={value} unit={unit} sub={sub} icon={icon} tone={tone} delay={delay} />;
}

/**
 * "▼ −80% noyabr oyiga nisbatan": the change from the period before, green when it went the good way (`good`: money
 * in going up, money out going down) and red when not. With nothing before, it says so.
 */
export function Change({ change, than, good }: { change: number | null; than: string; good: "up" | "down" }) {
  if (change === null) return <span>{capitalized(than)} bilan solishtirib bo&apos;lmaydi</span>;
  const up = change > 0;
  const fine = change === 0 || (good === "up" ? up : !up);
  return (
    <span>
      <b data-change className={cn("font-semibold tabular-nums", change === 0 ? "text-ms-fg-2" : fine ? "text-ms-positive-fg" : "text-ms-critical-fg")}>
        {change === 0 ? "" : up ? "▲ +" : "▼ −"}
        {Math.abs(change)}%
      </b>{" "}
      {than}ga nisbatan
    </span>
  );
}

/** "+120,000" / "−50,000" with its verdict: above zero good when `good` is "up". `null` (no plan) is a dash. */
export function DiffCell({ diff, good = "up" }: { diff: number | null; good?: "up" | "down" }) {
  if (diff === null) return <span className="text-ms-fg-3">—</span>;
  const fine = diff === 0 || (good === "up" ? diff > 0 : diff < 0);
  const n = Math.abs(Math.round(diff)).toLocaleString("en-US");
  return <span className={cn("font-semibold tabular-nums", diff === 0 ? "text-ms-fg-2" : fine ? "text-ms-positive-fg" : "text-ms-critical-fg")}>{diff > 0 ? `+${n}` : diff < 0 ? `−${n}` : "0"}</span>;
}

// ── months ──────────────────────────────────────────────────────────────────────────────────────────────────

/** "2026-12" → "Dekabr": a bar's label. */
export function monthShort(month: string): string {
  return capitalized(uzMonth(Number(month.slice(5, 7))));
}

/** "2026-12" → "Dekabr, 2026": a table's first cell. */
export function monthFull(month: string): string {
  return capitalized(monthLabel(month));
}

export function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
}

/** The last `count` months, this one included: the first day of the first to the last day of this one. */
export function lastMonths(count: number, now: Date = new Date()): { from: string; to: string } {
  const last = currentMonth(now);
  return { from: `${shiftMonth(last, -(count - 1))}-01`, to: lastDay(last) };
}

/** "1-dekabr, 2026 – 31-dekabr, 2026" for a range of days. */
export function rangeNote(from: string, to: string, day: (iso: string) => string): string {
  return `${day(from)} – ${day(to)}`;
}

// ── the monthly plan (lc-up's "Reja kiritish") ──────────────────────────────────────────────────────────────

export function PlanButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={buttonClass({ variant: "secondary", size: "sm", className: "gap-1.5" })}>
      <Target aria-hidden size={16} strokeWidth={2} />
      Oylik reja
    </button>
  );
}

type Draft = { kirim: number | null; chiqim: number | null; courses: Record<string, number | null> };

function draftOf(plan: MonthPlan): Draft {
  const courses: Record<string, number | null> = {};
  for (const name of plan.known_courses) courses[name] = null;
  for (const c of plan.courses) courses[c.course] = c.amount;
  return { kirim: plan.kirim, chiqim: plan.chiqim, courses };
}

/** The months a plan is entered for: a year back and a year ahead of this one. */
function planMonths(around: string): { value: string; label: string }[] {
  const now = currentMonth();
  const first = shiftMonth(now < around ? now : around, -12);
  const out: { value: string; label: string }[] = [];
  for (let m = first; m <= shiftMonth(now > around ? now : around, 12); m = shiftMonth(m, 1)) out.push({ value: m, label: monthFull(m) });
  return out;
}

/**
 * The month's plan: money in, money out and each course's revenue. An empty field is no plan (it is removed), never a
 * zero. Saving writes every field shown, so a second save of the same numbers changes nothing.
 */
export function PlanDialog({ open, onClose, month: initial }: { open: boolean; onClose: () => void; month: string }) {
  const [month, setMonth] = useState(initial);
  const [openedFor, setOpenedFor] = useState(open);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const plan = useMonthPlan(month, open);
  const save = useSavePlan();
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) {
      setMonth(initial);
      setDraft(null);
      setLoadedFor(null);
      save.reset();
    }
  }
  const stamp = plan.data ? `${plan.data.month}|${plan.data.updated_at ?? ""}` : null;
  if (plan.data && plan.data.month === month && stamp !== loadedFor) {
    setLoadedFor(stamp);
    setDraft(draftOf(plan.data));
  }
  const ready = draft !== null && plan.data?.month === month;
  const courses = ready ? Object.keys(draft.courses) : [];
  const canEdit = plan.data?.can_edit ?? false;

  return (
    <FormDialog
      open={open}
      title="Oylik reja"
      onClose={onClose}
      width={560}
      busy={save.isPending}
      error={save.error ?? plan.error}
      canSubmit={ready && canEdit}
      submitLabel="Saqlash"
      onSubmit={() => {
        if (!draft) return;
        save.mutate(
          {
            month,
            kirim: draft.kirim,
            chiqim: draft.chiqim,
            courses: Object.entries(draft.courses).map(([course, amount]) => ({ course, amount })),
          },
          { onSuccess: onClose },
        );
      }}
    >
      <Field label="Oy">
        <Select
          value={month}
          onChange={(v) => {
            setMonth(v);
            setDraft(null);
            setLoadedFor(null);
          }}
          options={planMonths(initial)}
        />
      </Field>
      {!ready ? (
        <p role="status" className="text-[14px] text-ms-fg-3">
          {plan.error ? "Reja yuklanmadi." : "Yuklanmoqda…"}
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kirim rejasi" optional>
              <MoneyInput aria-label="Kirim rejasi" value={draft.kirim} onChange={(v) => setDraft({ ...draft, kirim: v })} disabled={!canEdit} />
            </Field>
            <Field label="Chiqim rejasi" optional>
              <MoneyInput aria-label="Chiqim rejasi" value={draft.chiqim} onChange={(v) => setDraft({ ...draft, chiqim: v })} disabled={!canEdit} />
            </Field>
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-[15px] font-semibold text-ms-fg">Kurslar bo&apos;yicha daromad rejasi</h3>
            {courses.length === 0 ? <p className="text-[14px] text-ms-fg-3">Faol guruhlarda kurs topilmadi.</p> : null}
            {courses.map((course) => (
              <div key={course} className="grid grid-cols-[minmax(0,1fr)_minmax(0,220px)] items-center gap-3">
                <span className="truncate text-[14px] font-medium text-ms-fg" title={course}>
                  {course}
                </span>
                <MoneyInput
                  aria-label={`${course} rejasi`}
                  value={draft.courses[course]}
                  onChange={(v) => setDraft({ ...draft, courses: { ...draft.courses, [course]: v } })}
                  disabled={!canEdit}
                />
              </div>
            ))}
          </div>
          <p className="text-[13px] text-ms-fg-3">
            Bo&apos;sh qoldirilgan maydon — reja yo&apos;q.
            {plan.data?.updated_by ? ` Oxirgi o'zgartirgan: ${plan.data.updated_by}.` : ""}
          </p>
        </>
      )}
    </FormDialog>
  );
}

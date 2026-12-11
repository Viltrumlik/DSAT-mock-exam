"use client";

import { Fragment, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, TrendingUp } from "lucide-react";
import type { BadgeTone } from "@/features/console/ui";
import { cn } from "@/lib/cn";
import { STATE_LABEL, midtermLine } from "@/features/reports/staff/TeacherLtv";
import type { LeaveState } from "@/features/reports/api/teacherLtv";
import { Fieldset, PartBody, Pill, StatTile, SubHeading, Table, Td, TONE_TEXT, WIDE_ONLY, type Column } from "../Fieldset";
import { formatDay } from "../format";
import { useTeacherMonth, useTeacherMonths, type TeacherMonth, type TeacherMonthRow } from "../teacherPerformanceApi";
import { monthName, performanceTone } from "./PerformanceSection";

/**
 * The teacher profile's Performans tab (owner 2026-12-11: "o'qituvchi profiliga ham shunday tab qo'shing" —
 * "O'quvchilar o'rtachasi + LTV"): each month since their first student came, newest first — how many students, their
 * mean performance, attendance and homework, and the month's LTV. Opened, a month shows each group with each
 * student's own figure, and who left and why. The means are dear to work out, so the months fill in one at a time.
 */

const pct = (rate: number | null | undefined) => (rate == null ? "—" : `${Number.isInteger(rate) ? rate : rate.toFixed(1)} %`);

const STATE_TONE: Record<LeaveState, BadgeTone> = { fault: "critical", not_fault: "neutral", none: "attention", closed: "neutral" };

function ltvTone(value: number | null | undefined): "success" | "warning" | "danger" | "neutral" {
  if (value == null) return "neutral";
  return value >= 90 ? "success" : value >= 75 ? "warning" : "danger";
}

export function TeacherPerformanceSection({ id }: { id: number }) {
  const query = useTeacherMonths(id);
  const [open, setOpen] = useState<Set<string> | null>(null);
  // The months' figures come one after another (each is a heavy request): row i asks once row i-1 has its answer.
  const [loaded, setLoaded] = useState(0);
  const ltvShown = query.data?.ltv_shown ?? false;
  return (
    <Fieldset
      title="Performans"
      icon={TrendingUp}
      tone="primary"
      description={`Har oy: o'quvchilarining o'rtacha performansi (davomat 50 % + uy vazifa 50 %)${ltvShown ? " va shu oyning LTV'si" : ""}.`}
    >
      <PartBody
        query={query}
        isEmpty={(d) => d.months.length === 0}
        render={(d) => {
          const shown = open ?? new Set(d.months.length ? [d.months[0].month] : []);
          const toggle = (month: string) => {
            const next = new Set(shown);
            if (next.has(month)) next.delete(month);
            else next.add(month);
            setOpen(next);
          };
          const head: Column[] = [
            "Oy",
            "O'quvchilar",
            "Performans",
            { label: "Davomat", className: WIDE_ONLY },
            { label: "Uy vazifa", className: WIDE_ONLY },
          ];
          if (d.ltv_shown) head.push("LTV", { label: "Chiqdi", className: WIDE_ONLY });
          return (
            <>
              <p className="mb-4 text-[13px] text-ms-fg-3">
                {formatDay(d.since)} dan beri. O&apos;rtacha — shu oy ko&apos;rsatkichi bor o&apos;quvchilar bo&apos;yicha; ikki
                guruhida o&apos;qigan o&apos;quvchi bir marta sanaladi.
              </p>
              <Table head={head}>
                {d.months.map((m, i) => (
                  <MonthRows
                    key={m.month}
                    teacherId={id}
                    row={m}
                    ltvShown={d.ltv_shown}
                    open={shown.has(m.month)}
                    enabled={i <= loaded || shown.has(m.month)}
                    onToggle={() => toggle(m.month)}
                    onLoaded={() => setLoaded((was) => Math.max(was, i + 1))}
                  />
                ))}
              </Table>
            </>
          );
        }}
      />
    </Fieldset>
  );
}

function MonthRows({
  teacherId,
  row,
  ltvShown,
  open,
  enabled,
  onToggle,
  onLoaded,
}: {
  teacherId: number;
  row: TeacherMonthRow;
  ltvShown: boolean;
  open: boolean;
  enabled: boolean;
  onToggle: () => void;
  onLoaded: () => void;
}) {
  const q = useTeacherMonth(teacherId, row.month, enabled);
  const settled = q.isSuccess || q.isError;
  useEffect(() => {
    if (settled) onLoaded();
    // Once per answer: onLoaded is a fresh closure each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  const m = q.data;
  const waiting = <span className="text-ms-fg-3">{q.isError ? "xato" : "…"}</span>;
  const ltv = row.ltv;
  const left = ltv ? ltv.left.fault + ltv.left.not_fault + ltv.left.none : 0;
  return (
    <Fragment>
      <tr data-month={row.month}>
        <Td>
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="inline-flex items-center gap-1.5 font-semibold text-ms-fg hover:text-ms-primary-text"
          >
            {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
            {monthName(row.month)}
          </button>
        </Td>
        <Td className="tabular-nums">{row.students}</Td>
        <Td className={cn("font-semibold tabular-nums", m ? TONE_TEXT[performanceTone(m.rate)] : undefined)}>
          <span data-testid="month-rate">{m ? pct(m.rate) : waiting}</span>
        </Td>
        <Td className={cn(WIDE_ONLY, "tabular-nums")}>{m ? pct(m.attendance_rate) : waiting}</Td>
        <Td className={cn(WIDE_ONLY, "tabular-nums")}>{m ? pct(m.homework_rate) : waiting}</Td>
        {ltvShown ? (
          <>
            <Td className={cn("font-semibold tabular-nums", TONE_TEXT[ltvTone(ltv?.ltv)])}>
              <span data-testid="month-ltv">{pct(ltv?.ltv)}</span>
            </Td>
            <Td className={cn(WIDE_ONLY, "tabular-nums")}>
              {left}
              {ltv?.left.none ? <span className="text-ms-attention-fg"> · {ltv.left.none} sababsiz</span> : null}
            </Td>
          </>
        ) : null}
      </tr>
      {open ? (
        <tr data-month-facts={row.month}>
          <td colSpan={ltvShown ? 7 : 5} className="border-b border-ms-border bg-ms-surface px-[22px] py-4">
            {m ? (
              <MonthFacts month={m} row={row} ltvShown={ltvShown} />
            ) : (
              <p className="text-ms-fg-3">{q.isError ? "Yuklanmadi." : "Hisoblanmoqda…"}</p>
            )}
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

function MonthFacts({ month, row, ltvShown }: { month: TeacherMonth; row: TeacherMonthRow; ltvShown: boolean }) {
  const ltv = row.ltv;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label="O'rtacha performans"
          value={pct(month.rate)}
          tone={performanceTone(month.rate)}
          sub={`${month.rated} / ${month.students} o'quvchi bo'yicha`}
        />
        <StatTile label="O'rtacha davomat" value={pct(month.attendance_rate)} />
        <StatTile label="O'rtacha uy vazifa" value={pct(month.homework_rate)} />
      </div>
      {month.groups.map((g) => (
        <div key={g.id} data-group={g.id}>
          <SubHeading>
            {g.name} · {pct(g.rate)}
            {g.active ? "" : " (yopilgan)"}
          </SubHeading>
          <Table head={["O'quvchi", "Performans", "Davomat", { label: "Uy vazifa", className: WIDE_ONLY }]}>
            {g.student_rows.map((s) => (
              <tr key={s.id} data-student={s.id}>
                <Td>{s.name}</Td>
                <Td className={cn("font-semibold tabular-nums", TONE_TEXT[performanceTone(s.rate)])}>{pct(s.rate)}</Td>
                <Td className="tabular-nums">
                  {pct(s.attendance_rate)}
                  {s.lessons ? <span className="text-ms-fg-3"> · {s.attended} / {s.lessons}</span> : null}
                </Td>
                <Td className={cn(WIDE_ONLY, "tabular-nums")}>
                  {pct(s.homework_rate)}
                  {s.homework_count ? <span className="text-ms-fg-3"> · {s.homework_count} ta</span> : null}
                </Td>
              </tr>
            ))}
          </Table>
        </div>
      ))}
      {ltvShown && ltv ? (
        <div>
          <SubHeading>
            LTV {pct(ltv.ltv)} · qoldi {ltv.kept} / {ltv.counted}
          </SubHeading>
          {ltv.leavers && ltv.leavers.length ? (
            <Table head={["O'quvchi", { label: "Guruh", className: WIDE_ONLY }, "Chiqdi", "Holat", { label: "Sabab", className: WIDE_ONLY }]}>
              {ltv.leavers.map((l) => (
                <tr key={`${l.classroom.id}-${l.student.id}-${l.left_on}`} data-leaver={l.student.id}>
                  <Td>{l.student.name}</Td>
                  <Td className={WIDE_ONLY}>
                    {l.classroom.name}
                    {l.moved_to ? ` → ${l.moved_to.name}` : ""}
                  </Td>
                  <Td className="tabular-nums text-ms-fg-3">{formatDay(l.left_on)}</Td>
                  <Td>
                    <Pill tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Pill>
                  </Td>
                  <Td wrap className={WIDE_ONLY}>
                    {midtermLine(l) ?? l.reason?.text ?? (l.note || "—")}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-ms-fg-3">Bu oy hech kim chiqmadi.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

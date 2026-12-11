"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, TrendingUp } from "lucide-react";
import { uzMonth, type BadgeTone } from "@/features/console/ui";
import { cn } from "@/lib/cn";
import { Fieldset, PartBody, Pill, StatTile, SubHeading, Table, Td, TONE_TEXT, WIDE_ONLY } from "../Fieldset";
import { formatDay } from "../format";
import { usePersonPart, type PerformanceMonth, type PersonPerformance } from "../personApi";
import { MARK } from "./AttendanceSection";

/**
 * The profile's Performans tab (owner 2026-12-11: "alohida tab … detailed ma'lumotlar factlari bilan … kelganidan
 * boshlab shu kungacha barcha performancelari"): every month since the student first came, newest first — attendance,
 * homework and the 50/50 figure — and, opened, the facts behind a month: each group's share, every lesson marked
 * (an excused one shown but not counted) and every homework that fell due with what it scored.
 */

type Tone = "success" | "warning" | "danger" | "neutral";

/** The left card's colours: below 60 critical, below 80 attention. */
export function performanceTone(rate: number | null | undefined): Tone {
  if (rate == null) return "neutral";
  return rate < 60 ? "danger" : rate < 80 ? "warning" : "neutral";
}

const pct = (rate: number | null | undefined) => (rate == null ? "—" : `${Number.isInteger(rate) ? rate : rate.toFixed(1)} %`);

/** "2026-12" → "Dekabr 2026". */
export function monthName(month: string): string {
  const name = uzMonth(Number(month.slice(5, 7)));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}

function homeworkTone(percent: number | null): BadgeTone {
  if (percent === null) return "neutral";
  return percent >= 80 ? "positive" : percent >= 60 ? "attention" : "critical";
}

export function PerformanceSection({ id }: { id: number }) {
  const query = usePersonPart<PersonPerformance>(id, "performance");
  // The newest month opens by itself; the rest on a click.
  const [open, setOpen] = useState<Set<string> | null>(null);
  return (
    <Fieldset
      title="Performans"
      icon={TrendingUp}
      tone="primary"
      description="Har oy: davomat 50 % + uy vazifa 50 %. Kechikdi = keldi, sababli hisobga kirmaydi; uy vazifa muddati o'tgach hisoblanadi."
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
          return (
            <>
              {d.overall ? (
                <div className="mb-5 grid gap-3 sm:grid-cols-3">
                  <StatTile
                    label={`Umumiy, ${formatDay(d.since)} dan`}
                    value={<span data-testid="performance-overall">{pct(d.overall.rate)}</span>}
                    tone={performanceTone(d.overall.rate)}
                    sub={`${d.months.length} oy`}
                  />
                  <StatTile
                    label="Davomat"
                    value={pct(d.overall.attendance_rate)}
                    sub={`${d.overall.attended} / ${d.overall.lessons} dars`}
                  />
                  <StatTile label="Uy vazifa" value={pct(d.overall.homework_rate)} sub={`${d.overall.homework_count} ta vazifa`} />
                </div>
              ) : null}
              <Table head={["Oy", "Davomat", "Uy vazifa", "Performans"]}>
                {d.months.map((m) => {
                  const isOpen = shown.has(m.month);
                  return (
                    <Fragment key={m.month}>
                      <tr data-month={m.month}>
                        <Td>
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => toggle(m.month)}
                            className="inline-flex items-center gap-1.5 font-semibold text-ms-fg hover:text-ms-primary-text"
                          >
                            {isOpen ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
                            {monthName(m.month)}
                          </button>
                        </Td>
                        <Td className="tabular-nums">
                          {pct(m.attendance_rate)}
                          {m.lessons ? <span className="text-ms-fg-3"> · {m.attended} / {m.lessons}</span> : null}
                        </Td>
                        <Td className="tabular-nums">
                          {pct(m.homework_rate)}
                          {m.homework_count ? <span className="text-ms-fg-3"> · {m.homework_count} ta</span> : null}
                        </Td>
                        <Td className={cn("font-semibold tabular-nums", TONE_TEXT[performanceTone(m.rate)])}>{pct(m.rate)}</Td>
                      </tr>
                      {isOpen ? (
                        <tr data-month-facts={m.month}>
                          <td colSpan={4} className="border-b border-ms-border bg-ms-surface px-[22px] py-4">
                            <MonthFacts month={m} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </Table>
            </>
          );
        }}
      />
    </Fieldset>
  );
}

function MonthFacts({ month }: { month: PerformanceMonth }) {
  const { lessons, homework } = month.facts;
  const oneHalf = month.attendance_rate == null || month.homework_rate == null;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[14px] text-ms-fg-2" data-testid="performance-formula">
        {month.rate == null
          ? "Bu oy hisoblashga ma'lumot yo'q: dars belgilanmagan, muddati o'tgan uy vazifa yo'q."
          : `Performans = davomat ${pct(month.attendance_rate)} × 50 % + uy vazifa ${pct(month.homework_rate)} × 50 % = ${pct(month.rate)}` +
            (oneHalf ? " (bir yarmi yo'q: bori o'zi hisoblanadi)" : "")}
      </p>
      {month.groups.length > 1 ? (
        <div>
          <SubHeading>Guruhlar bo&apos;yicha</SubHeading>
          <Table head={["Guruh", "Davomat", "Uy vazifa", "Performans"]}>
            {month.groups.map((g) => (
              <tr key={g.id} data-group={g.id}>
                <Td>{g.name}</Td>
                <Td className="tabular-nums">
                  {pct(g.attendance_rate)}
                  {g.lessons ? ` · ${g.attended} / ${g.lessons}` : ""}
                </Td>
                <Td className="tabular-nums">
                  {pct(g.homework_rate)}
                  {g.homework_count ? ` · ${g.homework_count} ta` : ""}
                </Td>
                <Td className="font-semibold tabular-nums">{pct(g.rate)}</Td>
              </tr>
            ))}
          </Table>
        </div>
      ) : null}
      <div>
        <SubHeading>Darslar ({lessons.length})</SubHeading>
        {lessons.length === 0 ? (
          <p className="text-ms-fg-3">Bu oy dars belgilanmagan.</p>
        ) : (
          <Table head={["Sana", { label: "Guruh", className: WIDE_ONLY }, "Belgi", "Hisobga"]}>
            {lessons.map((l, i) => {
              const mark = MARK[l.status] ?? { label: l.status, tone: "neutral" as BadgeTone };
              return (
                <tr key={`${l.date}-${l.group.id}-${i}`} data-lesson={l.date}>
                  <Td className="tabular-nums text-ms-fg-3">{formatDay(l.date)}</Td>
                  <Td className={WIDE_ONLY}>{l.group.name}</Td>
                  <Td>
                    <Pill tone={mark.tone}>{mark.label}</Pill>
                  </Td>
                  <Td className={l.counted ? undefined : "text-ms-fg-3"}>{l.counted ? "Ha" : "Yo'q (sababli)"}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </div>
      <div>
        <SubHeading>Uy vazifalar ({homework.length})</SubHeading>
        {homework.length === 0 ? (
          <p className="text-ms-fg-3">Bu oy muddati o&apos;tgan uy vazifa yo&apos;q.</p>
        ) : (
          <Table head={["Muddat", "Vazifa", { label: "Guruh", className: WIDE_ONLY }, "Natija"]}>
            {homework.map((h) => (
              <tr key={h.id} data-homework={h.id}>
                <Td className="tabular-nums text-ms-fg-3">{formatDay(h.due)}</Td>
                <Td wrap>{h.title}</Td>
                <Td className={WIDE_ONLY}>{h.group.name}</Td>
                <Td>
                  {h.percent === null ? (
                    <span className="text-ms-fg-3">Baholanmaydi</span>
                  ) : (
                    <Pill tone={homeworkTone(h.percent)}>{pct(h.percent)}</Pill>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </div>
  );
}

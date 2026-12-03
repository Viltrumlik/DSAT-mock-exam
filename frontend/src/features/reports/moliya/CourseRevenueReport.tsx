"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { CourseTag, EmptyRow, ErrorState, FilterRow, LoadingState, courseLevelOf, signedAmount, uzNumber } from "@/features/console/ui";
import { useCan } from "@/features/ops/useCan";
import { P } from "@/features/ops/permissions";
import { downloadCsv } from "@/features/finance/csv";
import { LIST_TABLE, MonthPicker, TD, TD_R, TH, TH_R, TR, currentMonth, monthLabel, shiftMonth } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/income/listParts";
import { useCourseRevenue, type CourseRow } from "../api/moliya";
import { MonthBars, ShareDonut } from "./charts";
import { CARD, Card, Cards, Change, DiffCell, PlanButton, PlanDialog, ReportHeader, monthFull, monthShort } from "./parts";

/**
 * Hisobotlar › Kurs bo'yicha daromad (lc-up's r06 "Kurs bo'yicha daromad tahlili"): the month's payments (less refunds)
 * by course — a group's level and subject, as the console names it ("Junior Math") — with each course's groups,
 * students, average payment, plan, the difference and its share; the courses' ring and the last six months. Revenue is
 * by the payment's day; groups and students are as they stand today. Money paid for no known group is its own last row,
 * so the courses add up to the month's payments. lc-up's "Solishtirish" and its branch filter are left out.
 */

function plan(n: number | null): string {
  return n === null ? "—" : signedAmount(n);
}

export function CourseRevenueReport() {
  const can = useCan();
  const [month, setMonth] = useState(currentMonth);
  const [planOpen, setPlanOpen] = useState(false);
  const q = useCourseRevenue(month);
  const data = q.data;
  const canPlan = can(P.manageExpenses);
  const previousMonth = monthLabel(shiftMonth(month, -1), "short");

  const exportRows = () => {
    if (!data) return;
    downloadCsv<CourseRow>(`kurs-daromad-${data.month}`, data.rows, [
      { head: "Kurs", value: (r) => r.course },
      { head: "Guruhlar", value: (r) => r.groups },
      { head: "O'quvchilar", value: (r) => r.students },
      { head: "O'rtacha to'lov", value: (r) => r.average },
      { head: "Daromad", value: (r) => r.revenue },
      { head: "Reja", value: (r) => r.plan ?? "" },
      { head: "Farq", value: (r) => r.diff ?? "" },
      { head: "Ulush %", value: (r) => r.share },
    ]);
  };

  return (
    <div className="flex flex-col gap-5">
      <ReportHeader
        title="Kurs bo'yicha daromad"
        note={monthFull(month)}
        actions={canPlan ? <PlanButton onClick={() => setPlanOpen(true)} /> : null}
      />

      <section className={CARD} aria-label="Kurs daromadi filtrlari">
        <FilterRow label="Kurs daromadini filtrlash" canClear={month !== currentMonth()} onClear={() => setMonth(currentMonth())}>
          <MonthPicker value={month} onChange={setMonth} />
        </FilterRow>
      </section>

      {q.isLoading ? (
        <LoadingState />
      ) : q.error || !data ? (
        <ErrorState what="kurs bo'yicha daromad" onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Cards>
            <Card label="Jami daromad" value={signedAmount(data.total)} unit="so'm" icon="wallet" sub={<Change change={data.change} than={`${previousMonth} oyi`} good="up" />} />
            <Card
              label="Aktiv o'quvchilar"
              value={uzNumber(data.students)}
              unit="nafar"
              icon="users"
              sub={`${uzNumber(data.courses)} ta kurs · ${uzNumber(data.groups)} ta guruh`}
              delay={40}
            />
            <Card label="O'rtacha to'lov" value={signedAmount(data.average)} unit="so'm" icon="sigma" sub="bir o'quvchiga · oyiga" delay={80} />
            <Card
              label="Rejaga nisbatan"
              value={data.plan_done === null ? "—" : `${data.plan_done}%`}
              icon="flag"
              tone={data.plan_done === null ? undefined : data.plan_done >= 100 ? "positive" : data.plan_done >= 90 ? "attention" : "critical"}
              sub={
                data.plan === null ? (
                  canPlan ? (
                    <button type="button" className="font-semibold text-ms-primary-text hover:underline" onClick={() => setPlanOpen(true)}>
                      Reja kiritilmagan · Reja kiritish
                    </button>
                  ) : (
                    "Reja kiritilmagan"
                  )
                ) : (
                  `Reja: ${signedAmount(data.plan)} so'm`
                )
              }
              delay={120}
            />
          </Cards>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className={CARD}>
              <ShareDonut title="Kurslar ulushi" sub={monthFull(month)} rows={data.rows.map((r) => ({ label: r.course, value: r.revenue }))} byCourse empty="Bu oyda to'lov yo'q" />
            </section>
            <section className={CARD}>
              <MonthBars
                title="Oxirgi 6 oy"
                sub="Jami daromad dinamikasi"
                current={monthShort(month)}
                bars={data.by_month.map((m) => ({ label: monthShort(m.month), full: monthFull(m.month), value: m.total }))}
              />
            </section>
          </div>

          <section className={CARD} aria-label="Kurslar">
            <div className="flex flex-wrap items-baseline gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-ms-fg">Kurslar</h2>
                <p className="text-[13px] text-ms-fg-3">{monthFull(month)} · reja bilan solishtirilgan</p>
              </div>
              <span className="flex-1" />
              <span className="text-[14px] text-ms-fg-2">
                Kurslar: <b data-list-count className="text-ms-fg">{uzNumber(data.rows.length)}</b>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[900px]")}>
                <caption className="sr-only">Kurslar bo&apos;yicha daromad, {monthFull(month)}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Kurs</th>
                    <th scope="col" className={TH_R}>Guruhlar</th>
                    <th scope="col" className={TH_R}>O&apos;quvchilar</th>
                    <th scope="col" className={TH_R}>O&apos;rtacha to&apos;lov</th>
                    <th scope="col" className={TH_R}>Daromad</th>
                    <th scope="col" className={TH_R}>Reja</th>
                    <th scope="col" className={TH_R}>Farq</th>
                    <th scope="col" className={TH_R}>Ulush</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 ? <EmptyRow colSpan={8} /> : null}
                  {data.rows.map((r) => (
                    <tr key={r.course} className={TR}>
                      <td className={TD}>
                        <CourseTag level={courseLevelOf(null, r.course)} size="sm">
                          {r.course}
                        </CourseTag>
                      </td>
                      <td className={TD_R}>{uzNumber(r.groups)}</td>
                      <td className={TD_R}>{uzNumber(r.students)}</td>
                      <td className={cn(TD_R, "text-ms-fg-2")}>{signedAmount(r.average)}</td>
                      <td className={cn(TD_R, "font-semibold")}>{signedAmount(r.revenue)}</td>
                      <td className={cn(TD_R, "text-ms-fg-2")}>{plan(r.plan)}</td>
                      <td className={TD_R}><DiffCell diff={r.diff} /></td>
                      <td className={TD_R}>{r.share}%</td>
                    </tr>
                  ))}
                </tbody>
                {data.rows.length ? (
                  <tfoot>
                    <tr data-total-row className="font-bold">
                      <td className={TD}>Jami</td>
                      <td className={TD_R}>{uzNumber(data.groups)}</td>
                      <td className={TD_R}>{uzNumber(data.students)}</td>
                      <td className={TD_R}>{signedAmount(data.average)}</td>
                      <td className={TD_R}>{signedAmount(data.total)}</td>
                      <td className={TD_R}>{plan(data.plan)}</td>
                      <td className={TD_R}><DiffCell diff={data.diff} /></td>
                      <td className={TD_R}>100%</td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            <p className="text-[13px] text-ms-fg-3">Summalar so&apos;mda. Daromad to&apos;lov sanasi bo&apos;yicha, o&apos;quvchilar soni esa joriy holat bo&apos;yicha hisoblanadi.</p>
            <ExportButton disabled={data.rows.length === 0} onClick={exportRows} />
          </section>
        </>
      )}

      {canPlan ? <PlanDialog open={planOpen} onClose={() => setPlanOpen(false)} month={month} /> : null}
    </div>
  );
}

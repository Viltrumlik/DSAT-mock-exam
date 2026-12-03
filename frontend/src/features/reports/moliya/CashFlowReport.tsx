"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { EmptyRow, ErrorState, FilterRow, LoadingState, Select, signedAmount } from "@/features/console/ui";
import { useCan } from "@/features/ops/useCan";
import { P } from "@/features/ops/permissions";
import { downloadCsv } from "@/features/finance/csv";
import { LIST_TABLE, MonthPicker, TD, TD_R, TH, TH_R, TR, currentMonth, shiftMonth } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/income/listParts";
import { useCashFlow, type CashFlowRow } from "../api/moliya";
import { PlanFactChart } from "./charts";
import { CARD, Card, Cards, DiffCell, PlanButton, PlanDialog, ReportHeader, monthFull, monthShort } from "./parts";

/**
 * Hisobotlar › Pul oqimi (lc-up's r01 "Pul oqimi — reja va fakt"): each month's money in (payments less refunds, and
 * extra income) and out (salaries and expenses), beside the month's plan, and what is left. The last six months by
 * default. lc-up draws the months as columns; here a month is a row of the strip table, with a Jami row under them,
 * and the plan is entered in "Oylik reja" rather than in the table's cells. lc-up's "Operatsion ko'rsatkichlar" tab,
 * its forecast (Prognoz) and its "Faktni yangilash" are left out: there is no forecast to show, and the fact is read
 * live.
 */

const SPANS = [3, 6, 12, 24] as const;

function plan(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : signedAmount(n);
}

export function CashFlowReport() {
  const can = useCan();
  const [last, setLast] = useState(currentMonth);
  const [span, setSpan] = useState<number>(6);
  const [planOpen, setPlanOpen] = useState(false);
  const first = shiftMonth(last, -(span - 1));
  const q = useCashFlow({ from: first, to: last });
  const data = q.data;
  const canClear = last !== currentMonth() || span !== 6;
  const canPlan = can(P.manageExpenses);
  const totals = data?.total ?? {};

  const exportRows = () => {
    if (!data) return;
    downloadCsv<CashFlowRow>(`pul-oqimi-${data.from}-${data.to}`, data.rows, [
      { head: "Oy", value: (r) => r.month },
      { head: "To'lovlar", value: (r) => r.payments },
      { head: "Daromadlar", value: (r) => r.income },
      { head: "Kirim reja", value: (r) => r.kirim_plan ?? "" },
      { head: "Kirim fakt", value: (r) => r.kirim },
      { head: "Kirim farq", value: (r) => r.kirim_diff ?? "" },
      { head: "Ish haqi", value: (r) => r.salaries },
      { head: "Xarajatlar", value: (r) => r.expenses },
      { head: "Chiqim reja", value: (r) => r.chiqim_plan ?? "" },
      { head: "Chiqim fakt", value: (r) => r.chiqim },
      { head: "Chiqim farq", value: (r) => r.chiqim_diff ?? "" },
      { head: "Sof pul oqimi", value: (r) => r.net },
    ]);
  };

  return (
    <div className="flex flex-col gap-5">
      <ReportHeader
        title="Pul oqimi"
        note={`Reja va fakt — ${monthFull(first)} – ${monthFull(last)}`}
        actions={canPlan ? <PlanButton onClick={() => setPlanOpen(true)} /> : null}
      />

      <section className={CARD} aria-label="Pul oqimi filtrlari">
        <FilterRow
          label="Pul oqimini filtrlash"
          canClear={canClear}
          onClear={() => {
            setLast(currentMonth());
            setSpan(6);
          }}
        >
          <Select<string>
            aria-label="Davr"
            value={String(span)}
            onChange={(v) => setSpan(Number(v))}
            options={SPANS.map((n) => ({ value: String(n), label: `Oxirgi ${n} oy` }))}
          />
          <MonthPicker value={last} onChange={setLast} />
        </FilterRow>
      </section>

      {q.isLoading ? (
        <LoadingState />
      ) : q.error || !data ? (
        <ErrorState what="pul oqimi" onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Cards>
            <Card label="Kirim" value={signedAmount(data.total.kirim ?? 0)} unit="so'm" icon="download" sub={`Reja: ${plan(data.total.kirim_plan)}`} />
            <Card label="Chiqim" value={signedAmount(data.total.chiqim ?? 0)} unit="so'm" icon="upload" sub={`Reja: ${plan(data.total.chiqim_plan)}`} delay={40} />
            <Card
              label="Sof pul oqimi"
              value={signedAmount(data.total.net ?? 0)}
              unit="so'm"
              icon="wallet"
              tone={(data.total.net ?? 0) < 0 ? "critical" : undefined}
              sub="Kirim − chiqim"
              delay={80}
            />
            <Card
              label="Rejaga nisbatan"
              value={data.kirim_done === null ? "—" : `${data.kirim_done}%`}
              icon="flag"
              sub={data.kirim_done === null ? "Reja kiritilmagan" : "Kirim rejasining bajarilishi"}
              delay={120}
            />
          </Cards>

          <section className={CARD}>
            <PlanFactChart
              title="Reja va fakt"
              sub="Har oy: kirim va chiqim, rejasi bilan"
              bars={data.rows.map((r) => ({
                label: monthShort(r.month),
                full: monthFull(r.month),
                kirim: r.kirim,
                kirimPlan: r.kirim_plan,
                chiqim: r.chiqim,
                chiqimPlan: r.chiqim_plan,
              }))}
            />
          </section>

          <section className={CARD} aria-label="Pul oqimi oylar bo'yicha">
            <h2 className="text-[17px] font-semibold text-ms-fg">Oylar bo&apos;yicha</h2>
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1100px]")}>
                <caption className="sr-only">Pul oqimi, oylar bo&apos;yicha</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Oy</th>
                    <th scope="col" className={TH_R}>To&apos;lovlar</th>
                    <th scope="col" className={TH_R}>Daromadlar</th>
                    <th scope="col" className={TH_R}>Kirim reja</th>
                    <th scope="col" className={TH_R}>Kirim fakt</th>
                    <th scope="col" className={TH_R}>Farq</th>
                    <th scope="col" className={TH_R}>Ish haqi</th>
                    <th scope="col" className={TH_R}>Xarajatlar</th>
                    <th scope="col" className={TH_R}>Chiqim reja</th>
                    <th scope="col" className={TH_R}>Chiqim fakt</th>
                    <th scope="col" className={TH_R}>Farq</th>
                    <th scope="col" className={TH_R}>Sof pul oqimi</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 ? <EmptyRow colSpan={12} /> : null}
                  {data.rows.map((r) => (
                    <tr key={r.month} className={TR}>
                      <td className={cn(TD, "font-semibold")}>{monthFull(r.month)}</td>
                      <td className={TD_R}>{signedAmount(r.payments)}</td>
                      <td className={TD_R}>{signedAmount(r.income)}</td>
                      <td className={cn(TD_R, "text-ms-fg-2")}>{plan(r.kirim_plan)}</td>
                      <td className={cn(TD_R, "font-semibold")}>{signedAmount(r.kirim)}</td>
                      <td className={TD_R}><DiffCell diff={r.kirim_diff} good="up" /></td>
                      <td className={TD_R}>{signedAmount(r.salaries)}</td>
                      <td className={TD_R}>{signedAmount(r.expenses)}</td>
                      <td className={cn(TD_R, "text-ms-fg-2")}>{plan(r.chiqim_plan)}</td>
                      <td className={cn(TD_R, "font-semibold")}>{signedAmount(r.chiqim)}</td>
                      <td className={TD_R}><DiffCell diff={r.chiqim_diff} good="down" /></td>
                      <td className={cn(TD_R, "font-semibold", r.net < 0 && "text-ms-critical-fg")}>{signedAmount(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
                {data.rows.length ? (
                  <tfoot>
                    <tr data-total-row className="font-bold">
                      <td className={TD}>Jami</td>
                      <td className={TD_R}>{signedAmount(totals.payments ?? 0)}</td>
                      <td className={TD_R}>{signedAmount(totals.income ?? 0)}</td>
                      <td className={TD_R}>{plan(totals.kirim_plan)}</td>
                      <td className={TD_R}>{signedAmount(totals.kirim ?? 0)}</td>
                      <td className={TD_R}><DiffCell diff={totals.kirim_diff ?? null} good="up" /></td>
                      <td className={TD_R}>{signedAmount(totals.salaries ?? 0)}</td>
                      <td className={TD_R}>{signedAmount(totals.expenses ?? 0)}</td>
                      <td className={TD_R}>{plan(totals.chiqim_plan)}</td>
                      <td className={TD_R}>{signedAmount(totals.chiqim ?? 0)}</td>
                      <td className={TD_R}><DiffCell diff={totals.chiqim_diff ?? null} good="down" /></td>
                      <td className={cn(TD_R, (totals.net ?? 0) < 0 && "text-ms-critical-fg")}>{signedAmount(totals.net ?? 0)}</td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            <p className="text-[13px] text-ms-fg-3">
              Summalar so&apos;mda. Kirim = To&apos;lovlar (qaytarilganlarsiz) + Daromadlar · Chiqim = Ish haqi + Xarajatlar · Sof pul oqimi = Kirim − Chiqim ·
              Farq = fakt − reja
            </p>
            <ExportButton disabled={data.rows.length === 0} onClick={exportRows} />
          </section>
        </>
      )}

      {canPlan ? <PlanDialog open={planOpen} onClose={() => setPlanOpen(false)} month={last} /> : null}
    </div>
  );
}

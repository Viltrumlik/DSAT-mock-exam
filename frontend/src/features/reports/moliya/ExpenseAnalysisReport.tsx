"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { DateField, EmptyRow, ErrorState, FilterRow, LoadingState, Select, signedAmount, uzNumber } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { LIST_TABLE, TD, TD_R, TH, TH_R, TR, day } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/income/listParts";
import { useExpenseAnalysis, type ExpenseCategoryShare, type ExpenseFilter } from "../api/moliya";
import { MonthBars, ShareDonut } from "./charts";
import { CARD, Card, Cards, Change, ReportHeader, lastMonths, monthFull, monthShort } from "./parts";

/**
 * Hisobotlar › Xarajatlar tahlili (lc-up's r03): the expenses by category and by month — the total against the period
 * before, the fixed and variable parts, each category's share as a ring, each month as a bar, and the categories'
 * table with a column per month. Filters: the period (the last six months by default), the category and where the money
 * was taken from. lc-up's "Rejaga nisbatan" card is left out: the plan here is for all money out (expenses and
 * salaries, Pul oqimi), not for expenses alone; lc-up's branch filter too: the centre has one.
 */

function emptyFilter(): ExpenseFilter {
  return { ...lastMonths(6), category: "", source: "" };
}

const SOURCES = [
  { value: "", label: "Barchasi" },
  { value: "kassa", label: "Kassa" },
  { value: "hisob", label: "Hisob" },
];

export function ExpenseAnalysisReport() {
  const [filter, setFilter] = useState<ExpenseFilter>(emptyFilter);
  const q = useExpenseAnalysis(filter);
  const data = q.data;
  const fresh = emptyFilter();
  const set = (part: Partial<ExpenseFilter>) => setFilter((f) => ({ ...f, ...part }));
  const canClear = filter.from !== fresh.from || filter.to !== fresh.to || Boolean(filter.category || filter.source);
  const months = data?.months ?? [];
  const columns = 4 + months.length;

  const exportRows = () => {
    if (!data) return;
    downloadCsv<ExpenseCategoryShare>(`xarajatlar-tahlili-${data.from}-${data.to}`, data.by_category, [
      { head: "Xarajat turi", value: (r) => r.name },
      { head: "Soni", value: (r) => r.count },
      ...data.months.map((m, i) => ({ head: monthFull(m), value: (r: ExpenseCategoryShare) => r.by_month[i] ?? 0 })),
      { head: "Jami", value: (r) => r.total },
      { head: "Ulush %", value: (r) => r.share },
    ]);
  };

  return (
    <div className="flex flex-col gap-5">
      <ReportHeader title="Xarajatlar tahlili" note={data ? `${day(data.from)} – ${day(data.to)}` : "Xarajatlar turlar va oylar bo'yicha"} />

      <section className={CARD} aria-label="Xarajatlar filtrlari">
        <FilterRow label="Xarajatlarni filtrlash" canClear={canClear} onClear={() => setFilter(emptyFilter())}>
          <DateField aria-label="Dan" placeholder="Dan" value={filter.from} onChange={(v) => set({ from: v })} />
          <DateField aria-label="Gacha" placeholder="Gacha" value={filter.to} onChange={(v) => set({ to: v })} />
          <Select<string>
            aria-label="Xarajat turi"
            placeholder="Xarajat turi"
            value={filter.category || null}
            onChange={(v) => set({ category: v })}
            options={[{ value: "", label: "Barchasi" }, ...(data?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name }))]}
          />
          <Select<string>
            aria-label="Qayerdan olingan"
            placeholder="Qayerdan olingan"
            value={filter.source || null}
            onChange={(v) => set({ source: v })}
            options={SOURCES}
          />
        </FilterRow>
      </section>

      {q.isLoading ? (
        <LoadingState />
      ) : q.error || !data ? (
        <ErrorState what="xarajatlar tahlili" onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Cards>
            <Card label="Jami xarajat" value={signedAmount(data.total)} unit="so'm" icon="wallet" sub={<Change change={data.change} than="oldingi davr" good="down" />} />
            <Card label="O'zgarmas" value={signedAmount(data.fixed)} unit="so'm" icon="building" sub={`jami xarajatning ${data.fixed_share}%`} delay={40} />
            <Card label="O'zgaruvchan" value={signedAmount(data.variable)} unit="so'm" icon="sliders" sub={`jami xarajatning ${data.variable_share}%`} delay={80} />
            <Card
              label="Xarajatlar soni"
              value={uzNumber(data.count)}
              unit="ta"
              icon="file"
              sub={`Kassadan ${signedAmount(data.by_source.kassa)} · hisobdan ${signedAmount(data.by_source.hisob)}`}
              delay={120}
            />
          </Cards>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className={CARD}>
              <ShareDonut title="Turlar bo'yicha ulush" sub={`${day(data.from)} – ${day(data.to)}`} rows={data.by_category.map((c) => ({ label: c.name, value: c.total }))} empty="Xarajat topilmadi" />
            </section>
            <section className={CARD}>
              <MonthBars
                title="Oylar bo'yicha"
                sub="Jami xarajat dinamikasi"
                current={months.length ? monthShort(months[months.length - 1]) : undefined}
                bars={data.by_month.map((m) => ({ label: monthShort(m.month), full: monthFull(m.month), value: m.total }))}
              />
            </section>
          </div>

          <section className={CARD} aria-label="Xarajat turlari">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="text-[17px] font-semibold text-ms-fg">Xarajat turlari</h2>
              <span className="flex-1" />
              <span className="text-[14px] text-ms-fg-2">
                Turlar: <b className="text-ms-fg">{uzNumber(data.by_category.length)}</b>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[720px]")}>
                <caption className="sr-only">Xarajatlar turlar va oylar bo&apos;yicha</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Xarajat turi</th>
                    <th scope="col" className={TH_R}>Soni</th>
                    {months.map((m) => (
                      <th key={m} scope="col" className={TH_R}>{monthShort(m)}</th>
                    ))}
                    <th scope="col" className={TH_R}>Jami</th>
                    <th scope="col" className={TH_R}>Ulush</th>
                  </tr>
                </thead>
                <tbody>
                  {data.by_category.length === 0 ? <EmptyRow colSpan={columns} /> : null}
                  {data.by_category.map((c) => (
                    <tr key={c.id} className={TR}>
                      <td className={cn(TD, "font-semibold")}>{c.name}</td>
                      <td className={TD_R}>{uzNumber(c.count)}</td>
                      {c.by_month.map((v, i) => (
                        <td key={months[i]} className={cn(TD_R, v === 0 && "text-ms-fg-3")}>{signedAmount(v)}</td>
                      ))}
                      <td className={cn(TD_R, "font-semibold")}>{signedAmount(c.total)}</td>
                      <td className={TD_R}>{c.share}%</td>
                    </tr>
                  ))}
                </tbody>
                {data.by_category.length ? (
                  <tfoot>
                    <tr data-total-row className="font-bold">
                      <td className={TD}>Jami</td>
                      <td className={TD_R}>{uzNumber(data.count)}</td>
                      {data.by_month.map((m) => (
                        <td key={m.month} className={TD_R}>{signedAmount(m.total)}</td>
                      ))}
                      <td className={TD_R}>{signedAmount(data.total)}</td>
                      <td className={TD_R}>100%</td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            <p className="text-[13px] text-ms-fg-3">Summalar so&apos;mda. Bekor qilingan xarajatlar hisobga olinmaydi.</p>
            <ExportButton disabled={data.by_category.length === 0} onClick={exportRows} />
          </section>
        </>
      )}
    </div>
  );
}

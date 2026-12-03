"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { DateField, EmptyRow, ErrorState, FilterRow, LoadingState, Select, signedAmount, uzNumber } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { LIST_TABLE, TD, TD_R, TH, TH_R, TR, day } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/income/listParts";
import { monthBounds } from "@/features/finance/ExpensesPanel";
import { useIncomeAnalysis, type IncomeFilter, type IncomeShare } from "../api/moliya";
import { MonthBars, ShareDonut } from "./charts";
import { CARD, Card, Cards, Change, ReportHeader, monthFull, monthShort } from "./parts";

/**
 * Hisobotlar › Qo'shimcha daromadlar tahlili (lc-up's r04): the extra income — what is sold besides lessons — by
 * product, product type and month. This month by default, as lc-up opens it; filters Sanadan, Sanagacha and the product
 * type. lc-up's "Sof foyda" and "Rejaga nisbatan" cards are left out: no cost price is kept for a product, and the plan
 * has no line for extra income (it is inside Pul oqimi's kirim). Its branch filter too: the centre has one.
 */

function emptyFilter(): IncomeFilter {
  return { ...monthBounds(), type: "" };
}

export function IncomeAnalysisReport() {
  const [filter, setFilter] = useState<IncomeFilter>(emptyFilter);
  const q = useIncomeAnalysis(filter);
  const data = q.data;
  const fresh = emptyFilter();
  const set = (part: Partial<IncomeFilter>) => setFilter((f) => ({ ...f, ...part }));
  const canClear = filter.from !== fresh.from || filter.to !== fresh.to || Boolean(filter.type);

  const exportRows = () => {
    if (!data) return;
    downloadCsv<IncomeShare>(`qoshimcha-daromadlar-tahlili-${data.from}-${data.to}`, data.by_product, [
      { head: "Mahsulot", value: (r) => r.name },
      { head: "Mahsulot turi", value: (r) => r.type ?? "" },
      { head: "Sotildi", value: (r) => r.count },
      { head: "Summa", value: (r) => r.total },
      { head: "Ulush %", value: (r) => r.share },
    ]);
  };

  return (
    <div className="flex flex-col gap-5">
      <ReportHeader title="Qo'shimcha daromadlar tahlili" note={data ? `${day(data.from)} – ${day(data.to)}` : "Mahsulot sotuvlari va boshqa daromadlar"} />

      <section className={CARD} aria-label="Daromadlar filtrlari">
        <FilterRow label="Qo'shimcha daromadlarni filtrlash" canClear={canClear} onClear={() => setFilter(emptyFilter())}>
          <DateField aria-label="Sanadan" placeholder="Sanadan" value={filter.from} onChange={(v) => set({ from: v })} />
          <DateField aria-label="Sanagacha" placeholder="Sanagacha" value={filter.to} onChange={(v) => set({ to: v })} />
          <Select<string>
            aria-label="Mahsulot turi"
            placeholder="Mahsulot turi"
            value={filter.type || null}
            onChange={(v) => set({ type: v })}
            options={[{ value: "", label: "Barchasi" }, ...(data?.types ?? []).map((t) => ({ value: String(t.id), label: t.name }))]}
          />
        </FilterRow>
      </section>

      {q.isLoading ? (
        <LoadingState />
      ) : q.error || !data ? (
        <ErrorState what="qo'shimcha daromadlar tahlili" onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Cards>
            <Card label="Jami daromad" value={signedAmount(data.total)} unit="so'm" icon="wallet" sub={<Change change={data.change} than="oldingi davr" good="up" />} />
            <Card
              label="Sotilgan mahsulot"
              value={uzNumber(data.count)}
              unit="dona"
              icon="gift"
              sub={`Oldingi davrda: ${uzNumber(data.previous_count)} dona`}
              delay={40}
            />
            <Card label="O'rtacha sotuv" value={signedAmount(data.average)} unit="so'm" icon="sigma" sub="bir sotuvga" delay={80} />
            <Card label="Mahsulot turlari" value={uzNumber(data.by_type.length)} unit="ta" icon="layers" sub={`${uzNumber(data.by_product.length)} ta mahsulot sotilgan`} delay={120} />
          </Cards>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className={CARD}>
              <ShareDonut
                title="Mahsulot turlari bo'yicha ulush"
                sub={`${day(data.from)} – ${day(data.to)}`}
                rows={data.by_type.map((t) => ({ label: t.name, value: t.total }))}
                empty="Bu davrda sotuv bo'lmagan"
              />
            </section>
            <section className={CARD}>
              <MonthBars
                title="Oylar bo'yicha"
                sub="Jami daromad dinamikasi"
                current={data.months.length ? monthShort(data.months[data.months.length - 1]) : undefined}
                bars={data.by_month.map((m) => ({ label: monthShort(m.month), full: monthFull(m.month), value: m.total }))}
              />
            </section>
          </div>

          <section className={CARD} aria-label="Mahsulotlar">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="text-[17px] font-semibold text-ms-fg">Mahsulotlar</h2>
              <span className="flex-1" />
              <span className="text-[14px] text-ms-fg-2">
                Mahsulotlar: <b className="text-ms-fg">{uzNumber(data.by_product.length)}</b>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[640px]")}>
                <caption className="sr-only">Qo&apos;shimcha daromadlar mahsulotlar bo&apos;yicha</caption>
                <thead>
                  <tr>
                    <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                    <th scope="col" className={TH}>Mahsulot</th>
                    <th scope="col" className={TH}>Mahsulot turi</th>
                    <th scope="col" className={TH_R}>Sotildi</th>
                    <th scope="col" className={TH_R}>Summa</th>
                    <th scope="col" className={TH_R}>Ulush</th>
                  </tr>
                </thead>
                <tbody>
                  {data.by_product.length === 0 ? <EmptyRow colSpan={6} /> : null}
                  {data.by_product.map((p, i) => (
                    <tr key={`${p.id ?? "none"}-${p.name}`} className={TR}>
                      <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                      <td className={cn(TD, "font-semibold", p.id === null && "text-ms-fg-2")}>{p.name}</td>
                      <td className={TD}>{p.type || <span className="text-ms-fg-3">—</span>}</td>
                      <td className={TD_R}>{uzNumber(p.count)}</td>
                      <td className={cn(TD_R, "font-semibold")}>{signedAmount(p.total)}</td>
                      <td className={TD_R}>{p.share}%</td>
                    </tr>
                  ))}
                </tbody>
                {data.by_product.length ? (
                  <tfoot>
                    <tr data-total-row className="font-bold">
                      <td className={TD} />
                      <td className={TD}>Jami</td>
                      <td className={TD} />
                      <td className={TD_R}>{uzNumber(data.count)}</td>
                      <td className={TD_R}>{signedAmount(data.total)}</td>
                      <td className={TD_R}>100%</td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            <p className="text-[13px] text-ms-fg-3">Summalar so&apos;mda. Bekor qilingan daromadlar hisobga olinmaydi.</p>
            <ExportButton disabled={data.by_product.length === 0} onClick={exportRows} />
          </section>
        </>
      )}
    </div>
  );
}

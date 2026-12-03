"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, ErrorState, FilterRow, LoadingState, Select, signedAmount, uzNumber } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { GroupTag, LIST_TABLE, MonthPicker, TD, TD_R, TH, TH_R, TR, currentMonth, day, monthLabel, shiftMonth } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/income/listParts";
import { useDiscountReport, type DiscountRow, type DiscountStatus } from "../api/moliya";
import { MonthBars, ShareDonut } from "./charts";
import { CARD, Card, Cards, Change, ReportHeader, monthFull, monthShort } from "./parts";

/**
 * Hisobotlar › Chegirmalar hisoboti (lc-up's r05): the discounts whose dates touch the month — their total against the
 * month before, who got one, their weight on the month's revenue and on the teacher's share, the share by reason, the
 * last six months, and lc-up's list (TALABA, GURUH, SUMMA, FOIZ, SABAB, O'QITUVCHI ULUSHIGA, MUDDAT, HOLAT) with its
 * Barchasi / Amaldagilar / Bekor qilinganlar choice. A cancelled discount is listed, struck through, and counts toward
 * nothing. lc-up's "Solishtirish" and its branch filter are left out.
 */

const STATUSES: { value: DiscountStatus; label: string }[] = [
  { value: "all", label: "Barchasi" },
  { value: "active", label: "Amaldagilar" },
  { value: "cancelled", label: "Bekor qilinganlar" },
];

const TONE: Record<DiscountRow["state"], "positive" | "critical" | "neutral" | "info"> = {
  active: "positive",
  waiting: "info",
  ended: "neutral",
  cancelled: "critical",
};

function percent(row: DiscountRow): string {
  return row.percent === null ? "—" : `${row.percent}%`;
}

export function DiscountReport() {
  const [month, setMonth] = useState(currentMonth);
  const [status, setStatus] = useState<DiscountStatus>("all");
  const q = useDiscountReport(month, status);
  const data = q.data;
  const canClear = month !== currentMonth() || status !== "all";
  const previousMonth = monthLabel(shiftMonth(month, -1), "short");

  const exportRows = () => {
    if (!data) return;
    downloadCsv<DiscountRow>(`chegirmalar-${data.month}`, data.rows, [
      { head: "Talaba", value: (r) => r.student },
      { head: "Guruh", value: (r) => r.group },
      { head: "Summa", value: (r) => r.amount },
      { head: "Foiz", value: (r) => r.percent ?? "" },
      { head: "Sabab", value: (r) => r.reason },
      { head: "O'qituvchi ulushiga", value: (r) => (r.teacher_share ? "Ta'sir qiladi" : "Ta'sir qilmaydi") },
      { head: "Boshlanish", value: (r) => r.starts },
      { head: "Tugash", value: (r) => r.ends },
      { head: "Holat", value: (r) => r.state_label },
    ]);
  };

  return (
    <div className="flex flex-col gap-5">
      <ReportHeader title="Chegirmalar hisoboti" note={monthFull(month)} />

      <section className={CARD} aria-label="Chegirmalar filtrlari">
        <FilterRow
          label="Chegirmalarni filtrlash"
          canClear={canClear}
          onClear={() => {
            setMonth(currentMonth());
            setStatus("all");
          }}
        >
          <MonthPicker value={month} onChange={setMonth} />
          <Select<DiscountStatus> aria-label="Holat" value={status} onChange={setStatus} options={STATUSES} />
        </FilterRow>
      </section>

      {q.isLoading ? (
        <LoadingState />
      ) : q.error || !data ? (
        <ErrorState what="chegirmalar hisoboti" onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Cards>
            <Card label="Jami chegirma" value={signedAmount(data.total)} unit="so'm" icon="tag" sub={<Change change={data.change} than={`${previousMonth} oyi`} good="down" />} />
            <Card
              label="Chegirma oluvchilar"
              value={uzNumber(data.students)}
              unit="nafar"
              icon="users"
              sub={`${uzNumber(data.live)} amaldagi · ${uzNumber(data.cancelled)} bekor qilingan`}
              delay={40}
            />
            <Card label="Daromadga nisbati" value={`${data.ratio}%`} icon="sigma" sub={`${signedAmount(data.gross)} yalpi daromaddan ${signedAmount(data.total)}`} delay={80} />
            <Card
              label="O'qituvchi ulushiga"
              value={signedAmount(data.teacher_share)}
              unit="so'm"
              icon="user"
              sub={`${uzNumber(data.teacher_share_count)} ta chegirma ta'sir qiladi`}
              delay={120}
            />
          </Cards>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className={CARD}>
              <ShareDonut title="Sabablar bo'yicha ulush" sub={monthFull(month)} rows={data.by_reason.map((r) => ({ label: r.reason, value: r.total }))} empty="Bu oyda chegirma yo'q" />
            </section>
            <section className={CARD}>
              <MonthBars
                title="Oxirgi 6 oy"
                sub="Jami chegirmalar dinamikasi"
                current={monthShort(month)}
                bars={data.by_month.map((m) => ({ label: monthShort(m.month), full: monthFull(m.month), value: m.total }))}
              />
            </section>
          </div>

          <section className={CARD} aria-label="Daromadga ta'siri">
            <div>
              <h2 className="text-[17px] font-semibold text-ms-fg">Daromadga ta&apos;siri</h2>
              <p className="text-[13px] text-ms-fg-3">{monthFull(month)} · chegirmalar hisobga olingan holda</p>
            </div>
            <dl className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-ms-ctl bg-ms-surface px-4 py-3">
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-ms-fg-3">Yalpi daromad (chegirmasiz)</dt>
                <dd className="mt-1 text-[18px] font-bold tabular-nums text-ms-fg">{signedAmount(data.gross)} so&apos;m</dd>
              </div>
              <div className="rounded-ms-ctl bg-ms-surface px-4 py-3">
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-ms-fg-3">Berilgan chegirmalar</dt>
                <dd className="mt-1 text-[18px] font-bold tabular-nums text-ms-critical-fg">− {signedAmount(data.total)} so&apos;m</dd>
              </div>
              <div className="rounded-ms-ctl bg-ms-positive-soft px-4 py-3">
                <dt className="text-[12.5px] font-semibold uppercase tracking-wide text-ms-fg-3">Sof daromad</dt>
                <dd className="mt-1 text-[18px] font-bold tabular-nums text-ms-positive-fg">{signedAmount(data.revenue)} so&apos;m</dd>
              </div>
            </dl>
            <p className="text-[13px] text-ms-fg-3">
              Chegirmalarning yalpi daromaddagi ulushi {data.ratio}%. Shundan {signedAmount(data.teacher_share)} so&apos;mi o&apos;qituvchi ulushiga ta&apos;sir
              qiladi.
            </p>
          </section>

          <section className={CARD} aria-label="Chegirmalar ro'yxati">
            <div className="flex flex-wrap items-baseline gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-ms-fg">Chegirmalar ro&apos;yxati</h2>
                <p className="text-[13px] text-ms-fg-3">{monthFull(month)} · amaldagi va bekor qilinganlar</p>
              </div>
              <span className="flex-1" />
              <span className="text-[14px] text-ms-fg-2">
                Chegirmalar: <b data-list-count className="text-ms-fg">{uzNumber(data.rows.length)}</b>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1000px]")}>
                <caption className="sr-only">Chegirmalar, {monthFull(month)}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Talaba</th>
                    <th scope="col" className={TH}>Guruh</th>
                    <th scope="col" className={TH_R}>Summa</th>
                    <th scope="col" className={TH_R}>Foiz</th>
                    <th scope="col" className={TH}>Sabab</th>
                    <th scope="col" className={TH}>O&apos;qituvchi ulushiga</th>
                    <th scope="col" className={TH}>Muddat</th>
                    <th scope="col" className={TH}>Holat</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 ? <EmptyRow colSpan={8} /> : null}
                  {data.rows.map((r) => (
                    <tr key={r.id} className={TR} data-cancelled={r.cancelled || undefined}>
                      <td className={cn(TD, "font-semibold", r.cancelled && "text-ms-critical-fg line-through")}>{r.student}</td>
                      <td className={TD}>
                        <GroupTag name={r.group} level={r.level} />
                      </td>
                      <td className={cn(TD_R, "font-semibold")}>{signedAmount(r.amount)}</td>
                      <td className={cn(TD_R, "text-ms-fg-2")}>{percent(r)}</td>
                      <td className={cn(TD, "max-w-[16rem] truncate")} title={r.reason}>
                        {r.reason}
                      </td>
                      <td className={cn(TD, "font-semibold", r.teacher_share ? "text-ms-positive-fg" : "text-ms-fg-3")}>
                        {r.teacher_share ? "Ta'sir qiladi" : "Ta'sir qilmaydi"}
                      </td>
                      <td className={cn(TD, "tabular-nums text-ms-fg-2")}>
                        {day(r.starts)} – {day(r.ends)}
                      </td>
                      <td className={TD}>
                        <Badge tone={TONE[r.state]} dot>
                          {r.state_label}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[13px] text-ms-fg-3">«Foiz» — chegirmaning guruh narxiga nisbati · Bekor qilingan chegirmalar jami summaga kirmaydi</p>
            <ExportButton disabled={data.rows.length === 0} onClick={exportRows} />
          </section>
        </>
      )}
    </div>
  );
}

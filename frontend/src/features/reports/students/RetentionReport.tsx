"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { EmptyRow, StatTile, uzNumber } from "@/features/console/ui";
import { BarChart, ShareBars } from "@/features/console/graphics/charts";
import { BOX, LIST_TABLE, TD, TD_R, TH, TH_R, TR, monthLabel } from "@/features/finance/FinancePanels";
import { ExportButton, isoToday } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv, type CsvColumn } from "@/features/finance/csv";
import { useRetentionReport, type RetentionMonth } from "../api/students";
import { Cards, Pending, ReportTitle, ScopeFilters, dec, pct, requestOf, useScopeFilters } from "./kit";

/**
 * Hisobotlar › Retention (lc-up r11): month by month, how many studied on the 1st, how many came, how many left, how
 * many were there at the month's end, and the share of the first who stayed. Then where the leavers came from (course),
 * why they left (the Guruhdan chiqish reasons), each teacher's share kept, how long the leavers had studied, and of
 * each month's newcomers the share still studying.
 */

/** Six months to this one, as lc-up opens it on a stretch. */
export function sixMonths(now: Date = new Date()): { from: string; to: string } {
  const first = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const iso = (d: Date) => isoToday(d);
  return { from: iso(first), to: iso(last) };
}

function Panel({ title, sub, children, className }: { title: string; sub: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn(BOX, "flex flex-col gap-3 px-5 py-4", className)}>
      <header>
        <h2 className="text-[15px] font-semibold text-ms-fg">{title}</h2>
        <p className="text-[13px] text-ms-fg-3">{sub}</p>
      </header>
      {children}
    </section>
  );
}

export function RetentionReport() {
  const [bounds] = useState(() => sixMonths());
  const scope = useScopeFilters(bounds);
  const q = useRetentionReport(requestOf(scope.state));
  const r = q.data;
  const s = r?.summary;

  const columns: CsvColumn<RetentionMonth>[] = [
    { head: "Oy", value: (m) => m.month },
    { head: "Boshida", value: (m) => m.start },
    { head: "Yangi", value: (m) => m.new },
    { head: "Ketgan", value: (m) => m.left },
    { head: "Oxirida", value: (m) => m.end },
    { head: "Retention %", value: (m) => m.retention ?? "" },
    { head: "Yangilardan qolgan %", value: (m) => m.cohort_kept ?? "" },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Retention" note="O'quvchilarni ushlab qolish: oyma-oy, kurs va o'qituvchi kesimida" />
      <ScopeFilters label="Retention hisobotini filtrlash" scope={scope} />

      {s ? (
        <Cards label="Retention qisqacha">
          <StatTile label="Retention (ushlab qolish)" value={pct(s.retention)} tone="positive" sub={`${uzNumber(s.start)} tadan ${uzNumber(s.end)} ta qoldi`} />
          <StatTile label="Churn (ketish)" value={pct(s.churn)} tone="critical" />
          <StatTile label="Davrda ketgan" value={s.left} unit="o'quvchi" tone="attention" />
          <StatTile label="Yangi qo'shilgan" value={s.new} unit="o'quvchi" />
          <StatTile label="O'rtacha staj" value={s.tenure_months !== null ? dec(s.tenure_months) : "—"} unit="oy" sub="ketganlar o'qigan muddat" />
        </Cards>
      ) : null}

      <Pending q={q} what="retention hisoboti" />
      {r && s ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Qaysi kurslardan ko'proq chiqib ketmoqda" sub="Tanlangan davrda kurslar bo'yicha chiqib ketgan o'quvchilar soni">
              {r.by_course.length ? (
                <ShareBars top={8} restNoun={["kurs", "kurslar"]} rows={r.by_course.map((c) => ({ label: c.label, value: c.count }))} format={(n) => `${uzNumber(n)} ta ketdi`} />
              ) : (
                <p className="text-[14px] text-ms-critical">Ma&apos;lumot topilmadi</p>
              )}
            </Panel>
            <Panel title="Ketish sabablari" sub="Nega chiqib ketishyapti">
              {r.by_reason.length ? (
                <ShareBars top={8} restNoun={["sabab", "sabablar"]} rows={r.by_reason.map((c) => ({ label: c.label, value: c.count }))} format={(n) => `${uzNumber(n)} ta`} />
              ) : (
                <p className="text-[14px] text-ms-critical">Ma&apos;lumot topilmadi</p>
              )}
            </Panel>
            <Panel title="O'qituvchi kesimida ushlab qolish" sub="Qaysi o'qituvchi o'quvchini yaxshi ushlab qoladi, qaysi biri diqqat talab">
              {r.by_teacher.length ? (
                <ul className="flex flex-col gap-2">
                  {r.by_teacher.map((t, i) => {
                    const best = i === 0 && r.by_teacher.length > 1;
                    const worst = i === r.by_teacher.length - 1 && r.by_teacher.length > 1;
                    return (
                      <li
                        key={t.id ?? "none"}
                        className={cn(
                          "flex items-center gap-3 rounded-ms-card border px-4 py-2.5",
                          best ? "border-ms-positive-line bg-ms-positive-soft" : worst ? "border-ms-critical-line bg-ms-critical-soft" : "border-ms-border",
                        )}
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="font-semibold text-ms-fg">
                            {t.name}
                            {best ? <span className="ml-2 rounded-full bg-ms-positive px-2 py-0.5 text-[11px] font-bold uppercase text-white">Eng yaxshi</span> : null}
                            {worst ? <span className="ml-2 rounded-full bg-ms-critical px-2 py-0.5 text-[11px] font-bold uppercase text-white">Diqqat</span> : null}
                          </span>
                          <span className="text-[13px] text-ms-fg-3">
                            {uzNumber(t.students)} o&apos;quvchi · {uzNumber(t.left)} ta chiqib ketdi
                          </span>
                        </span>
                        <span className="flex flex-col items-end">
                          <b className={cn("text-[18px] tabular-nums", (t.kept ?? 0) >= 85 ? "text-ms-positive-fg" : (t.kept ?? 0) >= 70 ? "text-ms-attention-fg" : "text-ms-critical-fg")}>
                            {pct(t.kept)}
                          </b>
                          <span className="text-[12px] text-ms-fg-3">ushlab qoldi</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-[14px] text-ms-critical">Ma&apos;lumot topilmadi</p>
              )}
            </Panel>
            <Panel title="O'rtacha o'qish muddati" sub="Ketgan o'quvchilar o'rtacha qancha o'qigan">
              <p className="text-center">
                <b className="text-[36px] tabular-nums text-ms-primary-text">{s.tenure_months !== null ? `${dec(s.tenure_months)} oy` : "—"}</b>
                <span className="block text-[13px] text-ms-fg-3">o&apos;rtacha staj</span>
              </p>
              <ShareBars tone="primary" top={5} rows={r.tenure.map((b) => ({ label: b.label, value: b.count }))} format={(n) => uzNumber(n)} />
            </Panel>
          </div>

          {r.months.length ? (
            <section className={cn(BOX, "px-5 py-4")}>
              <BarChart
                title="Retention dinamikasi"
                sub="Har oy qo'shilganlarning necha % hozirgacha qoldi"
                labelHead="Oy"
                series={[{ label: "Qolgan %", tone: "primary" }]}
                bars={r.months.map((m) => ({ label: monthLabel(m.month, "short"), full: monthLabel(m.month), values: [m.cohort_kept ?? 0] }))}
              />
            </section>
          ) : null}

          <div className={cn(BOX, "overflow-x-auto")}>
            <table className={cn(LIST_TABLE, "min-w-[760px]")}>
              <caption className="sr-only">Retention oyma-oy</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>Oy</th>
                  <th scope="col" className={TH_R}>Boshida</th>
                  <th scope="col" className={TH_R}>Yangi</th>
                  <th scope="col" className={TH_R}>Ketgan</th>
                  <th scope="col" className={TH_R}>Oxirida</th>
                  <th scope="col" className={TH_R}>Retention</th>
                  <th scope="col" className={TH_R}>Yangilardan qolgan</th>
                </tr>
              </thead>
              <tbody>
                {r.months.length === 0 ? <EmptyRow colSpan={7} /> : null}
                {r.months.map((m) => (
                  <tr key={m.month} className={TR}>
                    <td className={cn(TD, "font-medium")}>{monthLabel(m.month)}</td>
                    <td className={TD_R}>{uzNumber(m.start)}</td>
                    <td className={cn(TD_R, "text-ms-positive-fg")}>{m.new ? `+${uzNumber(m.new)}` : "0"}</td>
                    <td className={cn(TD_R, m.left ? "text-ms-critical-fg" : undefined)}>{m.left ? `−${uzNumber(m.left)}` : "0"}</td>
                    <td className={TD_R}>{uzNumber(m.end)}</td>
                    <td className={cn(TD_R, "font-semibold")}>{pct(m.retention)}</td>
                    <td className={TD_R}>{pct(m.cohort_kept)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ExportButton disabled={r.months.length === 0} onClick={() => downloadCsv(`retention-${r.from}-${r.to}`, r.months, columns)} />
        </>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { EmptyRow, FilterRow, Tabs } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { useTeacherRating, type RatingBy, type RatingRow } from "../api/staff";
import { BOX, Finding, LIST_TABLE, ReportState, ReportTitle, TD, TH, TR, YearMonth, currentMonth, pct } from "./kit";

/**
 * Hisobotlar › O'qituvchilar reytingi (lc-up r18): teachers ranked, lc-up's place badge, the number in a box, a bar to
 * the leader, and their groups. lc-up's tabs we have data for: O'quvchilar (now), To'ldirilganlik (now) and Imtihon
 * (for a month). Its Mashqlar, Ushlab qolish, O'quvchi davomati and Umumiy tabs are left out: Ushlab qolish and the
 * students' attendance are reports of their own, and lc-up does not say how it weighs Umumiy. Ustoz davomati (registers
 * marked on time) went with the Davomat sifati report (owner 2026-12-04: the register closes itself 2 hours after).
 */

const TABS: { id: RatingBy; label: string; head: string; unit: (v: number | null) => string }[] = [
  { id: "oquvchilar", label: "O'quvchilar", head: "O'quvchilar soni", unit: (v) => String(v ?? 0) },
  { id: "toldirilganlik", label: "To'ldirilganlik", head: "To'ldirilganlik", unit: pct },
  { id: "imtihon", label: "Imtihon", head: "Imtihon bali", unit: pct },
];

const PLACE: Record<number, string> = {
  1: "bg-ms-attention-soft text-ms-attention-fg",
  2: "bg-ms-surface-2 text-ms-fg-2",
  3: "bg-ms-critical-soft text-ms-critical-fg",
};

export function TeacherRating() {
  const [by, setBy] = useState<RatingBy>("oquvchilar");
  const [month, setMonth] = useState(currentMonth());
  const query = useTeacherRating(by, month);
  const tab = TABS.find((t) => t.id === by)!;
  const rows = query.data?.teachers ?? [];
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  const scored = rows.filter((r) => r.value !== null);
  const monthly = by === "imtihon";
  const exportRows = () =>
    downloadCsv(`oqituvchilar-reytingi-${by}-${month}`, rows, [
      { head: "O'rin", value: (r: RatingRow) => r.rank },
      { head: "Ustoz", value: (r) => r.teacher.name },
      { head: tab.head, value: (r) => r.value },
      { head: "Guruhlar", value: (r) => r.groups },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="O'qituvchilar reytingi" note="O'qituvchilar bir ko'rsatkich bo'yicha: eng yaxshisi birinchi" />
      <Tabs label="Reyting ko'rsatkichi" tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} value={by} onChange={setBy} idPrefix="rating" />
      {monthly ? (
        <FilterRow label="Filtrlar" onClear={() => setMonth(currentMonth())} canClear={month !== currentMonth()}>
          <YearMonth value={month} onChange={setMonth} />
        </FilterRow>
      ) : null}
      <ReportState query={query} what="o'qituvchilar reytingi">
        <div className={BOX} role="tabpanel" aria-labelledby={`rating-${by}`}>
          <h2 className="border-b border-ms-border px-4 py-3 text-[17px] font-semibold text-ms-fg">{tab.head}</h2>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[720px]")}>
              <thead>
                <tr>
                  <th scope="col" className={cn(TH, "w-0")}>O&apos;rin</th>
                  <th scope="col" className={TH}>Ustoz</th>
                  <th scope="col" className={TH}>{tab.head}</th>
                  <th scope="col" className={TH}>
                    <span className="sr-only">Diagramma</span>
                  </th>
                  <th scope="col" className={TH}>Guruhlar</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={5} />
                ) : (
                  rows.map((r) => (
                    <tr key={r.teacher.id} className={TR}>
                      <td className={TD}>
                        <span className={cn("grid size-7 place-items-center rounded-[6px] font-semibold tabular-nums", PLACE[r.rank] ?? "bg-ms-primary-soft text-ms-primary-text")}>
                          {r.rank}
                        </span>
                      </td>
                      <td className={cn(TD, "font-medium")}>{r.teacher.name}</td>
                      <td className={TD}>
                        <span data-value className="inline-block min-w-[2.75rem] rounded-[6px] border border-ms-primary px-2 text-center font-semibold tabular-nums text-ms-primary-text">
                          {tab.unit(r.value)}
                        </span>
                      </td>
                      <td className={TD}>
                        <span className="block h-1.5 w-28 overflow-hidden rounded-full bg-ms-surface-2" aria-hidden>
                          <span className="block h-full rounded-full bg-ms-primary" style={{ width: `${((r.value ?? 0) / max) * 100}%` }} />
                        </span>
                      </td>
                      <td className={cn(TD, "text-ms-fg-3")}>{r.groups} guruh</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        {scored.length > 1 ? (
          <Finding>
            Yetakchi — <b>{scored[0].teacher.name}</b>, eng quyida <b>{scored[scored.length - 1].teacher.name}</b>.
          </Finding>
        ) : null}
        <ExportButton onClick={exportRows} disabled={rows.length === 0} />
      </ReportState>
    </div>
  );
}

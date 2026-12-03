"use client";

import { Fragment, useState } from "react";
import { cn } from "@/lib/cn";
import { Avatar, EmptyRow, FilterRow, SearchField, buttonClass, uzDate } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { useAttendanceQuality, type AttendanceRow } from "../api/staff";
import {
  BOX, Card, Cards, CellBar, Finding, LIST_TABLE, PercentBars, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, TeacherCell,
  VerdictBadge, YearMonth, currentMonth, pct, toneOf,
} from "./kit";

/**
 * Hisobotlar › Davomat sifati (lc-up r20): how each teacher marks their registers — how many of the month's lessons
 * were marked, how many inside the marking window (the lesson and two hours after it, `classes/attendance_window.py`),
 * how late on average after the lesson ended, and lc-up's verdict. "Batafsil" opens the registers that were late or
 * never marked. A mark keeps only the time it was last saved, so a register corrected later reads as marked then.
 */

const GOOD = 90;
const FAIR = 70;
const LEGEND = [
  { tone: "positive" as const, label: "Yaxshi (≥ 90%)" },
  { tone: "attention" as const, label: "O'rtacha (70–89%)" },
  { tone: "critical" as const, label: "Zaif (< 70%)" },
];

function minutes(value: number | null): string {
  if (value === null) return "—";
  return value >= 60 ? `${Math.floor(value / 60)} soat ${value % 60} daq` : `${value} daq`;
}

export function AttendanceQuality() {
  const [month, setMonth] = useState(currentMonth());
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const query = useAttendanceQuality(month, q);
  const rows = query.data?.teachers ?? [];
  const s = query.data?.summary;
  const weak = rows.filter((r) => r.status === "zaif");
  const best = rows.find((r) => r.on_time_pct !== null);
  const exportRows = () =>
    downloadCsv(`davomat-sifati-${month}`, rows, [
      { head: "O'qituvchi", value: (r: AttendanceRow) => r.teacher.name },
      { head: "Telefon", value: (r) => r.teacher.phone },
      { head: "Belgilangan", value: (r) => `${r.marked}/${r.total}` },
      { head: "O'z vaqtida (%)", value: (r) => r.on_time_pct },
      { head: "O'rtacha kechikish (daq)", value: (r) => r.avg_delay },
      { head: "Holat", value: (r) => r.status ?? "" },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Davomat sifati (o'qituvchi)" note="O'qituvchilar davomatni qanchalik o'z vaqtida belgilashi bo'yicha tahlil" />
      <FilterRow
        label="Filtrlar"
        onClear={() => {
          setMonth(currentMonth());
          setQ("");
        }}
        canClear={month !== currentMonth() || q !== ""}
      >
        <YearMonth value={month} onChange={setMonth} />
        <SearchField value={q} placeholder="Qidirish — o'qituvchi ismi..." onSearch={setQ} />
      </FilterRow>
      <ReportState query={query} what="davomat sifati">
        {s ? (
          <Cards>
            <Card label="O'z vaqtida belgilash" value={pct(s.on_time_pct)} sub={`${s.on_time} / ${s.total} darsdan`} tone={s.on_time_pct === null ? undefined : s.on_time_pct >= GOOD ? "positive" : s.on_time_pct >= FAIR ? "attention" : "critical"} />
            <Card label="To'liqlik" value={pct(s.self_pct)} sub="o'qituvchi o'zi belgilagan" />
            <Card label="O'rtacha kechikish" value={minutes(s.avg_delay)} sub="dars tugagandan belgilashgacha" />
            <Card
              label="Belgilanmagan darslar"
              value={s.unmarked}
              sub={`yana ${s.marked - s.self_marked} tasini boshqa xodim belgilagan`}
              tone={s.unmarked ? "critical" : "positive"}
            />
          </Cards>
        ) : null}
        {rows.length ? (
          <PercentBars
            title="O'z vaqtida belgilash"
            sub="Har o'qituvchi bo'yicha, %"
            rows={rows.map((r) => ({ label: r.teacher.name, value: r.on_time_pct, tone: toneOf(r.on_time_pct, GOOD, FAIR) }))}
            legend={LEGEND}
          />
        ) : null}
        <div className={BOX}>
          <p className="border-b border-ms-border px-4 py-3 text-right text-[14px] text-ms-fg-2">
            Jami: <b className="text-ms-fg">{rows.length}</b> ta o&apos;qituvchi
          </p>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[900px]")}>
              <thead>
                <tr>
                  <th scope="col" className={cn(TH_R, "w-0")}>#</th>
                  <th scope="col" className={TH}>O&apos;qituvchi</th>
                  <th scope="col" className={TH_R}>Belgilangan</th>
                  <th scope="col" className={TH}>O&apos;z vaqtida</th>
                  <th scope="col" className={TH}>O&apos;rtacha kechikish</th>
                  <th scope="col" className={TH}>Holat</th>
                  <th scope="col" className={cn(TH, "w-0")}>
                    <span className="sr-only">Batafsil</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={7} />
                ) : (
                  rows.map((r, i) => (
                    <Fragment key={r.teacher.id}>
                      <tr className={TR}>
                        <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                        <td className={TD}>
                          <span className="flex items-center gap-2.5">
                            <Avatar name={r.teacher.name} size="sm" />
                            <TeacherCell name={r.teacher.name} phone={r.teacher.phone} />
                          </span>
                        </td>
                        <td className={TD_R}>
                          <span className="flex flex-col items-end">
                            <span>
                              <b>{r.marked}</b>
                              <span className="text-ms-fg-3">/{r.total}</span>
                            </span>
                            {r.problems.length ? <span className="text-[12px] text-ms-critical-fg">{r.problems.length} muammoli</span> : null}
                          </span>
                        </td>
                        <td className={TD}>
                          <CellBar value={r.on_time_pct} tone={toneOf(r.on_time_pct, GOOD, FAIR)} />
                        </td>
                        <td className={cn(TD, "tabular-nums")}>{minutes(r.avg_delay)}</td>
                        <td className={TD}>
                          <VerdictBadge verdict={r.status} />
                        </td>
                        <td className={TD}>
                          {r.problems.length ? (
                            <button
                              type="button"
                              aria-expanded={open === r.teacher.id}
                              onClick={() => setOpen((o) => (o === r.teacher.id ? null : r.teacher.id))}
                              className={buttonClass({ variant: "secondary", size: "sm" })}
                            >
                              Batafsil {r.problems.length}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                      {open === r.teacher.id ? (
                        <tr>
                          <td colSpan={7} className="bg-ms-surface px-4 py-3">
                            <ul className="flex flex-col gap-1 text-[13.5px]" aria-label={`${r.teacher.name}: muammoli darslar`}>
                              {r.problems.map((p) => (
                                <li key={`${p.group_id}-${p.date}`}>
                                  <b>{p.group}</b> · {uzDate(p.date)} —{" "}
                                  {p.state === "unmarked" ? (
                                    <span className="text-ms-critical-fg">belgilanmagan</span>
                                  ) : (
                                    <span className="text-ms-attention-fg">kech belgilangan ({minutes(p.delay)})</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        {weak.length && best ? (
          <Finding>
            <b>{weak.map((r) => r.teacher.name).join(", ")}</b> davomatni kech belgilayapti. Eng intizomli — <b>{best.teacher.name}</b> (
            {pct(best.on_time_pct)}).
          </Finding>
        ) : null}
        <ExportButton onClick={exportRows} disabled={rows.length === 0} />
      </ReportState>
    </div>
  );
}

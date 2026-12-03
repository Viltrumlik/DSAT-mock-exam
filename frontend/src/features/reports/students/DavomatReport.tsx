"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, Select, StatTile, TextInput, uzNumber, type BadgeTone } from "@/features/console/ui";
import { BarChart } from "@/features/console/graphics/charts";
import { BOX, LIST_TABLE, TD, TH, TR } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv, type CsvColumn } from "@/features/finance/csv";
import { FollowUpCell } from "../FollowUpCell";
import { useAttendanceReport, useFollowUps, type AttendanceRow, type AttendanceStatus } from "../api/students";
import {
  Cards,
  ChipBar,
  DetailLink,
  GroupCell,
  Pager,
  Pending,
  ReportTitle,
  ScopeFilters,
  StudentName,
  dayText,
  matches,
  monthOf,
  requestOf,
  usePaged,
  useScopeFilters,
} from "./kit";

/**
 * Hisobotlar › Davomat (umumiy) (lc-up r08): who missed lessons in the period, the most first — per student and group,
 * the last mark (AVVALGI DARS), how many lessons missed (BU OYDA; an excused absence is a missed lesson with its
 * reason), the reason, and GAPLASHILDIMI. "Qancha dars kelmagan" keeps those who missed at least that many.
 */

export const STATUS_WORD: Record<AttendanceStatus, { word: string; tone: BadgeTone }> = {
  PRESENT: { word: "Keldi", tone: "positive" },
  LATE: { word: "Kechikdi", tone: "attention" },
  ABSENT: { word: "Kelmadi", tone: "critical" },
  EXCUSED: { word: "Sababli", tone: "neutral" },
};

type Chip = "all" | "uncalled" | "streak";

export function DavomatReport() {
  const scope = useScopeFilters();
  const q = useAttendanceReport(requestOf(scope.state));
  const month = monthOf(scope.state.from);
  const calls = useFollowUps("davomat", month);
  const [atLeast, setAtLeast] = useState(1);
  const [reason, setReason] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [search, setSearch] = useState("");

  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const marks = calls.data;
  const reasons = useMemo(() => [...new Set(all.map((r) => r.reason))].sort((a, b) => a.localeCompare(b)), [all]);
  const base = all.filter((r) => r.missed >= atLeast && (!reason || r.reason === reason) && matches(r, search));
  const rows = base.filter((r) => (chip === "uncalled" ? !marks?.has(r.id) : chip === "streak" ? r.streak >= 3 : true));
  const paged = usePaged(rows);
  const s = q.data?.summary;
  const uncalled = new Set(all.filter((r) => !marks?.has(r.id)).map((r) => r.id)).size;

  const columns: CsvColumn<AttendanceRow>[] = [
    { head: "#", value: (r) => rows.indexOf(r) + 1 },
    { head: "O'quvchi", value: (r) => r.name },
    { head: "Telefon", value: (r) => r.phone },
    { head: "Guruh", value: (r) => r.group?.name ?? "" },
    { head: "Ustoz", value: (r) => r.group?.teacher ?? "" },
    { head: "Avvalgi dars", value: (r) => (r.last ? `${STATUS_WORD[r.last.status].word} ${r.last.date}` : "") },
    { head: "Kelmagan darslar", value: (r) => r.missed },
    { head: "Kechikkan", value: (r) => r.late },
    { head: "Sabab", value: (r) => r.reason },
    { head: "Gaplashildimi", value: (r) => (marks?.get(r.id) ? (marks.get(r.id)!.talked ? "Ko'tardi" : "Ko'tarmadi") : "Bog'lanilmagan") },
    { head: "Izoh", value: (r) => marks?.get(r.id)?.note ?? "" },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Davomat (umumiy)" note="Kelmaganlar dinamikasi va sabablar" />
      <ScopeFilters
        label="Davomat hisobotini filtrlash"
        scope={scope}
        extraActive={atLeast !== 1 || Boolean(reason)}
        onClearExtra={() => {
          setAtLeast(1);
          setReason("");
        }}
      >
        <Select<string>
          aria-label="Sabablar"
          placeholder="Sababni tanlang"
          value={reason || null}
          onChange={setReason}
          options={reasons.map((r) => ({ value: r, label: r }))}
        />
        <TextInput
          aria-label="Qancha dars kelmagan"
          type="number"
          min={1}
          max={60}
          value={String(atLeast)}
          onChange={(e) => setAtLeast(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
          prefix={<span className="text-[13px] text-ms-fg-3">Kamida</span>}
        />
      </ScopeFilters>

      {s ? (
        <Cards label="Davomat qisqacha">
          <StatTile label="Kelmaganlar" value={s.missed} tone="critical" sub="1+ marta kelmagan" />
          <StatTile label="Kelganlar" value={s.came} tone="positive" sub="kamida bir marta kelgan" />
          <StatTile label="Belgilanmagan" value={s.unmarked} tone="attention" sub="davomat yo'q" />
          <StatTile label="Xavf ostidagilar" value={s.at_risk} tone="critical" sub="ketma-ket 3+ dars kelmagan" />
          <StatTile label="Bog'lanilmaganlar" value={uncalled} tone="attention" sub="kelmagan, hali bog'lanilmagan" />
        </Cards>
      ) : null}

      <Pending q={q} what="davomat hisoboti" />
      {q.data && s ? (
        <>
          {q.data.days.length ? (
            <details className={cn(BOX, "px-4 py-3")}>
              <summary className="cursor-pointer text-[15px] font-semibold text-ms-fg">Tahlil grafiklari</summary>
              <div className="mt-3">
                <BarChart
                  title="Kelmaganlar dinamikasi"
                  sub="Har dars kuni nechta o'quvchi kelmagan va kechikkan"
                  series={[
                    { label: "Kelmadi", tone: "critical" },
                    { label: "Kechikdi", tone: "attention" },
                  ]}
                  bars={q.data.days.map((d) => ({ label: d.date.slice(8), full: dayText(d.date), values: [d.missed, d.late] }))}
                />
              </div>
            </details>
          ) : null}

          <div className={BOX}>
            <ChipBar<Chip>
              chips={[
                { id: "all", label: "Hammasi", count: base.length },
                { id: "uncalled", label: "Bog'lanilmagan", count: base.filter((r) => !marks?.has(r.id)).length },
                { id: "streak", label: "Ketma-ket 3+", count: base.filter((r) => r.streak >= 3).length },
              ]}
              value={chip}
              onChange={setChip}
              search={search}
              onSearch={setSearch}
              total={
                <>
                  Jami (o&apos;quvchilar soni): <b className="text-ms-fg">{uzNumber(new Set(rows.map((r) => r.id)).size)}</b>
                </>
              }
            />
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1100px]")}>
                <caption className="sr-only">Davomat: kelmagan o&apos;quvchilar</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>#</th>
                    <th scope="col" className={TH}>O&apos;quvchi</th>
                    <th scope="col" className={TH}>Guruh / Ustoz</th>
                    <th scope="col" className={TH}>Avvalgi dars</th>
                    <th scope="col" className={TH}>Bu oyda</th>
                    <th scope="col" className={TH}>Sabab</th>
                    <th scope="col" className={TH}>Gaplashildimi</th>
                    <th scope="col" className={cn(TH, "text-right")}>Amallar</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow colSpan={8} /> : null}
                  {paged.shown.map((r, i) => (
                    <tr key={`${r.id}-${r.group?.id ?? i}`} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{paged.offset + i + 1}</td>
                      <td className={TD}>
                        <StudentName id={r.id} name={r.name} phone={r.phone} />
                      </td>
                      <td className={TD}>
                        <GroupCell group={r.group} />
                      </td>
                      <td className={TD}>
                        {r.last ? (
                          <span className="flex flex-col items-start gap-0.5">
                            <Badge tone={STATUS_WORD[r.last.status].tone}>{STATUS_WORD[r.last.status].word}</Badge>
                            <span className="text-[12px] tabular-nums text-ms-fg-3">{dayText(r.last.date)}</span>
                          </span>
                        ) : (
                          <span className="text-ms-fg-3">—</span>
                        )}
                      </td>
                      <td className={TD}>
                        <span
                          title={`${r.missed} ta dars kelmagan${r.late ? `, ${r.late} marta kechikkan` : ""}`}
                          className={cn(
                            "inline-grid min-w-7 place-items-center rounded-[6px] px-1.5 py-0.5 text-[13px] font-semibold tabular-nums",
                            r.streak >= 3 ? "bg-ms-critical-soft text-ms-critical-fg" : "bg-ms-positive-soft text-ms-positive-fg",
                          )}
                        >
                          {r.missed}
                        </span>
                      </td>
                      <td className={cn(TD, "max-w-[14rem] truncate italic", r.reason === "Sabab yo'q" ? "text-ms-critical-fg" : "text-ms-fg")} title={r.reason}>
                        {r.reason}
                      </td>
                      <td className={TD}>
                        <FollowUpCell student={r} report="davomat" month={month} mark={marks?.get(r.id)} />
                      </td>
                      <td className={cn(TD, "text-right")}>
                        <DetailLink id={r.id} name={r.name} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager paged={paged} count={rows.length} />
          </div>
          <ExportButton disabled={rows.length === 0} onClick={() => downloadCsv(`davomat-${scope.state.from}-${scope.state.to}`, rows, columns)} />
        </>
      ) : null}
    </div>
  );
}

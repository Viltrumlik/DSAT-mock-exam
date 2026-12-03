"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { EmptyRow, StatTile, uzNumber } from "@/features/console/ui";
import { BOX, LIST_TABLE, TD, TH, TR } from "@/features/finance/FinancePanels";
import { ExportButton, isoToday } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv, type CsvColumn } from "@/features/finance/csv";
import { formatPhone } from "@/features/ops/people/format";
import { FollowUpCell } from "../FollowUpCell";
import { useAppReport, useFollowUps, type AppRow } from "../api/students";
import {
  Cards,
  ChipBar,
  DetailLink,
  GroupsCell,
  Pager,
  Pending,
  ReportTitle,
  ScopeFilters,
  StudentName,
  dateTime,
  matches,
  monthOf,
  requestOf,
  usePaged,
  useScopeFilters,
} from "./kit";

/**
 * Hisobotlar › Student app (lc-up r25): the centre's students by when they were last in the app — those who never
 * signed in first, then the longest away — so the desk can call them (BOG'LANILMAGAN is the follow-up).
 */

type Chip = "all" | "never" | "today" | "days3" | "days7" | "uncalled";

const within = (r: AppRow, days: number) => r.days_ago !== null && r.days_ago <= days;

function ago(r: AppRow): string {
  if (r.days_ago === null) return "Hech kirmagan";
  if (r.days_ago === 0) return "bugun";
  return `${uzNumber(r.days_ago)} kun oldin`;
}

export function StudentAppReport() {
  const scope = useScopeFilters();
  const q = useAppReport(requestOf(scope.state, false));
  const [month] = useState(() => monthOf(isoToday()));
  const calls = useFollowUps("app", month);
  const [chip, setChip] = useState<Chip>("all");
  const [search, setSearch] = useState("");

  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const marks = calls.data;
  const base = all.filter((r) => matches(r, search));
  const test: Record<Chip, (r: AppRow) => boolean> = {
    all: () => true,
    never: (r) => r.days_ago === null,
    today: (r) => within(r, 0),
    days3: (r) => within(r, 2),
    days7: (r) => within(r, 6),
    uncalled: (r) => !marks?.has(r.id),
  };
  const rows = base.filter(test[chip]);
  const paged = usePaged(rows);
  const s = q.data?.summary;

  const columns: CsvColumn<AppRow>[] = [
    { head: "T/R", value: (r) => rows.indexOf(r) + 1 },
    { head: "O'quvchi", value: (r) => r.name },
    { head: "Raqami", value: (r) => r.phone },
    { head: "Guruh", value: (r) => r.groups.map((g) => g.name).join(", ") },
    { head: "Oxirgi online", value: (r) => (r.last_online ? dateTime(r.last_online) : "Hech kirmagan") },
    { head: "Gaplashildimi", value: (r) => (marks?.get(r.id) ? (marks.get(r.id)!.talked ? "Ko'tardi" : "Ko'tarmadi") : "Bog'lanilmagan") },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Student app" note="O'quvchilar ilovaga oxirgi marta qachon kirgan: hech kirmaganlar birinchi" />
      <ScopeFilters label="Student app hisobotini filtrlash" scope={scope} period={false} />

      {s ? (
        <Cards label="Ilova qisqacha">
          <StatTile label="Bugun" value={s.today} sub="online o'quvchilar" tone="positive" />
          <StatTile label="So'nggi 3 kun" value={s.days3} sub="online o'quvchilar" />
          <StatTile label="So'nggi 7 kun" value={s.days7} sub="online o'quvchilar" />
          <StatTile label="Jami" value={s.ever} sub="ilovadan foydalanganlar" />
          <StatTile label="Hech kirmagan" value={s.never} sub={`${uzNumber(s.students)} o'quvchidan`} tone={s.never ? "critical" : undefined} />
        </Cards>
      ) : null}

      <Pending q={q} what="Student app ro'yxati" />
      {q.data ? (
        <>
          <div className={BOX}>
            <ChipBar<Chip>
              chips={[
                { id: "all", label: "Hammasi", count: base.length },
                { id: "never", label: "Hech kirmagan", count: base.filter(test.never).length },
                { id: "today", label: "Bugun", count: base.filter(test.today).length },
                { id: "days3", label: "So'nggi 3 kun", count: base.filter(test.days3).length },
                { id: "days7", label: "So'nggi 7 kun", count: base.filter(test.days7).length },
                { id: "uncalled", label: "Bog'lanilmagan", count: base.filter(test.uncalled).length },
              ]}
              value={chip}
              onChange={setChip}
              search={search}
              onSearch={setSearch}
              searchLabel="O'quvchi ismi yoki raqami bo'yicha"
              total={
                <>
                  Jami: <b className="text-ms-fg">{uzNumber(rows.length)}</b> ta o&apos;quvchi
                </>
              }
            />
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1000px]")}>
                <caption className="sr-only">O&apos;quvchilar ilovaga oxirgi kirishi bo&apos;yicha</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>T/R</th>
                    <th scope="col" className={TH}>O&apos;quvchi</th>
                    <th scope="col" className={TH}>Raqami</th>
                    <th scope="col" className={TH}>Oxirgi online</th>
                    <th scope="col" className={TH}>Bog&apos;lanilmagan</th>
                    <th scope="col" className={cn(TH, "text-right")}>Amallar</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow colSpan={6} /> : null}
                  {paged.shown.map((r, i) => (
                    <tr key={r.id} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{paged.offset + i + 1}</td>
                      <td className={TD}>
                        <StudentName id={r.id} name={r.name} />
                        <span className="text-[13px] text-ms-fg-3">
                          <GroupsCell groups={r.groups} />
                        </span>
                      </td>
                      <td className={cn(TD, "tabular-nums")}>{r.phone ? formatPhone(r.phone) : <span className="text-ms-fg-3">—</span>}</td>
                      <td className={TD}>
                        <span className="flex flex-col">
                          <span className={cn("tabular-nums", r.days_ago === null ? "font-medium text-ms-critical-fg" : undefined)}>
                            {r.last_online ? dateTime(r.last_online) : "Hech kirmagan"}
                          </span>
                          {r.last_online ? <span className="text-[12px] text-ms-fg-3">{ago(r)}</span> : null}
                        </span>
                      </td>
                      <td className={TD}>
                        <FollowUpCell student={r} report="app" month={month} mark={marks?.get(r.id)} />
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
          <ExportButton disabled={rows.length === 0} onClick={() => downloadCsv(`student-app-${month}`, rows, columns)} />
        </>
      ) : null}
    </div>
  );
}

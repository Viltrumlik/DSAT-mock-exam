"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, Select, StatTile, uzNumber, type BadgeTone } from "@/features/console/ui";
import { ShareBars } from "@/features/console/graphics/charts";
import { BOX, LIST_TABLE, TD, TH, TR } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv, type CsvColumn } from "@/features/finance/csv";
import { FollowUpCell } from "../FollowUpCell";
import { useLeftReport, type LeftRow, type LeftState } from "../api/students";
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
  dateTime,
  matches,
  requestOf,
  usePaged,
  useScopeFilters,
} from "./kit";

/**
 * Hisobotlar › Guruhdan chiqish sabablari (lc-up r10 "Guruhdan o'chirilgan talabalar"): every removal of a student from
 * a group in the period, from the membership history — when, the seat's state, who removed them, and why. We never
 * asked why at removal, so SABAB is what staff write here (a click on it), else a move to another group the history
 * shows, else "Sabab belgilanmagan".
 */

const STATE: Record<LeftState, { word: string; tone: BadgeTone }> = {
  active: { word: "Aktiv", tone: "info" },
  trial: { word: "Sinov", tone: "attention" },
  frozen: { word: "Muzlatilgan", tone: "frozen" },
  returned: { word: "Qaytgan", tone: "positive" },
};

type Chip = "all" | LeftState;

export function ChiqishReport() {
  const scope = useScopeFilters();
  const q = useLeftReport(requestOf(scope.state));
  const [reason, setReason] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [search, setSearch] = useState("");

  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const base = all.filter((r) => (!reason || r.reason === reason) && matches(r, search));
  const rows = base.filter((r) => chip === "all" || r.state === chip);
  const paged = usePaged(rows);
  const s = q.data?.summary;

  const columns: CsvColumn<LeftRow>[] = [
    { head: "T/R", value: (r) => rows.indexOf(r) + 1 },
    { head: "O'quvchi", value: (r) => r.name },
    { head: "Telefon", value: (r) => r.phone },
    { head: "Guruh", value: (r) => r.group.name },
    { head: "Ustoz", value: (r) => r.group.teacher },
    { head: "O'chirilgan sana", value: (r) => dateTime(r.at) },
    { head: "So'nggi holati", value: (r) => STATE[r.state].word },
    { head: "Sabab", value: (r) => r.reason },
    { head: "Kim o'chirgan", value: (r) => r.by },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Guruhdan o'chirilgan talabalar" note="O'quvchilar nega chiqib ketmoqda — sabablar bo'yicha tahlil va to'liq ro'yxat">
        <ExportButton disabled={rows.length === 0} onClick={() => downloadCsv(`guruhdan-chiqish-${scope.state.from}-${scope.state.to}`, rows, columns)} />
      </ReportTitle>
      <ScopeFilters label="Chiqish sabablarini filtrlash" scope={scope} extraActive={Boolean(reason)} onClearExtra={() => setReason("")}>
        <Select<string>
          aria-label="Sababi bo'yicha"
          placeholder="Sababi bo'yicha"
          value={reason || null}
          onChange={setReason}
          options={(q.data?.by_reason ?? []).map((r) => ({ value: r.label, label: `${r.label} (${r.count})` }))}
        />
      </ScopeFilters>

      {s ? (
        <Cards label="Chiqish qisqacha">
          <StatTile label="Jami guruhdan o'chirishlar" value={s.total} tone="attention" />
          <StatTile label="Faol talaba guruhdan o'chirilganda" value={s.active} />
          <StatTile label="Sinovdagi talaba guruhdan o'chirilganda" value={s.trial} />
          <StatTile label="Muzlatilgan talaba guruhdan o'chirilganda" value={s.frozen} tone={s.frozen ? "frozen" : undefined} />
          <StatTile
            label="Eng ko'p sabab"
            value={s.top_reason ? s.top_reason.label : "—"}
            sub={s.top_reason ? `${uzNumber(s.top_reason.count)} ta o'quvchi` : undefined}
            tone="critical"
          />
          <StatTile label="Jami (o'quvchilar soni)" value={s.students} unit="hisobda" tone="positive" />
        </Cards>
      ) : null}

      <Pending q={q} what="guruhdan chiqish ro'yxati" />
      {q.data && s ? (
        <>
          {q.data.by_reason.length ? (
            <details className={cn(BOX, "px-4 py-3")} open>
              <summary className="cursor-pointer text-[15px] font-semibold text-ms-fg">Tahlil grafiklari</summary>
              <p className="mt-1 text-[13px] text-ms-fg-3">Chiqib ketish sabablari va holat bo&apos;yicha</p>
              <div className="mt-3 max-w-2xl">
                <ShareBars top={6} restNoun={["sabab", "sabablar"]} rows={q.data.by_reason.map((r) => ({ label: r.label, value: r.count }))} format={(n) => `${uzNumber(n)} ta`} />
              </div>
            </details>
          ) : null}

          <div className={BOX}>
            <ChipBar<Chip>
              chips={[
                { id: "all", label: "Hammasi", count: base.length },
                { id: "active", label: "Aktiv", count: base.filter((r) => r.state === "active").length },
                { id: "trial", label: "Sinov", count: base.filter((r) => r.state === "trial").length },
                { id: "frozen", label: "Muzlatilgan", count: base.filter((r) => r.state === "frozen").length },
                { id: "returned", label: "Qaytgan", count: base.filter((r) => r.state === "returned").length },
              ]}
              value={chip}
              onChange={setChip}
              search={search}
              onSearch={setSearch}
              searchLabel="Qidirish — ism yoki telefon…"
              total={
                <>
                  Hisobga olingan: <b className="text-ms-fg">{uzNumber(rows.length)}</b>
                </>
              }
            />
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1100px]")}>
                <caption className="sr-only">Guruhdan o&apos;chirilgan talabalar</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>T/R</th>
                    <th scope="col" className={TH}>O&apos;quvchi</th>
                    <th scope="col" className={TH}>Guruh / Ustoz</th>
                    <th scope="col" className={TH}>O&apos;chirilgan sana</th>
                    <th scope="col" className={TH}>So&apos;nggi holati</th>
                    <th scope="col" className={TH}>Sabab</th>
                    <th scope="col" className={TH}>Kim o&apos;chirgan</th>
                    <th scope="col" className={cn(TH, "text-right")}>Amallar</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow colSpan={8} /> : null}
                  {paged.shown.map((r, i) => (
                    <tr key={r.event} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{paged.offset + i + 1}</td>
                      <td className={TD}>
                        <StudentName id={r.id} name={r.name} phone={r.phone} />
                      </td>
                      <td className={TD}>
                        <GroupCell group={r.group} />
                      </td>
                      <td className={cn(TD, "tabular-nums")}>{dateTime(r.at)}</td>
                      <td className={TD}>
                        <Badge tone={STATE[r.state].tone} dot>
                          {STATE[r.state].word}
                        </Badge>
                      </td>
                      <td className={TD}>
                        <FollowUpCell
                          student={r}
                          report="chiqish"
                          month={r.month}
                          variant="reason"
                          reason={r.reason}
                          mark={
                            r.reason_written && r.id !== null
                              ? { student: r.id, report: "chiqish", month: r.month, talked: true, note: r.reason, by: "", at: "" }
                              : undefined
                          }
                        />
                      </td>
                      <td className={cn(TD, "text-ms-fg-2")}>{r.by}</td>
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
        </>
      ) : null}
    </div>
  );
}

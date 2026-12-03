"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { EmptyRow, Select, StatTile, uzNumber } from "@/features/console/ui";
import { ShareBars } from "@/features/console/graphics/charts";
import { BOX, LIST_TABLE, TD, TH, TR } from "@/features/finance/FinancePanels";
import { ExportButton, isoToday } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv, type CsvColumn } from "@/features/finance/csv";
import { FollowUpCell } from "../FollowUpCell";
import { useFollowUps, useRiskReport, type RiskCode, type RiskRow } from "../api/students";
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
  matches,
  monthOf,
  pct,
  requestOf,
  usePaged,
  useScopeFilters,
} from "./kit";

/**
 * Hisobotlar › Xavfli o'quvchilar (lc-up r09), by the agreed rule (user 2026-12-03): a student is listed when ANY of —
 * more than 3 lessons missed in the last 30 days; this month's attendance under 75 %; the last midterm failed; a debt
 * bigger than a month's price (said, never the amount: this is a people report). XAVF SABABLARI are the rules hit.
 */

const REASON_TONE: Record<RiskCode, string> = {
  absences: "border-ms-critical-line bg-ms-critical-soft text-ms-critical-fg",
  attendance: "border-ms-attention-line bg-ms-attention-soft text-ms-attention-fg",
  midterm: "border-ms-critical-line bg-ms-critical-soft text-ms-critical-fg",
  debt: "border-ms-info-line bg-ms-info-soft text-ms-info-fg",
};
const CODE_LABEL: Record<RiskCode, string> = {
  absences: "Ko'p dars qoldirgan",
  attendance: "Davomat past",
  midterm: "Imtihondan o'tmagan",
  debt: "Bir oydan ortiq qarz",
};

type Called = "" | "yes" | "no";
type Chip = "all" | RiskCode;

export function XavfliReport() {
  const scope = useScopeFilters();
  const q = useRiskReport(requestOf(scope.state, false));
  const month = monthOf(q.data?.on ?? isoToday());
  const calls = useFollowUps("xavfli", month);
  const [called, setCalled] = useState<Called>("");
  const [chip, setChip] = useState<Chip>("all");
  const [search, setSearch] = useState("");

  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const marks = calls.data;
  const base = all.filter((r) => matches(r, search) && (called === "" || (called === "yes") === Boolean(marks?.has(r.id))));
  const rows = base.filter((r) => chip === "all" || r.reasons.some((x) => x.code === chip));
  const paged = usePaged(rows);
  const s = q.data?.summary;
  const rule = q.data?.rule;

  const columns: CsvColumn<RiskRow>[] = [
    { head: "#", value: (r) => rows.indexOf(r) + 1 },
    { head: "O'quvchi", value: (r) => r.name },
    { head: "Telefon", value: (r) => r.phone },
    { head: "Guruh / Ustoz", value: (r) => r.groups.map((g) => `${g.name} (${g.teacher})`).join(", ") },
    { head: "Xavf sabablari", value: (r) => r.reasons.map((x) => x.label).join(", ") },
    { head: "Davomat", value: (r) => (r.attendance !== null ? `${r.attendance}%` : "") },
    { head: "Oxirgi imtihon", value: (r) => (r.midterm ? `${r.midterm.title}: ${r.midterm.score ?? ""}/${r.midterm.scale}` : "") },
    { head: "Gaplashildimi", value: (r) => (marks?.get(r.id) ? (marks.get(r.id)!.talked ? "Ko'tardi" : "Ko'tarmadi") : "Bog'lanilmagan") },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle
        title="Xavfli o'quvchilar"
        note={
          rule
            ? `30 kunda ${rule.absences} tadan ko'p dars qoldirgan, bu oy davomati ${rule.attendance}% dan past, oxirgi imtihondan o'tmagan yoki bir oydan ortiq qarzi bor`
            : "Xavf signallari va dinamikasi"
        }
      />
      <ScopeFilters label="Xavfli o'quvchilarni filtrlash" scope={scope} period={false} extraActive={Boolean(called)} onClearExtra={() => setCalled("")}>
        <Select<Called>
          aria-label="Bog'lanish holati"
          placeholder="Bog'lanish holati"
          value={called || null}
          onChange={setCalled}
          options={[
            { value: "yes", label: "Bog'lanilgan" },
            { value: "no", label: "Bog'lanilmagan" },
          ]}
        />
      </ScopeFilters>

      {s ? (
        <Cards label="Xavf qisqacha">
          <StatTile label="Jami xavfli o'quvchilar" value={s.total} tone="critical" sub={`${uzNumber(s.students)} o'quvchidan`} />
          <StatTile label="Ko'p dars qoldirgan" value={s.absences} tone="critical" sub="30 kunda 3 tadan ko'p" />
          <StatTile label="Davomat past" value={s.attendance} tone="attention" sub="bu oy 75% dan past" />
          <StatTile label="Imtihondan o'tmagan" value={s.midterm} tone="critical" sub="oxirgi imtihon" />
          <StatTile label="Qarzdor" value={s.debt} tone="attention" sub="bir oydan ortiq qarz" />
          <StatTile label="Bog'lanilmagan" value={all.filter((r) => !marks?.has(r.id)).length} tone="attention" sub="xavflilardan" />
        </Cards>
      ) : null}

      <Pending q={q} what="xavfli o'quvchilar ro'yxati" />
      {q.data && s ? (
        <>
          <details className={cn(BOX, "px-4 py-3")}>
            <summary className="cursor-pointer text-[15px] font-semibold text-ms-fg">Tahlil grafiklari</summary>
            <div className="mt-3 max-w-xl">
              <ShareBars
                top={4}
                rows={(Object.keys(CODE_LABEL) as RiskCode[]).map((code) => ({ label: CODE_LABEL[code], value: s[code] }))}
                format={(n) => `${uzNumber(n)} ta`}
              />
            </div>
          </details>

          <div className={BOX}>
            <ChipBar<Chip>
              chips={[
                { id: "all", label: "Hammasi", count: base.length },
                ...(Object.keys(CODE_LABEL) as RiskCode[]).map((code) => ({
                  id: code,
                  label: CODE_LABEL[code],
                  count: base.filter((r) => r.reasons.some((x) => x.code === code)).length,
                })),
              ]}
              value={chip}
              onChange={setChip}
              search={search}
              onSearch={setSearch}
              searchLabel="Qidirish — ism yoki telefon…"
              total={
                <>
                  Xavfli: <b className="text-ms-fg">{uzNumber(rows.length)}</b> o&apos;quvchi
                </>
              }
            />
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1100px]")}>
                <caption className="sr-only">Xavfli o&apos;quvchilar</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>#</th>
                    <th scope="col" className={TH}>O&apos;quvchi</th>
                    <th scope="col" className={TH}>Guruh / Ustoz</th>
                    <th scope="col" className={TH}>Xavf sabablari</th>
                    <th scope="col" className={TH}>Davomat / Ball</th>
                    <th scope="col" className={TH}>Gaplashildimi</th>
                    <th scope="col" className={cn(TH, "text-right")}>Amallar</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow colSpan={7} /> : null}
                  {paged.shown.map((r, i) => (
                    <tr key={r.id} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{paged.offset + i + 1}</td>
                      <td className={TD}>
                        <StudentName id={r.id} name={r.name} phone={r.phone} />
                      </td>
                      <td className={TD}>
                        <GroupsCell groups={r.groups} />
                      </td>
                      <td className={TD}>
                        <span className="flex flex-col items-start gap-1">
                          {r.reasons.map((x) => (
                            <span key={x.code} data-risk={x.code} className={cn("inline-flex h-6 items-center gap-1.5 rounded-ms-badge border px-2 text-[12.5px] font-medium", REASON_TONE[x.code])}>
                              <span aria-hidden className="size-1.5 rounded-full bg-current" />
                              {x.label}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className={TD}>
                        <span className="inline-flex items-center gap-4">
                          <span className="flex flex-col items-center">
                            <b className={cn("tabular-nums", r.attendance !== null && r.attendance < 75 ? "text-ms-critical-fg" : "text-ms-fg")}>{pct(r.attendance)}</b>
                            <span className="text-[11px] uppercase tracking-wide text-ms-fg-3">Davomat</span>
                          </span>
                          <span className="flex flex-col items-center">
                            <b className={cn("tabular-nums", r.midterm?.passed === false ? "text-ms-critical-fg" : "text-ms-fg")} title={r.midterm?.title}>
                              {r.midterm && r.midterm.score !== null ? `${r.midterm.score}/${r.midterm.scale}` : "—"}
                            </b>
                            <span className="text-[11px] uppercase tracking-wide text-ms-fg-3">Ball</span>
                          </span>
                        </span>
                      </td>
                      <td className={TD}>
                        <FollowUpCell student={r} report="xavfli" month={month} mark={marks?.get(r.id)} />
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
          <ExportButton disabled={rows.length === 0} onClick={() => downloadCsv(`xavfli-oquvchilar-${q.data!.on}`, rows, columns)} />
        </>
      ) : null}
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { EmptyRow, Select, StatTile, TextInput, uzNumber } from "@/features/console/ui";
import { ShareBars } from "@/features/console/graphics/charts";
import { BOX, LIST_TABLE, TD, TH, TR } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv, type CsvColumn } from "@/features/finance/csv";
import { FollowUpCell } from "../FollowUpCell";
import { useFollowUps, useScoresReport, type ScoreRow } from "../api/students";
import {
  Cards,
  ChipBar,
  DetailLink,
  GroupsCell,
  MarkChip,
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
 * Hisobotlar › Ballar hisoboti (lc-up r07): every student of the groups in scope with the marks they got in the period —
 * homework and classwork marks, midterms, mocks and practice tests, as the person page shows them — read as lc-up's
 * 5-point marks (A'lo, Yaxshi, Qoniqarli, Past). "Ball oralig'i" and "Necha marotaba" find who got a mark that many
 * times; BOG'LANILMAGAN is the follow-up.
 */

type Band = "5" | "4" | "3" | "2";
const BAND_LABEL: Record<Band, string> = { "5": "A'lo (5)", "4": "Yaxshi (4)", "3": "Qoniqarli (3)", "2": "Past ball (1–2)" };
type Chip = "all" | "band" | "ungraded" | "uncalled";

export function BallarReport() {
  const scope = useScopeFilters();
  const q = useScoresReport(requestOf(scope.state));
  const month = monthOf(scope.state.from);
  const calls = useFollowUps("ballar", month);
  const [band, setBand] = useState<Band>("2");
  const [times, setTimes] = useState(1);
  const [chip, setChip] = useState<Chip>("band");
  const [search, setSearch] = useState("");

  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const marks = calls.data;
  const inBand = (r: ScoreRow) => (r.marks[band] ?? 0) >= times;
  const counts = {
    all: all.length,
    band: all.filter(inBand).length,
    ungraded: all.filter((r) => r.graded === 0).length,
    uncalled: all.filter((r) => !marks?.has(r.id)).length,
  };
  const rows = all.filter(
    (r) =>
      matches(r, search) &&
      (chip === "all" || (chip === "band" ? inBand(r) : chip === "ungraded" ? r.graded === 0 : !marks?.has(r.id))),
  );
  const paged = usePaged(rows);
  const s = q.data?.summary;

  const columns: CsvColumn<ScoreRow>[] = [
    { head: "T/R", value: (r) => rows.indexOf(r) + 1 },
    { head: "O'quvchi", value: (r) => r.name },
    { head: "Telefon", value: (r) => r.phone },
    { head: "Guruh / Ustoz", value: (r) => r.groups.map((g) => `${g.name} (${g.teacher})`).join(", ") },
    { head: "Oxirgi baho", value: (r) => (r.last ? `${r.last.mark} (${r.last.percent}%)` : "") },
    { head: "O'rtacha", value: (r) => (r.average !== null ? `${r.average}%` : "") },
    { head: "So'nggi baholar", value: (r) => r.recent.map((g) => g.mark).join(" ") },
    { head: "Bog'lanilganmi", value: (r) => (marks?.get(r.id) ? (marks.get(r.id)!.talked ? "Ko'tardi" : "Ko'tarmadi") : "Bog'lanilmagan") },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Ballar hisoboti" note="Ball taqsimoti va darajalar bo'yicha tahlil" />
      <ScopeFilters
        label="Ballar hisobotini filtrlash"
        scope={scope}
        extraActive={band !== "2" || times !== 1}
        onClearExtra={() => {
          setBand("2");
          setTimes(1);
        }}
      >
        <Select<Band>
          aria-label="Ball oralig'i"
          placeholder="Ball oralig'i"
          value={band}
          onChange={(b) => {
            setBand(b);
            setChip("band");
          }}
          options={(Object.keys(BAND_LABEL) as Band[]).map((b) => ({ value: b, label: BAND_LABEL[b] }))}
        />
        <TextInput
          aria-label="Necha marotaba"
          type="number"
          min={1}
          max={50}
          value={String(times)}
          onChange={(e) => setTimes(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
          prefix={<span className="text-[13px] text-ms-fg-3">Necha marta</span>}
        />
      </ScopeFilters>

      {s ? (
        <Cards label="Ballar qisqacha">
          <StatTile label="A'lo (5)" value={s.excellent} unit="o'quvchi" tone="positive" />
          <StatTile label="Yaxshi (4)" value={s.good} unit="o'quvchi" tone="info" />
          <StatTile label="Qoniqarli (3)" value={s.fair} unit="o'quvchi" tone="attention" />
          <StatTile label="Past ball (1–2)" value={s.poor} unit="o'quvchi" tone="critical" sub="e'tibor kerak" />
          <StatTile label="O'rtacha ball" value={s.average !== null ? pct(s.average) : "—"} sub="davr bo'yicha" />
          <StatTile label="Jami baholangan" value={s.graded} unit="ta o'quvchi" sub={`${uzNumber(s.students)} tadan`} />
        </Cards>
      ) : null}

      <Pending q={q} what="ballar hisoboti" />
      {q.data && s ? (
        <>
          <details className={cn(BOX, "px-4 py-3")}>
            <summary className="cursor-pointer text-[15px] font-semibold text-ms-fg">Tahlil grafiklari</summary>
            <div className="mt-3 max-w-xl">
              <ShareBars
                tone="primary"
                top={4}
                rows={[
                  { label: "A'lo (5)", value: s.excellent },
                  { label: "Yaxshi (4)", value: s.good },
                  { label: "Qoniqarli (3)", value: s.fair },
                  { label: "Past ball (1–2)", value: s.poor },
                ]}
                format={(n) => `${uzNumber(n)} ta`}
              />
            </div>
          </details>

          <div className={BOX}>
            <ChipBar<Chip>
              chips={[
                { id: "all", label: "Hammasi", count: counts.all },
                { id: "band", label: BAND_LABEL[band], count: counts.band },
                { id: "ungraded", label: "Baholanmaganlar", count: counts.ungraded },
                { id: "uncalled", label: "Bog'lanilmagan", count: counts.uncalled },
              ]}
              value={chip}
              onChange={setChip}
              search={search}
              onSearch={setSearch}
              total={
                <>
                  Jami: <b className="text-ms-fg">{uzNumber(rows.length)}</b> ta o&apos;quvchi
                </>
              }
            />
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1100px]")}>
                <caption className="sr-only">Ballar hisoboti</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>T/R</th>
                    <th scope="col" className={TH}>O&apos;quvchi</th>
                    <th scope="col" className={TH}>Guruh / Ustoz</th>
                    <th scope="col" className={TH}>Oxirgi baho</th>
                    <th scope="col" className={TH}>O&apos;rtacha</th>
                    <th scope="col" className={TH}>So&apos;nggi baholar</th>
                    <th scope="col" className={TH}>Bog&apos;lanilmagan</th>
                    <th scope="col" className={cn(TH, "text-right")}>Amallar</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow colSpan={8} /> : null}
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
                        {r.last ? <MarkChip mark={r.last.mark} percent={r.last.percent} title={`${r.last.kind}: ${r.last.title}`} /> : <span className="text-ms-fg-3">—</span>}
                      </td>
                      <td className={cn(TD, "tabular-nums")}>
                        {r.average !== null && r.average_mark !== null ? (
                          <span className="inline-flex items-center gap-1.5">
                            <MarkChip mark={r.average_mark} />
                            <span className="text-ms-fg-2">{pct(r.average)}</span>
                          </span>
                        ) : (
                          <span className="text-ms-fg-3">Baholanmagan</span>
                        )}
                      </td>
                      <td className={TD}>
                        {r.recent.length ? (
                          <span className="inline-flex flex-wrap gap-1">
                            {r.recent.map((g, k) => (
                              <MarkChip key={k} mark={g.mark} title={`${g.kind}: ${g.title} — ${g.percent}%`} />
                            ))}
                          </span>
                        ) : (
                          <span className="text-ms-fg-3">—</span>
                        )}
                      </td>
                      <td className={TD}>
                        <FollowUpCell student={r} report="ballar" month={month} mark={marks?.get(r.id)} />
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
          <ExportButton disabled={rows.length === 0} onClick={() => downloadCsv(`ballar-${scope.state.from}-${scope.state.to}`, rows, columns)} />
        </>
      ) : null}
    </div>
  );
}

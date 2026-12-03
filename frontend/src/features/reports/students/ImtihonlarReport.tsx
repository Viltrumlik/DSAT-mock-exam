"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, StatTile, Tabs, uzNumber } from "@/features/console/ui";
import { BOX, LIST_TABLE, TD, TD_R, TH, TH_R, TR, monthLabel } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv } from "@/features/finance/csv";
import { useExamsReport, type ExamRow, type ExamsReport } from "../api/students";
import { Cards, GroupCell, Pending, ReportTitle, ScopeFilters, StudentName, dayText, dec, pct, requestOf, useScopeFilters } from "./kit";

/**
 * Hisobotlar › Imtihon hisoboti (lc-up r12): the period's midterms by group — the average score, who sat it, who
 * passed, the pass rate by `midterms.stats`' one formula (the whole roster is the 100 %, a retake pass is a pass) — and
 * the mock sittings held in it with their average. "Ustozlar bo'yicha" pools the same by teacher; "Yiqilganlar" lists
 * who failed.
 */

type Tab = "groups" | "teachers" | "failed";

function when(r: ExamRow): string {
  return r.date ? dayText(r.date) : monthLabel(r.month);
}

export function ImtihonlarReport() {
  const scope = useScopeFilters();
  const q = useExamsReport(requestOf(scope.state));
  const [tab, setTab] = useState<Tab>("groups");
  const r = q.data;
  const s = r?.summary;
  const name = `imtihonlar-${scope.state.from}-${scope.state.to}`;

  const exportTab = (data: ExamsReport) => {
    if (tab === "groups") {
      downloadCsv(`${name}-guruhlar`, data.rows, [
        { head: "T/r", value: (x) => data.rows.indexOf(x) + 1 },
        { head: "Guruh", value: (x) => x.group?.name ?? "" },
        { head: "Ustoz", value: (x) => x.group?.teacher ?? "" },
        { head: "Imtihon nomi", value: (x) => x.title },
        { head: "Turi", value: (x) => (x.kind === "mock" ? "Mock" : "Imtihon") },
        { head: "Sana", value: (x) => x.date ?? x.month },
        { head: "O'rtacha ball", value: (x) => (x.average !== null ? `${x.average}/${x.scale}` : "") },
        { head: "Topshirdi", value: (x) => x.sat },
        { head: "O'tdi", value: (x) => x.passed ?? "" },
        { head: "O'tish foizi", value: (x) => x.pass_rate ?? "" },
      ]);
    } else if (tab === "teachers") {
      downloadCsv(`${name}-ustozlar`, data.teachers, [
        { head: "Ustoz", value: (t) => t.name },
        { head: "Imtihonlar", value: (t) => t.exams },
        { head: "Guruhlar", value: (t) => t.groups },
        { head: "O'quvchilar", value: (t) => t.roster },
        { head: "O'tdi", value: (t) => t.passed },
        { head: "Yiqildi", value: (t) => t.failed },
        { head: "O'rtacha %", value: (t) => t.percent ?? "" },
        { head: "O'tish foizi", value: (t) => t.pass_rate ?? "" },
      ]);
    } else {
      downloadCsv(`${name}-yiqilganlar`, data.failed, [
        { head: "O'quvchi", value: (f) => f.name },
        { head: "Guruh", value: (f) => f.group.name },
        { head: "Imtihon", value: (f) => f.title },
        { head: "Ball", value: (f) => (f.score !== null ? `${f.score}/${f.scale}` : "Kelmagan") },
      ]);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Imtihon hisoboti" note="Guruhlar, ustozlar va yiqilganlar bo'yicha imtihon natijalari" />

      {s ? (
        <Cards label="Imtihonlar qisqacha">
          <StatTile label="Imtihon olingan guruh" value={s.groups} />
          <StatTile label="Jami o'quvchilar" value={s.students} />
          <StatTile label="O'rtacha o'zlashtirish" value={pct(s.percent)} tone="attention" />
          <StatTile label="O'tganlar" value={s.passed} tone="positive" />
          <StatTile label="Yiqilganlar" value={s.failed} tone="critical" />
          <StatTile label="O'tish foizi" value={pct(s.pass_rate)} tone={s.pass_rate !== null && s.pass_rate < 50 ? "critical" : "positive"} />
        </Cards>
      ) : null}

      <Tabs<Tab>
        label="Imtihon hisoboti bo'limlari"
        idPrefix="exam-tab"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "groups", label: "Guruhlar bo'yicha" },
          { id: "teachers", label: "Ustozlar bo'yicha" },
          { id: "failed", label: "Yiqilganlar", count: r?.failed.length, tone: r?.failed.length ? "critical" : undefined },
        ]}
      />
      <ScopeFilters label="Imtihon hisobotini filtrlash" scope={scope} />

      <Pending q={q} what="imtihon hisoboti" />
      {r ? (
        <div role="tabpanel" aria-labelledby={`exam-tab-${tab}`} className="flex flex-col gap-3">
          <div className={cn(BOX, "overflow-x-auto")}>
            {tab === "groups" ? (
              <table className={cn(LIST_TABLE, "min-w-[1000px]")}>
                <caption className="sr-only">Guruhlar bo&apos;yicha imtihonlar</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>T/r</th>
                    <th scope="col" className={TH}>Nomi</th>
                    <th scope="col" className={TH}>Umumiy bal</th>
                    <th scope="col" className={TH}>Imtihon nomi</th>
                    <th scope="col" className={TH}>Sana</th>
                    <th scope="col" className={TH_R}>Topshirdi</th>
                    <th scope="col" className={TH_R}>O&apos;tdi</th>
                    <th scope="col" className={TH_R}>O&apos;tish foizi</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rows.length === 0 ? <EmptyRow colSpan={8} title="Tanlangan filtrlarga mos ma'lumot topilmadi." /> : null}
                  {r.rows.map((x, i) => (
                    <tr key={`${x.kind}-${x.group?.id ?? "x"}-${x.title}-${i}`} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{i + 1}</td>
                      <td className={TD}>
                        <GroupCell group={x.group} />
                      </td>
                      <td className={cn(TD, "tabular-nums")}>
                        {x.average !== null ? (
                          <span className="flex flex-col">
                            <b>
                              {dec(x.average)}
                              <span className="font-normal text-ms-fg-3"> / {x.scale}</span>
                            </b>
                            <span className="text-[12px] text-ms-fg-3">{pct(x.percent)}</span>
                          </span>
                        ) : (
                          <span className="text-ms-fg-3">—</span>
                        )}
                      </td>
                      <td className={TD}>
                        <span className="inline-flex items-center gap-2">
                          {x.title}
                          {x.kind === "mock" ? <Badge tone="info">Mock</Badge> : null}
                        </span>
                      </td>
                      <td className={cn(TD, "tabular-nums")}>{when(x)}</td>
                      <td className={TD_R}>{x.roster !== null ? `${uzNumber(x.sat)} / ${uzNumber(x.roster)}` : uzNumber(x.sat)}</td>
                      <td className={cn(TD_R, "text-ms-positive-fg")}>{x.passed !== null ? uzNumber(x.passed) : "—"}</td>
                      <td className={cn(TD_R, "font-semibold", x.pass_rate !== null && x.pass_rate < 50 ? "text-ms-critical-fg" : undefined)}>{pct(x.pass_rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : tab === "teachers" ? (
              <table className={cn(LIST_TABLE, "min-w-[900px]")}>
                <caption className="sr-only">Ustozlar bo&apos;yicha imtihonlar</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>T/r</th>
                    <th scope="col" className={TH}>Ustoz</th>
                    <th scope="col" className={TH_R}>Imtihonlar</th>
                    <th scope="col" className={TH_R}>Guruhlar</th>
                    <th scope="col" className={TH_R}>O&apos;quvchilar</th>
                    <th scope="col" className={TH_R}>O&apos;tdi</th>
                    <th scope="col" className={TH_R}>Yiqildi</th>
                    <th scope="col" className={TH_R}>O&apos;rtacha</th>
                    <th scope="col" className={TH_R}>O&apos;tish foizi</th>
                  </tr>
                </thead>
                <tbody>
                  {r.teachers.length === 0 ? <EmptyRow colSpan={9} /> : null}
                  {r.teachers.map((t, i) => (
                    <tr key={t.id ?? "none"} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{i + 1}</td>
                      <td className={cn(TD, "font-medium")}>{t.name}</td>
                      <td className={TD_R}>{uzNumber(t.exams)}</td>
                      <td className={TD_R}>{uzNumber(t.groups)}</td>
                      <td className={TD_R}>{uzNumber(t.roster)}</td>
                      <td className={cn(TD_R, "text-ms-positive-fg")}>{uzNumber(t.passed)}</td>
                      <td className={cn(TD_R, t.failed ? "text-ms-critical-fg" : undefined)}>{uzNumber(t.failed)}</td>
                      <td className={TD_R}>{pct(t.percent)}</td>
                      <td className={cn(TD_R, "font-semibold")}>{pct(t.pass_rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className={cn(LIST_TABLE, "min-w-[800px]")}>
                <caption className="sr-only">Imtihondan yiqilganlar</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>T/r</th>
                    <th scope="col" className={TH}>O&apos;quvchi</th>
                    <th scope="col" className={TH}>Guruh / Ustoz</th>
                    <th scope="col" className={TH}>Imtihon</th>
                    <th scope="col" className={TH_R}>Ball</th>
                  </tr>
                </thead>
                <tbody>
                  {r.failed.length === 0 ? <EmptyRow colSpan={5} /> : null}
                  {r.failed.map((f, i) => (
                    <tr key={`${f.id}-${f.title}-${f.group.id}`} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{i + 1}</td>
                      <td className={TD}>
                        <StudentName id={f.id} name={f.name} />
                      </td>
                      <td className={TD}>
                        <GroupCell group={f.group} />
                      </td>
                      <td className={TD}>{f.title}</td>
                      <td className={cn(TD_R, "text-ms-critical-fg")}>{f.score !== null ? `${f.score} / ${f.scale}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <ExportButton
            disabled={(tab === "groups" ? r.rows : tab === "teachers" ? r.teachers : r.failed).length === 0}
            onClick={() => exportTab(r)}
          />
        </div>
      ) : null}
    </div>
  );
}

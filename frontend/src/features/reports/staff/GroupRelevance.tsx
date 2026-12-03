"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Avatar, Badge, EmptyRow, SearchField, buttonClass, type BadgeTone } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { useGroupRelevance, type CourseFill, type FillState, type RelevanceRow } from "../api/staff";
import { BOX, Card, Cards, CellBar, Finding, LIST_TABLE, PercentBars, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, TeacherCell, pct, type BarTone } from "./kit";

/**
 * Hisobotlar › Guruh dolzarbligi (lc-up r21): how full each teacher's groups are now — students over the groups'
 * capacity (`max_students`), a dot per group in lc-up's colours, how many are critical — and the same by course,
 * hardest to fill first. "Batafsil" opens a teacher's groups. A group with no capacity set has no fill and is not
 * counted in a percentage.
 */

const STATE: Record<FillState, { tone: BarTone; word: string; dot: string }> = {
  toliq: { tone: "info", word: "To'lib ketgan", dot: "bg-ms-info" },
  optimal: { tone: "positive", word: "Optimal", dot: "bg-ms-positive" },
  kam: { tone: "attention", word: "Kam", dot: "bg-ms-attention" },
  kritik: { tone: "critical", word: "Kritik", dot: "bg-ms-critical" },
};
const LEGEND = [
  { tone: "positive" as const, label: "Optimal (≥ 80%)" },
  { tone: "attention" as const, label: "Kam (50–79%)" },
  { tone: "critical" as const, label: "Kritik (< 50%)" },
  { tone: "info" as const, label: "To'lib ketgan (> 100%)" },
];
const COURSE: Record<NonNullable<CourseFill["verdict"]>, { tone: BadgeTone; word: string }> = {
  oson: { tone: "positive", word: "Oson to'ladi" },
  ortacha: { tone: "attention", word: "O'rtacha" },
  qiyin: { tone: "critical", word: "Qiyin to'ladi" },
};

const toneOfState = (s: FillState | null): BarTone => (s ? STATE[s].tone : "neutral");

export function GroupRelevance() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const query = useGroupRelevance(q);
  const rows = query.data?.teachers ?? [];
  const courses = query.data?.courses ?? [];
  const s = query.data?.summary;
  const easy = courses.filter((c) => c.verdict === "oson").map((c) => c.course);
  const critical = rows.filter((r) => r.critical).map((r) => r.teacher.name);
  const exportRows = () =>
    downloadCsv("guruh-dolzarbligi", rows, [
      { head: "O'qituvchi", value: (r: RelevanceRow) => r.teacher.name },
      { head: "Kurslar", value: (r) => r.courses.join(", ") },
      { head: "Guruhlar", value: (r) => r.groups.length },
      { head: "O'quvchilar", value: (r) => r.students },
      { head: "Joylar", value: (r) => r.capacity },
      { head: "To'ldirilganlik (%)", value: (r) => r.fill },
      { head: "Kritik guruhlar", value: (r) => r.critical },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Guruh dolzarbligi" note="O'qituvchilar kesimida guruhlarning to'ldirilganligi tahlili" />
      <ReportState query={query} what="guruh dolzarbligi">
        {s ? (
          <Cards>
            <Card label="Jami o'qituvchilar" value={s.teachers} sub={`${s.groups} faol guruh`} />
            <Card label="Jami o'quvchilar" value={s.students} sub={`${s.capacity} joydan (xona sig'imi)`} />
            <Card label="O'rtacha to'ldirilganlik" value={pct(s.fill)} sub={`${s.free} bo'sh joy mavjud`} />
            <Card label="Kritik guruhlar" value={s.critical} sub={`${s.critical_teachers} o'qituvchida — chora kerak`} tone={s.critical ? "critical" : "positive"} />
          </Cards>
        ) : null}
        {rows.length ? (
          <PercentBars
            title="O'qituvchilar bo'yicha to'ldirilganlik"
            sub="Eng kam to'lganlardan boshlab"
            rows={rows.map((r) => ({ label: r.teacher.name, value: r.fill, tone: toneOfState(r.state) }))}
            legend={LEGEND}
          />
        ) : null}
        <div className={BOX}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ms-border px-4 py-3">
            <SearchField value={q} placeholder="Qidirish — o'qituvchi ismi..." onSearch={setQ} className="max-w-xs" />
            <span className="text-[14px] text-ms-fg-2">
              Jami: <b className="text-ms-fg">{rows.length}</b> ta o&apos;qituvchi
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[900px]")}>
              <thead>
                <tr>
                  <th scope="col" className={cn(TH_R, "w-0")}>#</th>
                  <th scope="col" className={TH}>O&apos;qituvchi</th>
                  <th scope="col" className={TH_R}>O&apos;quvchilar</th>
                  <th scope="col" className={TH}>To&apos;ldirilganlik</th>
                  <th scope="col" className={TH}>Guruh holati</th>
                  <th scope="col" className={cn(TH, "w-0")}>
                    <span className="sr-only">Batafsil</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={6} />
                ) : (
                  rows.map((r, i) => (
                    <Fragment key={r.teacher.id}>
                      <tr className={TR}>
                        <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                        <td className={TD}>
                          <span className="flex items-center gap-2.5">
                            <Avatar name={r.teacher.name} size="sm" />
                            <TeacherCell name={r.teacher.name} phone={`${r.courses.join(", ")} · ${r.groups.length} guruh`} />
                          </span>
                        </td>
                        <td className={TD_R}>
                          <b>{r.students}</b>
                          <span className="text-ms-fg-3">/{r.capacity}</span>
                        </td>
                        <td className={TD}>
                          <CellBar value={r.fill} tone={toneOfState(r.state)} />
                        </td>
                        <td className={TD}>
                          <span className="flex flex-col items-start gap-1">
                            <span className="flex gap-1" aria-label={r.groups.map((g) => `${g.name}: ${g.state ? STATE[g.state].word : "sig'imi yo'q"}`).join(", ")}>
                              {r.groups.map((g) => (
                                <span key={g.id} title={`${g.name}: ${pct(g.fill)}`} className={cn("size-3 rounded-[3px]", g.state ? STATE[g.state].dot : "bg-ms-surface-3")} />
                              ))}
                            </span>
                            {r.critical ? (
                              <Badge tone="critical" dot>
                                {r.critical} kritik
                              </Badge>
                            ) : null}
                          </span>
                        </td>
                        <td className={TD}>
                          <button
                            type="button"
                            aria-expanded={open === r.teacher.id}
                            onClick={() => setOpen((o) => (o === r.teacher.id ? null : r.teacher.id))}
                            className={buttonClass({ variant: "secondary", size: "sm" })}
                          >
                            Batafsil
                          </button>
                        </td>
                      </tr>
                      {open === r.teacher.id ? (
                        <tr>
                          <td colSpan={6} className="bg-ms-surface px-4 py-3">
                            <ul className="flex flex-col gap-1 text-[13.5px]" aria-label={`${r.teacher.name}: guruhlar`}>
                              {r.groups.map((g) => (
                                <li key={g.id} className="flex items-center gap-2">
                                  <span className={cn("size-2.5 rounded-full", g.state ? STATE[g.state].dot : "bg-ms-surface-3")} />
                                  <Link href={`/ops/classrooms/${g.id}`} className="font-medium text-ms-primary-text hover:underline">
                                    {g.name}
                                  </Link>
                                  <span className="tabular-nums text-ms-fg-2">
                                    {g.students}/{g.capacity || "—"} · {g.state ? `${pct(g.fill)} · ${STATE[g.state].word}` : "sig'imi kiritilmagan"}
                                  </span>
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
        {courses.length ? (
          <section className={cn(BOX, "flex flex-col gap-1 p-4")} aria-label="Kurslar bo'yicha to'ldirilganlik">
            <span className="text-[15px] font-semibold text-ms-fg">Kurslar bo&apos;yicha to&apos;ldirilganlik</span>
            <span className="mb-2 text-[13px] text-ms-fg-3">Qaysi kurslar to&apos;lishi qiyin — pastdan yuqoriga</span>
            {courses.map((c) => {
              const tone: BarTone = c.verdict === "oson" ? "positive" : c.verdict === "ortacha" ? "attention" : c.verdict === "qiyin" ? "critical" : "neutral";
              return (
                <div key={c.course} data-course className="flex flex-col gap-1.5 border-b border-ms-line py-2.5 last:border-b-0">
                  <span className="flex items-start justify-between gap-3">
                    <span className="flex flex-col">
                      <b className="text-[14px] text-ms-fg">{c.course}</b>
                      <span className="text-[12.5px] text-ms-fg-3">
                        {c.groups} guruh · {c.students}/{c.capacity} o&apos;quvchi · {c.problems} muammoli
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <b className="text-[17px] tabular-nums">{pct(c.fill)}</b>
                      {c.verdict ? (
                        <Badge tone={COURSE[c.verdict].tone} dot>
                          {COURSE[c.verdict].word}
                        </Badge>
                      ) : null}
                    </span>
                  </span>
                  <CourseBar value={c.fill} tone={tone} />
                </div>
              );
            })}
          </section>
        ) : null}
        {easy.length || critical.length ? (
          <Finding>
            {easy.length ? (
              <>
                <b>{easy.join(", ")}</b> oson to&apos;ladi — parallel guruh ochish imkoni bor.{" "}
              </>
            ) : null}
            {critical.length ? (
              <>
                Kritik guruhi bor o&apos;qituvchilar: <b>{critical.join(", ")}</b> — &quot;Batafsil&quot;da qaysi guruh ekanini ko&apos;ring.
              </>
            ) : null}
          </Finding>
        ) : null}
        <ExportButton onClick={exportRows} disabled={rows.length === 0} />
      </ReportState>
    </div>
  );
}

function CourseBar({ value, tone }: { value: number | null; tone: BarTone }) {
  const cls: Record<BarTone, string> = {
    positive: "bg-ms-positive",
    attention: "bg-ms-attention",
    critical: "bg-ms-critical",
    info: "bg-ms-info",
    neutral: "bg-ms-surface-3",
  };
  return (
    <span className="h-1.5 overflow-hidden rounded-full bg-ms-surface-2" aria-hidden>
      <span className={cn("block h-full rounded-full", cls[tone])} style={{ width: `${Math.min(100, value ?? 0)}%` }} />
    </span>
  );
}

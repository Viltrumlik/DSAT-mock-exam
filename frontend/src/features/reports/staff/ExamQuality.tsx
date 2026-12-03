"use client";

import { Fragment, useState } from "react";
import { cn } from "@/lib/cn";
import { Avatar, Badge, DateField, EmptyRow, FilterRow, SearchField, buttonClass, type BadgeTone } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton, monthBounds } from "@/features/finance/salaries/moliyaKit";
import { useExamQuality, type ExamRow, type Sitting } from "../api/staff";
import { BOX, Card, CellBar, LIST_TABLE, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, TeacherCell, VerdictBadge, moment, pct, toneOf } from "./kit";

/**
 * Hisobotlar › Imtihon baholash sifati (lc-up r22, "Imtihon sifati"): for a period, each teacher's midterm sittings —
 * their students' average score (each student's latest completed attempt, as a percentage) and whether the results
 * were released on time (within a few days of the sitting's deadline). "Batafsil" opens the sittings.
 */

const GOOD = 80;
const FAIR = 70;
const RELEASE: Record<Sitting["release"], { tone: BadgeTone; word: string }> = {
  on_time: { tone: "positive", word: "O'z vaqtida e'lon qilingan" },
  late: { tone: "attention", word: "Kech e'lon qilingan" },
  overdue: { tone: "critical", word: "E'lon qilinmagan" },
  waiting: { tone: "neutral", word: "Muddat kelmagan" },
};

export function ExamQuality() {
  const initial = monthBounds();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const query = useExamQuality(from, to, q);
  const rows = query.data?.teachers ?? [];
  const s = query.data?.summary;
  const days = query.data?.release_days ?? 3;
  const dirty = from !== initial.from || to !== initial.to || q !== "";
  const exportRows = () =>
    downloadCsv(`imtihon-baholash-sifati-${from}-${to}`, rows, [
      { head: "O'qituvchi", value: (r: ExamRow) => r.teacher.name },
      { head: "Imtihon bali (%)", value: (r) => r.score },
      { head: "Topshirganlar", value: (r) => r.sat },
      { head: "O'z vaqtida e'lon qilingan", value: (r) => `${r.released_on_time}/${r.release_judged}` },
      { head: "Holat", value: (r) => r.status ?? "" },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Imtihon sifati (o'qituvchi)" note="Midterm imtihonlari bo'yicha o'qituvchilar kesimida o'zlashtirish tahlili" />
      <FilterRow
        label="Filtrlar"
        onClear={() => {
          setFrom(initial.from);
          setTo(initial.to);
          setQ("");
        }}
        canClear={dirty}
      >
        <DateField aria-label="Sanadan" value={from} max={to} onChange={setFrom} />
        <DateField aria-label="Sanagacha" value={to} min={from} onChange={setTo} />
        <SearchField value={q} placeholder="Qidirish — o'qituvchi ismi..." onSearch={setQ} />
      </FilterRow>
      <ReportState query={query} what="imtihon sifati">
        {s ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Card label="O'rtacha imtihon bali" value={pct(s.score)} sub={`${s.teachers} o'qituvchidan`} />
            <Card label="Barqaror o'qituvchilar" value={s.stable} sub="imtihon bali ≥ 80%" tone="positive" />
            <Card label="Xavfli zona" value={s.danger} sub="imtihon bali < 70%" tone={s.danger ? "critical" : "positive"} />
          </div>
        ) : null}
        <div className={BOX}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ms-border px-4 py-3 text-[12.5px] text-ms-fg-2">
            <span className="flex flex-wrap gap-4">
              <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full bg-ms-positive" />Yaxshi (≥ 80%)</span>
              <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full bg-ms-attention" />O&apos;rtacha (70–79%)</span>
              <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full bg-ms-critical" />Zaif (&lt; 70%)</span>
            </span>
            <span className="text-[14px]">
              Jami: <b className="text-ms-fg">{rows.length}</b> ta o&apos;qituvchi
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[860px]")}>
              <thead>
                <tr>
                  <th scope="col" className={cn(TH_R, "w-0")}>#</th>
                  <th scope="col" className={TH}>O&apos;qituvchi</th>
                  <th scope="col" className={TH}>Imtihon bali</th>
                  <th scope="col" className={TH_R}>Natijalar o&apos;z vaqtida</th>
                  <th scope="col" className={TH}>Holat</th>
                  <th scope="col" className={cn(TH, "w-0")}>
                    <span className="sr-only">Batafsil</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={6} title="O'qituvchilar topilmadi" detail="Joriy filtrlar bo'yicha imtihon natijasi bor o'qituvchi yo'q" />
                ) : (
                  rows.map((r, i) => (
                    <Fragment key={r.teacher.id}>
                      <tr className={TR}>
                        <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                        <td className={TD}>
                          <span className="flex items-center gap-2.5">
                            <Avatar name={r.teacher.name} size="sm" />
                            <TeacherCell name={r.teacher.name} phone={`${r.sat} ta natija`} />
                          </span>
                        </td>
                        <td className={TD}>
                          <CellBar value={r.score} tone={toneOf(r.score, GOOD, FAIR)} />
                        </td>
                        <td className={TD_R}>
                          {r.release_judged ? (
                            <>
                              <b>{r.released_on_time}</b>
                              <span className="text-ms-fg-3">/{r.release_judged}</span>
                            </>
                          ) : (
                            <span className="text-ms-fg-3">—</span>
                          )}
                        </td>
                        <td className={TD}>
                          <VerdictBadge verdict={r.status} />
                        </td>
                        <td className={TD}>
                          <button
                            type="button"
                            aria-expanded={open === r.teacher.id}
                            onClick={() => setOpen((o) => (o === r.teacher.id ? null : r.teacher.id))}
                            className={buttonClass({ variant: "secondary", size: "sm" })}
                          >
                            Batafsil {r.sittings.length}
                          </button>
                        </td>
                      </tr>
                      {open === r.teacher.id ? (
                        <tr>
                          <td colSpan={6} className="bg-ms-surface px-4 py-3">
                            <ul className="flex flex-col gap-1.5 whitespace-normal text-[13.5px]" aria-label={`${r.teacher.name}: imtihonlar`}>
                              {r.sittings.map((x) => (
                                <li key={x.id} className="flex flex-wrap items-center gap-2">
                                  <b>{x.group}</b> · {x.midterm} · {moment(x.starts_at)} · {x.sat}/{x.roster} topshirdi · {pct(x.score)}
                                  <Badge tone={RELEASE[x.release].tone}>{RELEASE[x.release].word}</Badge>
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
        <p className="text-[13px] text-ms-fg-3">
          Natijalar imtihon muddatidan keyin {days} kun ichida e&apos;lon qilinsa — o&apos;z vaqtida hisoblanadi.
        </p>
        <ExportButton onClick={exportRows} disabled={rows.length === 0} />
      </ReportState>
    </div>
  );
}

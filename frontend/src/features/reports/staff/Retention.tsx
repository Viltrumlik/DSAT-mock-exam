"use client";

import { Fragment, useState } from "react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, FilterRow, SearchField, type BadgeTone } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { useRetention, type Person, type RetentionRow } from "../api/staff";
import { BOX, Card, Cards, LIST_TABLE, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, YearMonth, currentMonth, pct } from "./kit";

/**
 * Hisobotlar › Ushlab turish (lc-up r19, "O'qituvchilar samaradorligi"): for a month, each teacher's new students (how
 * many started paying, how many left, the conversion) beside their steady ones (how many left, how many were kept),
 * and the whole. A number opens the students behind it, as lc-up's do. lc-up's grey "+N" (trials from earlier months
 * that started paying this month) is not kept here and is left out (`backend/reports/staff.py`).
 */

type ListKey = keyof RetentionRow["students"];
const LIST_TITLE: Record<ListKey, string> = {
  new: "Yangi o'quvchilar",
  activated: "Faollashtirilgan",
  left_new: "Chiqib ketgan yangi o'quvchilar",
  left_steady: "Chiqib ketgan doimiy o'quvchilar",
};

function rateTone(value: number | null, good: number, fair: number): BadgeTone {
  if (value === null) return "neutral";
  return value >= good ? "positive" : value >= fair ? "attention" : "critical";
}

function Rate({ value, good = 90, fair = 50 }: { value: number | null; good?: number; fair?: number }) {
  if (value === null) return <span className="text-ms-fg-3">—</span>;
  return <Badge tone={rateTone(value, good, fair)}>{pct(value)}</Badge>;
}

export function Retention() {
  const [month, setMonth] = useState(currentMonth());
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ teacher: number; list: ListKey } | null>(null);
  const query = useRetention(month, q);
  const rows = query.data?.teachers ?? [];
  const s = query.data?.summary;
  const toggle = (teacher: number, list: ListKey) =>
    setOpen((o) => (o && o.teacher === teacher && o.list === list ? null : { teacher, list }));
  const Num = ({ row, list, value, tone }: { row: RetentionRow; list: ListKey; value: number; tone?: "critical" }) =>
    value ? (
      <button
        type="button"
        aria-expanded={open?.teacher === row.teacher.id && open.list === list}
        onClick={() => toggle(row.teacher.id, list)}
        className={cn("font-semibold tabular-nums underline underline-offset-2", tone === "critical" ? "text-ms-critical-fg" : "text-ms-primary-text")}
      >
        {value}
      </button>
    ) : (
      <span className="tabular-nums text-ms-fg-3">0</span>
    );
  const exportRows = () =>
    downloadCsv(`ushlab-turish-${month}`, rows, [
      { head: "O'qituvchi", value: (r: RetentionRow) => r.teacher.name },
      { head: "Guruhlar soni", value: (r) => r.groups },
      { head: "Yangi o'quvchilar", value: (r) => r.new },
      { head: "Faollashtirilgan", value: (r) => r.activated },
      { head: "Chiqib ketdi", value: (r) => r.left_new },
      { head: "Konversiya (%)", value: (r) => r.conversion },
      { head: "O'quvchilar soni", value: (r) => r.steady },
      { head: "Nechta chiqib ketdi", value: (r) => r.left_steady },
      { head: "Ushlab qolish (%)", value: (r) => r.kept },
      { head: "Umumiy retention (%)", value: (r) => r.retention },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="O'qituvchilar samaradorligi" note="Tanlangan oy bo'yicha yangi va doimiy o'quvchilar ko'rsatkichlari" />
      <FilterRow
        label="Filtrlar"
        onClear={() => {
          setMonth(currentMonth());
          setQ("");
        }}
        canClear={month !== currentMonth() || q !== ""}
      >
        <SearchField value={q} placeholder="O'qituvchi ismi bo'yicha qidirish" onSearch={setQ} />
        <YearMonth value={month} onChange={setMonth} />
      </FilterRow>
      <ReportState query={query} what="o'qituvchilar samaradorligi">
        {s ? (
          <Cards>
            <Card label="Yangi o'quvchilar" value={s.new} sub={`${s.activated} tasi faollashtirilgan`} />
            <Card label="Konversiya" value={pct(s.conversion)} sub="yangilardan to'lovga o'tgani" />
            <Card label="Doimiy o'quvchilar" value={s.steady} sub={`${s.left} ta o'quvchi chiqib ketdi`} tone={s.left ? "attention" : undefined} />
            <Card label="Umumiy retention" value={pct(s.retention)} sub={`${s.teachers} ta o'qituvchi`} />
          </Cards>
        ) : null}
        <div className={BOX}>
          <div className="flex items-start justify-between gap-3 border-b border-ms-border px-4 py-3">
            <span className="flex flex-col">
              <h2 className="text-[15px] font-semibold text-ms-fg">O&apos;qituvchilar samaradorligi</h2>
              <span className="text-[13px] text-ms-fg-3">Raqamlarni bosing — o&apos;quvchilar ro&apos;yxati ochiladi</span>
            </span>
            <span className="text-[14px] text-ms-fg-2">
              <b className="text-ms-fg">{rows.length}</b> o&apos;qituvchi
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[1100px]")}>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} className={TH}>O&apos;qituvchi</th>
                  <th scope="col" rowSpan={2} className={TH_R}>Guruhlar soni</th>
                  <th scope="colgroup" colSpan={4} className={cn(TH, "bg-ms-positive-soft text-center")}>Yangi o&apos;quvchilar</th>
                  <th scope="colgroup" colSpan={3} className={cn(TH, "bg-ms-info-soft text-center")}>Doimiy o&apos;quvchilar</th>
                  <th scope="col" rowSpan={2} className={TH_R}>Umumiy retention (%)</th>
                </tr>
                <tr>
                  <th scope="col" className={cn(TH_R, "bg-ms-positive-soft")}>Yangi o&apos;quvchilar</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-positive-soft")}>Faollashtirilgan</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-positive-soft")}>Chiqib ketdi</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-positive-soft")}>Konversiya (%)</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-info-soft")}>O&apos;quvchilar soni</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-info-soft")}>Nechta chiqib ketdi</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-info-soft")}>Ushlab qolish (%)</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={10} />
                ) : (
                  rows.map((r) => (
                    <Fragment key={r.teacher.id}>
                      <tr className={TR}>
                        <td className={cn(TD, "font-medium text-ms-primary-text")}>{r.teacher.name}</td>
                        <td className={TD_R}>{r.groups}</td>
                        <td className={TD_R}><Num row={r} list="new" value={r.new} /></td>
                        <td className={TD_R}><Num row={r} list="activated" value={r.activated} /></td>
                        <td className={TD_R}><Num row={r} list="left_new" value={r.left_new} tone="critical" /></td>
                        <td className={TD_R}><Rate value={r.conversion} good={70} fair={40} /></td>
                        <td className={TD_R}>{r.steady}</td>
                        <td className={TD_R}><Num row={r} list="left_steady" value={r.left_steady} tone="critical" /></td>
                        <td className={TD_R}><Rate value={r.kept} /></td>
                        <td className={TD_R}><Rate value={r.retention} /></td>
                      </tr>
                      {open?.teacher === r.teacher.id ? (
                        <tr>
                          <td colSpan={10} className="bg-ms-surface px-4 py-3">
                            <PeopleList title={`${r.teacher.name} · ${LIST_TITLE[open.list]}`} people={r.students[open.list]} />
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
        <ExportButton onClick={exportRows} disabled={rows.length === 0} />
      </ReportState>
    </div>
  );
}

function PeopleList({ title, people }: { title: string; people: Person[] }) {
  return (
    <div className="flex flex-col gap-1.5 whitespace-normal" aria-label={title}>
      <b className="text-[14px] text-ms-fg">{title}</b>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13.5px] text-ms-fg-2">
        {people.map((p) => (
          <li key={`${p.id}-${p.group}`}>
            {p.name} <span className="text-ms-fg-3">· {p.group}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

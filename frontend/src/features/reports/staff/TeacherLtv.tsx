"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, FilterRow, SearchField, Segmented, Select, type BadgeTone } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { formatApiErrorForToast } from "@/lib/apiError";
import { usePickReason, useTeacherLtv, type LeaveReason, type LeaveState, type Leaver, type LtvRow } from "../api/teacherLtv";
import { BOX, Card, Cards, CellBar, Finding, LIST_TABLE, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, YearMonth, currentMonth, pct, toneOf } from "./kit";

/**
 * O'qituvchi LTV (owner 2026-12-11): for a month, how many of each teacher's students they kept — in Moliya › Ish haqi
 * beside the shares, and in Hisobotlar › O'qituvchilar ("ish haqi yonida va hisobotlar bo'limida"), the same table.
 * LTV = qoldi / (jami − ustozga bog'liq emas − sababsiz). A row opens to its leavers; whoever records leaves picks the
 * reason of one lc-up brought without one. A failed midterm decides on its own (performance 80% or more: the teacher's).
 */

export const STATE_LABEL: Record<LeaveState, string> = {
  fault: "Ustozga oid",
  not_fault: "Ustozga bog'liq emas",
  none: "Sabab yo'q",
  closed: "Guruh yopildi",
};

const STATE_TONE: Record<LeaveState, BadgeTone> = { fault: "critical", not_fault: "neutral", none: "attention", closed: "neutral" };

/** "Midterm yiqildi: Month 2 (40 / 60) · 2026-02 performansi 72% < 80%". */
export function midtermLine(l: Leaver): string | null {
  const m = l.midterm;
  if (!m) return null;
  const sign = m.teacher_fault ? "≥" : "<";
  return `Midterm yiqildi: ${m.midterm} (${m.score} / ${m.pass_mark}) · ${m.month} performansi ${pct(m.performance)} ${sign} 80%`;
}

type Show = "all" | "none" | "fault";
type Sort = "name" | "worst" | "best";

const SHOW_OPTIONS = [
  { value: "all" as const, label: "Hammasi" },
  { value: "fault" as const, label: "Ustozga oid chiqqan" },
  { value: "none" as const, label: "Sabab kutilmoqda" },
];
const SORT_OPTIONS = [
  { value: "name", label: "Ism bo'yicha" },
  { value: "worst", label: "LTV: pastdan" },
  { value: "best", label: "LTV: yuqoridan" },
];

function shownRows(rows: LtvRow[], q: string, show: Show, sort: Sort): LtvRow[] {
  const needle = q.trim().toLocaleLowerCase();
  const out = rows.filter(
    (r) =>
      (!needle || r.teacher.name.toLocaleLowerCase().includes(needle)) &&
      (show === "all" || (show === "none" ? r.left.none > 0 : r.left.fault > 0)),
  );
  if (sort === "name") return out;
  // A teacher with no LTV yet (nobody counted) goes last either way.
  const key = (r: LtvRow) => (r.ltv === null ? (sort === "worst" ? Infinity : -Infinity) : r.ltv);
  return [...out].sort((a, b) => (sort === "worst" ? key(a) - key(b) : key(b) - key(a)));
}

export function TeacherLtv({ title = "O'qituvchi LTV" }: { title?: string }) {
  const [month, setMonth] = useState(currentMonth());
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<Sort>("name");
  const query = useTeacherLtv(month);
  const can = useCan();
  const canPick = can(P.manageSeats);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const all = query.data?.rows ?? [];
  const rows = shownRows(all, q, show, sort);
  const total = query.data?.total;
  const toggle = (id: number) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const withLeavers = rows.filter((r) => (r.leavers ?? []).length).map((r) => r.teacher.id as number);
  const allOpen = withLeavers.length > 0 && withLeavers.every((id) => open.has(id));
  const columns = 11;
  const waiting = total?.left.none ?? 0;

  const exportRows = () =>
    downloadCsv(`oqituvchi-ltv-${month}`, rows, [
      { head: "O'qituvchi", value: (r: LtvRow) => r.teacher.name },
      { head: "Boshida", value: (r: LtvRow) => r.at_start },
      { head: "Qo'shildi", value: (r: LtvRow) => r.joined },
      { head: "Jami", value: (r: LtvRow) => r.total },
      { head: "Chiqdi: ustozga oid", value: (r: LtvRow) => r.left.fault },
      { head: "Chiqdi: ustozga bog'liq emas", value: (r: LtvRow) => r.left.not_fault },
      { head: "Chiqdi: sabab yo'q", value: (r: LtvRow) => r.left.none },
      { head: "Guruh yopildi", value: (r: LtvRow) => r.left.closed },
      { head: "Qoldi", value: (r: LtvRow) => r.kept },
      { head: "LTV", value: (r: LtvRow) => (r.ltv === null ? "" : r.ltv) },
    ]);

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title={title} note="Oy davomida har bir o'qituvchi o'quvchilaridan qanchasini ushlab qoldi">
        <ExportButton onClick={exportRows} disabled={!rows.length} />
      </ReportTitle>
      <FilterRow
        label="Filtrlar"
        onClear={() => {
          setMonth(currentMonth());
          setQ("");
          setShow("all");
        }}
        canClear={month !== currentMonth() || q !== "" || show !== "all"}
      >
        <SearchField value={q} placeholder="O'qituvchi ismi bo'yicha qidirish" onSearch={setQ} />
        <YearMonth value={month} onChange={setMonth} />
      </FilterRow>
      <ReportState query={query} what="o'qituvchi LTV">
        {total ? (
          <Cards>
            <Card
              label="Umumiy LTV"
              value={pct(total.ltv)}
              tone={cardTone(total.ltv)}
              sub={total.ltv === null ? "hali hisoblanmadi" : `${total.kept} / ${total.counted} o'quvchi qoldi`}
            />
            <Card label="O'quvchilar" value={total.total} sub={`boshida ${total.at_start} · oy ichida +${total.joined}`} />
            <Card
              label="Ustozga oid chiqdi"
              value={total.left.fault}
              tone={total.left.fault ? "critical" : undefined}
              sub={`yana ${total.left.not_fault} tasi ustozga bog'liq emas`}
            />
            <Card
              label="Sabab kutilmoqda"
              value={waiting}
              tone={waiting ? "attention" : undefined}
              sub={waiting ? "foizga kirmayapti — sabab qo'yilsin" : "hamma chiqishning sababi bor"}
            />
          </Cards>
        ) : null}
        {waiting ? (
          <Finding>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                <b>{waiting} ta</b> chiqishga sabab qo&apos;yilmagan: ular sabab qo&apos;yilguncha LTV foiziga kirmaydi.
              </span>
              <button
                type="button"
                onClick={() => {
                  setShow("none");
                  setOpen(new Set(all.filter((r) => r.left.none > 0).map((r) => r.teacher.id as number)));
                }}
                className="font-semibold text-ms-primary-text underline underline-offset-2"
              >
                Ularni ko&apos;rsatish
              </button>
            </span>
          </Finding>
        ) : null}
        <div className={BOX}>
          <div className="flex flex-wrap items-center gap-3 border-b border-ms-border px-4 py-3">
            <span className="flex flex-col">
              <h2 className="text-[15px] font-semibold text-ms-fg">O&apos;qituvchilar</h2>
              <span className="text-[13px] text-ms-fg-3">Qatorni bosing — chiqib ketganlar va sababi ochiladi</span>
            </span>
            <span className="flex-1" />
            <Segmented label="Ko'rsatish" size="sm" options={SHOW_OPTIONS} value={show} onChange={setShow} />
            <span className="w-44 shrink-0">
              <Select aria-label="Tartib" value={sort} options={SORT_OPTIONS} onChange={(v) => setSort(v as Sort)} />
            </span>
            <button
              type="button"
              disabled={!withLeavers.length}
              onClick={() => setOpen(allOpen ? new Set() : new Set(withLeavers))}
              className="h-8 rounded-ms-ctl border border-ms-line px-3 text-[13px] font-medium text-ms-fg-2 hover:bg-ms-surface disabled:opacity-40"
            >
              {allOpen ? "Hammasini yopish" : "Hammasini ochish"}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[1040px]")}>
              <caption className="sr-only">O&apos;qituvchi LTV, {month}</caption>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} className={cn(TH_R, "w-0")}>T/R</th>
                  <th scope="col" rowSpan={2} className={TH}>O&apos;qituvchi</th>
                  <th scope="colgroup" colSpan={3} className={cn(TH, "bg-ms-info-soft text-center")}>O&apos;quvchilar</th>
                  <th scope="colgroup" colSpan={4} className={cn(TH, "bg-ms-critical-soft text-center")}>Chiqib ketdi</th>
                  <th scope="col" rowSpan={2} className={TH_R}>Qoldi</th>
                  <th scope="col" rowSpan={2} className={TH_R}>LTV</th>
                </tr>
                <tr>
                  <th scope="col" className={cn(TH_R, "bg-ms-info-soft")}>Boshida</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-info-soft")}>Qo&apos;shildi</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-info-soft")}>Jami</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-critical-soft")}>Ustozga oid</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-critical-soft")}>Bog&apos;liq emas</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-critical-soft")}>Sababsiz</th>
                  <th scope="col" className={cn(TH_R, "bg-ms-critical-soft")}>Guruh yopildi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={columns} />
                ) : (
                  rows.map((r, i) => {
                    const id = r.teacher.id as number;
                    const shown = open.has(id);
                    const leavers = r.leavers ?? [];
                    return (
                      <Fragment key={id}>
                        <tr
                          className={cn(TR, leavers.length > 0 && "cursor-pointer", shown && "bg-ms-surface")}
                          data-teacher={id}
                          onClick={(e) => {
                            // The name is a link and the chevron a button of their own.
                            if (leavers.length && !(e.target as HTMLElement).closest("a,button")) toggle(id);
                          }}
                        >
                          <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                          <td className={TD}>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-expanded={shown}
                                aria-label={`${r.teacher.name}: chiqqanlar`}
                                disabled={!leavers.length}
                                onClick={() => toggle(id)}
                                className="grid size-6 place-items-center rounded text-ms-fg-3 hover:bg-ms-surface-2 disabled:opacity-30"
                              >
                                {shown ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                              </button>
                              <Link
                                href={`/ops/staff/${id}?tab=performance`}
                                className="font-semibold text-ms-fg hover:text-ms-primary-text hover:underline"
                                title="O'qituvchi profili: oyma-oy performans va LTV"
                              >
                                {r.teacher.name}
                              </Link>
                              {r.left.none ? (
                                <Badge tone="attention">{r.left.none} sababsiz</Badge>
                              ) : null}
                            </div>
                          </td>
                          <Counts row={r} />
                          <td className={TD_R} data-testid="ltv">
                            {r.ltv === null ? <span className="text-ms-fg-3">—</span> : <CellBar value={r.ltv} tone={toneOf(r.ltv, 90, 75)} />}
                          </td>
                        </tr>
                        {shown ? <LeaverRows leavers={leavers} reasons={query.data?.reasons ?? []} canPick={canPick} /> : null}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
              {total && rows.length ? (
                <tfoot>
                  <tr className="border-t-2 border-ms-border bg-ms-surface">
                    <td className={TD} />
                    <th scope="row" className={cn(TH, "py-1 font-semibold")}>
                      Jami{rows.length < all.length ? <span className="font-normal text-ms-fg-3"> (barcha o&apos;qituvchilar)</span> : null}
                    </th>
                    <Counts row={total} bold />
                    <td className={cn(TD_R, "font-semibold")}>{pct(total.ltv)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </div>
        <HowCounted />
      </ReportState>
    </div>
  );
}

function cardTone(value: number | null): "positive" | "attention" | "critical" | undefined {
  if (value === null) return undefined;
  return value >= 90 ? "positive" : value >= 75 ? "attention" : "critical";
}

/** The rules, folded away under the table: read once, not every visit. */
function HowCounted() {
  return (
    <details className={cn(BOX, "group px-4 py-3 text-[14px] text-ms-fg-2")}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-ms-fg">
        <ChevronRight size={16} className="transition-transform group-open:rotate-90" aria-hidden />
        LTV qanday hisoblanadi?
      </summary>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-6">
        <li>
          <b>LTV</b> = qoldi / (jami − ustozga bog&apos;liq emas − sababsiz).
        </li>
        <li>
          <b>Jami</b> — oy boshida guruhlarida bo&apos;lganlar va oy ichida qo&apos;shilganlar; demo o&apos;quvchilar
          kirmaydi.
        </li>
        <li>
          Boshqa o&apos;qituvchining guruhiga o&apos;tish — chiqish; o&apos;z guruhlari orasida o&apos;tish — chiqish emas.
        </li>
        <li>
          &quot;Ustozga bog&apos;liq emas&quot; va sababsiz chiqishlar ro&apos;yxatda ko&apos;rinadi, lekin foizga kirmaydi.
        </li>
        <li>
          Midtermdan yiqilib chiqqanda: o&apos;sha oy performansi 80% va undan yuqori bo&apos;lsa — ustozga oid, past
          bo&apos;lsa — yo&apos;q.
        </li>
      </ul>
    </details>
  );
}

function Counts({ row, bold = false }: { row: LtvRow; bold?: boolean }) {
  const cell = (value: number, tone?: string) => (
    <td className={cn(TD_R, "tabular-nums", bold && "font-semibold", value ? tone : "text-ms-fg-3")}>{value}</td>
  );
  return (
    <>
      {cell(row.at_start)}
      {cell(row.joined)}
      {cell(row.total, "font-medium text-ms-fg")}
      {cell(row.left.fault, "font-semibold text-ms-critical-fg")}
      {cell(row.left.not_fault)}
      {cell(row.left.none, "font-semibold text-ms-attention-fg")}
      {cell(row.left.closed)}
      {cell(row.kept, "font-medium text-ms-fg")}
    </>
  );
}

function LeaverRows({ leavers, reasons, canPick }: { leavers: Leaver[]; reasons: LeaveReason[]; canPick: boolean }) {
  return (
    <tr className="bg-ms-surface">
      <td className={TD} />
      <td className={cn(TD, "p-0")} colSpan={10}>
        <table className={cn(LIST_TABLE, "text-[14px]")}>
          <thead>
            <tr>
              <th scope="col" className={TH}>O&apos;quvchi</th>
              <th scope="col" className={TH}>Guruh</th>
              <th scope="col" className={TH}>Chiqdi</th>
              <th scope="col" className={TH}>Holat</th>
              <th scope="col" className={TH}>Sabab</th>
            </tr>
          </thead>
          <tbody>
            {leavers.map((l) => (
              <tr key={`${l.classroom.id}-${l.student.id}-${l.left_on}`} className={TR} data-leaver={l.student.id}>
                <td className={TD}>{l.student.name}</td>
                <td className={TD}>
                  {l.classroom.name}
                  {l.moved_to ? (
                    <span className="block text-[13px] text-ms-fg-3">
                      → {l.moved_to.name} ({l.moved_to.teacher})
                    </span>
                  ) : null}
                </td>
                <td className={cn(TD, "tabular-nums")}>{l.left_on}</td>
                <td className={TD}>
                  <Badge tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Badge>
                </td>
                <td className={cn(TD, "whitespace-normal")}>
                  <ReasonCell leaver={l} reasons={reasons} canPick={canPick} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </td>
    </tr>
  );
}

function ReasonCell({ leaver, reasons, canPick }: { leaver: Leaver; reasons: LeaveReason[]; canPick: boolean }) {
  const pick = usePickReason();
  const line = midtermLine(leaver);
  if (leaver.state === "closed") return <span className="text-ms-fg-3">—</span>;
  const typed = leaver.note && leaver.note !== leaver.reason?.text ? leaver.note : "";
  return (
    <div className="flex flex-col gap-1">
      {line ? <span className="text-[13px] font-medium text-ms-fg">{line}</span> : null}
      {canPick ? (
        <select
          aria-label={`${leaver.student.name}: chiqish sababi`}
          value={leaver.reason ? String(leaver.reason.id) : ""}
          disabled={pick.isPending}
          onChange={(e) =>
            pick.mutate({
              classroom: leaver.classroom.id,
              student: leaver.student.id,
              left_on: leaver.left_on,
              reason: e.target.value ? Number(e.target.value) : null,
            })
          }
          className="h-8 max-w-[280px] rounded-ms-ctl border border-ms-line bg-ms-bg px-2 text-[14px] text-ms-fg"
        >
          <option value="">— Sabab tanlanmagan —</option>
          {reasons.map((r) => (
            <option key={r.id} value={String(r.id)}>
              {r.text} {r.teacher_fault ? "(ustozga oid)" : "(bog'liq emas)"}
            </option>
          ))}
        </select>
      ) : (
        <span>{leaver.reason?.text ?? <span className="text-ms-fg-3">—</span>}</span>
      )}
      {typed ? <span className="text-[13px] text-ms-fg-3">Yozilgan: {typed}</span> : null}
      {pick.error ? (
        <span role="alert" className="text-[13px] text-ms-critical-fg">
          {formatApiErrorForToast(pick.error)}
        </span>
      ) : null}
    </div>
  );
}

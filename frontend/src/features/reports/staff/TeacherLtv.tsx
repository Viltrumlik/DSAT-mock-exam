"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, type BadgeTone } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { formatApiErrorForToast } from "@/lib/apiError";
import { usePickReason, useTeacherLtv, type LeaveReason, type LeaveState, type Leaver, type LtvRow } from "../api/teacherLtv";
import { BOX, LIST_TABLE, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, YearMonth, currentMonth, pct } from "./kit";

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

function ltvTone(value: number | null): BadgeTone {
  if (value === null) return "neutral";
  return value >= 90 ? "positive" : value >= 75 ? "attention" : "critical";
}

/** "Midterm yiqildi: Month 2 (40 / 60) · 2026-02 performansi 72% < 80%". */
export function midtermLine(l: Leaver): string | null {
  const m = l.midterm;
  if (!m) return null;
  const sign = m.teacher_fault ? "≥" : "<";
  return `Midterm yiqildi: ${m.midterm} (${m.score} / ${m.pass_mark}) · ${m.month} performansi ${pct(m.performance)} ${sign} 80%`;
}

export function TeacherLtv({ title = "O'qituvchi LTV" }: { title?: string }) {
  const [month, setMonth] = useState(currentMonth());
  const query = useTeacherLtv(month);
  const can = useCan();
  const canPick = can(P.manageSeats);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const rows = query.data?.rows ?? [];
  const toggle = (id: number) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const columns = 11;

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
    <div className="flex flex-col gap-4">
      <ReportTitle
        title={title}
        note="Oy davomida o'qituvchi o'quvchilaridan qanchasi qoldi. LTV = qoldi / (jami − ustozga bog'liq emas − sababsiz)."
      >
        <YearMonth value={month} onChange={setMonth} />
        <ExportButton onClick={exportRows} disabled={!rows.length} />
      </ReportTitle>
      <p className="text-[14px] text-ms-fg-2">
        Jami: oy boshida guruhlarida bo&apos;lganlar va oy ichida qo&apos;shilganlar (demo hisobga kirmaydi). Boshqa
        o&apos;qituvchining guruhiga o&apos;tish — chiqish; o&apos;z guruhlari orasida o&apos;tish — chiqish emas.
        &quot;Ustozga bog&apos;liq emas&quot; va sababsizlar ko&apos;rsatiladi, lekin foizga kirmaydi. Midtermdan
        yiqilib chiqqanda o&apos;sha oy performansi 80% va undan yuqori bo&apos;lsa — ustozga oid, past bo&apos;lsa —
        yo&apos;q.
      </p>
      <ReportState query={query} what="o'qituvchi LTV">
        <div className={cn(BOX, "overflow-x-auto")}>
          <table className={cn(LIST_TABLE, "min-w-[980px]")}>
            <caption className="sr-only">O&apos;qituvchi LTV, {month}</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                <th scope="col" className={TH}>O&apos;qituvchi</th>
                <th scope="col" className={TH_R}>Boshida</th>
                <th scope="col" className={TH_R}>Qo&apos;shildi</th>
                <th scope="col" className={TH_R}>Jami</th>
                <th scope="col" className={TH_R}>Ustozga oid</th>
                <th scope="col" className={TH_R}>Bog&apos;liq emas</th>
                <th scope="col" className={TH_R}>Sababsiz</th>
                <th scope="col" className={TH_R}>Guruh yopildi</th>
                <th scope="col" className={TH_R}>Qoldi</th>
                <th scope="col" className={TH_R}>LTV</th>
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
                      <tr className={TR} data-teacher={id}>
                        <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                        <td className={TD}>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-expanded={shown}
                              aria-label={`${r.teacher.name}: chiqqanlar`}
                              disabled={!leavers.length}
                              onClick={() => toggle(id)}
                              className="grid size-6 place-items-center rounded text-ms-fg-3 hover:bg-ms-surface disabled:opacity-30"
                            >
                              {shown ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </button>
                            <span className="font-semibold text-ms-fg">{r.teacher.name}</span>
                          </div>
                        </td>
                        <Counts row={r} />
                        <td className={TD_R} data-testid="ltv">
                          {r.ltv === null ? <span className="text-ms-fg-3">—</span> : <Badge tone={ltvTone(r.ltv)}>{pct(r.ltv)}</Badge>}
                        </td>
                      </tr>
                      {shown ? <LeaverRows leavers={leavers} reasons={query.data?.reasons ?? []} canPick={canPick} /> : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
            {query.data && rows.length ? (
              <tfoot>
                <tr>
                  <td className={TD} />
                  <th scope="row" className={cn(TH, "py-1 font-semibold")}>Jami</th>
                  <Counts row={query.data.total} bold />
                  <td className={cn(TD_R, "font-semibold")}>{pct(query.data.total.ltv)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </ReportState>
    </div>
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
      {cell(row.total)}
      {cell(row.left.fault, "text-ms-critical-fg")}
      {cell(row.left.not_fault)}
      {cell(row.left.none, "text-ms-attention-fg")}
      {cell(row.left.closed)}
      {cell(row.kept)}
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

"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Pencil } from "lucide-react";
import { EmptyRow, ErrorState, Field, LoadingState, TextInput } from "@/features/console/ui";
import { cn } from "@/lib/cn";
import { StaffName } from "../adjustments/AdjustmentsPage";
import { downloadCsv } from "../csv";
import { BOX, Btn, LIST_TABLE, MonthPicker, TD, TD_R, TH, TH_R, TR, capitalized, currentMonth, monthLabel, som } from "../FinancePanels";
import { useMoliyaMeta } from "../api/salaries";
import { useSetRate, useTeacherPay, type TeacherPayRow } from "../api/teacherPay";
import { FormDialog, PageTitle } from "./moliyaKit";

/**
 * Moliya › Ish haqi › O'qituvchi ulushi (owner 2026-12-09: "o'qituvchilar 35% oladi oylikni o'zlari o'qitgan
 * o'quvchilardan … har oyda qancha berish kerakligi tizimda hisoblanishi kerak"), as lc-up's "Ish haqi ulushi" report:
 * for the month, each teacher's base (what their groups' students were charged), their percent, the share, the month's
 * bonus and jarima, and "Jami" — what to pay. A row opens to its groups. Whoever manages money sets a teacher's percent
 * from a month on ("35%dan ko'proq kamroq berish mumkin").
 */
export function TeacherShares() {
  const [month, setMonth] = useState(currentMonth);
  const report = useTeacherPay(month);
  const meta = useMoliyaMeta();
  const canManage = Boolean(meta.data?.can_manage);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<TeacherPayRow | null>(null);
  const rows = report.data?.rows ?? [];
  const key = (r: TeacherPayRow) => String(r.teacher.id ?? "none");
  const toggle = (r: TeacherPayRow) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(key(r))) next.delete(key(r));
      else next.add(key(r));
      return next;
    });
  const columns = 12;

  const exportRows = () =>
    downloadCsv(`oqituvchi-ulushi-${month}`, rows, [
      { head: "T/R", value: (r) => rows.indexOf(r) + 1 },
      { head: "O'qituvchi", value: (r) => r.teacher.name },
      { head: "Guruhlar", value: (r) => r.groups.length },
      { head: "O'quvchilar", value: (r) => r.students },
      { head: "Yechilgan", value: (r) => r.charged },
      { head: "Chegirma", value: (r) => r.discount },
      { head: "Asos", value: (r) => r.base },
      { head: "Foiz", value: (r) => r.percent ?? "" },
      { head: "Ulush", value: (r) => r.share },
      { head: "Bonus", value: (r) => r.bonus },
      { head: "Jarima", value: (r) => r.jarima },
      { head: "Jami", value: (r) => r.total },
      { head: "LTV", value: (r) => (r.ltv == null ? "" : r.ltv) },
    ]);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle title="O'qituvchilar ulushi">
        <MonthPicker value={month} onChange={setMonth} />
        <Btn onClick={exportRows} disabled={!rows.length}>
          Excelga eksport qilish
        </Btn>
      </PageTitle>
      <p className="text-[14px] text-ms-fg-2">
        Asos: o&apos;qituvchi guruhlaridagi o&apos;quvchilardan shu oy uchun yechilgan pul (qaytarilgan darslar
        ayirilgan, chegirma &quot;O&apos;qituvchi ulushiga&quot; belgisiga qarab). Ulush = asos × foiz; standart foiz{" "}
        {report.data?.default_percent ?? "35"}%. Jami = ulush + bonus − jarima. LTV — shu oy saqlab qolingan
        o&apos;quvchilar (O&apos;qituvchi LTV bo&apos;limida batafsil).
      </p>

      {report.error ? (
        <ErrorState what="o'qituvchilar ulushi" onRetry={() => void report.refetch()} />
      ) : (
        <div className={cn(BOX, "overflow-x-auto")}>
          <table className={LIST_TABLE}>
            <caption className="sr-only">O&apos;qituvchilar ulushi, {month}</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                <th scope="col" className={TH}>O&apos;qituvchi</th>
                <th scope="col" className={TH_R}>O&apos;quvchilar</th>
                <th scope="col" className={TH_R}>Yechilgan</th>
                <th scope="col" className={TH_R}>Chegirma</th>
                <th scope="col" className={TH_R}>Asos</th>
                <th scope="col" className={TH_R}>Foiz</th>
                <th scope="col" className={TH_R}>Ulush</th>
                <th scope="col" className={TH_R}>Bonus</th>
                <th scope="col" className={TH_R}>Jarima</th>
                <th scope="col" className={TH_R}>Jami</th>
                <th scope="col" className={TH_R} title="Shu oy saqlab qolingan o'quvchilar ulushi (O'qituvchi LTV bo'limi)">
                  LTV
                </th>
              </tr>
            </thead>
            <tbody>
              {report.isLoading ? (
                <tr>
                  <td colSpan={columns}>
                    <LoadingState />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <EmptyRow colSpan={columns} />
              ) : (
                rows.map((r, i) => {
                  const shown = open.has(key(r));
                  return (
                    <Fragment key={key(r)}>
                      <tr className={TR} data-teacher={r.teacher.id ?? "none"}>
                        <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                        <td className={TD}>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-expanded={shown}
                              aria-label={`${r.teacher.name}: guruhlar`}
                              disabled={!r.groups.length}
                              onClick={() => toggle(r)}
                              className="grid size-6 place-items-center rounded text-ms-fg-3 hover:bg-ms-surface disabled:opacity-30"
                            >
                              {shown ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </button>
                            {r.teacher.id ? <StaffName staff={r.teacher} /> : <span className="italic text-ms-fg-2">{r.teacher.name}</span>}
                            {r.groups.length ? <span className="text-[13px] text-ms-fg-3">· {r.groups.length} guruh</span> : null}
                          </div>
                        </td>
                        <td className={TD_R}>{r.students}</td>
                        <td className={TD_R}>{som(r.charged)}</td>
                        <td className={cn(TD_R, r.discount ? "text-ms-fg" : "text-ms-fg-3")}>{som(r.discount)}</td>
                        <td className={TD_R}>{som(r.base)}</td>
                        <td className={TD_R}>
                          {r.percent === null ? (
                            <span className="text-ms-fg-3">—</span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <span
                                className={r.custom ? "font-semibold text-ms-primary-text" : undefined}
                                title={r.percent_since ? `${capitalized(monthLabel(r.percent_since))}dan` : "Standart foiz"}
                              >
                                {r.percent}%
                              </span>
                              {canManage && r.teacher.id ? (
                                <button
                                  type="button"
                                  aria-label={`${r.teacher.name}: foizni o'zgartirish`}
                                  onClick={() => setEditing(r)}
                                  className="grid size-6 place-items-center rounded text-ms-fg-3 hover:bg-ms-surface hover:text-ms-primary-text"
                                >
                                  <Pencil size={14} />
                                </button>
                              ) : null}
                            </span>
                          )}
                        </td>
                        <td className={TD_R}>{som(r.share)}</td>
                        <td className={cn(TD_R, r.bonus ? "text-ms-positive-fg" : "text-ms-fg-3")}>{som(r.bonus)}</td>
                        <td className={cn(TD_R, r.jarima ? "text-ms-critical-fg" : "text-ms-fg-3")}>{som(r.jarima)}</td>
                        <td className={cn(TD_R, "font-semibold")}>{som(r.total)}</td>
                        <td className={TD_R} data-testid="ltv">
                          {r.ltv == null ? <span className="text-ms-fg-3">—</span> : `${r.ltv.toFixed(r.ltv % 1 ? 1 : 0)}%`}
                        </td>
                      </tr>
                      {shown
                        ? r.groups.map((g) => (
                            <tr key={`${key(r)}-${g.id ?? g.name}`} className="bg-ms-surface text-[14px]" data-group={g.id ?? "none"}>
                              <td className={TD} />
                              <td className={cn(TD, "pl-12 text-ms-fg-2")}>{g.name}</td>
                              <td className={TD_R}>{g.students}</td>
                              <td className={TD_R}>{som(g.charged)}</td>
                              <td className={cn(TD_R, g.discount ? "text-ms-fg" : "text-ms-fg-3")}>{som(g.discount)}</td>
                              <td className={TD_R}>{som(g.base)}</td>
                              <td className={TD} colSpan={6} />
                            </tr>
                          ))
                        : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
            {report.data && rows.length ? (
              <tfoot>
                <tr>
                  <td className={TD} />
                  <th scope="row" className={cn(TH, "py-1 font-semibold")}>Jami</th>
                  <td className={TD} />
                  <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.charged)}</td>
                  <td className={TD} />
                  <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.base)}</td>
                  <td className={TD} />
                  <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.share)}</td>
                  <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.bonus)}</td>
                  <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.jarima)}</td>
                  <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.total)}</td>
                  <td className={TD} />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      )}
      {editing ? <RateDialog row={editing} month={month} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/** A teacher's percent from a month on: that month and the ones after use it, earlier months keep theirs. */
function RateDialog({ row, month, onClose }: { row: TeacherPayRow; month: string; onClose: () => void }) {
  const [percent, setPercent] = useState(row.percent ?? "35");
  const [since, setSince] = useState(month);
  const save = useSetRate();
  const value = percent.trim().replace(",", ".");
  const valid = /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100;
  return (
    <FormDialog
      open
      title={`${row.teacher.name}: foiz`}
      onClose={onClose}
      canSubmit={valid}
      busy={save.isPending}
      error={save.error}
      submitLabel="Saqlash"
      onSubmit={() => save.mutate({ teacher: row.teacher.id as number, percent: value, since }, { onSuccess: onClose })}
    >
      <Field label="Foiz" help="O'qituvchi o'quvchilaridan yechilgan pulning necha foizini oladi (standart 35%).">
        <TextInput data-autofocus inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} suffix="%" />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-[14px] font-medium text-ms-fg">Qaysi oydan</span>
        <MonthPicker value={since} onChange={setSince} />
        <span className="text-[13px] text-ms-fg-3">Shu oy va keyingi oylar shu foiz bilan hisoblanadi; oldingi oylar o&apos;zgarmaydi.</span>
      </div>
    </FormDialog>
  );
}

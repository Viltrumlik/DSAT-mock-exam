"use client";

import { useId, useState } from "react";
import { Banknote, Gift, List, Percent, UserCheck } from "lucide-react";
import {
  Button,
  DateField,
  Dialog,
  EmptyRow,
  ErrorState,
  Field,
  FilterRow,
  LoadingState,
  Menu,
  MoneyInput,
  Segmented,
  Select,
  Tabs,
  TextArea,
  TotalLine,
  useTabParam,
} from "@/features/console/ui";
import { cn } from "@/lib/cn";
import { AdjustmentsList, StaffName } from "../adjustments/AdjustmentsPage";
import { TeacherShares } from "./TeacherShares";
import { TeacherLtv } from "@/features/reports/staff/TeacherLtv";
import { downloadCsv } from "../csv";
import { BOX, LIST_TABLE, MonthPicker, TD, TD_R, TH, TH_R, TR, currentMonth, day, methodLabel, som } from "../FinancePanels";
import {
  staffNameValue,
  useAddSalary,
  useMoliyaMeta,
  useSalaries,
  useSalaryReport,
  useVoidSalary,
  type MoliyaMeta,
  type SalaryFilter,
  type SalaryRow,
} from "../api/salaries";
import { AddButton, ExportButton, FormDialog, PageTitle, ReasonDialog, closedReason, isoToday, monthBounds } from "./moliyaKit";
import { pickedMethod, useOfferedMethods } from "@/features/office/methods";

/**
 * Moliya › Ish haqi (lc-up's `f06`, moliya/PLAN.md decision 1: "Hammasini olib o'tamiz"): every salary paid to staff,
 * lc-up's history included, and the new ones entered here, which leave the kassa or the account. Tabs Ish haqi and
 * Bonuslar; the title with its count, "Ish haqi hisoboti" (a month per staff member: paid, bonus, jarima) and "Ish haqi
 * qo'shish"; one filter row; "Jami"; the strip table; "Excelga eksport qilish".
 */

// "shares": O'qituvchi ulushi, each teacher's 35% (owner 2026-12-09); "ltv": how many students each kept (2026-12-11).
type Tab = "salaries" | "bonuses" | "shares" | "ltv";
const TABS: readonly Tab[] = ["salaries", "bonuses", "shares", "ltv"];

type View = "live" | "archived";

const SOURCE_LABEL: Record<string, string> = { kassa: "Kassa", hisob: "Hisob" };

function noFilter(): SalaryFilter {
  return { ...monthBounds(), staff: "", method: "", createdBy: "", archived: false };
}

export function SalariesPage() {
  const [tab, setTab] = useTabParam(TABS, "salaries");
  return (
    <div className="flex flex-col gap-5">
      <Tabs<Tab>
        label="Ish haqi bo'limlari"
        idPrefix="salary"
        value={tab}
        onChange={setTab}
        tree
        tabs={[
          { id: "salaries", label: "Ish haqi", icon: Banknote },
          { id: "bonuses", label: "Bonuslar", icon: Gift },
          { id: "shares", label: "O'qituvchi ulushi", icon: Percent },
          { id: "ltv", label: "O'qituvchi LTV", icon: UserCheck },
        ]}
      />
      <div role="tabpanel" id={`salary-${tab}-panel`} aria-labelledby={`salary-${tab}`} className="min-w-0">
        {tab === "salaries" ? (
          <SalaryList />
        ) : tab === "shares" ? (
          <TeacherShares />
        ) : tab === "ltv" ? (
          <TeacherLtv />
        ) : (
          <AdjustmentsList fixedKind="bonus" title="Bonuslar" />
        )}
      </div>
    </div>
  );
}

function SalaryList() {
  const meta = useMoliyaMeta();
  const [filter, setFilter] = useState<SalaryFilter>(noFilter);
  const list = useSalaries(filter);
  const voidIt = useVoidSalary();
  const [adding, setAdding] = useState(false);
  const [report, setReport] = useState(false);
  const [voiding, setVoiding] = useState<SalaryRow | null>(null);
  const set = (part: Partial<SalaryFilter>) => setFilter((f) => ({ ...f, ...part }));
  const fresh = noFilter();
  const touched =
    Boolean(filter.staff || filter.method || filter.createdBy || filter.archived) || filter.from !== fresh.from || filter.to !== fresh.to;

  if (meta.isLoading) return <LoadingState />;
  if (meta.error || !meta.data) return <ErrorState what="ish haqi" onRetry={() => void meta.refetch()} />;
  const m = meta.data;
  const closed = closedReason(m);
  const rows = list.data?.rows ?? [];
  const writable = !closed && !filter.archived;
  const columns = 9;
  const staffOptions = [
    ...m.staff.map((s) => ({ value: String(s.id), label: s.name })),
    // lc-up's names no staff account matched: their salaries are filtered by the name.
    ...m.salary_staff_names.map((name) => ({ value: staffNameValue(name), label: name, meta: "lc-up" })),
  ];

  const exportRows = () =>
    downloadCsv(`ish-haqi-${filter.from}-${filter.to}`, rows, [
      { head: "T/R", value: (r) => rows.indexOf(r) + 1 },
      { head: "Xodim", value: (r) => r.staff.name },
      { head: "Sana", value: (r) => r.day },
      { head: "Narx", value: (r) => r.amount },
      { head: "To'lov usuli", value: (r) => r.method },
      { head: "Qayerdan olinganligi", value: (r) => r.source_label || SOURCE_LABEL[r.source] || r.source },
      { head: "Yaratgan foydalanuvchi", value: (r) => r.created_by },
      { head: "Izoh", value: (r) => r.note },
    ]);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle title="Ish haqi ro'yhati" count={list.data?.count ?? null}>
        <button
          type="button"
          onClick={() => setReport(true)}
          className="ms-press inline-flex h-9 items-stretch overflow-hidden rounded-[6px] border border-ms-border bg-ms-card text-[15px] text-ms-fg hover:border-ms-primary"
        >
          <span className="flex items-center px-4">Ish haqi hisoboti</span>
          <span aria-hidden className="grid w-10 place-items-center bg-ms-primary text-white">
            <List size={18} strokeWidth={2} />
          </span>
        </button>
        <span className="hidden flex-1 md:block" />
        <AddButton label="Ish haqi qo'shish" closed={closed} onClick={() => setAdding(true)} />
      </PageTitle>

      <FilterRow onClear={() => setFilter(noFilter())} canClear={touched} label="Ish haqini filtrlash" shown={7}>
        <Select aria-label="Xodim" value={filter.staff || null} onChange={(v) => set({ staff: v })} placeholder="Xodim bo'yicha" options={staffOptions} />
        <DateField aria-label="Dan" value={filter.from} onChange={(v) => set({ from: v })} max={filter.to} />
        <DateField aria-label="Gacha" value={filter.to} onChange={(v) => set({ to: v })} min={filter.from} />
        <Select
          aria-label="Maosh turi"
          value={filter.method || null}
          onChange={(v) => set({ method: v })}
          placeholder="Maosh turi bo'yicha"
          options={m.methods.map((x) => ({ value: x.value, label: x.label }))}
        />
        <Select
          aria-label="Yaratgan xodim"
          value={filter.createdBy || null}
          onChange={(v) => set({ createdBy: v })}
          placeholder="Yaratgan xodim bo'yicha"
          options={m.staff.map((s) => ({ value: String(s.id), label: s.name }))}
        />
        <Select<View>
          aria-label="Holat"
          value={filter.archived ? "archived" : "live"}
          onChange={(v) => set({ archived: v === "archived" })}
          options={[
            { value: "live", label: "Amaldagilar" },
            { value: "archived", label: "Bekor qilinganlar" },
          ]}
        />
      </FilterRow>

      <TotalLine amount={list.data ? list.data.total : null} label={filter.archived ? "Bekor qilingan" : "Jami"} />

      {list.error ? (
        <ErrorState what="ish haqi ro'yxati" onRetry={() => void list.refetch()} />
      ) : (
        <div className={cn(BOX, "overflow-x-auto")}>
          <table className={cn(LIST_TABLE, "min-w-[960px]")}>
            <caption className="sr-only">
              Ish haqi, {day(filter.from)} – {day(filter.to)}
            </caption>
            <thead>
              <tr>
                <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                <th scope="col" className={TH}>Xodim</th>
                <th scope="col" className={TH}>Sana</th>
                <th scope="col" className={TH_R}>Narx</th>
                <th scope="col" className={TH}>To&apos;lov usuli</th>
                <th scope="col" className={TH}>Qayerdan olinganligi</th>
                <th scope="col" className={TH}>{filter.archived ? "Bekor qilgan" : "Yaratgan foydalanuvchi"}</th>
                <th scope="col" className={TH}>Izoh</th>
                <th scope="col" className={cn(TH, "w-0")}>
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.isLoading ? (
                <tr>
                  <td colSpan={columns}>
                    <LoadingState />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <EmptyRow colSpan={columns} />
              ) : (
                rows.map((r, i) => (
                  <tr key={r.id} className={TR}>
                    <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                    <td className={TD}>
                      <StaffName staff={r.staff} />
                    </td>
                    <td className={cn(TD, "tabular-nums")}>{day(r.day)}</td>
                    <td className={cn(TD_R, "font-semibold")}>{som(r.amount)}</td>
                    <td className={TD}>{methodLabel(r.method)}</td>
                    <td className={TD}>{r.source_label || SOURCE_LABEL[r.source] || "—"}</td>
                    <td className={cn(TD, "text-ms-fg-2")}>{(filter.archived ? r.voided_by : r.created_by) || "—"}</td>
                    <td className={cn(TD, "max-w-[20rem] truncate")} title={r.note}>
                      {r.note || <span className="text-ms-fg-3">—</span>}
                      {filter.archived && r.void_reason ? <span className="block text-[13px] text-ms-fg-3">Bekor qilindi: {r.void_reason}</span> : null}
                    </td>
                    <td className={TD}>
                      {writable ? (
                        <Menu
                          label={`Amallar: ${r.staff.name}, ${day(r.day)}`}
                          items={[{ label: "Bekor qilish", icon: "trash", danger: true, onSelect: () => setVoiding(r) }]}
                        />
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
      {list.data?.truncated ? <p className="text-[13px] text-ms-fg-3">Eng yangi 1000 tasi ko&apos;rsatilgan; jami barchasini hisoblaydi.</p> : null}
      <ExportButton onClick={exportRows} disabled={!rows.length} />

      {adding ? <SalaryDialog meta={m} onClose={() => setAdding(false)} /> : null}
      {report ? <ReportDialog onClose={() => setReport(false)} /> : null}
      <ReasonDialog
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title={voiding ? `${voiding.staff.name}ning ish haqi bekor qilinsinmi?` : "Ish haqi bekor qilinsinmi?"}
        label="Nega bekor qilinmoqda?"
        confirmLabel="Ha, bekor qilish"
        onConfirm={(reason) => voidIt.mutateAsync({ id: voiding!.id, reason })}
      >
        {voiding ? (
          <p>
            {som(voiding.amount)}, {day(voiding.day)}. Yozuv o&apos;chirilmaydi: bekor qilinganlar ro&apos;yxatiga o&apos;tadi va
            kassaga qaytadi.
          </p>
        ) : null}
      </ReasonDialog>
    </div>
  );
}

function SalaryDialog({ meta, onClose }: { meta: MoliyaMeta; onClose: () => void }) {
  const add = useAddSalary();
  const [requestId] = useState(() => crypto.randomUUID());
  const [today] = useState(isoToday);
  const [staff, setStaff] = useState<string | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<string | null>(meta.methods[0]?.value ?? null);
  // Only the methods Sozlamalar › To'lov turlari leaves on.
  const methods = useOfferedMethods(meta.methods);
  const chosen = pickedMethod(method, methods);
  const sources = meta.sources.length ? meta.sources : Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }));
  const [source, setSource] = useState("kassa");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const canSubmit = Boolean(staff && amount && amount > 0 && chosen && source && date);
  return (
    <FormDialog
      open
      title="Ish haqi qo'shish"
      onClose={onClose}
      canSubmit={canSubmit}
      busy={add.isPending}
      error={add.error}
      submitLabel="Saqlash"
      onSubmit={() =>
        add.mutate(
          { staff: Number(staff), day: date, amount: amount ?? 0, method: chosen, source, note: note.trim() || undefined, request_id: requestId },
          { onSuccess: onClose },
        )
      }
    >
      <Field label="Xodim">
        <Select value={staff} onChange={setStaff} placeholder="Xodimni tanlang" options={meta.staff.map((s) => ({ value: String(s.id), label: s.name }))} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Summa">
          <MoneyInput value={amount} onChange={setAmount} aria-label="Summa" />
        </Field>
        <Field label="Sana">
          <DateField value={date} onChange={setDate} max={today} />
        </Field>
      </div>
      <Field label="To'lov usuli">
        <Select value={chosen || null} onChange={setMethod} options={methods.map((x) => ({ value: x.value, label: x.label }))} />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-[14px] font-medium text-ms-fg">Qayerdan olinganligi</span>
        <Segmented<string> label="Qayerdan olinganligi" value={source} onChange={setSource} options={sources.map((s) => ({ value: s.value, label: s.label }))} />
      </div>
      <Field label="Izoh" optional>
        <TextArea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** "Ish haqi hisoboti": one month, per staff member — what was paid, and the bonuses and fines. */
function ReportDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const [month, setMonth] = useState(currentMonth);
  const report = useSalaryReport(month);
  const rows = report.data?.rows ?? [];
  return (
    <Dialog open onClose={onClose} labelledBy={titleId} width={720}>
      <div className="flex flex-col gap-4 overflow-y-auto px-[22px] pb-4 pt-[22px]">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id={titleId} className="text-[20px] font-bold leading-7 text-ms-fg">
            Ish haqi hisoboti
          </h2>
          <span className="flex-1" />
          <MonthPicker value={month} onChange={setMonth} />
        </div>
        {report.error ? (
          <ErrorState what="ish haqi hisoboti" onRetry={() => void report.refetch()} />
        ) : (
          <div className={cn(BOX, "overflow-x-auto")}>
            <table className={LIST_TABLE}>
              <caption className="sr-only">Ish haqi hisoboti, {month}</caption>
              <thead>
                <tr>
                  <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                  <th scope="col" className={TH}>Xodim</th>
                  <th scope="col" className={TH_R}>To&apos;langan</th>
                  <th scope="col" className={TH_R}>Bonus</th>
                  <th scope="col" className={TH_R}>Jarima</th>
                </tr>
              </thead>
              <tbody>
                {report.isLoading ? (
                  <tr>
                    <td colSpan={5}>
                      <LoadingState />
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <EmptyRow colSpan={5} />
                ) : (
                  rows.map((r, i) => (
                    <tr key={`${r.staff.id ?? ""}-${r.staff.name}`} className={TR}>
                      <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                      <td className={TD}>
                        <StaffName staff={r.staff} />
                      </td>
                      <td className={cn(TD_R, "font-semibold")}>{som(r.paid)}</td>
                      <td className={cn(TD_R, r.bonus ? "text-ms-positive-fg" : "text-ms-fg-3")}>{som(r.bonus)}</td>
                      <td className={cn(TD_R, r.jarima ? "text-ms-critical-fg" : "text-ms-fg-3")}>{som(r.jarima)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {report.data && rows.length ? (
                <tfoot>
                  <tr>
                    <td className={TD} />
                    <th scope="row" className={cn(TH, "py-1 font-semibold")}>Jami</th>
                    <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.paid)}</td>
                    <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.bonus)}</td>
                    <td className={cn(TD_R, "font-semibold")}>{som(report.data.total.jarima)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        )}
      </div>
      <div className="flex justify-end border-t border-ms-border bg-ms-surface px-5 py-3.5">
        <Button variant="ghost" onClick={onClose}>
          Yopish
        </Button>
      </div>
    </Dialog>
  );
}

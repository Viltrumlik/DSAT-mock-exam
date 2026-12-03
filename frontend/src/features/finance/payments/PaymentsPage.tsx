"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CloudUpload, List, Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  DateField,
  EmptyRow,
  ErrorState,
  FilterRow,
  LoadingState,
  Pagination,
  Select,
  TextInput,
  TotalLine,
  buttonClass,
  uzMoney,
  uzNumber,
} from "@/features/console/ui";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { monthBounds } from "../ExpensesPanel";
import { BOX, GroupTag, LIST_TABLE, TD, TH, TR, currentMonth, day, methodLabel } from "../FinancePanels";
import { downloadCsv, type CsvColumn } from "../csv";
import { useFinanceSummary } from "../financeHooks";
import { useMoliyaMeta } from "../api/kassa";
import { MAX_MONTHS, signedPayment, usePaymentsRange, type PaymentRow } from "../api/payments";
import { GatedButton } from "../kassa/KassaDialogs";
import { PaymentsReportDialog, TakePaymentFlow } from "./PaymentsDialogs";

/**
 * Moliya › To'lovlar as lc-up draws it (owner capture `f03`): "To'lovlar ro'yhati" with its count, "To'lovlar hisoboti"
 * and "To'lov qilish" on the right, one row of filters (Dan, Gacha, Ism, O'qituvchi, To'lov turi, Guruh; the kind under
 * "Filtrlar"), "Jami: … so'm / N ta / N talaba", the strips — T/R, Sana, FISH, Narx, To'lov usuli, O'qituvchilar,
 * Guruh, Xodim, Izoh — and "Excelga eksport qilish" at the bottom right.
 *
 * The list is the old "To'lovlar" tab's (lc-up's payments until the cutover, the ledger's after), filtered here in the
 * browser. A refund is shown, and counted, below zero.
 */

const PAGE_SIZES = [50, 100, 150] as const;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
export const PAYMENTS_CLOSED = "Hozircha to'lovlar lc-up'da kiritiladi.";

type Kind = "payment" | "refund";
const KIND_LABEL: Record<Kind, string> = { payment: "To'lov", refund: "Qaytarish" };

export type PaymentFilters = { from: string; to: string; name: string; teacher: string; method: string; group: string; kind: Kind | "" };

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function passesPayment(p: PaymentRow, teachers: readonly string[], f: PaymentFilters): boolean {
  if (f.method && methodLabel(p.method) !== f.method) return false;
  if (f.group && p.group !== f.group) return false;
  if (f.teacher && !teachers.includes(f.teacher)) return false;
  if (f.kind === "refund" && p.kind !== "refund") return false;
  if (f.kind === "payment" && p.kind === "refund") return false;
  const name = f.name.trim().toLowerCase();
  if (name && !(p.student || "").toLowerCase().includes(name)) return false;
  return true;
}

const dash = (text: string | undefined | null) => (text && text.trim() ? text : "—");

export function PaymentsPage() {
  const can = useCan();
  const params = useSearchParams();
  const [bounds] = useState(() => monthBounds());
  const initial = useMemo<PaymentFilters>(() => {
    const from = params?.get("from") ?? "";
    const to = params?.get("to") ?? "";
    return {
      from: ISO_DAY.test(from) ? from : bounds.from,
      to: ISO_DAY.test(to) ? to : bounds.to,
      name: "",
      teacher: "",
      method: "",
      group: "",
      kind: "",
    };
    // The address is read once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [filters, setFilters] = useState<PaymentFilters>(initial);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [reportOpen, setReportOpen] = useState(false);
  const [paying, setPaying] = useState(false);

  const list = usePaymentsRange(filters.from, filters.to);
  const meta = useMoliyaMeta();
  // The teachers of each group come with the month's totals (`view_reports`); the list itself does not carry them yet.
  const summary = useFinanceSummary(currentMonth(), can(P.viewReports));
  const groupTeachers = useMemo(() => new Map((summary.data?.by_group ?? []).map((g) => [g.group, g.teachers])), [summary.data]);
  const teachersOf = (p: PaymentRow) => p.teachers ?? groupTeachers.get(p.group) ?? [];

  const all = useMemo(
    () => [...(list.data ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id),
    [list.data],
  );
  const rows = all.filter((p) => passesPayment(p, teachersOf(p), filters));
  const methods = uniqueSorted([...(meta.data?.methods.map((m) => m.label) ?? []), ...all.map((p) => methodLabel(p.method))]).filter((m) => m !== "—");
  const groups = uniqueSorted(all.map((p) => p.group));
  const teachers = uniqueSorted(all.flatMap((p) => teachersOf(p)));
  const total = rows.reduce((s, p) => s + signedPayment(p), 0);
  const students = new Set(rows.map((p) => p.user_id ?? `n:${p.student}`)).size;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const at = Math.min(page, pages);
  const shown = rows.slice((at - 1) * pageSize, at * pageSize);

  const set = (part: Partial<PaymentFilters>) => {
    setFilters((f) => ({ ...f, ...part }));
    setPage(1);
  };
  const filtered =
    filters.from !== bounds.from || filters.to !== bounds.to || Boolean(filters.name || filters.teacher || filters.method || filters.group || filters.kind);

  const takes = can(P.takePayment);
  const payReason = !meta.data ? "Yuklanmoqda…" : meta.data.open ? null : PAYMENTS_CLOSED;

  const columns: CsvColumn<PaymentRow>[] = [
    { head: "T/R", value: (p) => rows.indexOf(p) + 1 },
    { head: "Sana", value: (p) => p.date },
    { head: "FISH", value: (p) => p.student },
    { head: "Narx", value: (p) => signedPayment(p) },
    { head: "To'lov usuli", value: (p) => methodLabel(p.method) },
    { head: "O'qituvchilar", value: (p) => teachersOf(p).join(", ") },
    { head: "Guruh", value: (p) => p.group },
    { head: "Xodim", value: (p) => p.created_by ?? "" },
    { head: "Izoh", value: (p) => p.note ?? "" },
  ];

  let body;
  if (list.tooLong) {
    body = (
      <p role="alert" className="rounded-ms-ctl border border-ms-attention-line bg-ms-attention-soft px-4 py-3 text-[14px] text-ms-fg">
        Davr {MAX_MONTHS} oydan oshmasin: Dan yoki Gacha sanasini yaqinlashtiring.
      </p>
    );
  } else if (list.isLoading) {
    body = <LoadingState />;
  } else if (list.error || !list.data) {
    body = <ErrorState what="to'lovlar ro'yxati" onRetry={() => void list.refetch()} />;
  } else {
    body = (
      <>
        <TotalLine value={`${uzMoney(total)} / ${uzNumber(rows.length)} ta / ${uzNumber(students)} talaba`} />
        <div className={cn(BOX, "overflow-x-auto")}>
          <table className={LIST_TABLE}>
            <caption className="sr-only">
              To&apos;lovlar, {day(filters.from)} – {day(filters.to)}
            </caption>
            <thead>
              <tr>
                <th scope="col" className={TH}>T/R</th>
                <th scope="col" className={TH}>Sana</th>
                <th scope="col" className={TH}>FISH</th>
                <th scope="col" className={TH}>Narx</th>
                <th scope="col" className={TH}>To&apos;lov usuli</th>
                <th scope="col" className={TH}>O&apos;qituvchilar</th>
                <th scope="col" className={TH}>Guruh</th>
                <th scope="col" className={TH}>Xodim</th>
                <th scope="col" className={TH}>Izoh</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? <EmptyRow colSpan={9} /> : null}
              {shown.map((p, i) => {
                const value = signedPayment(p);
                const names = teachersOf(p);
                return (
                  <tr key={`${p.date}-${p.id}-${i}`} className={TR}>
                    <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{(at - 1) * pageSize + i + 1}.</td>
                    <td className={cn(TD, "tabular-nums")}>{day(p.date)}</td>
                    <td className={cn(TD, "font-medium")}>
                      {p.user_id ? (
                        <Link href={`/ops/students/${p.user_id}`} prefetch={false} className="text-ms-primary-text hover:underline">
                          {dash(p.student)}
                        </Link>
                      ) : (
                        dash(p.student)
                      )}
                    </td>
                    <td
                      className={cn(TD, "tabular-nums", value < 0 && "text-ms-critical-fg")}
                      data-verdict={value < 0 ? "attention" : undefined}
                      title={p.kind === "refund" ? KIND_LABEL.refund : undefined}
                    >
                      {uzMoney(value)}
                    </td>
                    <td className={TD}>{methodLabel(p.method)}</td>
                    <td className={cn(TD, "max-w-[14rem] truncate text-ms-positive-fg")} title={names.join(", ")}>
                      {names.length ? names.join(", ") : <span className="text-ms-fg-3">—</span>}
                    </td>
                    <td className={TD}>
                      <GroupTag name={p.group} />
                    </td>
                    <td className={TD}>{dash(p.created_by)}</td>
                    <td className={cn(TD, "max-w-[16rem] truncate")} title={p.note || undefined}>
                      {p.kind === "refund" && !p.note ? KIND_LABEL.refund : dash(p.note)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > PAGE_SIZES[0] ? (
          <Pagination
            page={at}
            pages={pages}
            count={rows.length}
            pageSize={pageSize}
            pageSizes={PAGE_SIZES}
            noun={{ singular: "to'lov", plural: "to'lovlar" }}
            hrefFor={(p) => `?page=${p}`}
            onPage={setPage}
            onPageSize={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        ) : null}
        <div className="flex justify-end">
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() => downloadCsv(`tolovlar-${filters.from}-${filters.to}`, rows, columns)}
            className={buttonClass({ variant: "secondary", className: "border-ms-primary text-ms-primary-text" })}
          >
            Excelga eksport qilish
            <CloudUpload aria-hidden size={16} />
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-ms-title text-ms-fg">
          To&apos;lovlar ro&apos;yhati{" "}
          {list.data ? <span className="text-[15px] font-normal tabular-nums text-ms-fg-3">{uzNumber(rows.length)}</span> : null}
        </h1>
        <span className="flex-1" />
        <button
          type="button"
          disabled={!list.data}
          onClick={() => setReportOpen(true)}
          className={buttonClass({ variant: "secondary" })}
        >
          To&apos;lovlar hisoboti
          <List aria-hidden size={16} />
        </button>
        {takes ? (
          <GatedButton primary reason={payReason} onClick={() => setPaying(true)}>
            To&apos;lov qilish
            <Plus aria-hidden size={16} />
          </GatedButton>
        ) : null}
      </header>
      <FilterRow label="To'lovlarni filtrlash" canClear={filtered} onClear={() => set({ ...bounds, name: "", teacher: "", method: "", group: "", kind: "" })} moreActive={filters.kind ? 1 : 0}>
        <DateField aria-label="Dan" placeholder="Dan" value={filters.from} max={filters.to} onChange={(from) => set({ from })} />
        <DateField aria-label="Gacha" placeholder="Gacha" value={filters.to} min={filters.from} onChange={(to) => set({ to })} />
        <TextInput
          aria-label="Ism"
          type="search"
          placeholder="Ism orqali qidirish"
          value={filters.name}
          onChange={(e) => set({ name: e.target.value })}
          prefix={<Search aria-hidden size={15} className="text-ms-fg-3" />}
        />
        <Select<string>
          aria-label="O'qituvchi bo'yicha"
          placeholder="O'qituvchi bo'yicha"
          value={filters.teacher || null}
          onChange={(teacher) => set({ teacher })}
          options={teachers.map((t) => ({ value: t, label: t }))}
        />
        <Select<string>
          aria-label="To'lov turi"
          placeholder="To'lov turi"
          value={filters.method || null}
          onChange={(method) => set({ method })}
          options={methods.map((m) => ({ value: m, label: m }))}
        />
        <Select<string>
          aria-label="Guruhni tanlang"
          placeholder="Guruhni tanlang"
          value={filters.group || null}
          onChange={(group) => set({ group })}
          options={groups.map((g) => ({ value: g, label: g }))}
        />
        <Select<Kind>
          aria-label="To'lov holati"
          placeholder="To'lov holati"
          value={filters.kind || null}
          onChange={(kind) => set({ kind })}
          options={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
        />
      </FilterRow>
      {body}
      <PaymentsReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        rows={rows}
        from={filters.from}
        to={filters.to}
        fullReportHref={can(P.viewReports) ? "/ops/finance/kassa?tab=hisobotlar" : undefined}
      />
      {takes ? <TakePaymentFlow open={paying} onClose={() => setPaying(false)} /> : null}
    </div>
  );
}

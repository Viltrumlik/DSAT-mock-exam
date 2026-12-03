"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, DateField, EmptyRow, Field, MoneyInput, Select, TextInput, Tooltip, TotalLine, buttonClass, tashkentToday, uzNumber } from "@/features/console/ui";
import { IconAction } from "@/features/ops/detail/IconAction";
import { downloadCsv } from "../csv";
import {
  LIST_TABLE,
  LoadError,
  Loading,
  MonthPicker,
  TD,
  TD_R,
  TH,
  TH_R,
  TR,
  capitalized,
  currentMonth,
  day,
  methodLabel,
  monthLabel,
  shiftMonth,
  som,
} from "../FinancePanels";
import { SOURCES, sourceLabel, useAddFixed, useChangeFixed, useFixedExpenses, usePayFixed, type FixedRow } from "../api/fixedExpenses";
import { useExpenseMeta, type ExpenseMeta } from "../expensesApi";
import { AddButton, CARD, CLOSED_BEFORE_CUTOVER, ExportButton, FormSheet, ListHead, Refusal } from "../income/listParts";
import { pickedMethod, useOfferedMethods } from "@/features/office/methods";

/**
 * Xarajatlar › O'zgarmas xarajatlar (lc-up's second tab): the expenses that come back every month, each with whether
 * the month picked above the list is paid. "Shu oy to'landi" writes an ordinary expense for that month (it then shows
 * under O'zgaruvchi xarajatlar and in the kassa); a month is paid once, and voiding that expense opens it again. The
 * definitions may be kept before the cutover; paying waits for it.
 */

/** The month's last day ("2026-11" → "2026-11-30"). */
function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
}

/** The day a payment defaults to: today in this month, the month's last day in a past one (as the server does). */
function defaultDay(month: string, today: string): string {
  return today.startsWith(month) ? today : lastDay(month);
}

function FixedForm({ meta, row, open, onClose }: { meta: ExpenseMeta; row: FixedRow | null; open: boolean; onClose: () => void }) {
  const add = useAddFixed();
  const change = useChangeFixed();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [openedFor, setOpenedFor] = useState(open);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) {
      setName(row?.name ?? "");
      setCategory(row ? String(row.category.id) : "");
      setAmount(row?.amount ?? null);
      add.reset();
      change.reset();
    }
  }
  const options = meta.categories.filter((c) => !c.retired || String(c.id) === category).map((c) => ({ value: String(c.id), label: c.name }));
  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={row ? "O'zgarmas xarajatni tahrirlash" : "Yangi o'zgarmas xarajat qo'shish"}
      canSave={Boolean(name.trim() && category) && amount !== null && amount > 0}
      busy={add.isPending || change.isPending}
      error={add.error ?? change.error}
      onSubmit={() => {
        const body = { name: name.trim(), category: Number(category), amount: amount ?? 0 };
        if (row) change.mutate({ id: row.id, ...body }, { onSuccess: onClose });
        else add.mutate(body, { onSuccess: onClose });
      }}
    >
      <Field label="Nomi">
        <TextInput aria-label="Nomi" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Xarajat turi">
        <Select value={category || null} placeholder="Turni tanlang" onChange={setCategory} options={options} />
      </Field>
      <Field label="Narx" help="Har oy to'lanadigan summa; to'lashda o'zgartirish mumkin.">
        <MoneyInput aria-label="Narx" value={amount} onChange={setAmount} />
      </Field>
    </FormSheet>
  );
}

function PayForm({ meta, row, month, open, onClose }: { meta: ExpenseMeta; row: FixedRow | null; month: string; open: boolean; onClose: () => void }) {
  const pay = usePayFixed();
  const [today] = useState(() => tashkentToday());
  const thisMonth = today.slice(0, 7);
  const me = meta.staff.some((s) => s.id === meta.me) ? String(meta.me) : "";
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [payMonth, setPayMonth] = useState(month);
  const [date, setDate] = useState(() => defaultDay(month, today));
  const [amount, setAmount] = useState<number | null>(row?.amount ?? null);
  const [method, setMethod] = useState(meta.methods[0]?.value ?? "");
  // Only the methods Sozlamalar › To'lov turlari leaves on.
  const methods = useOfferedMethods(meta.methods);
  const chosen = pickedMethod(method, methods);
  const [source, setSource] = useState<string>("kassa");
  const [spentBy, setSpentBy] = useState(me);
  const [openedFor, setOpenedFor] = useState(open);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) {
      setRequestId(crypto.randomUUID());
      setPayMonth(month);
      setDate(defaultDay(month, today));
      setAmount(row?.amount ?? null);
      setMethod(meta.methods[0]?.value ?? "");
      setSource("kassa");
      setSpentBy(me);
      pay.reset();
    }
  }
  // This month and the eleven before it; a month still to come cannot be paid.
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(thisMonth, -i));
  const canSave = Boolean(row && payMonth && date && chosen && source) && amount !== null && amount > 0;

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={row ? `${row.name}: shu oy to'landi` : "Shu oy to'landi"}
      canSave={canSave}
      busy={pay.isPending}
      error={pay.error}
      onSubmit={() => {
        if (!row) return;
        pay.mutate(
          {
            id: row.id,
            month: payMonth,
            day: date,
            amount: amount ?? undefined,
            method: chosen,
            source,
            ...(spentBy ? { spent_by: Number(spentBy) } : {}),
            request_id: requestId,
          },
          { onSuccess: onClose },
        );
      }}
    >
      <Field label="Oy">
        <Select
          value={payMonth}
          onChange={(v) => {
            setPayMonth(v);
            setDate(defaultDay(v, today));
          }}
          options={months.map((m) => ({ value: m, label: capitalized(monthLabel(m)) }))}
        />
      </Field>
      <Field label="Sana">
        <DateField value={date} onChange={setDate} min={`${payMonth}-01`} max={payMonth === thisMonth ? today : lastDay(payMonth)} today={today} />
      </Field>
      <Field label="Narx">
        <MoneyInput aria-label="Narx" value={amount} onChange={setAmount} />
      </Field>
      <Field label="To'lov usuli">
        <Select value={chosen || null} onChange={setMethod} options={methods.map((m) => ({ value: m.value, label: m.label }))} />
      </Field>
      <Field label="Qayerdan olinganligi">
        <Select value={source} onChange={setSource} options={SOURCES.map((s) => ({ value: s.value, label: s.label }))} />
      </Field>
      <Field label="Xodim">
        <Select value={spentBy || null} placeholder="Xodimni tanlang" onChange={setSpentBy} options={meta.staff.map((s) => ({ value: String(s.id), label: s.name }))} />
      </Field>
    </FormSheet>
  );
}

function PayButton({ row, closed, onPay }: { row: FixedRow; closed: string | null; onPay: () => void }) {
  const button = (
    <button
      type="button"
      aria-disabled={closed ? true : undefined}
      aria-label={`Shu oy to'landi: ${row.name}`}
      title={closed ?? undefined}
      onClick={closed ? undefined : onPay}
      className={buttonClass({ variant: "secondary", size: "sm" })}
    >
      Shu oy to&apos;landi
    </button>
  );
  return closed ? (
    <Tooltip label={closed} wrap>
      {button}
    </Tooltip>
  ) : (
    button
  );
}

export function FixedExpensesPanel() {
  const meta = useExpenseMeta();
  const [month, setMonth] = useState(currentMonth);
  const list = useFixedExpenses(month);
  const retire = useChangeFixed();
  const [editing, setEditing] = useState<FixedRow | "new" | null>(null);
  const [paying, setPaying] = useState<FixedRow | null>(null);

  if (meta.isLoading) return <Loading />;
  if (meta.error || !meta.data) return <LoadError error={meta.error} onRetry={() => void meta.refetch()} />;
  const m = meta.data;
  const manage = m.can_manage;
  const data = list.data;
  const columns = manage ? 8 : 7;

  return (
    <section aria-label="O'zgarmas xarajatlar" className={CARD}>
      <ListHead title="O'zgarmas xarajatlar" count={data?.rows.length ?? null}>
        {manage ? <AddButton label="Yangi o'zgarmas xarajat qo'shish" onClick={() => setEditing("new")} /> : null}
      </ListHead>
      <div className="flex flex-wrap items-center gap-3">
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      {list.isLoading ? (
        <Loading />
      ) : list.error || !data ? (
        <LoadError what="Xatolik yuz berdi: o'zgarmas xarajatlar yuklanmadi." error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <TotalLine amount={data.total} />
            <p className="text-[14px] text-ms-fg-2">
              To&apos;langan: <b className="font-semibold tabular-nums text-ms-fg">{som(data.paid_total)}</b>
              {data.unpaid_count ? <> · {uzNumber(data.unpaid_count)} tasi to&apos;lanmagan</> : null}
            </p>
          </div>
          <Refusal error={retire.error} />
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[880px]")}>
              <caption className="sr-only">O&apos;zgarmas xarajatlar, {monthLabel(month)}</caption>
              <thead>
                <tr>
                  <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                  <th scope="col" className={TH}>Nomi</th>
                  <th scope="col" className={TH}>Xarajat turi</th>
                  <th scope="col" className={TH_R}>Narx</th>
                  <th scope="col" className={TH}>{capitalized(monthLabel(month, "short"))}</th>
                  <th scope="col" className={TH}>To&apos;lov usuli</th>
                  <th scope="col" className={TH}>Qayerdan olinganligi</th>
                  {manage ? (
                    <th scope="col" className={cn(TH, "w-0")}>
                      <span className="sr-only">Amallar</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 ? <EmptyRow colSpan={columns} /> : null}
                {data.rows.map((row, i) => (
                  <tr key={row.id} className={TR}>
                    <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                    <td className={cn(TD, "font-semibold", row.retired && "text-ms-fg-3")}>{row.name}</td>
                    <td className={TD}>{row.category.name}</td>
                    <td className={cn(TD_R, "font-semibold")}>{som(row.amount)}</td>
                    <td className={TD}>
                      {row.paid ? (
                        <Badge tone="positive">To&apos;langan · {day(row.paid.day)}</Badge>
                      ) : row.retired ? (
                        <Badge tone="line">Arxivlangan</Badge>
                      ) : (
                        <Badge tone="attention">To&apos;lanmagan</Badge>
                      )}
                    </td>
                    <td className={TD}>{row.paid ? methodLabel(row.paid.method) : <span className="text-ms-fg-3">—</span>}</td>
                    <td className={TD}>{row.paid ? sourceLabel(row.paid.source) : <span className="text-ms-fg-3">—</span>}</td>
                    {manage ? (
                      <td className={TD}>
                        <span className="flex items-center justify-end gap-1">
                          {!row.paid && !row.retired ? (
                            <PayButton row={row} closed={m.open ? null : CLOSED_BEFORE_CUTOVER} onPay={() => setPaying(row)} />
                          ) : null}
                          <IconAction label={`Tahrirlash: ${row.name}`} icon={Pencil} onClick={() => setEditing(row)} />
                          <IconAction
                            label={row.retired ? `Arxivdan chiqarish: ${row.name}` : `Arxivlash: ${row.name}`}
                            icon={row.retired ? ArchiveRestore : Archive}
                            reason={retire.isPending ? "Saqlanmoqda…" : null}
                            onClick={() => retire.mutate({ id: row.id, retired: !row.retired })}
                          />
                        </span>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ExportButton
            disabled={data.rows.length === 0}
            onClick={() =>
              downloadCsv(`ozgarmas-xarajatlar-${data.month}`, data.rows, [
                { head: "Nomi", value: (r) => r.name },
                { head: "Xarajat turi", value: (r) => r.category.name },
                { head: "Narx", value: (r) => r.amount },
                { head: "Holat", value: (r) => (r.paid ? `To'langan ${r.paid.day}` : r.retired ? "Arxivlangan" : "To'lanmagan") },
                { head: "To'lov usuli", value: (r) => r.paid?.method ?? "" },
                { head: "Qayerdan olinganligi", value: (r) => (r.paid ? sourceLabel(r.paid.source) : "") },
              ])
            }
          />
        </>
      )}
      {manage ? <FixedForm meta={m} row={editing && editing !== "new" ? editing : null} open={editing !== null} onClose={() => setEditing(null)} /> : null}
      {manage ? <PayForm meta={m} row={paying} month={month} open={paying !== null} onClose={() => setPaying(null)} /> : null}
    </section>
  );
}

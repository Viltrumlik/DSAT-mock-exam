"use client";

import { useState, type FormEvent } from "react";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";
import { EmptyRow, Menu, Segmented, TotalLine, buttonClass, signedAmount, uzCount, uzNumber, type MenuItem } from "@/features/console/ui";
import { sourceLabel, SOURCES } from "./api/fixedExpenses";
import { downloadCsv } from "./csv";
import { parseAmount } from "./LedgerEntryForm";
import { BOX, Btn, CONTROL, LIST_TABLE, LoadError, Loading, TD, TD_R, TEXT_BUTTON, TH, TH_R, TR, day, methodLabel, som, SOM } from "./FinancePanels";
import { AddButton, CLOSED_BEFORE_CUTOVER, ExportButton, FormSheet, ListHead, VoidDialog } from "./income/listParts";
import {
  useAddCategory,
  useAddExpense,
  useChangeCategory,
  useExpenseMeta,
  useExpenses,
  useVoidExpense,
  type ExpenseCategory,
  type ExpenseFilter,
  type ExpenseMeta,
  type ExpenseRow,
} from "./expensesApi";
import { pickedMethod, useOfferedMethods } from "@/features/office/methods";

/**
 * The centre's expenses, lc-up's "O'zgaruvchi xarajatlar" (owner 22 Nov 2026: expenses leave lc-up too; part 3,
 * 2 Dec 2026: lc-up's anatomy). The title with its count and "Yangi xarajat qo'shish"; filters who spent it, the
 * category, where the money came from (kassa or hisob), from–to; the total ("Jami"); the strip table in lc-up's column
 * order; "Excelga eksport qilish". A voided expense leaves the total and waits in the Archive with who voided it and
 * why — nothing is ever deleted.
 *
 * Entering, voiding and the category list are the owner's and the accountant's (`manage_expenses`); anyone who sees the
 * money reads them. Until the cutover lc-up keeps the expenses, so the form waits; the category list may be prepared.
 * On /ops/finance/xarajatlar the categories are their own tab, so `showCategories` is off there.
 */

type View = "current" | "archive";

const LABEL = "flex flex-col gap-1 text-[12px] text-ms-fg-3";

function iso(date: Date): string {
  const part = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`;
}

export function monthBounds(now: Date = new Date()): { from: string; to: string } {
  return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
}

function Refusal({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-[13px] text-ms-critical-fg">
      {formatApiErrorForToast(error)}
    </p>
  );
}

function ExpenseForm({ meta, open, onClose }: { meta: ExpenseMeta; open: boolean; onClose: () => void }) {
  const add = useAddExpense();
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [today] = useState(() => iso(new Date()));
  const active = meta.categories.filter((c) => !c.retired);
  const me = meta.staff.some((s) => s.id === meta.me) ? String(meta.me) : "";
  const [raw, setRaw] = useState("");
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState(meta.methods[0]?.value ?? "");
  // Only the methods Sozlamalar › To'lov turlari leaves on.
  const methods = useOfferedMethods(meta.methods);
  const chosen = pickedMethod(method, methods);
  const [source, setSource] = useState<string>("kassa");
  const [spentBy, setSpentBy] = useState(me);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [openedFor, setOpenedFor] = useState(open);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) {
      // A fresh form is a fresh request: a second expense is never taken for the first one sent again.
      setRequestId(crypto.randomUUID());
      setRaw("");
      setCategory("");
      setMethod(meta.methods[0]?.value ?? "");
      setSource("kassa");
      setSpentBy(me);
      setDate(today);
      setReason("");
      add.reset();
    }
  }
  const amount = parseAmount(raw);
  const canSave = amount !== null && Boolean(category && chosen && source && spentBy && date && reason.trim());

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title="Yangi xarajat qo'shish"
      canSave={canSave}
      busy={add.isPending}
      error={add.error}
      onSubmit={() => {
        if (amount === null) return;
        add.mutate(
          { day: date, amount, category: Number(category), method: chosen, source, spent_by: Number(spentBy), reason: reason.trim(), request_id: requestId },
          { onSuccess: onClose },
        );
      }}
    >
      <label className={LABEL}>
        Sabab
        <input aria-label="Sabab" maxLength={300} className={CONTROL} value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <label className={LABEL}>
        Xarajat turi
        <select aria-label="Xarajat turi" className={CONTROL} value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Turni tanlang</option>
          {active.map((c) => (
            <option key={c.id} value={String(c.id)}>{c.name}</option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Sana
        <input aria-label="Sana" type="date" max={today} className={CONTROL} value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className={LABEL}>
        Narx, {SOM}
        <input
          aria-label="Narx"
          inputMode="numeric"
          autoComplete="off"
          className={cn(CONTROL, "tabular-nums")}
          value={raw}
          onChange={(event) => setRaw(event.target.value)}
        />
      </label>
      <label className={LABEL}>
        Xodim
        <select aria-label="Xodim" className={CONTROL} value={spentBy} onChange={(event) => setSpentBy(event.target.value)}>
          <option value="">Xodimni tanlang</option>
          {meta.staff.map((s) => (
            <option key={s.id} value={String(s.id)}>{s.name}</option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        To&apos;lov usuli
        <select aria-label="To'lov usuli" className={CONTROL} value={chosen} onChange={(event) => setMethod(event.target.value)}>
          {methods.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Qayerdan olinganligi
        <select aria-label="Qayerdan olinganligi" className={CONTROL} value={source} onChange={(event) => setSource(event.target.value)}>
          {SOURCES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </label>
    </FormSheet>
  );
}

function CategoryRow({ category }: { category: ExpenseCategory }) {
  const change = useChangeCategory();
  const [name, setName] = useState<string | null>(null);

  function rename(event: FormEvent) {
    event.preventDefault();
    if (name?.trim()) change.mutate({ id: category.id, name: name.trim() }, { onSuccess: () => setName(null) });
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
      {name === null ? (
        <span className={cn("min-w-[10rem] font-medium", category.retired && "text-ms-fg-3 line-through")}>{category.name}</span>
      ) : (
        <form onSubmit={rename} className="flex flex-wrap items-center gap-1">
          <input aria-label={`Yangi nom: ${category.name}`} maxLength={80} className={CONTROL} value={name} onChange={(e) => setName(e.target.value)} />
          <Btn primary type="submit" disabled={!name.trim() || change.isPending}>Saqlash</Btn>
          <Btn onClick={() => setName(null)}>Bekor qilish</Btn>
        </form>
      )}
      <span className="text-[13px] tabular-nums text-ms-fg-3">{uzCount(category.used, "xarajat")}</span>
      <span className="flex-1" />
      {name === null ? (
        <button type="button" className={TEXT_BUTTON} onClick={() => setName(category.name)}>Nomini o&apos;zgartirish</button>
      ) : null}
      <button
        type="button"
        className={TEXT_BUTTON}
        disabled={change.isPending}
        onClick={() => change.mutate({ id: category.id, retired: !category.retired })}
      >
        {category.retired ? "Arxivdan chiqarish" : "Arxivlash"}
      </button>
      <Refusal error={change.error} />
    </li>
  );
}

function CategoriesEditor({ meta, onClose }: { meta: ExpenseMeta; onClose: () => void }) {
  const add = useAddCategory();
  const [name, setName] = useState("");

  function save(event: FormEvent) {
    event.preventDefault();
    if (name.trim()) add.mutate(name.trim(), { onSuccess: () => setName("") });
  }

  return (
    <section aria-label="Xarajat turlari" className={BOX}>
      <div className="flex items-center gap-3 border-b border-ms-border px-4 py-3">
        <h2 className="text-[15px] font-semibold text-ms-fg">Xarajat turlari</h2>
        <span className="text-[13px] text-ms-fg-3">Arxivlangan tur eski xarajatlarini saqlaydi, yangi xarajatga taklif qilinmaydi.</span>
        <span className="flex-1" />
        <Btn onClick={onClose}>Tayyor</Btn>
      </div>
      <ul className="divide-y divide-ms-line">
        {meta.categories.map((c) => (
          <CategoryRow key={c.id} category={c} />
        ))}
      </ul>
      <form onSubmit={save} className="flex flex-wrap items-center gap-1 border-t border-ms-border px-4 py-3">
        <input aria-label="Yangi tur" placeholder="Yangi tur" maxLength={80} className={CONTROL} value={name} onChange={(e) => setName(e.target.value)} />
        <Btn primary type="submit" disabled={!name.trim() || add.isPending}>Tur qo&apos;shish</Btn>
        <Refusal error={add.error} />
      </form>
    </section>
  );
}

export function ExpensesPanel({ showCategories = true }: { showCategories?: boolean } = {}) {
  const meta = useExpenseMeta();
  const [bounds] = useState(() => monthBounds());
  const fresh: ExpenseFilter = { ...bounds, category: "", spentBy: "", source: "", archived: false };
  const [filter, setFilter] = useState<ExpenseFilter>(fresh);
  const list = useExpenses(filter);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [voiding, setVoiding] = useState<ExpenseRow | null>(null);
  const voidIt = useVoidExpense();
  const set = (part: Partial<ExpenseFilter>) => setFilter((f) => ({ ...f, ...part }));
  const view: View = filter.archived ? "archive" : "current";

  if (meta.isLoading) return <Loading />;
  if (meta.error || !meta.data) return <LoadError error={meta.error} onRetry={() => void meta.refetch()} />;
  const m = meta.data;
  const manage = m.can_manage;
  const canClear = filter.from !== fresh.from || filter.to !== fresh.to || Boolean(filter.category || filter.spentBy || filter.source);

  return (
    <div className="flex flex-col gap-3">
      <ListHead title="O'zgaruvchi xarajatlar" count={list.data?.count ?? null}>
        <Segmented<View>
          label="Xarajatlar yoki arxiv"
          size="sm"
          value={view}
          onChange={(v) => set({ archived: v === "archive" })}
          options={[
            { value: "current", label: "Xarajatlar" },
            { value: "archive", label: "Arxiv" },
          ]}
        />
        {manage && showCategories ? <Btn onClick={() => setEditing((open) => !open)}>Xarajat turlari</Btn> : null}
        {manage ? <AddButton label="Yangi xarajat qo'shish" onClick={() => setAdding(true)} closed={m.open ? null : CLOSED_BEFORE_CUTOVER} /> : null}
      </ListHead>
      {manage && !m.open ? (
        <p className="text-[13px] text-ms-fg-3">
          Xarajatlar lc-up&apos;dan o&apos;tilgandan keyin shu yerda kiritiladi; ungacha lc-up&apos;da yuritiladi. Xarajat
          turlarini hozir sozlash mumkin.
        </p>
      ) : null}
      <div role="group" aria-label="Xarajatlarni filtrlash" className="flex flex-wrap items-end gap-3">
        <label className={LABEL}>
          Xodim
          <select aria-label="Sarflagan xodim bo'yicha filtr" className={CONTROL} value={filter.spentBy} onChange={(e) => set({ spentBy: e.target.value })}>
            <option value="">Barchasi</option>
            {m.staff.map((s) => (
              <option key={s.id} value={String(s.id)}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Xarajat turi
          <select aria-label="Xarajat turi bo'yicha filtr" className={CONTROL} value={filter.category} onChange={(e) => set({ category: e.target.value })}>
            <option value="">Barcha turlar</option>
            {m.categories.map((c) => (
              <option key={c.id} value={String(c.id)}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Qayerdan olinganligi
          <select aria-label="Qayerdan olinganligi bo'yicha filtr" className={CONTROL} value={filter.source ?? ""} onChange={(e) => set({ source: e.target.value })}>
            <option value="">Barchasi</option>
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Dan
          <input aria-label="Dan" type="date" className={CONTROL} value={filter.from} onChange={(e) => e.target.value && set({ from: e.target.value })} />
        </label>
        <label className={LABEL}>
          Gacha
          <input aria-label="Gacha" type="date" className={CONTROL} value={filter.to} onChange={(e) => e.target.value && set({ to: e.target.value })} />
        </label>
        <button type="button" disabled={!canClear} onClick={() => setFilter({ ...fresh, archived: filter.archived })} className={buttonClass({ variant: "secondary", size: "sm" })}>
          Tozalash
        </button>
      </div>
      {editing && showCategories ? <CategoriesEditor meta={m} onClose={() => setEditing(false)} /> : null}
      {manage ? <ExpenseForm meta={m} open={adding} onClose={() => setAdding(false)} /> : null}
      <ExpenseTable list={list} archive={filter.archived} manage={manage} open={m.open} onVoid={setVoiding} />
      <VoidDialog
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title={voiding ? `${som(voiding.amount)} xarajat bekor qilinsinmi?` : "Xarajat bekor qilinsinmi?"}
        what="Xarajat"
        onVoid={(reason) => (voiding ? voidIt.mutateAsync({ id: voiding.id, reason }) : Promise.resolve())}
      />
    </div>
  );
}

function ExpenseTable({
  list,
  archive,
  manage,
  open,
  onVoid,
}: {
  list: ReturnType<typeof useExpenses>;
  archive: boolean;
  manage: boolean;
  open: boolean;
  onVoid: (row: ExpenseRow) => void;
}) {
  if (list.isLoading) return <Loading />;
  if (list.error || !list.data) return <LoadError error={list.error} onRetry={() => void list.refetch()} />;
  const data = list.data;
  const range = `${day(data.from)} – ${day(data.to)}`;
  const columns = archive || manage ? 10 : 9;
  const menuFor = (row: ExpenseRow): MenuItem[] => [
    open
      ? { label: "Bekor qilish", icon: "trash", danger: true, onSelect: () => onVoid(row) }
      : { label: "Bekor qilish", icon: "trash", disabledReason: CLOSED_BEFORE_CUTOVER },
  ];

  return (
    <>
      <TotalLine label={archive ? "Bekor qilingan" : "Jami"} amount={data.total} />
      <p className="-mt-2 text-[13px] text-ms-fg-3">
        <span className="tabular-nums">{uzCount(data.count, "xarajat")}</span>
        {data.by_category.length > 1 ? <> · {data.by_category.map((c) => `${c.name} ${signedAmount(c.total)}`).join(" · ")}</> : null}
        {data.truncated ? ` · eng yangi ${uzNumber(1000)} tasi ko'rsatilgan` : null}
      </p>
      <div className={cn(BOX, "overflow-x-auto")}>
        <table className={cn(LIST_TABLE, "min-w-[960px]")}>
          <caption className="sr-only">
            {archive ? "Bekor qilingan xarajatlar" : "Xarajatlar"}, {range}
          </caption>
          <thead>
            <tr>
              <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
              <th scope="col" className={TH}>Sabab</th>
              <th scope="col" className={TH}>Xarajat turlari</th>
              <th scope="col" className={TH}>Sana</th>
              <th scope="col" className={TH_R}>Narx</th>
              <th scope="col" className={TH}>Xodim</th>
              <th scope="col" className={TH}>To&apos;lov usuli</th>
              <th scope="col" className={TH}>Qayerdan olinganligi</th>
              <th scope="col" className={TH}>{archive ? "Bekor qilingan" : "Kiritgan"}</th>
              {archive ? <th scope="col" className={TH}>Bekor qilish sababi</th> : null}
              {!archive && manage ? (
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
                <td className={cn(TD, "max-w-[22rem] truncate font-medium")} title={row.reason}>
                  {row.reason}
                </td>
                <td className={TD}>{row.category.name}</td>
                <td className={cn(TD, "tabular-nums")}>{day(row.day)}</td>
                <td className={cn(TD_R, "font-semibold")}>{som(row.amount)}</td>
                <td className={TD}>{row.spent_by.name || "—"}</td>
                <td className={TD}>{methodLabel(row.method)}</td>
                <td className={TD}>{sourceLabel(row.source)}</td>
                {archive ? (
                  <td className={TD}>
                    {day(row.voided_at)}
                    {row.voided_by ? <span className="text-ms-fg-3"> · {row.voided_by}</span> : null}
                  </td>
                ) : (
                  <td className={cn(TD, "text-ms-fg-3")}>{row.created_by || "—"}</td>
                )}
                {archive ? (
                  <td className={cn(TD, "max-w-[18rem] truncate")} title={row.void_reason}>
                    {row.void_reason}
                  </td>
                ) : manage ? (
                  <td className={TD}>
                    <Menu label={`Amallar: ${row.category.name}, ${day(row.day)}`} items={menuFor(row)} />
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
          downloadCsv(`xarajatlar-${data.from}-${data.to}`, data.rows, [
            { head: "T/R", value: (r) => data.rows.indexOf(r) + 1 },
            { head: "Sabab", value: (r) => r.reason },
            { head: "Xarajat turlari", value: (r) => r.category.name },
            { head: "Sana", value: (r) => r.day },
            { head: "Narx", value: (r) => r.amount },
            { head: "Xodim", value: (r) => r.spent_by.name },
            { head: "To'lov usuli", value: (r) => r.method },
            { head: "Qayerdan olinganligi", value: (r) => sourceLabel(r.source) },
            { head: "Kiritgan", value: (r) => r.created_by },
          ])
        }
      />
    </>
  );
}

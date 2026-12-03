"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import {
  DateField,
  EmptyRow,
  Field,
  FilterRow,
  Menu,
  MoneyInput,
  Segmented,
  Select,
  TextArea,
  TextInput,
  TotalLine,
  tashkentToday,
  uzNumber,
  type MenuItem,
} from "@/features/console/ui";
import { downloadCsv } from "../csv";
import { monthBounds } from "../ExpensesPanel";
import { LIST_TABLE, LoadError, Loading, TD, TD_R, TH, TH_R, TR, day, methodLabel, som } from "../FinancePanels";
import {
  useAddIncome,
  useIncomes,
  useMoliyaMeta,
  useProducts,
  useVoidIncome,
  type IncomeFilter,
  type IncomeRow,
  type MoliyaMeta,
  type ProductRow,
} from "../api/income";
import { AddButton, CARD, CLOSED_BEFORE_CUTOVER, ExportButton, FormSheet, ListHead, VoidDialog } from "./listParts";
import { pickedMethod, useOfferedMethods } from "@/features/office/methods";

/**
 * Qo'shimcha daromadlar › Daromadlar (lc-up's f04, owner capture 2026-12): "Daromadlar ro'yhati" with its count and
 * "Yangi daromad qo'shish"; filters Dan, Gacha, To'lov usuli, Xaridor FISH and "Tozalash"; "Jami"; the strip table;
 * "Excelga eksport qilish". A voided income leaves the total and waits in the archive. lc-up's Tannarx / Sof foyda /
 * Coins cards and its Mahsulot, guruh, O'qituvchi, Hodim filters are left out: we keep no cost price, coins or groups
 * on an income, and the API filters by none of them.
 */

type View = "current" | "archive";

const NO_PRODUCT = "none";

function emptyFilter(): IncomeFilter {
  return { ...monthBounds(), method: "", buyer: "", archived: false };
}

function IncomeForm({ meta, products, open, onClose }: { meta: MoliyaMeta; products: ProductRow[]; open: boolean; onClose: () => void }) {
  const add = useAddIncome();
  const [today] = useState(() => tashkentToday());
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [product, setProduct] = useState<string>("");
  const [buyer, setBuyer] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<string>(meta.methods[0]?.value ?? "");
  // Only the methods Sozlamalar › To'lov turlari leaves on.
  const methods = useOfferedMethods(meta.methods);
  const chosen = pickedMethod(method, methods);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [openedFor, setOpenedFor] = useState(open);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) {
      // A fresh form is a fresh request: a second income is never taken for the first one sent again.
      setRequestId(crypto.randomUUID());
      setProduct("");
      setBuyer("");
      setAmount(null);
      setMethod(meta.methods[0]?.value ?? "");
      setDate(today);
      setNote("");
      add.reset();
    }
  }
  const live = products.filter((p) => !p.retired);
  const picked = live.find((p) => String(p.id) === product);
  const hasWhat = Boolean(picked) || (product === NO_PRODUCT && Boolean(note.trim()));
  const canSave = hasWhat && amount !== null && amount > 0 && Boolean(chosen && date);

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title="Yangi daromad qo'shish"
      canSave={canSave}
      busy={add.isPending}
      error={add.error}
      onSubmit={() =>
        add.mutate(
          {
            ...(picked ? { product: picked.id } : {}),
            buyer_name: buyer.trim(),
            day: date,
            amount: amount ?? 0,
            method: chosen,
            note: note.trim(),
            request_id: requestId,
          },
          { onSuccess: onClose },
        )
      }
    >
      <Field label="Mahsulot" help={product === NO_PRODUCT ? "Mahsulotsiz daromad: nima uchun ekanini izohda yozing." : undefined}>
        <Select
          value={product || null}
          placeholder="Mahsulotni tanlang"
          onChange={(v) => {
            setProduct(v);
            const p = live.find((x) => String(x.id) === v);
            // The product's price is the amount unless it is changed.
            if (p) setAmount(p.price);
          }}
          options={[
            ...live.map((p) => ({ value: String(p.id), label: p.name, meta: som(p.price), sub: p.type.name })),
            { value: NO_PRODUCT, label: "Mahsulotsiz" },
          ]}
        />
      </Field>
      <Field label="Xaridor FISH" optional>
        <TextInput aria-label="Xaridor FISH" maxLength={120} value={buyer} onChange={(e) => setBuyer(e.target.value)} />
      </Field>
      <Field label="Narx">
        <MoneyInput aria-label="Narx" value={amount} onChange={setAmount} />
      </Field>
      <Field label="To'lov usuli">
        <Select value={chosen || null} onChange={setMethod} options={methods.map((m) => ({ value: m.value, label: m.label }))} />
      </Field>
      <Field label="Sana">
        <DateField value={date} onChange={setDate} max={today} today={today} />
      </Field>
      <Field label="Izoh" optional={product !== NO_PRODUCT}>
        <TextArea aria-label="Izoh" rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormSheet>
  );
}

export function IncomesPanel() {
  const meta = useMoliyaMeta();
  const products = useProducts();
  const [filter, setFilter] = useState<IncomeFilter>(emptyFilter);
  const [buyerTyped, setBuyerTyped] = useState("");
  const list = useIncomes(filter);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<IncomeRow | null>(null);
  const voidIt = useVoidIncome();
  const set = (part: Partial<IncomeFilter>) => setFilter((f) => ({ ...f, ...part }));

  // The buyer's name is asked for once the typing stops, not on every key.
  useEffect(() => {
    const t = window.setTimeout(() => setFilter((f) => (f.buyer === buyerTyped ? f : { ...f, buyer: buyerTyped })), 300);
    return () => window.clearTimeout(t);
  }, [buyerTyped]);

  if (meta.isLoading) return <Loading />;
  if (meta.error || !meta.data) return <LoadError error={meta.error} onRetry={() => void meta.refetch()} />;
  const m = meta.data;
  const fresh = emptyFilter();
  const canClear = filter.from !== fresh.from || filter.to !== fresh.to || Boolean(filter.method || buyerTyped);
  const archive = filter.archived;
  const manage = m.can_manage;
  const data = list.data;
  const columns = archive ? 9 : manage ? 9 : 8;

  const menuFor = (row: IncomeRow): MenuItem[] => [
    m.open
      ? { label: "Bekor qilish", icon: "trash", danger: true, onSelect: () => setVoiding(row) }
      : { label: "Bekor qilish", icon: "trash", disabledReason: CLOSED_BEFORE_CUTOVER },
  ];

  return (
    <section aria-label="Daromadlar" className={CARD}>
      <ListHead title="Daromadlar ro'yhati" count={data?.count ?? null}>
        <Segmented<View>
          label="Daromadlar yoki arxiv"
          size="sm"
          value={archive ? "archive" : "current"}
          onChange={(v) => set({ archived: v === "archive" })}
          options={[
            { value: "current", label: "Daromadlar" },
            { value: "archive", label: "Arxiv" },
          ]}
        />
        {manage ? <AddButton label="Yangi daromad qo'shish" onClick={() => setAdding(true)} closed={m.open ? null : CLOSED_BEFORE_CUTOVER} /> : null}
      </ListHead>

      <FilterRow
        label="Daromadlarni filtrlash"
        canClear={canClear}
        onClear={() => {
          setFilter({ ...fresh, archived: filter.archived });
          setBuyerTyped("");
        }}
      >
        <DateField aria-label="Dan" placeholder="Dan" value={filter.from} onChange={(v) => set({ from: v })} />
        <DateField aria-label="Gacha" placeholder="Gacha" value={filter.to} onChange={(v) => set({ to: v })} />
        <Select
          aria-label="To'lov usuli"
          placeholder="To'lov usuli"
          value={filter.method || null}
          onChange={(v) => set({ method: v })}
          options={[{ value: "", label: "Barchasi" }, ...m.methods.map((x) => ({ value: x.value, label: x.label }))]}
        />
        <TextInput
          type="search"
          aria-label="Xaridor FISH"
          placeholder="Xaridor FISH"
          icon="search"
          value={buyerTyped}
          onChange={(e) => setBuyerTyped(e.target.value)}
        />
      </FilterRow>

      {list.isLoading ? (
        <Loading />
      ) : list.error || !data ? (
        <LoadError what="Xatolik yuz berdi: daromadlar ro'yxati yuklanmadi." error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <>
          <TotalLine label={archive ? "Bekor qilingan" : "Jami"} amount={data.total} />
          {data.truncated ? <p className="text-[13px] text-ms-fg-3">Eng yangi {uzNumber(1000)} tasi ko&apos;rsatilgan; jami hammasini qamraydi.</p> : null}
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[860px]")}>
              <caption className="sr-only">
                {archive ? "Bekor qilingan daromadlar" : "Daromadlar"}, {day(data.from)} – {day(data.to)}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                  <th scope="col" className={TH}>Sana</th>
                  <th scope="col" className={TH}>Mahsulot</th>
                  <th scope="col" className={TH}>Xaridor</th>
                  <th scope="col" className={TH_R}>Narx</th>
                  <th scope="col" className={TH}>To&apos;lov usuli</th>
                  <th scope="col" className={TH}>{archive ? "Bekor qilingan" : "Kiritgan"}</th>
                  <th scope="col" className={TH}>{archive ? "Sabab" : "Izoh"}</th>
                  {archive ? <th scope="col" className={TH}>Izoh</th> : null}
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
                    <td className={cn(TD, "tabular-nums")}>{day(row.day)}</td>
                    <td className={TD}>
                      {row.product ? (
                        <>
                          <span className="font-semibold">{row.product.name}</span>
                          {row.product.type ? <span className="block text-[13px] text-ms-fg-3">{row.product.type}</span> : null}
                        </>
                      ) : (
                        <span className="text-ms-fg-3">Mahsulotsiz</span>
                      )}
                    </td>
                    <td className={TD}>{row.buyer_name || <span className="text-ms-fg-3">—</span>}</td>
                    <td className={cn(TD_R, "font-semibold")}>{som(row.amount)}</td>
                    <td className={TD}>{methodLabel(row.method)}</td>
                    {archive ? (
                      <td className={TD}>
                        {day(row.voided_at)}
                        {row.voided_by ? <span className="text-ms-fg-3"> · {row.voided_by}</span> : null}
                      </td>
                    ) : (
                      <td className={cn(TD, "text-ms-fg-2")}>{row.created_by || "—"}</td>
                    )}
                    {archive ? (
                      <td className={cn(TD, "max-w-[16rem] truncate")} title={row.void_reason}>
                        {row.void_reason}
                      </td>
                    ) : null}
                    <td className={cn(TD, "max-w-[18rem] truncate")} title={row.note}>
                      {row.note || <span className="text-ms-fg-3">—</span>}
                    </td>
                    {!archive && manage ? (
                      <td className={TD}>
                        <Menu label={`Amallar: ${row.product?.name ?? "daromad"}, ${day(row.day)}`} items={menuFor(row)} />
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
              downloadCsv(`qoshimcha-daromadlar-${data.from}-${data.to}`, data.rows, [
                { head: "T/R", value: (r) => data.rows.indexOf(r) + 1 },
                { head: "Sana", value: (r) => r.day },
                { head: "Mahsulot", value: (r) => r.product?.name ?? "" },
                { head: "Mahsulot turi", value: (r) => r.product?.type ?? "" },
                { head: "Xaridor", value: (r) => r.buyer_name },
                { head: "Narx", value: (r) => r.amount },
                { head: "To'lov usuli", value: (r) => r.method },
                { head: "Kiritgan", value: (r) => r.created_by },
                { head: "Izoh", value: (r) => r.note },
              ])
            }
          />
        </>
      )}

      {manage ? <IncomeForm meta={m} products={products.data ?? []} open={adding} onClose={() => setAdding(false)} /> : null}
      <VoidDialog
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title={voiding ? `${som(voiding.amount)} daromad bekor qilinsinmi?` : "Daromad bekor qilinsinmi?"}
        what="Daromad"
        onVoid={(reason) => (voiding ? voidIt.mutateAsync({ id: voiding.id, reason }) : Promise.resolve())}
      />
    </section>
  );
}

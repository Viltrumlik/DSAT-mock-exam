"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, Field, FilterRow, MoneyInput, Select, TextInput } from "@/features/console/ui";
import { IconAction } from "@/features/ops/detail/IconAction";
import { downloadCsv } from "../csv";
import { LIST_TABLE, LoadError, Loading, TD, TD_R, TH, TH_R, TR, som } from "../FinancePanels";
import { useAddProduct, useChangeProduct, useMoliyaMeta, useProductTypes, useProducts, type ProductRow, type ProductTypeRow } from "../api/income";
import { AddButton, CARD, ExportButton, FormSheet, ListHead, Refusal } from "./listParts";

/**
 * Qo'shimcha daromadlar › Mahsulotlar (lc-up's "Mahsulotlar" tab): what is sold, its type and price, how many times it
 * was sold, and whether it is still on sale. A product is never deleted: one taken off sale keeps its incomes and is no
 * longer offered for a new one. Kept here before the cutover too. lc-up's stock cards (ombordagi qoldiq, tannarx) are
 * left out: we keep no stock.
 */

type Sale = "" | "on" | "off";

function ProductForm({ types, product, open, onClose }: { types: ProductTypeRow[]; product: ProductRow | null; open: boolean; onClose: () => void }) {
  const add = useAddProduct();
  const change = useChangeProduct();
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [openedFor, setOpenedFor] = useState(open);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) {
      setName(product?.name ?? "");
      setType(product ? String(product.type.id) : "");
      setPrice(product?.price ?? null);
      add.reset();
      change.reset();
    }
  }
  const live = types.filter((t) => !t.retired || String(t.id) === type);
  const busy = add.isPending || change.isPending;
  const canSave = Boolean(name.trim() && type) && price !== null;
  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={product ? "Mahsulotni tahrirlash" : "Yangi mahsulot qo'shish"}
      canSave={canSave}
      busy={busy}
      error={add.error ?? change.error}
      onSubmit={() => {
        const body = { name: name.trim(), type: Number(type), price: price ?? 0 };
        if (product) change.mutate({ id: product.id, ...body }, { onSuccess: onClose });
        else add.mutate(body, { onSuccess: onClose });
      }}
    >
      <Field label="Nomi">
        <TextInput aria-label="Nomi" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Narx">
        <MoneyInput aria-label="Narx" value={price} onChange={setPrice} />
      </Field>
      <Field label="Mahsulot turi" help={types.length ? undefined : "Avval Mahsulot turi bo'limida tur qo'shing."}>
        <Select value={type || null} placeholder="Tanlang…" onChange={setType} options={live.map((t) => ({ value: String(t.id), label: t.name }))} />
      </Field>
    </FormSheet>
  );
}

export function ProductsPanel() {
  const meta = useMoliyaMeta();
  const products = useProducts();
  const types = useProductTypes();
  const change = useChangeProduct();
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [sale, setSale] = useState<Sale>("");
  const [editing, setEditing] = useState<ProductRow | "new" | null>(null);

  if (meta.isLoading || products.isLoading) return <Loading />;
  if (meta.error || !meta.data) return <LoadError error={meta.error} onRetry={() => void meta.refetch()} />;
  if (products.error || !products.data) {
    return <LoadError what="Xatolik yuz berdi: mahsulotlar ro'yxati yuklanmadi." error={products.error} onRetry={() => void products.refetch()} />;
  }
  const manage = meta.data.can_manage;
  const all = products.data;
  const q = name.trim().toLowerCase();
  const rows = all.filter(
    (p) =>
      (!q || p.name.toLowerCase().includes(q)) &&
      (!type || String(p.type.id) === type) &&
      (sale === "" || (sale === "on" ? !p.retired : p.retired)),
  );
  const typeOptions = (types.data ?? []).map((t) => ({ value: String(t.id), label: t.name }));
  const columns = manage ? 7 : 6;

  return (
    <section aria-label="Mahsulotlar" className={CARD}>
      <ListHead title="Mahsulotlar ro'yhati" count={all.length}>
        {manage ? <AddButton label="Yangi mahsulot qo'shish" onClick={() => setEditing("new")} /> : null}
      </ListHead>
      <FilterRow
        label="Mahsulotlarni filtrlash"
        canClear={Boolean(name || type || sale)}
        onClear={() => {
          setName("");
          setType("");
          setSale("");
        }}
      >
        <TextInput type="search" aria-label="Nomi" placeholder="Nomi bo'yicha qidirish" icon="search" value={name} onChange={(e) => setName(e.target.value)} />
        <Select aria-label="Mahsulot turi" placeholder="Mahsulot turi" value={type || null} onChange={setType} options={[{ value: "", label: "Barchasi" }, ...typeOptions]} />
        <Select<Sale>
          aria-label="Sotuv"
          placeholder="Sotuv"
          value={sale}
          onChange={setSale}
          options={[
            { value: "", label: "Barchasi" },
            { value: "on", label: "Sotuvda" },
            { value: "off", label: "Sotuvdan olingan" },
          ]}
        />
      </FilterRow>
      <Refusal error={change.error} />
      <div className="overflow-x-auto">
        <table className={cn(LIST_TABLE, "min-w-[720px]")}>
          <caption className="sr-only">Mahsulotlar</caption>
          <thead>
            <tr>
              <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
              <th scope="col" className={TH}>Nomi</th>
              <th scope="col" className={TH}>Turi</th>
              <th scope="col" className={TH_R}>Narx</th>
              <th scope="col" className={TH_R}>Sotilgan</th>
              <th scope="col" className={TH}>Holat</th>
              {manage ? (
                <th scope="col" className={cn(TH, "w-0")}>
                  <span className="sr-only">Amallar</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow colSpan={columns} /> : null}
            {rows.map((p, i) => (
              <tr key={p.id} className={TR}>
                <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                <td className={cn(TD, "font-semibold", p.retired && "text-ms-fg-3")}>{p.name}</td>
                <td className={TD}>{p.type.name}</td>
                <td className={cn(TD_R, "font-semibold")}>{som(p.price)}</td>
                <td className={TD_R}>{p.sold}</td>
                <td className={TD}>{p.retired ? <Badge tone="line">Sotuvdan olingan</Badge> : <Badge tone="positive">Sotuvda</Badge>}</td>
                {manage ? (
                  <td className={TD}>
                    <span className="flex items-center justify-end gap-1">
                      <IconAction label={`Tahrirlash: ${p.name}`} icon={Pencil} onClick={() => setEditing(p)} />
                      <IconAction
                        label={p.retired ? `Sotuvga qaytarish: ${p.name}` : `Sotuvdan olish: ${p.name}`}
                        icon={p.retired ? ArchiveRestore : Archive}
                        reason={change.isPending ? "Saqlanmoqda…" : null}
                        onClick={() => change.mutate({ id: p.id, retired: !p.retired })}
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
        disabled={rows.length === 0}
        onClick={() =>
          downloadCsv("mahsulotlar", rows, [
            { head: "Nomi", value: (p) => p.name },
            { head: "Turi", value: (p) => p.type.name },
            { head: "Narx", value: (p) => p.price },
            { head: "Sotilgan", value: (p) => p.sold },
            { head: "Holat", value: (p) => (p.retired ? "Sotuvdan olingan" : "Sotuvda") },
          ])
        }
      />
      {manage ? (
        <ProductForm
          types={types.data ?? []}
          product={editing && editing !== "new" ? editing : null}
          open={editing !== null}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

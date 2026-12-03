"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, Field, TextInput, uzCount } from "@/features/console/ui";
import { IconAction } from "@/features/ops/detail/IconAction";
import { LIST_TABLE, TD, TD_R, TH, TH_R, TR } from "../FinancePanels";
import { AddButton, CARD, FormSheet, ListHead, Refusal } from "./listParts";

/**
 * lc-up's two-column list of names (Mahsulot turi, Xarajat turlari): T/R and Nomi, ✎ to rename and an archive icon on
 * the right, "… qo'shish" over it. Nothing is deleted: an archived name keeps what was recorded under it and is no
 * longer offered for something new (lc-up's 🗑 is our archive).
 */

export type NamedRow = { id: number; name: string; retired: boolean; used: number };

type Write = { isPending: boolean; error: unknown; reset: () => void };

export function NamedList({
  label,
  title,
  addLabel,
  usedNoun,
  rows,
  manage,
  add,
  rename,
  retire,
}: {
  label: string;
  title: string;
  addLabel: string;
  /** What `used` counts: "mahsulot", "xarajat". */
  usedNoun: string;
  rows: NamedRow[];
  manage: boolean;
  add: Write & { run: (name: string, done: () => void) => void };
  rename: Write & { run: (id: number, name: string, done: () => void) => void };
  retire: Write & { run: (id: number, retired: boolean) => void };
}) {
  const [editing, setEditing] = useState<NamedRow | "new" | null>(null);
  const [name, setName] = useState("");
  const open = editing !== null;
  const write = editing === "new" ? add : rename;
  const columns = manage ? 3 : 2;

  const start = (row: NamedRow | "new") => {
    add.reset();
    rename.reset();
    setName(row === "new" ? "" : row.name);
    setEditing(row);
  };

  return (
    <section aria-label={label} className={CARD}>
      <ListHead title={title} count={rows.length}>
        {manage ? <AddButton label={addLabel} onClick={() => start("new")} /> : null}
      </ListHead>
      <Refusal error={retire.error} />
      <div className="overflow-x-auto">
        <table className={LIST_TABLE}>
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              <th scope="col" className={cn(TH_R, "w-16")}>T/R</th>
              <th scope="col" className={TH}>Nomi</th>
              {manage ? (
                <th scope="col" className={cn(TH, "w-0")}>
                  <span className="sr-only">Amallar</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow colSpan={columns} /> : null}
            {rows.map((row, i) => (
              <tr key={row.id} className={TR}>
                <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                <td className={TD}>
                  <span className={cn("font-semibold", row.retired && "text-ms-fg-3")}>{row.name}</span>
                  <span className="ml-2 text-[13px] text-ms-fg-3">{uzCount(row.used, usedNoun)}</span>
                  {row.retired ? (
                    <Badge tone="line" className="ml-2">
                      Arxivlangan
                    </Badge>
                  ) : null}
                </td>
                {manage ? (
                  <td className={TD}>
                    <span className="flex items-center justify-end gap-1">
                      <IconAction label={`Tahrirlash: ${row.name}`} icon={Pencil} onClick={() => start(row)} />
                      <IconAction
                        label={row.retired ? `Arxivdan chiqarish: ${row.name}` : `Arxivlash: ${row.name}`}
                        icon={row.retired ? ArchiveRestore : Archive}
                        reason={retire.isPending ? "Saqlanmoqda…" : null}
                        onClick={() => retire.run(row.id, !row.retired)}
                      />
                    </span>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {manage ? (
        <FormSheet
          open={open}
          onClose={() => setEditing(null)}
          title={editing === "new" ? addLabel : "Nomini o'zgartirish"}
          canSave={Boolean(name.trim())}
          busy={write.isPending}
          error={write.error}
          onSubmit={() => {
            const done = () => setEditing(null);
            if (editing === "new") add.run(name.trim(), done);
            else if (editing) rename.run(editing.id, name.trim(), done);
          }}
        >
          <Field label="Nomi">
            <TextInput aria-label="Nomi" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </FormSheet>
      ) : null}
    </section>
  );
}

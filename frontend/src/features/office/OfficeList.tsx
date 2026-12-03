"use client";

import type { ReactNode } from "react";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow } from "@/features/console/ui";
import { IconAction } from "@/features/ops/detail/IconAction";
import { LIST_TABLE, LoadError, Loading, TD, TD_R, TH, TH_R, TR } from "@/features/finance/FinancePanels";
import { AddButton, CARD, ListHead, Refusal } from "@/features/finance/income/listParts";

/**
 * One of Sozlamalar's lists in lc-up's shape (s04 Xonalar, s07 To'lov turlari, s09 Teglar, s10 Chegirma turlari): the
 * title with its count and lc-up's "… qo'shish" on the right, then the ruled strips — T/R, the list's own columns, and
 * the actions (✎ and the archive icon; lc-up's 🗑 is our archive: nothing is deleted). An archived row stays, greyed,
 * marked "Arxivlangan", and comes back with the same icon. Without `manage_staff` the list is read only.
 */

export interface OfficeColumn<Row> {
  head: string;
  render: (row: Row) => ReactNode;
  /** Numbers sit right, as everywhere in the console. */
  numeric?: boolean;
  className?: string;
}

type Archivable = { id: number | string; archived?: boolean };

export function OfficeList<Row extends Archivable>({
  label,
  title,
  rows,
  columns,
  nameOf,
  manage,
  addLabel,
  onAdd,
  onEdit,
  archive,
  aside,
  children,
}: {
  label: string;
  title: string;
  rows: Row[];
  columns: OfficeColumn<Row>[];
  /** The row's name, for the actions' accessible names: "Tahrirlash: 301". */
  nameOf: (row: Row) => string;
  manage: boolean;
  addLabel?: string;
  onAdd?: () => void;
  onEdit?: (row: Row) => void;
  archive?: { run: (row: Row) => void; pending: boolean; error: unknown };
  /** Beside the add button: a filter (lc-up's "Barchasi" on Teglar). */
  aside?: ReactNode;
  /** Under the table: the list's form. */
  children?: ReactNode;
}) {
  const actions = manage && (onEdit || archive);
  const span = columns.length + 1 + (actions ? 1 : 0);
  return (
    <section aria-label={label} className={CARD}>
      <ListHead title={title} count={rows.length}>
        {aside}
        {manage && addLabel && onAdd ? <AddButton label={addLabel} onClick={onAdd} /> : null}
      </ListHead>
      <Refusal error={archive?.error} />
      <div className="overflow-x-auto">
        <table className={LIST_TABLE}>
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              <th scope="col" className={cn(TH_R, "w-16")}>T/R</th>
              {columns.map((c) => (
                <th key={c.head} scope="col" className={cn(c.numeric ? TH_R : TH, c.className)}>
                  {c.head}
                </th>
              ))}
              {actions ? (
                <th scope="col" className={cn(TH_R, "w-0")}>
                  Harakatlar
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow colSpan={span} /> : null}
            {rows.map((row, i) => (
              <tr key={row.id} className={TR} data-archived={row.archived || undefined}>
                <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                {columns.map((c, n) => (
                  <td key={c.head} className={cn(c.numeric ? TD_R : TD, row.archived && "text-ms-fg-3", c.className)}>
                    {c.render(row)}
                    {n === 0 && row.archived ? (
                      <Badge tone="line" className="ml-2">
                        Arxivlangan
                      </Badge>
                    ) : null}
                  </td>
                ))}
                {actions ? (
                  <td className={TD}>
                    <span className="flex items-center justify-end gap-1">
                      {onEdit && !row.archived ? <IconAction label={`Tahrirlash: ${nameOf(row)}`} icon={Pencil} onClick={() => onEdit(row)} /> : null}
                      {archive ? (
                        <IconAction
                          label={row.archived ? `Arxivdan chiqarish: ${nameOf(row)}` : `Arxivlash: ${nameOf(row)}`}
                          icon={row.archived ? ArchiveRestore : Archive}
                          reason={archive.pending ? "Saqlanmoqda…" : null}
                          onClick={() => archive.run(row)}
                        />
                      ) : null}
                    </span>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {children}
    </section>
  );
}

/** A list page: lc-up's title and one-line note above the list, the loading and the failed states in its words. */
export function OfficePage({
  title,
  note,
  query,
  what,
  children,
}: {
  title: string;
  note?: ReactNode;
  query: { isLoading: boolean; error: unknown; data: unknown; refetch: () => unknown };
  /** "xonalar": what did not load. */
  what: string;
  children: () => ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <header className="animate-ms-fade-in">
        <h1 className="text-ms-title text-ms-fg">{title}</h1>
        {note ? <p className="mt-1 max-w-3xl text-[14px] text-ms-fg-2">{note}</p> : null}
      </header>
      {query.isLoading ? (
        <Loading />
      ) : query.error || !query.data ? (
        <LoadError what={`Xatolik yuz berdi: ${what} yuklanmadi.`} error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        children()
      )}
    </div>
  );
}

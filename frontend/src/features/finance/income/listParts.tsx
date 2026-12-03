"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Download, Plus } from "lucide-react";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";
import { Button, ConfirmDialog, Sheet, TextArea, Tooltip, buttonClass, uzNumber } from "@/features/console/ui";
import { BOX } from "../FinancePanels";

/**
 * The pieces every Moliya list in lc-up's anatomy shares (Qo'shimcha daromadlar, Xarajatlar): the title with its count
 * and the primary "Yangi … qo'shish" on the right, the closed-before-cutover state of that button, the create form in a
 * side sheet (lc-up's "Yangi mahsulot qo'shish"), the void with a reason, and "Excelga eksport qilish" at the bottom right.
 */

/** The server's own words for a write refused before the cutover (moliya/API.md), shown on the closed button too. */
export const CLOSED_BEFORE_CUTOVER = "lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi: bu yerda hali yozilmaydi.";

export const CARD = cn(BOX, "flex flex-col gap-4 p-4");

/** "Daromadlar ro'yhati  3" with the page's primary action on the right. */
export function ListHead({ title, count, children }: { title: string; count?: number | null; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-[17px] font-semibold text-ms-fg">{title}</h2>
      {count !== undefined && count !== null ? (
        <span data-list-count className="inline-flex h-6 min-w-6 items-center justify-center rounded-ms-ctl border border-ms-border px-2 text-[13px] font-semibold tabular-nums text-ms-fg-2">
          {uzNumber(count)}
        </span>
      ) : null}
      <span className="flex-1" />
      {children}
    </div>
  );
}

/**
 * lc-up's blue "+ Yangi … qo'shish". With `closed` (writing waits for the cutover) it stays in its place, grey, and its
 * tooltip says why; it does nothing.
 */
export function AddButton({ label, onClick, closed }: { label: string; onClick: () => void; closed?: string | null }) {
  const button = (
    <button
      type="button"
      aria-disabled={closed ? true : undefined}
      title={closed ?? undefined}
      onClick={closed ? undefined : onClick}
      className={buttonClass({ variant: "primary", size: "sm", className: "gap-1.5" })}
    >
      <Plus aria-hidden size={16} strokeWidth={2.2} />
      {label}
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

/** "Excelga eksport qilish": the outlined button at a list's bottom right. */
export function ExportButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <div className="flex justify-end">
      <button type="button" onClick={onClick} disabled={disabled} className={buttonClass({ variant: "secondary", size: "sm", className: "gap-1.5 border-ms-primary text-ms-primary-text" })}>
        Excelga eksport qilish
        <Download aria-hidden size={16} strokeWidth={2} />
      </button>
    </div>
  );
}

/** What the server refused, in its own words. */
export function Refusal({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3 py-2 text-[14px] text-ms-critical-fg">
      {formatApiErrorForToast(error)}
    </p>
  );
}

/**
 * A create or edit form in lc-up's side sheet: the fields, the server's refusal under them, and "Bekor qilish" /
 * "Saqlash" in the footer (the footer's submit belongs to the form by its id).
 */
export function FormSheet({
  open,
  onClose,
  title,
  onSubmit,
  canSave,
  busy,
  error,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  onSubmit: () => void;
  canSave: boolean;
  busy: boolean;
  error: unknown;
  children: ReactNode;
}) {
  const formId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave && !busy) onSubmit();
  };
  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={title}
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
            Bekor qilish
          </Button>
          <Button variant="primary" size="sm" type="submit" form={formId} disabled={!canSave} state={busy ? "busy" : "idle"} busyLabel="Saqlanmoqda…">
            Saqlash
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} aria-label={title} className="flex flex-col gap-4">
        {children}
        <Refusal error={error} />
      </form>
    </Sheet>
  );
}

/**
 * The void, as everywhere in Moliya: a confirm dialog that asks why. The row stays and moves to the archive; the
 * server's refusal (closed before the cutover, voided already) is said in the dialog.
 */
export function VoidDialog({
  open,
  onClose,
  title,
  what,
  onVoid,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** "Daromad", "Xarajat": names the reason's field. */
  what: string;
  onVoid: (reason: string) => Promise<unknown>;
}) {
  const [reason, setReason] = useState("");
  const [openedFor, setOpenedFor] = useState(open);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) setReason("");
  }
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={title}
      icon="trash"
      tone="critical"
      confirmLabel="Ha, bekor qilish"
      busyLabel="Bekor qilinmoqda…"
      onConfirm={async () => {
        if (!reason.trim()) throw new Error("Yozuv nega bekor qilinayotganini yozing.");
        try {
          await onVoid(reason.trim());
        } catch (e) {
          throw new Error(formatApiErrorForToast(e));
        }
      }}
    >
      <p>Yozuv o&apos;chirilmaydi: arxivga o&apos;tadi va jamiga qo&apos;shilmaydi.</p>
      <TextArea
        aria-label={`${what} nega bekor qilinmoqda?`}
        placeholder={`${what} nega bekor qilinmoqda?`}
        rows={2}
        maxLength={300}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </ConfirmDialog>
  );
}

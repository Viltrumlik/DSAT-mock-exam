"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { CloudDownload, Plus } from "lucide-react";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";
import { Button, ConfirmDialog, Dialog, Field, TextArea, Tooltip, buttonClass } from "@/features/console/ui";

/**
 * What Ish haqi, Bonus va jarima and the student's Chegirma share (moliya/FE_RULES.md, lc-up's page anatomy): the title
 * with its count, lc-up's round "… qo'shish ⊕" button, a form in a dialog, a void that asks why, and "Excelga eksport
 * qilish" at a list's bottom right.
 */

/** Before the cutover the server refuses every money write with this text (moliya/API.md, "Before the cutover"). */
export const CLOSED_TEXT = "lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi: bu yerda hali yozilmaydi.";

/** Why this viewer may not write here, or null when they may. */
export function closedReason(meta: { can_manage: boolean; open: boolean }): string | null {
  if (!meta.can_manage) return "Bu yozuvlarni hisobchi va rahbar kiritadi.";
  if (!meta.open) return CLOSED_TEXT;
  return null;
}

/** Today in the viewer's calendar, "YYYY-MM-DD". */
export function isoToday(now: Date = new Date()): string {
  const part = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`;
}

/** The current month's first and last day: every dated list opens on them, as lc-up's do. */
export function monthBounds(now: Date = new Date()): { from: string; to: string } {
  return { from: isoToday(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoToday(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
}

/** lc-up's list title: "Ish haqi ro'yhati" and its count in a small box; the page's buttons on the right. */
export function PageTitle({ title, count, children }: { title: string; count?: number | null; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-3">
      <h1 className="flex items-center gap-2 text-[20px] font-normal leading-7 text-ms-fg">
        {title}
        {count !== undefined && count !== null ? (
          <span data-count className="min-w-[3.5rem] rounded-[4px] border border-ms-primary px-1.5 text-[17px] tabular-nums leading-6">
            {count}
          </span>
        ) : null}
      </h1>
      <span className="flex-1" />
      {children}
    </header>
  );
}

/**
 * lc-up's add button: its words, then a round blue ⊕. Closed (before the cutover, or without the permission), it stays
 * where it is, grey, and its tooltip says why.
 */
export function AddButton({
  label,
  onClick,
  closed,
  solid = false,
}: {
  label: string;
  onClick: () => void;
  closed: string | null;
  /** lc-up's solid blue "+ Yangi qo'shish" (Bonus va jarima) instead of the round ⊕. */
  solid?: boolean;
}) {
  const why = useId();
  const reason = closed ? (
    <span id={why} className="sr-only">
      {closed}
    </span>
  ) : null;
  const button = solid ? (
    <button
      type="button"
      aria-disabled={closed ? true : undefined}
      aria-describedby={closed ? why : undefined}
      onClick={closed ? undefined : onClick}
      className={buttonClass({ variant: "primary", className: "gap-1.5" })}
    >
      <Plus aria-hidden size={16} strokeWidth={2.4} />
      {label}
      {reason}
    </button>
  ) : (
    <button
      type="button"
      aria-disabled={closed ? true : undefined}
      aria-describedby={closed ? why : undefined}
      onClick={closed ? undefined : onClick}
      className={cn(
        "ms-press inline-flex h-9 items-center gap-3 rounded-full border border-ms-border bg-ms-card pl-4 pr-0.5 text-[15px] text-ms-fg shadow-ms-1",
        closed ? "cursor-not-allowed text-ms-fg-disabled" : "hover:border-ms-primary",
      )}
    >
      {label}
      <span className={cn("grid size-8 place-items-center rounded-full text-white", closed ? "bg-ms-fg-disabled" : "bg-ms-primary")}>
        <Plus aria-hidden size={18} strokeWidth={2.4} />
      </span>
      {reason}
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

/** "Excelga eksport qilish": outlined, at the list's bottom right. */
export function ExportButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <div className="flex justify-end">
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="ms-press inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-ms-primary bg-ms-card px-2.5 text-[14px] text-ms-primary-text hover:bg-ms-primary-soft disabled:cursor-not-allowed disabled:border-ms-border disabled:text-ms-fg-disabled"
      >
        Excelga eksport qilish
        <CloudDownload aria-hidden size={16} strokeWidth={2} />
      </button>
    </div>
  );
}

/** The server's refusal, as it said it. */
export function Refusal({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3 py-2 text-[14px] text-ms-critical-fg">
      {formatApiErrorForToast(error)}
    </p>
  );
}

/** A create form in a dialog: its title, its fields, the server's refusal, Bekor qilish and the save. */
export function FormDialog({
  open,
  title,
  onClose,
  onSubmit,
  canSubmit,
  busy,
  error,
  submitLabel,
  width = 520,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  canSubmit: boolean;
  busy: boolean;
  error: unknown;
  submitLabel: string;
  width?: number;
  children: ReactNode;
}) {
  const titleId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit && !busy) onSubmit();
  };
  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} width={width} locked={busy}>
      <form onSubmit={submit} aria-labelledby={titleId} className="flex min-h-0 flex-col">
        <div className="flex flex-col gap-4 overflow-y-auto px-[22px] pb-2 pt-[22px]">
          <h2 id={titleId} className="text-[20px] font-bold leading-7 tracking-[-0.01em] text-ms-fg">
            {title}
          </h2>
          {children}
          <Refusal error={error} />
        </div>
        <div className="mt-3 flex items-center justify-end gap-2 border-t border-ms-border bg-ms-surface px-5 py-3.5">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Bekor qilish
          </Button>
          <Button type="submit" variant="primary" disabled={!canSubmit} state={busy ? "busy" : "idle"} busyLabel="Saqlanmoqda…">
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Voiding (or cancelling) asks why: the row stays, moves to the archive with the reason. An empty reason is refused
 * here, the server's refusal is shown in the dialog.
 */
export function ReasonDialog({
  open,
  title,
  label,
  confirmLabel,
  onClose,
  onConfirm,
  children,
}: {
  open: boolean;
  title: string;
  /** The reason field's label: "Nega bekor qilinmoqda?". */
  label: string;
  confirmLabel: string;
  onClose: () => void;
  /** Resolves when it went through; rejects with the server's error. */
  onConfirm: (reason: string) => Promise<unknown>;
  children?: ReactNode;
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
      confirmLabel={confirmLabel}
      onConfirm={async () => {
        if (!reason.trim()) throw new Error("Sababini yozing.");
        try {
          await onConfirm(reason.trim());
        } catch (e) {
          throw new Error(formatApiErrorForToast(e));
        }
      }}
    >
      {children}
      <Field label={label}>
        <TextArea data-autofocus rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ConfirmDialog>
  );
}

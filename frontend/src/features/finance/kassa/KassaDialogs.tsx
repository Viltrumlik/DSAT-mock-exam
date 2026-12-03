"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/Icon";
import { Button, DateField, Dialog, Field, MoneyInput, Select, TextInput, Tooltip, buttonClass, tashkentToday } from "@/features/console/ui";
import {
  useAddTransfer,
  useSetOpening,
  type KassaOpening,
  type MethodKey,
  type MoliyaMeta,
  type Pot,
  type TransferKind,
} from "../api/kassa";

/**
 * The Kassa page's two forms, each in a dialog (lc-up opens its own in a modal): a new transfer (lc-up's gear over
 * "O'tkazmalar ro'yhati", and the big "Kassadagi pulni hisobga o'tkazish →" button with its kind chosen) and the
 * kassa's opening — the six numbers lc-up's Kassa page shows on cutover day, entered once by the owner.
 *
 * One request id per open form, so a double click or a retry is one row. A refusal shows the server's own words.
 */

function Refusal({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3 py-2.5 text-[14px] text-ms-fg">
      <Icon name="alert" size="sm" className="mt-0.5 shrink-0 text-ms-critical-fg" />
      {formatApiErrorForToast(error)}
    </p>
  );
}

function Frame({
  titleId,
  title,
  onClose,
  busy,
  onSubmit,
  submitLabel,
  canSubmit,
  children,
}: {
  titleId: string;
  title: string;
  onClose: () => void;
  busy: boolean;
  onSubmit: () => void;
  submitLabel: string;
  canSubmit: boolean;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit && !busy) onSubmit();
  };
  return (
    <form onSubmit={submit} aria-labelledby={titleId} className="flex min-h-0 flex-col">
      <h2 id={titleId} className="border-b border-ms-border px-[22px] py-4 text-[18px] font-bold text-ms-fg">
        {title}
      </h2>
      <div className="flex flex-col gap-4 overflow-y-auto px-[22px] py-4">{children}</div>
      <div className="flex items-center justify-end gap-2 border-t border-ms-border bg-ms-surface px-5 py-3.5">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Bekor qilish
        </Button>
        <Button variant="primary" type="submit" disabled={!canSubmit} state={busy ? "busy" : "idle"} busyLabel="Saqlanmoqda…">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

// ── transfer ─────────────────────────────────────────────────────────────

export function TransferDialog({
  open,
  onClose,
  meta,
  kind,
}: {
  open: boolean;
  onClose: () => void;
  meta: MoliyaMeta;
  /** The kind it opens with ("Kassadagi pulni hisobga o'tkazish →" opens on `hisobga`). */
  kind?: TransferKind;
}) {
  const id = useId();
  return (
    <Dialog open={open} onClose={onClose} labelledBy={`${id}-t`} width={480}>
      {open ? <TransferForm meta={meta} initialKind={kind} onClose={onClose} titleId={`${id}-t`} /> : null}
    </Dialog>
  );
}

function TransferForm({
  meta,
  initialKind,
  onClose,
  titleId,
}: {
  meta: MoliyaMeta;
  initialKind?: TransferKind;
  onClose: () => void;
  titleId: string;
}) {
  const add = useAddTransfer();
  const [requestId] = useState(() => crypto.randomUUID());
  const [today] = useState(() => tashkentToday());
  const [kind, setKind] = useState<TransferKind | null>(initialKind ?? null);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<string | null>(meta.methods[0]?.value ?? null);
  const [day, setDay] = useState(today);
  const [reason, setReason] = useState("");
  const canSubmit = Boolean(kind && amount && amount > 0 && method && day);

  const save = () => {
    if (!kind || !amount || !method) return;
    add.mutate({ kind, amount, method, day, reason: reason.trim(), request_id: requestId }, { onSuccess: onClose });
  };

  return (
    <Frame titleId={titleId} title="Yangi o'tkazma" onClose={onClose} busy={add.isPending} onSubmit={save} submitLabel="Saqlash" canSubmit={canSubmit}>
        <Field label="Turi">
          <Select<TransferKind>
            value={kind}
            onChange={setKind}
            placeholder="Turni tanlang"
            options={meta.transfer_kinds.map((k) => ({ value: k.value, label: k.label }))}
          />
        </Field>
        <Field label="Summa">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="To'lov usuli">
          <Select<string> value={method} onChange={setMethod} options={meta.methods.map((m) => ({ value: m.value, label: m.label }))} />
        </Field>
        <Field label="Sana">
          <DateField value={day} onChange={setDay} max={today} />
        </Field>
        <Field label="Sabab" optional>
          <TextInput value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Refusal error={add.error} />
    </Frame>
  );
}

// ── opening ──────────────────────────────────────────────────────────────

const METHOD_ORDER: { key: MethodKey; label: string }[] = [
  { key: "cash", label: "Naqd pul" },
  { key: "card", label: "Plastik karta" },
  { key: "bank", label: "Bank hisobi" },
];

const MINUS = /^[-−–]/;

/** "−1 250 000" → -1250000; "" → 0 (a missing number counts as 0); anything else → null. Numbers may be below zero. */
export function parseSigned(raw: string): number | null {
  const text = raw.trim();
  if (!text) return 0;
  const negative = MINUS.test(text);
  const digits = text.replace(MINUS, "").replace(/[\s,]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  if (!Number.isSafeInteger(n)) return null;
  return negative ? -n : n;
}

type Raw = Record<"kassa" | "hisob", Record<MethodKey, string>>;

function rawOf(opening: KassaOpening | null): Raw {
  const str = (pot: Pot | undefined, k: MethodKey) => (pot && pot[k] ? String(pot[k]) : "");
  return {
    kassa: { cash: str(opening?.kassa, "cash"), card: str(opening?.kassa, "card"), bank: str(opening?.kassa, "bank") },
    hisob: { cash: str(opening?.hisob, "cash"), card: str(opening?.hisob, "card"), bank: str(opening?.hisob, "bank") },
  };
}

export function OpeningDialog({ open, onClose, opening }: { open: boolean; onClose: () => void; opening: KassaOpening | null }) {
  const id = useId();
  return (
    <Dialog open={open} onClose={onClose} labelledBy={`${id}-t`} width={560}>
      {open ? <OpeningForm opening={opening} onClose={onClose} titleId={`${id}-t`} /> : null}
    </Dialog>
  );
}

function OpeningForm({ opening, onClose, titleId }: { opening: KassaOpening | null; onClose: () => void; titleId: string }) {
  const set = useSetOpening();
  const [today] = useState(() => tashkentToday());
  const [day, setDay] = useState(opening?.on_day ?? today);
  const [raw, setRaw] = useState<Raw>(() => rawOf(opening));
  const [reason, setReason] = useState("");
  const replace = opening !== null;
  const parsed = {
    kassa: { cash: parseSigned(raw.kassa.cash), card: parseSigned(raw.kassa.card), bank: parseSigned(raw.kassa.bank) },
    hisob: { cash: parseSigned(raw.hisob.cash), card: parseSigned(raw.hisob.card), bank: parseSigned(raw.hisob.bank) },
  };
  const valid = Object.values(parsed).every((pot) => Object.values(pot).every((n) => n !== null));
  const canSubmit = valid && Boolean(day) && (!replace || Boolean(reason.trim()));
  const title = replace ? "Boshlang'ich qoldiqni almashtirish" : "Boshlang'ich qoldiqni kiritish";

  const save = () => {
    if (!valid) return;
    set.mutate(
      { on_day: day, kassa: parsed.kassa as Pot, hisob: parsed.hisob as Pot, replace, reason: reason.trim() },
      { onSuccess: onClose },
    );
  };

  const box = (pot: "kassa" | "hisob", heading: string) => (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-[14px] font-semibold text-ms-fg">{heading}</legend>
      {METHOD_ORDER.map((m) => (
        <Field key={m.key} label={m.label} error={parsed[pot][m.key] === null ? "Butun so'm kiriting (masalan, -150 000)." : null}>
          <TextInput
            aria-label={`${heading}: ${m.label}`}
            inputMode="numeric"
            autoComplete="off"
            suffix="so'm"
            className="tabular-nums"
            value={raw[pot][m.key]}
            onChange={(e) => setRaw((r) => ({ ...r, [pot]: { ...r[pot], [m.key]: e.target.value } }))}
          />
        </Field>
      ))}
    </fieldset>
  );

  return (
    <Frame titleId={titleId} title={title} onClose={onClose} busy={set.isPending} onSubmit={save} submitLabel="Saqlash" canSubmit={canSubmit}>
        <p className="text-[14px] text-ms-fg-2">
          lc-up&apos;dagi Kassa sahifasidagi oltita raqam bir marta kiritiladi. Qolgan hamma narsa shu kundan boshlab hisoblanadi.
          Raqam noldan kichik bo&apos;lishi mumkin.
        </p>
        <Field label="Sana">
          <DateField value={day} onChange={setDay} max={today} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {box("kassa", "Kassada")}
          {box("hisob", "Hisobda")}
        </div>
        {replace ? (
          <Field label="Nega almashtirilmoqda">
            <TextInput value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </Field>
        ) : null}
        <Refusal error={set.error} />
    </Frame>
  );
}

// ── a button that may be closed ──────────────────────────────────────────

/**
 * A button that stays where it is when it cannot be used, greyed, with the reason in its tooltip (a disabled button
 * swallows the pointer, so it is `aria-disabled` instead and does nothing).
 */
export function GatedButton({
  reason,
  onClick,
  primary = false,
  className,
  children,
}: {
  reason: string | null;
  onClick: () => void;
  primary?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const closed = Boolean(reason);
  const button = (
    <button
      type="button"
      aria-disabled={closed || undefined}
      onClick={closed ? undefined : onClick}
      className={cn(
        buttonClass({ variant: primary ? "primary" : "secondary", className }),
        closed && "cursor-not-allowed opacity-60",
      )}
    >
      {children}
      {closed ? <span className="sr-only">: {reason}</span> : null}
    </button>
  );
  return closed ? (
    <Tooltip label={reason ?? ""} wrap className={className?.includes("w-full") ? "w-full" : undefined}>
      {button}
    </Tooltip>
  ) : (
    button
  );
}

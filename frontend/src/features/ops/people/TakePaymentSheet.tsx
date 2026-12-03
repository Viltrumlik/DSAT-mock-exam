"use client";

import { useId, useState, type FormEvent } from "react";
import { useToast } from "@/components/ToastProvider";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";
import type { EnterableKind, LedgerSeat } from "@/features/finance/billingApi";
import { useEnterMoney, useLedgerAccount } from "@/features/finance/billingHooks";
import { Button, Field, MoneyInput, Segmented, Select, Sheet, TextInput, balanceVerdict, chipClass, signedAmount, verdictText } from "@/features/console/ui";
import { todayIso } from "@/features/ops/classrooms/seatsApi";
import { pickedMethod, useOfferedMethods } from "@/features/office/methods";
import { ReasonChoices } from "@/features/office/ReasonChoices";

/**
 * Take payment from the student's profile (StudentProfile board, state "Sheet open", 22 Nov 2026): the ledger's
 * own entry form (`POST /billing/accounts/<id>/entries/`, the Ledger tab's `EntryForm`) as a side sheet. The same
 * sheet takes a refund or an adjustment from the profile's ⋮, each behind the permission the server asks for.
 *
 * A student in two groups is asked which one (lc-up asks too); with one group it is that one. The group is saved on
 * the payment itself (its seat, owner 22 Nov 2026: "Ha, bog'lansin"), so the note stays the person's own. The amount chips
 * are the account's own numbers — its debt, the chosen group's month — and the balance it will leave is said before
 * saving. One request id per open sheet: a double click or a retry is one row.
 */

const TITLE: Record<EnterableKind, string> = { payment: "To'lov qabul qilish", refund: "Qaytarish", adjust: "Tuzatish" };

/** lc-up's stored names, shown as they are (the finance pages' `methodLabel` says the same words). */
const METHODS = [
  { value: "Naqd pul", label: "Naqd pul" },
  { value: "Plastik karta", label: "Plastik karta" },
  { value: "Bank hisobi", label: "Bank hisobi" },
] as const;

type Method = (typeof METHODS)[number]["value"];

/** The seats a payment can be for: every group the student has not left. */
const live = (seats: LedgerSeat[]) => seats.filter((s) => s.state !== "left");

const monthPrice = (seat: LedgerSeat | undefined) =>
  seat ? (seat.personal_price === null || seat.personal_price === undefined ? seat.price : seat.personal_price) : 0;

export function TakePaymentSheet({
  open,
  onClose,
  accountId,
  name,
  kind = "payment",
  groupName,
}: {
  open: boolean;
  onClose: () => void;
  accountId: number;
  name: string;
  kind?: EnterableKind;
  /** Opened from a group card: that group is chosen already. */
  groupName?: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={TITLE[kind]}>
      {open ? <PaymentForm accountId={accountId} name={name} kind={kind} groupName={groupName} onClose={onClose} /> : null}
    </Sheet>
  );
}

function PaymentForm({
  accountId,
  name,
  kind,
  groupName,
  onClose,
}: {
  accountId: number;
  name: string;
  kind: EnterableKind;
  groupName?: string;
  onClose: () => void;
}) {
  const { push } = useToast();
  const account = useLedgerAccount(accountId);
  const enter = useEnterMoney(accountId);
  const [requestId] = useState(() => crypto.randomUUID());
  const [today] = useState(todayIso);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<Method>(METHODS[0].value);
  // Only the methods Sozlamalar › To'lov turlari leaves on.
  const methods = useOfferedMethods(METHODS);
  const payWith = pickedMethod(method, methods) as Method;
  const [direction, setDirection] = useState<"1" | "-1">("1");
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const refundReasons = useId();
  const [picked, setPicked] = useState<string | null>(groupName ?? null);

  if (account.isPending) return <p className="text-[14px] text-ms-fg-3">Hisob yuklanmoqda…</p>;
  if (account.isError || !account.data) {
    return (
      <p role="alert" className="rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3 py-2.5 text-[14px] text-ms-critical-fg">
        Xatolik yuz berdi: hisob yuklanmadi.{" "}
        <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={() => void account.refetch()}>
          Qayta urinish
        </button>
      </p>
    );
  }

  const ledger = account.data;
  const seats = live(ledger.seats);
  const asks = seats.length > 1 && kind !== "adjust";
  // A group card's name is the class's; the ledger's seat may carry lc-up's name for it. No match: ask.
  const chosen = seats.some((s) => s.group_name === picked) ? picked : null;
  const group = asks ? chosen : seats.length === 1 ? seats[0].group_name : null;
  const seat = seats.find((s) => s.group_name === group);
  const adjusting = kind === "adjust";
  const change = amount === null ? null : kind === "payment" ? amount : kind === "refund" ? -amount : amount * Number(direction);
  const after = change === null ? null : ledger.balance + change;
  const debt = ledger.balance < 0 ? -ledger.balance : 0;
  const month = monthPrice(seat);
  const chips = kind === "payment"
    ? [
        debt > 0 ? { label: "Qarz", value: debt } : null,
        month > 0 ? { label: "1 oy", value: month } : null,
        debt > 0 && month > 0 ? { label: "Qarz + 1 oy", value: debt + month } : null,
      ].filter((c): c is { label: string; value: number } => c !== null)
    : [];
  const missingGroup = asks && !group;
  const missingReason = adjusting && !note.trim();
  const canSave = change !== null && Boolean(day) && !missingGroup && !missingReason && !enter.isPending;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave || amount === null || change === null) return;
    const written = note.trim().slice(0, 300);
    enter.mutate(
      {
        kind,
        amount: adjusting ? change : amount,
        day,
        method: adjusting ? "" : payWith,
        note: written,
        request_id: requestId,
        // A payment or a refund is for one group; the server asks for it when there are two or more.
        ...(!adjusting && seat ? { seat: seat.id } : {}),
      },
      {
        onSuccess: () => {
          push({ tone: "success", message: kind === "payment" ? `${name}: to'lov saqlandi.` : kind === "refund" ? "Qaytarish saqlandi." : "Balans o'zgartirildi." });
          onClose();
        },
      },
    );
  };

  return (
    <form onSubmit={save} aria-label={TITLE[kind]} className="flex flex-col gap-5">
      <p className="-mt-1 text-[13px] text-ms-fg-3">
        {name}
        {group ? ` · ${group}` : ""}
      </p>
      {asks ? (
        <Field label="Guruh" error={missingGroup && amount !== null ? "To'lov qaysi guruh uchun ekanini tanlang." : null}>
          <Select<string>
            value={chosen}
            onChange={setPicked}
            placeholder="Guruhni tanlang"
            options={seats.map((s) => ({ value: s.group_name, label: s.group_name }))}
          />
        </Field>
      ) : null}
      <Field label="Summa">
        <MoneyInput value={amount} onChange={setAmount} />
      </Field>
      {chips.length ? (
        <div className="-mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Summalar">
          {chips.map((c) => (
            <button key={c.label} type="button" className={chipClass(amount === c.value)} onClick={() => setAmount(c.value)}>
              {c.label} {signedAmount(c.value)}
            </button>
          ))}
        </div>
      ) : null}
      {adjusting ? (
        <Field label="Yo'nalish">
          <Segmented<"1" | "-1">
            label="Yo'nalish"
            value={direction}
            onChange={setDirection}
            options={[
              { value: "1", label: "Balansni oshiradi" },
              { value: "-1", label: "Balansni kamaytiradi" },
            ]}
          />
        </Field>
      ) : (
        <div className="flex flex-col gap-1.5">
          <span className="text-[14px] font-medium leading-5 text-ms-fg">To&apos;lov usuli</span>
          <Segmented<Method> label="To'lov usuli" value={payWith} onChange={setMethod} options={methods.map((m) => ({ value: m.value, label: m.label }))} />
        </div>
      )}
      <Field label="Sana">
        <TextInput type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
      </Field>
      <Field label={adjusting ? "Sabab" : "Izoh"} optional={!adjusting}>
        <TextInput maxLength={300} value={note} list={kind === "refund" ? refundReasons : undefined} onChange={(e) => setNote(e.target.value)} />
        {kind === "refund" ? <ReasonChoices kind="qaytarish" id={refundReasons} value={note} onPick={setNote} className="mt-2" /> : null}
      </Field>
      {after === null ? null : (
        <p className="rounded-ms-ctl bg-ms-surface px-3.5 py-3 text-[14px] text-ms-fg">
          Qoldiq, so&apos;m: <b className={cn("tabular-nums", verdictText(balanceVerdict(after)))}>{signedAmount(after)}</b>
        </p>
      )}
      {enter.error ? (
        <p role="alert" className="text-[14px] text-ms-critical-fg">
          {formatApiErrorForToast(enter.error)}
        </p>
      ) : null}
      <div className="flex justify-end gap-2 border-t border-ms-border pt-4">
        <Button variant="ghost" onClick={onClose} disabled={enter.isPending}>
          Bekor qilish
        </Button>
        <Button type="submit" variant="primary" disabled={!canSave} state={enter.isPending ? "busy" : "idle"} busyLabel="Saqlanmoqda…">
          {kind === "payment" && amount ? `${signedAmount(amount)} so'm qabul qilish` : kind === "refund" ? "Qaytarishni saqlash" : kind === "adjust" ? "Tuzatishni saqlash" : "To'lov qabul qilish"}
        </Button>
      </div>
    </form>
  );
}

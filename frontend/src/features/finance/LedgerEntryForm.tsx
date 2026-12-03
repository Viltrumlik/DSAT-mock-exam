"use client";

import { useState, type FormEvent } from "react";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";
import { uzMoney } from "@/features/console/ui";
import { Btn, CONTROL, BOX } from "./FinancePanels";
import type { EnterableKind, LedgerSeat } from "./billingApi";
import { useEnterMoney, useSetSeatPrice, useVoidEntry } from "./billingHooks";
import { pickedMethod, useOfferedMethods } from "@/features/office/methods";

/**
 * Entering money on a person's page in the Ledger tab, and taking it back. Shown only once the server says
 * the form is open, which is never while lc-up is still where money is entered.
 *
 * A form keeps one request id for as long as it is open, so a double click, or a retry after a lost answer,
 * is one row on the server. The balance it will leave is shown before saving: a slipped digit is the mistake
 * this page exists to catch.
 */

/** lc-up's own names: the stored value is the word the desk reads. */
const METHODS = [
  { value: "Naqd pul", label: "Naqd pul" },
  { value: "Plastik karta", label: "Plastik karta" },
  { value: "Bank hisobi", label: "Bank hisobi" },
];

const SAVE_LABEL: Record<EnterableKind, string> = {
  payment: "To'lovni saqlash",
  refund: "Qaytarishni saqlash",
  adjust: "Tuzatishni saqlash",
};

export const ENTER_LABEL: Record<EnterableKind, string> = {
  payment: "To'lov qabul qilish",
  refund: "Qaytarish kiritish",
  adjust: "Tuzatish kiritish",
};

const LABEL = "flex flex-col gap-1 text-[12px] text-ms-fg-3";

/** Whole so'm above zero, however it was grouped; null for anything else. */
export function parseAmount(raw: string): number | null {
  const digits = raw.replace(/[\s,]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const amount = Number(digits);
  return amount > 0 && Number.isSafeInteger(amount) ? amount : null;
}

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const date = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${date}`;
}

function Refusal({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-[13px] text-ms-critical-fg">
      {formatApiErrorForToast(error)}
    </p>
  );
}

export function EntryForm({
  accountId,
  balance,
  kind,
  seats = [],
  leastPayment,
  onClose,
}: {
  accountId: number;
  balance: number;
  kind: EnterableKind;
  /** The account's seats: a payment or a refund is for one group (owner, 22 Nov 2026: "Ha, bog'lansin"). */
  seats?: readonly LedgerSeat[];
  /** Paying per lesson: the least one payment may be (owner, 22 Nov 2026: 160,000; a new student's first, 500,000). */
  leastPayment?: number;
  onClose: () => void;
}) {
  const enter = useEnterMoney(accountId);
  const [requestId] = useState(() => crypto.randomUUID());
  const [today] = useState(localToday);
  const [raw, setRaw] = useState("");
  const [method, setMethod] = useState(METHODS[0].value);
  // Only the methods Sozlamalar › To'lov turlari leaves on.
  const methods = useOfferedMethods(METHODS);
  const chosen = pickedMethod(method, methods);
  const [direction, setDirection] = useState("1");
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [seatId, setSeatId] = useState("");

  const amount = parseAmount(raw);
  const adjusting = kind === "adjust";
  // One group: that one. Two or more: the person chooses (the server refuses a payment without one).
  const live = seats.filter((s) => s.state !== "left");
  const asksGroup = !adjusting && live.length > 1;
  const seat = adjusting ? undefined : asksGroup ? live.find((s) => String(s.id) === seatId) : live[0];
  const change =
    amount === null ? null : kind === "payment" ? amount : kind === "refund" ? -amount : amount * Number(direction);
  const belowLeast = kind === "payment" && leastPayment !== undefined && amount !== null && amount < leastPayment;
  const canSave =
    change !== null &&
    Boolean(day) &&
    !(adjusting && !note.trim()) &&
    !(asksGroup && !seat) &&
    !belowLeast &&
    !enter.isPending;

  function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave || amount === null || change === null) return;
    enter.mutate(
      {
        kind,
        amount: adjusting ? change : amount,
        day,
        method: adjusting ? "" : chosen,
        note: note.trim(),
        request_id: requestId,
        ...(seat ? { seat: seat.id } : {}),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <form onSubmit={save} aria-label={ENTER_LABEL[kind]} className={cn(BOX, "space-y-2 px-3 py-3")}>
      <div className="flex flex-wrap items-end gap-3">
        <label className={LABEL}>
          Summa, so&apos;m
          <input
            aria-label="Summa"
            inputMode="numeric"
            autoComplete="off"
            className={cn(CONTROL, "w-40 tabular-nums")}
            value={raw}
            onChange={(event) => setRaw(event.target.value)}
          />
        </label>
        {adjusting ? (
          <label className={LABEL}>
            Yo&apos;nalish
            <select aria-label="Yo'nalish" className={CONTROL} value={direction} onChange={(event) => setDirection(event.target.value)}>
              <option value="1">Balansni oshiradi</option>
              <option value="-1">Balansni kamaytiradi</option>
            </select>
          </label>
        ) : (
          <label className={LABEL}>
            To&apos;lov usuli
            <select aria-label="To'lov usuli" className={CONTROL} value={chosen} onChange={(event) => setMethod(event.target.value)}>
              {methods.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
        )}
        {asksGroup ? (
          <label className={LABEL}>
            Guruh
            <select aria-label="Guruh" className={CONTROL} value={seatId} onChange={(event) => setSeatId(event.target.value)}>
              <option value="">Guruhni tanlang</option>
              {live.map((item) => (
                <option key={item.id} value={String(item.id)}>{item.group_name}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={LABEL}>
          Sana
          <input aria-label="Sana" type="date" max={today} className={CONTROL} value={day} onChange={(event) => setDay(event.target.value)} />
        </label>
        <label className={cn(LABEL, "min-w-[14rem] flex-1")}>
          {adjusting ? "Sabab (majburiy)" : "Izoh"}
          <input
            aria-label={adjusting ? "Sabab" : "Izoh"}
            maxLength={300}
            className={CONTROL}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>
      {change === null ? null : (
        <p className="text-[13px] text-ms-fg">Saqlangandan keyingi balans: {uzMoney(balance + change)}</p>
      )}
      {kind === "payment" && leastPayment !== undefined ? (
        <p className={cn("text-[12px]", belowLeast ? "text-ms-critical-fg" : "text-ms-fg-3")}>
          Bir to&apos;lov kamida {uzMoney(leastPayment)}.
        </p>
      ) : null}
      <Refusal error={enter.error} />
      <div className="flex flex-wrap gap-1">
        <Btn primary type="submit" disabled={!canSave}>
          {enter.isPending ? "Saqlanmoqda…" : SAVE_LABEL[kind]}
        </Btn>
        <Btn onClick={onClose} disabled={enter.isPending}>Bekor qilish</Btn>
      </div>
    </form>
  );
}

/** Whole so'm, zero being a grant; null for anything else. */
function parsePrice(raw: string): number | null {
  const digits = raw.replace(/[\s,]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const price = Number(digits);
  return Number.isSafeInteger(price) ? price : null;
}

/** What a new personal price writes again (`billing.ledger.set_personal_price`), by how the seat is billed: paying
 * per lesson, nothing already written (the first month neither); paying by the month, this month's charge. */
function priceNote(rule: LedgerSeat["rule"]): string {
  if (rule === "lesson") {
    return "Yozib bo'lingan summalar eski narxda qoladi, birinchi oy ham. Keyingi darsdan boshlab yangi narx olinadi.";
  }
  if (rule === "month") return "Shu oyning summasi yangi narxda qayta yoziladi.";
  return "Hali hech narsa yechilmagan: birinchi yechishda yangi narx olinadi.";
}

/** A student's own price. Open while lc-up runs, unlike entering money: it only touches this ledger. */
export function SeatPriceForm({ seat, onClose }: { seat: LedgerSeat; onClose: () => void }) {
  const setPrice = useSetSeatPrice();
  const [raw, setRaw] = useState("");
  const [reason, setReason] = useState("");
  const price = parsePrice(raw);
  const hasReason = Boolean(reason.trim()) && !setPrice.isPending;

  function save(next: number | null) {
    setPrice.mutate({ id: seat.id, price: next, reason: reason.trim() }, { onSuccess: onClose });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (hasReason && price !== null) save(price);
  }

  return (
    <form onSubmit={submit} className={cn(BOX, "my-1 space-y-2 px-3 py-3")}>
      <div className="flex flex-wrap items-end gap-3">
        <label className={LABEL}>
          Shaxsiy narx, so&apos;m (0 — grant)
          <input
            aria-label="Shaxsiy narx, so'm"
            inputMode="numeric"
            autoComplete="off"
            className={cn(CONTROL, "w-40 tabular-nums")}
            value={raw}
            onChange={(event) => setRaw(event.target.value)}
          />
        </label>
        <label className={cn(LABEL, "min-w-[14rem] flex-1")}>
          Sabab (majburiy)
          <input
            aria-label="Nega bu narx?"
            maxLength={300}
            className={CONTROL}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </div>
      <p className="text-[12px] text-ms-fg-3">{priceNote(seat.rule)}</p>
      <Refusal error={setPrice.error} />
      <div className="flex flex-wrap gap-1">
        <Btn primary type="submit" disabled={!hasReason || price === null}>
          {setPrice.isPending ? "Saqlanmoqda…" : "Narxni saqlash"}
        </Btn>
        {seat.personal_price === null ? null : (
          <Btn onClick={() => save(null)} disabled={!hasReason}>Guruh narxiga qaytarish</Btn>
        )}
        <Btn onClick={onClose} disabled={setPrice.isPending}>Bekor qilish</Btn>
      </div>
    </form>
  );
}

export function VoidForm({ entryId, onClose }: { entryId: number; onClose: () => void }) {
  const voidEntry = useVoidEntry();
  const [reason, setReason] = useState("");
  const canSave = Boolean(reason.trim()) && !voidEntry.isPending;

  function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    voidEntry.mutate({ id: entryId, reason: reason.trim() }, { onSuccess: onClose });
  }

  return (
    <form onSubmit={save} className="space-y-2 whitespace-normal py-1">
      <input
        aria-label="Yozuv nega bekor qilinmoqda?"
        placeholder="Yozuv nega bekor qilinmoqda?"
        maxLength={300}
        className={cn(CONTROL, "w-full max-w-md")}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <Refusal error={voidEntry.error} />
      <div className="flex flex-wrap gap-1">
        <Btn primary type="submit" disabled={!canSave}>
          {voidEntry.isPending ? "Bekor qilinmoqda…" : "Yozuvni bekor qilish"}
        </Btn>
        <Btn onClick={onClose} disabled={voidEntry.isPending}>Yozuvni qoldirish</Btn>
      </div>
    </form>
  );
}

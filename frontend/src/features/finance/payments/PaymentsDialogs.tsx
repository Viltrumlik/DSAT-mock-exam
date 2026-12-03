"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { Button, Combobox, Dialog, ErrorState, Field, LoadingState, buttonClass, uzMoney } from "@/features/console/ui";
import { useLedgerAccounts } from "@/features/finance/billingHooks";
import { TakePaymentSheet } from "@/features/ops/people/TakePaymentSheet";
import { TABLE, TD, TD_R, TH, TH_R, TR, day, methodLabel } from "../FinancePanels";
import { signedPayment, type PaymentRow } from "../api/payments";

// ── "To'lovlar hisoboti" ─────────────────────────────────────────────────

export interface MethodTotal {
  method: string;
  paid: number;
  refunded: number;
  net: number;
  count: number;
}

/** The rows on screen, summed by method: what came in, what went back, and the rest — most money first. */
export function totalsByMethod(rows: readonly PaymentRow[]): MethodTotal[] {
  const by = new Map<string, MethodTotal>();
  for (const p of rows) {
    const method = methodLabel(p.method);
    const t = by.get(method) ?? { method, paid: 0, refunded: 0, net: 0, count: 0 };
    const value = signedPayment(p);
    if (p.kind === "refund") t.refunded += -value;
    else t.paid += value;
    t.net += value;
    t.count += 1;
    by.set(method, t);
  }
  return [...by.values()].sort((a, b) => b.net - a.net);
}

export function PaymentsReportDialog({
  open,
  onClose,
  rows,
  from,
  to,
  fullReportHref,
}: {
  open: boolean;
  onClose: () => void;
  rows: readonly PaymentRow[];
  from: string;
  to: string;
  /** "To'liq hisobot" (Kassa › Hisobotlar), for whoever may open it. */
  fullReportHref?: string;
}) {
  const id = useId();
  const totals = useMemo(() => totalsByMethod(rows), [rows]);
  const sum = totals.reduce((s, t) => ({ paid: s.paid + t.paid, refunded: s.refunded + t.refunded, net: s.net + t.net, count: s.count + t.count }), {
    paid: 0,
    refunded: 0,
    net: 0,
    count: 0,
  });
  return (
    <Dialog open={open} onClose={onClose} labelledBy={id} width={640}>
      <h2 id={id} className="border-b border-ms-border px-[22px] py-4 text-[18px] font-bold text-ms-fg">
        To&apos;lovlar hisoboti
        <span className="block text-[13px] font-normal text-ms-fg-3">
          {day(from)} – {day(to)} · filtrlangan ro&apos;yxat bo&apos;yicha
        </span>
      </h2>
      <div className="overflow-auto px-[22px] py-4">
        <table className={TABLE}>
          <caption className="sr-only">To&apos;lov usullari bo&apos;yicha</caption>
          <thead>
            <tr>
              <th scope="col" className={TH}>To&apos;lov usuli</th>
              <th scope="col" className={TH_R}>Soni</th>
              <th scope="col" className={TH_R}>To&apos;lovlar</th>
              <th scope="col" className={TH_R}>Qaytarishlar</th>
              <th scope="col" className={TH_R}>Sof</th>
            </tr>
          </thead>
          <tbody>
            {totals.length === 0 ? (
              <tr data-empty-row>
                <td colSpan={5}>Ma&apos;lumot topilmadi</td>
              </tr>
            ) : null}
            {totals.map((t) => (
              <tr key={t.method} className={TR}>
                <td className={TD}>{t.method}</td>
                <td className={TD_R}>{t.count}</td>
                <td className={TD_R}>{uzMoney(t.paid)}</td>
                <td className={TD_R}>{uzMoney(t.refunded)}</td>
                <td className={cn(TD_R, "font-semibold")}>{uzMoney(t.net)}</td>
              </tr>
            ))}
            {totals.length ? (
              <tr className={cn(TR, "font-semibold")} data-total-row>
                <td className={TD}>Jami</td>
                <td className={TD_R}>{sum.count}</td>
                <td className={TD_R}>{uzMoney(sum.paid)}</td>
                <td className={TD_R}>{uzMoney(sum.refunded)}</td>
                <td className={TD_R}>{uzMoney(sum.net)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-ms-border bg-ms-surface px-5 py-3.5">
        {fullReportHref ? (
          <Link href={fullReportHref} prefetch={false} className={buttonClass({ variant: "ghost" })}>
            To&apos;liq hisobot
          </Link>
        ) : null}
        <Button variant="secondary" onClick={onClose}>
          Yopish
        </Button>
      </div>
    </Dialog>
  );
}

// ── "To'lov qilish" ──────────────────────────────────────────────────────

/**
 * "To'lov qilish" from the list: the profile's own take-payment sheet (`TakePaymentSheet`), which needs a student, so a
 * student is picked first from the ledger's accounts.
 */
export function TakePaymentFlow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(null);
  const client = useQueryClient();
  const done = () => {
    setPicked(null);
    // The sheet refreshes the ledger's queries; the list here is the payments' own.
    void client.invalidateQueries({ queryKey: ["finance", "payments"] });
  };
  return (
    <>
      <PickStudentDialog
        open={open && picked === null}
        onClose={onClose}
        onPick={(account) => {
          setPicked(account);
          onClose();
        }}
      />
      {picked ? <TakePaymentSheet open onClose={done} accountId={picked.id} name={picked.name} /> : null}
    </>
  );
}

function PickStudentDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (a: { id: number; name: string }) => void }) {
  const id = useId();
  return (
    <Dialog open={open} onClose={onClose} labelledBy={id} width={480}>
      <h2 id={id} className="border-b border-ms-border px-[22px] py-4 text-[18px] font-bold text-ms-fg">
        To&apos;lov qilish
      </h2>
      <div className="flex flex-col gap-4 px-[22px] py-4">{open ? <PickStudent onPick={onPick} /> : null}</div>
      <div className="flex items-center justify-end gap-2 border-t border-ms-border bg-ms-surface px-5 py-3.5">
        <Button variant="ghost" onClick={onClose}>
          Bekor qilish
        </Button>
      </div>
    </Dialog>
  );
}

function PickStudent({ onPick }: { onPick: (a: { id: number; name: string }) => void }) {
  const q = useLedgerAccounts("current");
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState what="talabalar ro'yxati" onRetry={() => void q.refetch()} />;
  const accounts = q.data;
  const options = accounts.map((a) => ({ value: String(a.id), label: a.name, sub: a.phone || undefined, meta: uzMoney(a.balance) }));
  return (
    <Field label="Talaba">
      <Combobox
        value={null}
        options={options}
        placeholder="Ism orqali qidirish"
        noun="talaba"
        onChange={(v) => {
          const a = accounts.find((x) => String(x.id) === v);
          if (a) onPick({ id: a.id, name: a.name });
        }}
      />
    </Field>
  );
}

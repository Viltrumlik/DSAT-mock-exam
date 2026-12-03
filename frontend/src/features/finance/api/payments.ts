"use client";

import { useQueries } from "@tanstack/react-query";
import { financeApi, type MonthPayment } from "@/features/finance/financeApi";
import { financeKeys } from "@/features/finance/financeHooks";

/**
 * lc-up's Moliya › To'lovlar, from the list the old "To'lovlar" tab reads (`GET /lcup/finance/payments/?month=`: lc-up's
 * payments before the cutover, the ledger's after). That endpoint takes one month, so a Dan–gacha range reads each
 * month it touches (each cached as the old tab caches it) and keeps the days inside the range.
 *
 * Fields the list does not send yet (teachers, who took it, a note) are read when present and shown as "—" otherwise.
 */
export type PaymentRow = MonthPayment & {
  teachers?: string[];
  created_by?: string;
  note?: string;
};

/** The most months one range may read. */
export const MAX_MONTHS = 12;

/** "2026-11-20" .. "2027-01-03" → ["2026-11", "2026-12", "2027-01"]; [] when `to` is before `from`. */
export function monthsBetween(from: string, to: string): string[] {
  if (!from || !to || to < from) return [];
  const out: string[] = [];
  let [year, month] = from.slice(0, 7).split("-").map(Number);
  const last = to.slice(0, 7);
  for (;;) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    out.push(key);
    if (key >= last || out.length > MAX_MONTHS) break;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return out;
}

/** A refund is money going back out: below zero, in the rows and in the total. */
export function signedPayment(p: { kind: string; amount: number }): number {
  return p.kind === "refund" ? -Math.abs(p.amount) || 0 : p.amount;
}

export function usePaymentsRange(from: string, to: string) {
  const months = monthsBetween(from, to);
  const tooLong = months.length > MAX_MONTHS;
  const results = useQueries({
    queries: (tooLong ? [] : months).map((month) => ({
      queryKey: financeKeys.payments(month),
      queryFn: () => financeApi.payments(month),
    })),
  });
  const isLoading = results.some((r) => r.isLoading);
  const error = results.find((r) => r.error)?.error ?? null;
  const data =
    isLoading || error || tooLong
      ? undefined
      : (results.flatMap((r) => (r.data ?? []) as PaymentRow[]).filter((p) => p.date >= from && p.date <= to) as PaymentRow[]);
  return {
    data,
    isLoading,
    error,
    tooLong,
    refetch: () => Promise.all(results.map((r) => r.refetch())),
  };
}

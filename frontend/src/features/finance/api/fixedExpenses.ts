"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import type { ExpenseRow } from "../expensesApi";

/**
 * O'zgarmas xarajatlar (`backend/billing/views_moliya.py`, moliya/API.md): the expenses that come back every month —
 * rent, internet — each with whether the month picked is paid. "Shu oy to'landi" writes an ordinary expense, so it
 * shows in O'zgaruvchi xarajatlar and in the kassa like any other. The definitions may be kept before the cutover;
 * paying waits for it (403 with the server's Uzbek text).
 */

/** lc-up's "Qayerdan olinganligi": the kassa or the account. Fixed by the API, so not fetched. */
export const SOURCES = [
  { value: "kassa", label: "Kassa" },
  { value: "hisob", label: "Hisob" },
] as const;

export type MoneySource = (typeof SOURCES)[number]["value"];

export function sourceLabel(value: string | null | undefined): string {
  return SOURCES.find((s) => s.value === value)?.label ?? (value || "—");
}

export interface FixedPaid {
  expense_id: number;
  day: string;
  amount: number;
  method: string;
  source: string;
}

export interface FixedRow {
  id: number;
  name: string;
  amount: number;
  category: { id: number; name: string };
  retired: boolean;
  /** The month's live payment, or null while it is unpaid. */
  paid: FixedPaid | null;
}

export interface FixedListing {
  month: string;
  rows: FixedRow[];
  total: number;
  paid_total: number;
  unpaid_count: number;
}

export interface PayFixed {
  month: string;
  day?: string;
  amount?: number;
  method: string;
  source?: string;
  spent_by?: number;
  request_id: string;
}

const ROOT = ["billing", "fixed-expenses"] as const;

export const fixedKeys = {
  list: (month: string) => [...ROOT, "list", month] as const,
};

export const fixedApi = {
  async list(month: string): Promise<FixedListing> {
    return (await api.get<FixedListing>("/billing/fixed-expenses/", { params: { month } })).data;
  },
  async add(body: { name: string; category: number; amount: number }): Promise<FixedRow> {
    return (await api.post<FixedRow>("/billing/fixed-expenses/", body)).data;
  },
  async change(id: number, body: { name?: string; amount?: number; category?: number; retired?: boolean }): Promise<FixedRow> {
    return (await api.patch<FixedRow>(`/billing/fixed-expenses/${id}/`, body)).data;
  },
  async pay(id: number, body: PayFixed): Promise<ExpenseRow> {
    return (await api.post<ExpenseRow>(`/billing/fixed-expenses/${id}/pay/`, body)).data;
  },
};

export function useFixedExpenses(month: string) {
  return useQuery({ queryKey: fixedKeys.list(month), queryFn: () => fixedApi.list(month) });
}

/** A change reads the fixed list again; a payment is also a new expense, so the expense lists are read again too. */
function useFixedChange<A, R>(call: (args: A) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ROOT }),
        client.invalidateQueries({ queryKey: ["billing", "expenses"] }),
      ]);
    },
  });
}

export const useAddFixed = () => useFixedChange((body: { name: string; category: number; amount: number }) => fixedApi.add(body));
export const useChangeFixed = () =>
  useFixedChange(({ id, ...body }: { id: number; name?: string; amount?: number; category?: number; retired?: boolean }) =>
    fixedApi.change(id, body),
  );
export const usePayFixed = () => useFixedChange(({ id, ...body }: PayFixed & { id: number }) => fixedApi.pay(id, body));

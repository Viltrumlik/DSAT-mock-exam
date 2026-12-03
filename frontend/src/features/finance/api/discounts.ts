"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * A student's dated discounts, lc-up's "Chegirma" (moliya/API.md, plan decision 4): per seat, an amount or a percent
 * off the monthly charge for every month its dates touch, with a reason and whether it touches the teacher's share.
 * Reading needs `view_money`; giving and cancelling need `manage_expenses` and, until the cutover, are refused with a
 * 403 in Uzbek. They change charges only once our ledger bills.
 */

export type DiscountState = "active" | "waiting" | "ended" | "cancelled";

export interface DiscountRow {
  id: number;
  seat_id: number;
  account_id: number;
  group: string;
  /** Exactly one of `amount` (so'm) and `percent` is set. */
  amount: number | null;
  percent: number | null;
  reason: string;
  teacher_share: boolean;
  starts: string;
  ends: string;
  state: DiscountState;
  state_label: string;
  created_by: string;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by: string;
  cancel_reason: string;
}

export interface NewDiscount {
  seat: number;
  amount?: number;
  percent?: number;
  reason: string;
  starts: string;
  ends: string;
  teacher_share: boolean;
  request_id: string;
}

export const discountKeys = {
  account: (accountId: number) => ["billing", "discounts", accountId] as const,
};

export const discountsApi = {
  async list(accountId: number): Promise<DiscountRow[]> {
    return (await api.get<{ rows: DiscountRow[] }>("/billing/discounts/", { params: { account: accountId } })).data.rows;
  },
  async add(body: NewDiscount): Promise<DiscountRow> {
    return (await api.post<DiscountRow>("/billing/discounts/", body)).data;
  },
  async cancel(id: number, reason: string): Promise<DiscountRow> {
    return (await api.post<DiscountRow>(`/billing/discounts/${id}/cancel/`, { reason })).data;
  },
};

export function useDiscounts(accountId: number) {
  return useQuery({ queryKey: discountKeys.account(accountId), queryFn: () => discountsApi.list(accountId) });
}

/** A discount given or cancelled rewrites this month's charge: the discounts and the student's ledger are read again. */
function useDiscountChange<A, R>(call: (args: A) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: call, onSuccess: () => client.invalidateQueries({ queryKey: ["billing"] }) });
}

export const useAddDiscount = () => useDiscountChange((body: NewDiscount) => discountsApi.add(body));
export const useCancelDiscount = () =>
  useDiscountChange(({ id, reason }: { id: number; reason: string }) => discountsApi.cancel(id, reason));

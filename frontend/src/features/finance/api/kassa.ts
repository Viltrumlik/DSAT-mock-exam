"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * lc-up's Moliya › Kassa (`moliya/API.md`, part 3 of leaving lc-up): the six balances, the period's Kirim and Chiqim by
 * method, and the transfers between the kassa and the account. Reading needs `view_money`; a transfer needs
 * `manage_expenses`; the opening is the owner's (`manage_staff`). Before the cutover every write is refused with 403
 * and an Uzbek `detail`, and `moliya/meta/` says `open: false`. Whole so'm.
 */

export type MethodKey = "cash" | "card" | "bank";
export type Pot = Record<MethodKey, number>;
export type TransferKind = "olish" | "qoyish" | "hisobga" | "konvert";

export interface MoliyaMeta {
  staff: { id: number; name: string }[];
  methods: { value: string; label: string; key: MethodKey }[];
  sources: { value: string; label: string }[];
  transfer_kinds: { value: TransferKind; label: string }[];
  /** Holds `manage_expenses`: may enter and void transfers. */
  can_manage: boolean;
  /** Holds `manage_staff`: may enter (or replace) the kassa's opening. */
  can_set_opening: boolean;
  /** The cutover is done: money is written here, not in lc-up. */
  open: boolean;
  me: number;
}

export interface KassaOpening {
  on_day: string;
  kassa: Pot;
  hisob: Pot;
  entered_by: string;
  entered_at: string;
  replaced: { on_day: string; kassa: Pot; hisob: Pot; entered_by: string; entered_at: string; replaced_at: string; replaced_by: string; reason: string }[];
}

export interface KassaBalance {
  method: string;
  key: MethodKey;
  kassa: number | null;
  hisob: number | null;
}

export interface KirimLine {
  method: string;
  key: MethodKey;
  payments: number;
  refunds: number;
  income: number;
  total: number;
  percent: number;
}

export interface ChiqimLine {
  method: string;
  key: MethodKey;
  expenses: number;
  salaries: number;
  kassa: number;
  hisob: number;
  total: number;
  percent: number;
}

export interface TransferRow {
  id: number;
  day: string;
  amount: number;
  kind: TransferKind;
  kind_label: string;
  method: string;
  /** No longer used (owner 2026-12-02: konvert takes the kassa's money into an envelope); always null. */
  to_method: string | null;
  /** Who entered it: lc-up's "HODIM". */
  staff: { id: number | null; name: string } | null;
  reason: string;
  created_by: string;
  created_at: string;
  voided_at: string | null;
  voided_by: string;
  void_reason: string;
}

export interface KassaReport {
  from: string;
  to: string;
  as_of: string;
  opening: KassaOpening | null;
  /** Null until the opening is entered (or before its day): the page shows "—". */
  balances: KassaBalance[] | null;
  kirim: { total: number; by_method: KirimLine[] };
  chiqim: { total: number; by_method: ChiqimLine[] };
  transfers: { rows: TransferRow[]; count: number; truncated: boolean; total: number };
}

export interface KassaFilter {
  from: string;
  to: string;
  kind: TransferKind | "";
}

export interface NewTransfer {
  kind: TransferKind;
  day: string;
  amount: number;
  method: string;
  reason: string;
  request_id: string;
}

export interface OpeningBody {
  on_day: string;
  kassa: Pot;
  hisob: Pot;
  replace: boolean;
  reason: string;
}

const ROOT = ["billing", "moliya"] as const;

export const kassaKeys = {
  meta: [...ROOT, "meta"] as const,
  kassa: (f: KassaFilter) => [...ROOT, "kassa", f] as const,
};

export const kassaApi = {
  async meta(): Promise<MoliyaMeta> {
    return (await api.get<MoliyaMeta>("/billing/moliya/meta/")).data;
  },
  async kassa(f: KassaFilter): Promise<KassaReport> {
    const params: Record<string, string> = { from: f.from, to: f.to };
    if (f.kind) params.kind = f.kind;
    return (await api.get<KassaReport>("/billing/kassa/", { params })).data;
  },
  async setOpening(body: OpeningBody): Promise<{ opening: KassaOpening }> {
    return (await api.post<{ opening: KassaOpening }>("/billing/kassa/opening/", body)).data;
  },
  async addTransfer(body: NewTransfer): Promise<TransferRow> {
    return (await api.post<TransferRow>("/billing/transfers/", body)).data;
  },
  async voidTransfer(id: number, reason: string): Promise<TransferRow> {
    return (await api.post<TransferRow>(`/billing/transfers/${id}/void/`, { reason })).data;
  },
};

export function useMoliyaMeta(enabled = true) {
  return useQuery({ queryKey: kassaKeys.meta, queryFn: () => kassaApi.meta(), enabled });
}

export function useKassa(filter: KassaFilter) {
  return useQuery({ queryKey: kassaKeys.kassa(filter), queryFn: () => kassaApi.kassa(filter) });
}

/** Any write: the balances, the cards and the list are read again. */
function useKassaChange<A, R>(call: (args: A) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: call, onSuccess: () => client.invalidateQueries({ queryKey: [...ROOT, "kassa"] }) });
}

export const useSetOpening = () => useKassaChange((body: OpeningBody) => kassaApi.setOpening(body));
export const useAddTransfer = () => useKassaChange((body: NewTransfer) => kassaApi.addTransfer(body));
export const useVoidTransfer = () =>
  useKassaChange(({ id, reason }: { id: number; reason: string }) => kassaApi.voidTransfer(id, reason));

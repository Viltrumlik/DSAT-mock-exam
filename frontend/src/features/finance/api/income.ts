"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * Qo'shimcha daromadlar (`backend/billing/views_moliya.py`, moliya/API.md): what the centre sells besides lessons —
 * product types, products, and the incomes recorded against them. Reading needs `view_money`; writing needs
 * `manage_expenses`. Before the cutover incomes cannot be written (403 with the server's Uzbek text); product types
 * and products can.
 */

export interface MoliyaMethod {
  value: string;
  label: string;
  key: "cash" | "card" | "bank";
}

export interface ProductTypeRow {
  id: number;
  name: string;
  retired: boolean;
  /** How many products have this type. */
  products: number;
}

export interface ProductRow {
  id: number;
  name: string;
  price: number;
  type: { id: number; name: string };
  retired: boolean;
  /** The live incomes recorded for it. */
  sold: number;
}

/** The parts of `GET moliya/meta/` these pages read. */
export interface MoliyaMeta {
  staff: { id: number; name: string }[];
  methods: MoliyaMethod[];
  sources: { value: string; label: string }[];
  can_manage: boolean;
  /** The cutover is done: money rows are written here, not in lc-up. */
  open: boolean;
  me: number;
}

export interface IncomeRow {
  id: number;
  day: string;
  amount: number;
  method: string;
  product: { id: number; name: string; type: string } | null;
  buyer_name: string;
  note: string;
  created_by: string;
  created_at: string;
  voided_at: string | null;
  voided_by: string;
  void_reason: string;
}

export interface IncomeListing {
  from: string;
  to: string;
  archived: boolean;
  rows: IncomeRow[];
  count: number;
  truncated: boolean;
  total: number;
  by_method: { method: string; total: number }[];
}

export interface IncomeFilter {
  from: string;
  to: string;
  method: string;
  buyer: string;
  archived: boolean;
}

export interface NewIncome {
  product?: number;
  buyer_name?: string;
  day: string;
  amount: number;
  method: string;
  note?: string;
  request_id: string;
}

const ROOT = ["billing", "moliya", "income"] as const;

export const incomeKeys = {
  meta: ["billing", "moliya", "meta"] as const,
  types: [...ROOT, "types"] as const,
  products: [...ROOT, "products"] as const,
  list: (f: IncomeFilter) => [...ROOT, "list", f] as const,
};

export const incomeApi = {
  async meta(): Promise<MoliyaMeta> {
    return (await api.get<MoliyaMeta>("/billing/moliya/meta/")).data;
  },
  async types(): Promise<ProductTypeRow[]> {
    return (await api.get<{ rows: ProductTypeRow[] }>("/billing/product-types/")).data.rows;
  },
  async addType(name: string): Promise<ProductTypeRow> {
    return (await api.post<ProductTypeRow>("/billing/product-types/", { name })).data;
  },
  async changeType(id: number, body: { name?: string; retired?: boolean }): Promise<ProductTypeRow> {
    return (await api.patch<ProductTypeRow>(`/billing/product-types/${id}/`, body)).data;
  },
  async products(): Promise<ProductRow[]> {
    return (await api.get<{ rows: ProductRow[] }>("/billing/products/")).data.rows;
  },
  async addProduct(body: { type: number; name: string; price: number }): Promise<ProductRow> {
    return (await api.post<ProductRow>("/billing/products/", body)).data;
  },
  async changeProduct(id: number, body: { name?: string; price?: number; type?: number; retired?: boolean }): Promise<ProductRow> {
    return (await api.patch<ProductRow>(`/billing/products/${id}/`, body)).data;
  },
  async list(f: IncomeFilter): Promise<IncomeListing> {
    const params: Record<string, string> = { from: f.from, to: f.to };
    if (f.method) params.method = f.method;
    if (f.buyer.trim()) params.buyer = f.buyer.trim();
    if (f.archived) params.archived = "1";
    return (await api.get<IncomeListing>("/billing/incomes/", { params })).data;
  },
  async add(body: NewIncome): Promise<IncomeRow> {
    return (await api.post<IncomeRow>("/billing/incomes/", body)).data;
  },
  async void(id: number, reason: string): Promise<IncomeRow> {
    return (await api.post<IncomeRow>(`/billing/incomes/${id}/void/`, { reason })).data;
  },
};

export function useMoliyaMeta() {
  return useQuery({ queryKey: incomeKeys.meta, queryFn: () => incomeApi.meta() });
}

export function useProductTypes() {
  return useQuery({ queryKey: incomeKeys.types, queryFn: () => incomeApi.types() });
}

export function useProducts() {
  return useQuery({ queryKey: incomeKeys.products, queryFn: () => incomeApi.products() });
}

export function useIncomes(filter: IncomeFilter) {
  return useQuery({ queryKey: incomeKeys.list(filter), queryFn: () => incomeApi.list(filter) });
}

/** Any change: the types, the products (their counts) and the incomes are read again, and the meta's lists too. */
function useIncomeChange<A, R>(call: (args: A) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: ROOT }), client.invalidateQueries({ queryKey: incomeKeys.meta })]);
    },
  });
}

export const useAddProductType = () => useIncomeChange((name: string) => incomeApi.addType(name));
export const useChangeProductType = () =>
  useIncomeChange(({ id, ...body }: { id: number; name?: string; retired?: boolean }) => incomeApi.changeType(id, body));
export const useAddProduct = () => useIncomeChange((body: { type: number; name: string; price: number }) => incomeApi.addProduct(body));
export const useChangeProduct = () =>
  useIncomeChange(({ id, ...body }: { id: number; name?: string; price?: number; type?: number; retired?: boolean }) =>
    incomeApi.changeProduct(id, body),
  );
export const useAddIncome = () => useIncomeChange((body: NewIncome) => incomeApi.add(body));
export const useVoidIncome = () => useIncomeChange(({ id, reason }: { id: number; reason: string }) => incomeApi.void(id, reason));

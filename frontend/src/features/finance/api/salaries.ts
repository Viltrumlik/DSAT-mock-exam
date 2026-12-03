"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * Ish haqi and Bonus va jarima (moliya/API.md, `backend/billing/views_moliya.py`): the staff's salaries as lc-up keeps
 * them, their monthly report, and one-off bonuses and fines. Every read needs `view_money`; entering and voiding need
 * `manage_expenses` and, until the cutover, are refused with a 403 in Uzbek (`meta.open` false). Whole so'm.
 */

export interface Option {
  value: string;
  label: string;
}

export interface MoliyaMeta {
  staff: { id: number; name: string }[];
  methods: (Option & { key: string })[];
  sources: Option[];
  adjustment_kinds: Option[];
  /** Names on imported lc-up salaries that no staff account matched: the Xodim filter offers them (`staff_name=`). */
  salary_staff_names: string[];
  can_manage: boolean;
  /** The cutover is done: money rows are written here, not in lc-up. */
  open: boolean;
  me: number;
}

/** What every voidable row carries. */
interface Voidable {
  created_at: string;
  voided_at: string | null;
  voided_by: string;
  void_reason: string;
}

export interface SalaryRow extends Voidable {
  id: number;
  day: string;
  amount: number;
  method: string;
  source: string;
  source_label: string;
  /** `id` is null on an imported row whose name no single staff account has. */
  staff: { id: number | null; name: string };
  note: string;
  created_by: string;
}

export interface DatedListing<Row> {
  from: string;
  to: string;
  archived: boolean;
  rows: Row[];
  count: number;
  truncated: boolean;
  total: number;
}

export interface SalaryListing extends DatedListing<SalaryRow> {
  by_method: { method: string; total: number }[];
}

export interface SalaryFilter {
  from: string;
  to: string;
  /** A staff account id, or `name:<imported name>` for an unmatched lc-up name. */
  staff: string;
  method: string;
  createdBy: string;
  archived: boolean;
}

export interface NewSalary {
  staff: number;
  day: string;
  amount: number;
  method: string;
  source: string;
  note?: string;
  request_id: string;
}

export interface SalaryReport {
  month: string;
  rows: { staff: { id: number | null; name: string }; paid: number; payments: number; bonus: number; jarima: number }[];
  total: { paid: number; bonus: number; jarima: number };
}

export type AdjustmentKind = "bonus" | "jarima";

export interface AdjustmentRow extends Voidable {
  id: number;
  day: string;
  amount: number;
  kind: AdjustmentKind;
  kind_label: string;
  staff: { id: number | null; name: string };
  reason: string;
  created_by: string;
}

export interface AdjustmentListing extends DatedListing<AdjustmentRow> {
  bonus: number;
  jarima: number;
}

export interface AdjustmentFilter {
  from: string;
  to: string;
  staff: string;
  kind: "" | AdjustmentKind;
  archived: boolean;
}

export interface NewAdjustment {
  staff: number;
  kind: AdjustmentKind;
  day: string;
  amount: number;
  reason: string;
  request_id: string;
}

const STAFF_NAME = "name:";

/** A Xodim filter's value for an imported name no account matched. */
export function staffNameValue(name: string): string {
  return `${STAFF_NAME}${name}`;
}

function staffParams(value: string): Record<string, string> {
  if (!value) return {};
  return value.startsWith(STAFF_NAME) ? { staff_name: value.slice(STAFF_NAME.length) } : { staff: value };
}

const ROOT = ["billing", "moliya"] as const;

export const salaryKeys = {
  meta: [...ROOT, "meta"] as const,
  salaries: (f: SalaryFilter) => [...ROOT, "salaries", f] as const,
  report: (month: string) => [...ROOT, "salary-report", month] as const,
  adjustments: (f: AdjustmentFilter) => [...ROOT, "adjustments", f] as const,
};

export const salariesApi = {
  async meta(): Promise<MoliyaMeta> {
    return (await api.get<MoliyaMeta>("/billing/moliya/meta/")).data;
  },
  async list(f: SalaryFilter): Promise<SalaryListing> {
    const params: Record<string, string> = { from: f.from, to: f.to, ...staffParams(f.staff) };
    if (f.method) params.method = f.method;
    if (f.createdBy) params.created_by = f.createdBy;
    if (f.archived) params.archived = "1";
    return (await api.get<SalaryListing>("/billing/salaries/", { params })).data;
  },
  async add(body: NewSalary): Promise<SalaryRow> {
    return (await api.post<SalaryRow>("/billing/salaries/", body)).data;
  },
  async void(id: number, reason: string): Promise<SalaryRow> {
    return (await api.post<SalaryRow>(`/billing/salaries/${id}/void/`, { reason })).data;
  },
  async report(month: string): Promise<SalaryReport> {
    return (await api.get<SalaryReport>("/billing/salaries/report/", { params: { month } })).data;
  },
  async adjustments(f: AdjustmentFilter): Promise<AdjustmentListing> {
    const params: Record<string, string> = { from: f.from, to: f.to, ...staffParams(f.staff) };
    if (f.kind) params.kind = f.kind;
    if (f.archived) params.archived = "1";
    return (await api.get<AdjustmentListing>("/billing/adjustments/", { params })).data;
  },
  async addAdjustment(body: NewAdjustment): Promise<AdjustmentRow> {
    return (await api.post<AdjustmentRow>("/billing/adjustments/", body)).data;
  },
  async voidAdjustment(id: number, reason: string): Promise<AdjustmentRow> {
    return (await api.post<AdjustmentRow>(`/billing/adjustments/${id}/void/`, { reason })).data;
  },
};

export function useMoliyaMeta() {
  return useQuery({ queryKey: salaryKeys.meta, queryFn: () => salariesApi.meta() });
}

export function useSalaries(filter: SalaryFilter) {
  return useQuery({ queryKey: salaryKeys.salaries(filter), queryFn: () => salariesApi.list(filter) });
}

export function useSalaryReport(month: string, enabled = true) {
  return useQuery({ queryKey: salaryKeys.report(month), queryFn: () => salariesApi.report(month), enabled });
}

export function useAdjustments(filter: AdjustmentFilter) {
  return useQuery({ queryKey: salaryKeys.adjustments(filter), queryFn: () => salariesApi.adjustments(filter) });
}

/** Any write: the lists, their totals and the report are read again (the kassa's too, which counts salaries). */
function useMoliyaChange<A, R>(call: (args: A) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: call, onSuccess: () => client.invalidateQueries({ queryKey: ["billing"] }) });
}

export const useAddSalary = () => useMoliyaChange((body: NewSalary) => salariesApi.add(body));
export const useVoidSalary = () => useMoliyaChange(({ id, reason }: { id: number; reason: string }) => salariesApi.void(id, reason));
export const useAddAdjustment = () => useMoliyaChange((body: NewAdjustment) => salariesApi.addAdjustment(body));
export const useVoidAdjustment = () =>
  useMoliyaChange(({ id, reason }: { id: number; reason: string }) => salariesApi.voidAdjustment(id, reason));

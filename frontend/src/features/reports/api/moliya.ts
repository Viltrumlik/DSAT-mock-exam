"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * Hisobotlar › Moliyaviy (`backend/reports/views_moliya.py`): lc-up's five money reports and its monthly plan (REJA).
 * Reading needs `view_reports`; writing the plan needs `manage_expenses` too (the owner and the accountant). Every
 * amount is whole so'm; a month with no plan says `null`, never zero.
 */

export interface CashFlowRow {
  month: string;
  payments: number;
  income: number;
  kirim: number;
  kirim_plan: number | null;
  kirim_diff: number | null;
  salaries: number;
  expenses: number;
  chiqim: number;
  chiqim_plan: number | null;
  chiqim_diff: number | null;
  net: number;
  net_plan: number | null;
}

export interface CashFlow {
  from: string;
  to: string;
  rows: CashFlowRow[];
  total: Partial<Omit<CashFlowRow, "month">>;
  /** How much of the planned money in came, over the months that have a plan. */
  kirim_done: number | null;
}

export interface Named {
  id: number;
  name: string;
  retired: boolean;
}

export interface ExpenseCategoryShare {
  id: number;
  name: string;
  total: number;
  count: number;
  share: number;
  /** One amount per `months`, oldest first. */
  by_month: number[];
}

export interface MonthTotal {
  month: string;
  total: number;
}

export interface ExpenseAnalysis {
  from: string;
  to: string;
  months: string[];
  total: number;
  count: number;
  fixed: number;
  variable: number;
  fixed_share: number;
  variable_share: number;
  by_source: { kassa: number; hisob: number };
  previous: number;
  change: number | null;
  by_category: ExpenseCategoryShare[];
  by_month: MonthTotal[];
  categories: Named[];
}

export interface IncomeShare {
  id: number | null;
  name: string;
  type?: string;
  total: number;
  count: number;
  share: number;
}

export interface IncomeAnalysis {
  from: string;
  to: string;
  months: string[];
  total: number;
  count: number;
  average: number;
  previous: number;
  previous_count: number;
  change: number | null;
  by_product: IncomeShare[];
  by_type: IncomeShare[];
  by_month: MonthTotal[];
  types: Named[];
}

export type DiscountStatus = "all" | "active" | "cancelled";

export interface DiscountRow {
  id: number;
  student: string;
  account_id: number;
  user_id: number | null;
  group: string;
  level: string;
  classroom_id: number | null;
  teacher: string;
  amount: number;
  percent: number | null;
  is_percent: boolean;
  reason: string;
  teacher_share: boolean;
  starts: string;
  ends: string;
  state: "active" | "waiting" | "ended" | "cancelled";
  state_label: string;
  cancelled: boolean;
}

export interface DiscountReport {
  month: string;
  status: DiscountStatus;
  rows: DiscountRow[];
  total: number;
  previous: number;
  change: number | null;
  students: number;
  live: number;
  cancelled: number;
  teacher_share: number;
  teacher_share_count: number;
  revenue: number;
  gross: number;
  ratio: number;
  by_reason: { reason: string; total: number; count: number; share: number }[];
  by_month: MonthTotal[];
}

export interface CourseRow {
  course: string;
  groups: number;
  students: number;
  revenue: number;
  average: number;
  plan: number | null;
  diff: number | null;
  share: number;
}

export interface CourseRevenue {
  month: string;
  rows: CourseRow[];
  total: number;
  students: number;
  groups: number;
  courses: number;
  average: number;
  plan: number | null;
  diff: number | null;
  plan_done: number | null;
  previous: number;
  change: number | null;
  by_month: MonthTotal[];
}

export interface MonthPlan {
  month: string;
  kirim: number | null;
  chiqim: number | null;
  courses: { course: string; amount: number }[];
  known_courses: string[];
  updated_at: string | null;
  updated_by: string;
  can_edit: boolean;
}

/** A plan to save: a key left out stays as it is; `null` removes it. */
export interface PlanChange {
  month: string;
  kirim?: number | null;
  chiqim?: number | null;
  courses?: { course: string; amount: number | null }[];
}

export interface RangeFilter {
  from: string;
  to: string;
}

export interface ExpenseFilter extends RangeFilter {
  category: string;
  source: string;
}

export interface IncomeFilter extends RangeFilter {
  type: string;
}

const ROOT = ["reports", "moliya"] as const;

export const moliyaReportKeys = {
  root: ROOT,
  cashFlow: (f: RangeFilter) => [...ROOT, "pul-oqimi", f] as const,
  expenses: (f: ExpenseFilter) => [...ROOT, "xarajatlar", f] as const,
  income: (f: IncomeFilter) => [...ROOT, "daromadlar", f] as const,
  discounts: (month: string, status: DiscountStatus) => [...ROOT, "chegirmalar", month, status] as const,
  courses: (month: string) => [...ROOT, "kurslar", month] as const,
  plan: (month: string) => [...ROOT, "reja", month] as const,
};

const BASE = "/reports/moliya";

export const moliyaReportApi = {
  async cashFlow(f: RangeFilter): Promise<CashFlow> {
    return (await api.get<CashFlow>(`${BASE}/pul-oqimi/`, { params: { from: f.from, to: f.to } })).data;
  },
  async expenses(f: ExpenseFilter): Promise<ExpenseAnalysis> {
    const params: Record<string, string> = { from: f.from, to: f.to };
    if (f.category) params.category = f.category;
    if (f.source) params.source = f.source;
    return (await api.get<ExpenseAnalysis>(`${BASE}/xarajatlar/`, { params })).data;
  },
  async income(f: IncomeFilter): Promise<IncomeAnalysis> {
    const params: Record<string, string> = { from: f.from, to: f.to };
    if (f.type) params.type = f.type;
    return (await api.get<IncomeAnalysis>(`${BASE}/daromadlar/`, { params })).data;
  },
  async discounts(month: string, status: DiscountStatus): Promise<DiscountReport> {
    return (await api.get<DiscountReport>(`${BASE}/chegirmalar/`, { params: { month, status } })).data;
  },
  async courses(month: string): Promise<CourseRevenue> {
    return (await api.get<CourseRevenue>(`${BASE}/kurslar/`, { params: { month } })).data;
  },
  async plan(month: string): Promise<MonthPlan> {
    return (await api.get<MonthPlan>(`${BASE}/reja/`, { params: { month } })).data;
  },
  async savePlan(body: PlanChange): Promise<MonthPlan> {
    return (await api.put<MonthPlan>(`${BASE}/reja/`, body)).data;
  },
};

export const useCashFlow = (f: RangeFilter) => useQuery({ queryKey: moliyaReportKeys.cashFlow(f), queryFn: () => moliyaReportApi.cashFlow(f) });
export const useExpenseAnalysis = (f: ExpenseFilter) =>
  useQuery({ queryKey: moliyaReportKeys.expenses(f), queryFn: () => moliyaReportApi.expenses(f) });
export const useIncomeAnalysis = (f: IncomeFilter) =>
  useQuery({ queryKey: moliyaReportKeys.income(f), queryFn: () => moliyaReportApi.income(f) });
export const useDiscountReport = (month: string, status: DiscountStatus) =>
  useQuery({ queryKey: moliyaReportKeys.discounts(month, status), queryFn: () => moliyaReportApi.discounts(month, status) });
export const useCourseRevenue = (month: string) =>
  useQuery({ queryKey: moliyaReportKeys.courses(month), queryFn: () => moliyaReportApi.courses(month) });
export const useMonthPlan = (month: string, enabled = true) =>
  useQuery({ queryKey: moliyaReportKeys.plan(month), queryFn: () => moliyaReportApi.plan(month), enabled });

/** Saving a plan reads every money report again: Pul oqimi and Kurs daromadi set it beside the fact. */
export function useSavePlan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: PlanChange) => moliyaReportApi.savePlan(body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ROOT });
    },
  });
}

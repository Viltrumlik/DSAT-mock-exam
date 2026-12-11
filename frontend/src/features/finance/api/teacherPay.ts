"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * O'qituvchi ulushi (`backend/billing/teacher_pay.py`, owner 2026-12-09): what each teacher is due for a month — a
 * percent (35 unless set otherwise from some month on) of what their groups' students were charged, with the month's
 * bonuses and fines. Reading needs `view_money`; setting a percent needs `manage_expenses`. Whole so'm.
 */

export interface TeacherPayGroup {
  id: number | null;
  name: string;
  students: number;
  /** What the month's charges came to, less lessons given back. */
  charged: number;
  /** How the discounts moved the teacher's base: below zero, taken off; above, added back. */
  discount: number;
  base: number;
}

export interface TeacherPayRow {
  /** `id` null: the groups with no teacher, so the totals add up. */
  teacher: { id: number | null; name: string };
  groups: TeacherPayGroup[];
  students: number;
  charged: number;
  discount: number;
  base: number;
  /** "35", "37.5"; null on the no-teacher row. */
  percent: string | null;
  /** The month the teacher's own percent counts from; null when it is the default. */
  percent_since: string | null;
  /** The teacher's percent is not the default one. */
  custom: boolean;
  share: number;
  bonus: number;
  jarima: number;
  /** What to pay: share + bonus − jarima. */
  total: number;
  /** The month's LTV (`classes.teacher_ltv`): kept / counted, 0–100; null with nobody to count or no teacher. */
  ltv?: number | null;
}

export interface TeacherPayReport {
  month: string;
  default_percent: string;
  ledger_is_ours: boolean;
  rows: TeacherPayRow[];
  total: { charged: number; base: number; share: number; bonus: number; jarima: number; total: number };
}

export interface NewRate {
  teacher: number;
  percent: string;
  /** "YYYY-MM": the first month it counts for. */
  since: string;
}

export const teacherPayKeys = {
  month: (month: string) => ["billing", "moliya", "teacher-pay", month] as const,
};

export const teacherPayApi = {
  month: (month: string) => api.get<TeacherPayReport>("/billing/teacher-pay/", { params: { month } }).then((r) => r.data),
  setRate: (body: NewRate) => api.post("/billing/teacher-pay/rates/", body).then((r) => r.data),
};

export function useTeacherPay(month: string) {
  return useQuery({ queryKey: teacherPayKeys.month(month), queryFn: () => teacherPayApi.month(month) });
}

export function useSetRate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: NewRate) => teacherPayApi.setRate(body),
    onSuccess: () => client.invalidateQueries({ queryKey: ["billing", "moliya", "teacher-pay"] }),
  });
}

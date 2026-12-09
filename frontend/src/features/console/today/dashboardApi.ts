"use client";

import api from "@/lib/api";

/**
 * The Dashboard's one read (`backend/reports/dashboard.py`, lc-up's Dashboard; user 2026-12-03). The people half is
 * null for whoever may not read people (`view_people`), the money half for whoever may not read money totals
 * (`view_reports`). Whole so'm.
 */
export type DashPeriodKind = "today" | "week" | "month" | "range";
export type DashPeriod = { kind: DashPeriodKind; from: string; to: string };

/** A number in the period, and the same number for the whole period before. */
export type Compared = { value: number; prev: number };
export type Bar = { label: string; value: number };

export interface DashPeople {
  active: { value: number; total: number };
  trial: { value: number };
  /** Frozen for an unpaid month (the account). */
  frozen: { value: number };
  /** Stopped studying: frozen in every group they sit in. */
  stopped?: { value: number };
  started: Compared;
  left: Compared;
  demo_came: { value: number };
  demo_missed: { value: number };
  /** Present and late of every mark but "excused"; null when nothing was marked. */
  attendance: { value: number | null; came: number; marked: number };
  groups: { value: number; new: number; teachers: number };
}

export interface DashMoney {
  payments: Compared & { refunded: number };
  first_payment: Compared;
  extra_income: Compared;
  /** Payments, less refunds, and extra income. */
  kirim: Compared;
  expenses: Compared;
  salaries: Compared;
  /** Expenses and salaries; `net` is Kirim less Chiqim. */
  chiqim: Compared & { net: number };
  /** Everyone's debt as it stands now (a positive number of so'm owed). */
  debt: { value: number };
  debtors: { value: number };
}

export interface DashMonth {
  month: string;
  kirim: number;
  salaries: number;
  expenses: number;
}

export interface Dashboard {
  period: { kind: DashPeriodKind; from: string; to: string; prev_from: string; prev_to: string };
  generated_at: string;
  people: DashPeople | null;
  money: DashMoney | null;
  courses?: { groups?: Bar[]; students?: Bar[]; revenue?: Bar[] };
  branches?: { students?: Bar[]; revenue?: Bar[] };
  top_teachers?: { id: number; name: string; students: number }[];
  year?: { year: number; months: DashMonth[] };
}

export const dashboardKey = (p: DashPeriod, year: number) => ["reports", "dashboard", p.kind, p.kind === "range" ? p.from : "", p.kind === "range" ? p.to : "", year] as const;

export async function fetchDashboard(p: DashPeriod, year: number): Promise<Dashboard> {
  const params: Record<string, string | number> = { period: p.kind, year };
  if (p.kind === "range") {
    params.from = p.from;
    params.to = p.to;
  }
  return (await api.get<Dashboard>("/reports/dashboard/", { params })).data;
}

/** lc-up's change pill: "−97.25%" against the period before; null when there is nothing to compare with. */
export function changePercent(value: number, prev: number): number | null {
  if (!prev) return value ? null : 0;
  return Math.round(((value - prev) / Math.abs(prev)) * 10000) / 100;
}

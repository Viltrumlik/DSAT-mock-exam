"use client";

import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * lc-up's teacher, communication and staff reports (`backend/reports/staff.py`, `/api/reports/staff/…`). The first
 * seven need `view_people`; staff activity is the owner's alone. Percentages are 0–100 with one decimal, `null` over
 * nobody (never 0%).
 */

export type Verdict = "yaxshi" | "ortacha" | "zaif";
export type TeacherBrief = { id: number; name: string; phone: string };
export type Person = { id: number; name: string; group: string };

const BASE = "/reports/staff";

/** Drops the empty filters, so a request carries only what was chosen. */
export function params(raw: Record<string, string | number | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (v !== null && v !== undefined && v !== "") out[k] = String(v);
  return out;
}

function useReport<T>(path: string, query: Record<string, string | number | null | undefined>, enabled = true) {
  const p = params(query);
  return useQuery({
    queryKey: ["reports", "staff", path, p] as const,
    queryFn: async () => (await api.get<T>(`${BASE}/${path}/`, { params: p })).data,
    enabled,
  });
}

// ── O'qituvchilar reytingi ──────────────────────────────────────────────────

export type RatingBy = "oquvchilar" | "toldirilganlik" | "davomat" | "imtihon";
export interface RatingRow {
  rank: number;
  teacher: TeacherBrief;
  value: number | null;
  students: number;
  groups: number;
}
export interface RatingReport {
  by: RatingBy;
  month: string;
  teachers: RatingRow[];
}
export const useTeacherRating = (by: RatingBy, month: string) => useReport<RatingReport>("teacher-rating", { by, month });

// ── Ushlab turish ───────────────────────────────────────────────────────────

export interface RetentionRow {
  teacher: TeacherBrief;
  groups: number;
  new: number;
  activated: number;
  left_new: number;
  conversion: number | null;
  steady: number;
  left_steady: number;
  kept: number | null;
  retention: number | null;
  students: { new: Person[]; activated: Person[]; left_new: Person[]; left_steady: Person[] };
}
export interface RetentionReport {
  month: string;
  summary: { teachers: number; new: number; activated: number; conversion: number | null; steady: number; left: number; retention: number | null };
  teachers: RetentionRow[];
}
export const useRetention = (month: string, q: string) => useReport<RetentionReport>("retention", { month, q });

// ── Davomat sifati ──────────────────────────────────────────────────────────

export interface AttendanceProblem {
  group: string;
  group_id: number;
  date: string;
  state: "late" | "unmarked";
  delay: number | null;
}
export interface AttendanceRow {
  teacher: TeacherBrief;
  total: number;
  marked: number;
  on_time: number;
  on_time_pct: number | null;
  self_marked: number;
  avg_delay: number | null;
  status: Verdict | null;
  problems: AttendanceProblem[];
}
export interface AttendanceReport {
  month: string;
  summary: {
    total: number;
    on_time: number;
    on_time_pct: number | null;
    marked: number;
    self_marked: number;
    self_pct: number | null;
    avg_delay: number | null;
    unmarked: number;
  };
  teachers: AttendanceRow[];
}
export const useAttendanceQuality = (month: string, q: string) => useReport<AttendanceReport>("attendance-quality", { month, q });

// ── Guruh dolzarbligi ───────────────────────────────────────────────────────

export type FillState = "toliq" | "optimal" | "kam" | "kritik";
export interface FillGroup {
  id: number;
  name: string;
  course: string;
  students: number;
  capacity: number;
  fill: number | null;
  state: FillState | null;
}
export interface RelevanceRow {
  teacher: TeacherBrief;
  courses: string[];
  students: number;
  capacity: number;
  fill: number | null;
  state: FillState | null;
  critical: number;
  groups: FillGroup[];
}
export interface CourseFill {
  course: string;
  groups: number;
  students: number;
  capacity: number;
  fill: number | null;
  problems: number;
  verdict: "oson" | "ortacha" | "qiyin" | null;
}
export interface RelevanceReport {
  summary: { teachers: number; groups: number; students: number; capacity: number; fill: number | null; free: number; critical: number; critical_teachers: number };
  teachers: RelevanceRow[];
  courses: CourseFill[];
}
export const useGroupRelevance = (q: string) => useReport<RelevanceReport>("group-relevance", { q });

// ── Imtihon baholash sifati ─────────────────────────────────────────────────

export interface Sitting {
  id: number;
  group: string;
  midterm: string;
  starts_at: string | null;
  deadline: string | null;
  sat: number;
  roster: number;
  score: number | null;
  released_at: string | null;
  release: "on_time" | "late" | "overdue" | "waiting";
}
export interface ExamRow {
  teacher: TeacherBrief;
  score: number | null;
  sat: number;
  sittings: Sitting[];
  released_on_time: number;
  release_judged: number;
  release_pct: number | null;
  status: Verdict | null;
}
export interface ExamReport {
  from: string;
  to: string;
  release_days: number;
  summary: { teachers: number; score: number | null; stable: number; danger: number };
  teachers: ExamRow[];
}
export const useExamQuality = (from: string, to: string, q: string) => useReport<ExamReport>("exam-quality", { from, to, q });

// ── SMS xabarlar ────────────────────────────────────────────────────────────

export interface SmsRow {
  id: number;
  at: string;
  name: string;
  phone: string;
  text: string;
  kind: string;
  kind_label: string;
  status: string;
  status_label: string;
  sent: boolean;
  parts: number;
  cost: number;
  template: boolean;
  by: string;
}
export interface SmsReport {
  from: string;
  to: string;
  totals: { count: number; sent: number; delivered: number; undelivered: number; failed: number; parts: number; cost: number };
  count: number;
  page: number;
  page_size: number;
  pages: number;
  results: SmsRow[];
}
export type SmsFilters = { from: string; to: string; q: string; status: "" | "sent" | "failed"; template: "" | "with" | "without"; page: number; page_size: number };
export const useSmsReport = (f: SmsFilters) => useReport<SmsReport>("sms", f);

/** Every row of the period as filtered (at most the server's export cap), for "Excelga eksport qilish". */
export async function fetchSmsExport(f: SmsFilters): Promise<SmsRow[]> {
  return (await api.get<SmsReport>(`${BASE}/sms/`, { params: params({ from: f.from, to: f.to, q: f.q, status: f.status, template: f.template, export: 1 }) })).data
    .results;
}

// ── Telegram guruhlar ───────────────────────────────────────────────────────

export interface TelegramRow {
  group: { id: number; name: string };
  teacher: string;
  linked: boolean;
  managed: boolean;
  link: boolean;
  students: number;
  members: number;
  coverage: number | null;
  posts: number;
  failed_posts: number;
  last_post: string | null;
  problem: { detail: string; at: string } | null;
  state: "yaxshi" | "muammo" | "ulanmagan";
}
export interface TelegramReport {
  from: string;
  to: string;
  bot: boolean;
  summary: { groups: number; linked: number; coverage: number | null; problems: number; posts: number };
  groups: TelegramRow[];
}
export const useTelegramReport = (from: string, to: string, q: string) => useReport<TelegramReport>("telegram", { from, to, q });

export interface TelegramHealth {
  ok: boolean;
  title: string;
  member_count: number | null;
  bot_status: string;
  can_invite: boolean;
  can_restrict: boolean;
  problem: string;
}
export const useTelegramHealth = (groupId: number | null) => useReport<TelegramHealth>(`telegram/${groupId}/health`, {}, groupId !== null);

// ── Xodimlar faolligi ───────────────────────────────────────────────────────

export interface StaffBrief {
  id: number;
  name: string;
  role: string;
  role_label: string;
}
export interface StaffListReport {
  from: string;
  to: string;
  truncated: boolean;
  staff: (StaffBrief & { count: number })[];
}
export interface ActivityItem {
  at: string;
  kind: string;
  kind_label: string;
  title: string;
}
export interface StaffActivityReport {
  staff: StaffBrief;
  from: string;
  to: string;
  total: number;
  truncated: boolean;
  by_kind: { kind: string; label: string; count: number }[];
  by_day: { day: string; count: number }[];
  items: ActivityItem[];
}
export const useStaffList = (from: string, to: string) => useReport<StaffListReport>("activity", { from, to });
export const useStaffActivity = (id: number | null, from: string, to: string) =>
  useReport<StaffActivityReport>(`activity/${id}`, { from, to }, id !== null);

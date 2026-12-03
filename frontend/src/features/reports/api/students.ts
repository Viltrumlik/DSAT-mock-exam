"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * The student reports' API (`backend/reports/views_students.py`, `/api/reports/students/…`): lc-up's O'quvchilar
 * reports, Student app and the "Gaplashildimi" marks. `view_people` reads; a mark also needs `edit_people`.
 */

const BASE = "/reports/students";

/** The filter row every report takes. Empty strings are left out of the request. */
export type ReportFilters = { from?: string; to?: string; group?: string; teacher?: string; course?: string };

function params(f: Record<string, string | number | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "") out[k] = String(v);
  return out;
}

export type GroupRef = { id: number | null; name: string; teacher: string; teacher_id: number | null; course: string };
export type StudentRef = { id: number; name: string; phone: string; groups: GroupRef[] };

export type ReportOptions = {
  groups: { id: number; name: string; teacher_id: number | null; course: string }[];
  teachers: { id: number; name: string }[];
  courses: { key: string; label: string }[];
};

// ── Ballar ──
export type Grade = { kind: string; title: string; percent: number; mark: number; at: string | null };
export type ScoreRow = StudentRef & {
  last: Grade | null;
  average: number | null;
  average_mark: number | null;
  recent: Grade[];
  /** How many of each mark ("2".."5") in the period. */
  marks: Record<string, number>;
  graded: number;
};
export type ScoresReport = {
  from: string;
  to: string;
  rows: ScoreRow[];
  summary: { excellent: number; good: number; fair: number; poor: number; average: number | null; graded: number; students: number };
};

// ── Davomat ──
export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";
export type AttendanceRow = {
  id: number;
  name: string;
  phone: string;
  group: GroupRef | null;
  last: { date: string; status: AttendanceStatus } | null;
  missed: number;
  late: number;
  came: number;
  reason: string;
  streak: number;
};
export type AttendanceReport = {
  from: string;
  to: string;
  rows: AttendanceRow[];
  summary: { missed: number; came: number; unmarked: number; at_risk: number; students: number };
  days: { date: string; missed: number; late: number; present: number }[];
};

// ── Xavfli ──
export type RiskCode = "absences" | "attendance" | "midterm" | "debt";
export type RiskRow = StudentRef & {
  reasons: { code: RiskCode; label: string }[];
  attendance: number | null;
  missed_30: number;
  midterm: { title: string; score: number | null; scale: number; passed: boolean } | null;
};
export type RiskReport = {
  on: string;
  rule: { absences: number; window_days: number; attendance: number };
  rows: RiskRow[];
  summary: Record<RiskCode, number> & { total: number; students: number };
};

// ── Guruhdan chiqish ──
export type LeftState = "active" | "trial" | "frozen" | "returned";
export type LeftRow = {
  event: number;
  id: number | null;
  name: string;
  phone: string;
  group: GroupRef;
  at: string;
  month: string;
  state: LeftState;
  reason: string;
  reason_written: boolean;
  by: string;
};
export type LeftReport = {
  from: string;
  to: string;
  rows: LeftRow[];
  summary: {
    total: number;
    active: number;
    trial: number;
    frozen: number;
    returned: number;
    students: number;
    top_reason: { label: string; count: number } | null;
  };
  by_reason: { label: string; count: number }[];
};

// ── Retention ──
export type RetentionMonth = { month: string; start: number; new: number; left: number; end: number; retention: number | null; cohort_kept: number | null };
export type RetentionReport = {
  from: string;
  to: string;
  months: RetentionMonth[];
  summary: { retention: number | null; churn: number | null; left: number; new: number; start: number; end: number; tenure_months: number | null };
  by_course: { key: string; label: string; count: number }[];
  by_teacher: { id: number | null; name: string; students: number; left: number; kept: number | null }[];
  tenure: { label: string; count: number }[];
  by_reason: { label: string; count: number }[];
};

// ── Imtihonlar ──
export type ExamRow = {
  kind: "midterm" | "mock";
  group: GroupRef | null;
  title: string;
  date: string | null;
  month: string;
  average: number | null;
  scale: number;
  percent: number | null;
  roster: number | null;
  sat: number;
  passed: number | null;
  failed: number | null;
  absent: number | null;
  pass_rate: number | null;
};
export type ExamsReport = {
  from: string;
  to: string;
  rows: ExamRow[];
  teachers: { id: number | null; name: string; exams: number; groups: number; roster: number; passed: number; failed: number; pass_rate: number | null; percent: number | null }[];
  failed: { id: number; name: string; group: GroupRef; title: string; score: number | null; scale: number }[];
  summary: { groups: number; students: number; percent: number | null; passed: number; failed: number; pass_rate: number | null };
};

// ── Tangalar ──
export type CoinKind = "EARN" | "SPEND" | "ADMIN_GRANT" | "ADMIN_REVOKE";
export type CoinRow = {
  id: number;
  student: { id: number; name: string; groups: string[] };
  kind: CoinKind;
  kind_label: string;
  amount: number;
  reason: string;
  by: string;
  automatic: boolean;
  at: string;
};
export type CoinsReport = {
  from: string;
  to: string;
  page: number;
  pages: number;
  count: number;
  rows: CoinRow[];
  summary: { given: number; spent: number; students: number; count: number };
  actors: { id: number; name: string }[];
};
export type CoinFilters = ReportFilters & { kind?: string; actor?: string; page?: number };

// ── Student app ──
export type AppRow = StudentRef & { last_online: string | null; days_ago: number | null };
export type AppReport = {
  rows: AppRow[];
  summary: { today: number; days3: number; days7: number; ever: number; never: number; students: number };
};

// ── Follow-ups ──
export type FollowUpReport = "davomat" | "xavfli" | "app" | "ballar" | "chiqish";
export type FollowUp = { student: number; report: FollowUpReport; month: string; talked: boolean; note: string; by: string; at: string };

async function read<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  return (await api.get<T>(`${BASE}/${path}/`, { params: params(query) })).data;
}

export function useReportOptions() {
  return useQuery({ queryKey: ["reports", "students", "options"] as const, queryFn: () => read<ReportOptions>("options"), staleTime: 5 * 60_000 });
}

function useReport<T>(path: string, filters: Record<string, string | number | undefined>) {
  return useQuery({
    queryKey: ["reports", "students", path, filters] as const,
    queryFn: () => read<T>(path, filters),
    placeholderData: keepPreviousData,
  });
}

export const useScoresReport = (f: ReportFilters) => useReport<ScoresReport>("ballar", f);
export const useAttendanceReport = (f: ReportFilters) => useReport<AttendanceReport>("davomat", f);
export const useRiskReport = (f: ReportFilters & { on?: string }) => useReport<RiskReport>("xavfli", f);
export const useLeftReport = (f: ReportFilters) => useReport<LeftReport>("chiqish", f);
export const useRetentionReport = (f: ReportFilters) => useReport<RetentionReport>("retention", f);
export const useExamsReport = (f: ReportFilters) => useReport<ExamsReport>("imtihonlar", f);
export const useCoinsReport = (f: CoinFilters) => useReport<CoinsReport>("tangalar", f);
export const useAppReport = (f: ReportFilters) => useReport<AppReport>("app", f);

/** Every coin row the filters match (up to the server's export cap), for "Excelga eksport qilish". */
export function fetchAllCoins(f: CoinFilters): Promise<CoinsReport> {
  return read<CoinsReport>("tangalar", { ...f, page: undefined, export: 1 });
}

const followUpsKey = (report: FollowUpReport, month: string) => ["reports", "students", "followups", report, month] as const;

/** The month's marks of one report, by student id. */
export function useFollowUps(report: FollowUpReport, month: string) {
  return useQuery({
    queryKey: followUpsKey(report, month),
    queryFn: () => read<FollowUp[]>("followups", { report, month }),
    select: (rows) => new Map(rows.map((r) => [r.student, r])),
  });
}

export type FollowUpWrite = { student: number; report: FollowUpReport; month: string; talked: boolean; note: string };

/** Sets a mark (`talked` true = "Ko'tardi") or, with `remove`, takes it away. The Chiqish report's reasons follow. */
export function useSetFollowUp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (w: FollowUpWrite & { remove?: boolean }) => {
      if (w.remove) {
        await api.delete(`${BASE}/followups/`, { params: { student: String(w.student), report: w.report, month: w.month } });
        return null;
      }
      const body: FollowUpWrite = { student: w.student, report: w.report, month: w.month, talked: w.talked, note: w.note };
      return (await api.post<FollowUp>(`${BASE}/followups/`, body)).data;
    },
    onSuccess: (_row, w) => {
      void client.invalidateQueries({ queryKey: followUpsKey(w.report, w.month) });
      if (w.report === "chiqish") void client.invalidateQueries({ queryKey: ["reports", "students", "chiqish"] });
    },
  });
}

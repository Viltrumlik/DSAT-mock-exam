"use client";

import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import type { LtvRow } from "@/features/reports/api/teacherLtv";

/**
 * The teacher profile's Performans tab (`backend/classes/teacher_performance.py`, owner 2026-12-11: "O'quvchilar
 * o'rtachasi + LTV"): the months since the teacher's first student came, then each month's figures on their own —
 * those are dear to work out (every homework of every student), so one month at a time, and cached by the server.
 */

export interface TeacherMonthRow {
  /** "2026-12" */
  month: string;
  /** Students seated in the teacher's groups at some point of the month (demo seats left out). */
  students: number;
  /** The month's LTV row; null when the viewer reads neither money nor reports, or nobody was there. */
  ltv: LtvRow | null;
}

export interface TeacherMonths {
  since: string | null;
  months: TeacherMonthRow[];
  /** Whether this viewer is shown LTV (view_money or view_reports). */
  ltv_shown: boolean;
}

export interface Means {
  /** The mean of the students' own figures; null when none has one yet. */
  rate: number | null;
  attendance_rate: number | null;
  homework_rate: number | null;
  /** How many students had a figure (the mean is over them). */
  rated: number;
  students: number;
}

export interface StudentMonth {
  id: number;
  name: string;
  rate: number | null;
  attendance_rate: number | null;
  attended: number;
  lessons: number;
  homework_rate: number | null;
  homework_count: number;
}

export interface TeacherMonth extends Means {
  month: string;
  groups: (Means & { id: number; name: string; active: boolean; student_rows: StudentMonth[] })[];
}

export const teacherPerformanceKeys = {
  months: (id: number) => ["ops", "teacher-performance", id] as const,
  month: (id: number, month: string) => ["ops", "teacher-performance", id, month] as const,
};

export function useTeacherMonths(id: number) {
  return useQuery({
    queryKey: teacherPerformanceKeys.months(id),
    queryFn: async () => (await api.get<TeacherMonths>(`/classes/ops/teachers/${id}/performance/`)).data,
  });
}

export function useTeacherMonth(id: number, month: string, enabled: boolean) {
  return useQuery({
    queryKey: teacherPerformanceKeys.month(id, month),
    queryFn: async () => (await api.get<TeacherMonth>(`/classes/ops/teachers/${id}/performance/${month}/`)).data,
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

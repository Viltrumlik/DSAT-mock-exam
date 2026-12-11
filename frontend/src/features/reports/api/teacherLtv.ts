"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * O'qituvchi LTV (`backend/classes/teacher_ltv.py`, owner 2026-12-11): for a month, how many of each teacher's
 * students they kept. LTV = kept / (students − not the teacher's doing − no reason yet). Read by Moliya › Ish haqi and
 * Hisobotlar › O'qituvchilar (`view_money` or `view_reports`); a reason is picked by whoever records leaves
 * (`manage_seats`).
 */

/** fault: the teacher's doing; not_fault: not (shown, left out); none: no reason yet (left out); closed: the group ended. */
export type LeaveState = "fault" | "not_fault" | "none" | "closed";

export interface LeaveReason {
  id: number;
  text: string;
  teacher_fault: boolean;
}

export interface MidtermVerdict {
  midterm: string;
  score: number | string;
  pass_mark: number | string;
  /** "YYYY-MM": the midterm's month, whose performance decided. */
  month: string;
  performance: number;
  teacher_fault: boolean;
}

export interface Leaver {
  student: { id: number; name: string };
  classroom: { id: number; name: string };
  left_on: string;
  state: LeaveState;
  reason: LeaveReason | null;
  /** The words typed when they left (or the reason's own). */
  note: string;
  moved_to: { id: number; name: string; teacher: string } | null;
  /** The midterm rule, when it decided this leave (ahead of any reason). */
  midterm: MidtermVerdict | null;
}

export interface LtvRow {
  teacher: { id: number | null; name: string };
  at_start: number;
  joined: number;
  total: number;
  left: Record<LeaveState, number>;
  kept: number;
  /** kept + the teacher's own leavers: what LTV is out of. */
  counted: number;
  ltv: number | null;
  leavers?: Leaver[];
}

export interface LtvReport {
  month: string;
  rows: LtvRow[];
  total: LtvRow;
  reasons: LeaveReason[];
}

export interface PickedReason {
  classroom: number;
  student: number;
  left_on: string;
  reason: number | null;
}

export const ltvKeys = {
  all: ["classes", "ltv"] as const,
  month: (month: string) => ["classes", "ltv", month] as const,
};

export function useTeacherLtv(month: string) {
  return useQuery({
    queryKey: ltvKeys.month(month),
    queryFn: async () => (await api.get<LtvReport>("/classes/ops/ltv/", { params: { month } })).data,
  });
}

export function usePickReason() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: PickedReason) => (await api.post("/classes/ops/ltv/reason/", body)).data,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ltvKeys.all });
      // O'qituvchi ulushi shows the LTV beside each share.
      void client.invalidateQueries({ queryKey: ["billing", "moliya", "teacher-pay"] });
    },
  });
}

"use client";

import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * `GET /api/access/centre/` (backend/access/views_settings.py): the centre's general settings as they stand — read
 * only, none stored there. The switches are the server's environment; the SMS panel's two are changed on /ops/sms,
 * the branches on /ops/branches. The owner's (`manage_staff`).
 */

export type Cutover = "lcup" | "shadow" | "ours";

export type CentreBranch = { id: number; name: string; region: string; address: string; is_active: boolean; groups: number };

export type CentreSettings = {
  centre: { name: string; site: string; admin: string; time_zone: string; currency: string };
  branches: CentreBranch[];
  billing: {
    cutover: Cutover;
    shadow: boolean;
    payments_open: boolean;
    mode: "month" | "lesson";
    lessons_per_month: number;
    min_topup: number;
    opened_at: string | null;
    last_tick_at: string | null;
  };
  debt: {
    freeze: boolean;
    freeze_day: number;
    sms_env: boolean;
    sms_panel: boolean;
    sms_hour: number;
    balance_env: boolean;
    balance_panel: boolean;
    balance_hour: number;
  };
  lcup: {
    enabled: boolean;
    attendance_pull: boolean;
    attendance_push: boolean;
    attendance_push_from: string | null;
    attendance_checks: boolean;
    free_trial_lessons: number;
    profile_sync: boolean;
    archive: boolean;
    archive_since: string | null;
  };
};

export const centreKeys = { all: ["ops", "settings", "centre"] as const };

export function useCentreSettings() {
  return useQuery({
    queryKey: centreKeys.all,
    queryFn: async () => (await api.get<CentreSettings>("/access/centre/")).data,
  });
}

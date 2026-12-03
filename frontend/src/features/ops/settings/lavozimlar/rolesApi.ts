"use client";

import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import { PERMISSION_LABELS } from "@/features/ops/staff/staffApi";

/**
 * `GET /api/access/roles/` (backend/access/views_settings.py): each staff role, how many accounts hold it, how many of
 * them are frozen or carry a per-person exception, and what the role gives. Read only; the owner's (`manage_staff`).
 */

export type RoleRow = {
  /** The stored role string: a canonical role, or an old one still on some account. */
  role: string;
  /** One of the platform's roles (an old string is listed apart). */
  known: boolean;
  /** Accounts holding it, as the Staff list counts them (`/ops/staff?role=…`). */
  count: number;
  frozen: number;
  /** Of them, how many carry a per-person exception (a tick on their staff page). */
  customized: number;
  /** The owner's role: every permission. */
  all: boolean;
  /** What the role gives, CRM permissions first. */
  preset: string[];
};

export type RolesPayload = {
  /** The CRM's 19 permissions, in the server's order. */
  crm: string[];
  /** The platform's own: the admin console, tests, groups. */
  platform: string[];
  /** The ones a tick on a staff page may move (every CRM permission but managing staff). */
  tickable: string[];
  roles: RoleRow[];
};

export const rolesKeys = { all: ["ops", "settings", "roles"] as const };

export function useRoles() {
  return useQuery({
    queryKey: rolesKeys.all,
    queryFn: async () => (await api.get<RolesPayload>("/access/roles/")).data,
  });
}

/** Every permission's name in Uzbek: the staff page's words, plus the two it never shows. */
export const ALL_PERMISSION_LABELS: Record<string, string> = {
  ...PERMISSION_LABELS,
  manage_staff: "Xodimlar va lavozimlarni boshqarish",
  view_dashboard: "Admin panelga kirish",
  manage_users: "Foydalanuvchilarni boshqarish",
  assign_access: "Testlarga ruxsat berish",
  create_classroom: "Guruh yaratish",
  manage_tests: "Testlarni yozish va tahrirlash",
  submit_test: "Test yechish",
};

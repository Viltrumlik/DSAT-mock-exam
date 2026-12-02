import api from "@/lib/api";
import type { CanonicalRole } from "@/lib/roles";

/**
 * Staff management, the owner's alone (`manage_staff`, plan 2026-11-12-crm-roles PR 4): a new staff account,
 * one person's permissions (the role's preset plus the owner's ticks), and turning an employee's access off.
 */

export type StaffPermissions = {
  role: string;
  /** Every permission a tick may move, in the order the card lists them. */
  tickable: string[];
  /** What the role gives. */
  preset: string[];
  /** The owner's ticks: true gives one the role does not, false takes one the role gives. */
  ticks: Record<string, boolean>;
  /** What the person holds now. */
  effective: string[];
};

export type NewStaff = {
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  username: string;
  role: CanonicalRole;
  subject?: string;
  password: string;
};

export const staffKeys = {
  permissions: (id: number) => ["ops", "staff", "permissions", id] as const,
};

export const staffApi = {
  async create(body: NewStaff): Promise<{ id: number }> {
    const payload = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== "" && v !== undefined));
    return (await api.post<{ id: number }>("/users/create/", payload)).data;
  },
  async permissions(id: number): Promise<StaffPermissions> {
    return (await api.get<StaffPermissions>(`/users/admin/people/${id}/permissions/`)).data;
  },
  async setTicks(id: number, ticks: Record<string, boolean | null>): Promise<StaffPermissions> {
    return (await api.put<StaffPermissions>(`/users/admin/people/${id}/permissions/`, { ticks })).data;
  },
  async setAccess(id: number, active: boolean): Promise<{ active: boolean; revoked: number }> {
    return (await api.post<{ active: boolean; revoked: number }>(`/users/admin/people/${id}/access/`, { active })).data;
  },
};

/** What each permission (Ruxsat) is called on a staff member's page, in Uzbek (console-uz, owner 2026-12-02). */
export const PERMISSION_LABELS: Record<string, string> = {
  view_people: "Talabalar va guruhlarni ko'rish",
  edit_people: "Talaba ma'lumotlarini tahrirlash",
  view_money: "Moliyani ko'rish",
  take_payment: "To'lov qabul qilish va qaytarish",
  void_payment: "To'lovlarni bekor qilish",
  adjust_balance: "Balansni o'zgartirish",
  set_prices: "Narxlarni belgilash",
  debt_freeze: "Qarz uchun muzlatishdan ozod qilish",
  enroll: "Talabani guruhga qo'shish",
  manage_seats: "O'rinlarni boshqarish",
  manage_groups: "Guruhlarni boshqarish",
  send_sms: "SMS kampaniya yuborish",
  send_debt_sms: "Qarz eslatmasi yuborish",
  view_reports: "Moliya hisobotlarini ko'rish",
  events_shop: "Tadbirlar, Market va postlar",
  lcup_tools: "lc-up vositalari",
  manage_expenses: "Xarajatlarni kiritish",
  manage_lessons: "Darslarni bekor qilish va ko'chirish",
};

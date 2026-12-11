"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * Sozlamalar's office lists (`backend/office/views.py`, part 5 of leaving lc-up): Xonalar, Bayram kunlari, To'lov
 * turlari, Sabablar, Teglar, Chegirma turlari. Reading needs `view_people`, changing `manage_staff`; tags go on a
 * student with `edit_people`. `options/` is what the desk's forms read, open to every desk role.
 *
 * No hand-written invalidation: since #438 the console reads every query on screen again after any write
 * (`features/ops/shell/refreshAfterWrites.ts`).
 */

export interface RoomGroup {
  id: number;
  name: string;
  days: string;
  time: string;
  teacher: string;
}

export interface RoomRow {
  id: number;
  name: string;
  capacity: number | null;
  branch: { id: number; name: string } | null;
  archived: boolean;
  groups: RoomGroup[];
}

export interface RoomListing {
  rows: RoomRow[];
  branches: { id: number; name: string }[];
}

export interface HolidayRow {
  name: string;
  from: string;
  to: string;
  days: number;
  ids: number[];
  created_by: string;
  created_at: string | null;
  past: boolean;
}

export interface HolidayListing {
  rows: HolidayRow[];
  window: { days_back: number; days_ahead: number };
}

export interface PaymentTypeRow {
  method: string;
  key: string;
  label: string;
  system: boolean;
  active: boolean;
}

export interface PaymentTypeListing {
  rows: PaymentTypeRow[];
  active_methods: string[];
}

export type ReasonKind = "chiqish" | "kelmaslik" | "qaytarish" | "chegirma";

export interface ReasonRow {
  id: number;
  kind: ReasonKind;
  text: string;
  /** A leave reason (kind chiqish) only: whether leaving for it counts against the teacher's LTV. */
  teacher_fault: boolean;
  archived: boolean;
  created_at: string | null;
}

export interface ReasonListing {
  rows: ReasonRow[];
  kinds: { value: ReasonKind; label: string }[];
}

export interface TagCell {
  id: number;
  name: string;
  color: string;
  archived: boolean;
}

export interface TagRow extends TagCell {
  students: number;
  created_at: string | null;
}

export interface DiscountTypeRow {
  id: number;
  name: string;
  amount: number | null;
  /** "12.5": a decimal as text, so nothing is rounded on the way. */
  percent: string | null;
  teacher_share: boolean;
  archived: boolean;
  created_at: string | null;
}

export interface OfficeOptions {
  rooms: { id: number; name: string; capacity: number | null }[];
  reasons: Record<ReasonKind, string[]>;
  discount_types: DiscountTypeRow[];
  tags: TagCell[];
  /** The payment methods the forms offer ("Naqd pul", …), in `billing.PaymentMethod`'s order. */
  active_methods: string[];
}

export const officeKeys = {
  all: ["office"] as const,
  options: ["office", "options"] as const,
  rooms: ["office", "rooms"] as const,
  holidays: ["office", "holidays"] as const,
  paymentTypes: ["office", "payment-types"] as const,
  reasons: ["office", "reasons"] as const,
  tags: ["office", "tags"] as const,
  studentTags: (id: number) => ["office", "student-tags", id] as const,
  discountTypes: ["office", "discount-types"] as const,
  notes: (owner: NoteOwner) => ["office", "notes", owner] as const,
};

/** Whose notes: a student's (lc-up's "Eslatma") or a group's (lc-up's "Izoh"). */
export type NoteOwner = { student: number } | { classroom: number };

export interface NoteRow {
  id: number;
  text: string;
  /** Who wrote it; empty when that account is gone. */
  author: string;
  created_at: string | null;
  /** Its author or the owner may take it off. */
  can_delete: boolean;
}

const ownerQuery = (owner: NoteOwner) =>
  "student" in owner ? `student=${owner.student}` : `classroom=${owner.classroom}`;

const get = async <T,>(path: string): Promise<T> => (await api.get<T>(`/office/${path}`)).data;
const post = async <T,>(path: string, body: unknown): Promise<T> => (await api.post<T>(`/office/${path}`, body)).data;
const patch = async <T,>(path: string, body: unknown): Promise<T> => (await api.patch<T>(`/office/${path}`, body)).data;

export const officeApi = {
  options: () => get<OfficeOptions>("options/"),
  rooms: () => get<RoomListing>("rooms/"),
  addRoom: (body: { name: string; capacity: number | null; branch: number | null }) => post<RoomRow>("rooms/", body),
  changeRoom: (id: number, body: Partial<{ name: string; capacity: number | null; branch: number | null; archived: boolean }>) =>
    patch<RoomRow>(`rooms/${id}/`, body),
  holidays: () => get<HolidayListing>("holidays/"),
  addHoliday: (body: { name: string; from: string; to: string }) => post<{ days: number; ids: number[] }>("holidays/", body),
  removeHoliday: (ids: number[]) => post<{ days: number }>("holidays/undo/", { ids }),
  paymentTypes: () => get<PaymentTypeListing>("payment-types/"),
  switchPaymentType: (key: string, active: boolean) => patch<PaymentTypeListing>(`payment-types/${key}/`, { active }),
  reasons: () => get<ReasonListing>("reasons/"),
  addReason: (body: { kind: ReasonKind; text: string; teacher_fault?: boolean }) => post<ReasonRow>("reasons/", body),
  changeReason: (id: number, body: Partial<{ text: string; archived: boolean; teacher_fault: boolean }>) =>
    patch<ReasonRow>(`reasons/${id}/`, body),
  tags: () => get<{ rows: TagRow[] }>("tags/"),
  addTag: (body: { name: string; color: string }) => post<TagRow>("tags/", body),
  changeTag: (id: number, body: Partial<{ name: string; color: string; archived: boolean }>) => patch<TagRow>(`tags/${id}/`, body),
  studentTags: (id: number) => get<{ student: number; tags: TagCell[] }>(`students/${id}/tags/`),
  setStudentTags: async (id: number, tags: number[]) =>
    (await api.put<{ student: number; tags: TagCell[] }>(`/office/students/${id}/tags/`, { tags })).data,
  notes: (owner: NoteOwner) => get<{ rows: NoteRow[] }>(`notes/?${ownerQuery(owner)}`),
  addNote: (owner: NoteOwner, text: string) => post<NoteRow>("notes/", { ...owner, text }),
  removeNote: async (id: number) => {
    await api.delete(`/office/notes/${id}/`);
  },
  discountTypes: () => get<{ rows: DiscountTypeRow[] }>("discount-types/"),
  addDiscountType: (body: DiscountTypeBody) => post<DiscountTypeRow>("discount-types/", body),
  changeDiscountType: (id: number, body: Partial<DiscountTypeBody & { archived: boolean }>) =>
    patch<DiscountTypeRow>(`discount-types/${id}/`, body),
};

export interface DiscountTypeBody {
  name: string;
  amount: number | null;
  percent: string | null;
  teacher_share: boolean;
}

/** The lists the forms read: rooms, reasons, discount types, tags and the payment methods offered. */
export function useOfficeOptions(enabled = true) {
  return useQuery({ queryKey: officeKeys.options, queryFn: officeApi.options, enabled, staleTime: 60_000 });
}

export const useRooms = () => useQuery({ queryKey: officeKeys.rooms, queryFn: officeApi.rooms });
export const useHolidays = () => useQuery({ queryKey: officeKeys.holidays, queryFn: officeApi.holidays });
export const usePaymentTypes = () => useQuery({ queryKey: officeKeys.paymentTypes, queryFn: officeApi.paymentTypes });
export const useReasons = () => useQuery({ queryKey: officeKeys.reasons, queryFn: officeApi.reasons });
export const useTags = () => useQuery({ queryKey: officeKeys.tags, queryFn: officeApi.tags });
export const useDiscountTypes = () => useQuery({ queryKey: officeKeys.discountTypes, queryFn: officeApi.discountTypes });
export const useStudentTags = (id: number) =>
  useQuery({ queryKey: officeKeys.studentTags(id), queryFn: () => officeApi.studentTags(id) });

export const useNotes = (owner: NoteOwner) =>
  useQuery({ queryKey: officeKeys.notes(owner), queryFn: () => officeApi.notes(owner) });

/** A write: the console reads what is on screen again after it (refreshAfterWrites). */
export function useOfficeWrite<A, R>(call: (args: A) => Promise<R>) {
  return useMutation({ mutationFn: call });
}

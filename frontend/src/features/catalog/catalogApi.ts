"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import api from "@/lib/api";

/**
 * Sozlamalar › Kurslar and Ball va tangalar (`backend/catalog/views.py`, leaving lc-up part 5). Reading needs
 * `view_people` (or `manage_staff`); writing needs `manage_staff`, the owner's — `can_manage` says which. Money is whole
 * so'm. After a save the console reads everything on screen again (`refreshAfterWrites`), so nothing is invalidated here.
 */

export type CourseSubject = "MATH" | "ENGLISH";
export type CourseLevel = "" | "foundation" | "junior" | "middle" | "senior";

export interface Course {
  id: number;
  name: string;
  level: CourseLevel;
  subject: CourseSubject;
  /** "Junior Math", as the reports name a group of this level and subject; "" for a course with no level. */
  key: string;
  monthly_price: number;
  lessons_per_month: number;
  lesson_minutes: number;
  description: string;
  archived: boolean;
  /** Live groups the reports would count under this course. */
  groups: number;
  updated_at: string | null;
  updated_by: string;
}

export interface CourseList {
  courses: Course[];
  can_manage: boolean;
}

export interface CourseBody {
  name?: string;
  level?: CourseLevel;
  subject?: CourseSubject;
  monthly_price?: number;
  lessons_per_month?: number;
  lesson_minutes?: number;
  description?: string;
  archived?: boolean;
}

export interface CoinRule {
  event: string;
  label: string;
  points: number;
  grants_xp: boolean;
  /** The code's value, paid while nothing is saved. */
  default: number;
  /** An active rule row holds it (false: the code's default pays). */
  saved: boolean;
}

export interface CoinSettings {
  attendance: CoinRule[];
  reasons: CoinRule[];
  points_per_coin: number;
  season: string;
  support_group_step: number;
  support_group_step_default: number;
  support_group_max: number;
  /** [alone, two, …]: what one student in a support hour earns by how many came. */
  support_ladder: number[];
  can_manage: boolean;
}

export interface CoinPatch {
  points?: Record<string, number>;
  points_per_coin?: number;
  support_group_step?: number;
}

const BASE = "/catalog";

export const catalogApi = {
  async courses(): Promise<CourseList> {
    const { data } = await api.get<CourseList>(`${BASE}/courses/`);
    return data;
  },
  async addCourse(body: CourseBody): Promise<Course> {
    const { data } = await api.post<Course>(`${BASE}/courses/`, body);
    return data;
  },
  async changeCourse(id: number, body: CourseBody): Promise<Course> {
    const { data } = await api.patch<Course>(`${BASE}/courses/${id}/`, body);
    return data;
  },
  async coins(): Promise<CoinSettings> {
    const { data } = await api.get<CoinSettings>(`${BASE}/coins/`);
    return data;
  },
  async saveCoins(body: CoinPatch): Promise<CoinSettings> {
    const { data } = await api.patch<CoinSettings>(`${BASE}/coins/`, body);
    return data;
  },
};

export const catalogKeys = {
  courses: ["catalog", "courses"] as const,
  coins: ["catalog", "coins"] as const,
};

export function useCourses(enabled = true) {
  return useQuery({ queryKey: catalogKeys.courses, queryFn: () => catalogApi.courses(), enabled, retry: false });
}

export function useAddCourse() {
  return useMutation({ mutationFn: (body: CourseBody) => catalogApi.addCourse(body) });
}

export function useChangeCourse() {
  return useMutation({ mutationFn: ({ id, ...body }: CourseBody & { id: number }) => catalogApi.changeCourse(id, body) });
}

export function useCoinSettings() {
  return useQuery({ queryKey: catalogKeys.coins, queryFn: () => catalogApi.coins() });
}

export function useSaveCoins() {
  return useMutation({ mutationFn: (body: CoinPatch) => catalogApi.saveCoins(body) });
}

/** The live course a group of this level and subject belongs to, for the group form's price. */
export function courseFor(courses: readonly Course[] | undefined, level: string, subject: string): Course | null {
  if (!courses || !level) return null;
  return courses.find((c) => !c.archived && c.level === level && c.subject === subject) ?? null;
}

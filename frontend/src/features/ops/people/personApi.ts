"use client";

import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import type { PeopleSection } from "@/features/ops/changelist/peopleApi";
import type { FinancePayment, MyFinance } from "@/features/finance/financeApi";
import type { MonthPerformance } from "@/features/classroom/types";

/**
 * One person's /ops change form: `GET /users/admin/people/<id>/` (the core the page opens with)
 * and its parts, one request each, so a slow or failing part never blanks the page
 * (backend/users/people_detail.py, people_parts.py, views_people_detail.py).
 */

export type PersonGroup = {
  id: number;
  name: string;
  subject: string;
  /** The class teacher's display name, "" when the class has none. */
  teacher: string;
  joined_at: string | null;
  /** Paired with lc-up: the seat comes and goes there, never here. */
  lcup_managed: boolean;
  /** The group card's fields (absent on an older server): the class's level, days, time, price and start. */
  level?: string;
  /** "ODD" | "EVEN" | "". */
  lesson_days?: string;
  lesson_time?: string;
  /** Whole so'm a month; null until someone states it. */
  monthly_price?: number | null;
  /** "YYYY-MM-DD": when the group starts. */
  start_date?: string | null;
  /** This learner's seat in it. */
  seat_status?: "active" | "trial" | "frozen";
  /** "YYYY-MM-DD": the day the seat was activated (lc-up's "Guruhda faollashtirilgan sana"). */
  seat_start_date?: string | null;
};

/** One lc-up payment, `lcup.finance._payment_row`: whole UZS, always positive; `kind` says which way. */
export type PersonPayment = FinancePayment;

/** `lcup.finance.student_finance(user)` plus the link itself. Null on the core when not linked. */
export type PersonLcup = MyFinance & {
  /** `LcupStudentLink.status`: "confirmed" | "auto" | "created" | "needs_review" | … */
  status: string;
  /** Null once the ledger is the master, for a student lc-up never knew. */
  lcup_student_id: number | null;
  /** Never frozen for debt (`debt_freeze_exempt_at` is set). */
  exempt: boolean;
  /** `LCUP_DEBT_FREEZE_ENABLED`: whether the debt freeze runs at all. */
  freeze_on: boolean;
  /** The duplicate-accounts phone form's state, null when never asked. */
  phone_prompt: "pending" | "confirmed" | "not_me" | "superseded" | null;
};

export type PersonDuplicate = {
  id: number;
  name: string;
  username: string;
  section: PeopleSection;
  status: string;
  last_seen: string | null;
  /** Names of the live classes they sit in. */
  groups: string[];
};

export type PersonStaffClass = {
  id: number;
  name: string;
  subject: string;
  as: "teacher" | "ta";
  students: number;
  lcup_managed: boolean;
};

export type PersonStaff = {
  lcup_teacher: { status: string; name: string } | null;
  classes: PersonStaffClass[];
  workload: { classes: number; students: number; to_review: number };
};

/** The header's at-a-glance figures (learners only). */
export type PersonGlance = {
  /** Across the student's live classes; null when nothing is marked. */
  attendance_rate: number | null;
  homework: { completed: number; total: number } | null;
  /** This month's performance across their live groups: half attendance, half homework (classes.performance). */
  performance?: MonthPerformance | null;
  mocks_taken: number;
  last_mock_total: number | null;
  /** Each live class meeting today, earliest first; `status` null = not marked yet. [] when none meets. */
  today?: { class_id: number; class_name: string; lesson_time: string; status: string | null }[];
};

/** An open one-time sign-in (phone + its last four digits) waiting to be used. */
export type PersonOneTimePassword = { expires_at: string | null; used: boolean; locked: boolean };

export type PersonCore = {
  id: number;
  /** Where the account belongs now; the page follows it there when opened under another. */
  section: PeopleSection;
  /** The profile photo; null draws initials. */
  avatar_url: string | null;
  /** Null for staff. */
  glance: PersonGlance | null;
  one_time_password: PersonOneTimePassword | null;
  /** The profile fields lc-up decides for this linked learner: the form shows them locked. */
  lcup_locked_fields?: string[];
  username: string;
  first_name: string;
  last_name: string;
  name: string;
  email: string;
  email_verified: boolean;
  phone: string;
  /** Whom to call: given to an admin about a learner, null or absent for anyone else. */
  parent?: { name: string; phone: string } | null;
  role: string;
  subject: string;
  /** `users.audience.kind_of` for learners; "active" | "frozen" for staff. */
  status: string;
  is_frozen: boolean;
  /** False once the owner turned the account's access off. */
  is_active?: boolean;
  /** Why the account is frozen: lc-up debt (lifts when paid) or an admin; null when it is not. */
  frozen_reason: "debt" | "admin" | null;
  date_joined: string | null;
  last_seen: string | null;
  /** Graded/submitted rows the account holds — the delete warning. */
  attempt_count: number;
  telegram_linked: boolean;
  lcup_created: boolean;
  /** Set by the student; ops only reads it. */
  sat: { exam_date: string | null; target_score: number | null; target_english: number | null; target_math: number | null };
  /** Learners only ([] for staff). */
  groups: PersonGroup[];
  /** Only demo seats: not a student yet (absent on an older server). */
  is_demo_only?: boolean;
  past_groups: { id: number; name: string; left_at: string | null }[];
  /** Active classes not paired with lc-up that the learner is not in — "Add to class". */
  open_classes: { id: number; name: string }[];
  lcup: PersonLcup | null;
  /**
   * The centre's own ledger account, where Take payment writes (`view_money`'s alone; null without an account).
   * `payments_open` is false while lc-up is where money is entered: the server refuses a payment until the cutover.
   */
  ledger?: { account_id: number; payments_open: boolean } | null;
  /** Whether a seat's actions (freeze, leave, fix date) are open: lc-up no longer runs. */
  seats_open?: boolean;
  /** The learner's coin balance; null when they never had a wallet. */
  coins?: number | null;
  duplicates: PersonDuplicate[];
  /** Staff only (null for learners). */
  staff: PersonStaff | null;
};

export type PersonPartName = "attendance" | "performance" | "results" | "security" | "history" | "purchases";

/** One lesson behind a month's attendance half: `counted` false for an excused one. */
export interface PerformanceLesson {
  date: string;
  group: { id: number; name: string };
  status: string;
  counted: boolean;
}

/** One homework behind a month's homework half: `percent` null when it carries nothing scoreable. */
export interface PerformanceHomework {
  id: number;
  title: string;
  group: { id: number; name: string };
  due: string;
  percent: number | null;
}

export type PerformanceMonth = MonthPerformance & {
  groups: (MonthPerformance & { id: number; name: string })[];
  facts: { lessons: PerformanceLesson[]; homework: PerformanceHomework[] };
};

/** The Performans tab (`users.people_parts.performance_part`): every month since the student came, newest first. */
export interface PersonPerformance {
  /** The day their first seat began; null when they were never in a group. */
  since: string | null;
  /** Every month added together. */
  overall: Omit<MonthPerformance, "month"> | null;
  months: PerformanceMonth[];
}

// ── Parts (backend/users/people_parts.py) ─────────────────────────────────────────────────

/** `GET …/attendance/`: every class with records, and the last nine weeks' marks (≤ 200, newest first). */
export type PersonAttendance = {
  classes: {
    id: number;
    name: string;
    /** False once the seat or the class is gone. */
    active: boolean;
    /** Percent of `counted` (EXCUSED is left out); null when nothing counts. */
    rate: number | null;
    present: number;
    late: number;
    absent: number;
    excused: number;
    counted: number;
    /** The days it meets, 0 = Monday (absent on an older server). */
    weekdays?: number[];
    lesson_time?: string;
  }[];
  recent: {
    /** "YYYY-MM-DD". */
    date: string;
    class_id: number;
    class_name: string;
    status: "PRESENT" | "LATE" | "ABSENT" | "EXCUSED" | string;
    note: string;
    /** lc-up's absence reason, "" when none. */
    reason: string;
    /** That register's `POST /attendance` to lc-up; null when none was made. */
    lcup_push: "sent" | "failed" | "refused" | null;
  }[];
};

/** `GET …/results/`: each list at most 20, newest first. */
export type PersonResults = {
  homework: { class_id: number; class_name: string; rate: number; completed: number; total: number }[];
  overdue: { id: number; title: string; class_name: string; due_at: string | null }[];
  assessments: { title: string; percent: number | null; at: string | null }[];
  mocks: { title: string; english: number | null; math: number | null; total: number | null; at: string | null }[];
  practice: { title: string; score: number | null; at: string | null }[];
  /** `scale` is the midterm's scoring scale: "SCALE_100" or "SCALE_800". */
  midterms: { title: string; score: number | null; scale: string; passed: boolean | null; at: string | null }[];
  events: {
    title: string;
    starts_at: string | null;
    status: "REGISTERED" | "CANCELLED" | string;
    attendance: "ATTENDED" | "MISSED" | string | null;
  }[];
  rewards: { xp: number; coins: number };
};

/** `GET …/security/`: live sign-in sessions (no token ever leaves the server). */
export type PersonSecurity = {
  sessions: { id: number; created_at: string | null; last_seen_at: string | null; ip: string; device: string }[];
  telegram_linked: boolean;
  email_verified: boolean;
  last_password_change: string | null;
};

/** `GET …/history/`: role changes, seats, security and admin events, lc-up payments; newest first, ≤ 200. */
export type PersonHistory = {
  items: {
    at: string;
    kind: "role" | "group" | "admin" | "security" | "payment";
    title: string;
    by: string;
    /** A day without a time (an lc-up payment): show the date alone. */
    all_day?: boolean;
  }[];
  truncated: boolean;
};

/** `GET …/purchases/`: shop orders, newest first (≤ 100). */
export type PersonPurchases = {
  orders: {
    id: number;
    item: string;
    /** "COIN" | "STRIKE". */
    currency: string;
    price: number;
    status: "PENDING" | "FULFILLED" | "CANCELLED" | string;
    status_label: string;
    note: string;
    at: string | null;
    settled_at: string | null;
  }[];
  truncated: boolean;
};

export const personKeys = {
  all: ["ops", "person"] as const,
  core: (id: number) => ["ops", "person", id] as const,
  part: (id: number, part: PersonPartName) => ["ops", "person", id, part] as const,
};

/** True for an axios-style 404: the account is missing or outside the actor's scope. */
export const isNotFound = (err: unknown) => (err as { response?: { status?: number } } | null)?.response?.status === 404;

export function usePerson(id: number) {
  return useQuery({
    queryKey: personKeys.core(id),
    queryFn: async () => (await api.get<PersonCore>(`/users/admin/people/${id}/`)).data,
    // A missing account stays missing; anything else gets two more tries.
    retry: (count, err) => !isNotFound(err) && count < 2,
  });
}

export function usePersonPart<T>(id: number, part: PersonPartName) {
  return useQuery({
    queryKey: personKeys.part(id, part),
    queryFn: async () => (await api.get<T>(`/users/admin/people/${id}/${part}/`)).data,
  });
}

export const personActions = {
  /** Signs the account out of every device; resolves to how many sessions were revoked. */
  async revokeSessions(id: number): Promise<number> {
    const { data } = await api.post<{ revoked: number }>(`/users/admin/people/${id}/revoke-sessions/`);
    return data.revoked;
  },
  /**
   * Removes the password: the account signs in once with `login` (its phone) and `code` (the
   * phone's last four digits), then must choose a new password.
   */
  async oneTimePassword(id: number): Promise<{ login: string; code: string; expires_at: string | null }> {
    const { data } = await api.post<{ login: string; code: string; expires_at: string | null }>(
      `/users/admin/people/${id}/one-time-password/`,
    );
    return data;
  },
};

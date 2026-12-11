/**
 * Classroom feature — domain types for the rebuilt classroom workspace.
 *
 * The backend currently emits membership roles ADMIN | STUDENT. The rebuild
 * introduces a richer role model (OWNER | TEACHER | TA | STUDENT); this union is
 * forward-compatible and `normalizeRole` maps legacy values until the backend
 * migration lands. Capability checks live in ./capabilities — never compare role
 * strings inline in components.
 */

import type { Classroom } from "@/lib/criticalApiContract";

export type { Classroom };

/** Rebuild role model (superset of the legacy ADMIN/STUDENT). */
export type MembershipRole = "OWNER" | "TEACHER" | "TA" | "STUDENT";

/** Raw role as it may arrive from the API today or after migration. */
export type RawRole = MembershipRole | "ADMIN" | "CO_TEACHER" | "REMOVED" | string | null | undefined;

export type ClassroomWithRole = Classroom & {
  my_role?: RawRole;
  subject?: string;
  /** Difficulty tier; see lib/levels. Blank on untagged classes. */
  level?: string;
  student_count?: number;
  members_count?: number;
  join_code?: string;
  /** Where the class meets, and the room. Both come off the serializer. */
  room_number?: string;
  /** Invite link for the class Telegram group, or "" when nobody has set one. */
  telegram_group_url?: string;
};

/** Submission workflow states — mirror of backend classes.submission_state. */
export type SubmissionStatus = "DRAFT" | "SUBMITTED" | "RETURNED" | "REVIEWED";

export interface Member {
  id: number;
  user: {
    id: number;
    email: string;
    first_name?: string;
    last_name?: string;
    username?: string;
    /** Absolute URL of the profile photo; null when the student has not uploaded one. */
    profile_image_url?: string | null;
    /**
     * The ACCOUNT role ("teacher", "admin", "support_teacher", "super_admin", …) — not to be
     * confused with `Member.role`, the membership's permission tier. See `staffTitle`.
     */
    role?: string | null;
  };
  /**
   * An account the lc-up sync created whose owner has not signed in yet. Sent only to people who
   * manage the roster (backend: classes.views ``people``); absent everywhere else.
   */
  lcup_claim_pending?: boolean;
  /** Frozen because this month is unpaid (lc-up). Roster managers only; never an amount. */
  frozen_for_debt?: boolean;
  /** This month's performance (backend: classes.performance). A student's row, for the teaching team only. */
  performance?: MonthPerformance | null;
  role: RawRole;
  joined_at?: string;
}

/**
 * A student's performance for one calendar month (backend: classes.performance): half attendance, half homework.
 * `rate` is null when neither half can be measured yet; one half missing leaves the other alone.
 */
export type MonthPerformance = {
  /** "2026-12" */
  month: string;
  rate: number | null;
  attendance_rate: number | null;
  attended: number;
  lessons: number;
  homework_rate: number | null;
  homework_count: number;
};

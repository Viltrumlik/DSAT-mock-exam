/**
 * Turning a report row into the ONE verdict shown against a student.
 *
 * Pure and separate from the components so the rules that matter are testable, and there are
 * three of them:
 *
 * 1. **A midterm with no pass mark (a pre-midterm) is *ungraded*, not failed.** The backend
 *    expresses "ungraded" three different ways depending on how far the sitting got —
 *    `pass_mark: null`, `passed: null`, `final_status: "NOT_GRADED"` — and a naive
 *    `passed === false ? "Failed"` read of any of them puts a red FAILED pill against a
 *    student who was never judged at all.
 * 2. **One student, one verdict.** The table used to carry three verdict columns (Result /
 *    Retake result / Final) which for most rows printed the same word two or three times.
 *    There is now a single {@link Outcome}, and the per-sitting facts are the scores.
 * 3. **Six labels, each with a stated meaning.** "Pending", "Awaiting result", "Not graded",
 *    "Not started" and "Scoring" were five ways of saying "no answer yet", shown in five
 *    tones with no legend anywhere. They collapse into one pill — *Awaiting result* — that
 *    carries the finer state as a subtitle, and every label on screen is explained by
 *    {@link legendFor} under the table it appears in.
 */
import { uzDate } from "@/features/console/ui";
import { SCHOOL_TIME_ZONE } from "@/lib/schoolTime";

import type { FinalStatus, MidtermBrief, MidtermState, ReportRow } from "./types";

/**
 * How a pill reads. Colour is only half of it — the tone also selects the pill's icon, so the
 * verdicts stay distinguishable without colour vision and on a monochrome print-out.
 */
export type OutcomeTone = "pass" | "fail" | "absent" | "waiting" | "ungraded";

export type Outcome = {
  tone: OutcomeTone;
  /** One of exactly six strings. The whole vocabulary of this table. */
  label: string;
  /** What the label means, for the legend under the table. */
  meaning: string;
  /** The finer state, when there is one worth showing: "in progress", "scoring", … */
  detail?: string;
};

/** A midterm is pass/fail graded iff the API gave it a pass mark. */
export function isGraded(midterm: Pick<MidtermBrief, "pass_mark">): boolean {
  return midterm.pass_mark != null;
}

/**
 * The sub-state under an "Awaiting result" pill.
 *
 * Subordinate, never a competing label: an admin decides the same thing about all of these
 * (nothing yet — come back later), and the difference only matters once they are chasing a
 * specific student.
 *
 * A two-module midterm sits in MODULE_2_ACTIVE for the whole second half, and this endpoint
 * sends that raw state; it was absent here, so the lookup returned `undefined` and the
 * student read as if nothing had come back at all.
 */
const STATE_DETAIL: Record<MidtermState, string> = {
  ABSENT: "hech ochilmagan",
  NOT_STARTED: "boshlanmagan",
  ACTIVE: "topshirilmoqda",
  MODULE_2_ACTIVE: "topshirilmoqda, 2-modulda",
  SCORING: "baholanmoqda",
  COMPLETED: "topshirilgan, natija yozilmagan",
  ABANDONED: "topshirish o'rtasida tashlab ketilgan",
};

/**
 * Any state at all in words — including one this build has never heard of.
 *
 * The map above can only describe the vocabulary that existed when it was written, and the
 * cost of a miss is not a blank: it is a *wrong* sentence, because both call sites fall
 * through to a phrasing that means "there is no result" rather than "we have no name for
 * this". A new state is sentence-cased instead, the way `classroom/MidtermPanel` does it, so
 * a raw DB enum never reaches the screen either.
 */
export function stateDetail(state: MidtermState | string | null | undefined): string | undefined {
  if (!state) return undefined;
  const known = STATE_DETAIL[state as MidtermState];
  if (known) return known;
  const words = String(state).toLowerCase().replace(/_/g, " ").trim();
  return words ? `holat “${words}” — bu sahifada uning nomi hali yo'q` : undefined;
}

/** True when the student is still sitting the paper, on whichever module. */
export function isInProgress(state: MidtermState | string | null | undefined): boolean {
  return state === "ACTIVE" || state === "MODULE_2_ACTIVE";
}

const PASSED: Outcome = {
  tone: "pass",
  label: "O'tdi",
  meaning: "Birinchi topshirishda o'tish baliga yetdi yoki undan oshdi.",
};

const PASSED_ON_RETAKE: Outcome = {
  tone: "pass",
  label: "Qayta topshirishda o'tdi",
  meaning: "Birinchi marta o'tish baliga yetmadi, qayta topshirishda o'tdi. O'tgan deb hisoblanadi.",
};

const FAILED: Outcome = {
  tone: "fail",
  label: "Yiqildi",
  meaning: "Imtihonni (va berilgan qayta topshirishni) topshirdi, lekin o'tish baliga yetmadi.",
};

const ABSENT: Outcome = {
  tone: "absent",
  label: "Kelmadi",
  meaning: "Ro'yxatda bor, lekin imtihonni topshirmagan. Har bir foizda o'tmagan deb hisoblanadi.",
};

const NOT_GRADED: Outcome = {
  tone: "ungraded",
  label: "Baholanmaydi",
  meaning: "Pre-midterm: ball qo'yiladi, lekin o'tdi/yiqildi deb baholanmaydi, shuning uchun undan hech kim o'tmaydi ham, yiqilmaydi ham.",
};

const AWAITING = (detail?: string): Outcome => ({
  tone: "waiting",
  label: "Natija kutilmoqda",
  meaning: "Hali natija yo'q — hali topshirmoqda yoki topshirgan, lekin natija berilmagan. Bu yiqilish emas.",
  detail,
});

/**
 * The single verdict for one student on one midterm (retake included).
 *
 * `graded` is what separates "we are still waiting for a verdict" from "there will never be
 * one", which is why it is a parameter rather than something inferred from the row.
 */
export function outcomeFor(row: ReportRow, graded: boolean): Outcome {
  if (!graded) return NOT_GRADED;
  switch (row.final_status as FinalStatus) {
    case "PASSED":
      return PASSED;
    case "PASSED_ON_RETAKE":
      return PASSED_ON_RETAKE;
    case "FAILED":
      return FAILED;
    case "ABSENT":
      return ABSENT;
    case "NOT_GRADED":
      return NOT_GRADED;
    default: {
      // PENDING, plus any status a newer backend adds. An absent student reaches here only
      // when the wire says PENDING and the attempt says ABSENT; say Absent, not Awaiting.
      if (row.midterm_state === "ABSENT") return ABSENT;
      return AWAITING(stateDetail(row.midterm_state));
    }
  }
}

const TONE_ORDER: Record<OutcomeTone, number> = {
  pass: 0,
  fail: 1,
  absent: 2,
  waiting: 3,
  ungraded: 4,
};

/**
 * The legend for a table: every label actually used in it, once, in a fixed order.
 *
 * Built from the rendered rows rather than from the full vocabulary so the legend explains
 * what is on screen and nothing else.
 */
export function legendFor(outcomes: Outcome[]): Outcome[] {
  const seen = new Map<string, Outcome>();
  for (const o of outcomes) {
    if (!seen.has(o.label)) seen.set(o.label, { ...o, detail: undefined });
  }
  return [...seen.values()].sort(
    (a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || a.label.localeCompare(b.label),
  );
}

/** "440 / 800", or an em dash when there is no score to show. */
export function formatScore(score: number | null, ceiling?: number | null): string {
  if (score == null) return "—";
  return ceiling ? `${score} / ${ceiling}` : String(score);
}

/**
 * A score cell in words when there is no number.
 *
 * The old table printed one em dash for three different situations — never sat it, sat it
 * and has no score, has no retake to sit — separated only by a tooltip. Each now says what
 * it is.
 */
export function scoreText(
  score: number | null,
  ceiling: number | null | undefined,
  state: MidtermState | null,
): string {
  if (score != null) return formatScore(score, ceiling);
  if (state === "ABSENT" || state == null) return "Topshirmagan";
  if (state === "NOT_STARTED") return "Boshlanmagan";
  // Both halves of a two-module paper are "still sitting it". MODULE_2_ACTIVE used to fall
  // past every branch here and land on "No score recorded", which reads as "handed in,
  // nothing came back" — the opposite of what is happening.
  if (isInProgress(state)) return "Topshirilmoqda";
  if (state === "ABANDONED") return "Tashlab ketilgan";
  if (state === "SCORING" || state === "COMPLETED") return "Ball yozilmagan";
  // A state this build has never heard of is not evidence that a sitting came back empty.
  // "No score yet" claims only what is actually known.
  return "Hali ball yo'q";
}

/**
 * How many retake papers a listed midterm has — or `null` when the list does not say.
 *
 * Both admin report endpoints now send `retakes[]`, so this is an exact count and the caveat
 * built on it can be exact too: with more than one retake the table's retake COLUMN is headed
 * by the oldest paper while a student's cell may come from any of them.
 *
 * `null` survives for one reason: it is what an older server (or a payload assembled by
 * something other than `ReportClassroomDetailView`) would produce, and "I cannot count them"
 * must never collapse into "there is one". A `retake` object with no `retakes` array is
 * exactly that state.
 */
export function retakeCountOf(row: {
  retake: unknown | null;
  retakes?: readonly unknown[];
}): number | null {
  if (Array.isArray(row.retakes)) return row.retakes.length;
  return null;
}

/** Why a retake cell is empty for a student who was never offered one. */
export const NOT_OFFERED = "Berilmagan";

export const NOT_OFFERED_REASON =
  "Qayta topshirish faqat midtermdan yiqilgan talabaga beriladi — bu talaba undan o'tgan yoki hali natijasi yo'q.";

/** True when this row is one an admin has to act on. Drives the table's own filter. */
export function isFailed(row: ReportRow): boolean {
  return row.final_status === "FAILED";
}

export function filterRows(rows: ReportRow[], onlyFailed: boolean): ReportRow[] {
  return onlyFailed ? rows.filter(isFailed) : rows;
}

/** "21 Jul 2026, 09:00" — the scheduled sitting, or an em dash when never scheduled. */
export function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: SCHOOL_TIME_ZONE });
  return `${uzDate(d)}, ${time}`;
}

/** `Classroom.subject` → English. Never render the raw enum. */
export function classroomSubjectLabel(subject: string | null | undefined): string {
  if (!subject) return "";
  const key = subject.toUpperCase();
  if (key === "ENGLISH") return "English";
  if (key === "MATH") return "Math";
  if (key === "BOTH") return "English va Math";
  return subject;
}

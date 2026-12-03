/**
 * Today's cards (design handoff v0.3, AdminToday board): where "Mark attendance" goes, the next SAT and mock
 * sitting, this week's events.
 */
import { describe, expect, it } from "vitest";

import type { LessonRow, LessonsToday } from "../../lessonsToday";
import { eventsThisWeek, markAttendanceHref, nextExamDate, nextSitting } from "../cards";

const lesson = (id: number, phase: LessonRow["phase"], register: Partial<LessonRow["register"]> = {}): LessonRow => ({
  classroom: { id, name: `Class ${id}` },
  teacher: { id: 1, name: "Kamola" },
  starts_at: "2026-11-11T09:00:00+05:00",
  ends_at: "2026-11-11T11:00:00+05:00",
  phase,
  register: { roster: 8, marked: 0, present: 0, late: 0, absent: 0, excused: 0, taken: false, state: "open", closes_at: null, ...register },
});
const day = (lessons: LessonRow[]): LessonsToday => ({ date: "2026-11-11", lessons, counts: { lessons: lessons.length, now: 0, not_marked: 0, no_teacher: 0 } });

describe("Mark attendance", () => {
  it("opens the first register still to fix, else the lesson on now, else the classrooms", () => {
    expect(markAttendanceHref(day([lesson(4, "now"), lesson(6, "ended")]))).toBe("/ops/classrooms/6?tab=attendance");
    expect(markAttendanceHref(day([lesson(4, "now"), lesson(6, "ended", { taken: true })]))).toBe("/ops/classrooms/4?tab=attendance");
    expect(markAttendanceHref(day([lesson(5, "upcoming")]))).toBe("/ops/classrooms");
  });
});

describe("Platform", () => {
  it("finds the next active SAT date on or after today", () => {
    expect(
      nextExamDate(
        [
          { exam_date: "2026-10-04", is_active: true },
          { exam_date: "2027-03-13", is_active: true, label: "March" },
          { exam_date: "2026-12-06", is_active: false },
        ],
        "2026-11-11",
      ),
    ).toEqual({ exam_date: "2027-03-13", is_active: true, label: "March" });
  });
  it("finds the next mock sitting that has not ended or been cancelled", () => {
    const s = (id: number, session_date: string, status: string) => ({ id, session_date, status, title: `S${id}`, mock_title: "Full Mock 5" }) as never;
    expect(nextSitting([s(1, "2026-11-08", "ENDED"), s(2, "2026-11-20", "CANCELLED"), s(3, "2026-11-14", "OPEN")], "2026-11-11")).toMatchObject({ id: 3 });
  });
  it("counts events starting in the coming seven days", () => {
    const now = new Date("2026-11-11T10:00:00Z");
    expect(eventsThisWeek([{ starts_at: "2026-11-12T10:00:00Z" }, { starts_at: "2026-11-20T10:00:00Z" }, { starts_at: "2026-11-10T10:00:00Z" }], now)).toBe(1);
  });
});

/**
 * The class page's graphics (PR 11a): what "Lessons" and "Handed in" say in their one line, and which
 * assignments the homework chart draws (only those already due, by the centre's day).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HandedInChart, LessonsChart, fullDay, homeworkFinding, lessonsFinding, shortDay, tashkentDay } from "../graphics";

const lesson = (date: string, present: number, absent: number, late = 0, excused = 0) => ({
  date,
  present,
  late,
  absent,
  excused,
  lcup_push: null,
});

describe("lessonsFinding", () => {
  it("names the lesson most were missing from, the latest on a tie", () => {
    expect(lessonsFinding([lesson("2026-11-03", 10, 4), lesson("2026-11-05", 12, 2), lesson("2026-11-07", 10, 4)])).toBe(
      "Eng ko'p qoldirilgan: Sh 7-noyabr, 14 tadan 4 tasi kelmadi.",
    );
  });

  it("says attendance held when no lesson lost a quarter", () => {
    expect(lessonsFinding([lesson("2026-11-03", 13, 1), lesson("2026-11-05", 12, 2)])).toBe(
      "Davomat barqaror: bir darsda ko'pi bilan 2 ta talaba kelmadi.",
    );
  });

  it("says so when nobody was absent", () => {
    expect(lessonsFinding([lesson("2026-11-03", 14, 0, 1)])).toBe("Belgilangan oxirgi 1 ta darsda hech kim dars qoldirmadi.");
    expect(lessonsFinding([])).toBe("");
  });

  it("leaves a register nobody has marked yet out of it", () => {
    // Today's register is open and empty: it is not "no one was absent".
    expect(lessonsFinding([lesson("2026-11-09", 12, 2), lesson("2026-11-11", 0, 0)])).toBe(
      "Davomat barqaror: bir darsda ko'pi bilan 2 ta talaba kelmadi.",
    );
    expect(lessonsFinding([lesson("2026-11-11", 0, 0)])).toBe("Bu jurnallarda hali hech narsa belgilanmagan.");
  });
});

describe("homeworkFinding", () => {
  it("counts the assignments under half handed in", () => {
    expect(homeworkFinding([{ turned_in: 3, students: 14 }, { turned_in: 7, students: 14 }, { turned_in: 12, students: 14 }])).toBe(
      "3 ta vazifadan 1 tasini talabalarning yarmidan kami topshirdi.",
    );
  });

  it("says when every one reached half", () => {
    expect(homeworkFinding([{ turned_in: 7, students: 14 }, { turned_in: 9, students: 14 }])).toBe("2 ta vazifaning har birini talabalarning kamida yarmi topshirdi.");
    expect(homeworkFinding([{ turned_in: 9, students: 14 }])).toBe("Talabalarning kamida yarmi topshirdi.");
  });

  it("does not call an empty class's homework handed in", () => {
    expect(homeworkFinding([{ turned_in: 0, students: 0 }, { turned_in: 0, students: 0 }])).toBe(
      "Guruhda bularni topshiradigan talaba yo'q.",
    );
    expect(homeworkFinding([{ turned_in: 0, students: 0 }, { turned_in: 2, students: 14 }])).toBe(
      "1 ta vazifadan 1 tasini talabalarning yarmidan kami topshirdi.",
    );
  });
});

describe("days", () => {
  it("reads a date and a due moment the centre's way", () => {
    expect(shortDay("2026-11-04")).toBe("4-noyabr");
    expect(fullDay("2026-11-04")).toBe("Ch 4-noyabr");
    // 20:30 UTC on the 3rd is already the 4th in Tashkent (UTC+5).
    expect(tashkentDay("2026-11-03T20:30:00Z")).toBe("2026-11-04");
  });
});

describe("the charts", () => {
  let host: HTMLElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("draws the last 12 lessons, oldest first", () => {
    const sessions = Array.from({ length: 15 }, (_, i) => lesson(`2026-10-${String(30 - i).padStart(2, "0")}`, 10, 1));
    act(() => root.render(<LessonsChart sessions={sessions} />));
    const tips = [...host.querySelectorAll("svg title")].map((t) => t.textContent);
    expect(tips).toHaveLength(12);
    expect(tips[0]).toMatch(/^Du 19-oktabr:/);
    expect(tips.at(-1)).toMatch(/^Ju 30-oktabr:/);
  });

  it("draws only assignments already due, and nothing when none is", () => {
    const now = Date.parse("2026-11-11T12:00:00Z");
    const assignments = [
      { id: 3, title: "Next week", due_at: "2026-11-18T10:00:00Z", turned_in: 0, students: 14 },
      { id: 2, title: "Ratios", due_at: "2026-11-06T10:00:00Z", turned_in: 5, students: 14 },
      { id: 1, title: "Quadratics", due_at: "2026-11-02T10:00:00Z", turned_in: 12, students: 14 },
      { id: 0, title: "Undated", due_at: null, turned_in: 3, students: 14 },
    ];
    act(() => root.render(<HandedInChart assignments={assignments} now={now} />));
    expect([...host.querySelectorAll("svg title")].map((t) => t.textContent)).toEqual([
      "Quadratics · muddati Du 2-noyabr: 12 topshirildi, 2 topshirilmadi",
      "Ratios · muddati Ju 6-noyabr: 5 topshirildi, 9 topshirilmadi",
    ]);
    expect(host.textContent).toContain("2 ta vazifadan 1 tasini talabalarning yarmidan kami topshirdi.");
    act(() => root.render(<HandedInChart assignments={assignments.slice(0, 1)} now={now} />));
    expect(host.textContent).toBe("");
  });
});

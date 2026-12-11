/**
 * O'qituvchi LTV (owner 2026-12-11): per teacher the month's students, who left and why, what was kept and the LTV; a
 * row opens to its leavers, where whoever records leaves picks a reason, and a failed midterm says why it decided.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, button, click, mount, pick, setUp, tearDown, text } from "@/features/finance/salaries/__tests__/harness";

const get = vi.fn();
const post = vi.fn();
let codes: string[] = [];

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/features/ops/useCan", () => ({ useCan: () => (...wanted: string[]) => wanted.some((c) => codes.includes(c)) }));

const { TeacherLtv } = await import("../TeacherLtv");

const LEFT = { fault: 1, not_fault: 1, none: 1, closed: 0 };
const AZIZA = {
  teacher: { id: 40, name: "Aziza" },
  at_start: 6, joined: 1, total: 7, left: LEFT, kept: 4, counted: 5, ltv: 80,
  leavers: [
    {
      student: { id: 1, name: "Bekzod" }, classroom: { id: 7, name: "Junior A" }, left_on: "2026-12-03", state: "fault",
      reason: { id: 3, text: "SAT topshirdi", teacher_fault: false }, note: "SAT topshirdi", moved_to: null,
      midterm: { midterm: "Month 2", score: 40, pass_mark: 60, month: "2026-11", performance: 92, teacher_fault: true },
    },
    {
      student: { id: 2, name: "Dilnoza" }, classroom: { id: 7, name: "Junior A" }, left_on: "2026-12-05", state: "none",
      reason: null, note: "Boshqa shahar", moved_to: { id: 9, name: "Junior B", teacher: "Bobur" }, midterm: null,
    },
  ],
};
const REPORT = {
  month: "2026-12",
  rows: [AZIZA],
  total: { ...AZIZA, teacher: { id: null, name: "Jami" }, leavers: undefined },
  reasons: [
    { id: 3, text: "SAT topshirdi", teacher_fault: false },
    { id: 4, text: "Ustozni yoqtirmadi", teacher_fault: true },
  ],
};

beforeEach(() => {
  setUp();
  get.mockReset();
  post.mockReset();
  codes = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-11T10:00:00+05:00"));
});
afterEach(() => {
  vi.useRealTimers();
  tearDown();
});

describe("TeacherLtv", () => {
  it("shows each teacher's counts and LTV for the month", async () => {
    answerGets(get, { "/classes/ops/ltv/": REPORT });
    await mount(<TeacherLtv />);
    expect(get).toHaveBeenCalledWith("/classes/ops/ltv/", { params: { month: "2026-12" } });
    const cells = [...document.querySelector('tr[data-teacher="40"]')!.querySelectorAll("td")].map((td) => td.textContent?.trim());
    expect(cells.slice(2)).toEqual(["6", "1", "7", "1", "1", "1", "0", "4", "80%"]);
    expect(document.querySelector("tr[data-leaver]")).toBeNull();
  });

  it("opens to the leavers: where they went, the midterm's say, and no picker without manage_seats", async () => {
    answerGets(get, { "/classes/ops/ltv/": REPORT });
    await mount(<TeacherLtv />);
    await click(button("Aziza: chiqqanlar"));
    expect(document.querySelectorAll("tr[data-leaver]")).toHaveLength(2);
    expect(text()).toContain("Midterm yiqildi: Month 2 (40 / 60) · 2026-11 performansi 92% ≥ 80%");
    expect(text()).toContain("→ Junior B (Bobur)");
    expect(text()).toContain("Yozilgan: Boshqa shahar");
    expect(document.querySelector("select")).toBeNull();
  });

  it("picks a reason for a leave lc-up brought without one", async () => {
    codes = ["manage_seats"];
    answerGets(get, { "/classes/ops/ltv/": REPORT });
    post.mockResolvedValue({ data: {} });
    await mount(<TeacherLtv />);
    await click(button("Aziza: chiqqanlar"));
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Dilnoza: chiqish sababi"]')!;
    expect(select.value).toBe("");
    await act(async () => {
      select.value = "4";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(post).toHaveBeenCalledWith("/classes/ops/ltv/reason/", { classroom: 7, student: 2, left_on: "2026-12-05", reason: 4 });
  });
});

const BOBUR = {
  teacher: { id: 41, name: "Bobur" },
  at_start: 10, joined: 0, total: 10, left: { fault: 2, not_fault: 0, none: 0, closed: 0 }, kept: 8, counted: 10, ltv: 60,
  leavers: [],
};
const TWO = { ...REPORT, rows: [AZIZA, BOBUR] };
const teachers = () => [...document.querySelectorAll("tr[data-teacher]")].map((r) => r.getAttribute("data-teacher"));

describe("TeacherLtv, read at a glance", () => {
  it("sums the month up in cards and says how many leaves still wait for a reason", async () => {
    answerGets(get, { "/classes/ops/ltv/": REPORT });
    await mount(<TeacherLtv />);
    expect(text()).toContain("Umumiy LTV80%4 / 5 o'quvchi qoldi");
    expect(text()).toContain("Sabab kutilmoqda1foizga kirmayapti");
    expect(text()).toContain("1 ta chiqishga sabab qo'yilmagan");
  });

  it("shows only the teachers with leaves waiting for a reason, opened", async () => {
    answerGets(get, { "/classes/ops/ltv/": TWO });
    await mount(<TeacherLtv />);
    expect(teachers()).toEqual(["40", "41"]);
    await click(button("Ularni ko'rsatish"));
    expect(teachers()).toEqual(["40"]);
    expect(document.querySelectorAll("tr[data-leaver]")).toHaveLength(2);
  });

  it("sorts by LTV, the worst first, and links each teacher to their profile's Performans tab", async () => {
    answerGets(get, { "/classes/ops/ltv/": TWO });
    await mount(<TeacherLtv />);
    await pick("Tartib", "LTV: pastdan");
    expect(teachers()).toEqual(["41", "40"]);
    const link = document.querySelector<HTMLAnchorElement>('tr[data-teacher="41"] a')!;
    expect(link.getAttribute("href")).toBe("/ops/staff/41?tab=performance");
  });
});

/**
 * The teacher profile's Performans tab (owner 2026-12-11, "O'quvchilar o'rtachasi + LTV"): every month since the
 * teacher's first student, newest first; each month's means come on their own request, one month after another; the
 * newest month opens with each group's students and who left; LTV only for whoever may read it.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TeacherMonth, TeacherMonths } from "../teacherPerformanceApi";

const get = vi.fn();

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a) },
}));

const { TeacherPerformanceSection } = await import("../sections/TeacherPerformanceSection");

let host: HTMLElement;
let root: Root;

const LTV = {
  teacher: { id: 9, name: "Aziza" },
  total: 10,
  started: 9,
  joined: 1,
  left: { fault: 1, not_fault: 1, none: 1, closed: 0 },
  counted: 9,
  kept: 8,
  ltv: 88.9,
  leavers: [
    {
      student: { id: 31, name: "Ali Valiyev" },
      classroom: { id: 3, name: "Junior A" },
      left_on: "2026-12-05",
      moved_to: null,
      state: "none",
      reason: null,
      note: "",
      midterm: null,
      by: null,
    },
  ],
};

const MONTHS: TeacherMonths = {
  since: "2026-11-03",
  ltv_shown: true,
  months: [
    { month: "2026-12", students: 10, ltv: LTV as never },
    { month: "2026-11", students: 8, ltv: null },
  ],
};

const DECEMBER: TeacherMonth = {
  month: "2026-12",
  rate: 62.5,
  attendance_rate: 75,
  homework_rate: 50,
  rated: 2,
  students: 3,
  groups: [
    {
      id: 3,
      name: "Junior A",
      active: true,
      rate: 62.5,
      attendance_rate: 75,
      homework_rate: 50,
      rated: 2,
      students: 3,
      student_rows: [
        { id: 31, name: "Ali Valiyev", rate: 25, attendance_rate: 50, attended: 1, lessons: 2, homework_rate: 0, homework_count: 1 },
        { id: 32, name: "Bek Karimov", rate: 100, attendance_rate: 100, attended: 2, lessons: 2, homework_rate: 100, homework_count: 1 },
        { id: 33, name: "Yangi", rate: null, attendance_rate: null, attended: 0, lessons: 0, homework_rate: null, homework_count: 0 },
      ],
    },
  ],
};
const NOVEMBER: TeacherMonth = { ...DECEMBER, month: "2026-11", rate: 80, groups: [] };

let release: (() => void) | null = null;

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function render(months: TeacherMonths = MONTHS, holdNovember = false) {
  get.mockImplementation((url: string) => {
    if (url === "/classes/ops/teachers/9/performance/") return Promise.resolve({ data: months });
    if (url === "/classes/ops/teachers/9/performance/2026-12/") return Promise.resolve({ data: DECEMBER });
    if (url === "/classes/ops/teachers/9/performance/2026-11/") {
      if (!holdNovember) return Promise.resolve({ data: NOVEMBER });
      return new Promise((resolve) => {
        release = () => resolve({ data: NOVEMBER });
      });
    }
    return Promise.reject(new Error(`unexpected ${url}`));
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root.render(<QueryClientProvider client={client}>{<TeacherPerformanceSection id={9} />}</QueryClientProvider>));
  await flush();
}

const rateOf = (month: string) => host.querySelector(`tr[data-month="${month}"] [data-testid="month-rate"]`)?.textContent;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  get.mockReset();
  release = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("TeacherPerformanceSection", () => {
  it("lists every month since the first student, newest first, each with its mean and LTV", async () => {
    await render();
    expect([...host.querySelectorAll("tr[data-month]")].map((r) => r.getAttribute("data-month"))).toEqual(["2026-12", "2026-11"]);
    expect(rateOf("2026-12")).toBe("62.5 %");
    expect(rateOf("2026-11")).toBe("80 %");
    expect(host.querySelector('tr[data-month="2026-12"] [data-testid="month-ltv"]')?.textContent).toBe("88.9 %");
    expect(host.querySelector('tr[data-month="2026-11"] [data-testid="month-ltv"]')?.textContent).toBe("—");
  });

  it("asks for the months one after another, the newest first", async () => {
    await render(MONTHS, true);
    const urls = get.mock.calls.map((c) => c[0]);
    expect(urls.indexOf("/classes/ops/teachers/9/performance/2026-12/")).toBeLessThan(
      urls.indexOf("/classes/ops/teachers/9/performance/2026-11/"),
    );
    expect(rateOf("2026-11")).toBe("…");
    await act(async () => release?.());
    await flush();
    expect(rateOf("2026-11")).toBe("80 %");
  });

  it("opens the newest month with each student's own figure and who left", async () => {
    await render();
    const facts = host.querySelector('tr[data-month-facts="2026-12"]')!;
    expect(facts.textContent).toContain("2 / 3 o'quvchi bo'yicha");
    expect([...facts.querySelectorAll("tr[data-student]")].map((r) => r.getAttribute("data-student"))).toEqual(["31", "32", "33"]);
    expect(facts.querySelector('tr[data-student="31"]')?.textContent).toContain("1 / 2");
    expect(facts.querySelector('tr[data-leaver="31"]')?.textContent).toContain("Ali Valiyev");
    expect(host.querySelector('tr[data-month-facts="2026-11"]')).toBeNull();
  });

  it("shows no LTV to whoever may not read it", async () => {
    await render({ ...MONTHS, ltv_shown: false, months: MONTHS.months.map((m) => ({ ...m, ltv: null })) });
    expect(host.querySelector('[data-testid="month-ltv"]')).toBeNull();
    expect(host.textContent).not.toContain("LTV");
    expect(rateOf("2026-12")).toBe("62.5 %");
  });
});

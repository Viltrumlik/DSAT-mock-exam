/**
 * The profile's Performans tab (owner 2026-12-11): every month since the student came, newest first and opened, with
 * the facts behind it — the formula, each group, every lesson (excused shown, not counted) and every homework's score.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PersonPerformance } from "../personApi";

const get = vi.fn();

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a) },
}));

const { PerformanceSection } = await import("../sections/PerformanceSection");

let host: HTMLElement;
let root: Root;

const blank = { attended: 0, lessons: 0, attendance_rate: null, homework_rate: null, homework_count: 0, rate: null };
const DECEMBER = {
  month: "2026-12", rate: 75, attendance_rate: 100, attended: 1, lessons: 1, homework_rate: 50, homework_count: 2,
  groups: [
    { id: 3, name: "Junior A", month: "2026-12", rate: 100, attendance_rate: 100, attended: 1, lessons: 1, homework_rate: 100, homework_count: 1 },
    { id: 4, name: "Reading B", month: "2026-12", rate: 0, attendance_rate: null, attended: 0, lessons: 0, homework_rate: 0, homework_count: 1 },
  ],
  facts: {
    lessons: [
      { date: "2026-12-04", group: { id: 3, name: "Junior A" }, status: "EXCUSED", counted: false },
      { date: "2026-12-02", group: { id: 3, name: "Junior A" }, status: "LATE", counted: true },
    ],
    homework: [
      { id: 21, title: "HW 2", group: { id: 4, name: "Reading B" }, due: "2026-12-05", percent: 0 },
      { id: 20, title: "HW 1", group: { id: 3, name: "Junior A" }, due: "2026-12-03", percent: 100 },
    ],
  },
};
const NOVEMBER = { month: "2026-11", ...blank, groups: [], facts: { lessons: [], homework: [] } };
const DATA: PersonPerformance = {
  since: "2026-11-10",
  overall: { rate: 75, attendance_rate: 100, attended: 1, lessons: 1, homework_rate: 50, homework_count: 2 },
  months: [DECEMBER, NOVEMBER],
};

async function render(data: unknown) {
  get.mockImplementation((url: string) =>
    url === "/users/admin/people/7/performance/" ? Promise.resolve({ data }) : Promise.reject(new Error(`unexpected ${url}`)),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root.render(<QueryClientProvider client={client}>{<PerformanceSection id={7} />}</QueryClientProvider>));
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

const monthButton = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  get.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("PerformanceSection", () => {
  it("lists every month since coming, newest first, with the whole since then", async () => {
    await render(DATA);
    expect([...host.querySelectorAll("tr[data-month]")].map((r) => r.getAttribute("data-month"))).toEqual(["2026-12", "2026-11"]);
    expect(host.querySelector('[data-testid="performance-overall"]')?.textContent).toBe("75 %");
    expect(host.textContent).toContain("2 oy");
    const december = [...host.querySelector('tr[data-month="2026-12"]')!.querySelectorAll("td")].map((td) => td.textContent);
    expect(december.slice(1)).toEqual(["100 % · 1 / 1", "50 % · 2 ta", "75 %"]);
    expect(host.querySelector('tr[data-month="2026-11"]')!.textContent).toContain("—");
  });

  it("opens the newest month to its facts: the formula, the groups, each lesson and each homework", async () => {
    await render(DATA);
    const facts = host.querySelector('tr[data-month-facts="2026-12"]')!;
    expect(facts.querySelector('[data-testid="performance-formula"]')?.textContent).toBe(
      "Performans = davomat 100 % × 50 % + uy vazifa 50 % × 50 % = 75 %",
    );
    expect([...facts.querySelectorAll("tr[data-group]")].map((r) => r.querySelector("td")?.textContent)).toEqual(["Junior A", "Reading B"]);
    const lessons = [...facts.querySelectorAll("tr[data-lesson]")].map((r) => r.textContent);
    expect(lessons[0]).toContain("Sababli");
    expect(lessons[0]).toContain("Yo'q (sababli)");
    expect(lessons[1]).toContain("Kechikdi");
    expect(facts.querySelector('tr[data-homework="20"]')?.textContent).toContain("100 %");
    expect(facts.querySelector('tr[data-homework="21"]')?.textContent).toContain("0 %");
    expect(host.querySelector('tr[data-month-facts="2026-11"]')).toBeNull();
  });

  it("opens and closes a month on a click; an empty month says why", async () => {
    await render(DATA);
    await act(async () => monthButton("Noyabr 2026").click());
    expect(host.querySelector('tr[data-month-facts="2026-11"]')?.textContent).toContain("Bu oy hisoblashga ma'lumot yo'q");
    await act(async () => monthButton("Dekabr 2026").click());
    expect(host.querySelector('tr[data-month-facts="2026-12"]')).toBeNull();
  });

  it("says so for a student never in a group", async () => {
    await render({ since: null, overall: null, months: [] });
    expect(host.textContent).toContain("Ma'lumot topilmadi");
  });
});

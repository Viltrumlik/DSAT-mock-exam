/**
 * /ops — the Dashboard, lc-up's (user 2026-12-03). The period switch on top; lc-up's tiles, each to its page; under
 * them the desk's day (today's lessons, "Davomatni belgilash", what needs them, the lessons on now); then the course,
 * branch and teacher cards and the year of money. Money only for view_reports, people only for view_people; a failed
 * read says so and is never shown as zero.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, TEACHER_ME } from "@/features/ops/testing/me";

const get = vi.fn();
let me: Record<string, unknown> = {};
vi.mock("@/lib/api", () => ({ default: { get: (...a: unknown[]) => get(...a) } }));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ me }) }));

const { TodayPage, todayDate } = await import("../TodayPage");
const { dashboardTiles, mln } = await import("../Dashboard");
const { changePercent } = await import("../dashboardApi");
// The dialog's day and count line are the timetable's own words (area B's), read from it rather than spelled here.
const { dayCountLine, longDay } = await import("../../timetable/timetable");

const LESSON = (id: number, name: string, phase: string, register: Record<string, unknown>, teacher: { id: number; name: string } | null = { id: 1, name: "Muxlisa" }) => ({
  classroom: { id, name, room: "3" },
  teacher,
  starts_at: "2026-11-11T10:00:00+05:00",
  ends_at: "2026-11-11T11:30:00+05:00",
  phase,
  register: { roster: 8, marked: 0, present: 0, late: 0, absent: 0, excused: 0, taken: false, state: "open", closes_at: null, ...register },
});

const PEOPLE = {
  active: { value: 228, total: 322 },
  trial: { value: 5 },
  frozen: { value: 1 },
  stopped: { value: 2 },
  started: { value: 6, prev: 92 },
  left: { value: 2, prev: 1 },
  demo_came: { value: 3 },
  demo_missed: { value: 1 },
  attendance: { value: 87.5, came: 140, marked: 160 },
  groups: { value: 24, new: 0, teachers: 9 },
};
const MONEY = {
  payments: { value: 4_098_000, prev: 149_000_000, refunded: 50_000 },
  first_payment: { value: 0, prev: 4 },
  extra_income: { value: 0, prev: 0 },
  kirim: { value: 4_048_000, prev: 149_000_000 },
  expenses: { value: 1_000_000, prev: 0 },
  salaries: { value: 0, prev: 2_000_000 },
  chiqim: { value: 1_000_000, prev: 2_000_000, net: 3_048_000 },
  debt: { value: 193_475_403 },
  debtors: { value: 373 },
};
const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, kirim: i === 10 ? 149_000_000 : 0, salaries: 0, expenses: 0 }));
const DASH = {
  period: { kind: "month", from: "2026-12-01", to: "2026-12-03", prev_from: "2026-11-01", prev_to: "2026-11-30" },
  generated_at: "2026-12-03T11:18:00Z",
  people: PEOPLE,
  money: MONEY,
  courses: {
    groups: [{ label: "Junior Math", value: 5 }, { label: "Senior English", value: 4 }],
    students: [{ label: "Junior Math", value: 82 }, { label: "Junior English", value: 49 }],
    revenue: [{ label: "Junior Math", value: 2_000_000 }],
  },
  branches: { students: [{ label: "Master SAT", value: 228 }], revenue: [{ label: "Master SAT", value: 4_048_000 }] },
  top_teachers: [
    { id: 31, name: "Javohir Mirzayev", students: 59 },
    { id: 32, name: "Madina Sobirova", students: 54 },
    { id: 33, name: "Bekzod Toshmatov", students: 54 },
  ],
  year: { year: 2026, months },
};
const withoutMoney = { ...DASH, money: null, year: undefined, courses: { groups: DASH.courses.groups, students: DASH.courses.students }, branches: { students: DASH.branches.students } };
const withoutPeople = { ...DASH, people: null, top_teachers: undefined, courses: { revenue: DASH.courses.revenue }, branches: { revenue: DASH.branches.revenue } };

const DATA: Record<string, unknown> = {
  "/classes/admin/lessons/today/": {
    date: "2026-11-11",
    lessons: [
      LESSON(6, "Junior J6 · Math", "ended", {}),
      LESSON(3, "Foundation F3 · Math", "ended", { marked: 8, present: 8, taken: true, state: "closed" }),
    ],
    counts: { lessons: 2, now: 0, not_marked: 1, no_teacher: 0 },
  },
  "/sms/admin/overview/": { today: { total: 30, by_status: { UNDELIVERED: 22 } }, eskiz: { last_error: "" }, forecast: { short: false, total: 0 }, balance: 182400 },
  "/lcup/followups/": { pending: 16, trials: [], not_on_list: [] },
  "/lcup/finance/summary/": { debtors: 13, total_debt: 9450000, frozen: 3, exempt: 1, by_group: [] },
  "/lcup/status/": { counts: { groups_pending: 3 } },
  "/classes/admin/classrooms/": { count: 14, filters: [{ key: "teacher", options: [{ value: "1", label: "A", count: 13 }] }] },
  "/users/admin/population/": { centre: 47, public: 13, frozen_debt: 3, frozen_admin: 0, signups_7d: 2 },
  "/reports/dashboard/": DASH,
};

let host: HTMLDivElement;
let root: Root;
async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
async function render() {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TodayPage />
      </QueryClientProvider>,
    );
  });
  await settle();
}
const serve = (over: Record<string, unknown> = {}, fail: string[] = []) =>
  get.mockImplementation(async (url: string) => {
    if (fail.includes(url)) throw new Error("down");
    const data = { ...DATA, ...over };
    if (!(url in data)) throw new Error(`unexpected ${url}`);
    return { data: data[url] };
  });
const dashCalls = () => get.mock.calls.filter(([url]) => url === "/reports/dashboard/").map(([, cfg]) => (cfg as { params: Record<string, unknown> }).params);
const tile = (key: string) => host.querySelector<HTMLAnchorElement>(`[data-tile="${key}"]`);
const tileKeys = () => [...host.querySelectorAll("[data-tile]")].map((t) => t.getAttribute("data-tile"));
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(text))!;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  get.mockReset();
  serve();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("TodayPage — lc-up's Dashboard", () => {
  it("opens on the month with lc-up's 18 tiles, each to its page", async () => {
    me = { id: 4, role: "admin", permissions: ADMIN_ME.permissions };
    await render();
    expect(dashCalls()[0]).toMatchObject({ period: "month" });
    expect(host.querySelector('[data-period="month"]')?.getAttribute("aria-pressed")).toBe("true");
    expect([...host.querySelectorAll("[data-period]")].map((b) => b.textContent)).toEqual(["Bugun", "Haftalik", "Oy", "Dan - gacha"]);
    expect(tileKeys()).toEqual([
      "active", "trial", "frozen", "stopped", "started", "first_payment", "left",
      "demo_came", "demo_missed", "attendance", "groups", "payments", "extra_income",
      "kirim", "expenses", "salaries", "chiqim", "debt", "debtors",
    ]);
    expect(tile("active")?.textContent).toContain("228| 322");
    expect(tile("groups")?.textContent).toContain("24+0");
    expect(tile("attendance")?.textContent).toContain("87.5%");
    expect(tile("kirim")?.textContent).toContain("4,048,000");
    expect(tile("kirim")?.textContent).toContain("↘ -97.28%");
    expect(tile("debt")?.textContent).toContain("193,475,403");
    expect(tile("debt")?.querySelector(".text-ms-critical-fg")).not.toBeNull();
    expect(tile("debtors")?.getAttribute("href")).toBe("/ops/finance/qarzdorlar");
    expect(tile("attendance")?.getAttribute("href")).toBe("/ops/reports/davomat");
    expect(tile("trial")?.getAttribute("href")).toBe("/ops/trials");
    expect(tile("left")?.getAttribute("href")).toBe("/ops/archive");
    expect(tile("kirim")?.getAttribute("href")).toBe("/ops/reports/pul-oqimi");
    // When the numbers were read, Tashkent time.
    expect(host.querySelector("[data-updated]")?.textContent).toBe("Yangilangan: 16:18");
    expect(tile("active")?.getAttribute("title")).toContain("Yangilangan: 16:18");
  });

  it("keeps the desk's day under the tiles: lessons today, Mark attendance, what needs them, the lessons on now", async () => {
    me = { id: 4, role: "admin", permissions: ADMIN_ME.permissions };
    await render();
    const text = host.textContent ?? "";
    expect(text).toContain(`Bugun · ${todayDate()}`);
    expect(host.querySelector("[data-lessons-count]")?.textContent).toBe("2");
    expect([...host.querySelectorAll("a")].find((a) => a.textContent === "Davomatni belgilash")?.getAttribute("href")).toBe("/ops/classrooms/6?tab=attendance");
    expect(host.querySelector("[data-needs-count]")?.textContent).toBe("6");
    expect(text.indexOf("Junior J6 · Math: davomat qilinmagan")).toBeGreaterThan(-1);
    expect(text).toContain("Hozir dars yo'q. Bugun boshqa dars yo'q.");
    // The desk part sits under the tiles and above lc-up's cards.
    const at = (s: string) => text.indexOf(s);
    expect(at("Qarzdorlar soni")).toBeLessThan(at("E'tibor talab qiladi"));
    expect(at("E'tibor talab qiladi")).toBeLessThan(at("Kurslar bo'yicha guruhlar soni"));
  });

  it("draws lc-up's course, branch, top-teacher cards and the year of money", async () => {
    me = { id: 4, role: "admin", permissions: ADMIN_ME.permissions };
    await render();
    const text = host.textContent ?? "";
    for (const t of ["Kurslar bo'yicha guruhlar soni", "Kurslar bo'yicha o'quvchilar soni", "Filiallar bo'yicha", "O'quvchi soni bo'yicha ustozlar (Top 3)", "Daromad va chiqimlar oylar kesimida"]) {
      expect(text).toContain(t);
    }
    expect(text).toContain("Junior Math");
    expect(text).toContain("Master SAT");
    expect([...host.querySelectorAll("[data-teacher]")].map((a) => a.getAttribute("href"))).toEqual(["/ops/staff/31", "/ops/staff/32", "/ops/staff/33"]);
    expect(host.querySelector('[data-teacher="31"]')?.textContent).toContain("59 nafar");
    expect(host.querySelector('[data-bar="Noy:Kirim"]')).not.toBeNull();
    expect(host.querySelector("[data-year]")?.textContent).toBe("2026-yil");
    // The year switch asks for the year before.
    await act(async () => (host.querySelector('[aria-label="Oldingi yil"]') as HTMLButtonElement).click());
    await settle();
    expect(dashCalls().at(-1)).toMatchObject({ year: 2025 });
  });

  it("switches the period: week, today, and a range sends its days", async () => {
    me = { id: 4, role: "admin", permissions: ADMIN_ME.permissions };
    await render();
    await act(async () => button("Haftalik").click());
    await settle();
    expect(dashCalls().at(-1)).toEqual({ period: "week", year: expect.any(Number) });
    expect(host.querySelector('[data-period="week"]')?.getAttribute("aria-pressed")).toBe("true");
    await act(async () => (host.querySelector('[data-period="today"]') as HTMLButtonElement).click());
    await settle();
    expect(dashCalls().at(-1)).toMatchObject({ period: "today" });
    await act(async () => button("Dan - gacha").click());
    await settle();
    const last = dashCalls().at(-1)!;
    expect(last.period).toBe("range");
    expect(String(last.from)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(String(last.to)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(host.querySelector('[aria-label^="Dan, "]')).not.toBeNull();
    expect(host.querySelector('[aria-label^="Gacha, "]')).not.toBeNull();
  });

  it("a desk admin without money reports sees the people tiles and the desk, and no money anywhere", async () => {
    me = { id: 7, role: "admin", permissions: ["view_people"] };
    serve({ "/reports/dashboard/": withoutMoney });
    await render();
    expect(tileKeys()).toEqual(["active", "trial", "frozen", "stopped", "started", "left", "demo_came", "demo_missed", "attendance", "groups"]);
    const text = host.textContent ?? "";
    expect(text).not.toContain("Kirim");
    expect(text).not.toContain("Qarzdorlik summasi");
    expect(text).not.toContain("Daromad va chiqimlar oylar kesimida");
    expect(text).toContain("Davomatni belgilash");
    expect(text).toContain("Kurslar bo'yicha o'quvchilar soni");
  });

  it("money without people: the money tiles and bars, no desk and no lessons asked", async () => {
    me = { id: 8, role: "admin", permissions: ["view_reports"] };
    serve({ "/reports/dashboard/": withoutPeople });
    await render();
    expect(tileKeys()).toEqual(["first_payment", "payments", "extra_income", "kirim", "expenses", "salaries", "chiqim", "debt", "debtors"]);
    expect(host.textContent).toContain("Kurslar bo'yicha kirim");
    expect(host.textContent).not.toContain("Davomatni belgilash");
    expect(get.mock.calls.map(([url]) => url)).not.toContain("/classes/admin/lessons/today/");
  });

  it("says the numbers failed — never zero — and keeps the desk", async () => {
    me = { id: 4, role: "admin", permissions: ADMIN_ME.permissions };
    serve({}, ["/reports/dashboard/"]);
    await render();
    const text = host.textContent ?? "";
    expect(text).toContain("Xatolik yuz berdi: ko'rsatkichlar yuklanmadi.");
    expect(host.querySelector("[data-tile]")).toBeNull();
    expect(text).toContain("E'tibor talab qiladi");
    expect(text).toContain("Davomatni belgilash");
  });

  it("opens the timetable of today in a dialog from Lessons today", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-11T12:00:00+05:00"));
    try {
      me = { id: 4, role: "admin", permissions: ADMIN_ME.permissions };
      await render();
      await act(async () => button("Bugungi darslar").click());
      const dialog = document.querySelector('[role="dialog"]');
      expect(dialog?.querySelector("h2")?.textContent).toBe(`Darslar · ${longDay("2026-11-11")}`);
      expect(dialog?.textContent).toContain(dayCountLine(DATA["/classes/admin/lessons/today/"] as never));
      expect(dialog?.querySelectorAll("a[data-lesson]")).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks a teacher for nothing: no dashboard, no desk (teachers are sent to the portal anyway)", async () => {
    me = { id: 9, role: "teacher", permissions: TEACHER_ME.permissions, first_name: "Kamola" };
    await render();
    expect(get.mock.calls.map(([url]) => url)).toEqual([]);
    expect(host.querySelector("[data-period]")).toBeNull();
    expect(host.textContent).not.toContain("E'tibor talab qiladi");
    expect(host.textContent).toContain("Tezkor havolalar");
  });

  it("dates the desk's day by the learning center's clock", () => {
    expect(todayDate(new Date("2026-11-11T14:00:00Z"))).toBe("Chorshanba, 11-noyabr");
    expect(todayDate(new Date("2026-11-21T20:30:00Z"))).toBe("Yakshanba, 22-noyabr"); // 01:30 in Tashkent
  });
});

describe("the tiles' numbers", () => {
  it("compares with the period before as lc-up does", () => {
    expect(changePercent(228, 232)).toBe(-1.72);
    expect(changePercent(0, 5)).toBe(-100);
    expect(changePercent(0, 0)).toBe(0);
    expect(changePercent(5, 0)).toBeNull();
  });

  it("colours a rise by whether it is good news: more expenses is not", () => {
    const tiles = dashboardTiles({ ...DASH, money: { ...MONEY, expenses: { value: 2, prev: 1 }, kirim: { value: 2, prev: 1 } } } as never);
    const by = (k: string) => tiles.find((t) => t.key === k)!;
    expect([by("expenses").change, by("expenses").upIsGood]).toEqual([100, false]);
    expect([by("kirim").change, by("kirim").upIsGood]).toEqual([100, true]);
    expect(by("chiqim").note).toBe("Kirim − chiqim: 3,048,000 so'm");
    expect(by("payments").note).toBe("Qaytarilgan: 50,000 so'm");
  });

  it("writes an axis tick the way lc-up does", () => {
    expect(mln(150_000_000)).toBe("150 mln");
    expect(mln(2_500_000)).toBe("2.5 mln");
    expect(mln(50_000)).toBe("50 ming");
    expect(mln(0)).toBe("0");
  });
});

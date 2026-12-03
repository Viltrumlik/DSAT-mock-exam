/**
 * Hisobotlar's teacher, communication and staff reports (lc-up r18–r24, r27): each page reads its endpoint under
 * `/reports/staff/`, draws lc-up's cards, chart and strip table, opens its details, exports, and shows a failed read
 * as an error, never as an empty list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, button, click, mount, pick, refusal, setUp, tearDown, text } from "@/features/finance/salaries/__tests__/harness";

const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a: unknown[]) => get(...a), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
const csv = vi.hoisted(() => ({ calls: [] as { name: string; rows: unknown[]; heads: string[] }[] }));
vi.mock("@/features/finance/csv", () => ({
  downloadCsv: (name: string, rows: unknown[], columns: { head: string }[]) => csv.calls.push({ name, rows, heads: columns.map((c) => c.head) }),
}));

const { default: RatingPage } = await import("@/app/(ops)/ops/reports/oqituvchi-reytingi/page");
const { default: RetentionPage } = await import("@/app/(ops)/ops/reports/oqituvchi-ushlab-turish/page");
const { default: AttendancePage } = await import("@/app/(ops)/ops/reports/davomat-sifati/page");
const { default: RelevancePage } = await import("@/app/(ops)/ops/reports/guruh-dolzarbligi/page");
const { default: ExamPage } = await import("@/app/(ops)/ops/reports/baholash-sifati/page");
const { default: SmsPage } = await import("@/app/(ops)/ops/reports/sms/page");
const { default: TelegramPage } = await import("@/app/(ops)/ops/reports/telegram/page");
const { default: ActivityPage } = await import("@/app/(ops)/ops/reports/xodimlar-faolligi/page");

const T1 = { id: 1, name: "Aziza Karimova", phone: "998901112233" };
const T2 = { id: 2, name: "Bekzod Toshmatov", phone: "" };
const lastParams = (url: string) => get.mock.calls.filter(([u]) => u === url).at(-1)?.[1]?.params as Record<string, string> | undefined;

beforeEach(() => {
  setUp();
  get.mockReset();
  csv.calls = [];
});
afterEach(tearDown);

describe("O'qituvchilar reytingi", () => {
  const rating = (by: string) => ({
    by,
    month: "2026-12",
    teachers: [
      { rank: 1, teacher: T1, value: by === "oquvchilar" ? 59 : 92.5, students: 59, groups: 4 },
      { rank: 2, teacher: T2, value: by === "oquvchilar" ? 12 : 40, students: 12, groups: 1 },
    ],
  });

  it("ranks the teachers with lc-up's place, number, bar and groups, names the leader, and exports", async () => {
    answerGets(get, { "/reports/staff/teacher-rating/": (p?: Record<string, string>) => rating(p?.by ?? "oquvchilar") });
    await mount(<RatingPage />);
    expect(text()).toContain("O'qituvchilar reytingi");
    expect([...document.querySelectorAll("[data-value]")].map((e) => e.textContent)).toEqual(["59", "12"]);
    expect(text()).toContain("4 guruh");
    expect(text()).toContain("Yetakchi — Aziza Karimova, eng quyida Bekzod Toshmatov.");
    await click(button("Excelga eksport qilish"));
    expect(csv.calls[0].heads).toEqual(["O'rin", "Ustoz", "O'quvchilar soni", "Guruhlar"]);
  });

  it("switches the measure by its tab, and a monthly one gets the year and month", async () => {
    answerGets(get, { "/reports/staff/teacher-rating/": (p?: Record<string, string>) => rating(p?.by ?? "oquvchilar") });
    await mount(<RatingPage />);
    expect(document.querySelector('[aria-label="Oy"]')).toBeNull();
    await click([...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Ustoz davomati")!);
    expect(lastParams("/reports/staff/teacher-rating/")?.by).toBe("davomat");
    expect(document.querySelector('[aria-label="Oy"]')).not.toBeNull();
    expect([...document.querySelectorAll("[data-value]")].map((e) => e.textContent)).toEqual(["92.5%", "40%"]);
  });

  it("a failed read is an error, not an empty list", async () => {
    answerGets(get, { "/reports/staff/teacher-rating/": refusal(500, "down") });
    await mount(<RatingPage />);
    expect(text()).toContain("o'qituvchilar reytingi yuklanmadi");
    expect(document.querySelector("tr[data-empty-row]")).toBeNull();
  });
});

describe("Ushlab turish", () => {
  const row = {
    teacher: T1,
    groups: 3,
    new: 2,
    activated: 1,
    left_new: 1,
    conversion: 50,
    steady: 40,
    left_steady: 1,
    kept: 97.5,
    retention: 95.2,
    students: {
      new: [{ id: 5, name: "Vali", group: "G1" }, { id: 6, name: "Sami", group: "G1" }],
      activated: [{ id: 5, name: "Vali", group: "G1" }],
      left_new: [{ id: 6, name: "Sami", group: "G1" }],
      left_steady: [{ id: 7, name: "Olim", group: "G2" }],
    },
  };
  const report = { month: "2026-12", summary: { teachers: 1, new: 2, activated: 1, conversion: 50, steady: 40, left: 2, retention: 95.2 }, teachers: [row] };

  it("shows the new and the steady side by side; a number opens the students behind it", async () => {
    answerGets(get, { "/reports/staff/retention/": report });
    await mount(<RetentionPage />);
    expect(text()).toContain("O'qituvchilar samaradorligi");
    expect(text()).toContain("97.5%");
    expect(text()).toContain("95.2%");
    await click([...document.querySelectorAll("tbody button")].find((b) => b.textContent === "2")!);
    expect(document.querySelector('[aria-label="Aziza Karimova · Yangi o\'quvchilar"]')?.textContent).toContain("Sami");
    await click(button("Excelga eksport qilish"));
    expect(csv.calls[0].heads).toContain("Konversiya (%)");
  });

  it("asks for the month the pickers name", async () => {
    answerGets(get, { "/reports/staff/retention/": report });
    await mount(<RetentionPage />);
    await pick("Yil", "2025");
    expect(lastParams("/reports/staff/retention/")?.month).toMatch(/^2025-\d\d$/);
  });

  it("an empty month is lc-up's red row", async () => {
    answerGets(get, { "/reports/staff/retention/": { ...report, teachers: [] } });
    await mount(<RetentionPage />);
    expect(document.querySelector("tr[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
  });
});

describe("Davomat sifati", () => {
  const report = {
    month: "2026-12",
    summary: { total: 4, on_time: 2, on_time_pct: 50, marked: 3, self_marked: 2, self_pct: 66.7, avg_delay: 370, unmarked: 1 },
    teachers: [
      {
        teacher: T1,
        total: 4,
        marked: 3,
        on_time: 2,
        on_time_pct: 50,
        self_marked: 2,
        avg_delay: 370,
        status: "zaif",
        problems: [
          { group: "G1", group_id: 1, date: "2026-12-05", state: "late", delay: 1020 },
          { group: "G1", group_id: 1, date: "2026-12-08", state: "unmarked", delay: null },
        ],
      },
    ],
  };

  it("draws the cards, the bars and the verdict; Batafsil opens the late and unmarked registers", async () => {
    answerGets(get, { "/reports/staff/attendance-quality/": report });
    await mount(<AttendancePage />);
    expect(text()).toContain("2 / 4 darsdan");
    expect(text()).toContain("6 soat 10 daq");
    expect(document.querySelectorAll("[data-bar]")).toHaveLength(1);
    expect(text()).toContain("Zaif");
    expect(text()).toContain("2 muammoli");
    await click(button("Batafsil 2"));
    const list = document.querySelector('[aria-label="Aziza Karimova: muammoli darslar"]')!;
    expect(list.textContent).toContain("kech belgilangan (17 soat 0 daq)");
    expect(list.textContent).toContain("belgilanmagan");
  });
});

describe("Guruh dolzarbligi", () => {
  const report = {
    summary: { teachers: 1, groups: 2, students: 13, capacity: 20, fill: 65, free: 7, critical: 1, critical_teachers: 1 },
    teachers: [
      {
        teacher: T1,
        courses: ["Junior Math"],
        students: 13,
        capacity: 20,
        fill: 65,
        state: "kam",
        critical: 1,
        groups: [
          { id: 1, name: "Junior 1", course: "Junior Math", students: 4, capacity: 10, fill: 40, state: "kritik" },
          { id: 2, name: "Junior 2", course: "Junior Math", students: 9, capacity: 10, fill: 90, state: "optimal" },
        ],
      },
    ],
    courses: [{ course: "Junior Math", groups: 2, students: 13, capacity: 20, fill: 65, problems: 1, verdict: "ortacha" }],
  };

  it("shows the fill per teacher, a dot per group, the critical ones, and the courses", async () => {
    answerGets(get, { "/reports/staff/group-relevance/": report });
    await mount(<RelevancePage />);
    expect(text()).toContain("20 joydan (xona sig'imi)");
    expect(text()).toContain("1 kritik");
    expect(document.querySelector('[aria-label="Junior 1: Kritik, Junior 2: Optimal"]')).not.toBeNull();
    expect(document.querySelectorAll("[data-course]")).toHaveLength(1);
    expect(text()).toContain("Kritik guruhi bor o'qituvchilar: Aziza Karimova");
    await click(button("Batafsil"));
    expect(document.querySelector('a[href="/ops/classrooms/1"]')?.textContent).toBe("Junior 1");
  });
});

describe("Imtihon baholash sifati", () => {
  it("lc-up's empty words when no teacher has a result", async () => {
    answerGets(get, {
      "/reports/staff/exam-quality/": { from: "2026-12-01", to: "2026-12-31", release_days: 3, summary: { teachers: 0, score: null, stable: 0, danger: 0 }, teachers: [] },
    });
    await mount(<ExamPage />);
    expect(document.querySelector("tr[data-empty-row]")?.textContent).toContain("O'qituvchilar topilmadi");
    expect(lastParams("/reports/staff/exam-quality/")).toMatchObject({ from: expect.stringMatching(/-01$/) });
  });

  it("the score, the release on time, and the sittings under Batafsil", async () => {
    answerGets(get, {
      "/reports/staff/exam-quality/": {
        from: "2026-12-01",
        to: "2026-12-31",
        release_days: 3,
        summary: { teachers: 1, score: 85, stable: 1, danger: 0 },
        teachers: [
          {
            teacher: T1,
            score: 85,
            sat: 2,
            released_on_time: 1,
            release_judged: 1,
            release_pct: 100,
            status: "yaxshi",
            sittings: [
              { id: 9, group: "G1", midterm: "December midterm", starts_at: "2026-12-05T10:00:00+05:00", deadline: null, sat: 2, roster: 2, score: 85, released_at: "x", release: "on_time" },
            ],
          },
        ],
      },
    });
    await mount(<ExamPage />);
    expect(text()).toContain("85%");
    expect(text()).toContain("Yaxshi");
    await click(button("Batafsil 1"));
    expect(text()).toContain("O'z vaqtida e'lon qilingan");
    expect(text()).toContain("3 kun ichida");
  });
});

describe("SMS xabarlar", () => {
  const sms = {
    from: "2026-12-01",
    to: "2026-12-31",
    totals: { count: 3, sent: 2, delivered: 1, undelivered: 1, failed: 1, parts: 4, cost: 300 },
    count: 3,
    page: 1,
    page_size: 50,
    pages: 1,
    results: [
      { id: 1, at: "2026-12-01T11:17:00+05:00", name: "Tursunov Sardor", phone: "998901234567", text: "Assalomu alaykum", kind: "campaign", kind_label: "Kampaniya", status: "DELIVERED", status_label: "Yetkazildi", sent: true, parts: 1, cost: 100, template: true, by: "Ergasheva Mohira" },
      { id: 2, at: "2026-12-02T09:00:00+05:00", name: "", phone: "998901234568", text: "Qarz", kind: "debt_warning", kind_label: "Qarz eslatmasi", status: "FAILED", status_label: "Yuborilmadi", sent: false, parts: 1, cost: 0, template: false, by: "" },
    ],
  };

  it("lists the journal with lc-up's count, and filters by sent or not", async () => {
    answerGets(get, { "/reports/staff/sms/": sms });
    await mount(<SmsPage />);
    expect(text()).toContain("Yuborilgan smslar ro'yxati");
    expect(text()).toContain("Yuborilgan smslar soni");
    expect(text()).toContain("2026-12-01 11:17");
    expect(text()).toContain("Ergasheva Mohira");
    expect(text()).toContain("Avtomatik");
    expect(text()).toContain("300 so'm");
    await pick("Holati", "Yuborilmagan");
    expect(lastParams("/reports/staff/sms/")).toMatchObject({ status: "failed", page: "1" });
  });

  it("exports every row of the period, not the page", async () => {
    answerGets(get, { "/reports/staff/sms/": (p?: Record<string, string>) => (p?.export === "1" ? { ...sms, results: [...sms.results, sms.results[0]] } : sms) });
    await mount(<SmsPage />);
    await click(button("Excelga eksport qilish"));
    expect(csv.calls[0].rows).toHaveLength(3);
    expect(csv.calls[0].heads[0]).toBe("Sana");
  });
});

describe("Telegram guruhlar", () => {
  const report = {
    from: "2026-12-01",
    to: "2026-12-31",
    bot: true,
    summary: { groups: 2, linked: 1, coverage: 75, problems: 1, posts: 1 },
    groups: [
      { group: { id: 1, name: "A1" }, teacher: "Aziza Karimova", linked: true, managed: true, link: true, students: 4, members: 3, coverage: 75, posts: 1, failed_posts: 1, last_post: "2026-12-02T09:00:00+05:00", problem: { detail: "Bot guruhda, lekin administrator emas.", at: "x" }, state: "muammo" },
      { group: { id: 2, name: "B1" }, teacher: "", linked: false, managed: false, link: false, students: 1, members: 0, coverage: 0, posts: 0, failed_posts: 0, last_post: null, problem: null, state: "ulanmagan" },
    ],
  };

  it("lists each group's Telegram group, and checks one live on request", async () => {
    answerGets(get, {
      "/reports/staff/telegram/": report,
      "/reports/staff/telegram/1/health/": { ok: false, title: "", member_count: null, bot_status: "member", can_invite: false, can_restrict: false, problem: "Bot guruhda, lekin administrator emas." },
    });
    await mount(<TelegramPage />);
    expect(text()).toContain("1 / 2");
    expect(text()).toContain("Ulanmagan");
    expect(text()).toContain("+1 xato");
    expect(get.mock.calls.some(([u]) => String(u).includes("/health/"))).toBe(false);
    await click(button("Tekshirish"));
    expect(document.querySelector('[aria-label="A1: Telegram tekshiruvi"]')?.textContent).toContain("administrator emas");
  });

  it("says when the server has no bot", async () => {
    answerGets(get, { "/reports/staff/telegram/": { ...report, bot: false } });
    await mount(<TelegramPage />);
    expect(text()).toContain("Telegram bot tokeni yo'q");
  });
});

describe("Xodimlar faolligi", () => {
  const list = {
    from: "2026-12-14",
    to: "2026-12-20",
    truncated: false,
    staff: [
      { id: 3, name: "Dilnoza Desk", role: "admin", role_label: "Administrator", count: 3 },
      { id: 4, name: "Aziza Karimova", role: "teacher", role_label: "O'qituvchi", count: 0 },
    ],
  };
  const detail = {
    staff: { id: 3, name: "Dilnoza Desk", role: "admin", role_label: "Administrator" },
    from: "2026-12-14",
    to: "2026-12-20",
    total: 2,
    truncated: false,
    by_kind: [{ kind: "davomat", label: "Davomat", count: 1 }, { kind: "moliya", label: "Moliya", count: 1 }],
    by_day: [{ day: "2026-12-15", count: 0 }, { day: "2026-12-16", count: 2 }],
    items: [
      { at: "2026-12-16T15:00:00+05:00", kind: "davomat", kind_label: "Davomat", title: "Davomat belgiladi: A1 · 2026-12-16 (3 o'quvchi)" },
      { at: "2026-12-16T11:00:00+05:00", kind: "moliya", kind_label: "Moliya", title: "Xarajat kiritdi: 1,500,000 so'm · Ijara" },
    ],
  };

  it("lists the staff with their counts, and a pick opens their journal by day and by part", async () => {
    answerGets(get, { "/reports/staff/activity/": list, "/reports/staff/activity/3/": detail });
    await mount(<ActivityPage />);
    expect(text()).toContain("Xodimni tanlang");
    expect([...document.querySelectorAll("[data-count]")].map((e) => e.textContent)).toEqual(["3", "0"]);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Dilnoza Desk"))!);
    expect(text()).toContain("Administrator · 2 ta amal");
    expect(text()).toContain("Davomat: 1");
    expect(document.querySelector('svg[aria-label="Kunlar bo\'yicha amallar"]')).not.toBeNull();
    expect(text()).toContain("Xarajat kiritdi: 1,500,000 so'm · Ijara");
    await click(button("Excelga eksport qilish"));
    expect(csv.calls[0].rows).toHaveLength(2);
  });

  it("Bugun asks for today alone", async () => {
    answerGets(get, { "/reports/staff/activity/": list });
    await mount(<ActivityPage />);
    const week = lastParams("/reports/staff/activity/")!;
    expect(week.from < week.to).toBe(true);
    await click(button("Bugun"));
    const day = lastParams("/reports/staff/activity/")!;
    expect(day.from).toBe(day.to);
  });
});

/**
 * Hisobotlar › Moliyaviy: the five money reports (render, empty, error, a filter, the export) and the monthly plan's
 * dialog (what it sends, and who sees it).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, click, flush, labelled, pick } from "@/features/finance/income/__tests__/dom";

const get = vi.fn();
const put = vi.fn();
const downloadCsv = vi.fn();
let me: Record<string, unknown> | null = { role: "accountant", permissions: ["view_reports", "manage_expenses"] };

vi.mock("@/lib/api", () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    put: (...args: unknown[]) => put(...args),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock("@/features/finance/csv", () => ({ downloadCsv: (...args: unknown[]) => downloadCsv(...args) }));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ me }) }));

const { CashFlowReport } = await import("../CashFlowReport");
const { ExpenseAnalysisReport } = await import("../ExpenseAnalysisReport");
const { IncomeAnalysisReport } = await import("../IncomeAnalysisReport");
const { DiscountReport } = await import("../DiscountReport");
const { CourseRevenueReport } = await import("../CourseRevenueReport");
const { compactSom } = await import("../charts");

const CASH_FLOW = {
  from: "2026-11",
  to: "2026-12",
  rows: [
    { month: "2026-11", payments: 490000, income: 120000, kirim: 610000, kirim_plan: 1000000, kirim_diff: -390000, salaries: 100000, expenses: 200000, chiqim: 300000, chiqim_plan: 250000, chiqim_diff: 50000, net: 310000, net_plan: 750000 },
    { month: "2026-12", payments: 10000, income: 0, kirim: 10000, kirim_plan: null, kirim_diff: null, salaries: 0, expenses: 0, chiqim: 0, chiqim_plan: null, chiqim_diff: null, net: 10000, net_plan: null },
  ],
  total: { payments: 500000, income: 120000, kirim: 620000, kirim_plan: 1000000, kirim_diff: -390000, salaries: 100000, expenses: 200000, chiqim: 300000, chiqim_plan: 250000, chiqim_diff: 50000, net: 320000, net_plan: 750000 },
  kirim_done: 61,
};

const EXPENSES = {
  from: "2026-07-01",
  to: "2026-12-31",
  months: ["2026-11", "2026-12"],
  total: 1000000,
  count: 3,
  fixed: 600000,
  variable: 400000,
  fixed_share: 60,
  variable_share: 40,
  by_source: { kassa: 900000, hisob: 100000 },
  previous: 500000,
  change: 100,
  by_category: [
    { id: 1, name: "Ijara", total: 600000, count: 1, share: 60, by_month: [0, 600000] },
    { id: 2, name: "Oziq-ovqat", total: 400000, count: 2, share: 40, by_month: [300000, 100000] },
  ],
  by_month: [
    { month: "2026-11", total: 300000 },
    { month: "2026-12", total: 700000 },
  ],
  categories: [
    { id: 1, name: "Ijara", retired: false },
    { id: 2, name: "Oziq-ovqat", retired: false },
  ],
};

const INCOME = {
  from: "2026-12-01",
  to: "2026-12-31",
  months: ["2026-12"],
  total: 300000,
  count: 4,
  average: 75000,
  previous: 100000,
  previous_count: 1,
  change: 200,
  by_product: [
    { id: 4, name: "Kitob", type: "Kitoblar", total: 240000, count: 2, share: 80 },
    { id: null, name: "Mahsulotsiz", type: "", total: 60000, count: 2, share: 20 },
  ],
  by_type: [
    { id: 1, name: "Kitoblar", total: 240000, count: 2, share: 80 },
    { id: null, name: "Mahsulotsiz", total: 60000, count: 2, share: 20 },
  ],
  by_month: [{ month: "2026-12", total: 300000 }],
  types: [{ id: 1, name: "Kitoblar", retired: false }],
};

const DISCOUNT_ROW = {
  id: 1,
  student: "Hamidova Madina",
  account_id: 3,
  user_id: null,
  group: "Foundation G14",
  level: "foundation",
  classroom_id: 5,
  teacher: "Ulug'bek",
  amount: 100000,
  percent: 20,
  is_percent: false,
  reason: "Aka-uka",
  teacher_share: true,
  starts: "2026-12-01",
  ends: "2026-12-31",
  state: "active",
  state_label: "Amalda",
  cancelled: false,
};

const DISCOUNTS = {
  month: "2026-12",
  status: "all",
  rows: [DISCOUNT_ROW, { ...DISCOUNT_ROW, id: 2, student: "Aliyev Doniyor", state: "cancelled", state_label: "Bekor qilingan", cancelled: true, teacher_share: false }],
  total: 100000,
  previous: 500000,
  change: -80,
  students: 1,
  live: 1,
  cancelled: 1,
  teacher_share: 100000,
  teacher_share_count: 1,
  revenue: 4098000,
  gross: 4198000,
  ratio: 2.4,
  by_reason: [{ reason: "Aka-uka", total: 100000, count: 1, share: 100 }],
  by_month: [
    { month: "2026-11", total: 500000 },
    { month: "2026-12", total: 100000 },
  ],
};

const COURSES = {
  month: "2026-12",
  rows: [
    { course: "Junior Math", groups: 2, students: 3, revenue: 380000, average: 126667, plan: 500000, diff: -120000, share: 55.9 },
    { course: "Middle English", groups: 1, students: 1, revenue: 260000, average: 260000, plan: null, diff: null, share: 38.2 },
    { course: "Guruhga bog'lanmagan", groups: 0, students: 0, revenue: 40000, average: 0, plan: null, diff: null, share: 5.9 },
  ],
  total: 680000,
  students: 4,
  groups: 3,
  courses: 2,
  average: 170000,
  plan: 500000,
  diff: 180000,
  plan_done: 76,
  previous: 500000,
  change: 36,
  by_month: [
    { month: "2026-11", total: 500000 },
    { month: "2026-12", total: 680000 },
  ],
};

const PLAN = {
  month: "2026-12",
  kirim: 5000000,
  chiqim: null,
  courses: [{ course: "Junior Math", amount: 2000000 }],
  known_courses: ["Junior Math", "Middle English"],
  updated_at: "2026-12-02T10:00:00+05:00",
  updated_by: "Dilnoza",
  can_edit: true,
};

const EMPTY: Record<string, unknown> = {
  "/reports/moliya/pul-oqimi/": { from: "2026-12", to: "2026-12", rows: [], total: {}, kirim_done: null },
  "/reports/moliya/xarajatlar/": { ...EXPENSES, total: 0, count: 0, fixed: 0, variable: 0, by_category: [], by_month: [{ month: "2026-12", total: 0 }], months: ["2026-12"], change: null },
  "/reports/moliya/daromadlar/": { ...INCOME, total: 0, count: 0, by_product: [], by_type: [], change: null },
  "/reports/moliya/chegirmalar/": { ...DISCOUNTS, rows: [], by_reason: [], total: 0 },
  "/reports/moliya/kurslar/": { ...COURSES, rows: [], total: 0, plan: null, plan_done: null },
};

const FULL: Record<string, unknown> = {
  "/reports/moliya/pul-oqimi/": CASH_FLOW,
  "/reports/moliya/xarajatlar/": EXPENSES,
  "/reports/moliya/daromadlar/": INCOME,
  "/reports/moliya/chegirmalar/": DISCOUNTS,
  "/reports/moliya/kurslar/": COURSES,
  "/reports/moliya/reja/": PLAN,
};

function serve({ empty = false, fail = "" }: { empty?: boolean; fail?: string } = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === fail) throw Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status: 500, data: { detail: "boom" } } });
    const body = (empty && url in EMPTY ? EMPTY : FULL)[url];
    if (body === undefined) throw new Error(`unexpected GET ${url}`);
    return { data: body };
  });
}

function lastParams(url: string): Record<string, string> {
  const call = get.mock.calls.filter(([u]) => u === url).at(-1);
  return (call?.[1] as { params: Record<string, string> }).params;
}

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  get.mockReset();
  put.mockReset();
  downloadCsv.mockReset();
  me = { role: "accountant", permissions: ["view_reports", "manage_expenses"] };
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  });
  await flush();
}

const heads = () => [...host.querySelectorAll("table.ms-strips thead th")].map((th) => th.textContent?.trim());

describe("compactSom", () => {
  it("writes lc-up's short amounts", () => {
    expect(compactSom(5_213_000)).toBe("5.2 mln");
    expect(compactSom(200_000)).toBe("200 ming");
    expect(compactSom(147_700_000)).toBe("147.7 mln");
    expect(compactSom(0)).toBe("0");
  });
});

describe("Pul oqimi", () => {
  it("shows each month's fact beside its plan, the cards, the chart and the Jami row", async () => {
    serve();
    await mount(<CashFlowReport />);
    expect(host.querySelector("h1")?.textContent).toBe("Pul oqimi");
    expect(heads()).toEqual(["Oy", "To'lovlar", "Daromadlar", "Kirim reja", "Kirim fakt", "Farq", "Ish haqi", "Xarajatlar", "Chiqim reja", "Chiqim fakt", "Farq", "Sof pul oqimi"]);
    const rows = host.querySelectorAll("table.ms-strips tbody tr");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Noyabr, 2026");
    expect(rows[0].textContent).toContain("−390,000");
    expect(rows[1].textContent).toContain("—");
    expect(host.querySelector("[data-total-row]")?.textContent).toContain("620,000");
    expect(host.textContent).toContain("61%");
    expect(host.textContent).toContain("Reja va fakt");
    expect(lastParams("/reports/moliya/pul-oqimi/")).toEqual({ from: expect.stringMatching(/^\d{4}-\d{2}$/), to: expect.stringMatching(/^\d{4}-\d{2}$/) });
  });

  it("the span filter asks for more months; Tozalash puts six back", async () => {
    serve();
    await mount(<CashFlowReport />);
    const six = lastParams("/reports/moliya/pul-oqimi/");
    await pick(labelled("Davr"), "Oxirgi 12 oy");
    const twelve = lastParams("/reports/moliya/pul-oqimi/");
    expect(twelve.to).toBe(six.to);
    expect(twelve.from < six.from).toBe(true);
    await click(button("Tozalash"));
    expect(lastParams("/reports/moliya/pul-oqimi/")).toEqual(six);
  });

  it("an empty range is lc-up's red row; a failed read is an error, not a zero", async () => {
    serve({ empty: true });
    await mount(<CashFlowReport />);
    expect(host.querySelector("tr[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
    act(() => root.unmount());
    root = createRoot(host);
    serve({ fail: "/reports/moliya/pul-oqimi/" });
    await mount(<CashFlowReport />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("pul oqimi yuklanmadi");
    expect(host.querySelector("table")).toBeNull();
  });

  it("exports the months", async () => {
    serve();
    await mount(<CashFlowReport />);
    await click(button("Excelga eksport qilish"));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [name, rows, columns] = downloadCsv.mock.calls[0];
    expect(name).toBe("pul-oqimi-2026-11-2026-12");
    expect(rows).toHaveLength(2);
    expect(columns.map((c: { head: string }) => c.head)).toContain("Sof pul oqimi");
  });

  it("Oylik reja opens the month's plan and saves every field, an empty one as no plan", async () => {
    serve();
    put.mockResolvedValue({ data: PLAN });
    await mount(<CashFlowReport />);
    await click(button("Oylik reja"));
    expect((labelled("Kirim rejasi") as HTMLInputElement).value).toBe("5 000 000");
    expect((labelled("Junior Math rejasi") as HTMLInputElement).value).toBe("2 000 000");
    expect((labelled("Middle English rejasi") as HTMLInputElement).value).toBe("");
    await click(button("Saqlash"));
    expect(put).toHaveBeenCalledTimes(1);
    const [url, body] = put.mock.calls[0];
    expect(url).toBe("/reports/moliya/reja/");
    expect(body).toEqual({
      month: expect.stringMatching(/^\d{4}-\d{2}$/),
      kirim: 5000000,
      chiqim: null,
      courses: [
        { course: "Junior Math", amount: 2000000 },
        { course: "Middle English", amount: null },
      ],
    });
  });

  it("someone who keeps no expenses sees no Oylik reja", async () => {
    me = { role: "admin", permissions: ["view_reports"] };
    serve();
    await mount(<CashFlowReport />);
    expect([...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Oylik reja")).toBe(false);
  });
});

describe("Xarajatlar tahlili", () => {
  it("shows the cards, the categories by month and the share", async () => {
    serve();
    await mount(<ExpenseAnalysisReport />);
    expect(host.querySelector("h1")?.textContent).toBe("Xarajatlar tahlili");
    expect(heads()).toEqual(["Xarajat turi", "Soni", "Noyabr", "Dekabr", "Jami", "Ulush"]);
    expect(host.querySelectorAll("table.ms-strips tbody tr")).toHaveLength(2);
    expect(host.textContent).toContain("O'zgarmas");
    expect(host.textContent).toContain("jami xarajatning 60%");
    expect(host.querySelector("[data-change]")?.textContent).toBe("▲ +100%");
    expect(host.textContent).toContain("Turlar bo'yicha ulush");
    expect(host.querySelector("[data-total-row]")?.textContent).toContain("1,000,000");
  });

  it("filters by category and source; Tozalash clears them", async () => {
    serve();
    await mount(<ExpenseAnalysisReport />);
    await pick(labelled("Xarajat turi"), "Oziq-ovqat");
    expect(lastParams("/reports/moliya/xarajatlar/")).toMatchObject({ category: "2" });
    await pick(labelled("Qayerdan olingan"), "Hisob");
    expect(lastParams("/reports/moliya/xarajatlar/")).toMatchObject({ category: "2", source: "hisob" });
    await click(button("Tozalash"));
    expect(lastParams("/reports/moliya/xarajatlar/").category).toBeUndefined();
    expect(lastParams("/reports/moliya/xarajatlar/").source).toBeUndefined();
  });

  it("empty, error and export", async () => {
    serve({ empty: true });
    await mount(<ExpenseAnalysisReport />);
    expect(host.querySelector("tr[data-empty-row]")).not.toBeNull();
    expect(host.querySelector("[data-chart-empty]")?.textContent).toBe("Xarajat topilmadi");
    expect(button("Excelga eksport qilish").disabled).toBe(true);
    act(() => root.unmount());
    root = createRoot(host);
    serve({ fail: "/reports/moliya/xarajatlar/" });
    await mount(<ExpenseAnalysisReport />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("xarajatlar tahlili yuklanmadi");
    act(() => root.unmount());
    root = createRoot(host);
    serve();
    await mount(<ExpenseAnalysisReport />);
    await click(button("Excelga eksport qilish"));
    const [, rows, columns] = downloadCsv.mock.calls[0];
    expect(rows).toHaveLength(2);
    expect(columns.map((c: { head: string }) => c.head)).toEqual(["Xarajat turi", "Soni", "Noyabr, 2026", "Dekabr, 2026", "Jami", "Ulush %"]);
  });
});

describe("Qo'shimcha daromadlar tahlili", () => {
  it("shows the cards and the products", async () => {
    serve();
    await mount(<IncomeAnalysisReport />);
    expect(host.querySelector("h1")?.textContent).toBe("Qo'shimcha daromadlar tahlili");
    expect(heads()).toEqual(["T/R", "Mahsulot", "Mahsulot turi", "Sotildi", "Summa", "Ulush"]);
    expect(host.textContent).toContain("Kitob");
    expect(host.textContent).toContain("Mahsulotsiz");
    expect(host.textContent).toContain("Sotilgan mahsulot");
    expect(host.textContent).toContain("Mahsulot turlari bo'yicha ulush");
  });

  it("filters by product type", async () => {
    serve();
    await mount(<IncomeAnalysisReport />);
    expect(lastParams("/reports/moliya/daromadlar/").type).toBeUndefined();
    await pick(labelled("Mahsulot turi"), "Kitoblar");
    expect(lastParams("/reports/moliya/daromadlar/")).toMatchObject({ type: "1" });
  });

  it("empty, error and export", async () => {
    serve({ empty: true });
    await mount(<IncomeAnalysisReport />);
    expect(host.querySelector("tr[data-empty-row]")).not.toBeNull();
    expect(host.querySelector("[data-chart-empty]")?.textContent).toBe("Bu davrda sotuv bo'lmagan");
    act(() => root.unmount());
    root = createRoot(host);
    serve({ fail: "/reports/moliya/daromadlar/" });
    await mount(<IncomeAnalysisReport />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("yuklanmadi");
    act(() => root.unmount());
    root = createRoot(host);
    serve();
    await mount(<IncomeAnalysisReport />);
    await click(button("Excelga eksport qilish"));
    expect(downloadCsv.mock.calls[0][1]).toHaveLength(2);
  });
});

describe("Chegirmalar hisoboti", () => {
  it("lists lc-up's columns, strikes a cancelled one, and shows the weight on revenue", async () => {
    serve();
    await mount(<DiscountReport />);
    expect(host.querySelector("h1")?.textContent).toBe("Chegirmalar hisoboti");
    expect(heads()).toEqual(["Talaba", "Guruh", "Summa", "Foiz", "Sabab", "O'qituvchi ulushiga", "Muddat", "Holat"]);
    const rows = host.querySelectorAll("table.ms-strips tbody tr");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Ta'sir qiladi");
    expect(rows[0].textContent).toContain("20%");
    expect(rows[1].getAttribute("data-cancelled")).toBe("true");
    expect(rows[1].textContent).toContain("Bekor qilingan");
    expect(host.querySelector("[data-change]")?.textContent).toBe("▼ −80%");
    expect(host.textContent).toContain("Sabablar bo'yicha ulush");
    expect(host.textContent).toContain("Daromadga ta'siri");
    expect(host.textContent).toContain("4,198,000 so'm");
  });

  it("the Holat choice asks for the cancelled ones", async () => {
    serve();
    await mount(<DiscountReport />);
    expect(lastParams("/reports/moliya/chegirmalar/")).toMatchObject({ status: "all" });
    await pick(labelled("Holat"), "Bekor qilinganlar");
    expect(lastParams("/reports/moliya/chegirmalar/")).toMatchObject({ status: "cancelled" });
    await click(button("Oldingi oy"));
    const month = lastParams("/reports/moliya/chegirmalar/").month;
    expect(month).toMatch(/^\d{4}-\d{2}$/);
  });

  it("empty, error and export", async () => {
    serve({ empty: true });
    await mount(<DiscountReport />);
    expect(host.querySelector("tr[data-empty-row]")).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    serve({ fail: "/reports/moliya/chegirmalar/" });
    await mount(<DiscountReport />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("chegirmalar hisoboti yuklanmadi");
    act(() => root.unmount());
    root = createRoot(host);
    serve();
    await mount(<DiscountReport />);
    await click(button("Excelga eksport qilish"));
    const [name, rows] = downloadCsv.mock.calls[0];
    expect(name).toBe("chegirmalar-2026-12");
    expect(rows).toHaveLength(2);
  });
});

describe("Kurs bo'yicha daromad", () => {
  it("shows the courses beside their plan, the Jami row and the ring", async () => {
    serve();
    await mount(<CourseRevenueReport />);
    expect(host.querySelector("h1")?.textContent).toBe("Kurs bo'yicha daromad");
    expect(heads()).toEqual(["Kurs", "Guruhlar", "O'quvchilar", "O'rtacha to'lov", "Daromad", "Reja", "Farq", "Ulush"]);
    const rows = host.querySelectorAll("table.ms-strips tbody tr");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Junior Math");
    expect(rows[0].textContent).toContain("−120,000");
    expect(rows[2].textContent).toContain("Guruhga bog'lanmagan");
    expect(host.querySelector("[data-total-row]")?.textContent).toContain("680,000");
    expect(host.textContent).toContain("Kurslar ulushi");
    expect(host.textContent).toContain("76%");
  });

  it("a month back asks for that month", async () => {
    serve();
    await mount(<CourseRevenueReport />);
    const now = lastParams("/reports/moliya/kurslar/").month;
    await click(button("Oldingi oy"));
    const before = lastParams("/reports/moliya/kurslar/").month;
    expect(before < now).toBe(true);
    await click(button("Tozalash"));
    expect(lastParams("/reports/moliya/kurslar/").month).toBe(now);
  });

  it("empty, error, export and the plan", async () => {
    serve({ empty: true });
    await mount(<CourseRevenueReport />);
    expect(host.querySelector("tr[data-empty-row]")).not.toBeNull();
    expect(host.textContent).toContain("Reja kiritilmagan");
    act(() => root.unmount());
    root = createRoot(host);
    serve({ fail: "/reports/moliya/kurslar/" });
    await mount(<CourseRevenueReport />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("yuklanmadi");
    act(() => root.unmount());
    root = createRoot(host);
    serve();
    put.mockResolvedValue({ data: PLAN });
    await mount(<CourseRevenueReport />);
    await click(button("Excelga eksport qilish"));
    expect(downloadCsv.mock.calls[0][1]).toHaveLength(3);
    await click(button("Oylik reja"));
    expect(document.body.textContent).toContain("Kurslar bo'yicha daromad rejasi");
    await click(button("Saqlash"));
    expect(put).toHaveBeenCalledTimes(1);
  });
});

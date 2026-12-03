/**
 * /ops/finance/xarajatlar — lc-up's "Xarajatlar": the fixed expenses (list, month, total, create, "Shu oy to'landi",
 * the closed-before-cutover state, empty and error), the expense types as lc-up's two-column list, and the tabs.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, click, fieldControl, fill, flush, maybeButton, pick } from "../../income/__tests__/dom";

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();

vi.mock("@/lib/api", () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
    delete: vi.fn(),
  },
}));

const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/ops/finance/xarajatlar",
  useSearchParams: () => new URLSearchParams(search),
}));

const { FixedExpensesPanel } = await import("../FixedExpensesPanel");
const { ExpenseTypesPanel } = await import("../ExpenseTypesPanel");
const { ExpensesPage } = await import("../ExpensesPage");
const { currentMonth } = await import("../../FinancePanels");

const CLOSED = "lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi: bu yerda hali yozilmaydi.";

const META = {
  categories: [
    { id: 3, name: "Ijara", retired: false, used: 14 },
    { id: 7, name: "Aloqa", retired: false, used: 2 },
    { id: 9, name: "Eski", retired: true, used: 0 },
  ],
  staff: [
    { id: 12, name: "Dilnoza" },
    { id: 13, name: "Owner" },
  ],
  methods: [
    { value: "Naqd pul", label: "Naqd pul" },
    { value: "Bank hisobi", label: "Bank hisobi" },
  ],
  can_manage: true,
  open: true,
  me: 12,
};

const FIXED = {
  month: "2026-12",
  rows: [
    {
      id: 2,
      name: "Ofis ijarasi",
      amount: 4000000,
      category: { id: 3, name: "Ijara" },
      retired: false,
      paid: { expense_id: 88, day: "2026-12-10", amount: 4000000, method: "Bank hisobi", source: "hisob" },
    },
    { id: 3, name: "Internet", amount: 300000, category: { id: 7, name: "Aloqa" }, retired: false, paid: null },
  ],
  total: 4300000,
  paid_total: 4000000,
  unpaid_count: 1,
};

const EXPENSES = { from: "2026-12-01", to: "2026-12-31", archived: false, rows: [], count: 0, truncated: false, total: 0, by_category: [] };

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  get.mockReset();
  post.mockReset();
  patch.mockReset();
  replace.mockReset();
  search = "";
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function serve({ meta = META, fixed = FIXED as unknown, fixedError = null as unknown } = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === "/billing/expenses/meta/") return { data: meta };
    if (url === "/billing/expenses/") return { data: EXPENSES };
    if (url === "/billing/fixed-expenses/") {
      if (fixedError) throw fixedError;
      return { data: fixed };
    }
    throw new Error(`unexpected GET ${url}`);
  });
}

async function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  });
  await flush();
}

function lastFixedMonth(): string {
  const call = get.mock.calls.filter(([url]) => url === "/billing/fixed-expenses/").at(-1);
  return (call?.[1] as { params: { month: string } }).params.month;
}

describe("O'zgarmas xarajatlar", () => {
  it("lists them for this month, with the total, what is paid, and how each was paid", async () => {
    serve();
    await mount(<FixedExpensesPanel />);
    expect(lastFixedMonth()).toBe(currentMonth());
    expect(host.textContent).toContain("O'zgarmas xarajatlar");
    expect(host.querySelector("[data-total]")?.textContent).toBe("Jami: 4,300,000 so'm");
    expect(host.textContent).toContain("To'langan: 4,000,000 so'm · 1 tasi to'lanmagan");
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads.slice(0, 4)).toEqual(["T/R", "Nomi", "Xarajat turi", "Narx"]);
    expect(heads).toContain("Qayerdan olinganligi");
    const [paid, unpaid] = [...host.querySelectorAll("tbody tr")];
    expect(paid.textContent).toContain("To'langan · 10-dekabr, 2026");
    expect(paid.textContent).toContain("Hisob");
    expect(unpaid.textContent).toContain("To'lanmagan");
    // Only an unpaid month can be paid.
    expect(maybeButton("Shu oy to'landi: Ofis ijarasi")).toBeUndefined();
    expect(maybeButton("Shu oy to'landi: Internet")).toBeDefined();
  });

  it("the month picker asks for another month", async () => {
    serve();
    await mount(<FixedExpensesPanel />);
    await click(button("Oldingi oy"));
    expect(lastFixedMonth()).not.toBe(currentMonth());
  });

  it("'Shu oy to'landi' pays the month shown, with the fixed amount, from the kassa, by whoever is signed in", async () => {
    serve();
    post.mockResolvedValue({ data: { id: 90 } });
    await mount(<FixedExpensesPanel />);
    await click(button("Shu oy to'landi: Internet"));
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/fixed-expenses/3/pay/");
    expect(body).toMatchObject({ month: currentMonth(), amount: 300000, method: "Naqd pul", source: "kassa", spent_by: 12 });
    expect(body.day.startsWith(currentMonth())).toBe(true);
    expect(typeof body.request_id).toBe("string");
  });

  it("a month paid twice: the server's words are shown", async () => {
    serve();
    post.mockRejectedValue(apiError(400, "\"Internet\" bu oy uchun allaqachon to'langan (10.12.2026)."));
    await mount(<FixedExpensesPanel />);
    await click(button("Shu oy to'landi: Internet"));
    await pick(fieldControl("Qayerdan olinganligi"), "Hisob");
    await click(button("Saqlash"));
    expect(post.mock.calls[0][1]).toMatchObject({ source: "hisob" });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("allaqachon to'langan");
  });

  it("adds one and archives one; both are open before the cutover, paying is not", async () => {
    serve({ meta: { ...META, open: false } });
    post.mockResolvedValue({ data: { ...FIXED.rows[1], id: 4 } });
    patch.mockResolvedValue({ data: { ...FIXED.rows[1], retired: true } });
    await mount(<FixedExpensesPanel />);
    const pay = button("Shu oy to'landi: Internet");
    expect(pay.getAttribute("aria-disabled")).toBe("true");
    await click(pay);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(pay.getAttribute("title")).toBe(CLOSED);

    await click(button("Yangi o'zgarmas xarajat qo'shish"));
    await fill(document.querySelector('form [aria-label="Nomi"]') as HTMLInputElement, "Tozalik");
    await pick(fieldControl("Xarajat turi"), "Ijara");
    await fill(document.querySelector('form [aria-label="Narx"]') as HTMLInputElement, "700000");
    // A retired category is not offered.
    await click(fieldControl("Xarajat turi"));
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).not.toContain("Eski");
    await click(fieldControl("Xarajat turi"));
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/billing/fixed-expenses/", { name: "Tozalik", category: 3, amount: 700000 });

    await click(button("Arxivlash: Internet"));
    expect(patch).toHaveBeenCalledWith("/billing/fixed-expenses/3/", { retired: true });
  });

  it("someone without manage_expenses only reads", async () => {
    serve({ meta: { ...META, can_manage: false } });
    await mount(<FixedExpensesPanel />);
    expect(maybeButton("Yangi o'zgarmas xarajat qo'shish")).toBeUndefined();
    expect(maybeButton("Shu oy to'landi: Internet")).toBeUndefined();
  });

  it("none yet: Ma'lumot topilmadi", async () => {
    serve({ fixed: { month: "2026-12", rows: [], total: 0, paid_total: 0, unpaid_count: 0 } });
    await mount(<FixedExpensesPanel />);
    expect(host.querySelector("[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
    expect(button("Excelga eksport qilish").disabled).toBe(true);
  });

  it("a failed read says so, not 'none'", async () => {
    serve({ fixedError: apiError(500, "") });
    await mount(<FixedExpensesPanel />);
    expect(host.textContent).toContain("o'zgarmas xarajatlar yuklanmadi");
    expect(host.textContent).not.toContain("Ma'lumot topilmadi");
  });
});

describe("Xarajat turlari", () => {
  it("is lc-up's two-column list, with add, rename and archive", async () => {
    serve();
    post.mockResolvedValue({ data: { id: 10, name: "Soliq", retired: false, used: 0 } });
    patch.mockResolvedValue({ data: META.categories[0] });
    await mount(<ExpenseTypesPanel />);
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads.slice(0, 2)).toEqual(["T/R", "Nomi"]);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(host.textContent).toContain("14 ta xarajat");

    await click(button("Xarajat turi qo'shish"));
    await fill(document.querySelector('form [aria-label="Nomi"]') as HTMLInputElement, "Soliq");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/billing/expense-categories/", { name: "Soliq" });

    await click(button("Tahrirlash: Aloqa"));
    await fill(document.querySelector('form [aria-label="Nomi"]') as HTMLInputElement, "Aloqa va internet");
    await click(button("Saqlash"));
    expect(patch).toHaveBeenCalledWith("/billing/expense-categories/7/", { name: "Aloqa va internet" });

    await click(button("Arxivlash: Ijara"));
    expect(patch).toHaveBeenCalledWith("/billing/expense-categories/3/", { retired: true });
  });

  it("a refusal is shown in the server's words", async () => {
    serve();
    post.mockRejectedValue(apiError(400, "\"Ijara\" nomli tur allaqachon bor."));
    await mount(<ExpenseTypesPanel />);
    await click(button("Xarajat turi qo'shish"));
    await fill(document.querySelector('form [aria-label="Nomi"]') as HTMLInputElement, "ijara");
    await click(button("Saqlash"));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("allaqachon bor");
  });

  it("a failed read says so", async () => {
    get.mockImplementation(async () => {
      throw apiError(500, "");
    });
    await mount(<ExpenseTypesPanel />);
    expect(host.textContent).toContain("xarajat turlari yuklanmadi");
  });
});

describe("ExpensesPage", () => {
  it("has lc-up's three tabs with icons; O'zgaruvchi is the expenses list without its own category editor", async () => {
    serve();
    await mount(<ExpensesPage />);
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(["O'zgaruvchi xarajatlar", "O'zgarmas xarajatlar", "Xarajat turlari"]);
    expect(tabs.every((t) => t.querySelector("[data-tab-icon]"))).toBe(true);
    expect(host.textContent).toContain("Yangi xarajat qo'shish");
    expect([...host.querySelectorAll("button:not([role=tab])")].some((b) => b.textContent === "Xarajat turlari")).toBe(false);
    await click(tabs[1]);
    expect(replace).toHaveBeenCalledWith("/ops/finance/xarajatlar?tab=ozgarmas", { scroll: false });
  });

  it("opens the tab in the address", async () => {
    serve();
    search = "tab=ozgarmas";
    await mount(<ExpensesPage />);
    expect(host.textContent).toContain("Ofis ijarasi");
  });
});

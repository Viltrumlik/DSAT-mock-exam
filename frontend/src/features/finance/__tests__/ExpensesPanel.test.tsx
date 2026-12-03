/**
 * Moliya › Xarajatlar › O'zgaruvchi xarajatlar (owner 22 Nov 2026: expenses leave lc-up too; part 3: lc-up's anatomy):
 * the month's expenses with their total, lc-up's column order with "Qayerdan olinganligi", the archive, and what only
 * `manage_expenses` may do — add, void, keep the categories — and only after the cutover.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, click, fill, flush, labelled, maybeButton, menuItem } from "../income/__tests__/dom";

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

const { ExpensesPanel } = await import("../ExpensesPanel");

const CLOSED = "lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi: bu yerda hali yozilmaydi.";

const META = {
  categories: [
    { id: 1, name: "Rent", retired: false, used: 1 },
    { id: 2, name: "Salary", retired: false, used: 1 },
    { id: 3, name: "Old", retired: true, used: 0 },
  ],
  staff: [
    { id: 7, name: "Dilnoza" },
    { id: 8, name: "Owner" },
  ],
  methods: [
    { value: "Naqd pul", label: "Naqd pul" },
    { value: "Bank hisobi", label: "Bank hisobi" },
  ],
  can_manage: true,
  open: true,
  me: 7,
};

const ROW = {
  id: 11,
  day: "2026-12-05",
  amount: 4000000,
  category: { id: 1, name: "Rent" },
  method: "Bank hisobi",
  source: "hisob",
  fixed_id: null,
  spent_by: { id: 7, name: "Dilnoza" },
  reason: "December rent",
  created_by: "Dilnoza",
  created_at: "2026-12-05T10:00:00+05:00",
  voided_at: null,
  voided_by: "",
  void_reason: "",
};

const LISTING = {
  from: "2026-12-01",
  to: "2026-12-31",
  archived: false,
  rows: [ROW, { ...ROW, id: 12, amount: 1500000, category: { id: 2, name: "Salary" }, reason: "Cleaner", source: "kassa" }],
  count: 2,
  truncated: false,
  total: 5500000,
  by_category: [
    { id: 1, name: "Rent", total: 4000000, count: 1 },
    { id: 2, name: "Salary", total: 1500000, count: 1 },
  ],
};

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
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function mount(meta = META, listing: unknown = LISTING, props: { showCategories?: boolean } = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === "/billing/expenses/meta/") return { data: meta };
    if (url === "/billing/expenses/") return { data: listing };
    throw new Error(`unexpected GET ${url}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ExpensesPanel {...props} />
      </QueryClientProvider>,
    );
  });
  await flush();
}

function lastParams(): Record<string, string> {
  const call = get.mock.calls.filter(([url]) => url === "/billing/expenses/").at(-1);
  return (call?.[1] as { params: Record<string, string> }).params;
}

describe("ExpensesPanel", () => {
  it("lists the month's expenses in lc-up's column order, with the total and each category's share", async () => {
    await mount();
    expect(host.textContent).toContain("O'zgaruvchi xarajatlar");
    expect(host.querySelector("[data-list-count]")?.textContent).toBe("2");
    expect(host.querySelector("[data-total]")?.textContent).toBe("Jami: 5,500,000 so'm");
    expect(host.textContent).toContain("2 ta xarajat");
    expect(host.textContent).toContain("Rent 4,000,000 · Salary 1,500,000");
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads.slice(0, 8)).toEqual(["T/R", "Sabab", "Xarajat turlari", "Sana", "Narx", "Xodim", "To'lov usuli", "Qayerdan olinganligi"]);
    const [first, second] = [...host.querySelectorAll("tbody tr")];
    expect(first.textContent).toContain("Hisob");
    expect(second.textContent).toContain("Kassa");
    expect(host.textContent).toContain("5-dekabr, 2026");
    expect(lastParams()).toMatchObject({ from: expect.any(String), to: expect.any(String) });
  });

  it("filters by where the money came from; Tozalash puts it back", async () => {
    await mount();
    await fill(labelled("Qayerdan olinganligi bo'yicha filtr"), "hisob");
    expect(lastParams()).toMatchObject({ source: "hisob" });
    await click(button("Tozalash"));
    expect(lastParams().source).toBeUndefined();
  });

  it("adds one in a side sheet: whoever is signed in spent it, from the kassa unless changed, one request id", async () => {
    post.mockResolvedValue({ data: ROW });
    await mount();
    await click(button("Yangi xarajat qo'shish"));
    await fill(labelled("Narx"), "4 000 000");
    await fill(labelled("Xarajat turi"), "1");
    await fill(labelled("To'lov usuli"), "Bank hisobi");
    await fill(labelled("Sabab"), "December rent");
    // A retired category is not offered for a new expense.
    const offered = [...(labelled("Xarajat turi") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(offered).not.toContain("Old");
    expect((labelled("Qayerdan olinganligi") as HTMLSelectElement).value).toBe("kassa");
    await fill(labelled("Qayerdan olinganligi"), "hisob");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/expenses/");
    expect(body).toMatchObject({ amount: 4000000, category: 1, method: "Bank hisobi", source: "hisob", spent_by: 7, reason: "December rent" });
    expect(typeof body.request_id).toBe("string");
  });

  it("voids one from the row menu with a reason", async () => {
    post.mockResolvedValue({ data: { ...ROW, voided_at: "2026-12-06T09:00:00+05:00" } });
    await mount();
    await click(button("Amallar: Rent, 5-dekabr, 2026"));
    await click(menuItem("Bekor qilish"));
    await fill(labelled("Xarajat nega bekor qilinmoqda?"), "Typed twice");
    await click(button("Ha, bekor qilish"));
    expect(post).toHaveBeenCalledWith("/billing/expenses/11/void/", { reason: "Typed twice" });
  });

  it("a void the server refuses says why in the dialog", async () => {
    post.mockRejectedValue(apiError(403, CLOSED));
    await mount();
    await click(button("Amallar: Rent, 5-dekabr, 2026"));
    await click(menuItem("Bekor qilish"));
    await fill(labelled("Xarajat nega bekor qilinmoqda?"), "Typed twice");
    await click(button("Ha, bekor qilish"));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(CLOSED);
  });

  it("the archive asks for the voided ones", async () => {
    await mount();
    await click([...host.querySelectorAll("button")].find((b) => b.textContent === "Arxiv"));
    expect(lastParams()).toMatchObject({ archived: "1" });
  });

  it("someone without manage_expenses only reads", async () => {
    await mount({ ...META, can_manage: false });
    expect(maybeButton("Yangi xarajat qo'shish")).toBeUndefined();
    expect(maybeButton("Xarajat turlari")).toBeUndefined();
    expect(host.querySelector('[aria-label^="Amallar"]')).toBeNull();
  });

  it("before the cutover the form waits and says why, and the categories can be set up", async () => {
    patch.mockResolvedValue({ data: { id: 1, name: "Rent", retired: true, used: 1 } });
    await mount({ ...META, open: false });
    const add = button("Yangi xarajat qo'shish");
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(add.getAttribute("title")).toBe(CLOSED);
    await click(add);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("ungacha lc-up'da yuritiladi");
    await click(button("Amallar: Rent, 5-dekabr, 2026"));
    expect(menuItem("Bekor qilish").getAttribute("aria-disabled")).toBe("true");
    await click(button("Xarajat turlari"));
    const rent = [...host.querySelectorAll("li")].find((li) => li.textContent?.includes("Rent"))!;
    expect(rent.textContent).toContain("1 ta xarajat");
    await click([...rent.querySelectorAll("button")].find((b) => b.textContent === "Arxivlash"));
    expect(patch).toHaveBeenCalledWith("/billing/expense-categories/1/", { retired: true });
  });

  it("on the Xarajatlar page the categories are their own tab, so the panel has no editor", async () => {
    await mount(META, LISTING, { showCategories: false });
    expect(maybeButton("Xarajat turlari")).toBeUndefined();
  });

  it("an empty month says Ma'lumot topilmadi, with nothing to export", async () => {
    await mount(META, { ...LISTING, rows: [], count: 0, total: 0, by_category: [] });
    expect(host.querySelector("[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
    expect(button("Excelga eksport qilish").disabled).toBe(true);
  });

  it("a failed read says so, not 'no expenses'", async () => {
    get.mockImplementation(async (url: string) => {
      if (url === "/billing/expenses/meta/") return { data: META };
      throw apiError(500, "");
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <ExpensesPanel />
        </QueryClientProvider>,
      );
    });
    await flush();
    expect(host.textContent).toContain("Xatolik yuz berdi");
    expect(host.textContent).not.toContain("Ma'lumot topilmadi");
  });
});

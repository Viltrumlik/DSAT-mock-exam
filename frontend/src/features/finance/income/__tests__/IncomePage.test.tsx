/**
 * /ops/finance/daromadlar — lc-up's "Qo'shimcha daromadlar": the incomes (list, filters, total, create, void, the
 * closed-before-cutover state, empty and error), the products and the product types.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, click, fieldControl, fill, flush, labelled, maybeButton, menuItem, pick, wait } from "./dom";

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const downloadCsv = vi.fn();

vi.mock("@/lib/api", () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
    delete: vi.fn(),
  },
}));

vi.mock("@/features/finance/csv", () => ({ downloadCsv: (...args: unknown[]) => downloadCsv(...args) }));

const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/ops/finance/daromadlar",
  useSearchParams: () => new URLSearchParams(search),
}));

const { IncomesPanel } = await import("../IncomesPanel");
const { ProductsPanel } = await import("../ProductsPanel");
const { ProductTypesPanel } = await import("../ProductTypesPanel");
const { IncomePage } = await import("../IncomePage");

const CLOSED = "lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi: bu yerda hali yozilmaydi.";

const META = {
  staff: [{ id: 7, name: "Dilnoza" }],
  methods: [
    { value: "Naqd pul", label: "Naqd pul", key: "cash" },
    { value: "Plastik karta", label: "Plastik karta", key: "card" },
    { value: "Bank hisobi", label: "Bank hisobi", key: "bank" },
  ],
  sources: [
    { value: "kassa", label: "Kassa" },
    { value: "hisob", label: "Hisob" },
  ],
  categories: [],
  product_types: [],
  products: [],
  can_manage: true,
  open: true,
  me: 7,
};

const TYPES = [
  { id: 1, name: "Junior english", retired: false, products: 1 },
  { id: 2, name: "Middle math", retired: false, products: 0 },
  { id: 3, name: "Old type", retired: true, products: 1 },
];

const PRODUCTS = [
  { id: 4, name: "Kitob", price: 120000, type: { id: 1, name: "Junior english" }, retired: false, sold: 3 },
  { id: 5, name: "Eski daftar", price: 15000, type: { id: 3, name: "Old type" }, retired: true, sold: 1 },
];

const ROW = {
  id: 9,
  day: "2026-12-04",
  amount: 120000,
  method: "Naqd pul",
  product: { id: 4, name: "Kitob", type: "Junior english" },
  buyer_name: "Aziz Karimov",
  note: "",
  created_by: "Dilnoza",
  created_at: "2026-12-04T10:00:00+05:00",
  voided_at: null,
  voided_by: "",
  void_reason: "",
};

const LISTING = {
  from: "2026-12-01",
  to: "2026-12-31",
  archived: false,
  rows: [ROW, { ...ROW, id: 10, amount: 50000, product: null, buyer_name: "", note: "Zal ijarasi", method: "Plastik karta" }],
  count: 2,
  truncated: false,
  total: 170000,
  by_method: [{ method: "Naqd pul", total: 120000 }],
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
  downloadCsv.mockReset();
  replace.mockReset();
  search = "";
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function serve({ meta = META, listing = LISTING as unknown, incomesError = null as unknown }: { meta?: typeof META; listing?: unknown; incomesError?: unknown } = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === "/billing/moliya/meta/") return { data: meta };
    if (url === "/billing/products/") return { data: { rows: PRODUCTS } };
    if (url === "/billing/product-types/") return { data: { rows: TYPES } };
    if (url === "/billing/incomes/") {
      if (incomesError) throw incomesError;
      return { data: listing };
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

function lastIncomeParams(): Record<string, string> {
  const call = get.mock.calls.filter(([url]) => url === "/billing/incomes/").at(-1);
  return (call?.[1] as { params: Record<string, string> }).params;
}

describe("Daromadlar", () => {
  it("lists the period's incomes under lc-up's title, with the count, the total and lc-up's columns", async () => {
    serve();
    await mount(<IncomesPanel />);
    expect(host.textContent).toContain("Daromadlar ro'yhati");
    expect(host.querySelector("[data-list-count]")?.textContent).toBe("2");
    expect(host.querySelector("[data-total]")?.textContent).toBe("Jami: 170,000 so'm");
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads.slice(0, 8)).toEqual(["T/R", "Sana", "Mahsulot", "Xaridor", "Narx", "To'lov usuli", "Kiritgan", "Izoh"]);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(host.textContent).toContain("Aziz Karimov");
    expect(host.textContent).toContain("Mahsulotsiz");
    expect(host.textContent).toContain("Zal ijarasi");
    expect(lastIncomeParams()).toMatchObject({ from: expect.any(String), to: expect.any(String) });
  });

  it("filters by method and the buyer's name; Tozalash puts them back", async () => {
    serve();
    await mount(<IncomesPanel />);
    await pick(labelled("To'lov usuli"), "Plastik karta");
    expect(lastIncomeParams()).toMatchObject({ method: "Plastik karta" });
    await fill(labelled("Xaridor FISH") as HTMLInputElement, "aziz");
    await wait(350);
    expect(lastIncomeParams()).toMatchObject({ method: "Plastik karta", buyer: "aziz" });
    await click(button("Tozalash"));
    await wait(350);
    expect(lastIncomeParams().method).toBeUndefined();
    expect(lastIncomeParams().buyer).toBeUndefined();
  });

  it("the archive asks for the voided ones", async () => {
    serve();
    await mount(<IncomesPanel />);
    await click([...host.querySelectorAll("button")].find((b) => b.textContent === "Arxiv"));
    expect(lastIncomeParams()).toMatchObject({ archived: "1" });
  });

  it("adds one: the product's price is the amount, and the form sends one request id", async () => {
    serve();
    post.mockResolvedValue({ data: ROW });
    await mount(<IncomesPanel />);
    await click(button("Yangi daromad qo'shish"));
    // A retired product is not offered.
    await click(fieldControl("Mahsulot"));
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).not.toContain("Eski daftar");
    await click(fieldControl("Mahsulot"));
    await pick(fieldControl("Mahsulot"), "Kitob");
    expect((labelled("Narx") as HTMLInputElement).value).toBe("120 000");
    await fill(document.querySelector('form [aria-label="Xaridor FISH"]') as HTMLInputElement, "Aziz Karimov");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/incomes/");
    expect(body).toMatchObject({ product: 4, buyer_name: "Aziz Karimov", amount: 120000, method: "Naqd pul" });
    expect(typeof body.request_id).toBe("string");
  });

  it("shows the server's refusal in the form", async () => {
    serve();
    post.mockRejectedValue(apiError(403, CLOSED));
    await mount(<IncomesPanel />);
    await click(button("Yangi daromad qo'shish"));
    await pick(fieldControl("Mahsulot"), "Kitob");
    await click(button("Saqlash"));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(CLOSED);
  });

  it("voids one from the row menu, with a reason", async () => {
    serve();
    post.mockResolvedValue({ data: { ...ROW, voided_at: "2026-12-05T09:00:00+05:00" } });
    await mount(<IncomesPanel />);
    await click(button("Amallar: Kitob, 4-dekabr, 2026"));
    await click(menuItem("Bekor qilish"));
    await fill(labelled("Daromad nega bekor qilinmoqda?"), "Ikki marta kiritilgan");
    await click(button("Ha, bekor qilish"));
    expect(post).toHaveBeenCalledWith("/billing/incomes/9/void/", { reason: "Ikki marta kiritilgan" });
  });

  it("before the cutover the add button stays closed and says why, and so does the void", async () => {
    serve({ meta: { ...META, open: false } });
    await mount(<IncomesPanel />);
    const add = button("Yangi daromad qo'shish");
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(add.getAttribute("title")).toBe(CLOSED);
    await click(add);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await click(button("Amallar: Kitob, 4-dekabr, 2026"));
    const item = menuItem("Bekor qilish");
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain(CLOSED);
  });

  it("someone without manage_expenses only reads", async () => {
    serve({ meta: { ...META, can_manage: false } });
    await mount(<IncomesPanel />);
    expect(maybeButton("Yangi daromad qo'shish")).toBeUndefined();
    expect(host.querySelector('[aria-label^="Amallar"]')).toBeNull();
  });

  it("an empty period says Ma'lumot topilmadi, and there is nothing to export", async () => {
    serve({ listing: { ...LISTING, rows: [], count: 0, total: 0 } });
    await mount(<IncomesPanel />);
    expect(host.querySelector("[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
    expect(host.querySelector("[data-total]")?.textContent).toBe("Jami: 0 so'm");
    expect(button("Excelga eksport qilish").disabled).toBe(true);
  });

  it("a failed read says so, not 'no data'", async () => {
    serve({ incomesError: apiError(500, "") });
    await mount(<IncomesPanel />);
    expect(host.textContent).toContain("daromadlar ro'yxati yuklanmadi");
    expect(host.textContent).not.toContain("Ma'lumot topilmadi");
  });

  it("exports the rows on screen", async () => {
    serve();
    await mount(<IncomesPanel />);
    await click(button("Excelga eksport qilish"));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [name, rows, columns] = downloadCsv.mock.calls[0];
    expect(name).toBe("qoshimcha-daromadlar-2026-12-01-2026-12-31");
    expect(rows).toHaveLength(2);
    expect((columns as { head: string }[]).map((c) => c.head)).toContain("Xaridor");
  });
});

describe("Mahsulotlar", () => {
  it("lists the products with their type, price and whether they are on sale", async () => {
    serve();
    await mount(<ProductsPanel />);
    expect(host.textContent).toContain("Mahsulotlar ro'yhati");
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads.slice(0, 6)).toEqual(["T/R", "Nomi", "Turi", "Narx", "Sotilgan", "Holat"]);
    expect(host.textContent).toContain("120,000 so'm");
    expect(host.textContent).toContain("Sotuvda");
    expect(host.textContent).toContain("Sotuvdan olingan");
  });

  it("filters by name in the browser", async () => {
    serve();
    await mount(<ProductsPanel />);
    await fill(labelled("Nomi") as HTMLInputElement, "kit");
    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
    await fill(labelled("Nomi") as HTMLInputElement, "zzz");
    expect(host.querySelector("[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
  });

  it("adds one and takes one off sale; both are open before the cutover", async () => {
    serve({ meta: { ...META, open: false } });
    post.mockResolvedValue({ data: PRODUCTS[0] });
    patch.mockResolvedValue({ data: { ...PRODUCTS[0], retired: true } });
    await mount(<ProductsPanel />);
    await click(button("Yangi mahsulot qo'shish"));
    await fill(document.querySelector('form [aria-label="Nomi"]') as HTMLInputElement, "Ruchka");
    await fill(document.querySelector('form [aria-label="Narx"]') as HTMLInputElement, "5000");
    await pick(fieldControl("Mahsulot turi"), "Middle math");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/billing/products/", { name: "Ruchka", type: 2, price: 5000 });
    await click(button("Sotuvdan olish: Kitob"));
    expect(patch).toHaveBeenCalledWith("/billing/products/4/", { retired: true });
  });

  it("a failed read says so", async () => {
    get.mockImplementation(async (url: string) => {
      if (url === "/billing/moliya/meta/") return { data: META };
      throw apiError(500, "");
    });
    await mount(<ProductsPanel />);
    expect(host.textContent).toContain("mahsulotlar ro'yxati yuklanmadi");
  });
});

describe("Mahsulot turi", () => {
  it("is lc-up's two-column list, with add, rename and archive", async () => {
    serve();
    post.mockResolvedValue({ data: { id: 6, name: "Junior math", retired: false, products: 0 } });
    patch.mockResolvedValue({ data: TYPES[0] });
    await mount(<ProductTypesPanel />);
    expect(host.textContent).toContain("Mahsulot turlari ro'yhati");
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads.slice(0, 2)).toEqual(["T/R", "Nomi"]);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(host.textContent).toContain("Arxivlangan");

    await click(button("Mahsulot turi qo'shish"));
    await fill(document.querySelector('form [aria-label="Nomi"]') as HTMLInputElement, "Junior math");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/billing/product-types/", { name: "Junior math" });

    await click(button("Tahrirlash: Middle math"));
    await fill(document.querySelector('form [aria-label="Nomi"]') as HTMLInputElement, "Middle Math");
    await click(button("Saqlash"));
    expect(patch).toHaveBeenCalledWith("/billing/product-types/2/", { name: "Middle Math" });

    await click(button("Arxivdan chiqarish: Old type"));
    expect(patch).toHaveBeenCalledWith("/billing/product-types/3/", { retired: false });
  });

  it("an empty list says Ma'lumot topilmadi", async () => {
    get.mockImplementation(async (url: string) => {
      if (url === "/billing/moliya/meta/") return { data: META };
      if (url === "/billing/product-types/") return { data: { rows: [] } };
      throw new Error(url);
    });
    await mount(<ProductTypesPanel />);
    expect(host.querySelector("[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
  });
});

describe("IncomePage", () => {
  it("has lc-up's three tabs, each with its icon, and opens the one in the address", async () => {
    serve();
    search = "tab=turlar";
    await mount(<IncomePage />);
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(["Daromadlar", "Mahsulotlar", "Mahsulot turi"]);
    expect(tabs.every((t) => t.querySelector("[data-tab-icon]"))).toBe(true);
    expect(tabs[2].getAttribute("aria-selected")).toBe("true");
    expect(host.textContent).toContain("Mahsulot turlari ro'yhati");
    await click(tabs[1]);
    expect(replace).toHaveBeenCalledWith("/ops/finance/daromadlar?tab=mahsulotlar", { scroll: false });
  });
});

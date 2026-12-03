/**
 * /ops/finance/tolovlar (part 3, owner 2026-12-02): lc-up's To'lovlar — the payments of a Dan–gacha range from the old
 * tab's list, filtered in the browser, "Jami: … so'm / N ta / N talaba", the report by method, "To'lov qilish" through
 * the profile's take-payment sheet (closed before the cutover) and "Excelga eksport qilish".
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state: { me: unknown } = { me: null };

vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/ops/finance/tolovlar",
}));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push: vi.fn() }) }));

const downloadCsv = vi.fn();
vi.mock("@/features/finance/csv", () => ({ downloadCsv: (...args: unknown[]) => downloadCsv(...args) }));

const get = vi.fn();
const post = vi.fn();

vi.mock("@/lib/api", () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const { ADMIN_ME, ACCOUNTANT_ME } = await import("@/features/ops/testing/me");
const { PaymentsPage } = await import("../PaymentsPage");
const { totalsByMethod } = await import("../PaymentsDialogs");
const { monthsBetween } = await import("../../api/payments");

const META = {
  staff: [],
  methods: [
    { value: "Naqd pul", label: "Naqd pul", key: "cash" },
    { value: "Plastik karta", label: "Plastik karta", key: "card" },
    { value: "Bank hisobi", label: "Bank hisobi", key: "bank" },
  ],
  sources: [],
  transfer_kinds: [],
  can_manage: true,
  can_set_opening: false,
  open: true,
  me: 1,
};

const PAYMENTS = [
  { id: 1, date: "2026-12-01", amount: 500000, kind: "payment", method: "Plastik karta", month: "2026-12", group: "Middle G22", student: "Jo'rayeva Temur", user_id: 41 },
  { id: 2, date: "2026-12-03", amount: 1000000, kind: "payment", method: "Naqd pul", month: "2026-12", group: "Junior G25", student: "Saidova Sardor", user_id: 42 },
  { id: 3, date: "2026-12-04", amount: 150000, kind: "refund", method: "Naqd pul", month: "2026-12", group: "Junior G25", student: "Saidova Sardor", user_id: 42 },
];

const SUMMARY = {
  month: "2026-12",
  by_group: [
    { group: "Middle G22", teachers: ["Sobirov Madina"], monthly_cost: 0, students: 0, debtors: 0, debt: 0, income: 0 },
    { group: "Junior G25", teachers: ["Toshmatov Bekzod"], monthly_cost: 0, students: 0, debtors: 0, debt: 0, income: 0 },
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
  downloadCsv.mockReset();
  state.me = ADMIN_ME;
  window.history.replaceState(null, "", "/ops/finance/tolovlar?from=2026-12-01&to=2026-12-31");
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function flush() {
  for (let tick = 0; tick < 6; tick++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount({ meta = META, payments = PAYMENTS as unknown, fail = false } = {}) {
  get.mockImplementation(async (url: string, cfg?: { params?: { month?: string } }) => {
    if (url === "/billing/moliya/meta/") return { data: meta };
    if (url === "/lcup/finance/summary/") return { data: SUMMARY };
    if (url === "/lcup/finance/payments/") {
      if (fail) throw new Error("boom");
      const month = cfg?.params?.month ?? "";
      return { data: (payments as { date: string }[]).filter((p) => p.date.startsWith(month)) };
    }
    if (url === "/billing/accounts/") return { data: { accounts: [{ id: 9, name: "Saidova Sardor", phone: "", balance: -150000, former: false }] } };
    if (url === "/billing/accounts/9/") return { data: { id: 9, name: "Saidova Sardor", phone: "", balance: -150000, seats: [], rows: [], payments_open: true } };
    throw new Error(`unexpected GET ${url}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <PaymentsPage />
      </QueryClientProvider>,
    );
  });
  await flush();
}

const body = () => document.body;
const text = () => body().textContent ?? "";
const rows = () => [...body().querySelectorAll("table.ms-strips tbody tr:not([data-empty-row])")];

function buttonStarting(prefix: string): HTMLButtonElement {
  const found = [...body().querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(prefix) || b.getAttribute("aria-label") === prefix);
  if (!found) throw new Error(`no button ${prefix}`);
  return found as HTMLButtonElement;
}

async function click(el: Element) {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await flush();
}

async function type(el: HTMLElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
}

async function pick(label: string, option: string) {
  await click(body().querySelector(`button[aria-label="${label}"]`)!);
  const opt = [...body().querySelectorAll('[role="option"]')].find((o) => o.textContent?.trim() === option);
  if (!opt) throw new Error(`no option ${option}`);
  await click(opt);
}

describe("PaymentsPage", () => {
  it("lists the range's payments newest first, with lc-up's columns and a link to each student", async () => {
    await mount();
    expect(body().querySelector("h1")?.textContent).toContain("To'lovlar ro'yhati");
    const heads = [...body().querySelectorAll("table.ms-strips th")].map((th) => th.textContent);
    expect(heads).toEqual(["T/R", "Sana", "FISH", "Narx", "To'lov usuli", "O'qituvchilar", "Guruh", "Xodim", "Izoh"]);
    expect(rows()).toHaveLength(3);
    expect(rows()[0].textContent).toContain("4-dekabr, 2026");
    expect(rows()[0].textContent).toContain("−150,000 so'm");
    expect(rows()[0].textContent).toContain("Qaytarish");
    expect(rows()[2].querySelector("a")?.getAttribute("href")).toBe("/ops/students/41");
    expect(rows()[2].textContent).toContain("Sobirov Madina");
    const asked = get.mock.calls.filter(([url]) => url === "/lcup/finance/payments/").map(([, cfg]) => cfg.params.month);
    expect(asked).toEqual(["2026-12"]);
  });

  it("totals the rows, a refund below zero, with how many and how many students", async () => {
    await mount();
    expect(body().querySelector("[data-total]")?.textContent).toBe("Jami: 1,350,000 so'm / 3 ta / 2 talaba");
  });

  it("filters by name, teacher and method; Tozalash puts them back", async () => {
    await mount();
    await type(body().querySelector('input[aria-label="Ism"]') as HTMLInputElement, "jo'ray");
    expect(rows()).toHaveLength(1);
    await click(buttonStarting("Tozalash"));
    expect(rows()).toHaveLength(3);
    await pick("O'qituvchi bo'yicha", "Toshmatov Bekzod");
    expect(rows()).toHaveLength(2);
    await pick("To'lov turi", "Naqd pul");
    expect(rows()).toHaveLength(2);
    expect(body().querySelector("[data-total]")?.textContent).toContain("850,000 so'm");
    await click(buttonStarting("Tozalash"));
    await pick("To'lov holati", "Qaytarish");
    expect(rows()).toHaveLength(1);
  });

  it("a range over two months reads both months and keeps the days inside it", async () => {
    window.history.replaceState(null, "", "/ops/finance/tolovlar?from=2026-11-20&to=2026-12-02");
    await mount();
    const asked = get.mock.calls.filter(([url]) => url === "/lcup/finance/payments/").map(([, cfg]) => cfg.params.month);
    expect(asked.sort()).toEqual(["2026-11", "2026-12"]);
    expect(rows()).toHaveLength(1);
    expect(monthsBetween("2026-11-20", "2027-01-03")).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(monthsBetween("2026-12-02", "2026-11-01")).toEqual([]);
  });

  it("the report sums the filtered rows by method", async () => {
    await mount();
    await click(buttonStarting("To'lovlar hisoboti"));
    const dialog = body().querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("To'lovlar hisoboti");
    const cash = [...dialog.querySelectorAll("tbody tr")].find((r) => r.textContent?.startsWith("Naqd pul"))!;
    expect(cash.textContent).toContain("1,000,000 so'm");
    expect(cash.textContent).toContain("150,000 so'm");
    expect(cash.textContent).toContain("850,000 so'm");
    expect(dialog.querySelector("[data-total-row]")?.textContent).toContain("1,350,000 so'm");
    expect(totalsByMethod(PAYMENTS).map((t) => t.method)).toEqual(["Naqd pul", "Plastik karta"]);
  });

  it("To'lov qilish picks a student, then opens the profile's take-payment sheet", async () => {
    await mount();
    await click(buttonStarting("To'lov qilish"));
    const input = body().querySelector('[role="dialog"] input') as HTMLInputElement;
    await act(async () => {
      input.focus();
    });
    await type(input, "Said");
    const option = [...body().querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes("Saidova Sardor"));
    expect(option).toBeTruthy();
    await click(option!);
    expect(get.mock.calls.some(([url]) => url === "/billing/accounts/9/")).toBe(true);
    expect(text()).toContain("To'lov qabul qilish");
  });

  it("before the cutover To'lov qilish stays closed and says why", async () => {
    await mount({ meta: { ...META, open: false } });
    const pay = buttonStarting("To'lov qilish");
    expect(pay.getAttribute("aria-disabled")).toBe("true");
    expect(pay.textContent).toContain("Hozircha to'lovlar lc-up'da kiritiladi.");
    await click(pay);
    expect(body().querySelector('[role="dialog"]')).toBeNull();
  });

  it("someone without take_payment gets no To'lov qilish", async () => {
    state.me = { ...ACCOUNTANT_ME, permissions: ["view_money"] };
    await mount();
    expect([...body().querySelectorAll("button")].some((b) => b.textContent?.startsWith("To'lov qilish"))).toBe(false);
    // Nor the teachers, which come with view_reports' totals.
    expect(get.mock.calls.some(([url]) => url === "/lcup/finance/summary/")).toBe(false);
  });

  it("exports what is shown to Excel", async () => {
    await mount();
    await click(buttonStarting("Excelga eksport qilish"));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [name, exported, columns] = downloadCsv.mock.calls[0];
    expect(name).toBe("tolovlar-2026-12-01-2026-12-31");
    expect(exported).toHaveLength(3);
    expect(columns.map((c: { head: string }) => c.head)).toEqual(["T/R", "Sana", "FISH", "Narx", "To'lov usuli", "O'qituvchilar", "Guruh", "Xodim", "Izoh"]);
  });

  it("an empty range says Ma'lumot topilmadi", async () => {
    await mount({ payments: [] });
    expect(body().querySelector("tr[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
    expect(body().querySelector("[data-total]")?.textContent).toBe("Jami: 0 so'm / 0 ta / 0 talaba");
  });

  it("a failed read is an error with a retry, not an empty list", async () => {
    await mount({ fail: true });
    expect(body().querySelector('[role="alert"]')?.textContent).toContain("Xatolik yuz berdi: to'lovlar ro'yxati yuklanmadi.");
    expect(text()).not.toContain("Ma'lumot topilmadi");
  });
});

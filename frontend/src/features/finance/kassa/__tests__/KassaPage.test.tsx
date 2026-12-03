/**
 * /ops/finance/kassa (part 3, owner 2026-12-02): lc-up's Kassa — the six balances (or "—" and the callout before the
 * opening), Kirim and Chiqim by method, the transfers with their filters, total, create and void — and the old
 * Moliya panels as its tabs, each behind the permission it had.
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
  usePathname: () => "/ops/finance/kassa",
}));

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

const { ADMIN_ME, OWNER_ME, TEACHER_ME } = await import("@/features/ops/testing/me");
const { KassaPage } = await import("../KassaPage");
const { parseSigned } = await import("../KassaDialogs");

const ACCOUNTANT = { id: 4, role: "accountant", permissions: ["view_money", "manage_expenses"] };

const META = {
  staff: [{ id: 12, name: "Dilnoza Karimova" }],
  methods: [
    { value: "Naqd pul", label: "Naqd pul", key: "cash" },
    { value: "Plastik karta", label: "Plastik karta", key: "card" },
    { value: "Bank hisobi", label: "Bank hisobi", key: "bank" },
  ],
  sources: [
    { value: "kassa", label: "Kassa" },
    { value: "hisob", label: "Hisob" },
  ],
  transfer_kinds: [
    { value: "olish", label: "Pul olish" },
    { value: "qoyish", label: "Pul qo'yish" },
    { value: "hisobga", label: "Kassadagi pulni hisobga o'tkazish" },
    { value: "konvert", label: "Konvert" },
  ],
  can_manage: true,
  can_set_opening: false,
  open: true,
  me: 12,
};

const OPENING = {
  on_day: "2026-12-01",
  kassa: { cash: 12500000, card: 0, bank: 300000 },
  hisob: { cash: 0, card: 1500000, bank: 40000000 },
  entered_by: "Owner",
  entered_at: "2026-12-01T09:12:00+05:00",
  replaced: [],
};

const TRANSFER = {
  id: 7,
  day: "2026-12-05",
  amount: 400000,
  kind: "hisobga",
  kind_label: "Kassadagi pulni hisobga o'tkazish",
  method: "Naqd pul",
  to_method: null,
  staff: { id: 12, name: "Dilnoza Karimova" },
  reason: "Bankka",
  created_by: "Dilnoza Karimova",
  created_at: "2026-12-05T10:00:00+05:00",
  voided_at: null,
  voided_by: "",
  void_reason: "",
};

const KASSA = {
  from: "2026-12-01",
  to: "2026-12-31",
  as_of: "2026-12-10",
  opening: OPENING,
  balances: [
    { method: "Naqd pul", key: "cash", kassa: 9100000, hisob: 400000 },
    { method: "Plastik karta", key: "card", kassa: -2300000, hisob: 1500000 },
    { method: "Bank hisobi", key: "bank", kassa: 300000, hisob: 38000000 },
  ],
  kirim: {
    total: 8000000,
    by_method: [
      { method: "Naqd pul", key: "cash", payments: 5000000, refunds: 100000, income: 120000, total: 5020000, percent: 62.8 },
      { method: "Plastik karta", key: "card", payments: 2980000, refunds: 0, income: 0, total: 2980000, percent: 37.3 },
      { method: "Bank hisobi", key: "bank", payments: 0, refunds: 0, income: 0, total: 0, percent: 0 },
    ],
  },
  chiqim: {
    total: 10000000,
    by_method: [
      { method: "Naqd pul", key: "cash", expenses: 1500000, salaries: 6000000, kassa: 7500000, hisob: 0, total: 7500000, percent: 75 },
      { method: "Plastik karta", key: "card", expenses: 0, salaries: 500000, kassa: 0, hisob: 500000, total: 500000, percent: 5 },
      { method: "Bank hisobi", key: "bank", expenses: 2000000, salaries: 0, kassa: 0, hisob: 2000000, total: 2000000, percent: 20 },
    ],
  },
  transfers: { rows: [TRANSFER], count: 1, truncated: false, total: 400000 },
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
  state.me = ADMIN_ME;
  window.history.replaceState(null, "", "/ops/finance/kassa");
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

async function mount({ meta = META, kassa = KASSA as unknown, kassaError = null as unknown } = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === "/billing/moliya/meta/") return { data: meta };
    if (url === "/billing/kassa/") {
      if (kassaError) throw kassaError;
      return { data: kassa };
    }
    throw new Error(`unexpected GET ${url}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <KassaPage />
      </QueryClientProvider>,
    );
  });
  await flush();
}

const body = () => document.body;
const text = () => body().textContent ?? "";

function button(name: string): HTMLButtonElement {
  const found = [...body().querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
  if (!found) throw new Error(`no button ${name}`);
  return found as HTMLButtonElement;
}

function buttonStarting(prefix: string): HTMLButtonElement {
  const found = [...body().querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(prefix));
  if (!found) throw new Error(`no button starting ${prefix}`);
  return found as HTMLButtonElement;
}

/** A control inside a Field: the label's `for`. */
function labelled(label: string): HTMLElement {
  const el = [...body().querySelectorAll("label")].find((l) => l.textContent?.trim() === label);
  if (!el) throw new Error(`no label ${label}`);
  return document.getElementById(el.htmlFor) as HTMLElement;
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
}

async function pick(select: HTMLElement, option: string) {
  await click(select);
  const opt = [...body().querySelectorAll('[role="option"]')].find((o) => o.textContent?.trim() === option);
  if (!opt) throw new Error(`no option ${option}`);
  await click(opt);
}

const lastKassaParams = () => get.mock.calls.filter(([url]) => url === "/billing/kassa/").at(-1)?.[1]?.params;

describe("KassaPage", () => {
  it("shows the six balances, green at or above zero and red below", async () => {
    await mount();
    expect(text()).toContain("Kassadagi jami naqd pullar");
    expect(text()).toContain("9,100,000 so'm");
    expect(text()).toContain("Hisobdagi bank puli");
    expect(text()).toContain("38,000,000 so'm");
    const red = [...body().querySelectorAll('[data-verdict="critical"]')].map((e) => e.textContent);
    expect(red).toEqual(["−2,300,000 so'm"]);
    expect(body().querySelectorAll('[data-verdict="positive"]')).toHaveLength(5);
    expect(text()).not.toContain("Kassa qoldig'i hali kiritilmagan");
  });

  it("lists Kirimlar and Chiqimlar by method with a share and a batafsil link each", async () => {
    await mount();
    const kirim = body().querySelector('section[aria-label="Kirimlar"]')!;
    expect(kirim.textContent).toContain("5,020,000 so'm");
    expect(kirim.textContent).toContain("63%");
    expect(kirim.querySelector("a")?.getAttribute("href")).toBe("/ops/finance/tolovlar?from=2026-12-01&to=2026-12-31");
    const chiqim = body().querySelector('section[aria-label="Chiqimlar"]')!;
    expect(chiqim.textContent).toContain("75%");
    expect(chiqim.querySelector("a")?.getAttribute("href")).toBe("/ops/finance/xarajatlar");
  });

  it("the eye hides a card's numbers", async () => {
    await mount();
    await click(body().querySelectorAll('[aria-label="Raqamlarni yashirish"]')[0]);
    expect(body().querySelector('section[aria-label="Kassadagi pul"]')!.textContent).not.toContain("9,100,000");
    expect(body().querySelector('section[aria-label="Kirimlar"]')!.textContent).not.toContain("5,020,000");
    expect(body().querySelector('section[aria-label="Hisobdagi pul"]')!.textContent).toContain("38,000,000 so'm");
    await click(button("Raqamlarni ko'rsatish"));
    expect(text()).toContain("9,100,000 so'm");
  });

  it("lists the transfers as strips with their total", async () => {
    await mount();
    const rows = body().querySelectorAll("table.ms-strips tbody tr");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("5-dekabr, 2026");
    expect(rows[0].textContent).toContain("400,000 so'm");
    expect(rows[0].textContent).toContain("Dilnoza Karimova");
    expect(rows[0].textContent).toContain("Bankka");
    const heads = [...body().querySelectorAll("table.ms-strips th")].map((th) => th.textContent);
    expect(heads.slice(0, 6)).toEqual(["T/R", "Sana", "Narx", "Xodim", "Turi", "Sabab"]);
    expect(body().querySelector("[data-total]")?.textContent).toBe("Jami: 400,000 so'm");
  });

  it("filters by kind, and Tozalash puts the period and kind back", async () => {
    await mount();
    expect(lastKassaParams()).toEqual({ from: expect.any(String), to: expect.any(String) });
    await pick(body().querySelector('button[aria-label="Tur bo\'yicha"]') as HTMLElement, "Konvert");
    expect(lastKassaParams()).toMatchObject({ kind: "konvert" });
    await click(button("Tozalash"));
    expect(lastKassaParams()?.kind).toBeUndefined();
  });

  it("an empty list says Ma'lumot topilmadi", async () => {
    await mount({ kassa: { ...KASSA, transfers: { rows: [], count: 0, truncated: false, total: 0 } } });
    expect(body().querySelector("tr[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
  });

  it("a failed read is an error with a retry, not an empty kassa", async () => {
    await mount({ kassaError: new Error("boom") });
    expect(body().querySelector('[role="alert"]')?.textContent).toContain("Xatolik yuz berdi: kassa yuklanmadi.");
    expect(text()).not.toContain("Ma'lumot topilmadi");
  });

  it("adds a transfer from the gear: kind, amount, method, one request id", async () => {
    post.mockResolvedValue({ data: TRANSFER });
    await mount();
    await click(button("Yangi o'tkazma"));
    expect(body().querySelector('[role="dialog"]')?.textContent).toContain("Yangi o'tkazma");
    // Konvert has no second method (owner 2026-12-02).
    await pick(labelled("Turi"), "Konvert");
    expect(text()).not.toContain("Qaysi usulga");
    await type(labelled("Summa") as HTMLInputElement, "250000");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledTimes(1);
    const [url, sent] = post.mock.calls[0];
    expect(url).toBe("/billing/transfers/");
    expect(sent).toMatchObject({ kind: "konvert", amount: 250000, method: "Naqd pul", reason: "" });
    expect(sent).not.toHaveProperty("to_method");
    expect(typeof sent.request_id).toBe("string");
  });

  it("the big button opens the form on Kassadagi pulni hisobga o'tkazish", async () => {
    await mount();
    await click(buttonStarting("Kassadagi pulni hisobga o'tkazish"));
    expect(labelled("Turi").textContent).toContain("Kassadagi pulni hisobga o'tkazish");
  });

  it("shows the server's refusal on create", async () => {
    post.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { detail: "Summa juda katta: bir martada ko'pi bilan 50 000 000 so'm." } } });
    await mount();
    await click(button("Yangi o'tkazma"));
    await pick(labelled("Turi"), "Pul olish");
    await type(labelled("Summa") as HTMLInputElement, "99000000");
    await click(button("Saqlash"));
    expect(body().querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain("Summa juda katta");
  });

  it("voids a transfer from its row menu, with a reason", async () => {
    post.mockResolvedValue({ data: { ...TRANSFER, voided_at: "2026-12-06T09:00:00+05:00" } });
    await mount();
    await click(button("Amallar: 5-dekabr, 2026, Kassadagi pulni hisobga o'tkazish"));
    await click([...body().querySelectorAll('[role="menuitem"]')].find((m) => m.textContent?.includes("Bekor qilish"))!);
    await click(button("O'tkazmani bekor qilish"));
    expect(post).not.toHaveBeenCalled();
    expect(text()).toContain("Yozuv nega bekor qilinayotganini yozing.");
    await type(labelled("Sabab") as HTMLInputElement, "Ikki marta yozilgan");
    await click(button("O'tkazmani bekor qilish"));
    expect(post).toHaveBeenCalledWith("/billing/transfers/7/void/", { reason: "Ikki marta yozilgan" });
  });

  it("before the cutover writing is closed and says why", async () => {
    await mount({ meta: { ...META, open: false } });
    const gear = button("Yangi o'tkazma");
    expect(gear.getAttribute("aria-disabled")).toBe("true");
    expect(gear.textContent).toContain("lc-up'dan o'tilgunga qadar");
    const big = buttonStarting("Kassadagi pulni hisobga o'tkazish");
    expect(big.getAttribute("aria-disabled")).toBe("true");
    await click(big);
    expect(body().querySelector('[role="dialog"]')).toBeNull();
    // No void either.
    expect(body().querySelector('button[aria-label^="Amallar:"]')).toBeNull();
  });

  it("someone without manage_expenses only reads", async () => {
    await mount({ meta: { ...META, can_manage: false } });
    expect(body().querySelector('[aria-label="Yangi o\'tkazma"]')).toBeNull();
    expect([...body().querySelectorAll("button")].some((b) => b.textContent?.startsWith("Kassadagi pulni hisobga"))).toBe(false);
    expect(body().querySelector('button[aria-label^="Amallar:"]')).toBeNull();
  });

  it("before the opening: — for every balance and a callout; only the owner gets the button", async () => {
    const noOpening = { ...KASSA, opening: null, balances: null };
    await mount({ kassa: noOpening });
    expect(text()).toContain("Kassa qoldig'i hali kiritilmagan");
    expect(body().querySelector('section[aria-label="Kassadagi pul"]')!.textContent).toContain("—");
    expect(body().querySelector('section[aria-label="Hisobdagi pul"]')!.textContent).not.toContain("so'm");
    expect([...body().querySelectorAll("button")].some((b) => b.textContent?.includes("Qoldiqni kiritish"))).toBe(false);
  });

  it("the owner enters the six numbers, a minus kept", async () => {
    state.me = OWNER_ME;
    post.mockResolvedValue({ data: { opening: OPENING } });
    await mount({ meta: { ...META, can_set_opening: true }, kassa: { ...KASSA, opening: null, balances: null } });
    await click(button("Qoldiqni kiritish"));
    await type(body().querySelector('[aria-label="Kassada: Naqd pul"]') as HTMLInputElement, "12 500 000");
    await type(body().querySelector('[aria-label="Hisobda: Bank hisobi"]') as HTMLInputElement, "-40 000");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/billing/kassa/opening/", {
      on_day: expect.any(String),
      kassa: { cash: 12500000, card: 0, bank: 0 },
      hisob: { cash: 0, card: 0, bank: -40000 },
      replace: false,
      reason: "",
    });
  });

  it("replacing the opening needs a reason", async () => {
    state.me = OWNER_ME;
    post.mockResolvedValue({ data: { opening: OPENING } });
    await mount({ meta: { ...META, can_set_opening: true } });
    await click(button("Almashtirish"));
    expect(button("Saqlash").disabled).toBe(true);
    await type(labelled("Nega almashtirilmoqda") as HTMLInputElement, "lc-up qayta hisobladi");
    await click(button("Saqlash"));
    expect(post.mock.calls[0][1]).toMatchObject({ replace: true, reason: "lc-up qayta hisobladi", kassa: OPENING.kassa, hisob: OPENING.hisob });
  });

  it("parses signed whole so'm", () => {
    expect(parseSigned("")).toBe(0);
    expect(parseSigned("−1 250 000")).toBe(-1250000);
    expect(parseSigned("1,000")).toBe(1000);
    expect(parseSigned("12.5")).toBeNull();
  });

  it("tabs follow the old Moliya tabs' permissions, in lc-up's order", async () => {
    await mount();
    const tabs = () => [...body().querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim());
    expect(tabs()).toEqual(["Kassa", "Solishtirish", "Umumiy", "Hisobotlar"]);
    act(() => root.unmount());
    root = createRoot(host);
    state.me = ACCOUNTANT;
    await mount();
    expect(tabs()).toEqual(["Kassa", "Solishtirish"]);
    act(() => root.unmount());
    root = createRoot(host);
    state.me = TEACHER_ME;
    await mount();
    expect(tabs()).toEqual([]);
    expect(text()).toContain("Ruxsat yo'q");
  });
});

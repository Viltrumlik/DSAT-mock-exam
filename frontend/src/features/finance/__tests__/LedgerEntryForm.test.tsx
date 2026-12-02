/**
 * Entering money on a person's page in the Ledger tab: hidden while closed, a preview of the balance before
 * saving, one row however often it is clicked or retried, and voiding with a reason.
 */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The console reads permissions (plan 2026-11-12-crm-roles): an administrator's.
const session = vi.hoisted(() => ({ me: undefined as Record<string, unknown> | undefined }));
vi.mock("@/hooks/useMe", async (importOriginal) => {
  const { ADMIN_ME } = await import("@/features/ops/testing/me");
  return { ...(await importOriginal<typeof import("@/hooks/useMe")>()), useMe: () => ({ me: session.me ?? ADMIN_ME }) };
});

const get = vi.fn();
const post = vi.fn();

vi.mock("@/lib/api", () => ({
  default: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args), patch: vi.fn(), delete: vi.fn() },
}));

const { LedgerPanel } = await import("../LedgerPanel");
const { parseAmount } = await import("../LedgerEntryForm");

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  get.mockReset();
  post.mockReset();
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

const SUMMARY = {
  enabled: false,
  opened_at: "2026-11-20T10:00:00+05:00",
  last_tick_at: null,
  accounts: 1,
  former: 0,
  comparison: {
    day: "2026-11-20",
    ok: true,
    counts: { matched: 0, small: 0, big: 1, unknown: 0, missing: 0 },
    rows: [{ account_id: 3, name: "A Student", ours: -300000, lcup: -400000, diff: 100000 }],
    alerts: [],
  },
  problems: [],
};

const ROW = { month: "", method: "", note: "", by: "", voided_at: null, void_reason: "", voided_by: "", can_void: false };

function account(over: Record<string, unknown> = {}) {
  return {
    id: 3,
    name: "A Student",
    phone: "998901112233",
    balance: -300000,
    payments_open: true,
    seats: [],
    rows: [
      { ...ROW, id: 1, day: "2026-11-20", kind: "opening", label: "Boshlang'ich balans", amount: -500000, running: -500000 },
      { ...ROW, id: 2, day: "2026-12-02", kind: "payment", label: "To'lov", amount: 200000, running: -300000, method: "Naqd pul", by: "boss", can_void: true },
    ],
    ...over,
  };
}

async function open(body = account()) {
  get.mockImplementation(async (url: string) => {
    if (url === "/billing/summary/") return { data: SUMMARY };
    if (url === "/billing/accounts/3/") return { data: body };
    throw new Error(`unexpected GET ${url}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const ui: ReactElement = (
    <QueryClientProvider client={client}>
      <LedgerPanel />
    </QueryClientProvider>
  );
  await act(async () => root.render(ui));
  await flush();
  await click("A Student");
}

function button(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
}

async function click(label: string) {
  const target = button(label);
  if (!target) throw new Error(`no button "${label}" in: ${document.body.textContent}`);
  await act(async () => target.click());
  await flush();
}

/** A form's own button: "Bekor qilish" is both a form's Cancel and a row's Void (glossary), so a form's is looked up in it. */
async function clickInForm(label: string) {
  const target = [...document.querySelectorAll("form button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
  if (!target) throw new Error(`no form button "${label}" in: ${document.body.textContent}`);
  await act(async () => target.click());
  await flush();
}

/** What each kind of money is entered with. */
const ENTER = { payment: "To'lov qabul qilish", refund: "Qaytarish kiritish", adjust: "Tuzatish kiritish" } as const;
const SAVE = { payment: "To'lovni saqlash", refund: "Qaytarishni saqlash", adjust: "Tuzatishni saqlash" } as const;

function field(label: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`no field "${label}" in: ${document.body.textContent}`);
  return found;
}

async function type(label: string, value: string) {
  const input = field(label);
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
  await act(async () => {
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

function refusal(detail: string) {
  return Object.assign(new Error("Request failed"), { response: { status: 400, data: { detail } } });
}

describe("parseAmount", () => {
  it("reads whole so'm however it was grouped", () => {
    expect(parseAmount("500000")).toBe(500000);
    expect(parseAmount("500 000")).toBe(500000);
    expect(parseAmount("500,000")).toBe(500000);
  });

  it("refuses anything else", () => {
    for (const raw of ["", "0", "-500", "12.5", "abc", "5e5"]) expect(parseAmount(raw)).toBeNull();
  });
});

describe("entering money", () => {
  it("offers nothing while it is closed", async () => {
    await open(account({ payments_open: false }));
    expect(button(ENTER.payment)).toBeUndefined();
    expect(button("Bekor qilish")).toBeUndefined();
  });

  it("saves a payment with the form's own request id", async () => {
    post.mockResolvedValue({ data: { balance: 200000 } });
    await open();
    await click(ENTER.payment);
    await type("Summa", "500 000");
    await type("To'lov usuli", "Plastik karta");
    await type("Izoh", "November");
    await click(SAVE.payment);
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/accounts/3/entries/");
    expect(body).toMatchObject({ kind: "payment", amount: 500000, method: "Plastik karta", note: "November" });
    expect(body.request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("puts the student's only group on the payment without asking", async () => {
    post.mockResolvedValue({ data: { balance: 200000 } });
    await open(account({ seats: [{ id: 7, group_name: "Junior G1", state: "active", price: 500000, personal_price: null, price_changes: [] }] }));
    await click(ENTER.payment);
    expect(document.querySelector('[aria-label="Guruh"]')).toBeNull();
    await type("Summa", "500000");
    await click(SAVE.payment);
    expect(post.mock.calls[0][1]).toMatchObject({ kind: "payment", seat: 7 });
  });

  it("asks for the group when the student has two, and sends it — a refund too", async () => {
    post.mockResolvedValue({ data: { balance: 0 } });
    const seat = (id: number, name: string, state = "active") => ({ id, group_name: name, state, price: 500000, personal_price: null, price_changes: [] });
    await open(account({ seats: [seat(7, "Junior G1"), seat(8, "Middle G2"), seat(9, "Old G0", "left")] }));
    await click(ENTER.refund);
    const options = [...field("Guruh").querySelectorAll("option")].map((o) => o.textContent);
    // A group the student left is not offered.
    expect(options).toEqual(["Guruhni tanlang", "Junior G1", "Middle G2"]);
    await type("Summa", "100000");
    expect(button(SAVE.refund)?.disabled).toBe(true);
    await type("Guruh", "8");
    await click(SAVE.refund);
    expect(post.mock.calls[0][1]).toMatchObject({ kind: "refund", amount: 100000, seat: 8 });
  });

  it("never sends a group with an adjustment", async () => {
    post.mockResolvedValue({ data: { balance: 0 } });
    await open(account({ seats: [{ id: 7, group_name: "Junior G1", state: "active", price: 500000, personal_price: null, price_changes: [] }] }));
    await click(ENTER.adjust);
    await type("Summa", "5000");
    await type("Sabab", "Rounding");
    await click(SAVE.adjust);
    expect(post.mock.calls[0][1]).not.toHaveProperty("seat");
  });

  it("shows the balance it will leave before anything is saved", async () => {
    await open();
    await click(ENTER.payment);
    await type("Summa", "500000");
    expect(document.body.textContent).toContain("Saqlangandan keyingi balans: 200 000 so'm");
    expect(post).not.toHaveBeenCalled();
  });

  it("shows a refund lowering the balance", async () => {
    post.mockResolvedValue({ data: { balance: -400000 } });
    await open();
    await click(ENTER.refund);
    await type("Summa", "100000");
    expect(document.body.textContent).toContain("Saqlangandan keyingi balans: −400 000 so'm");
    await click(SAVE.refund);
    expect(post.mock.calls[0][1]).toMatchObject({ kind: "refund", amount: 100000 });
  });

  it("will not save without an amount", async () => {
    await open();
    await click(ENTER.payment);
    expect(button(SAVE.payment)?.disabled).toBe(true);
    await type("Summa", "12.5");
    expect(button(SAVE.payment)?.disabled).toBe(true);
  });

  it("will not save an adjustment without a reason", async () => {
    await open();
    await click(ENTER.adjust);
    await type("Summa", "5000");
    expect(button(SAVE.adjust)?.disabled).toBe(true);
    await type("Sabab", "lc-up discount by hand");
    expect(button(SAVE.adjust)?.disabled).toBe(false);
  });

  it("sends an adjustment that lowers the balance as a negative amount, with no method", async () => {
    post.mockResolvedValue({ data: { balance: -305000 } });
    await open();
    await click(ENTER.adjust);
    await type("Summa", "5000");
    await type("Yo'nalish", "-1");
    await type("Sabab", "Typed wrong in October");
    expect(document.body.textContent).toContain("Saqlangandan keyingi balans: −305 000 so'm");
    await click(SAVE.adjust);
    expect(post.mock.calls[0][1]).toMatchObject({ kind: "adjust", amount: -5000, method: "", note: "Typed wrong in October" });
  });

  it("sends one request however often it is clicked", async () => {
    let finish: (value: unknown) => void = () => {};
    post.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await open();
    await click(ENTER.payment);
    await type("Summa", "500000");
    await click(SAVE.payment);
    expect(button("Saqlanmoqda…")?.disabled).toBe(true);
    await act(async () => button("Saqlanmoqda…")?.click());
    await flush();
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => finish({ data: { balance: 200000 } }));
    await flush();
  });

  it("keeps the form and its request id when the server refuses", async () => {
    post.mockRejectedValueOnce(refusal("Bu sana hali kelmagan."));
    post.mockResolvedValueOnce({ data: { balance: 200000 } });
    await open();
    await click(ENTER.payment);
    await type("Summa", "500000");
    await click(SAVE.payment);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Bu sana hali kelmagan.");
    expect(field("Summa").value).toBe("500000");
    await click(SAVE.payment);
    expect(post.mock.calls[1][1].request_id).toBe(post.mock.calls[0][1].request_id);
  });

  it("closes after saving and reads the account again", async () => {
    post.mockResolvedValue({ data: { balance: 200000 } });
    await open();
    await click(ENTER.payment);
    await type("Summa", "500000");
    const reads = get.mock.calls.filter(([url]) => url === "/billing/accounts/3/").length;
    await click(SAVE.payment);
    expect(button(SAVE.payment)).toBeUndefined();
    expect(button(ENTER.payment)).toBeDefined();
    expect(get.mock.calls.filter(([url]) => url === "/billing/accounts/3/").length).toBeGreaterThan(reads);
  });

  it("gives a new form a new request id", async () => {
    post.mockResolvedValue({ data: { balance: 200000 } });
    await open();
    for (let time = 0; time < 2; time++) {
      await click(ENTER.payment);
      await type("Summa", "500000");
      await click(SAVE.payment);
    }
    expect(post.mock.calls[1][1].request_id).not.toBe(post.mock.calls[0][1].request_id);
  });

  it("can be cancelled without saving", async () => {
    await open();
    await click(ENTER.payment);
    await clickInForm("Bekor qilish");
    expect(button(SAVE.payment)).toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });
});

describe("a personal price", () => {
  const SEAT = { id: 7, group_name: "Junior G1", state: "active", price: 500000, personal_price: null, price_changes: [] };

  it("paying per lesson, says nothing written is charged again, the first month neither", async () => {
    await open(account({ seats: [{ ...SEAT, rule: "lesson", lesson_price: 38500 }] }));
    await click("Shaxsiy narx");
    expect(document.body.textContent).toContain(
      "Yozib bo'lingan summalar eski narxda qoladi, birinchi oy ham. Keyingi darsdan boshlab yangi narx olinadi.",
    );
    expect(document.body.textContent).not.toContain("qayta yoziladi");
  });

  it("paying by the month, says this month's charge is written again", async () => {
    await open(account({ seats: [{ ...SEAT, rule: "month" }] }));
    await click("Shaxsiy narx");
    expect(document.body.textContent).toContain("Shu oyning summasi yangi narxda qayta yoziladi.");
  });

  it("before a seat was ever charged, says the first charge uses the new price", async () => {
    await open(account({ seats: [{ ...SEAT, rule: null }] }));
    await click("Shaxsiy narx");
    expect(document.body.textContent).toContain("Hali hech narsa yechilmagan: birinchi yechishda yangi narx olinadi.");
  });

  it("can be set while entering money is still closed", async () => {
    post.mockResolvedValue({ data: { balance: -400000 } });
    await open(account({ payments_open: false, seats: [SEAT] }));
    await click("Shaxsiy narx");
    await type("Shaxsiy narx, so'm", "400 000");
    expect(button("Narxni saqlash")?.disabled).toBe(true);
    await type("Nega bu narx?", "Agreed with the family");
    await click("Narxni saqlash");
    expect(post).toHaveBeenCalledWith("/billing/seats/7/price/", { price: 400000, reason: "Agreed with the family" });
    expect(button("Narxni saqlash")).toBeUndefined();
  });

  it("takes zero as a grant", async () => {
    post.mockResolvedValue({ data: { balance: 0 } });
    await open(account({ seats: [SEAT] }));
    await click("Shaxsiy narx");
    await type("Shaxsiy narx, so'm", "0");
    await type("Nega bu narx?", "Grant");
    await click("Narxni saqlash");
    expect(post.mock.calls[0][1]).toEqual({ price: 0, reason: "Grant" });
  });

  it("will not save without an amount", async () => {
    await open(account({ seats: [SEAT] }));
    await click("Shaxsiy narx");
    await type("Nega bu narx?", "Agreed");
    expect(button("Narxni saqlash")?.disabled).toBe(true);
    await type("Shaxsiy narx, so'm", "12.5");
    expect(button("Narxni saqlash")?.disabled).toBe(true);
  });

  it("shows the personal price beside the group's, with who changed it and why", async () => {
    const changes = [{ at: "2026-12-03T10:00:00+05:00", old_price: null, new_price: 400000, reason: "Agreed with the family", by: "boss" }];
    await open(account({ seats: [{ ...SEAT, personal_price: 400000, price_changes: changes }] }));
    const text = document.body.textContent ?? "";
    expect(text).toContain("oyiga 400 000 so'm, shaxsiy narx (guruh narxi 500 000 so'm)");
    expect(text).toContain("boss");
    expect(text).toContain("Agreed with the family");
  });

  it("says a grant is a grant", async () => {
    await open(account({ seats: [{ ...SEAT, personal_price: 0 }] }));
    expect(document.body.textContent).toContain("Grant, hech narsa olinmaydi (guruh narxi 500 000 so'm)");
  });

  it("goes back to the group's price with a reason", async () => {
    post.mockResolvedValue({ data: { balance: -500000 } });
    await open(account({ seats: [{ ...SEAT, personal_price: 400000 }] }));
    await click("Shaxsiy narx");
    expect(button("Guruh narxiga qaytarish")?.disabled).toBe(true);
    await type("Nega bu narx?", "The agreement ended");
    await click("Guruh narxiga qaytarish");
    expect(post).toHaveBeenCalledWith("/billing/seats/7/price/", { price: null, reason: "The agreement ended" });
  });

  it("offers no way back when there is no personal price", async () => {
    await open(account({ seats: [SEAT] }));
    await click("Shaxsiy narx");
    expect(button("Guruh narxiga qaytarish")).toBeUndefined();
  });

  it("shows why it was refused and keeps the form", async () => {
    post.mockRejectedValue(refusal("Shaxsiy narx uchun sababni yozing."));
    await open(account({ seats: [SEAT] }));
    await click("Shaxsiy narx");
    await type("Shaxsiy narx, so'm", "400000");
    await type("Nega bu narx?", "Agreed");
    await click("Narxni saqlash");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Shaxsiy narx uchun sababni yozing.");
    expect(button("Narxni saqlash")).toBeDefined();
  });
});

describe("voiding", () => {
  it("is offered only on a row entered by hand", async () => {
    await open();
    expect([...document.querySelectorAll("button")].filter((b) => b.textContent === "Bekor qilish")).toHaveLength(1);
    const row = [...document.querySelectorAll("tbody tr")].find((tr) => tr.textContent?.includes("To'lov"));
    expect(row?.querySelector("button")?.textContent).toBe("Bekor qilish");
  });

  it("needs a reason, then sends it", async () => {
    post.mockResolvedValue({ data: { balance: -500000 } });
    await open();
    await click("Bekor qilish");
    expect(button("Yozuvni bekor qilish")?.disabled).toBe(true);
    await type("Yozuv nega bekor qilinmoqda?", "Wrong student");
    await click("Yozuvni bekor qilish");
    expect(post).toHaveBeenCalledWith("/billing/entries/2/void/", { reason: "Wrong student" });
    expect(button("Yozuvni bekor qilish")).toBeUndefined();
  });

  it("shows why it was refused", async () => {
    post.mockRejectedValue(refusal("Bu yozuv allaqachon bekor qilingan."));
    await open();
    await click("Bekor qilish");
    await type("Yozuv nega bekor qilinmoqda?", "Wrong student");
    await click("Yozuvni bekor qilish");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Bu yozuv allaqachon bekor qilingan.");
  });

  it("can be cancelled", async () => {
    await open();
    await click("Bekor qilish");
    await clickInForm("Yozuvni qoldirish");
    expect(button("Yozuvni bekor qilish")).toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });

  it("says who voided a row", async () => {
    await open(account({
      rows: [{ ...ROW, id: 2, day: "2026-12-02", kind: "payment", label: "To'lov", amount: 200000, running: 0, voided_at: "2026-12-02T12:00:00+05:00", void_reason: "Wrong student", voided_by: "boss" }],
    }));
    expect(document.body.textContent).toContain("Bekor qilingan (boss): Wrong student");
  });
});

describe("what the viewer's permissions open", () => {
  afterEach(() => {
    session.me = undefined;
  });

  const labels = () => [...document.querySelectorAll("button")].map((b) => b.textContent);

  it("offers an adjustment without take_payment, and no void or personal price without theirs", async () => {
    session.me = { role: "accountant", permissions: ["view_money", "adjust_balance"] };
    await open();
    expect(labels()).toContain(ENTER.adjust);
    expect(labels()).not.toContain(ENTER.payment);
    expect(labels()).not.toContain(ENTER.refund);
    expect(labels()).not.toContain("Bekor qilish");
    expect(labels()).not.toContain("Shaxsiy narx");
  });

  it("offers nothing to change to someone who only reads the money", async () => {
    session.me = { role: "accountant", permissions: ["view_money"] };
    await open();
    expect(labels().filter((l) => Object.values(ENTER).some((enter) => enter === l))).toEqual([]);
    expect(labels()).not.toContain("Bekor qilish");
  });
});

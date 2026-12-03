/**
 * The student's Chegirma tab (lc-up's 04d): per group the dated discounts — sum or percent, why, the teacher-share
 * answer, from–to, Amalda or Bekor qilingan — "Chegirma berish", cancelling with a reason, the closed state before the
 * cutover, the empty list, a failed read, and the personal prices the tab showed before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerGets,
  button,
  click,
  closedButton,
  dialog,
  hasButton,
  mount,
  pick,
  refusal,
  rowAction,
  setUp,
  tearDown,
  text,
  type,
} from "@/features/finance/salaries/__tests__/harness";

const state = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), patch: vi.fn(), delete: vi.fn() },
}));

const { ADMIN_ME, OWNER_ME } = await import("@/features/ops/testing/me");
const { DiscountsSection, discountValue, parsePercent } = await import("../DiscountsSection");

const ACCOUNT = {
  id: 5,
  name: "Tursunov Aziz",
  phone: "",
  balance: -250000,
  seats: [
    { id: 11, group_name: "Junior G21 Math", state: "active", price: 500000, personal_price: null, price_changes: [] },
    { id: 12, group_name: "English G4", state: "active", price: 400000, personal_price: 300000, price_changes: [] },
    { id: 13, group_name: "Old group", state: "left", price: 400000, personal_price: null, price_changes: [] },
  ],
  rows: [],
  payments_open: true,
};

const ACTIVE = {
  id: 3,
  seat_id: 11,
  account_id: 5,
  group: "Junior G21 Math",
  amount: 100000,
  percent: null,
  reason: "Aka-uka",
  teacher_share: true,
  starts: "2026-12-01",
  ends: "2026-12-31",
  state: "active",
  state_label: "Amalda",
  created_by: "Dilnoza",
  created_at: "2026-12-01T10:00:00+05:00",
  cancelled_at: null,
  cancelled_by: "",
  cancel_reason: "",
};

const CANCELLED = {
  ...ACTIVE,
  id: 4,
  amount: null,
  percent: 20,
  teacher_share: false,
  state: "cancelled",
  state_label: "Bekor qilingan",
  cancelled_at: "2026-12-02T10:00:00+05:00",
  cancelled_by: "Owner",
  cancel_reason: "Xato berilgan",
};

function answers(over: Record<string, unknown> = {}) {
  answerGets(get, { "/billing/accounts/5/": ACCOUNT, "/billing/discounts/": { rows: [ACTIVE, CANCELLED] }, ...over });
}

beforeEach(() => {
  setUp();
  state.me = OWNER_ME;
  get.mockReset();
  post.mockReset();
});

afterEach(tearDown);

describe("Chegirma tab", () => {
  it("lists each discount in lc-up's columns, sum or percent, with its state", async () => {
    answers();
    await mount(<DiscountsSection accountId={5} />);
    expect(get).toHaveBeenCalledWith("/billing/discounts/", { params: { account: 5 } });
    const table = document.querySelector('table caption')!.closest("table")!;
    expect([...table.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
      "Guruh",
      "Qiymat",
      "Dan",
      "Gacha",
      "O'qituvchi ulushiga ta'sir qiladimi?",
      "Sabab",
      "Holat",
      "Amallar",
    ]);
    const [active, cancelled] = [...table.querySelectorAll("tbody tr")];
    expect(active.textContent).toContain("100,000 so'm");
    expect(active.textContent).toContain("1-dekabr, 2026");
    expect(active.textContent).toContain("31-dekabr, 2026");
    expect(active.textContent).toContain("Ha");
    expect(active.textContent).toContain("Amalda");
    expect(cancelled.textContent).toContain("20 %");
    expect(cancelled.textContent).toContain("Yo'q");
    expect(cancelled.textContent).toContain("Bekor qilingan");
    expect(cancelled.textContent).toContain("Bekor qilindi (Owner): Xato berilgan");
    // Only a discount still standing can be cancelled.
    expect(hasButton("Amallar: Junior G21 Math, 100,000 so'm")).toBe(true);
    expect(hasButton("Amallar: Junior G21 Math, 20 %")).toBe(false);
  });

  it("keeps the personal prices the tab showed before, under the discounts", async () => {
    answers();
    await mount(<DiscountsSection accountId={5} />);
    const prices = document.querySelector('section[aria-label="Shaxsiy narx"]')!;
    expect(prices.textContent).toContain("Guruh narxi");
    expect(prices.textContent).toContain("300,000 so'm");
  });

  it("gives a discount by sum: group, amount, reason, dates and the teacher-share switch", async () => {
    answers();
    post.mockResolvedValue({ data: ACTIVE });
    await mount(<DiscountsSection accountId={5} />);
    await click(button("Chegirma berish"));
    const form = dialog();
    // A seat the student left is not offered.
    await click(form.querySelector('[aria-haspopup="listbox"]')!);
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).not.toContain("Old group");
    await click([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.startsWith("English G4"))!);
    await type("Chegirma summasi", "100 000", form);
    expect(button("Chegirma berish", form).disabled).toBe(true);
    await type("Sabab", "Aka-uka", form);
    await click(form.querySelector('[role="switch"], input[type="checkbox"]')!);
    await click(button("Chegirma berish", form));
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/discounts/");
    expect(body).toMatchObject({ seat: 12, amount: 100000, reason: "Aka-uka", teacher_share: true });
    expect(body).not.toHaveProperty("percent");
    expect(body.starts <= body.ends).toBe(true);
    expect(typeof body.request_id).toBe("string");
  });

  it("gives one by percent, and shows the server's refusal", async () => {
    answers();
    post.mockRejectedValue(refusal(400, "Foiz 0 dan katta va 100 dan oshmaydigan son bo'lishi kerak."));
    await mount(<DiscountsSection accountId={5} />);
    await click(button("Chegirma berish"));
    const form = dialog();
    await pick("Guruh", "Junior G21 Math", form);
    await click([...form.querySelectorAll('[role="radio"]')].find((r) => r.textContent === "Foiz")!);
    await type("Chegirma foizi", "12,5", form);
    await type("Sabab", "Grant", form);
    await click(button("Chegirma berish", form));
    expect(post.mock.calls[0][1]).toMatchObject({ seat: 11, percent: 12.5, teacher_share: false });
    expect(post.mock.calls[0][1]).not.toHaveProperty("amount");
    expect(form.querySelector('[role="alert"]')?.textContent).toContain("Foiz 0 dan katta");
  });

  it("cancels one with a reason", async () => {
    answers();
    post.mockResolvedValue({ data: { ...ACTIVE, state: "cancelled" } });
    await mount(<DiscountsSection accountId={5} />);
    await rowAction("Amallar: Junior G21 Math, 100,000 so'm", "Bekor qilish");
    const ask = dialog();
    await type("Nega bekor qilinmoqda?", "Endi kerak emas", ask);
    await click(button("Ha, bekor qilish", ask));
    expect(post).toHaveBeenCalledWith("/billing/discounts/3/cancel/", { reason: "Endi kerak emas" });
  });

  it("before the cutover the button is closed with the reason, and nothing can be cancelled", async () => {
    answers({ "/billing/accounts/5/": { ...ACCOUNT, payments_open: false } });
    await mount(<DiscountsSection accountId={5} />);
    expect(closedButton("Chegirma berish").textContent).toContain("bu yerda hali yozilmaydi");
    expect(hasButton("Amallar: Junior G21 Math, 100,000 so'm")).toBe(false);
  });

  it("someone without manage_expenses only reads", async () => {
    state.me = ADMIN_ME;
    answers();
    await mount(<DiscountsSection accountId={5} />);
    expect(closedButton("Chegirma berish").textContent).toContain("hisobchi va rahbar");
  });

  it("says 'Ma'lumot topilmadi' with no discounts", async () => {
    answers({ "/billing/discounts/": { rows: [] } });
    await mount(<DiscountsSection accountId={5} />);
    expect(document.querySelector("tr[data-empty-row]")?.textContent).toBe("Ma'lumot topilmadi");
  });

  it("a failed read is an error, not an empty list", async () => {
    answers({ "/billing/discounts/": refusal(500, "down") });
    await mount(<DiscountsSection accountId={5} />);
    expect(text()).toContain("chegirmalar yuklanmadi");
    expect(document.querySelector("tr[data-empty-row]")).toBeNull();
  });

  it("says so when the student has no ledger account", async () => {
    answers();
    await mount(<DiscountsSection accountId={null} />);
    expect(text()).toContain("markaz kassasida hali hisobi yo'q");
    expect(get).not.toHaveBeenCalled();
  });
});

describe("discount words", () => {
  it("writes a sum in so'm and a percent with lc-up's comma", () => {
    expect(discountValue({ amount: 100000, percent: null })).toBe("100,000 so'm");
    expect(discountValue({ amount: null, percent: 12.5 })).toBe("12,5 %");
  });

  it("reads a typed percent above 0 and at most 100", () => {
    expect(parsePercent("12,5")).toBe(12.5);
    expect(parsePercent("100")).toBe(100);
    expect(parsePercent("0")).toBeNull();
    expect(parsePercent("101")).toBeNull();
    expect(parsePercent("abc")).toBeNull();
  });
});

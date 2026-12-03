/**
 * Moliya › Bonus va jarima (lc-up's f09): the range's bonuses and fines with lc-up's three sums, each kind as a green
 * or red pill, the filters, "+ Yangi qo'shish", voiding with a reason, the closed state before the cutover, the empty
 * list and a failed read.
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
} from "../../salaries/__tests__/harness";

const get = vi.fn();
const post = vi.fn();

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), patch: vi.fn(), delete: vi.fn() },
}));

const { AdjustmentsPage } = await import("../AdjustmentsPage");

const META = {
  staff: [
    { id: 40, name: "Ali Valiyev" },
    { id: 12, name: "Dilnoza Karimova" },
  ],
  methods: [],
  sources: [],
  adjustment_kinds: [
    { value: "bonus", label: "Bonus" },
    { value: "jarima", label: "Jarima" },
  ],
  salary_staff_names: [],
  can_manage: true,
  open: true,
  me: 12,
};

const BONUS = {
  id: 5,
  day: "2026-12-03",
  amount: 200000,
  kind: "bonus",
  kind_label: "Bonus",
  staff: { id: 40, name: "Ali Valiyev" },
  reason: "Oy natijasi",
  created_by: "Dilnoza Karimova",
  created_at: "2026-12-03T10:00:00+05:00",
  voided_at: null,
  voided_by: "",
  void_reason: "",
};

const LISTING = {
  from: "2026-12-01",
  to: "2026-12-31",
  archived: false,
  count: 2,
  truncated: false,
  total: 250000,
  bonus: 200000,
  jarima: 50000,
  rows: [BONUS, { ...BONUS, id: 6, kind: "jarima", kind_label: "Jarima", amount: 50000, reason: "Kechikdi" }],
};

function answers(over: Record<string, unknown> = {}) {
  answerGets(get, { "/billing/moliya/meta/": META, "/billing/adjustments/": LISTING, ...over });
}

const lastParams = () => get.mock.calls.filter(([u]) => u === "/billing/adjustments/").at(-1)?.[1]?.params;

beforeEach(() => {
  setUp();
  get.mockReset();
  post.mockReset();
});

afterEach(tearDown);

describe("Bonus va jarima", () => {
  it("lists the range's bonuses and fines with lc-up's sums, each kind as its pill", async () => {
    answers();
    await mount(<AdjustmentsPage />);
    expect(text()).toContain("Bonus va jarimalar");
    expect(document.querySelector("[data-count]")?.textContent).toBe("2");
    expect(document.querySelector("[data-total]")?.textContent).toBe("Jami: 250,000 so'm");
    expect(text()).toContain("Bonuslar: +200,000 so'm");
    expect(text()).toContain("Jarimalar: −50,000 so'm");
    expect(text()).toContain("Sof: +150,000 so'm");
    expect([...document.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["T/R", "Xodim", "Turi", "Summa", "Sana", "Sabab", "Kiritgan", "Amallar"]);
    const [bonus, fine] = [...document.querySelectorAll("tbody tr")];
    expect(bonus.textContent).toContain("+200,000 so'm");
    expect(bonus.querySelector(".bg-ms-positive-soft")?.textContent).toBe("Bonus");
    expect(fine.textContent).toContain("−50,000 so'm");
    expect(fine.querySelector(".bg-ms-critical-soft")?.textContent).toBe("Jarima");
    expect(bonus.querySelector('a[href="/ops/staff/40"]')).not.toBeNull();
    expect(hasButton("Excelga eksport qilish")).toBe(true);
  });

  it("filters by staff, kind and archive; Tozalash puts them back", async () => {
    answers();
    await mount(<AdjustmentsPage />);
    await pick("Xodim", "Ali Valiyev");
    expect(lastParams()).toMatchObject({ staff: "40" });
    await pick("Turi", "Jarima");
    expect(lastParams()).toMatchObject({ kind: "jarima" });
    await pick("Holat", "Bekor qilinganlar");
    expect(lastParams()).toMatchObject({ archived: "1" });
    await click(button("Tozalash"));
    expect(Object.keys(lastParams()).sort()).toEqual(["from", "to"]);
  });

  it("adds one: staff, bonus or jarima, amount, day and reason", async () => {
    answers();
    post.mockResolvedValue({ data: BONUS });
    await mount(<AdjustmentsPage />);
    await click(button("Yangi qo'shish"));
    const form = dialog();
    await pick("Xodim", "Dilnoza Karimova", form);
    await click([...form.querySelectorAll('[role="radio"]')].find((r) => r.textContent === "Jarima")!);
    await type("Summa", "50000", form);
    expect(button("Saqlash", form).disabled).toBe(true);
    await type("Sabab", "Kechikdi", form);
    await click(button("Saqlash", form));
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/adjustments/");
    expect(body).toMatchObject({ staff: 12, kind: "jarima", amount: 50000, reason: "Kechikdi" });
    expect(body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof body.request_id).toBe("string");
  });

  it("voids one with a reason, and shows the server's refusal in the dialog", async () => {
    answers();
    post.mockRejectedValueOnce(refusal(400, "Bu bonus allaqachon bekor qilingan."));
    await mount(<AdjustmentsPage />);
    await rowAction("Amallar: Ali Valiyev, 3-dekabr, 2026", "Bekor qilish");
    const ask = dialog();
    await type("Nega bekor qilinmoqda?", "Xato", ask);
    await click(button("Ha, bekor qilish", ask));
    expect(post).toHaveBeenCalledWith("/billing/adjustments/5/void/", { reason: "Xato" });
    expect(ask.textContent).toContain("Bu bonus allaqachon bekor qilingan.");
  });

  it("before the cutover the add button is closed with the reason, and no row offers a void", async () => {
    answers({ "/billing/moliya/meta/": { ...META, open: false } });
    await mount(<AdjustmentsPage />);
    const add = closedButton("Yangi qo'shish");
    expect(add.textContent).toContain("bu yerda hali yozilmaydi");
    await click(add);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(hasButton("Amallar: Ali Valiyev, 3-dekabr, 2026")).toBe(false);
  });

  it("someone without manage_expenses only reads", async () => {
    answers({ "/billing/moliya/meta/": { ...META, can_manage: false } });
    await mount(<AdjustmentsPage />);
    expect(closedButton("Yangi qo'shish").textContent).toContain("hisobchi va rahbar");
  });

  it("an empty range says 'Ma'lumot topilmadi'", async () => {
    answers({ "/billing/adjustments/": { ...LISTING, count: 0, total: 0, bonus: 0, jarima: 0, rows: [] } });
    await mount(<AdjustmentsPage />);
    expect(document.querySelector("tr[data-empty-row]")?.textContent).toBe("Ma'lumot topilmadi");
    expect(text()).toContain("Sof: +0 so'm");
  });

  it("a failed read is an error, not an empty list", async () => {
    answers({ "/billing/adjustments/": refusal(500, "down") });
    await mount(<AdjustmentsPage />);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("bonus va jarimalar ro'yxati yuklanmadi");
    expect(document.querySelector("tr[data-empty-row]")).toBeNull();
  });
});

/**
 * Moliya › Ish haqi (lc-up's f06): the month's salaries with their count and total, the filters (an lc-up name no
 * account matched included), "Ish haqi qo'shish", voiding with a reason, the report, the Bonuslar tab, the closed
 * state before the cutover, the empty list and a failed read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, button, click, closedButton, control, dialog, hasButton, mount, pick, refusal, rowAction, setUp, tearDown, text, type } from "./harness";

const get = vi.fn();
const post = vi.fn();
let search = "";
const replace = vi.fn((href: string) => {
  search = href.split("?")[1] ?? "";
});

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/ops/finance/ish-haqi",
}));

const { SalariesPage } = await import("../SalariesPage");

const META = {
  staff: [
    { id: 40, name: "Ali Valiyev" },
    { id: 12, name: "Dilnoza Karimova" },
  ],
  methods: [
    { value: "Naqd pul", label: "Naqd pul", key: "cash" },
    { value: "Plastik karta", label: "Plastik karta", key: "card" },
  ],
  sources: [
    { value: "kassa", label: "Kassa" },
    { value: "hisob", label: "Hisob" },
  ],
  adjustment_kinds: [
    { value: "bonus", label: "Bonus" },
    { value: "jarima", label: "Jarima" },
  ],
  salary_staff_names: ["Imported Name"],
  can_manage: true,
  open: true,
  me: 12,
};

const ROW = {
  id: 31,
  day: "2026-12-05",
  amount: 6000000,
  method: "Naqd pul",
  source: "kassa",
  source_label: "Kassa",
  staff: { id: 40, name: "Ali Valiyev" },
  note: "Noyabr",
  created_by: "Dilnoza Karimova",
  created_at: "2026-12-05T10:00:00+05:00",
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
  total: 8000000,
  by_method: [],
  rows: [ROW, { ...ROW, id: 32, amount: 2000000, method: "Plastik karta", source: "hisob", source_label: "Hisob", staff: { id: null, name: "Imported Name" }, note: "" }],
};

const EMPTY = { ...LISTING, count: 0, total: 0, rows: [] };

const REPORT = {
  month: "2026-12",
  rows: [
    { staff: { id: 40, name: "Ali Valiyev" }, paid: 6000000, payments: 1, bonus: 200000, jarima: 50000 },
    { staff: { id: null, name: "Imported Name" }, paid: 2000000, payments: 1, bonus: 0, jarima: 0 },
  ],
  total: { paid: 8000000, bonus: 200000, jarima: 50000 },
};

function answers(over: Record<string, unknown> = {}) {
  answerGets(get, {
    "/billing/moliya/meta/": META,
    "/billing/salaries/": LISTING,
    "/billing/salaries/report/": REPORT,
    "/billing/adjustments/": { ...EMPTY, bonus: 0, jarima: 0 },
    ...over,
  });
}

const lastParams = (url: string) => get.mock.calls.filter(([u]) => u === url).at(-1)?.[1]?.params;

beforeEach(() => {
  setUp();
  search = "";
  get.mockReset();
  post.mockReset();
  replace.mockClear();
});

afterEach(tearDown);

describe("Ish haqi", () => {
  it("lists the month's salaries in lc-up's columns, with the count, the total and the export", async () => {
    answers();
    await mount(<SalariesPage />);
    expect([...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(["Ish haqi", "Bonuslar", "O'qituvchi ulushi", "O'qituvchi LTV"]);
    expect(text()).toContain("Ish haqi ro'yhati");
    expect(document.querySelector("[data-count]")?.textContent).toBe("2");
    expect(document.querySelector("[data-total]")?.textContent).toBe("Jami: 8,000,000 so'm");
    expect([...document.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
      "T/R",
      "Xodim",
      "Sana",
      "Narx",
      "To'lov usuli",
      "Qayerdan olinganligi",
      "Yaratgan foydalanuvchi",
      "Izoh",
      "Amallar",
    ]);
    const first = document.querySelectorAll("tbody tr")[0];
    expect(first.textContent).toContain("5-dekabr, 2026");
    expect(first.textContent).toContain("6,000,000 so'm");
    // A matched staff account is a link; an lc-up name with no account is plain words.
    expect(first.querySelector('a[href="/ops/staff/40"]')?.textContent).toBe("Ali Valiyev");
    expect(document.querySelectorAll("tbody tr")[1].querySelector("a")).toBeNull();
    expect(document.querySelectorAll("tbody tr")[1].textContent).toContain("Hisob");
    expect(hasButton("Excelga eksport qilish")).toBe(true);
    expect(lastParams("/billing/salaries/")).toMatchObject({ from: expect.any(String), to: expect.any(String) });
  });

  it("filters by staff, an unmatched lc-up name, method and who entered it, and Tozalash puts them back", async () => {
    answers();
    await mount(<SalariesPage />);
    await pick("Xodim", "Ali Valiyev");
    expect(lastParams("/billing/salaries/")).toMatchObject({ staff: "40" });
    await pick("Xodim", "Imported Name");
    expect(lastParams("/billing/salaries/")).toMatchObject({ staff_name: "Imported Name" });
    expect(lastParams("/billing/salaries/")).not.toHaveProperty("staff");
    await pick("Maosh turi", "Plastik karta");
    expect(lastParams("/billing/salaries/")).toMatchObject({ method: "Plastik karta" });
    await pick("Yaratgan xodim", "Dilnoza Karimova");
    expect(lastParams("/billing/salaries/")).toMatchObject({ created_by: "12" });
    await pick("Holat", "Bekor qilinganlar");
    expect(lastParams("/billing/salaries/")).toMatchObject({ archived: "1" });
    await click(button("Tozalash"));
    const params = lastParams("/billing/salaries/");
    expect(Object.keys(params).sort()).toEqual(["from", "to"]);
  });

  it("adds a salary: staff, amount, method, source and day, with one request id", async () => {
    answers();
    post.mockResolvedValue({ data: ROW });
    await mount(<SalariesPage />);
    await click(button("Ish haqi qo'shish"));
    const form = dialog();
    expect(form.textContent).toContain("Ish haqi qo'shish");
    expect(button("Saqlash", form).disabled).toBe(true);
    await pick("Xodim", "Ali Valiyev", form);
    await type("Summa", "6 000 000", form);
    await click([...form.querySelectorAll('[role="radio"]')].find((r) => r.textContent === "Hisob")!);
    await type("Izoh", "Dekabr", form);
    await click(button("Saqlash", form));
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/salaries/");
    expect(body).toMatchObject({ staff: 40, amount: 6000000, method: "Naqd pul", source: "hisob", note: "Dekabr" });
    expect(body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.request_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("shows the server's refusal in the form", async () => {
    answers();
    post.mockRejectedValue(refusal(400, "Bu sana hali kelmagan."));
    await mount(<SalariesPage />);
    await click(button("Ish haqi qo'shish"));
    const form = dialog();
    await pick("Xodim", "Ali Valiyev", form);
    await type("Summa", "100", form);
    await click(button("Saqlash", form));
    expect(form.querySelector('[role="alert"]')?.textContent).toBe("Bu sana hali kelmagan.");
  });

  it("voids one from its row's menu, asking why", async () => {
    answers();
    post.mockResolvedValue({ data: { ...ROW, voided_at: "2026-12-06T09:00:00+05:00" } });
    await mount(<SalariesPage />);
    await rowAction("Amallar: Ali Valiyev, 5-dekabr, 2026", "Bekor qilish");
    const ask = dialog();
    expect(ask.textContent).toContain("Ali Valiyevning ish haqi bekor qilinsinmi?");
    await type("Nega bekor qilinmoqda?", "Ikki marta kiritilgan", ask);
    await click(button("Ha, bekor qilish", ask));
    expect(post).toHaveBeenCalledWith("/billing/salaries/31/void/", { reason: "Ikki marta kiritilgan" });
  });

  it("before the cutover the add button stays, closed, and says why; rows cannot be voided", async () => {
    answers({ "/billing/moliya/meta/": { ...META, open: false } });
    await mount(<SalariesPage />);
    const add = closedButton("Ish haqi qo'shish");
    expect(add.textContent).toContain("lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi");
    await click(add);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(hasButton("Amallar: Ali Valiyev, 5-dekabr, 2026")).toBe(false);
  });

  it("says lc-up's 'Ma'lumot topilmadi' for an empty month, and the total is zero", async () => {
    answers({ "/billing/salaries/": EMPTY });
    await mount(<SalariesPage />);
    expect(document.querySelector("tr[data-empty-row]")?.textContent).toBe("Ma'lumot topilmadi");
    expect(document.querySelector("[data-total]")?.textContent).toBe("Jami: 0 so'm");
    expect(button("Excelga eksport qilish").disabled).toBe(true);
  });

  it("a failed read is an error with a retry, never an empty list", async () => {
    answers({ "/billing/salaries/": refusal(500, "down") });
    await mount(<SalariesPage />);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("ish haqi ro'yxati yuklanmadi");
    expect(document.querySelector("tr[data-empty-row]")).toBeNull();
  });

  it("the report shows the month per staff member: paid, bonus, jarima, and the totals", async () => {
    answers();
    await mount(<SalariesPage />);
    await click(button("Ish haqi hisoboti"));
    const report = dialog();
    expect([...report.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["T/R", "Xodim", "To'langan", "Bonus", "Jarima"]);
    expect(report.querySelectorAll("tbody tr")[0].textContent).toContain("6,000,000 so'm");
    expect(report.querySelector("tfoot")?.textContent).toContain("8,000,000 so'm");
    expect(lastParams("/billing/salaries/report/")).toMatchObject({ month: expect.stringMatching(/^\d{4}-\d{2}$/) });
    await click(button("Oldingi oy", report));
    expect(get.mock.calls.filter(([u]) => u === "/billing/salaries/report/").length).toBe(2);
  });

  it("the Bonuslar tab lists the bonuses only", async () => {
    search = "tab=bonuses";
    answers();
    await mount(<SalariesPage />);
    expect(text()).toContain("Bonuslar");
    expect(lastParams("/billing/adjustments/")).toMatchObject({ kind: "bonus" });
    expect(hasButton("Bonus qo'shish")).toBe(true);
  });

  it("reads the staff picker from the Moliya meta", async () => {
    answers();
    await mount(<SalariesPage />);
    await click(control("Xodim"));
    const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options[0]).toContain("Ali Valiyev");
    expect(options.at(-1)).toContain("Imported Name");
  });
});

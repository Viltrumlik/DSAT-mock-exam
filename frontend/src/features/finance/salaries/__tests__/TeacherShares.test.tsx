/**
 * Moliya › Ish haqi › O'qituvchi ulushi (owner 2026-12-09): each teacher's base, percent, share, bonus, jarima and
 * "Jami" for the month, a row opening to its groups, and a teacher's own percent set from a month on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, button, click, dialog, hasButton, mount, setUp, tearDown, text, type } from "./harness";

const get = vi.fn();
const post = vi.fn();

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), patch: vi.fn(), delete: vi.fn() },
}));

const { TeacherShares } = await import("../TeacherShares");

const ALI = {
  teacher: { id: 40, name: "Ali Valiyev" },
  groups: [
    { id: 7, name: "Math G1", students: 2, charged: 1_000_000, discount: -100_000, base: 900_000 },
    { id: 8, name: "Math G2", students: 1, charged: 500_000, discount: 0, base: 500_000 },
  ],
  students: 3,
  charged: 1_500_000,
  discount: -100_000,
  base: 1_400_000,
  percent: "40",
  percent_since: "2026-12",
  custom: true,
  share: 560_000,
  bonus: 100_000,
  jarima: 30_000,
  total: 630_000,
  ltv: 87.5,
};
const NONE = {
  teacher: { id: null, name: "O'qituvchisiz guruhlar" },
  groups: [{ id: 9, name: "Old G", students: 1, charged: 300_000, discount: 0, base: 300_000 }],
  students: 1, charged: 300_000, discount: 0, base: 300_000, percent: null, percent_since: null, custom: false,
  share: 0, bonus: 0, jarima: 0, total: 0,
};
const REPORT = {
  month: "2026-12",
  default_percent: "35",
  ledger_is_ours: false,
  rows: [ALI, NONE],
  total: { charged: 1_800_000, base: 1_700_000, share: 560_000, bonus: 100_000, jarima: 30_000, total: 630_000 },
};
const META = { staff: [], methods: [], sources: [], adjustment_kinds: [], salary_staff_names: [], can_manage: true, open: false, me: 1 };

beforeEach(() => {
  setUp();
  get.mockReset();
  post.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T10:00:00+05:00"));
});
afterEach(() => {
  vi.useRealTimers();
  tearDown();
});

describe("TeacherShares", () => {
  it("lists each teacher's base, percent, share and what to pay, and opens a row to its groups", async () => {
    answerGets(get, { "/billing/teacher-pay/": REPORT, "/billing/moliya/meta/": META });
    await mount(<TeacherShares />);
    expect(get).toHaveBeenCalledWith("/billing/teacher-pay/", { params: { month: "2026-12" } });
    const row = document.querySelector('tr[data-teacher="40"]')!;
    const cells = [...row.querySelectorAll("td")].map((td) => td.textContent?.trim());
    expect(cells[1]).toContain("Ali Valiyev");
    expect(cells.slice(2)).toEqual([
      "3", "1,500,000 so'm", "−100,000 so'm", "1,400,000 so'm", "40%", "560,000 so'm", "100,000 so'm", "30,000 so'm", "630,000 so'm", "87.5%",
    ]);
    expect(document.querySelector('tr[data-teacher="none"]')?.textContent).toContain("O'qituvchisiz guruhlar");
    expect(document.querySelector("tr[data-group]")).toBeNull();
    await click(button("Ali Valiyev: guruhlar"));
    expect([...document.querySelectorAll("tr[data-group]")].map((r) => r.querySelectorAll("td")[1].textContent)).toEqual(["Math G1", "Math G2"]);
    expect(text()).toContain("standart foiz 35%");
  });

  it("sets a teacher's percent from the month shown on", async () => {
    answerGets(get, { "/billing/teacher-pay/": REPORT, "/billing/moliya/meta/": META });
    post.mockResolvedValue({ data: { teacher: 40, percent: "30", since: "2026-12" } });
    await mount(<TeacherShares />);
    expect(hasButton("O'qituvchisiz guruhlar: foizni o'zgartirish")).toBe(false);
    await click(button("Ali Valiyev: foizni o'zgartirish"));
    await type("Foiz", "30", dialog());
    await click(button("Saqlash", dialog()));
    expect(post).toHaveBeenCalledWith("/billing/teacher-pay/rates/", { teacher: 40, percent: "30", since: "2026-12" });
  });

  it("offers no percent change to someone who may only read money", async () => {
    answerGets(get, { "/billing/teacher-pay/": REPORT, "/billing/moliya/meta/": { ...META, can_manage: false } });
    await mount(<TeacherShares />);
    expect(hasButton("Ali Valiyev: foizni o'zgartirish")).toBe(false);
  });
});

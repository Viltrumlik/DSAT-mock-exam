/** /ops/finance/qarzdorlar: the old Debtors tab on its own page, under lc-up's title and count. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, mount, refusal, setUp, tearDown, text } from "../salaries/__tests__/harness";

const state = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));
const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a: unknown[]) => get(...a), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const { ADMIN_ME } = await import("@/features/ops/testing/me");
const { default: QarzdorlarPage } = await import("@/app/(ops)/ops/finance/qarzdorlar/page");

const ROW = {
  link_id: 1,
  lcup_student_id: 101,
  name: "Aziz Tursunov",
  user: { id: 9, name: "Aziz Tursunov", username: "aziz", section: "students" },
  phone: "",
  groups: [],
  teachers: [],
  in_group: false,
  debt: 600000,
  last_payment_on: null,
  frozen: false,
  exempt: false,
  account_id: 9,
  note: "Ertaga keladi",
};

beforeEach(() => {
  setUp();
  state.me = ADMIN_ME;
  get.mockReset();
});
afterEach(tearDown);

describe("Qarzdorlar page", () => {
  it("is lc-up's 'Qarzdorlar ro'yhati' with the count, the list and its notes", async () => {
    answerGets(get, { "/lcup/finance/debtors/": [ROW, { ...ROW, link_id: 2, lcup_student_id: 102, name: "Malika", debt: 100, note: "" }] });
    await mount(<QarzdorlarPage />);
    expect(text()).toContain("Qarzdorlar ro'yhati");
    expect(document.querySelector("[data-count]")?.textContent).toBe("2");
    expect(text()).toContain("Ertaga keladi");
    expect(text()).toContain("Ro'yxatga SMS yuborish");
  });

  it("a failed read is an error, with no count", async () => {
    answerGets(get, { "/lcup/finance/debtors/": refusal(500, "down") });
    await mount(<QarzdorlarPage />);
    expect(text()).toContain("qarzdorlar ro'yxati yuklanmadi");
    expect(document.querySelector("[data-count]")).toBeNull();
  });
});

/**
 * Where the office lists reach the desk's forms: the payment methods switched off leave the take-payment sheet, the
 * leave-group dialog offers the leaving reasons and sends the one chosen, a refund offers its reasons, a discount type
 * fills the Chegirma dialog, and the student card shows and changes the student's tags.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, button, click, dialog, mount, pick, setUp, tearDown, text } from "@/features/finance/salaries/__tests__/harness";

const state = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));

vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push: vi.fn() }) }));

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();
vi.mock("@/lib/api", () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    put: (...a: unknown[]) => put(...a),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const { OWNER_ME, ACCOUNTANT_ME } = await import("@/features/ops/testing/me");
const { offered, pickedMethod } = await import("../methods");
const { TakePaymentSheet } = await import("@/features/ops/people/TakePaymentSheet");
const { SeatActionDialog } = await import("@/features/ops/classrooms/sections/SeatDialogs");
const { DiscountsSection } = await import("@/features/ops/people/sections/DiscountsSection");
const { StudentTags } = await import("../StudentTags");

const OPTIONS = {
  rooms: [{ id: 1, name: "301", capacity: 16 }],
  reasons: { chiqish: ["Ko'chib ketdi", "Narx qimmat"], kelmaslik: [], qaytarish: ["Kurs yoqmadi"], chegirma: ["Aka-uka"] },
  discount_types: [
    { id: 4, name: "Oilaviy", amount: null, percent: "15", teacher_share: true, archived: false, created_at: null },
  ],
  tags: [
    { id: 1, name: "VIP", color: "#112233", archived: false },
    { id: 2, name: "Kechikadi", color: "#aa0000", archived: false },
  ],
  active_methods: ["Naqd pul", "Plastik karta"],
};

const ACCOUNT = {
  id: 5,
  name: "Tursunov Aziz",
  phone: "",
  balance: -250000,
  seats: [{ id: 11, group_name: "Junior G21 Math", state: "active", price: 500000, personal_price: null, price_changes: [] }],
  rows: [],
  payments_open: true,
};

beforeEach(() => {
  setUp();
  state.me = OWNER_ME;
  get.mockReset();
  post.mockReset();
  put.mockReset();
});

afterEach(tearDown);

describe("offered methods", () => {
  const ALL = [{ value: "Naqd pul" }, { value: "Plastik karta" }, { value: "Bank hisobi" }];

  it("leaves out the methods switched off, and offers all while the setting is unknown", () => {
    expect(offered(ALL, ["Naqd pul"]).map((m) => m.value)).toEqual(["Naqd pul"]);
    expect(offered(ALL, undefined)).toHaveLength(3);
    expect(offered(ALL, [])).toHaveLength(3);
    // A form whose own list shares nothing with the setting is never left empty.
    expect(offered(ALL, ["Crypto"])).toHaveLength(3);
  });

  it("keeps the method picked while it is offered, else the first offered", () => {
    const methods = offered(ALL, ["Plastik karta", "Bank hisobi"]);
    expect(pickedMethod("Naqd pul", methods)).toBe("Plastik karta");
    expect(pickedMethod("Bank hisobi", methods)).toBe("Bank hisobi");
    expect(pickedMethod(null, [])).toBe("");
  });
});

describe("take payment", () => {
  it("offers only the methods that are on", async () => {
    answerGets(get, { "/billing/accounts/5/": ACCOUNT, "/office/options/": OPTIONS });
    await mount(<TakePaymentSheet open onClose={() => {}} accountId={5} name="Aziz" />);
    const methods = [...document.querySelectorAll('[role="radiogroup"][aria-label="To\'lov usuli"] [role="radio"]')].map((r) => r.textContent);
    expect(methods).toEqual(["Naqd pul", "Plastik karta"]);
  });

  it("a refund offers the refund reasons, and a chip fills the note", async () => {
    answerGets(get, { "/billing/accounts/5/": ACCOUNT, "/office/options/": OPTIONS });
    await mount(<TakePaymentSheet open onClose={() => {}} accountId={5} name="Aziz" kind="refund" />);
    await click(button("Kurs yoqmadi"));
    const note = [...document.querySelectorAll<HTMLInputElement>("input[list]")].at(-1)!;
    expect(note.value).toBe("Kurs yoqmadi");
    expect(document.getElementById(note.getAttribute("list")!)?.querySelectorAll("option")).toHaveLength(1);
  });
});

describe("leave a group", () => {
  it("offers the leaving reasons and sends the one picked with the date", async () => {
    answerGets(get, { "/office/options/": OPTIONS });
    post.mockResolvedValue({ data: {} });
    const done = vi.fn();
    await mount(<SeatActionDialog roomId={9} student={{ id: 3, name: "Ali" }} action="leave" onClose={() => {}} onDone={done} />);
    expect(text()).toContain("Sabab (ixtiyoriy)");
    await click(button("Narx qimmat"));
    await click(button("Guruhdan chiqarish"));
    const [url, body] = post.mock.calls[0];
    expect(url).toContain("/3/leave/");
    expect(body).toMatchObject({ reason: "Narx qimmat" });
    expect(typeof body.date).toBe("string");
    expect(done).toHaveBeenCalled();
  });

  it("without a reason sends the date alone; other steps never ask", async () => {
    answerGets(get, { "/office/options/": OPTIONS });
    post.mockResolvedValue({ data: {} });
    await mount(<SeatActionDialog roomId={9} student={{ id: 3, name: "Ali" }} action="leave" onClose={() => {}} onDone={() => {}} />);
    await click(button("Guruhdan chiqarish"));
    expect(post.mock.calls[0][1]).not.toHaveProperty("reason");
  });

  it("freezing does not ask for a reason", async () => {
    answerGets(get, { "/office/options/": OPTIONS });
    await mount(<SeatActionDialog roomId={9} student={{ id: 3, name: "Ali" }} action="freeze" onClose={() => {}} onDone={() => {}} />);
    expect(text()).not.toContain("Sabab (ixtiyoriy)");
  });
});

describe("Chegirma berish", () => {
  it("a discount type fills the value, the teacher share and the reason", async () => {
    answerGets(get, { "/billing/accounts/5/": ACCOUNT, "/billing/discounts/": { rows: [] }, "/office/options/": OPTIONS });
    post.mockResolvedValue({ data: {} });
    await mount(<DiscountsSection accountId={5} />);
    await click(button("Chegirma berish"));
    const form = dialog();
    await pick("Chegirma turi", "Oilaviy", form);
    expect((form.querySelector('[aria-label="Chegirma foizi"]') as HTMLInputElement).value).toBe("15");
    expect((form.querySelector("textarea") as HTMLTextAreaElement).value).toBe("Oilaviy");
    await click(button("Chegirma berish", form));
    expect(post.mock.calls[0][1]).toMatchObject({ seat: 11, percent: 15, teacher_share: true, reason: "Oilaviy" });
  });

  it("the discount reasons are offered under the reason", async () => {
    answerGets(get, { "/billing/accounts/5/": ACCOUNT, "/billing/discounts/": { rows: [] }, "/office/options/": OPTIONS });
    await mount(<DiscountsSection accountId={5} />);
    await click(button("Chegirma berish"));
    const form = dialog();
    await click(button("Aka-uka", form));
    expect((form.querySelector("textarea") as HTMLTextAreaElement).value).toBe("Aka-uka");
  });
});

describe("student tags", () => {
  it("shows the student's tags and changes them with edit_people", async () => {
    answerGets(get, { "/office/students/7/tags/": { student: 7, tags: [OPTIONS.tags[0]] }, "/office/options/": OPTIONS });
    put.mockResolvedValue({ data: { student: 7, tags: [OPTIONS.tags[1]] } });
    await mount(<StudentTags studentId={7} />);
    expect(text()).toContain("#VIP");
    await click(button("Teglarni o'zgartirish"));
    const form = dialog();
    const boxes = [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    await click(boxes[0]);
    await click(boxes[1]);
    await click(button("Saqlash", form));
    expect(put).toHaveBeenCalledWith("/office/students/7/tags/", { tags: [2] });
  });

  it("someone without edit_people only sees them", async () => {
    state.me = ACCOUNTANT_ME;
    answerGets(get, { "/office/students/7/tags/": { student: 7, tags: [] } });
    await mount(<StudentTags studentId={7} />);
    expect(text()).toContain("Teg yo'q");
    expect(document.querySelector('[aria-label="Teglarni o\'zgartirish"]')).toBeNull();
  });
});

/**
 * Sozlamalar's office lists (part 5 of leaving lc-up): each list in lc-up's columns, its add form and what it sends,
 * the archive, the read-only view without `manage_staff`, a failed read; the payment-type switch keeping one method on;
 * holidays as ranges, added and taken off through the lesson-change mechanism; reasons per tab.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerGets,
  button,
  click,
  dialog,
  hasButton,
  mount,
  pick,
  refusal,
  setUp,
  tearDown,
  text,
  type,
} from "@/features/finance/salaries/__tests__/harness";

const state = vi.hoisted(() => ({ me: null as unknown, search: "" }));
vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/ops/settings/sabablar",
  useSearchParams: () => new URLSearchParams(state.search),
}));

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
vi.mock("@/lib/api", () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    patch: (...a: unknown[]) => patch(...a),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

const { ADMIN_ME, OWNER_ME } = await import("@/features/ops/testing/me");
const { RoomsPage } = await import("../RoomsPage");
const { PaymentTypesPage } = await import("../PaymentTypesPage");
const { HolidaysPage } = await import("../HolidaysPage");
const { ReasonsPage } = await import("../ReasonsPage");
const { TagsPage } = await import("../TagsPage");
const { DiscountTypesPage, typePercent } = await import("../DiscountTypesPage");

const heads = () => [...document.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
const rows = () => [...document.querySelectorAll("tbody tr")];

beforeEach(() => {
  setUp();
  state.me = OWNER_ME;
  state.search = "";
  get.mockReset();
  post.mockReset();
  patch.mockReset();
  replace.mockReset();
});

afterEach(tearDown);

describe("Xonalar", () => {
  const ROOMS = {
    rows: [
      {
        id: 1,
        name: "305",
        capacity: 16,
        branch: null,
        archived: false,
        groups: [
          { id: 7, name: "Senior G6", days: "ODD", time: "16:00-18:00", teacher: "Muhammadumar" },
          { id: 8, name: "Middle G24", days: "EVEN", time: "14:00-16:00", teacher: "Sindor" },
        ],
      },
      { id: 2, name: "Eski", capacity: null, branch: null, archived: true, groups: [] },
    ],
    branches: [{ id: 4, name: "Chilonzor" }],
  };

  it("lists the rooms in lc-up's columns: the name with its capacity, the groups and their times", async () => {
    answerGets(get, { "/office/rooms/": ROOMS });
    await mount(<RoomsPage />);
    expect(heads()).toEqual(["T/R", "Nomi", "Guruhlar", "Vaqt", "Harakatlar"]);
    const [first, archived] = rows();
    expect(first.textContent).toContain("305[16]");
    expect(first.textContent).toContain("1) Senior G6 | Muhammadumar");
    expect(first.textContent).toContain("2) 14:00-16:00 · Juft kunlar");
    expect(archived.textContent).toContain("Arxivlangan");
    expect(hasButton("Arxivdan chiqarish: Eski")).toBe(true);
    expect(hasButton("Tahrirlash: Eski")).toBe(false);
  });

  it("adds a room with its capacity and branch", async () => {
    answerGets(get, { "/office/rooms/": ROOMS });
    post.mockResolvedValue({ data: ROOMS.rows[0] });
    await mount(<RoomsPage />);
    await click(button("Xona qo'shish"));
    await type("Nomi", " 301 ");
    await type("Sig'imi", "14");
    await pick("Filial", "Chilonzor");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/office/rooms/", { name: "301", capacity: 14, branch: 4 });
  });

  it("archives a room instead of deleting it", async () => {
    answerGets(get, { "/office/rooms/": ROOMS });
    patch.mockResolvedValue({ data: { ...ROOMS.rows[0], archived: true } });
    await mount(<RoomsPage />);
    await click(button("Arxivlash: 305"));
    expect(patch).toHaveBeenCalledWith("/office/rooms/1/", { archived: true });
  });

  it("is read only without manage_staff", async () => {
    state.me = ADMIN_ME;
    answerGets(get, { "/office/rooms/": ROOMS });
    await mount(<RoomsPage />);
    expect(hasButton("Xona qo'shish")).toBe(false);
    expect(hasButton("Arxivlash: 305")).toBe(false);
    expect(heads()).toEqual(["T/R", "Nomi", "Guruhlar", "Vaqt"]);
  });

  it("a failed read is an error, never an empty list", async () => {
    answerGets(get, { "/office/rooms/": refusal(500, "Server xatosi") });
    await mount(<RoomsPage />);
    expect(text()).toContain("Xatolik yuz berdi: xonalar yuklanmadi.");
    expect(text()).not.toContain("Ma'lumot topilmadi");
  });

  it("an empty list says lc-up's words", async () => {
    answerGets(get, { "/office/rooms/": { rows: [], branches: [] } });
    await mount(<RoomsPage />);
    expect(document.querySelector("[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
  });
});

describe("To'lov turlari", () => {
  const listing = (bank = true, card = true, cash = true) => ({
    rows: [
      { method: "Bank hisobi", key: "bank", label: "Bank hisobi", system: true, active: bank },
      { method: "Plastik karta", key: "card", label: "Plastik karta", system: true, active: card },
      { method: "Naqd pul", key: "cash", label: "Naqd pul", system: true, active: cash },
    ],
    active_methods: [],
  });

  it("shows the three as Tizim with lc-up's switch, and switches one off", async () => {
    answerGets(get, { "/office/payment-types/": listing() });
    patch.mockResolvedValue({ data: listing(false) });
    await mount(<PaymentTypesPage />);
    expect(heads()).toEqual(["T/R", "Nomi", "Turi", "Holati"]);
    expect(rows().map((r) => r.textContent?.includes("Tizim"))).toEqual([true, true, true]);
    expect(hasButton("To'lov turi qo'shish")).toBe(false);
    const toggles = [...document.querySelectorAll<HTMLElement>('[role="switch"], input[type="checkbox"]')];
    expect(toggles).toHaveLength(3);
    await click(toggles[0]);
    expect(patch).toHaveBeenCalledWith("/office/payment-types/bank/", { active: false });
  });

  it("the last method on cannot be switched off", async () => {
    answerGets(get, { "/office/payment-types/": listing(false, false, true) });
    await mount(<PaymentTypesPage />);
    expect(text()).toContain("Kamida bitta to'lov turi yoqilgan bo'lishi kerak");
    const toggles = [...document.querySelectorAll<HTMLElement>('[role="switch"], input[type="checkbox"]')];
    await click(toggles[2]);
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("Bayram kunlari", () => {
  const HOLIDAYS = {
    rows: [
      { name: "Navro'z", from: "2027-03-21", to: "2027-03-23", days: 3, ids: [5, 6, 7], created_by: "Owner", created_at: null, past: false },
      { name: "Konstitutsiya kuni", from: "2026-12-08", to: "2026-12-08", days: 1, ids: [9], created_by: "Owner", created_at: null, past: false },
    ],
    window: { days_back: 31, days_ahead: 60 },
  };

  it("lists consecutive days as one holiday, with its days and what it does to balances", async () => {
    answerGets(get, { "/office/holidays/": HOLIDAYS });
    await mount(<HolidaysPage />);
    expect(heads()).toEqual(["T/R", "Nomi", "Sana", "Kunlar", "Balansga ta'sir", "Kim qo'shgan", "Harakatlar"]);
    const [navroz, one] = rows();
    expect(navroz.textContent).toContain("21-mart, 2027 – 23-mart, 2027");
    expect(navroz.textContent).toContain("3 ta kun");
    expect(one.textContent).toContain("8-dekabr, 2026");
    expect(text()).toContain("bayram kuni hamma guruhlarda dars bo'lmaydi");
    expect(text()).toContain("31 kun oldingacha va 60 kun keyingacha");
  });

  it("taking a holiday off undoes all its days, after asking", async () => {
    answerGets(get, { "/office/holidays/": HOLIDAYS });
    post.mockResolvedValue({ data: { days: 3 } });
    await mount(<HolidaysPage />);
    await click(button("Bayramni olib tashlash: Navro'z"));
    expect(dialog().textContent).toContain("Navro'z olib tashlansinmi?");
    await click(button("Ha, olib tashlash", dialog()));
    expect(post).toHaveBeenCalledWith("/office/holidays/undo/", { ids: [5, 6, 7] });
  });

  it("an admin without manage_staff only reads", async () => {
    state.me = ADMIN_ME;
    answerGets(get, { "/office/holidays/": HOLIDAYS });
    await mount(<HolidaysPage />);
    expect(hasButton("Bayram kuni qo'shish")).toBe(false);
    expect(hasButton("Bayramni olib tashlash: Navro'z")).toBe(false);
  });

  it("the add form needs a name and a day before it saves", async () => {
    answerGets(get, { "/office/holidays/": HOLIDAYS });
    await mount(<HolidaysPage />);
    await click(button("Bayram kuni qo'shish"));
    await type("Nomi", "Navro'z");
    expect(button("Saqlash").disabled).toBe(true);
  });
});

describe("Sabablar", () => {
  const REASONS = {
    rows: [
      { id: 1, kind: "chiqish", text: "Ko'chib ketdi", teacher_fault: false, archived: false, created_at: null },
      { id: 2, kind: "chegirma", text: "Aka-uka", teacher_fault: true, archived: false, created_at: null },
    ],
    kinds: [],
  };

  it("one tab per step; the open tab's reasons only, and a new one is added under it", async () => {
    answerGets(get, { "/office/reasons/": REASONS });
    post.mockResolvedValue({ data: REASONS.rows[0] });
    await mount(<ReasonsPage />);
    expect([...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual([
      "Guruhdan chiqishda",
      "Darsga kelmaganda",
      "Pul qaytarilganda",
      "Chegirma berilganda",
    ]);
    expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining("Ko'chib ketdi")]);
    await click(button("Sabab qo'shish"));
    await type("Sabab", "Narx qimmat");
    await click(button("Saqlash"));
    // A leave reason counts against the teacher's LTV unless the tick is taken off.
    expect(post).toHaveBeenCalledWith("/office/reasons/", { kind: "chiqish", text: "Narx qimmat", teacher_fault: true });
  });

  it("a leave reason says whether it is the teacher's doing, and the tick can be taken off", async () => {
    answerGets(get, { "/office/reasons/": REASONS });
    post.mockResolvedValue({ data: REASONS.rows[0] });
    await mount(<ReasonsPage />);
    expect(document.querySelector('[data-testid="teacher-fault"]')?.textContent).toBe("Yo'q");
    await click(button("Sabab qo'shish"));
    await type("Sabab", "Ustozni yoqtirmadi");
    await click(document.querySelector<HTMLInputElement>('input[aria-label="Ustozga oid"]')!);
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/office/reasons/", { kind: "chiqish", text: "Ustozni yoqtirmadi", teacher_fault: false });
  });

  it("opens the tab the address names", async () => {
    state.search = "tab=chegirma";
    answerGets(get, { "/office/reasons/": REASONS });
    await mount(<ReasonsPage />);
    expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining("Aka-uka")]);
  });
});

describe("Teglar", () => {
  const TAGS = { rows: [{ id: 3, name: "Middle Math", color: "#dd8508", archived: false, students: 4, created_at: null }] };

  it("lists the tags with their colour and how many students carry each, and adds one", async () => {
    answerGets(get, { "/office/tags/": TAGS });
    post.mockResolvedValue({ data: TAGS.rows[0] });
    await mount(<TagsPage />);
    expect(heads()).toEqual(["T/R", "Nomi", "Rang", "Talabalar", "Harakatlar"]);
    expect(rows()[0].textContent).toContain("#Middle Math");
    expect(rows()[0].textContent).toContain("#dd8508");
    expect(rows()[0].textContent).toContain("4 ta talaba");
    await click(button("Teg qo'shish"));
    await type("Nomi", "#Telefonni olmadi");
    await type("Rang kodi", "#B00035");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/office/tags/", { name: "Telefonni olmadi", color: "#b00035" });
  });

  it("a colour that is not #rrggbb is not saved", async () => {
    answerGets(get, { "/office/tags/": TAGS });
    await mount(<TagsPage />);
    await click(button("Teg qo'shish"));
    await type("Nomi", "VIP");
    await type("Rang kodi", "qizil");
    expect(button("Saqlash").disabled).toBe(true);
  });
});

describe("Chegirma turlari", () => {
  it("takes a percent with at most two decimals, as the API keeps it", () => {
    expect(typePercent("12,5")).toBe(12.5);
    expect(typePercent("12.34")).toBe(12.34);
    expect(typePercent("12,340")).toBe(12.34);
    expect(typePercent("12,345")).toBeNull();
    expect(typePercent("0")).toBeNull();
    expect(typePercent("101")).toBeNull();
  });

  const TYPES = {
    rows: [
      { id: 1, name: "Aka-uka", amount: null, percent: "12.5", teacher_share: false, archived: false, created_at: "2026-12-01T10:00:00+05:00" },
      { id: 2, name: "Grant", amount: 100000, percent: null, teacher_share: true, archived: false, created_at: "2026-12-02T10:00:00+05:00" },
    ],
  };

  it("lists lc-up's columns: the sum or percent, the teacher share, the date", async () => {
    answerGets(get, { "/office/discount-types/": TYPES });
    await mount(<DiscountTypesPage />);
    expect(heads()).toEqual(["T/R", "Nomi", "Summa", "Chegirma o'qituvchi ulushiga ta'sir qiladimi?", "Sana", "Harakatlar"]);
    const [pct, sum] = rows();
    expect(pct.textContent).toContain("12,5 %");
    expect(pct.textContent).toContain("Yo'q");
    expect(sum.textContent).toContain("100,000 so'm");
    expect(sum.textContent).toContain("Ha");
    expect(sum.textContent).toContain("2-dekabr, 2026");
  });

  it("adds a percent type", async () => {
    answerGets(get, { "/office/discount-types/": TYPES });
    post.mockResolvedValue({ data: TYPES.rows[0] });
    await mount(<DiscountTypesPage />);
    await click(button("Qo'shish"));
    await type("Nomi", "Oilaviy");
    await click(button("Foiz"));
    await type("Chegirma foizi", "15");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/office/discount-types/", { name: "Oilaviy", amount: null, percent: "15", teacher_share: false });
  });

  it("edits a type with its value filled in", async () => {
    answerGets(get, { "/office/discount-types/": TYPES });
    patch.mockResolvedValue({ data: TYPES.rows[0] });
    await mount(<DiscountTypesPage />);
    await click(button("Tahrirlash: Aka-uka"));
    expect((document.querySelector('[aria-label="Chegirma foizi"]') as HTMLInputElement).value).toBe("12,5");
    await click(button("Saqlash"));
    expect(patch).toHaveBeenCalledWith("/office/discount-types/1/", { name: "Aka-uka", amount: null, percent: "12.5", teacher_share: false });
  });
});

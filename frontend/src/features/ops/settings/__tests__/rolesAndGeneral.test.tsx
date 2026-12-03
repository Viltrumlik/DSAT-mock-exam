/**
 * Sozlamalar › Lavozimlar and Umumiy sozlamalar (lc-up s02, s01; part 5): each reads its one endpoint, shows what is
 * set and nothing more, switches nothing, and shows a failed read as an error, never as an empty list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, click, mount, refusal, setUp, tearDown, text } from "@/features/finance/salaries/__tests__/harness";

const state = vi.hoisted(() => ({ search: "", path: "/ops/settings/lavozimlar" }));
const replace = vi.fn((url: string) => {
  state.search = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.search),
  usePathname: () => state.path,
}));

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), patch: (...a: unknown[]) => patch(...a), delete: vi.fn() } }));

const { default: RolesRoute } = await import("@/app/(ops)/ops/settings/lavozimlar/page");
const { default: GeneralRoute } = await import("@/app/(ops)/ops/settings/umumiy/page");

const CRM = [
  "view_people", "edit_people", "view_money", "take_payment", "void_payment", "adjust_balance", "set_prices", "debt_freeze", "enroll",
  "manage_seats", "manage_groups", "send_sms", "send_debt_sms", "view_reports", "events_shop", "manage_staff", "lcup_tools",
  "manage_expenses", "manage_lessons",
];
const PLATFORM = ["submit_test", "manage_users", "assign_access", "create_classroom", "manage_tests", "view_dashboard"];
const ADMIN_PRESET = [...CRM.filter((c) => c !== "manage_staff" && c !== "manage_expenses"), ...PLATFORM];
const ROLES = {
  crm: CRM,
  platform: PLATFORM,
  tickable: CRM.filter((c) => c !== "manage_staff"),
  roles: [
    { role: "super_admin", known: true, count: 1, frozen: 0, customized: 0, all: true, preset: [...CRM, ...PLATFORM] },
    { role: "admin", known: true, count: 3, frozen: 1, customized: 2, all: false, preset: ADMIN_PRESET },
    { role: "accountant", known: true, count: 0, frozen: 0, customized: 0, all: false, preset: ["view_people", "view_money", "manage_expenses", "view_dashboard"] },
    { role: "teacher", known: true, count: 9, frozen: 0, customized: 0, all: false, preset: ["view_dashboard", "assign_access", "create_classroom", "manage_tests", "submit_test"] },
    { role: "support_teacher", known: true, count: 2, frozen: 0, customized: 0, all: false, preset: ["view_dashboard", "submit_test"] },
    { role: "test_admin", known: true, count: 1, frozen: 0, customized: 0, all: false, preset: ["view_dashboard", "manage_tests", "submit_test"] },
    { role: "test_auditor", known: true, count: 0, frozen: 0, customized: 0, all: false, preset: ["view_dashboard", "manage_tests", "submit_test"] },
    { role: "math_teacher", known: false, count: 1, frozen: 0, customized: 0, all: false, preset: ["view_dashboard", "assign_access", "create_classroom", "manage_tests", "submit_test"] },
  ],
};

const CENTRE = {
  centre: { name: "MasterSAT", site: "mastersat.uz", admin: "admin.mastersat.uz", time_zone: "Asia/Tashkent", currency: "so'm" },
  branches: [
    { id: 1, name: "Chilonzor", region: "Toshkent", address: "Bunyodkor 1", is_active: true, groups: 12 },
    { id: 2, name: "Yunusobod", region: "Toshkent", address: "", is_active: false, groups: 0 },
  ],
  billing: {
    cutover: "shadow",
    shadow: true,
    payments_open: false,
    mode: "lesson",
    lessons_per_month: 13,
    min_topup: 160000,
    opened_at: null,
    last_tick_at: null,
  },
  debt: { freeze: true, freeze_day: 6, sms_env: true, sms_panel: false, sms_hour: 10, balance_env: true, balance_panel: true, balance_hour: 11 },
  lcup: {
    enabled: true,
    attendance_pull: true,
    attendance_push: false,
    attendance_push_from: "2026-11-01",
    attendance_checks: false,
    free_trial_lessons: 1,
    profile_sync: true,
    archive: true,
    archive_since: "2025-01-01",
  },
};

const rowOf = (role: string) => document.querySelector<HTMLTableRowElement>(`tr[data-role="${role}"]`)!;
const cells = (tr: Element) => [...tr.querySelectorAll("td")].map((td) => td.textContent?.trim());
const held = () => [...document.querySelectorAll('[data-permission][data-held="true"]')].map((li) => li.getAttribute("data-permission"));
const setting = (label: string) => document.querySelector<HTMLElement>(`[data-setting="${label}"]`)!;

beforeEach(() => {
  setUp();
  get.mockReset();
  post.mockReset();
  patch.mockReset();
  replace.mockClear();
  state.search = "";
});
afterEach(tearDown);

describe("Lavozimlar", () => {
  it("lists every staff role as lc-up lists positions, with who holds it, what it gives and the exceptions", async () => {
    state.path = "/ops/settings/lavozimlar";
    answerGets(get, { "/access/roles/": ROLES });
    await mount(<RolesRoute />);
    expect(get).toHaveBeenCalledWith("/access/roles/");
    expect(text()).toContain("Lavozimlar ro'yxati");
    // The seven roles the platform issues (and one old string, marked), each with lc-up's letter.
    expect(document.querySelector("[data-count]")?.textContent).toBe("7");
    expect([...document.querySelectorAll("tr[data-role]")].map((tr) => tr.getAttribute("data-role"))).toEqual(ROLES.roles.map((r) => r.role));
    expect(cells(rowOf("super_admin"))).toEqual(["EEga", "1", "Hammasi", "—"]);
    expect(cells(rowOf("admin"))).toEqual(["AAdministrator", "3", String(ADMIN_PRESET.length), "2"]);
    expect(cells(rowOf("accountant"))).toEqual(["BBuxgalter", "0", "4", "—"]);
    expect(rowOf("support_teacher").textContent).toContain("Yordamchi o'qituvchi");
    expect(rowOf("math_teacher").textContent).toContain("eski yozuv");
    // The count opens the Staff list on that role; nobody, no link.
    expect(rowOf("admin").querySelector("a")?.getAttribute("href")).toBe("/ops/staff?role=admin");
    expect(rowOf("accountant").querySelector("a")).toBeNull();
  });

  it("opens on the administrator and ticks exactly what its preset gives; manage_staff and the expenses are not theirs", async () => {
    answerGets(get, { "/access/roles/": ROLES });
    await mount(<RolesRoute />);
    const panel = document.querySelector('section[aria-label="Administrator: ruxsatlar"]')!;
    expect(panel).not.toBeNull();
    expect(held()).toEqual([...CRM.filter((c) => c !== "manage_staff" && c !== "manage_expenses"), ...PLATFORM]);
    expect(panel.textContent).toContain("Markaz ishi · 17 / 19");
    expect(panel.textContent).toContain("1 muzlatilgan");
    expect(panel.textContent).toContain("2 xodimda istisno bor");
    expect(panel.textContent).toContain("Talaba ma'lumotlarini tahrirlash");
    expect(panel.textContent).toContain("Xodimlar va lavozimlarni boshqarish");
    // Read only: no checkbox, no button that writes.
    expect(panel.querySelector("input")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("choosing a role puts it in the address, and the address chooses the role", async () => {
    answerGets(get, { "/access/roles/": ROLES });
    await mount(<RolesRoute />);
    await click(rowOf("teacher").querySelector("button")!);
    expect(replace).toHaveBeenCalledWith("/ops/settings/lavozimlar?role=teacher", { scroll: false });
    tearDown();
    setUp();
    state.search = "role=accountant";
    await mount(<RolesRoute />);
    expect(rowOf("accountant").querySelector("button")?.getAttribute("aria-current")).toBe("true");
    expect(held()).toEqual(["view_people", "view_money", "manage_expenses", "view_dashboard"]);
    tearDown();
    setUp();
    state.search = "role=super_admin";
    await mount(<RolesRoute />);
    expect(held()).toHaveLength(CRM.length + PLATFORM.length);
    expect(text()).toContain("Ega hamma narsani qila oladi");
  });

  it("links to the Staff page and Ruxsatlar for one person's changes", async () => {
    answerGets(get, { "/access/roles/": ROLES });
    await mount(<RolesRoute />);
    const hrefs = [...document.querySelectorAll("header a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/ops/staff", "/ops/access"]);
  });

  it("a failed read is an error, not an empty list", async () => {
    answerGets(get, { "/access/roles/": refusal(403, "no") });
    await mount(<RolesRoute />);
    expect(text()).toContain("Xatolik yuz berdi: lavozimlar yuklanmadi.");
    expect(document.querySelector("tr[data-role]")).toBeNull();
  });
});

describe("Umumiy sozlamalar", () => {
  beforeEach(() => {
    state.path = "/ops/settings/umumiy";
  });

  it("shows the system settings as they stand, in lc-up's sections, and switches nothing", async () => {
    answerGets(get, { "/access/centre/": CENTRE });
    await mount(<GeneralRoute />);
    expect(get).toHaveBeenCalledWith("/access/centre/");
    expect([...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(["Tizim sozlamalari", "Ma'lumotlar"]);
    expect([...document.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual([
      "To'lov sozlamalari",
      "Qarzdorlar bloklash",
      "lc-up bog'lanishi",
      "Dars jadvali va vaqt",
    ]);
    // The cutover has not happened: money is kept in lc-up, and our ledger compares itself with it.
    expect(setting("Pul hisobi").textContent).toContain("lc-up'da · solishtirilmoqda");
    expect(setting("To'lovlarni shu yerda kiritish").textContent).toContain("Yopiq");
    expect(setting("To'lov tartibi").textContent).toContain("Har dars uchun");
    expect(setting("Bir oydagi darslar soni").textContent).toContain("13");
    expect(setting("Eng kam to'lov").textContent).toContain("160,000 so'm");
    expect(setting("Qarzdor talabani muzlatish").textContent).toContain("Yoqilgan");
    expect(setting("Qarzdor talabani muzlatish").textContent).toContain("6");
    // On on the server, off on the SMS panel: off, and why.
    expect(setting("Qarz eslatmasi SMS").textContent).toContain("O'chirilgan");
    expect(setting("Qarz eslatmasi SMS").textContent).toContain("SMS sahifasida o'chirilgan.");
    // Both switches on, but the ledger is not ours yet: the server's own reason.
    expect(setting("Balans SMS (kam qolganda va muzlatilganda)").textContent).toContain("Kassa hali bizniki emas.");
    expect(setting("Davomatni lc-up'ga yuborish").textContent).toContain("1-noyabr, 2026 dan boshlab.");
    expect(setting("Vaqt mintaqasi").textContent).toContain("Asia/Tashkent");
    expect(document.querySelector('a[href="/ops/sms?tab=debt"]')).not.toBeNull();
    expect(document.querySelector('a[href="/ops/lcup"]')).not.toBeNull();
    // Read only: no switch, no field, nothing written.
    expect(document.querySelector('[role="switch"], input, select, textarea')).toBeNull();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it("says the cutover happened once the ledger is ours, with the day the cashbox opened", async () => {
    answerGets(get, {
      "/access/centre/": { ...CENTRE, billing: { ...CENTRE.billing, cutover: "ours", shadow: false, payments_open: true, opened_at: "2026-12-01T00:05:00+05:00" } },
    });
    await mount(<GeneralRoute />);
    expect(setting("Pul hisobi").textContent).toContain("MasterSAT kassasida");
    expect(setting("Pul hisobi").textContent).toContain("Kassa ochilgan: 1-dekabr, 2026.");
    expect(setting("To'lovlarni shu yerda kiritish").textContent).toContain("Ochiq");
    expect(setting("Balans SMS (kam qolganda va muzlatilganda)").textContent).toContain("Yoqilgan");
  });

  it("Ma'lumotlar: the centre's name, addresses and currency, and the branches", async () => {
    state.search = "tab=malumotlar";
    answerGets(get, { "/access/centre/": CENTRE });
    await mount(<GeneralRoute />);
    expect(setting("Nomi").textContent).toContain("MasterSAT");
    expect(setting("Sayt").textContent).toContain("mastersat.uz");
    expect(setting("Admin panel").textContent).toContain("admin.mastersat.uz");
    expect(setting("Valyuta").textContent).toContain("so'm");
    const rows = [...document.querySelectorAll('table[aria-label="Filiallar"] tbody tr')].map(cells);
    expect(rows).toEqual([
      ["Chilonzor", "Toshkent", "Bunyodkor 1", "12", "Faol"],
      ["Yunusobod", "Toshkent", "—", "0", "Yopilgan"],
    ]);
    expect(document.querySelector('a[href="/ops/branches"]')).not.toBeNull();
  });

  it("switches tabs through the address", async () => {
    answerGets(get, { "/access/centre/": CENTRE });
    await mount(<GeneralRoute />);
    await click([...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Ma'lumotlar")!);
    expect(replace).toHaveBeenCalledWith("/ops/settings/umumiy?tab=malumotlar", { scroll: false });
  });

  it("an empty branch list is lc-up's red row; a failed read is an error, not it", async () => {
    state.search = "tab=malumotlar";
    answerGets(get, { "/access/centre/": { ...CENTRE, branches: [] } });
    await mount(<GeneralRoute />);
    expect(text()).toContain("Ma'lumot topilmadi");
    tearDown();
    setUp();
    answerGets(get, { "/access/centre/": refusal(500, "down") });
    await mount(<GeneralRoute />);
    expect(text()).toContain("Xatolik yuz berdi: sozlamalar yuklanmadi.");
    expect(text()).not.toContain("Ma'lumot topilmadi");
  });
});

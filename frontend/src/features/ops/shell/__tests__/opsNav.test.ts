/**
 * The ops console's map (console-uz/PLAN.md, owner 2026-12-02): lc-up's places on the rail — Dashboard, Talabalar,
 * Guruhlar, Moliya, Sozlamalar, Arxiv, Market, Ta'lim — holding every page the console listed before, each with the
 * same rules; who sees what by the permissions each page's API checks (plan 2026-11-12-crm-roles, PR 3); the crumbs.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ICON_NAMES } from "@/components/ui/Icon";
import {
  OPS_CATEGORIES,
  OPS_CONSOLE,
  OPS_NAV_GROUPS,
  categoryOf,
  crumbsFor,
  firstHref,
  opsPathAllowed,
  sectionFor,
  sectionLabel,
  visibleCategories,
  visibleNav,
  type ConsoleCategory,
  type OpsNavGroup,
  type OpsNavItem,
} from "../opsNav";

const SUPER_ADMIN = { role: "super_admin", permissions: ["*"] };
const DJANGO_SUPERUSER = { role: "admin", permissions: ["*"], is_superuser: true };
/** What GET /users/me/ gives an administrator: the old six, plus every CRM permission (PR 2). */
const ADMIN = {
  role: "admin",
  permissions: ["adjust_balance", "assign_access", "create_classroom", "debt_freeze", "edit_people", "enroll", "events_shop", "lcup_tools", "manage_groups", "manage_seats", "manage_tests", "manage_users", "send_debt_sms", "send_sms", "set_prices", "submit_test", "take_payment", "view_dashboard", "view_money", "view_people", "view_reports", "void_payment"],
};
/** An accountant as PR 4 made one: money only. */
const ACCOUNTANT = {
  role: "accountant",
  permissions: ["view_people", "view_money", "take_payment", "void_payment", "adjust_balance", "set_prices", "debt_freeze", "view_reports", "send_debt_sms"],
};
const TEACHER = { role: "teacher", permissions: ["assign_access"] };

/**
 * Every page the console listed on origin/main 9f490cc9 (before the lc-up move), with every rule that decides who
 * sees it — copied from that commit's `opsNav.ts`, not computed from this one. The move may change places, names,
 * icons and order; it may not add, drop or loosen a page. The test copy's Toolbox is listed only in that build.
 */
type Rules = Pick<OpsNavItem, "href" | "requires" | "superAdminOnly" | "roles" | "notForDesk" | "hidden" | "exact" | "countKey"> & {
  tabs?: { id: string; requires?: readonly string[] }[];
};
const MONEY = ["view_money"];
const SENDS = ["send_sms", "send_debt_sms"];
const TODAY: readonly Rules[] = [
  { href: "/ops", exact: true },
  { href: "/ops/students", requires: ["view_people"] },
  { href: "/ops/classrooms", requires: ["view_people"] },
  { href: "/ops/timetable", requires: ["view_people"], hidden: true },
  // Moliya as lc-up's seven pages (part 3, moliya/PLAN.md, 2026-12-02) in place of the one tabbed `/ops/finance`: each
  // keeps what the old tab it replaces needed (Kassa the ledger's; Ish haqi, Bonus va jarima and the extra income the
  // expenses'), and the debtors' count moves to Qarzdorlar.
  { href: "/ops/finance/kassa", requires: ["view_money", "view_reports"] },
  { href: "/ops/finance/tolovlar", requires: MONEY },
  { href: "/ops/finance/daromadlar", requires: MONEY },
  { href: "/ops/finance/xarajatlar", requires: MONEY },
  { href: "/ops/finance/ish-haqi", requires: MONEY },
  { href: "/ops/finance/qarzdorlar", requires: MONEY, countKey: "debtors" },
  { href: "/ops/finance/bonus-jarima", requires: MONEY },
  // Its tabs (lc-up's Arxiv kinds) are the one addition since 9f490cc9: the rail's Arxiv flyout lists them (2026-12-02).
  { href: "/ops/archive", requires: ["view_people"], tabs: [{ id: "students" }, { id: "groups" }] },
  { href: "/ops/journals", notForDesk: true },
  { href: "/ops/midterms", notForDesk: true },
  { href: "/ops/mock-sessions", notForDesk: true },
  { href: "/ops/exam-dates", notForDesk: true },
  { href: "/ops/branches", requires: ["manage_groups"] },
  { href: "/ops/trials", requires: ["enroll"], tabs: [{ id: "trials" }, { id: "missing" }] },
  {
    href: "/ops/sms",
    requires: SENDS,
    tabs: [
      { id: "overview", requires: SENDS },
      { id: "journal", requires: SENDS },
      { id: "campaigns", requires: ["send_sms"] },
      { id: "debt", requires: ["send_debt_sms"] },
      { id: "balance", requires: ["send_sms"] },
      { id: "templates", requires: ["send_sms"] },
    ],
  },
  { href: "/ops/telegram-posts", requires: ["events_shop"] },
  { href: "/ops/support", requires: ["manage_groups"] },
  { href: "/ops/shop", requires: ["events_shop"] },
  {
    href: "/ops/lcup",
    requires: ["lcup_tools"],
    tabs: ["status", "groups", "students", "teachers", "accounts", "attendance", "archive"].map((id) => ({ id })),
  },
  { href: "/ops/events", requires: ["events_shop"] },
  { href: "/ops/surveys", superAdminOnly: true },
  { href: "/ops/stories", requires: ["events_shop"], notForDesk: true },
  { href: "/ops/public", requires: ["view_people"] },
  { href: "/ops/staff", requires: ["manage_users"] },
  { href: "/ops/access", requires: ["manage_users", "assign_access"] },
  { href: "/ops/mobile", superAdminOnly: true },
  { href: "/ops/broadcast", superAdminOnly: true },
  // Hisobotlar (part 4, user 2026-12-03): lc-up's 21 reports we keep data for, under lc-up's group headings.
  { href: "/ops/reports/pul-oqimi", requires: ["view_reports"] },
  { href: "/ops/reports/xarajatlar-tahlili", requires: ["view_reports"] },
  { href: "/ops/reports/qoshimcha-daromad-tahlili", requires: ["view_reports"] },
  { href: "/ops/reports/chegirmalar", requires: ["view_reports"] },
  { href: "/ops/reports/kurs-daromad", requires: ["view_reports"] },
  { href: "/ops/reports/ballar", requires: ["view_people"] },
  { href: "/ops/reports/davomat", requires: ["view_people"] },
  { href: "/ops/reports/xavfli-oquvchilar", requires: ["view_people"] },
  { href: "/ops/reports/chiqish-sabablari", requires: ["view_people"] },
  { href: "/ops/reports/retention", requires: ["view_people"] },
  { href: "/ops/reports/imtihonlar", requires: ["view_people"] },
  { href: "/ops/reports/tangalar", requires: ["view_people"] },
  { href: "/ops/reports/oqituvchi-reytingi", requires: ["view_people"] },
  { href: "/ops/reports/oqituvchi-ushlab-turish", requires: ["view_people"] },
  { href: "/ops/reports/davomat-sifati", requires: ["view_people"] },
  { href: "/ops/reports/guruh-dolzarbligi", requires: ["view_people"] },
  { href: "/ops/reports/baholash-sifati", requires: ["view_people"] },
  { href: "/ops/reports/sms", requires: ["send_sms", "send_debt_sms"] },
  { href: "/ops/reports/telegram", requires: ["view_people"] },
  { href: "/ops/reports/student-app", requires: ["view_people"] },
  { href: "/ops/reports/xodimlar-faolligi", superAdminOnly: true },
  // Sozlamalar in lc-up's shape (part 5, owner 2026-12-03): Umumiy sozlamalar and Lavozimlar are the owner's
  // (manage_staff); Ofis' and O'quv bo'limi's lists are view_people's; the SMS templates and the auto SMS whoever sends.
  { href: "/ops/settings/umumiy", requires: ["manage_staff"], tabs: [{ id: "tizim" }, { id: "malumotlar" }] },
  { href: "/ops/settings/lavozimlar", requires: ["manage_staff"] },
  { href: "/ops/settings/xonalar", requires: ["view_people"] },
  { href: "/ops/settings/bayram-kunlari", requires: ["view_people"] },
  { href: "/ops/settings/tolov-turlari", requires: ["view_people"] },
  { href: "/ops/settings/sabablar", requires: ["view_people"] },
  { href: "/ops/settings/teglar", requires: ["view_people"] },
  { href: "/ops/settings/chegirma-turlari", requires: ["view_people"] },
  { href: "/ops/settings/kurslar", requires: ["view_people"] },
  { href: "/ops/settings/ball-tangalar", requires: ["view_people"] },
  { href: "/ops/settings/sms-shablonlar", requires: SENDS },
  { href: "/ops/settings/avto-sms", requires: SENDS },
];
const TOOLBOX: Rules = { href: "/ops/toolbox", roles: ["admin"] };

/** An item's rules in the same shape, fields left out when unset, so the two sets compare as plain data. */
function rulesOf(item: OpsNavItem): Rules {
  const out: Rules = { href: item.href };
  if (item.requires) out.requires = [...item.requires];
  if (item.superAdminOnly) out.superAdminOnly = true;
  if (item.roles) out.roles = [...item.roles];
  if (item.notForDesk) out.notForDesk = true;
  if (item.hidden) out.hidden = true;
  if (item.exact) out.exact = true;
  if (item.countKey) out.countKey = item.countKey;
  if (item.tabs) out.tabs = item.tabs.map((t) => (t.requires ? { id: t.id, requires: [...t.requires] } : { id: t.id }));
  return out;
}
const byHref = (a: Rules, b: Rules) => a.href.localeCompare(b.href);
const listed = (groups: readonly OpsNavGroup[]) => groups.flatMap((g) => g.items);

const hrefs = (groups: readonly OpsNavGroup[]) => groups.flatMap((g) => g.items.map((i) => i.href));
const labels = (groups: readonly OpsNavGroup[]) => groups.flatMap((g) => g.items.map((i) => i.label));
const ids = (categories: readonly ConsoleCategory[]) => categories.map((c) => c.id);
const map = (c: ConsoleCategory) => c.groups.map((g) => [g.caption, g.items.map((i) => i.label)]);
/** The reports anyone holding view_reports and view_people opens: all but the owner's Xodimlar faolligi. */
const SHARED_REPORTS = [
  "pul-oqimi",
  "xarajatlar-tahlili",
  "qoshimcha-daromad-tahlili",
  "chegirmalar",
  "kurs-daromad",
  "ballar",
  "davomat",
  "xavfli-oquvchilar",
  "chiqish-sabablari",
  "retention",
  "imtihonlar",
  "tangalar",
  "oqituvchi-reytingi",
  "oqituvchi-ushlab-turish",
  "davomat-sifati",
  "guruh-dolzarbligi",
  "baholash-sifati",
  "sms",
  "telegram",
  "student-app",
].map((slug) => `/ops/reports/${slug}`);
/** Sozlamalar's lists anyone holding view_people opens, and the SMS pages anyone who sends opens. */
const SETTINGS_LISTS = [
  "xonalar",
  "bayram-kunlari",
  "tolov-turlari",
  "sabablar",
  "teglar",
  "chegirma-turlari",
  "kurslar",
  "ball-tangalar",
  "sms-shablonlar",
  "avto-sms",
].map((slug) => `/ops/settings/${slug}`);
const tabsFor = (me: Record<string, unknown>, href: string) =>
  visibleNav(OPS_NAV_GROUPS, me)
    .flatMap((g) => g.items)
    .find((i) => i.href === href)
    ?.tabs?.map((t) => t.label);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the lc-up move keeps every page and every rule", () => {
  it("lists exactly the pages origin/main listed, each with the same requires / superAdminOnly / roles / notForDesk", () => {
    expect(listed(OPS_NAV_GROUPS).map(rulesOf).sort(byHref)).toEqual([...TODAY].sort(byHref));
  });

  it("lists the test copy's Toolbox, with its role rule, only in the test copy's build", async () => {
    expect(hrefs(OPS_NAV_GROUPS)).not.toContain("/ops/toolbox");
    vi.stubEnv("NEXT_PUBLIC_STAGING_TOOLBOX", "1");
    vi.resetModules();
    const copy = await import("../opsNav");
    expect(listed(copy.OPS_NAV_GROUPS).map(rulesOf).sort(byHref)).toEqual([...TODAY, TOOLBOX].sort(byHref));
    // In Sozlamalar › Tizim, with its TEST mark.
    const system = copy.OPS_CATEGORIES.find((c) => c.id === "settings")!.groups.find((g) => g.id === "system")!;
    expect(system.items.at(-1)).toMatchObject({ href: "/ops/toolbox", label: "Toolbox", badge: "TEST" });
  });

  it("still does not list the routed pages it never listed", () => {
    for (const href of ["/ops/users", "/ops/assignments", "/ops/design"]) expect(hrefs(OPS_NAV_GROUPS)).not.toContain(href);
  });
});

describe("OPS_CATEGORIES", () => {
  it("is lc-up's places in lc-up's order, with Ta'lim after Market", () => {
    expect(OPS_CATEGORIES.map((c) => c.label)).toEqual(["Dashboard", "Talabalar", "Guruhlar", "Moliya", "Sozlamalar", "Hisobotlar", "Arxiv", "Market", "Ta'lim"]);
    const [dashboard, students, groups, finance, settings, reports, archive, market, learning] = OPS_CATEGORIES;
    expect(map(dashboard)).toEqual([[null, ["Bugun"]]]);
    expect(map(students)).toEqual([[null, ["Talabalar", "Demo darslar", "Ommaviy foydalanuvchilar"]]]);
    // Dars jadvali is routed under Guruhlar but not listed: reached from Guruhlar and the top bar.
    expect(map(groups)).toEqual([[null, ["Guruhlar", "Dars jadvali"]]]);
    expect(groups.groups[0].items.filter((i) => i.hidden).map((i) => i.href)).toEqual(["/ops/timetable"]);
    // lc-up's Moliya pages, in lc-up's order: the rail opens them as a flyout.
    expect(map(finance)).toEqual([[null, ["Kassa", "To'lovlar", "Qo'shimcha daromadlar", "Xarajatlar", "Ish haqi", "Qarzdorlar", "Bonus va jarima"]]]);
    // lc-up's Sozlamalar in lc-up's order: Umumiy sozlamalar on its own, then its nested headings (Sozlamalar › Ofis ›
    // Xodimlar); our Ruxsatlar and Filiallar close Ofis, our system pages keep Tizim.
    expect(map(settings)).toEqual([
      [null, ["Umumiy sozlamalar"]],
      ["Ofis", ["Lavozimlar", "Xodimlar", "Xonalar", "Bayram kunlari", "To'lov turlari", "Sabablar", "Teglar", "Chegirma turlari", "Ruxsatlar", "Filiallar"]],
      ["O'quv bo'limi", ["Kurslar", "Ball va tangalar"]],
      ["SMS", ["SMS", "SMS shablonlar", "Avto SMS"]],
      ["Tizim", ["Support soatlari", "lc-up bog'lanishi", "Mobil ilova", "E'lon yuborish"]],
    ]);
    expect(settings.groups[0].items[0].tabs?.map((t) => t.label)).toEqual(["Tizim sozlamalari", "Ma'lumotlar"]);
    // lc-up's Hisobotlar, after Sozlamalar: the 21 reports under lc-up's group headings, in lc-up's order.
    expect(map(reports)).toEqual([
      ["Moliyaviy", ["Pul oqimi", "Xarajatlar tahlili", "Qo'shimcha daromadlar tahlili", "Chegirmalar hisoboti", "Kurs bo'yicha daromad"]],
      ["O'quvchilar", ["Ballar hisoboti", "Davomat (umumiy)", "Xavfli o'quvchilar", "Guruhdan chiqish sabablari", "Retention", "Imtihon hisoboti", "Tanga hisoboti"]],
      ["O'qituvchilar", ["O'qituvchilar reytingi", "Ushlab turish", "Davomat sifati", "Guruh dolzarbligi", "Imtihon baholash sifati"]],
      ["Kommunikatsiya", ["SMS xabarlar", "Telegram guruhlar", "Student app"]],
      ["Tizim", ["Xodimlar faolligi"]],
    ]);
    expect(reports.tabsFlyout).toBeUndefined();
    expect(map(archive)).toEqual([[null, ["Arxiv"]]]);
    // Its flyout lists the archive's tabs, as lc-up's Arxiv lists its kinds.
    expect(archive.tabsFlyout).toBe(true);
    expect(archive.groups[0].items[0].tabs?.map((t) => t.label)).toEqual(["Talabalar", "Guruhlar"]);
    expect(map(market)).toEqual([[null, ["Market"]]]);
    expect(map(learning)).toEqual([
      [null, ["Jurnallar", "Midterm natijalari", "Mock imtihonlar", "Imtihon sanalari", "Tadbirlar", "So'rovnomalar", "Storilar", "Telegram postlar"]],
    ]);
  });

  it("draws each place with lc-up's lucide icon, and keeps a design icon for ⌘K and the phone", () => {
    expect(OPS_CATEGORIES.map((c) => c.railIcon?.displayName)).toEqual([
      "LayoutGrid",
      "GraduationCap",
      "Layers",
      "Wallet",
      "Settings",
      // lucide's BarChart3 is an alias of ChartColumn, the name it reports.
      "ChartColumn",
      "Archive",
      "ShoppingBag",
      "BookOpen",
    ]);
    for (const c of OPS_CATEGORIES) expect(ICON_NAMES).toContain(c.icon);
    for (const item of listed(OPS_NAV_GROUPS)) expect(ICON_NAMES).toContain(item.icon);
    for (const item of listed(OPS_NAV_GROUPS)) expect(item.tone).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("marks the four daily places and Arxiv as main (the phone's tabs), and Dashboard as the one home", () => {
    expect(listed(OPS_NAV_GROUPS).filter((p) => p.main).map((p) => p.href)).toEqual(["/ops", "/ops/students", "/ops/classrooms", "/ops/finance/kassa", "/ops/archive"]);
    expect(OPS_CATEGORIES.filter((c) => c.home).map((c) => c.id)).toEqual(["dashboard"]);
  });

  it("gives every place its own G-letter, never G itself", () => {
    const letters = OPS_CATEGORIES.map((c) => c.letter);
    expect(letters).toEqual(["D", "T", "U", "M", "S", "H", "A", "K", "L"]);
    expect(new Set(letters).size).toBe(letters.length);
    expect(letters).not.toContain("G");
  });

  it("carries the tab pages' own tabs, in Uzbek", () => {
    expect(tabsFor(SUPER_ADMIN, "/ops/sms")).toEqual(["Umumiy", "Jurnal", "Kampaniyalar", "Qarz eslatmalari", "Balans", "Shablonlar"]);
    expect(tabsFor(SUPER_ADMIN, "/ops/lcup")).toEqual(["Holat", "Guruhlar", "Talabalar", "O'qituvchilar", "Akkauntlar", "Davomat", "Arxiv"]);
    expect(tabsFor(SUPER_ADMIN, "/ops/trials")).toEqual(["Demo talabalar", "Ro'yxatda yo'q"]);
  });

  it("is the admin console's config: lc-up's rail, in Uzbek", () => {
    expect(OPS_CONSOLE).toMatchObject({ root: "/ops", temp: "admin", rail: "lcup", lang: "uz" });
  });
});

describe("visibleNav / visibleCategories", () => {
  it("shows a super admin everything, in order", () => {
    expect(hrefs(visibleNav(OPS_NAV_GROUPS, SUPER_ADMIN))).toEqual(hrefs(OPS_NAV_GROUPS));
    // A Django superuser counts too, whatever the role field says.
    expect(hrefs(visibleNav(OPS_NAV_GROUPS, DJANGO_SUPERUSER))).toEqual(hrefs(OPS_NAV_GROUPS));
    expect(ids(visibleCategories(OPS_CATEGORIES, SUPER_ADMIN))).toEqual(["dashboard", "students", "groups", "finance", "settings", "reports", "archive", "market", "learning"]);
  });

  it("hides the super-admin-only items from everyone else", () => {
    const seen = hrefs(visibleNav(OPS_NAV_GROUPS, TEACHER));
    for (const href of ["/ops/surveys", "/ops/mobile", "/ops/broadcast", "/ops/reports/xodimlar-faolligi"]) expect(seen).not.toContain(href);
    // Teachers are not the desk: the academic pages stay for them.
    for (const href of ["/ops/journals", "/ops/midterms", "/ops/exam-dates", "/ops/access"]) expect(seen).toContain(href);
  });

  it("shows a page only to someone holding a permission its API checks", () => {
    const seen = hrefs(visibleNav(OPS_NAV_GROUPS, TEACHER));
    for (const href of ["/ops/classrooms", "/ops/timetable", "/ops/archive", "/ops/trials", "/ops/finance/kassa", "/ops/finance/qarzdorlar", "/ops/sms", "/ops/lcup", "/ops/shop", "/ops/events", "/ops/telegram-posts", "/ops/stories"]) {
      expect(seen).not.toContain(href);
    }
  });

  it("drops a place with nothing the person may open — a teacher keeps Dashboard, Ruxsatlar and Ta'lim", () => {
    const categories = visibleCategories(OPS_CATEGORIES, TEACHER);
    expect(ids(categories)).toEqual(["dashboard", "settings", "learning"]);
    expect(map(categories.find((c) => c.id === "settings")!)).toEqual([["Ofis", ["Ruxsatlar"]]]);
    expect(map(categories.find((c) => c.id === "learning")!)).toEqual([[null, ["Jurnallar", "Midterm natijalari", "Mock imtihonlar", "Imtihon sanalari"]]]);
  });

  it("shows an administrator the desk's pages: the 17 of before, Moliya as its seven pages, the shared reports", () => {
    const categories = visibleCategories(OPS_CATEGORIES, ADMIN);
    expect(ids(categories)).toEqual(["dashboard", "students", "groups", "finance", "settings", "reports", "archive", "market", "learning"]);
    expect(categories.flatMap((c) => hrefs(c.groups)).sort()).toEqual(
      [
        "/ops",
        "/ops/students",
        "/ops/classrooms",
        "/ops/timetable",
        "/ops/finance/kassa",
        "/ops/finance/tolovlar",
        "/ops/finance/daromadlar",
        "/ops/finance/xarajatlar",
        "/ops/finance/ish-haqi",
        "/ops/finance/qarzdorlar",
        "/ops/finance/bonus-jarima",
        "/ops/archive",
        "/ops/branches",
        "/ops/trials",
        "/ops/sms",
        "/ops/telegram-posts",
        "/ops/support",
        "/ops/shop",
        "/ops/lcup",
        "/ops/events",
        "/ops/public",
        "/ops/staff",
        "/ops/access",
        ...SETTINGS_LISTS,
        ...SHARED_REPORTS,
      ].sort(),
    );
    // Ta'lim keeps only what the desk runs (Jurnallar, Midterm natijalari, Mock imtihonlar, Imtihon sanalari and
    // Storilar are not the desk's; So'rovnomalar is the owner's).
    expect(labels(categories.find((c) => c.id === "learning")!.groups)).toEqual(["Tadbirlar", "Telegram postlar"]);
    // Mobil ilova and E'lon yuborish stay the owner's, and so do Umumiy sozlamalar and Lavozimlar (manage_staff).
    expect(map(categories.find((c) => c.id === "settings")!)).toEqual([
      ["Ofis", ["Xodimlar", "Xonalar", "Bayram kunlari", "To'lov turlari", "Sabablar", "Teglar", "Chegirma turlari", "Ruxsatlar", "Filiallar"]],
      ["O'quv bo'limi", ["Kurslar", "Ball va tangalar"]],
      ["SMS", ["SMS", "SMS shablonlar", "Avto SMS"]],
      ["Tizim", ["Support soatlari", "lc-up bog'lanishi"]],
    ]);
  });

  it("shows an accountant the money, and none of the desk's other places", () => {
    const seen = hrefs(visibleNav(OPS_NAV_GROUPS, ACCOUNTANT));
    // The people pages are view_people's (PR 5): the accountant reads students to take their money.
    expect(seen).toEqual([
      "/ops",
      "/ops/students",
      "/ops/public",
      "/ops/classrooms",
      "/ops/timetable",
      "/ops/finance/kassa",
      "/ops/finance/tolovlar",
      "/ops/finance/daromadlar",
      "/ops/finance/xarajatlar",
      "/ops/finance/ish-haqi",
      "/ops/finance/qarzdorlar",
      "/ops/finance/bonus-jarima",
      // Sozlamalar: Ofis' and O'quv bo'limi's lists are view_people's, the SMS pages whoever sends; never the owner's two.
      "/ops/settings/xonalar",
      "/ops/settings/bayram-kunlari",
      "/ops/settings/tolov-turlari",
      "/ops/settings/sabablar",
      "/ops/settings/teglar",
      "/ops/settings/chegirma-turlari",
      "/ops/settings/kurslar",
      "/ops/settings/ball-tangalar",
      "/ops/sms",
      "/ops/settings/sms-shablonlar",
      "/ops/settings/avto-sms",
      // Hisobotlar: the money ones are view_reports', the rest view_people's; staff activity stays the owner's.
      ...SHARED_REPORTS,
      "/ops/archive",
    ]);
    for (const href of ["/ops/branches", "/ops/support", "/ops/staff", "/ops/trials", "/ops/lcup", "/ops/shop", "/ops/events", "/ops/journals", "/ops/stories", "/ops/settings/umumiy", "/ops/settings/lavozimlar"]) {
      expect(seen).not.toContain(href);
    }
    expect(ids(visibleCategories(OPS_CATEGORIES, ACCOUNTANT))).toEqual(["dashboard", "students", "groups", "finance", "settings", "reports", "archive"]);
  });

  it("follows a per-person tick: an administrator without events_shop loses Market and the two content desks", () => {
    const noShop = { ...ADMIN, permissions: ADMIN.permissions.filter((p) => p !== "events_shop") };
    const seen = hrefs(visibleNav(OPS_NAV_GROUPS, noShop));
    for (const href of ["/ops/shop", "/ops/events", "/ops/telegram-posts"]) expect(seen).not.toContain(href);
    expect(seen).toContain("/ops/finance/kassa");
    // …and with them, the whole of Market and Ta'lim.
    expect(ids(visibleCategories(OPS_CATEGORIES, noShop))).not.toContain("market");
    expect(ids(visibleCategories(OPS_CATEGORIES, noShop))).not.toContain("learning");
  });

  it("cuts a page's tab tree to the tabs its own bar shows the person", () => {
    // Debt SMS only: the journal and the debt warnings, not campaigns or templates.
    expect(tabsFor(ACCOUNTANT, "/ops/sms")).toEqual(["Umumiy", "Jurnal", "Qarz eslatmalari"]);
  });

  it("keeps the totals-only viewer on Kassa (its Umumiy and Hisobotlar tabs); the money pages stay view_money's", () => {
    const reportsOnly = { role: "admin", permissions: ["view_reports"] };
    const finance = visibleCategories(OPS_CATEGORIES, reportsOnly).find((c) => c.id === "finance")!;
    expect(finance.groups.flatMap((g) => g.items).map((i) => i.href)).toEqual(["/ops/finance/kassa"]);
    expect(opsPathAllowed("/ops/finance", reportsOnly)).toBe(true);
    expect(opsPathAllowed("/ops/finance/kassa", reportsOnly)).toBe(true);
    expect(opsPathAllowed("/ops/finance/tolovlar", reportsOnly)).toBe(false);
    expect(firstHref(visibleCategories(OPS_CATEGORIES, ACCOUNTANT).find((c) => c.id === "finance")!)).toBe("/ops/finance/kassa");
  });

  it("opens Hisobotlar as a flyout under each of lc-up's group captions, Xodimlar faolligi the owner's alone", () => {
    const reportsOf = (me: Record<string, unknown>) => visibleCategories(OPS_CATEGORIES, me).find((c) => c.id === "reports");
    const owner = reportsOf(SUPER_ADMIN)!;
    expect(owner.groups.map((g) => g.caption)).toEqual(["Moliyaviy", "O'quvchilar", "O'qituvchilar", "Kommunikatsiya", "Tizim"]);
    expect(owner.groups.every((g) => g.items.length > 0)).toBe(true);
    const staff = owner.groups.find((g) => g.caption === "Tizim")!.items;
    expect(staff.map((i) => i.href)).toEqual(["/ops/reports/xodimlar-faolligi"]);
    expect(staff[0].superAdminOnly).toBe(true);
    // An administrator with every CRM permission still has no Tizim heading: its one report is the owner's.
    expect(reportsOf(ADMIN)!.groups.map((g) => g.caption)).toEqual(["Moliyaviy", "O'quvchilar", "O'qituvchilar", "Kommunikatsiya"]);
    expect(opsPathAllowed("/ops/reports/xodimlar-faolligi", ADMIN)).toBe(false);
    expect(opsPathAllowed("/ops/reports/xodimlar-faolligi", SUPER_ADMIN)).toBe(true);
    expect(opsPathAllowed("/ops/reports/oqituvchi-reytingi", ADMIN)).toBe(true);
    // A teacher holds neither view_reports nor view_people: no Hisobotlar at all.
    expect(reportsOf(TEACHER)).toBeUndefined();
  });

  it("keeps Umumiy sozlamalar and Lavozimlar the owner's: manage_staff, which one tick gives", () => {
    const owners = ["/ops/settings/umumiy", "/ops/settings/lavozimlar"];
    for (const me of [ADMIN, ACCOUNTANT, TEACHER]) {
      for (const href of owners) {
        expect(hrefs(visibleNav(OPS_NAV_GROUPS, me))).not.toContain(href);
        expect(opsPathAllowed(href, me)).toBe(false);
      }
    }
    for (const href of owners) expect(opsPathAllowed(href, SUPER_ADMIN)).toBe(true);
    const ticked = { ...ADMIN, permissions: [...ADMIN.permissions, "manage_staff"] };
    expect(map(visibleCategories(OPS_CATEGORIES, ticked).find((c) => c.id === "settings")!).slice(0, 2)).toEqual([
      [null, ["Umumiy sozlamalar"]],
      ["Ofis", ["Lavozimlar", "Xodimlar", "Xonalar", "Bayram kunlari", "To'lov turlari", "Sabablar", "Teglar", "Chegirma turlari", "Ruxsatlar", "Filiallar"]],
    ]);
    // A desk admin opens the lists A and B build; a teacher none of them.
    expect(opsPathAllowed("/ops/settings/xonalar", ADMIN)).toBe(true);
    expect(opsPathAllowed("/ops/settings/sms-shablonlar", ACCOUNTANT)).toBe(true);
    expect(opsPathAllowed("/ops/settings/kurslar", TEACHER)).toBe(false);
  });

  it("names Sozlamalar's pages in the crumb, Umumiy sozlamalar with its open tab", () => {
    const opts = { categories: OPS_CATEGORIES, root: "/ops", rootLabel: "Admin" };
    expect(crumbsFor("/ops/settings/umumiy", opts).map((c) => c.label)).toEqual(["Umumiy sozlamalar", "Tizim sozlamalari"]);
    expect(crumbsFor("/ops/settings/umumiy", { ...opts, tab: "malumotlar" }).map((c) => c.label)).toEqual(["Umumiy sozlamalar", "Ma'lumotlar"]);
    expect(crumbsFor("/ops/settings/lavozimlar", opts).map((c) => c.label)).toEqual(["Lavozimlar"]);
    expect(categoryOf("/ops/settings/teglar", OPS_CATEGORIES)?.category.id).toBe("settings");
  });

  it("shows nothing super-admin-only before `me` has loaded", () => {
    const seen = hrefs(visibleNav(OPS_NAV_GROUPS, undefined));
    expect(seen).not.toContain("/ops/broadcast");
    expect(seen).toContain("/ops");
  });

  it("goes to a place's first page the person may open", () => {
    // An accountant's Sozlamalar starts at Xonalar: Umumiy sozlamalar, Lavozimlar and Xodimlar are not theirs.
    const settings = visibleCategories(OPS_CATEGORIES, ACCOUNTANT).find((c) => c.id === "settings")!;
    expect(firstHref(settings)).toBe("/ops/settings/xonalar");
    expect(firstHref(OPS_CATEGORIES[4])).toBe("/ops/settings/umumiy");
    // A teacher's starts at Ruxsatlar, the one page of it they may open.
    expect(firstHref(visibleCategories(OPS_CATEGORIES, TEACHER).find((c) => c.id === "settings")!)).toBe("/ops/access");
    expect(firstHref(OPS_CATEGORIES[1])).toBe("/ops/students");
  });
});

describe("opsPathAllowed", () => {
  it("opens to an administrator the school's pages, nested pages included", () => {
    for (const path of ["/ops", "/ops/classrooms/12", "/ops/students/42", "/ops/users", "/ops/users/5/edit", "/ops/sms/campaigns/7", "/ops/finance", "/ops/finance/ish-haqi", "/ops/finance/qarzdorlar", "/ops/trials", "/ops/telegram-posts", "/ops/archive", "/ops/timetable"]) {
      expect(opsPathAllowed(path, ADMIN)).toBe(true);
    }
  });

  it("keeps the rest from an administrator, however it is reached", () => {
    for (const path of ["/ops/journals", "/ops/journals/3/lessons/9", "/ops/midterms", "/ops/mock-sessions", "/ops/surveys", "/ops/stories", "/ops/exam-dates", "/ops/assignments", "/ops/broadcast"]) {
      expect(opsPathAllowed(path, ADMIN)).toBe(false);
    }
  });

  it("does not let a look-alike prefix through", () => {
    expect(opsPathAllowed("/ops/usersettings", ADMIN)).toBe(false);
    expect(opsPathAllowed("/ops/shopping", ADMIN)).toBe(false);
    expect(opsPathAllowed("/ops/smsx", ADMIN)).toBe(false);
  });

  it("opens everything to the owner", () => {
    for (const path of ["/ops/journals", "/ops/stories", "/ops/broadcast", "/ops/assignments", "/ops/finance"]) {
      expect(opsPathAllowed(path, SUPER_ADMIN)).toBe(true);
    }
  });

  it("closes to a teacher the pages the server refuses them, and leaves theirs open", () => {
    for (const path of ["/ops/finance", "/ops/finance/kassa", "/ops/finance/bonus-jarima", "/ops/sms", "/ops/lcup", "/ops/classrooms/3", "/ops/events", "/ops/students", "/ops/users", "/ops/archive", "/ops/timetable"]) {
      expect(opsPathAllowed(path, TEACHER)).toBe(false);
    }
    for (const path of ["/ops", "/ops/access", "/ops/journals", "/ops/assignments"]) {
      expect(opsPathAllowed(path, TEACHER)).toBe(true);
    }
  });
});

describe("categoryOf", () => {
  it("finds a page's place, a record inside it, and a link with a query", () => {
    expect(categoryOf("/ops/finance/ish-haqi", OPS_CATEGORIES)?.category.id).toBe("finance");
    expect(categoryOf("/ops/finance/qarzdorlar?page=2", OPS_CATEGORIES)?.item.label).toBe("Qarzdorlar");
    expect(categoryOf("/ops/classrooms/12", OPS_CATEGORIES)?.item.label).toBe("Guruhlar");
    expect(categoryOf("/ops/classrooms?status=active", OPS_CATEGORIES)?.category.id).toBe("groups");
    expect(categoryOf("/ops/timetable", OPS_CATEGORIES)?.item.label).toBe("Dars jadvali");
    expect(categoryOf("/ops/sms/campaigns/7", OPS_CATEGORIES)?.category.id).toBe("settings");
    expect(categoryOf("/ops", OPS_CATEGORIES)?.category.id).toBe("dashboard");
  });

  it("has nothing for a page the map does not list", () => {
    expect(categoryOf("/ops/users", OPS_CATEGORIES)).toBeNull();
    // The old one-page Moliya only redirects now.
    expect(categoryOf("/ops/finance", OPS_CATEGORIES)).toBeNull();
    expect(categoryOf("/ops/shopping", OPS_CATEGORIES)).toBeNull();
  });
});

describe("crumbsFor", () => {
  const opts = { categories: OPS_CATEGORIES, root: "/ops", rootLabel: "Admin" };
  const words = (c: { label: string }[]) => c.map((x) => x.label);

  it("is page › the open tab", () => {
    const crumbs = crumbsFor("/ops/sms", { ...opts, tab: "journal" });
    expect(words(crumbs)).toEqual(["SMS", "Jurnal"]);
    expect(crumbs.map((c) => c.href)).toEqual(["/ops/sms", undefined]);
  });

  it("names the first tab when none is chosen, and prefers the page's own published tabs", () => {
    expect(words(crumbsFor("/ops/sms", opts))).toEqual(["SMS", "Umumiy"]);
    expect(words(crumbsFor("/ops/finance/kassa", { ...opts, tabs: [{ id: "x", label: "Published" }], tab: "x" }))).toEqual(["Kassa", "Published"]);
    // A first tab named like its page is not said twice: "Kassa", never "Kassa › Kassa".
    expect(words(crumbsFor("/ops/finance/kassa", { ...opts, tabs: [{ id: "kassa", label: "Kassa" }, { id: "u", label: "Umumiy" }], tab: "kassa" }))).toEqual(["Kassa"]);
    expect(words(crumbsFor("/ops/finance/kassa", { ...opts, tabs: [{ id: "kassa", label: "Kassa" }, { id: "u", label: "Umumiy" }], tab: "u" }))).toEqual(["Kassa", "Umumiy"]);
  });

  it("is just the page for a page without tabs", () => {
    const crumbs = crumbsFor("/ops/students", opts);
    expect(words(crumbs)).toEqual(["Talabalar"]);
    expect(crumbs[0].href).toBeUndefined();
  });

  it("names the open record when it is known, else stops at its page", () => {
    expect(words(crumbsFor("/ops/classrooms/12", { ...opts, detail: "Middle M5" }))).toEqual(["Guruhlar", "Middle M5"]);
    expect(words(crumbsFor("/ops/classrooms/12", opts))).toEqual(["Guruhlar"]);
  });

  it("puts a page reached from another under it: Guruhlar › Dars jadvali", () => {
    const crumbs = crumbsFor("/ops/timetable", opts);
    expect(words(crumbs)).toEqual(["Guruhlar", "Dars jadvali"]);
    expect(crumbs[0].href).toBe("/ops/classrooms");
  });

  it("is just Bugun on the dashboard", () => {
    expect(words(crumbsFor("/ops", opts))).toEqual(["Bugun"]);
  });

  it("keeps Admin › <page> for a page the map does not list, named in Uzbek", () => {
    expect(crumbsFor("/ops/users", opts)).toEqual([{ label: "Admin", href: "/ops" }, { label: "Foydalanuvchilar" }]);
    expect(words(crumbsFor("/ops/assignments", opts))).toEqual(["Admin", "Uy vazifalari"]);
    expect(words(crumbsFor("/ops/design", opts))).toEqual(["Admin", "Dizayn"]);
  });
});

describe("sectionLabel", () => {
  it("names a section after its nav item", () => {
    expect(sectionLabel("/ops")).toBe("Bugun");
    expect(sectionLabel("/ops/students")).toBe("Talabalar");
    expect(sectionLabel("/ops/public")).toBe("Ommaviy foydalanuvchilar");
    expect(sectionLabel("/ops/finance/ish-haqi")).toBe("Ish haqi");
    expect(sectionLabel("/ops/finance/bonus-jarima")).toBe("Bonus va jarima");
    // The old address, which only redirects.
    expect(sectionLabel("/ops/finance")).toBe("Moliya");
    expect(sectionLabel("/ops/sms")).toBe("SMS");
    expect(sectionLabel("/ops/sms/campaigns/7")).toBe("SMS");
    expect(sectionLabel("/ops/mock-sessions")).toBe("Mock imtihonlar");
  });

  it("resolves a deeper path to its section", () => {
    expect(sectionLabel("/ops/classrooms/12")).toBe("Guruhlar");
    expect(sectionLabel("/ops/journals/3/lessons/9")).toBe("Jurnallar");
    expect(sectionLabel("/ops/students/42/edit")).toBe("Talabalar");
    expect(sectionFor("/ops/classrooms/12")).toEqual({ href: "/ops/classrooms", label: "Guruhlar" });
  });

  it("does not let a look-alike prefix match", () => {
    expect(sectionLabel("/ops/shopping")).toBe("Shopping");
    expect(sectionFor("/ops/shopping")?.href).toBe("/ops/shopping");
  });

  it("names an ops page the nav does not list in Uzbek", () => {
    expect(sectionLabel("/ops/users")).toBe("Foydalanuvchilar");
    expect(sectionLabel("/ops/users/5")).toBe("Foydalanuvchilar");
    expect(sectionFor("/ops/users/5")).toEqual({ href: "/ops/users", label: "Foydalanuvchilar" });
  });

  it("has nothing to say outside the console", () => {
    expect(sectionLabel("/login")).toBeNull();
    expect(sectionLabel("/")).toBeNull();
  });
});

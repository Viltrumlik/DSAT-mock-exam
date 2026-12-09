/**
 * The consoles' frame. The admin console (console-uz/PLAN.md, owner 2026-12-02): lc-up's 96 px rail of places with a
 * flyout per place, lc-up's top bar, the phone's tabs with Yana — all in Uzbek, every page and role rule as before,
 * counts only on verdicts. The builder: the light sidebar that folds to icons and its English bar, exactly as before.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, TEACHER_ME } from "@/features/ops/testing/me";

const logout = vi.fn();
const get = vi.fn();
const push = vi.fn();
let mockPath = "/ops/students";
let mockSearch = "";

vi.mock("@/lib/api", () => ({
  authApi: { logout: (...args: unknown[]) => logout(...args) },
  default: { get: (...args: unknown[]) => get(...args) },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => mockPath,
  useSearchParams: () => new URLSearchParams(mockSearch),
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
}));

const { OpsShell } = await import("../OpsShell");
const { BUILDER_CONSOLE } = await import("@/features/builderShell/builderNav");

const SUPER_ADMIN = { id: 1, role: "super_admin", permissions: ["*"], first_name: "Aziza", last_name: "Karimova" };
// As GET /users/me/ gives them since the CRM permissions: the administrator holds every CRM permission, a teacher none.
const ADMIN = { id: 2, role: "admin", permissions: ADMIN_ME.permissions, username: "desk1" };
const TEACHER = { id: 3, role: "teacher", permissions: TEACHER_ME.permissions, username: "t1" };

const followups = (pending: number) => ({
  data: { free_trial_lessons: 1, trials: [], not_on_list: [], pending },
});

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;

function tree(pathname: string, me: Record<string, unknown>, config?: typeof BUILDER_CONSOLE, page: React.ReactNode = <p>page body</p>) {
  return (
    <QueryClientProvider client={client}>
      <OpsShell pathname={pathname} me={me} config={config}>
        {page}
      </OpsShell>
    </QueryClientProvider>
  );
}

function render(pathname: string, me: Record<string, unknown>, config?: typeof BUILDER_CONSOLE, page?: React.ReactNode, search = "") {
  mockPath = pathname;
  mockSearch = search;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(tree(pathname, me, config, page));
  });
}

/** The same shell, now at another address (a navigation, without remounting). */
function go(pathname: string, me: Record<string, unknown>) {
  mockPath = pathname;
  act(() => {
    root.render(tree(pathname, me));
  });
}

/** The queries start on mount and resolve a tick later; let both happen before asserting. */
async function settle() {
  for (let tick = 0; tick < 4; tick++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const DEBTORS_URL = "/lcup/finance/debtors/";
const debtorCalls = () => get.mock.calls.filter(([url]) => url === DEBTORS_URL);
const shell = () => container.firstElementChild as HTMLElement;
const rail = () => container.querySelector("#ops-rail") as HTMLElement;
const sidebar = () => container.querySelector("#ops-sidebar") as HTMLElement;
const tabbar = () => container.querySelector("#ops-tabbar") as HTMLElement;
const place = (id: string) => rail().querySelector<HTMLElement>(`[data-rail-item="${id}"]`);
const places = () => [...rail().querySelectorAll<HTMLElement>("[data-rail-item]")].map((el) => el.textContent?.replace(/\d+$/, ""));
const flyout = () => rail().querySelector<HTMLElement>('[role="menu"]');
const flyoutLinks = () => [...(flyout()?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]') ?? [])].map((a) => [a.textContent, a.getAttribute("href")]);
const item = (href: string) => sidebar().querySelector<HTMLAnchorElement>(`a[data-nav-item="${href}"]`);
const pageCrumbs = () => container.querySelector('nav[aria-label="Joylashuv"] ol')?.textContent ?? null;
const builderCrumbs = () => (container.querySelector('nav[aria-label="Breadcrumb"] ol') as HTMLElement).textContent;
const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label);
const captions = () => [...sidebar().querySelectorAll("div.uppercase")].map((d) => d.textContent);
const options = () => [...document.body.querySelectorAll('[role="option"]')].map((o) => o.textContent ?? "");
const closePalette = () =>
  act(() => {
    document.body.querySelector('[role="combobox"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
const key = (k: string, target: EventTarget = document) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
const click = (el: Element | null | undefined) =>
  act(() => {
    (el as HTMLElement).click();
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.clear();
  logout.mockReset();
  push.mockReset();
  get.mockReset();
  get.mockImplementation(async () => followups(0));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("lc-up's rail", () => {
  it("lists lc-up's places in lc-up's order, with Ta'lim after Market, and no sidebar", () => {
    render("/ops/students", SUPER_ADMIN);
    expect(rail().getAttribute("aria-label")).toBe("Admin bo'limlari");
    expect(places()).toEqual(["Dashboard", "Talabalar", "Guruhlar", "Moliya", "Sozlamalar", "Hisobotlar", "Arxiv", "Market", "Ta'lim"]);
    expect(rail().className).toContain("w-24");
    expect(rail().className).toContain("fixed");
    expect(sidebar()).toBeNull();
    expect(container.textContent).toContain("page body");
  });

  it("makes a one-page place a plain link and a place with more a menu button with ›", () => {
    render("/ops/students", SUPER_ADMIN);
    for (const [id, href] of [
      ["dashboard", "/ops"],
      ["groups", "/ops/classrooms"],
      ["market", "/ops/shop"],
    ]) {
      expect(place(id)!.tagName).toBe("A");
      expect(place(id)!.getAttribute("href")).toBe(href);
    }
    // Arxiv opens a flyout of its kinds, as lc-up's does; Moliya of its seven pages (part 3).
    for (const id of ["students", "finance", "settings", "reports", "archive", "learning"]) {
      expect(place(id)!.tagName).toBe("BUTTON");
      expect(place(id)!.getAttribute("aria-haspopup")).toBe("menu");
      expect(place(id)!.getAttribute("aria-expanded")).toBe("false");
      expect(place(id)!.querySelector("svg.lucide-chevron-right")).not.toBeNull();
    }
    // Each place draws its lucide icon over its label.
    expect(place("finance")!.querySelector("svg.lucide-wallet")?.getAttribute("stroke-width")).toBe("1.7");
  });

  it("opens Moliya's flyout of lc-up's seven pages, in lc-up's order, and marks the open one", () => {
    render("/ops/finance/ish-haqi", ADMIN);
    expect(place("finance")!.getAttribute("aria-current")).toBe("true");
    click(place("finance"));
    expect(flyout()!.getAttribute("aria-label")).toBe("Moliya");
    expect(flyoutLinks()).toEqual([
      ["Kassa", "/ops/finance/kassa"],
      ["To'lovlar", "/ops/finance/tolovlar"],
      ["Qo'shimcha daromadlar", "/ops/finance/daromadlar"],
      ["Xarajatlar", "/ops/finance/xarajatlar"],
      ["Ish haqi", "/ops/finance/ish-haqi"],
      ["Qarzdorlar", "/ops/finance/qarzdorlar"],
      ["Bonus va jarima", "/ops/finance/bonus-jarima"],
    ]);
    expect(flyout()!.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/ops/finance/ish-haqi");
  });

  it("opens Arxiv's flyout of its kinds — the archive's tabs — and marks the open one", () => {
    render("/ops/archive", ADMIN, undefined, undefined, "tab=groups");
    expect(place("archive")!.getAttribute("aria-current")).toBe("true");
    click(place("archive"));
    expect(flyout()!.getAttribute("aria-label")).toBe("Arxiv");
    expect(flyoutLinks()).toEqual([
      ["Talabalar", "/ops/archive?tab=students"],
      ["Guruhlar", "/ops/archive?tab=groups"],
    ]);
    expect(flyout()!.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/ops/archive?tab=groups");
    click(place("archive"));
    // With no tab in the address the archive opens on Talabalar, and the flyout says so.
    go("/ops/students", ADMIN);
    mockSearch = "";
    go("/ops/archive", ADMIN);
    click(place("archive"));
    expect(flyout()!.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/ops/archive?tab=students");
  });

  it("fills the place the page sits in, nested pages and Dars jadvali included", () => {
    render("/ops/students/42", ADMIN);
    expect(place("students")!.getAttribute("aria-current")).toBe("true");
    expect(place("students")!.className).toContain("bg-ms-primary");
    go("/ops/classrooms/12", ADMIN);
    expect(place("groups")!.getAttribute("aria-current")).toBe("page");
    expect(place("students")!.getAttribute("aria-current")).toBeNull();
    go("/ops/timetable", ADMIN);
    expect(place("groups")!.getAttribute("aria-current")).toBe("page");
  });

  it("opens a flyout with the place's groups under lc-up's nested headings, focus on its first page", () => {
    render("/ops/sms", SUPER_ADMIN);
    click(place("settings"));
    expect(place("settings")!.getAttribute("aria-expanded")).toBe("true");
    expect(place("settings")!.getAttribute("aria-controls")).toBe(flyout()!.id);
    expect(flyout()!.getAttribute("aria-label")).toBe("Sozlamalar");
    // lc-up's order: Umumiy sozlamalar on its own (its group named after the place), then the headings.
    expect([...flyout()!.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual(["Sozlamalar", "Ofis", "O'quv bo'limi", "SMS", "Tizim"]);
    expect(flyout()!.textContent).toContain("O'quv bo'limi");
    expect(flyoutLinks()).toEqual([
      ["Umumiy sozlamalar", "/ops/settings/umumiy"],
      ["Lavozimlar", "/ops/settings/lavozimlar"],
      ["Xodimlar", "/ops/staff"],
      ["Xonalar", "/ops/settings/xonalar"],
      ["Bayram kunlari", "/ops/settings/bayram-kunlari"],
      ["To'lov turlari", "/ops/settings/tolov-turlari"],
      ["Sabablar", "/ops/settings/sabablar"],
      ["Teglar", "/ops/settings/teglar"],
      ["Chegirma turlari", "/ops/settings/chegirma-turlari"],
      ["Ruxsatlar", "/ops/access"],
      ["Filiallar", "/ops/branches"],
      ["Kurslar", "/ops/settings/kurslar"],
      ["Ball va tangalar", "/ops/settings/ball-tangalar"],
      ["SMS", "/ops/sms"],
      ["SMS shablonlar", "/ops/settings/sms-shablonlar"],
      ["Avto SMS", "/ops/settings/avto-sms"],
      ["Support soatlari", "/ops/support"],
      ["lc-up bog'lanishi", "/ops/lcup"],
      ["Mobil ilova", "/ops/mobile"],
      ["E'lon yuborish", "/ops/broadcast"],
    ]);
    expect(flyout()!.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/ops/sms");
    expect(document.activeElement?.getAttribute("href")).toBe("/ops/settings/umumiy");
  });

  it("moves with the arrows, closes on Esc and gives focus back to its place", () => {
    render("/ops/students", SUPER_ADMIN);
    click(place("students"));
    expect(flyoutLinks().map(([label]) => label)).toEqual(["Talabalar", "Demo darslar", "Ommaviy foydalanuvchilar"]);
    key("ArrowDown", document.activeElement!);
    expect(document.activeElement?.getAttribute("href")).toBe("/ops/trials");
    key("End", document.activeElement!);
    expect(document.activeElement?.getAttribute("href")).toBe("/ops/public");
    key("ArrowDown", document.activeElement!);
    expect(document.activeElement?.getAttribute("href")).toBe("/ops/students");
    key("Escape", document.activeElement!);
    expect(flyout()).toBeNull();
    expect(place("students")!.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(place("students"));
  });

  it("opens from the keyboard with ↓ on its place", () => {
    render("/ops/students", SUPER_ADMIN);
    act(() => place("learning")!.focus());
    key("ArrowDown", place("learning")!);
    expect(flyout()!.getAttribute("aria-label")).toBe("Ta'lim");
    expect(document.activeElement?.getAttribute("href")).toBe("/ops/journals");
  });

  it("closes on a click outside, on choosing a page, and on going anywhere", () => {
    render("/ops/students", SUPER_ADMIN);
    click(place("learning"));
    expect(flyout()).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(flyout()).toBeNull();

    click(place("learning"));
    click(flyout()!.querySelector('a[href="/ops/events"]'));
    expect(flyout()).toBeNull();

    click(place("settings"));
    expect(flyout()).not.toBeNull();
    go("/ops/staff", SUPER_ADMIN);
    expect(flyout()).toBeNull();
  });

  it("opens one flyout at a time, and a second click on its place closes it", () => {
    render("/ops/students", SUPER_ADMIN);
    click(place("students"));
    click(place("settings"));
    expect(flyout()!.getAttribute("aria-label")).toBe("Sozlamalar");
    expect(place("students")!.getAttribute("aria-expanded")).toBe("false");
    click(place("settings"));
    expect(flyout()).toBeNull();
  });

  it("opens Hisobotlar's flyout of the reports under lc-up's group captions; Xodimlar faolligi is the owner's", () => {
    const captionsOf = () => [...(flyout()?.querySelectorAll<HTMLElement>('[role="group"]') ?? [])].map((g) => g.getAttribute("aria-label"));
    render("/ops/reports/guruh-dolzarbligi", SUPER_ADMIN);
    expect(place("reports")!.getAttribute("aria-current")).toBe("true");
    expect(place("reports")!.querySelector("svg.lucide-chart-column")).not.toBeNull();
    click(place("reports"));
    expect(flyout()!.getAttribute("aria-label")).toBe("Hisobotlar");
    expect(captionsOf()).toEqual(["Moliyaviy", "O'quvchilar", "O'qituvchilar", "Kommunikatsiya", "Tizim"]);
    for (const caption of ["Moliyaviy", "O'quvchilar", "O'qituvchilar", "Kommunikatsiya", "Tizim"]) expect(flyout()!.textContent).toContain(caption);
    expect(flyoutLinks()).toHaveLength(19);
    expect(flyoutLinks()).toContainEqual(["Xodimlar faolligi", "/ops/reports/xodimlar-faolligi"]);
    expect(flyout()!.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/ops/reports/guruh-dolzarbligi");
    // A desk admin holding every CRM permission gets the other 18, and no Tizim heading.
    render("/ops/classrooms", ADMIN);
    click(place("reports"));
    expect(captionsOf()).toEqual(["Moliyaviy", "O'quvchilar", "O'qituvchilar", "Kommunikatsiya"]);
    expect(flyoutLinks()).toHaveLength(18);
    expect(flyoutLinks().map(([, href]) => href)).not.toContain("/ops/reports/xodimlar-faolligi");
  });

  it("keeps from a desk admin the pages the desk may not open", () => {
    render("/ops/classrooms", ADMIN);
    expect(places()).toEqual(["Dashboard", "Talabalar", "Guruhlar", "Moliya", "Sozlamalar", "Hisobotlar", "Arxiv", "Market", "Ta'lim"]);
    click(place("learning"));
    expect(flyoutLinks()).toEqual([
      ["Tadbirlar", "/ops/events"],
      ["Telegram postlar", "/ops/telegram-posts"],
    ]);
    click(place("settings"));
    expect(flyoutLinks().map(([label]) => label)).not.toContain("Mobil ilova");
    expect(flyoutLinks().map(([label]) => label)).not.toContain("E'lon yuborish");
    // Umumiy sozlamalar and Lavozimlar are the owner's (manage_staff): the flyout opens on Ofis.
    expect(flyoutLinks().map(([label]) => label)).not.toContain("Umumiy sozlamalar");
    expect(flyoutLinks().map(([label]) => label)).not.toContain("Lavozimlar");
    expect(flyoutLinks()[0]).toEqual(["Xodimlar", "/ops/staff"]);
  });

  it("keeps a teacher's own pages and drops the desk's", () => {
    render("/ops/journals", TEACHER);
    expect(places()).toEqual(["Dashboard", "Sozlamalar", "Ta'lim"]);
    expect(place("learning")!.getAttribute("aria-current")).toBe("true");
    expect(place("finance")).toBeNull();
  });

  it("never folds: no fold button, and [ does nothing", () => {
    render("/ops/students", ADMIN);
    expect(button("Collapse the sidebar")).toBeUndefined();
    expect(shell().hasAttribute("data-sidebar")).toBe(false);
    key("[");
    expect(window.localStorage.getItem("mastersat.ops.sidebar.v2.folded")).toBeNull();
  });
});

describe("counts, only on verdicts", () => {
  it("draws no count on lc-up's rail, not even while Needs you and the debtors wait (they stay on the pages)", async () => {
    get.mockImplementation(async (url: string) => (url === DEBTORS_URL ? { data: [{ link_id: 1 }, { link_id: 2 }, { link_id: 3 }] } : followups(3)));
    render("/ops/students", ADMIN);
    await settle();
    expect(debtorCalls().length).toBeGreaterThan(0);
    expect(rail().querySelector("[data-nav-count]")).toBeNull();
    expect(place("dashboard")!.textContent).toBe("Dashboard");
    expect(place("finance")!.textContent).toBe("Moliya");
    expect(place("finance")!.hasAttribute("aria-label")).toBe(false);
    click(place("settings"));
    expect(flyout()!.querySelector("[data-nav-count]")).toBeNull();
  });

  it("draws nothing when nothing waits", async () => {
    get.mockImplementation(async (url: string) => (url === DEBTORS_URL ? { data: [] } : followups(0)));
    render("/ops/students", ADMIN);
    await settle();
    expect(rail().querySelector("[data-nav-count]")).toBeNull();
  });

  it("never asks for the debtors without view_money", async () => {
    render("/ops", TEACHER);
    await settle();
    expect(debtorCalls()).toHaveLength(0);
    act(() => root.unmount());
    root = createRoot(container);
    render("/builder", SUPER_ADMIN, BUILDER_CONSOLE);
    await settle();
    expect(debtorCalls()).toHaveLength(0);
  });
});

describe("lc-up's top bar", () => {
  const header = () => container.querySelector('header[data-topbar="lcup"]') as HTMLElement;

  it("runs logo · Qidirish · Bo'limlar ⌘K · + Yangi · Dars jadvali · the person, with no bell", () => {
    render("/ops/students", ADMIN);
    const logo = header().querySelector<HTMLAnchorElement>("a[data-brand-logo]")!;
    expect(logo.getAttribute("href")).toBe("/ops");
    expect(logo.getAttribute("aria-label")).toBe("MasterSAT Admin — bosh sahifa");
    expect(logo.querySelector("img")?.getAttribute("src")).toBe("/images/logo.png");
    const order = [...header().querySelectorAll<HTMLElement>("a[data-brand-logo], button[data-search], button[aria-keyshortcuts], button[aria-haspopup], a[aria-label='Dars jadvali']")].map(
      (el) => el.getAttribute("data-search") ?? el.getAttribute("aria-label") ?? el.textContent?.trim(),
    );
    expect(order).toEqual(["MasterSAT Admin — bosh sahifa", "data", "Bo'limlar (⌘K)", "Yangi", "Dars jadvali", expect.stringMatching(/^desk1, Administrator/)]);
    expect(header().className).toContain("h-[66px]");
    expect(header().querySelector('[aria-label*="Needs you"], [aria-label*="Notifications"]')).toBeNull();
  });

  it("has lc-up's two searches: Qidirish (people, groups, phones) and Bo'limlar ⌘K (pages)", () => {
    render("/ops/students", ADMIN);
    const data = header().querySelector<HTMLButtonElement>('button[data-search="data"]')!;
    expect(data.textContent).toBe("Qidirish");
    expect(data.getAttribute("aria-label")).toBe("Qidirish: talabalar, guruhlar, telefonlar");
    click(data);
    expect(document.body.querySelector('[role="combobox"]')?.getAttribute("placeholder")).toBe("Qidirish: talabalar, guruhlar, telefonlar…");
    // The data search offers no pages: it looks people and groups up on the server.
    expect(options().some((o) => o.includes("Moliya") || o.includes("Talabalar"))).toBe(false);
    closePalette();

    click(button("Bo'limlar (⌘K)"));
    expect(document.body.querySelector('[role="combobox"]')?.getAttribute("placeholder")).toBe("Bo'lim nomini yozing…");
    expect(options().some((o) => o.includes("Talabalar"))).toBe(true);
    expect(options().some((o) => o.includes("E'lon yuborish"))).toBe(false);
    expect([...document.body.querySelectorAll('[role="listbox"] [role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual(["Sahifalar", "Amallar"]);
    expect(options()).toEqual(expect.arrayContaining([expect.stringContaining("Yorug' mavzu")]));
    // A page in a nested heading says where it sits.
    expect(options().find((o) => o.startsWith("Xodimlar"))).toContain("Sozlamalar › Ofis");
    closePalette();
  });

  it("offers + Yangi with what this person may create, and the timetable", () => {
    render("/ops/students", ADMIN);
    const newButton = [...header().querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Yangi")!;
    click(newButton);
    const links = [...document.body.querySelectorAll('[role="menu"][aria-label="Yangi yaratish"] a')].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toEqual([
      ["Yangi guruh", "/ops/classrooms?new=1"],
      ["SMS kampaniya", "/ops/sms/campaigns/new"],
    ]);
    expect(header().querySelector('a[aria-label="Dars jadvali"]')?.getAttribute("href")).toBe("/ops/timetable");
  });

  it("gives a teacher no + Yangi, no timetable and no data search for groups", () => {
    render("/ops/journals", TEACHER);
    expect([...header().querySelectorAll("button")].some((b) => b.textContent?.trim() === "Yangi")).toBe(false);
    expect(header().querySelector('a[aria-label="Dars jadvali"]')).toBeNull();
    expect(header().querySelector('button[data-search="data"]')?.getAttribute("aria-label")).toBe("Qidirish: talabalar, telefonlar");
  });

  it("has the person at the right, in Uzbek, with Chiqish in their menu", () => {
    render("/ops/students", SUPER_ADMIN);
    const person = header().querySelector<HTMLButtonElement>('button[aria-haspopup="menu"][aria-label^="Aziza Karimova"]')!;
    expect(person.getAttribute("aria-label")).toBe("Aziza Karimova, Super admin");
    click(person);
    const menu = header().querySelector('[role="menu"][aria-label="Hisob"]') as HTMLElement;
    expect(menu.textContent).toContain("Mavzu");
    expect(menu.textContent).toContain("Yorug'");
    expect(menu.textContent).not.toContain("Fold the menu");
    click(button("Chiqish"));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("has a skip link in Uzbek", () => {
    render("/ops/students", ADMIN);
    expect(container.querySelector('a[href="#ops-main"]')?.textContent).toBe("Asosiy qismga o'tish");
  });
});

describe("the breadcrumb under the bar", () => {
  it("shows the way back only when there is one: Guruhlar › Dars jadvali, SMS › Umumiy", () => {
    render("/ops/students", SUPER_ADMIN);
    expect(pageCrumbs()).toBeNull();
    go("/ops/timetable", SUPER_ADMIN);
    expect(pageCrumbs()).toBe("GuruhlarDars jadvali");
    expect(container.querySelector('nav[aria-label="Joylashuv"] a')?.getAttribute("href")).toBe("/ops/classrooms");
    go("/ops/sms", SUPER_ADMIN);
    expect(pageCrumbs()).toBe("SMSUmumiy");
  });

  it("keeps Admin › <page> for a page the map does not list, in Uzbek", () => {
    render("/ops/assignments", SUPER_ADMIN);
    expect(pageCrumbs()).toBe("AdminUy vazifalari");
  });
});

describe("keys", () => {
  it("G then a place's letter goes to its first page", () => {
    render("/ops/students", SUPER_ADMIN);
    key("g");
    key("s");
    // Sozlamalar opens on its first page, lc-up's Umumiy sozlamalar.
    expect(push).toHaveBeenCalledWith("/ops/settings/umumiy");
    key("g");
    key("u");
    expect(push).toHaveBeenLastCalledWith("/ops/classrooms");
    key("g");
    key("m");
    expect(push).toHaveBeenLastCalledWith("/ops/finance/kassa");
  });

  it("never jumps to a place the person cannot open", () => {
    render("/ops/journals", TEACHER);
    key("g");
    key("m");
    expect(push).not.toHaveBeenCalled();
  });

  it("lists the jumps in Uzbek in the shortcuts dialog", () => {
    render("/ops/students", SUPER_ADMIN);
    key("?");
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("Tezkor tugmalar");
    expect(dialog.textContent).toContain("G, keyin D Dashboard, T Talabalar, U Guruhlar, M Moliya, S Sozlamalar, H Hisobotlar, A Arxiv, K Market, L Ta'lim");
    expect(dialog.textContent).not.toContain("Fold the sidebar");
  });
});

describe("the phone", () => {
  it("has Dashboard, Talabalar, Guruhlar and Moliya as tabs with lc-up's icons, the rest under Yana", () => {
    render("/ops/students", SUPER_ADMIN);
    expect([...tabbar().querySelectorAll("a, button")].map((t) => t.textContent)).toEqual(["Dashboard", "Talabalar", "Guruhlar", "Moliya", "Yana"]);
    expect(tabbar().querySelector('[aria-current="page"]')?.textContent).toBe("Talabalar");
    expect(tabbar().querySelector('a[href="/ops/finance/kassa"] svg.lucide-wallet')).not.toBeNull();
    expect(tabbar().getAttribute("aria-label")).toBe("Admin bo'limlari");
  });

  it("opens Yana's sheet with every other page under its place and heading, and closes on Escape", () => {
    render("/ops/sms", SUPER_ADMIN);
    expect(button("Yana", tabbar())!.getAttribute("aria-current")).toBe("true");
    click(button("Yana", tabbar()));
    const more = container.querySelector('[role="dialog"][aria-label="Boshqa bo\'limlar"]') as HTMLElement;
    // Moliya's tab opens Kassa; its other six pages wait here.
    expect([...more.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Talabalar", "Moliya", "Sozlamalar", "Hisobotlar", "Arxiv", "Market", "Ta'lim"]);
    expect(more.querySelector('a[href="/ops/finance/qarzdorlar"]')).not.toBeNull();
    expect([...more.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Ofis", "O'quv bo'limi", "SMS", "Tizim", "Moliyaviy", "O'quvchilar", "O'qituvchilar", "Kommunikatsiya", "Tizim"]);
    expect(more.querySelector('a[href="/ops/reports/xodimlar-faolligi"]')).not.toBeNull();
    expect(more.querySelector('a[href="/ops/archive"]')).not.toBeNull();
    expect(more.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/ops/sms");
    key("Escape");
    expect(container.querySelector('[role="dialog"][aria-label="Boshqa bo\'limlar"]')).toBeNull();
  });
});

describe("the builder keeps its own frame", () => {
  it("renders the light sidebar, not lc-up's rail, with its sections, name and home", () => {
    render("/builder/question-bank/new", SUPER_ADMIN, BUILDER_CONSOLE);
    expect(rail()).toBeNull();
    expect(sidebar().getAttribute("aria-label")).toBe("Builder sections");
    expect(captions()).toEqual(["Learning", "Simulation", "Archive"]);
    expect(sidebar().querySelector('a[aria-label="MasterSAT Builder — home"]')?.getAttribute("href")).toBe("/builder");
    // A question's own page lights the Question bank.
    expect(sidebar().querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/builder/question-bank");
    expect(builderCrumbs()).toBe("Question bank");
    expect(container.querySelector('header[data-topbar="lcup"]')).toBeNull();
    expect(container.querySelector('a[href="#ops-main"]')?.textContent).toBe("Skip to content");
    expect(item("/builder/sets")!.querySelector<HTMLElement>("span[aria-hidden]")!.style.backgroundColor).not.toBe("");
  });

  it("folds to icons with its button and opens again with [ — remembered, and never while typing", () => {
    render("/builder/sets", SUPER_ADMIN, BUILDER_CONSOLE);
    expect(sidebar().getAttribute("data-folded")).toBeNull();
    act(() => button("Collapse the sidebar")!.click());
    expect(sidebar().getAttribute("data-folded")).toBe("true");
    expect(window.localStorage.getItem("mastersat.builder.sidebar.v2.folded")).toBe("1");
    expect(window.localStorage.getItem("mastersat.ops.sidebar.v2.folded")).toBeNull();
    // Folded, a page keeps its name for screen readers and as a tooltip.
    expect(item("/builder/sets")!.getAttribute("aria-label")).toBe("Assessments");
    expect(captions()).toEqual([]);

    const input = document.createElement("input");
    container.appendChild(input);
    key("[", input);
    expect(sidebar().getAttribute("data-folded")).toBe("true");
    key("[");
    expect(sidebar().getAttribute("data-folded")).toBeNull();
    expect(window.localStorage.getItem("mastersat.builder.sidebar.v2.folded")).toBe("0");
  });

  it("still renders, open, when storage throws", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      render("/builder", SUPER_ADMIN, BUILDER_CONSOLE);
      expect(sidebar().getAttribute("data-folded")).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("switches console from the name under the logo — never for a test admin, whom AuthGuard keeps to the Builder", () => {
    render("/builder", SUPER_ADMIN, BUILDER_CONSOLE);
    act(() => button("Builder console — switch", sidebar())!.click());
    const menu = sidebar().querySelector('[role="menu"][aria-label="Console"]') as HTMLElement;
    expect(menu.querySelector('[aria-current="true"]')?.textContent).toBe("Builder");

    act(() => root.unmount());
    root = createRoot(container);
    render("/builder", { role: "test_admin", permissions: ["*"], username: "author1" }, BUILDER_CONSOLE);
    expect(button("Builder console — switch", sidebar())).toBeUndefined();
    expect(sidebar().textContent).toContain("Builder");
  });

  it("wears the Builder temperature, on <html> too", () => {
    render("/builder", SUPER_ADMIN, BUILDER_CONSOLE);
    expect(shell().getAttribute("data-ms-temp")).toBe("builder");
    expect(shell().getAttribute("data-rail")).toBe("sidebar");
    expect(document.documentElement.getAttribute("data-ms-temp")).toBe("builder");
  });

  it("searches questions in English, and gives a test admin no Switch to Admin in ⌘K", () => {
    render("/builder", { role: "test_admin", permissions: ["*"], username: "author1" }, BUILDER_CONSOLE);
    expect(container.querySelector('header button[data-search="data"]')?.textContent).toBe("Search questions");
    act(() => button("Jump to a section")!.click());
    expect([...document.body.querySelectorAll('[role="listbox"] [role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual(["Pages", "Actions"]);
    expect(options().some((o) => o.includes("Light theme"))).toBe(true);
    expect(options().some((o) => o.includes("Switch to Admin"))).toBe(false);
    closePalette();
  });

  it("keeps its English person menu and phone tabs", () => {
    render("/builder", SUPER_ADMIN, BUILDER_CONSOLE);
    const person = container.querySelector<HTMLButtonElement>('header button[aria-haspopup="menu"][aria-label^="Aziza Karimova"]')!;
    click(person);
    expect(container.querySelector('[role="menu"][aria-label="Account"]')?.textContent).toContain("Fold the menu");
    expect(button("Log out")).toBeDefined();
    expect([...tabbar().querySelectorAll("a, button")].map((t) => t.textContent).at(-1)).toBe("More");
  });
});

describe("the console surface", () => {
  it("is `.ms` with the Admin temperature and lc-up's rail, put on <html> while mounted and taken off after", () => {
    render("/ops/students", SUPER_ADMIN);
    expect(shell().classList.contains("ms")).toBe(true);
    expect(shell().getAttribute("data-ms-temp")).toBe("admin");
    expect(shell().getAttribute("data-rail")).toBe("lcup");
    expect(document.documentElement.getAttribute("data-ms-temp")).toBe("admin");
    act(() => root.unmount());
    expect(document.documentElement.hasAttribute("data-ms-temp")).toBe(false);
    root = createRoot(container);
  });

  it("says the page is Uzbek while the admin console is mounted, and leaves the builder's language alone", () => {
    document.documentElement.setAttribute("lang", "en");
    render("/ops/students", SUPER_ADMIN);
    expect(document.documentElement.getAttribute("lang")).toBe("uz");
    act(() => root.unmount());
    expect(document.documentElement.getAttribute("lang")).toBe("en");
    root = createRoot(container);
    render("/builder", SUPER_ADMIN, BUILDER_CONSOLE);
    expect(document.documentElement.getAttribute("lang")).toBe("en");
  });
});

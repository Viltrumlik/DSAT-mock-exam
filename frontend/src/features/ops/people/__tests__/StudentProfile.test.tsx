/**
 * A centre student's page in lc-up's shape (StudentProfile board, 22 Nov 2026): the left card (photo, name, ✎, ID,
 * the signed balance, Take payment, SMS, ⋮ and the facts), and lc-up's tabs on the right in lc-up's order, then
 * Attendance and Security. Every part of the old page is still reachable: the forms behind ✎, the account actions
 * behind ⋮, Results split into Exams / Exercises / Coins, the lc-up link on Payments.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ me: undefined as Record<string, unknown> | undefined }));
vi.mock("@/hooks/useMe", async (importOriginal) => {
  const { ADMIN_ME } = await import("@/features/ops/testing/me");
  return { ...(await importOriginal<typeof import("@/hooks/useMe")>()), useMe: () => ({ me: session.me ?? ADMIN_ME }) };
});

import type { PersonCore } from "../personApi";

const get = vi.fn();
const patch = vi.fn();
const post = vi.fn();
const toast = vi.fn();
const replace = vi.fn();
let search = "";

vi.mock("@/lib/api", () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    patch: (...a: unknown[]) => patch(...a),
    post: (...a: unknown[]) => post(...a),
  },
}));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push: toast }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/ops/students/7",
}));

const { PersonPage } = await import("../PersonPage");

function core(over: Partial<PersonCore> = {}): PersonCore {
  return {
    id: 7,
    section: "students",
    avatar_url: null,
    glance: { attendance_rate: 50, homework: { completed: 3, total: 4 }, mocks_taken: 0, last_mock_total: null },
    one_time_password: null,
    username: "aziz",
    first_name: "Aziz",
    last_name: "Tursunov",
    name: "Aziz Tursunov",
    email: "",
    email_verified: false,
    phone: "998901234567",
    parent: { name: "Karim", phone: "998903001172" },
    role: "student",
    subject: "",
    status: "centre",
    is_frozen: false,
    frozen_reason: null,
    date_joined: "2026-09-01T10:00:00+05:00",
    last_seen: null,
    attempt_count: 0,
    telegram_linked: false,
    lcup_created: true,
    sat: { exam_date: "2026-12-05", target_score: 1400, target_english: null, target_math: null },
    groups: [
      {
        id: 59,
        name: "Junior G21 Math",
        subject: "MATH",
        teacher: "Vali Aliyev",
        joined_at: "2026-09-02T10:00:00+05:00",
        lcup_managed: true,
        level: "junior",
        lesson_days: "ODD",
        lesson_time: "16:00-18:00",
        monthly_price: 500000,
        start_date: "2026-09-01",
        seat_status: "active",
        seat_start_date: "2026-09-03",
      },
    ],
    past_groups: [],
    open_classes: [{ id: 3, name: "Own class" }],
    lcup: {
      linked: true,
      balance: -250000,
      debt: 250000,
      updated_at: "2026-10-15T09:00:00+05:00",
      frozen_for_debt: false,
      debt_notice: true,
      freeze_day: 6,
      monthly_cost: 500000,
      groups: [{ name: "G21", monthly_cost: 500000 }],
      payments: [],
      status: "created",
      lcup_student_id: 1,
      exempt: false,
      freeze_on: false,
      phone_prompt: null,
    },
    ledger: null,
    seats_open: false,
    coins: null,
    duplicates: [],
    staff: null,
    ...over,
  };
}

const RESULTS = {
  homework: [{ class_id: 59, class_name: "Junior G21 Math", rate: 75, completed: 3, total: 4 }],
  overdue: [],
  assessments: [],
  mocks: [{ title: "Mock 3", english: 600, math: 650, total: 1250, at: "2026-10-01T10:00:00+05:00" }],
  practice: [],
  midterms: [],
  events: [],
  rewards: { xp: 120, coins: 9 },
};

const PARTS: Record<string, unknown> = {
  attendance: { classes: [], recent: [] },
  results: RESULTS,
  security: { sessions: [], telegram_linked: false, email_verified: false, last_password_change: null },
  history: { items: [], truncated: false },
  purchases: {
    orders: [
      { id: 1, item: "Notebook", currency: "COIN", price: 3, status: "FULFILLED", status_label: "Handed over", note: "", at: "2026-10-02T10:00:00+05:00", settled_at: null },
    ],
    truncated: false,
  },
};

const CORE_URL = "/users/admin/people/7/";

const ACCOUNT = {
  id: 5,
  name: "Tursunov Aziz",
  phone: "",
  balance: -250000,
  seats: [
    { id: 11, group_name: "Junior G21 Math", state: "active", price: 500000, personal_price: null, price_changes: [] },
    { id: 12, group_name: "English G4", state: "active", price: 400000, personal_price: 300000, price_changes: [
      { at: "2026-10-03T10:00:00+05:00", old_price: null, new_price: 300000, reason: "sibling", by: "boss" },
    ] },
  ],
  rows: [],
  payments_open: true,
};

function route(person: PersonCore, overrides: Record<string, () => Promise<unknown>> = {}) {
  get.mockImplementation((url: string) => {
    if (overrides[url]) return overrides[url]();
    if (url === CORE_URL) return Promise.resolve({ data: person });
    if (url === "/billing/accounts/5/") return Promise.resolve({ data: ACCOUNT });
    if (url === "/billing/discounts/") return Promise.resolve({ data: { rows: [] } });
    const part = /^\/users\/admin\/people\/7\/(\w+)\/$/.exec(url)?.[1];
    if (part && part in PARTS) return Promise.resolve({ data: PARTS[part] });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

// The card's own tags (Sozlamalar › Teglar) and the ESLATMA card's notes are read with the card, not by a tab.
const CARD_TAGS_URL = "/office/students/7/tags/";
const CARD_NOTES_URL = "/office/notes/?student=7";
const partCalls = () =>
  get.mock.calls.map(([url]) => url as string).filter((url) => url !== CORE_URL && url !== CARD_TAGS_URL && url !== CARD_NOTES_URL);

let host: HTMLElement;
let root: Root;

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function renderPage(query = "") {
  search = query;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <PersonPage section="students" id={7} />
      </QueryClientProvider>,
    ),
  );
  await settle();
}

function remount() {
  act(() => root.unmount());
  root = createRoot(host);
  get.mockClear();
}

const box = (title: string, scope: ParentNode = document.body) =>
  ([...scope.querySelectorAll("section")].find((s) => s.getAttribute("aria-label") === title) as HTMLElement | undefined) ?? null;
const tabName = (t: Element) => {
  const c = t.cloneNode(true) as Element;
  c.querySelectorAll("[data-tab-count]").forEach((n) => n.remove());
  return c.textContent?.trim();
};
const tabLabels = () => [...host.querySelectorAll('[role="tab"]')].map(tabName);
const tab = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => tabName(t) === label);
const button = (scope: ParentNode, text: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const card = () => host.querySelector('aside[aria-label="Talaba"]') as HTMLElement;
const sheet = () => [...document.body.querySelectorAll('[role="dialog"]')].pop() as HTMLElement | undefined;

async function click(el: Element | null | undefined) {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
}

/** Opens a ⋮ and picks the item whose name starts with `label`. */
async function menuPick(menuLabel: string, label: string, scope: ParentNode = host) {
  await click(scope.querySelector(`button[aria-label="${menuLabel}"]`));
  const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.startsWith(label));
  expect(item, `menu item ${label}`).toBeTruthy();
  await click(item);
}

const menuItems = async (menuLabel: string, scope: ParentNode = host) => {
  await click(scope.querySelector(`button[aria-label="${menuLabel}"]`));
  const items = [...document.body.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent ?? "");
  await click(scope.querySelector(`button[aria-label="${menuLabel}"]`));
  return items;
};

function typeInto(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function labelled(scope: ParentNode, label: string): HTMLInputElement {
  const l = [...scope.querySelectorAll("label")].find((x) => x.textContent?.trim().startsWith(label))!;
  return document.getElementById(l.getAttribute("for")!) as HTMLInputElement;
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  get.mockReset();
  patch.mockReset();
  post.mockReset();
  toast.mockReset();
  replace.mockReset();
  search = "";
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  session.me = undefined;
});

describe("the tabs", () => {
  it("are lc-up's, in lc-up's order, then Performance, Attendance and Security; Groups opens first", async () => {
    route(core());
    await renderPage();
    expect(tabLabels()).toEqual([
      "Guruhlar", "To'lovlar", "Eslatma", "Chegirma", "Imtihonlar", "Tarix", "Xaridlar", "SMS", "Mashqlar", "Tanga/Kristal", "Performans", "Davomat", "Xavfsizlik",
    ]);
    expect(tab("Guruhlar")?.getAttribute("aria-selected")).toBe("true");
  });

  it("keep money and SMS to the viewers who hold them", async () => {
    session.me = { role: "teacher", permissions: ["view_people"] };
    route(core());
    await renderPage();
    expect(tabLabels()).not.toContain("To'lovlar");
    expect(tabLabels()).not.toContain("Chegirma");
    expect(tabLabels()).not.toContain("SMS");
    expect(card().textContent).not.toContain("Balans");
    expect(button(card(), "To'lov qabul qilish")).toBeUndefined();
    // No account actions: only what the old Groups tab offered everyone (the add picker).
    expect(await menuItems("Boshqa amallar")).toEqual(["Guruhga qo'shish"]);
  });

  it("fetch no part until a tab needs one", async () => {
    route(core());
    await renderPage();
    expect(partCalls()).toEqual([]);
    remount();
    await renderPage("tab=attendance");
    expect(partCalls()).toEqual(["/users/admin/people/7/attendance/"]);
  });

  it("open in the address, keep the list it came from, and leave Groups out", async () => {
    route(core());
    await renderPage("_changelist_filters=status%3Dfrozen_debt");
    act(() => tab("Davomat")!.click());
    expect(replace).toHaveBeenCalledWith("/ops/students/7?_changelist_filters=status%3Dfrozen_debt&tab=attendance", { scroll: false });
    act(() => tab("Guruhlar")!.click());
    expect(replace).toHaveBeenLastCalledWith("/ops/students/7?_changelist_filters=status%3Dfrozen_debt", { scroll: false });
  });

  it("move with the arrow keys", async () => {
    route(core());
    await renderPage();
    const list = host.querySelector('[role="tablist"]')!;
    act(() => {
      list.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(replace).toHaveBeenLastCalledWith("/ops/students/7?tab=payments", { scroll: false });
  });

  it("scroll the open tab into view, so a phone opening ?tab=security sees it underlined", async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      route(core());
      await renderPage("tab=security");
      expect(scrolled.map((el) => el.textContent)).toContain("Xavfsizlik");
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("read the old addresses: the Overview is Groups, Results is Exams", async () => {
    route(core());
    await renderPage("tab=overview");
    expect(tab("Guruhlar")?.getAttribute("aria-selected")).toBe("true");
    remount();
    await renderPage("tab=results");
    expect(tab("Imtihonlar")?.getAttribute("aria-selected")).toBe("true");
  });

  it("keep the notes on Eslatma, the latest on the ESLATMA card", async () => {
    const notes = { rows: [{ id: 1, text: "ertaga keladi", author: "Aziza", created_at: "2026-12-04T10:00:00+05:00", can_delete: true }] };
    route(core(), { [CARD_NOTES_URL]: () => Promise.resolve({ data: notes }) });
    await renderPage("tab=notes");
    expect(host.querySelector('[data-testid="not-kept"]')).toBeNull();
    const panel = host.querySelector('section[aria-label="Eslatmalar"]')!;
    expect(panel.querySelector("tbody tr")?.textContent).toContain("ertaga keladi");
    expect(host.querySelector('section[aria-label="Eslatma"]')?.textContent).toContain("ertaga keladi");
  });

  it("say in one line what this system does not keep, never sample rows", async () => {
    route(core());
    await renderPage("tab=coins");
    expect(host.textContent).toContain("Kristallar bu tizimda hali saqlanmaydi.");
    expect(host.querySelector('[data-testid="rewards"]')?.textContent).toContain("120");
  });

  it("split the results: Exams has the mocks, Exercises the homework", async () => {
    route(core());
    await renderPage("tab=exams");
    expect(host.textContent).toContain("Mock 3");
    expect(host.textContent).not.toContain("75%");
    remount();
    await renderPage("tab=exercises");
    expect(host.textContent).toContain("75%");
    expect(host.textContent).not.toContain("Mock 3");
  });

  it("list the shop purchases on Purchases", async () => {
    route(core());
    await renderPage("tab=purchases");
    const purchases = box("Xaridlar", host)!;
    expect(purchases.textContent).toContain("Notebook");
    expect(purchases.textContent).toContain("3 tanga");
    expect(purchases.textContent).toContain("Handed over");
  });

  it("keep the page up when a part fails, with a retry there", async () => {
    route(core(), { "/users/admin/people/7/history/": () => Promise.reject(new Error("boom")) });
    await renderPage("tab=history");
    expect(host.querySelector("h1")?.textContent).toContain("Aziz Tursunov");
    const history = box("Tarix", host)!;
    expect(history.textContent).toContain("Xatolik yuz berdi: ma'lumot yuklanmadi.");
    expect(button(history, "Qayta urinish")).toBeDefined();
  });
});

describe("the left card", () => {
  it("shows the photo, or a placeholder without one — never invented initials", async () => {
    route(core({ avatar_url: "https://cdn.example/aziz.jpg" }));
    await renderPage();
    expect(card().querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/aziz.jpg");
    remount();
    route(core());
    await renderPage();
    expect(card().querySelector("img")).toBeNull();
    expect(card().querySelector('[aria-label="Rasm yo\'q"]')).not.toBeNull();
  });

  it("says the name, the ID and the day the account was added", async () => {
    route(core());
    await renderPage();
    expect(host.querySelector("h1")?.textContent).toContain("Aziz Tursunov");
    expect(card().textContent).toContain("ID: 7");
    expect(card().textContent).toContain("Talaba qo'shilgan sana:1-sentabr, 2026");
  });

  it("shows the balance as lc-up's signed pill, tinted, with no verdict word beside it", async () => {
    route(core());
    await renderPage();
    const balance = card().querySelector('[data-testid="balance"]') as HTMLElement;
    expect(balance.textContent).toBe("−250,000balans (so'm)");
    expect(balance.firstElementChild?.className).toContain("bg-ms-critical-soft");
    // Where it comes from is its ⓘ, not a line under it.
    expect(balance.querySelector("button")?.getAttribute("aria-label")).toMatch(/^lc-up'dagi balans\. Oxirgi yangilanish: /);
    expect(card().textContent).not.toMatch(/Owes|Paid up|In debt|Qarzi bor|To'langan/);
  });

  it("shows the coins only when the student has a wallet", async () => {
    route(core());
    await renderPage();
    expect(card().querySelector('[data-testid="coins"]')).toBeNull();
    remount();
    route(core({ coins: 120 }));
    await renderPage();
    expect(card().querySelector('[data-testid="coins"]')?.textContent).toBe("120ta tanga");
  });

  it("edits the coins with the rewards ledger's adjustment, a reason required", async () => {
    route(core({ coins: 120 }));
    post.mockResolvedValue({ data: {} });
    await renderPage();
    await click(card().querySelector('button[aria-label="Tangalarni tahrirlash"]'));
    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    typeInto(labelled(dialog, "Tangalar"), "5");
    await click(button(dialog, "Saqlash"));
    expect(post).not.toHaveBeenCalled();
    expect(dialog.textContent).toContain("Tangalar nima uchun ekanini yozing.");
    typeInto(labelled(dialog, "Nima uchun"), "Olympiad prize");
    await click(button(dialog, "Saqlash"));
    expect(post).toHaveBeenCalledWith("/rewards/wallet/7/", { action: "adjust", amount: 5, reference: "Olympiad prize" });
  });

  it("says the account's state, each in its colour, and explains a freeze in words", async () => {
    route(core({ is_frozen: true, frozen_reason: "debt", status: "frozen_debt" }));
    await renderPage();
    expect(card().textContent).toContain("Qarz uchun muzlatilgan");
    expect(card().textContent).toContain("lc-up to'lovni yozganda muzlatish ochiladi.");
    expect(card().querySelector('button[aria-label="lc-up bilan bog\'langan"]')).not.toBeNull();
    expect(card().textContent).toContain("Hech qachon kirmagan");
  });

  it("once the ledger is the centre's own, says a payment lifts a debt freeze and names the ledger, not lc-up", async () => {
    // After leaving lc-up the money block comes from the ledger (it carries `rule`); a student made in the console
    // since has no lc-up link.
    const ours = { ...core().lcup!, status: "", lcup_student_id: null, rule: "lesson" as const };
    route(core({ is_frozen: true, frozen_reason: "debt", status: "frozen_debt", lcup: ours, ledger: { account_id: 5, payments_open: true } }));
    await renderPage();
    expect(card().textContent).toContain("To'lov qarzni yopganda muzlatish ochiladi.");
    expect(card().querySelector('button[aria-label="lc-up bilan bog\'langan"]')).toBeNull();
    const source = card().querySelector('[data-testid="balance"] button')?.getAttribute("aria-label") ?? "";
    expect(source).toContain("Markaz kassasidagi balans");
    expect(source).not.toContain("lc-up");
  });

  it("still says lc-up linked for a student lc-up knew, once the ledger is the centre's own", async () => {
    route(core({ lcup: { ...core().lcup!, rule: "lesson" }, ledger: { account_id: 5, payments_open: true } }));
    await renderPage();
    expect(card().querySelector('button[aria-label="lc-up bilan bog\'langan"]')).not.toBeNull();
  });

  it("marks someone whose only seats are demo ones with DEMO in the header, and no one else", async () => {
    route(core());
    await renderPage();
    expect(card().textContent).not.toContain("DEMO");
    remount();
    route(core({ is_demo_only: true }));
    await renderPage();
    expect(card().textContent).toContain("DEMO");
  });

  it("lists the phone, the parent, the group as its course tag, and last seen", async () => {
    route(core());
    await renderPage();
    const facts = [...card().querySelectorAll("dt")].map((d) => d.textContent);
    expect(facts).toEqual(["Telefon raqam:", "Ota-ona:", "Guruh:", "Teglar:", "Oxirgi faollik:", "Talaba qo'shilgan sana:"]);
    expect(card().textContent).toContain("+998 90 123 45 67");
    expect(card().textContent).toContain("Karim · +998 90 300 11 72");
    expect(card().querySelector('[data-course="junior"]')?.textContent).toBe("Junior G21 Math");
  });

  it("says today's mark, the class and its lesson time", async () => {
    route(core({ glance: { attendance_rate: 50, homework: null, mocks_taken: 0, last_mock_total: null, today: [{ class_id: 21, class_name: "Junior G21 Math", lesson_time: "15:00", status: "LATE" }] } }));
    await renderPage();
    const dts = [...card().querySelectorAll("dt")];
    const today = dts.find((d) => d.textContent === "Bugun:")!.nextElementSibling!;
    expect(today.textContent).toBe("Kechikdi · Junior G21 Math · dars 15:00");
  });

  it("says this month's performance, what it is made of in its tip, the figure amber below 80", async () => {
    const performance = { month: "2026-12", rate: 75, attendance_rate: 91.7, attended: 11, lessons: 12, homework_rate: 58.3, homework_count: 6 };
    route(core({ glance: { attendance_rate: 50, homework: null, performance, mocks_taken: 0, last_mock_total: null } }));
    await renderPage();
    const dts = [...card().querySelectorAll("dt")];
    const row = dts.find((d) => d.textContent === "Performans (dekabr):")!.nextElementSibling!;
    expect(row.querySelector('[data-testid="performance"]')?.textContent).toBe("75 %");
    expect(row.querySelector("[aria-label]")?.getAttribute("aria-label")).toContain("Davomat 92 % (11 / 12 dars) · Uy vazifa 58 % (6 ta)");
  });

  it("shows a dash, not 0, when the month has nothing to measure yet", async () => {
    const performance = { month: "2026-12", rate: null, attendance_rate: null, attended: 0, lessons: 0, homework_rate: null, homework_count: 0 };
    route(core({ glance: { attendance_rate: null, homework: null, performance, mocks_taken: 0, last_mock_total: null } }));
    await renderPage();
    expect(card().querySelector('[data-testid="performance"]')?.textContent).toBe("—");
  });

  it("opens the rest under + More information", async () => {
    route(core());
    await renderPage();
    expect(card().textContent).not.toContain("SAT imtihon sanasi");
    await click(button(card(), "+ Ko'proq ma'lumot"));
    expect(card().textContent).toContain("SAT imtihon sanasi:5-dekabr, 2026");
    expect(card().textContent).toContain("Jami 1400 · talaba belgilagan");
    expect(card().textContent).toContain("lc-up yaratgan:Ha");
  });

  it("names the same-name accounts above both columns", async () => {
    route(core({ duplicates: [{ id: 8, name: "Aziz Tursunov", username: "aziz2", section: "public", status: "public", last_seen: null, groups: [] }] }));
    await renderPage();
    const notice = host.querySelector('[data-testid="same-name"]')!;
    expect(notice.textContent).toContain("Yana 1 ta akkaunt shu ismda");
    expect(notice.querySelector('a[href="/ops/public/8"]')?.textContent).toBe("Aziz Tursunov");
  });

  it("keeps the card on every tab", async () => {
    route(core());
    await renderPage("tab=attendance");
    expect(card().textContent).toContain("Aziz Tursunov");
    expect(card().textContent).toContain("−250,000");
  });
});

describe("✎ — the account and parent forms", () => {
  it("open in a sheet and save the profile", async () => {
    route(core());
    patch.mockResolvedValue({ data: {} });
    await renderPage();
    await click(card().querySelector('button[aria-label="Talabani tahrirlash"]'));
    const profile = box("Profil")!;
    expect(profile).not.toBeNull();
    expect(box("Ota-ona")).not.toBeNull();
    expect(profile.querySelector('input[type="password"]')).toBeNull();
    typeInto(labelled(profile, "Ism"), "Azizbek");
    await click(button(profile, "Saqlash"));
    const [url, payload] = patch.mock.calls[0];
    expect(url).toBe("/users/7/update/");
    expect(payload).toMatchObject({ first_name: "Azizbek", last_name: "Tursunov", role: "student" });
    expect(payload).not.toHaveProperty("is_frozen");
    expect(toast).toHaveBeenCalledWith({ tone: "success", message: "Saqlandi." });
  });

  it("lock the name and phone lc-up sets", async () => {
    route(core({ lcup_locked_fields: ["first_name", "last_name", "phone_number"] }));
    await renderPage();
    await click(card().querySelector('button[aria-label="Talabani tahrirlash"]'));
    const profile = box("Profil")!;
    expect([labelled(profile, "Ism").disabled, labelled(profile, "Telefon").disabled]).toEqual([true, true]);
    expect(labelled(profile, "Login").disabled).toBe(false);
    expect(profile.textContent).toContain("lc-up'da belgilanadi");
  });

  it("show the server's reason inline when a save is refused", async () => {
    route(core());
    patch.mockRejectedValue({ response: { data: { phone_number: ["This phone number is taken."] } } });
    await renderPage();
    await click(card().querySelector('button[aria-label="Talabani tahrirlash"]'));
    await click(button(box("Profil")!, "Saqlash"));
    expect(box("Profil")?.textContent).toContain("This phone number is taken.");
  });

  it("offer an administrator only the learner roles", async () => {
    route(core());
    await renderPage();
    await click(card().querySelector('button[aria-label="Talabani tahrirlash"]'));
    const select = [...box("Profil")!.querySelectorAll("select")].find((sel) => [...sel.options].some((o) => o.value === "student"))!;
    expect([...select.options].map((o) => o.value)).toEqual(["student", "public_student"]);
  });
});

describe("⋮ — lc-up's actions that exist here", () => {
  it("lists edit, add to group, SMS, then the account's own — never 'Lidga qaytarish'", async () => {
    route(core());
    await renderPage();
    const items = await menuItems("Boshqa amallar");
    expect(items).toEqual(["Tahrirlash", "Guruhga qo'shish", "SMS", "Muzlatish", "Bir martalik parol", "Hamma qurilmalardan chiqarish", "Akkauntni o'chirish"]);
  });

  it("freezes with one id on the bulk endpoint, and stays shut while that runs", async () => {
    route(core());
    let release!: () => void;
    post.mockImplementation(() => new Promise((r) => (release = () => r({ data: { results: [{ id: 7, ok: true }] } }))));
    await renderPage();
    await menuPick("Boshqa amallar", "Muzlatish");
    expect(post).toHaveBeenCalledWith("/users/admin/bulk/", { action: "freeze", ids: [7] });
    const more = host.querySelector<HTMLButtonElement>('button[aria-label="Boshqa amallar"]')!;
    expect(more.disabled).toBe(true);
    await act(async () => release());
    await settle();
    expect(more.disabled).toBe(false);
    expect(toast).toHaveBeenCalledWith({ tone: "success", message: "Akkaunt muzlatildi." });
  });

  it("asks before logging out everywhere", async () => {
    route(core());
    post.mockResolvedValue({ data: { revoked: 2 } });
    await renderPage();
    await menuPick("Boshqa amallar", "Hamma qurilmalardan chiqarish");
    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("3 soatgacha");
    await click(button(dialog, "Hamma qurilmalardan chiqarish"));
    expect(post).toHaveBeenCalledWith("/users/admin/people/7/revoke-sessions/");
    expect(toast).toHaveBeenCalledWith({ tone: "success", message: "2 ta qurilmadan chiqarildi." });
  });

  it("gives a one-time password after a confirm, and needs a phone for one", async () => {
    route(core());
    post.mockResolvedValue({ data: { login: "998901234567", code: "4567", expires_at: "2026-10-29T10:00:00+05:00" } });
    await renderPage();
    await menuPick("Boshqa amallar", "Bir martalik parol");
    let dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("+998 90 123 45 67 · parol 4567");
    await click(button(dialog, "Bir martalik parol berish"));
    expect(post).toHaveBeenCalledWith("/users/admin/people/7/one-time-password/");
    dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("Bir martalik parol tayyor");

    remount();
    route(core({ phone: "" }));
    await renderPage();
    const items = await menuItems("Boshqa amallar");
    expect(items).toContain("Bir martalik parolAvval telefon raqamini qo'shing");
  });

  it("says why when the server refuses a one-time password", async () => {
    route(core());
    post.mockRejectedValue({ response: { data: { detail: "Another account is waiting to sign in with this phone number." } } });
    await renderPage();
    await menuPick("Boshqa amallar", "Bir martalik parol");
    await click(button(host.querySelector('[role="dialog"]')!, "Bir martalik parol berish"));
    expect(toast).toHaveBeenCalledWith({ tone: "error", message: "Another account is waiting to sign in with this phone number." });
  });

  it("shows an open one-time password", async () => {
    route(core({ one_time_password: { expires_at: "2026-10-29T10:00:00+05:00", used: false, locked: false } }));
    await renderPage();
    expect(card().textContent).toContain("Bir martalik parol · 29-oktabr, 2026 gacha");
  });

  it("'Add to group' opens Groups with the picker", async () => {
    route(core());
    await renderPage("tab=history");
    await menuPick("Boshqa amallar", "Guruhga qo'shish");
    expect(replace).toHaveBeenLastCalledWith("/ops/students/7", { scroll: false });
  });
});

describe("Take payment", () => {
  it("says why it is closed while lc-up takes the money", async () => {
    route(core({ ledger: { account_id: 5, payments_open: false } }));
    await renderPage();
    // The wallet stays in its place, closed; why is its tooltip and its description — no sentence in the card.
    const pay = card().querySelector<HTMLButtonElement>('button[aria-label="To\'lov qabul qilish"]')!;
    expect(pay.getAttribute("aria-disabled")).toBe("true");
    expect(pay.textContent).toBe("Hozircha to'lovlar lc-up'da kiritiladi.");
    await click(pay);
    expect(sheet()).toBeUndefined();
  });

  it("asks for the group when the student has two, and saves it on the payment, not in the note", async () => {
    route(core({ ledger: { account_id: 5, payments_open: true } }));
    post.mockResolvedValue({ data: { balance: 0 } });
    await renderPage();
    await click(card().querySelector('button[aria-label="To\'lov qabul qilish"]'));
    const form = sheet()!;
    expect(form.textContent).toContain("Guruh");
    // The chips are the account's own numbers: its debt, the chosen group's month.
    expect(button(form, "Qarz 250,000")).toBeDefined();
    await click(button(form, "Qarz 250,000"));
    expect(form.textContent).toContain("Qoldiq, so'm: 0");
    expect(button(form, "250,000 so'm qabul qilish")!.disabled).toBe(true);
    await click(form.querySelector('button[aria-haspopup="listbox"]'));
    await click([...document.body.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes("English G4")));
    expect(button(form, "1 oy 300,000")).toBeDefined();
    await click(button(form, "250,000 so'm qabul qilish"));
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("/billing/accounts/5/entries/");
    // The group is the payment's own field (its seat); the note stays the person's words.
    expect(body).toMatchObject({ kind: "payment", amount: 250000, method: "Naqd pul", note: "", seat: 12 });
  });

  it("is a group card's first ⋮ item, with that group chosen", async () => {
    route(core({ ledger: { account_id: 5, payments_open: true } }));
    await renderPage();
    await menuPick("Guruh amallari: Junior G21 Math", "To'lov qabul qilish");
    expect(sheet()!.textContent).toContain("Aziz Tursunov · Junior G21 Math");
  });

  it("offers a refund and an edit of the balance in ⋮ once money is entered here", async () => {
    route(core({ ledger: { account_id: 5, payments_open: true } }));
    await renderPage();
    const items = await menuItems("Boshqa amallar");
    expect(items).toContain("To'lovni qaytarish");
    expect(items).toContain("Tuzatish");
  });
});

describe("Groups", () => {
  it("gives each group lc-up's card: the title in a box, then one label / value row per fact", async () => {
    route(core());
    await renderPage();
    const seat = host.querySelector('[data-testid="group-card"]') as HTMLElement;
    const title = seat.querySelector('[data-testid="group-title"]') as HTMLAnchorElement;
    expect(title.textContent).toBe("Junior G21 Math | Aliyev");
    expect(title.getAttribute("href")).toBe("/ops/classrooms/59");
    // lc-up's sync is an icon on the status row, said in its tooltip — no chip, no sentence.
    expect(seat.querySelector('button[aria-label^="lc-up\'dan sinxronlanadi"]')).not.toBeNull();
    expect(seat.textContent).not.toContain("lc-up'da o'zgartiring");
    const facts = Object.fromEntries([...seat.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]));
    expect(facts).toEqual({
      "O'qituvchi:": "Vali Aliyev",
      "Dars kunlari:": "Dushanba, Chorshanba, Juma",
      "Vaqt:": "16:00 - 18:00",
      "Kurs:": "Junior Math",
      "Holati:": "Faol",
      "Guruhga qo'shilgan sana:": "2-sentabr, 2026",
      "Boshlanish sanasi:": "1-sentabr, 2026",
      "Guruhda faollashtirilgan sana:": "3-sentabr, 2026",
      "Guruh narxi:": "500,000 so'm",
    });
    // No tool changes the activation date while lc-up runs, so no ✎.
    expect(seat.querySelector('button[aria-label="Guruhda faollashtirilgan sanani o\'zgartirish"]')).toBeNull();
    // A seat lc-up runs keeps "Remove from group" in its ⋮, closed, with lc-up named as the reason.
    const items = await menuItems("Guruh amallari: Junior G21 Math");
    expect(items).toEqual(["Guruhdan chiqarishBu o'rinni lc-up boshqaradi: lc-up'da o'zgartiring."]);
  });

  it("'Attendance & marks' opens the Attendance tab", async () => {
    route(core());
    await renderPage();
    await click(button(host, "Davomat va baholar"));
    expect(replace).toHaveBeenLastCalledWith("/ops/students/7?tab=attendance", { scroll: false });
  });

  it("lets an unpaired seat be removed, and a student be added to another group", async () => {
    route(core({ groups: [{ ...core().groups[0], id: 3, name: "Own class", lcup_managed: false }], open_classes: [{ id: 4, name: "Other class" }] }));
    patch.mockResolvedValue({ data: {} });
    post.mockResolvedValue({ data: {} });
    await renderPage();
    await menuPick("Guruh amallari: Own class", "Guruhdan chiqarish");
    expect(patch).toHaveBeenCalledWith("/classes/3/members/7/", { status: "REMOVED" });

    await click(button(host, "Boshqa guruhga qo'shish"));
    await click(host.querySelector('button[aria-label="Boshqa guruhga qo\'shish"]'));
    await click([...document.body.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes("Other class")));
    await click(button(host, "Qo'shish"));
    expect(post).toHaveBeenCalledWith("/classes/4/members/", { user_id: 7 });
  });

  it("once lc-up is off, freezes a seat and fixes its activation date with the seat tools", async () => {
    route(core({ seats_open: true }));
    post.mockResolvedValue({ data: {} });
    await renderPage();
    await menuPick("Guruh amallari: Junior G21 Math", "Muzlatish");
    let dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("Aziz Tursunov muzlatilsinmi?");
    await click(button(dialog, "Muzlatish"));
    expect(post.mock.calls[0][0]).toBe("/classes/admin/classrooms/59/seats/7/freeze/");

    await click(host.querySelector('button[aria-label="Guruhda faollashtirilgan sanani o\'zgartirish"]'));
    dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect((dialog.querySelector('input[type="date"]') as HTMLInputElement).value).toBe("2026-09-03");
  });

  it("once lc-up is off, adds them to another group with the seat tools: trial or paid, from a date", async () => {
    route(core({ seats_open: true, open_classes: [{ id: 4, name: "Other class" }] }));
    post.mockResolvedValue({ data: {} });
    await renderPage();
    await click(button(host, "Boshqa guruhga qo'shish"));
    await click(host.querySelector('button[aria-label="Boshqa guruhga qo\'shish"]'));
    await click([...document.body.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes("Other class")));
    await click(button(host, "Qo'shish"));
    expect(post).not.toHaveBeenCalled(); // never the bare roster add, which writes no money
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("Aziz Tursunov bu guruhga qo'shilsinmi?");
    await click(button(dialog, "Guruhga qo'shish"));
    expect(post.mock.calls[0][0]).toBe("/classes/admin/classrooms/4/seats/");
    expect(post.mock.calls[0][1]).toMatchObject({ user_id: 7, status: "trial" });
  });
});

describe("Payments", () => {
  it("shows the month's fee, what was paid toward it, every payment signed, and the lc-up link", async () => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const base = core();
    route(
      core({
        lcup: {
          ...base.lcup!,
          payments: [
            { id: 1, date: `${month}-03`, kind: "payment", amount: 300000, method: "Naqd pul", month, group: "Junior G21 Math" },
            { id: 2, date: `${month}-04`, kind: "refund", amount: 50000, method: "Plastik karta", month, group: "Junior G21 Math" },
          ],
        },
      }),
    );
    await renderPage("tab=payments");
    const payments = box("To'lovlar", host)!;
    expect(payments.textContent).toContain("Shundan to'langan250,000");
    expect(payments.textContent).toContain("To'lash qoldi250,000");
    const cells = [...payments.querySelectorAll("tbody tr")].map((tr) => tr.querySelectorAll("td")[1]);
    expect(cells.map((td) => [td.textContent, td.getAttribute("data-verdict")])).toEqual([
      ["+300,000", "positive"],
      ["−50,000", "critical"],
    ]);
    expect(payments.querySelector('button[aria-label="To\'lov usuli"]')).not.toBeNull();
    expect(payments.textContent).toContain("lc-up ID1");
  });
});

describe("Discounts", () => {
  it("shows the ledger's personal prices and who set them", async () => {
    route(core({ ledger: { account_id: 5, payments_open: false } }));
    await renderPage("tab=discounts");
    // Under the dated discounts (moliya part 3), the personal prices the tab showed before.
    const discounts = box("Shaxsiy narx", box("Chegirma", host)!)!;
    const rows = [...discounts.querySelectorAll("tbody tr")].map((tr) => tr.textContent);
    expect(rows[0]).toContain("Guruh narxi");
    expect(rows[1]).toContain("300,000 so'm");
    expect(rows[1]).toContain("sibling");
  });

  it("says so when the student has no ledger account", async () => {
    route(core());
    await renderPage("tab=discounts");
    expect(host.querySelector('[data-testid="not-kept"]')?.textContent).toContain("markaz kassasida hali hisobi yo'q");
  });
});

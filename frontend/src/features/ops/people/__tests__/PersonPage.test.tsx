/**
 * The /ops person change form (`GET /users/admin/people/<id>/`) of a public user or a staff member (a centre
 * student's page is lc-up's shape since 22 Nov 2026: StudentProfile.test.tsx), in tabs: the Overview opens with
 * the form and a read-only Summary, each other tab shows one subject and fetches its part only when
 * it opens, the open tab lives in `?tab=` beside the list's `_changelist_filters`, a person in the
 * wrong section is sent to the right one, and a missing account says so (never "Nothing yet").
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The console reads permissions (plan 2026-11-12-crm-roles): an administrator's.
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
const routerPush = vi.fn();
/** The page's query string, as `useSearchParams` reads it. */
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
  useRouter: () => ({ replace, push: routerPush, prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/ops/students/7",
}));

const { PersonPage } = await import("../PersonPage");

function core(over: Partial<PersonCore> = {}): PersonCore {
  return {
    id: 7,
    section: "public",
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
    role: "student",
    subject: "",
    status: "public",
    is_frozen: false,
    frozen_reason: null,
    date_joined: "2026-09-01T10:00:00+05:00",
    last_seen: null,
    attempt_count: 0,
    telegram_linked: false,
    lcup_created: true,
    sat: { exam_date: null, target_score: null, target_english: null, target_math: null },
    groups: [
      {
        id: 59,
        name: "Junior G21 Math",
        subject: "MATH",
        teacher: "Vali Aliyev",
        joined_at: "2026-09-02T10:00:00+05:00",
        lcup_managed: true,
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
    duplicates: [],
    staff: null,
    ...over,
  };
}

const STAFF: Partial<PersonCore> = {
  section: "staff",
  glance: null,
  role: "teacher",
  subject: "math",
  status: "active",
  groups: [],
  open_classes: [],
  lcup: null,
  staff: {
    lcup_teacher: { status: "confirmed", name: "Aliyev Vali" },
    classes: [{ id: 59, name: "Junior G21 Math", subject: "MATH", as: "teacher", students: 12, lcup_managed: true }],
    workload: { classes: 1, students: 12, to_review: 3 },
  },
};

/** Each part's empty shape, as the server sends it for an account with nothing yet. */
const PARTS: Record<string, unknown> = {
  attendance: { classes: [], recent: [] },
  results: {
    homework: [],
    overdue: [],
    assessments: [],
    mocks: [],
    practice: [],
    midterms: [],
    events: [],
    rewards: { xp: 0, coins: 0 },
  },
  security: { sessions: [], telegram_linked: false, email_verified: false, last_password_change: null },
  history: { items: [], truncated: false },
};

const CORE_URL = "/users/admin/people/7/";

function route(person: PersonCore, overrides: Record<string, () => Promise<unknown>> = {}) {
  get.mockImplementation((url: string) => {
    if (overrides[url]) return overrides[url]();
    if (url === CORE_URL) return Promise.resolve({ data: person });
    const part = /^\/users\/admin\/people\/7\/(\w+)\/$/.exec(url)?.[1];
    if (part && part in PARTS) return Promise.resolve({ data: PARTS[part] });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

const partCalls = () => get.mock.calls.map(([url]) => url as string).filter((url) => url !== CORE_URL);

let host: HTMLElement;
let root: Root;

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** Renders the page with `query` as its address's query string (e.g. "tab=groups"). */
async function renderPage(section: "students" | "public" | "staff" = "public", query = "") {
  search = query;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <PersonPage section={section} id={7} />
      </QueryClientProvider>,
    ),
  );
  await settle();
}

/** A fresh mount, for a second render inside one test. */
function remount() {
  act(() => root.unmount());
  root = createRoot(host);
  get.mockClear();
}

/** The section box whose header reads `title`. */
const box = (title: string) =>
  ([...host.querySelectorAll("section")].find((s) => s.getAttribute("aria-label") === title) as HTMLElement | undefined) ??
  null;

/** A tab's name without its count ("Guruhlar", not "Guruhlar1"). */
const tabName = (t: Element) => {
  const c = t.cloneNode(true) as Element;
  c.querySelectorAll("[data-tab-count]").forEach((n) => n.remove());
  return c.textContent?.trim();
};
const tabLabels = () => [...host.querySelectorAll('[role="tab"]')].map(tabName);
const tab = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => tabName(t) === label);

function input(label: string): HTMLInputElement {
  const el = [...host.querySelectorAll("label")].find((l) => l.textContent?.trim() === label);
  const id = el?.getAttribute("for");
  return (id ? document.getElementById(id) : null) as HTMLInputElement;
}

function typeInto(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The header texts of `table`'s columns a phone hides (`hidden sm:table-cell`); every row hides the same ones. */
function phoneHidden(table: Element | null | undefined): string[] {
  const wideOnly = (el: Element) => el.classList.contains("hidden") && el.classList.contains("sm:table-cell");
  expect(table).toBeTruthy();
  const heads = [...table!.querySelectorAll("thead th")];
  for (const tr of table!.querySelectorAll("tbody tr")) {
    expect([...tr.querySelectorAll("td")].map(wideOnly)).toEqual(heads.map(wideOnly));
  }
  return heads.filter(wideOnly).map((th) => th.textContent?.trim() ?? "");
}

const button = (scope: ParentNode, text: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  get.mockReset();
  patch.mockReset();
  post.mockReset();
  toast.mockReset();
  replace.mockReset();
  routerPush.mockReset();
  search = "";
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the person page's tabs", () => {
  it("gives a public user no Attendance, and Groups only with earlier groups", async () => {
    route(core({ section: "public", status: "public", groups: [], lcup: null }));
    await renderPage("public");
    expect(tabLabels()).toEqual(["Umumiy", "Natijalar", "Xavfsizlik", "Tarix"]);

    remount();
    route(core({ section: "public", status: "public", groups: [], past_groups: [{ id: 2, name: "Old", left_at: null }] }));
    await renderPage("public");
    expect(tabLabels()).toEqual(["Umumiy", "Natijalar", "To'lovlar", "Guruhlar", "SMS", "Xavfsizlik", "Tarix"]);
  });

  it("gives a teacher Overview, Classes, Performance, Security and History", async () => {
    route(core(STAFF));
    await renderPage("staff");
    expect(tabLabels()).toEqual(["Umumiy", "Guruhlar", "Performans", "Xavfsizlik", "Tarix"]);
  });

  it("gives a staff member who teaches no class no Performance tab", async () => {
    route(core({ ...STAFF, role: "accountant" }));
    await renderPage("staff");
    expect(tabLabels()).toEqual(["Umumiy", "Guruhlar", "Xavfsizlik", "Tarix"]);
  });

  it("fetches no part until its tab opens", async () => {
    route(core());
    await renderPage();
    expect(partCalls()).toEqual([]);

    remount();
    await renderPage("public", "tab=results");
    expect(partCalls()).toEqual(["/users/admin/people/7/results/"]);
    expect(box("Natijalar")).not.toBeNull();
  });

  it("opens a tab in the address and keeps the list it came from", async () => {
    route(core());
    await renderPage("public", "_changelist_filters=status%3Dfrozen_debt");
    act(() => tab("Natijalar")!.click());
    expect(replace).toHaveBeenCalledWith(
      "/ops/public/7?_changelist_filters=status%3Dfrozen_debt&tab=results",
      { scroll: false },
    );
  });

  it("leaves the Overview out of the address", async () => {
    route(core());
    await renderPage("public", "tab=history&_changelist_filters=q%3Daziz");
    act(() => tab("Umumiy")!.click());
    expect(replace).toHaveBeenCalledWith("/ops/public/7?_changelist_filters=q%3Daziz", { scroll: false });
  });

  it("moves between tabs with the arrow keys", async () => {
    route(core());
    await renderPage();
    const list = host.querySelector('[role="tablist"]')!;
    act(() => {
      list.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(replace).toHaveBeenLastCalledWith("/ops/public/7?tab=results", { scroll: false });
    act(() => {
      list.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(replace).toHaveBeenLastCalledWith("/ops/public/7?tab=history", { scroll: false });
  });

  it("scrolls the open tab into view, so a phone opening ?tab=security sees it underlined", async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      route(core());
      await renderPage("public", "tab=security");
      expect(scrolled.map((el) => el.textContent)).toContain("Xavfsizlik");
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("opens the Overview for a tab it does not know, or one this person has not", async () => {
    route(core({ section: "public", status: "public", groups: [], lcup: null }));
    await renderPage("public", "tab=attendance");
    expect(tab("Umumiy")?.getAttribute("aria-selected")).toBe("true");
    expect(box("Profil")).not.toBeNull();
    expect(partCalls()).toEqual([]);
  });
});

describe("the Overview", () => {
  it("locks the name and phone lc-up sets, and says where they change", async () => {
    route(core({ lcup_locked_fields: ["first_name", "last_name", "phone_number"] }));
    await renderPage();
    const profile = box("Profil")!;
    const input = (label: string) => {
      const l = [...profile.querySelectorAll("label")].find((x) => x.textContent?.trim().startsWith(label))!;
      return document.getElementById(l.getAttribute("for")!) as HTMLInputElement;
    };
    expect([input("Ism").disabled, input("Familiya").disabled, input("Telefon").disabled]).toEqual([true, true, true]);
    expect(input("Login").disabled).toBe(false);
    expect(profile.textContent).toContain("lc-up'da belgilanadi");
  });

  it("names the same-name accounts at the top of the Summary", async () => {
    route(
      core({
        duplicates: [
          { id: 8, name: "Aziz Tursunov", username: "aziz2", section: "public", status: "public", last_seen: null, groups: [] },
        ],
      }),
    );
    await renderPage();
    const notice = host.querySelector('[data-testid="same-name"]')!;
    expect(notice.textContent).toContain("Yana 1 ta akkaunt shu ismda");
    expect(notice.querySelector('a[href="/ops/public/8"]')?.textContent).toBe("Aziz Tursunov");
    expect(notice.textContent).toContain("Ommaviy foydalanuvchilar");
  });

  it("has no new-password field — the header gives a one-time password instead", async () => {
    route(core());
    await renderPage();
    expect(input("Yangi parol")).toBeNull();
    expect(box("Profil")!.querySelector('input[type="password"]')).toBeNull();
  });

  it("saves the profile and reloads the account", async () => {
    route(core());
    patch.mockResolvedValue({ data: {} });
    await renderPage();
    const callsBefore = get.mock.calls.filter(([url]) => url === CORE_URL).length;

    typeInto(input("Ism"), "Azizbek");
    act(() => button(box("Profil")!, "Saqlash")!.click());
    await settle();

    expect(patch).toHaveBeenCalledTimes(1);
    const [url, payload] = patch.mock.calls[0];
    expect(url).toBe("/users/7/update/");
    expect(payload).toMatchObject({ first_name: "Azizbek", last_name: "Tursunov", role: "student", subject: null });
    // Freezing is the header's action; the form never sends a stale frozen flag.
    expect(payload).not.toHaveProperty("is_frozen");
    expect(get.mock.calls.filter(([u]) => u === CORE_URL).length).toBeGreaterThan(callsBefore);
    expect(toast).toHaveBeenCalledWith({ tone: "success", message: "Saqlandi." });
  });

  it("shows the server's reason inline when a save is refused", async () => {
    route(core());
    patch.mockRejectedValue({ response: { data: { phone_number: ["This phone number is taken."] } } });
    await renderPage();
    act(() => button(box("Profil")!, "Saqlash")!.click());
    await settle();
    expect(box("Profil")?.textContent).toContain("This phone number is taken.");
  });

  it("shows a public user only the learner facts they have", async () => {
    route(core({ section: "public", status: "public", groups: [], lcup: null, lcup_created: false }));
    await renderPage("public");
    const summary = box("Qisqacha")!.textContent;
    expect(summary).not.toContain("lc-up yaratgan");
    expect(summary).not.toContain("SAT imtihon sanasi");

    remount();
    route(
      core({
        section: "public",
        status: "public",
        groups: [],
        lcup: null,
        lcup_created: false,
        sat: { exam_date: "2026-12-05", target_score: 1400, target_english: null, target_math: null },
      }),
    );
    await renderPage("public");
    expect(box("Qisqacha")!.textContent).toContain("Jami 1400");
  });

  it("names the subject as the form's select does", async () => {
    route(core(STAFF));
    await renderPage("staff");
    expect(box("Qisqacha")!.textContent).toContain("Math");
  });

  it("gives a staff member their workload, and none of a learner's facts", async () => {
    route(core(STAFF));
    await renderPage("staff");
    const summary = box("Qisqacha")!.textContent;
    expect(summary).toContain("1 · 12 ta talaba");
    expect(summary).toContain("Aliyev Vali");
    expect(summary).not.toContain("SAT imtihon sanasi");
    expect(summary).not.toContain("lc-up yaratgan");
  });
});

describe("the subject tabs", () => {
  it("lets an unpaired seat be removed (a centre student's Groups tab is StudentProfile.test's)", async () => {
    route(
      core({
        groups: [
          { id: 3, name: "Own class", subject: "MATH", teacher: "Vali Aliyev", joined_at: null, lcup_managed: false },
        ],
        open_classes: [{ id: 4, name: "Other class" }],
      }),
    );
    patch.mockResolvedValue({ data: {} });
    post.mockResolvedValue({ data: {} });
    await renderPage("public", "tab=groups");

    const groups = box("Guruhlar")!;
    act(() => button(groups, "Olib tashlash")!.click());
    await settle();
    expect(patch).toHaveBeenCalledWith("/classes/3/members/7/", { status: "REMOVED" });

    // A public learner joins the centre through lc-up, so their page offers no seat.
    expect(groups.querySelector("select")).toBeNull();
  });

  it("offers no class seat to a public user — joining the centre is a new lc-up account", async () => {
    route(core({ section: "public", status: "public", groups: [], past_groups: [{ id: 2, name: "Old", left_at: null }] }));
    await renderPage("public", "tab=groups");
    const groups = box("Guruhlar")!;
    expect(groups.textContent).toContain("Old");
    expect(groups.textContent).not.toContain("Guruhga qo'shish");
  });

  it("shows the payments on the Payments tab, essential columns on a phone", async () => {
    const base = core();
    route(
      core({
        lcup: {
          ...base.lcup!,
          payments: [
            { id: 1, date: "2026-10-01", kind: "payment", amount: 650000, method: "", month: "2026-10", group: "G21" },
          ],
        },
      }),
    );
    await renderPage("public", "tab=payments");
    const payments = box("lc-up va to'lovlar")!;
    expect(payments.textContent).toContain("250,000 so'm");
    // A phone keeps Date and Amount: the table fits its card (335px of 324 with the Kind badge).
    expect(phoneHidden(payments.querySelector("table"))).toEqual(["Turi", "Oy", "Guruh"]);
  });

  it("keeps the page up when a part fails, and offers a retry there", async () => {
    route(core(), { "/users/admin/people/7/history/": () => Promise.reject(new Error("boom")) });
    await renderPage("public", "tab=history");
    expect(host.querySelector("h1")?.textContent).toBe("Aziz Tursunov");
    const history = box("Tarix")!;
    expect(history.textContent).toContain("Xatolik yuz berdi: ma'lumot yuklanmadi.");
    expect(button(history, "Qayta urinish")).toBeDefined();
    expect(history.textContent).not.toContain("Ma'lumot topilmadi");
  });

  it("shows a staff member's classes on the Classes tab", async () => {
    route(core(STAFF));
    await renderPage("staff", "tab=classes");
    const classes = box("Guruhlar")!;
    expect(classes.textContent).toContain("1 ta guruh · 12 ta talaba · tekshirish kerak: 3");
    expect(classes.querySelector('a[href="/ops/classrooms/59"]')?.textContent).toBe("Junior G21 Math");
    expect(phoneHidden(classes.querySelector("table"))).toEqual(["lc-up"]);
  });
});

describe("the page around the tabs", () => {
  it("sends a person opened under the wrong section to the right one", async () => {
    route(core({ section: "public", status: "public" }));
    await renderPage("students");
    expect(replace).toHaveBeenCalledWith("/ops/public/7");
  });

  it("says a missing account does not exist — never that there is nothing yet", async () => {
    route(core(), { [CORE_URL]: () => Promise.reject({ response: { status: 404 } }) });
    await renderPage();
    expect(host.textContent).toContain("Bu akkaunt yo'q yoki sizga ruxsat berilmagan.");
    expect(host.textContent).not.toContain("Ma'lumot topilmadi");
  });

  it("freezes from the header with one id on the bulk endpoint", async () => {
    route(core());
    post.mockResolvedValue({ data: { results: [{ id: 7, ok: true, is_frozen: true }] } });
    await renderPage();
    act(() => button(host, "Muzlatish")!.click());
    await settle();
    expect(post).toHaveBeenCalledWith("/users/admin/bulk/", { action: "freeze", ids: [7] });
    expect(toast).toHaveBeenCalledWith({ tone: "success", message: "Akkaunt muzlatildi." });
  });

  it("keeps ⋯ shut while an action is in flight (Codex, #380)", async () => {
    route(core());
    let release!: () => void;
    post.mockImplementation(() => new Promise((r) => (release = () => r({ data: { results: [{ id: 7, ok: true }] } }))));
    await renderPage();
    const more = host.querySelector<HTMLButtonElement>('button[aria-label="Boshqa amallar"]')!;
    expect(more.disabled).toBe(false);
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Muzlatish")!.click());
    expect(more.disabled).toBe(true);
    await act(async () => release());
    for (let i = 0; i < 3; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(more.disabled).toBe(false);
  });

  it("asks before logging out everywhere, then says how many devices", async () => {
    route(core());
    post.mockResolvedValue({ data: { revoked: 2 } });
    await renderPage();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Boshqa amallar"]')!.click());
    act(() => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === "Hamma qurilmalardan chiqarish")!.click());
    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("3 soatgacha");
    act(() => button(dialog, "Hamma qurilmalardan chiqarish")!.click());
    await settle();
    expect(post).toHaveBeenCalledWith("/users/admin/people/7/revoke-sessions/");
    expect(toast).toHaveBeenCalledWith({ tone: "success", message: "2 ta qurilmadan chiqarildi." });
  });
});

describe("the header", () => {
  it("shows the photo beside the name, or the initials without one", async () => {
    route(core({ avatar_url: "https://cdn.example/aziz.jpg" }));
    await renderPage();
    expect(host.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/aziz.jpg");

    remount();
    route(core());
    await renderPage();
    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toContain("AT");
  });

  it("says what the account is and its state, each in its colour", async () => {
    route(core({ is_frozen: true, frozen_reason: "debt", status: "frozen_debt" }));
    await renderPage();
    const header = host.querySelector("h1")!.closest("section") as HTMLElement;
    expect(header.textContent).toContain("Ommaviy foydalanuvchi");
    expect(header.textContent).toContain("Qarz uchun muzlatilgan");
    // The notice says, in words, what still works and what lifts it (DataDisplay board).
    expect(header.textContent).toContain("lc-up to'lovni yozganda muzlatish ochiladi.");
    expect(header.textContent).toContain("lc-up bog'langan");
    expect(header.textContent).toContain("Hech qachon kirmagan");
    expect(header.textContent).toContain("+998 90 123 45 67");
  });

  it("once the ledger is the centre's own, says a payment lifts a debt freeze, in no lc-up words", async () => {
    // The ledger's money block carries `rule`; someone made in the console after leaving lc-up has no lc-up link.
    const ours = { ...core().lcup!, status: "", lcup_student_id: null, rule: "lesson" as const };
    route(core({ is_frozen: true, frozen_reason: "debt", status: "frozen_debt", lcup: ours }));
    await renderPage();
    const header = host.querySelector("h1")!.closest("section") as HTMLElement;
    expect(header.textContent).toContain("To'lov qarzni yopganda muzlatish ochiladi.");
    expect(header.textContent).toContain("kassa balansi");
    expect(header.textContent).not.toContain("lc-up");
  });

  it("keeps the photo, the name and the glance on every tab (the header comes before any tab)", async () => {
    route(core());
    await renderPage("public", "tab=groups");
    const header = host.querySelector("h1")!.closest("section") as HTMLElement;
    expect(header.textContent).toContain("Aziz Tursunov");
    expect(header.textContent).toContain("Qarzi bor");
    expect(header.querySelector('[role="tablist"]')).not.toBeNull();
  });

  it("gives a one-time password after a confirm, and says what to tell them", async () => {
    route(core());
    post.mockResolvedValue({ data: { login: "998901234567", code: "4567", expires_at: "2026-10-29T10:00:00+05:00" } });
    await renderPage();
    act(() => button(host, "Bir martalik parol")!.click());
    let dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("+998 90 123 45 67 · parol 4567");
    act(() => button(dialog, "Bir martalik parol berish")!.click());
    await settle();
    expect(post).toHaveBeenCalledWith("/users/admin/people/7/one-time-password/");
    dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("Bir martalik parol tayyor");
    expect(dialog.textContent).toContain("4567");
    act(() => button(dialog, "Tayyor")!.click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("says why when the server refuses a one-time password", async () => {
    route(core());
    post.mockRejectedValue({ response: { data: { detail: "Another account is waiting to sign in with this phone number." } } });
    await renderPage();
    act(() => button(host, "Bir martalik parol")!.click());
    act(() => button(host.querySelector('[role="dialog"]')!, "Bir martalik parol berish")!.click());
    await settle();
    expect(toast).toHaveBeenCalledWith({ tone: "error", message: "Another account is waiting to sign in with this phone number." });
  });

  it("needs a phone for a one-time password, and offers none for an admin", async () => {
    route(core({ phone: "" }));
    await renderPage();
    expect(button(host, "Bir martalik parol")!.disabled).toBe(true);

    remount();
    route(core({ ...STAFF, role: "admin", subject: "" }));
    await renderPage("staff");
    expect(button(host, "Bir martalik parol")).toBeUndefined();
  });

  it("shows an open one-time password", async () => {
    route(core({ one_time_password: { expires_at: "2026-10-29T10:00:00+05:00", used: false, locked: false } }));
    await renderPage();
    expect(host.textContent).toContain("Bir martalik parol · 29-oktabr, 2026 gacha");
  });
});

describe("what the viewer's permissions open", () => {
  afterEach(() => {
    session.me = undefined;
  });

  const roleSelect = () =>
    [...host.querySelectorAll("select")].find((sel) => [...sel.options].some((o) => o.value === "student"));

  it("gives an administrator no way to change another administrator's account", async () => {
    route(core({ ...STAFF, role: "admin", subject: "" }));
    await renderPage("staff");
    expect(button(host, "Muzlatish")).toBeUndefined();
    expect(button(host, "Saqlash")).toBeUndefined();
    expect(roleSelect()?.disabled).toBe(true);
  });

  it("offers an administrator only the learner roles: staff roles are the owner's to give", async () => {
    route(core());
    await renderPage();
    const values = [...(roleSelect()?.options ?? [])].map((o) => o.value);
    expect(values).toEqual(["student", "public_student"]);
    expect(button(host, "Muzlatish")).toBeDefined();
    expect(host.textContent).toContain("To'lovlar");
  });

  it("shows a viewer without view_money no Payments tab, and a teacher no account actions", async () => {
    session.me = { role: "teacher", permissions: ["assign_access", "view_dashboard"] };
    route(core());
    await renderPage();
    expect(host.textContent).not.toContain("To'lovlar");
    expect(button(host, "Muzlatish")).toBeUndefined();
  });
});

describe("a staff person's permissions and access (the owner's)", () => {
  afterEach(() => {
    session.me = undefined;
  });

  const accountant = () => core({ ...STAFF, role: "accountant", subject: "" });
  const permissions = {
    "/users/admin/people/7/permissions/": () =>
      Promise.resolve({
        data: { role: "accountant", tickable: ["view_money", "enroll"], preset: ["view_money"], ticks: {}, effective: ["view_money"] },
      }),
  };

  it("shows the owner the role's permissions ticked, and turns access off after a confirm", async () => {
    const { OWNER_ME } = await import("@/features/ops/testing/me");
    session.me = OWNER_ME;
    route(accountant(), permissions);
    post.mockResolvedValue({ data: { active: false, revoked: 2 } });
    await renderPage("staff");
    const boxes = [...host.querySelectorAll<HTMLInputElement>('ul[aria-label="Ruxsatlar"] input')];
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    await act(async () => button(host, "Kirishni o'chirish")!.click());
    await settle();
    const confirm = [...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Kirishni o'chirish").pop()!;
    await act(async () => confirm.click());
    await settle();
    expect(post).toHaveBeenCalledWith("/users/admin/people/7/access/", { active: false });
  });

  it("shows an administrator neither, since staff are the owner's", async () => {
    route(accountant(), permissions);
    await renderPage("staff");
    expect(host.querySelector('ul[aria-label="Ruxsatlar"]')).toBeNull();
    expect(button(host, "Kirishni o'chirish")).toBeUndefined();
  });
});

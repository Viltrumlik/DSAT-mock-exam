/**
 * /ops/classrooms/<id> — a group's page in lc-up's shape (Group board, 22 Nov 2026): the header card, the roster on
 * the left, lc-up's tabs on the right (Attendance first) and our own Details (the class's form). A class that
 * follows lc-up shows lc-up's fields locked and leaves them out of the save, offers no student add/remove, no
 * teacher change, no archive and no delete; its support teachers stay ours. Any other class is fully editable.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, TEACHER_ME } from "@/features/ops/testing/me";

import type { ClassroomCore } from "../classroomsApi";

const get = vi.fn();
const toast = vi.fn();
const replace = vi.fn();
const routerPush = vi.fn();
const classes = {
  governanceUpdate: vi.fn(),
  governanceDelete: vi.fn(),
  removeMember: vi.fn(),
  addMember: vi.fn(),
  assignTeacher: vi.fn(),
  transferOwnership: vi.fn(),
  assignSupportTeacher: vi.fn(),
  removeSupportTeacher: vi.fn(),
};
let search = "";
let me: Record<string, unknown> | null = { role: "admin", permissions: ADMIN_ME.permissions };

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a) },
  classesApi: classes,
}));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push: toast }) }));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ me }) }));
vi.mock("@/features/org/orgHooks", () => ({
  useRegions: () => ({ data: [{ id: 1, name: "Tashkent" }] }),
  useBranches: () => ({ data: [{ id: 2, name: "Chilonzor", region: 1, is_active: true }] }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: routerPush, prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/ops/classrooms/45",
}));

const { ClassroomPage, classTabCounts } = await import("../ClassroomPage");
const { lessonToMark } = await import("../ClassHeader");

describe("the lesson the header's Mark button opens", () => {
  const cancelled = { kind: "cancel" as const, reason: "Teacher ill", new_day: null, text: "Lesson cancelled: Teacher ill" };
  const today = (change?: typeof cancelled) => ({ lesson_time: "20:00-22:00", students: 4, marked: null, ...(change ? { change } : {}) });
  const room = (glance: Partial<ClassroomCore["glance"]>) => core({ glance: { ...core().glance, ...glance } });

  it("is today's when the class meets today", () => {
    expect(lessonToMark(room({ last_lesson: "2026-12-01", today: today() }), "2026-12-03")).toEqual({ date: "2026-12-03", today: true });
  });

  it("is the last one held when today's is called off or moved away", () => {
    expect(lessonToMark(room({ last_lesson: "2026-12-01", today: today(cancelled) }), "2026-12-03")).toEqual({ date: "2026-12-01", today: false });
  });

  it("is none when the only register is today's and today's lesson is called off", () => {
    expect(lessonToMark(room({ last_lesson: "2026-12-03", today: today(cancelled) }), "2026-12-03")).toBeNull();
  });

  it("is the last one held on a day the class does not meet", () => {
    expect(lessonToMark(room({ last_lesson: "2026-12-01", today: null }), "2026-12-02")).toEqual({ date: "2026-12-01", today: false });
  });
});

const LOCKED = [
  "name", "subject", "level", "lesson_days", "lesson_time", "lesson_hours", "branch", "room_number", "start_date", "is_active",
  "monthly_price",
];

function core(over: Partial<ClassroomCore> = {}): ClassroomCore {
  return {
    id: 45,
    name: "Junior G21 Math",
    subject: "MATH",
    level: "JUNIOR",
    description: "",
    lesson_days: "ODD",
    lesson_time: "14:00",
    lesson_hours: 2,
    start_date: "2026-09-01",
    room_number: "301",
    branch: { id: 2, name: "Chilonzor" },
    telegram_chat_id: "",
    telegram_group_url: "",
    max_students: null,
    monthly_price: 500000,
    seats_open: false,
    schedule_summary: "",
    is_active: true,
    join_code: "ABC123",
    created_at: "2026-08-20T10:00:00+05:00",
    teacher: { id: 3, name: "Vali Aliyev" },
    tas: [{ id: 4, name: "Sardor TA" }],
    students: 2,
    lcup: { managed: true, group_name: "G21 Math", status: "confirmed", locked_fields: LOCKED },
    glance: { attendance_rate: 64, last_lesson: "2026-10-14", homework: { assignments: 3, handed_in: 4, expected: 6 }, owing: 1, today: null },
    ...over,
  };
}

const UNPAIRED: Partial<ClassroomCore> = { lcup: null, name: "Own class" };

const PARTS: Record<string, unknown> = {
  roster: {
    students: [
      { id: 7, name: "Aziz Tursunov", username: "aziz", avatar_url: null, section: "students", phone: "998935182046", joined_at: null, owes: 250000, attendance_rate: 50, homework_rate: 100 },
      { id: 8, name: "Public Person", username: "pub", avatar_url: null, section: "public", phone: "", joined_at: null, owes: null, attendance_rate: null, homework_rate: null },
    ],
    left: [],
  },
  register: {
    month: "2026-11",
    months: ["2026-10", "2026-11"],
    today: "2026-11-18",
    dates: [
      { date: "2026-11-02", held: true },
      { date: "2026-11-16", held: true },
      { date: "2026-11-20", held: false },
    ],
    students: [
      { id: 7, name: "Aziz Tursunov", section: "students", joined: "2026-10-01", seat_status: "active", frozen_on: null, left: false, marks: { "2026-11-02": "PRESENT", "2026-11-16": "EXCUSED" } },
      { id: 8, name: "Public Person", section: "public", joined: "2026-11-09", seat_status: "frozen", frozen_on: null, left: false, marks: {} },
    ],
  },
  attendance: { sessions: [], rate: null },
  homework: { assignments: [] },
  history: { items: [], truncated: false },
  telegram: { configured: false, health: null, counts: { in_group: null, known: 0, managed: 0, frozen_in_group: 0 }, members: [] },
};

const SESSIONS = { sessions: [{ id: 9, date: "2026-10-14", title: "", lesson_index: null, status: "OPEN" }], schedule_is_usable: true };
const SESSION = {
  id: 9, date: "2026-10-14", title: "", lesson_index: null, status: "OPEN",
  marking: { state: "LOCKED", opens_at: "", closes_at: "", can_mark: true, is_override: true, reason: null },
  roster: [{ student_id: 7, name: "Aziz Tursunov", status: "PRESENT", note: "" }],
};

function route(room: ClassroomCore) {
  get.mockImplementation((url: string) => {
    if (url === "/classes/admin/classrooms/45/") return Promise.resolve({ data: room });
    if (url === "/classes/45/attendance/sessions/") return Promise.resolve({ data: SESSIONS });
    if (url === "/classes/45/attendance/sessions/9/") return Promise.resolve({ data: SESSION });
    const part = /^\/classes\/admin\/classrooms\/45\/(\w+)\/$/.exec(url)?.[1];
    if (part && part in PARTS) return Promise.resolve({ data: PARTS[part] });
    if (url === "/users/admin/people/") return Promise.resolve({ data: { results: [] } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

const partCalls = () =>
  get.mock.calls.map(([u]) => u as string).filter((u) => /^\/classes\/admin\/classrooms\/45\/\w+\/$/.test(u));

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
        <ClassroomPage id={45} />
      </QueryClientProvider>,
    ),
  );
  await settle();
}

const box = (title: string) =>
  ([...host.querySelectorAll("section")].find((s) => s.getAttribute("aria-label") === title) as HTMLElement | undefined) ??
  null;
const button = (scope: ParentNode, text: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

function control(label: string): HTMLInputElement {
  const el = [...host.querySelectorAll("label")].find((l) => l.textContent?.trim().startsWith(label));
  const id = el?.getAttribute("for");
  return (id ? document.getElementById(id) : null) as HTMLInputElement;
}

function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  get.mockReset();
  toast.mockReset();
  replace.mockReset();
  routerPush.mockReset();
  for (const fn of Object.values(classes)) fn.mockReset();
  search = "";
  me = { role: "admin", permissions: ADMIN_ME.permissions };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a class that follows lc-up", () => {
  it("locks lc-up's fields on Details and saves only ours", async () => {
    route(core());
    classes.governanceUpdate.mockResolvedValue({});
    await renderPage("tab=details");
    expect(host.querySelector("h1")?.textContent).toBe("Junior G21 Math | Aliyev");
    for (const label of ["Nomi", "Daraja", "Dars kunlari", "Dars vaqti", "Dars davomiyligi", "Boshlanish sanasi", "Xona", "Filial"]) {
      expect(control(label).disabled).toBe(true);
    }
    expect(box("Guruh ma'lumotlari")!.textContent).toContain("lc-up'da belgilanadi");
    for (const label of ["Tavsif", "Telegram chat ID", "Telegram havolasi", "Eng ko'p talaba soni"]) {
      expect(control(label).disabled).toBe(false);
    }

    typeInto(control("Tavsif") as unknown as HTMLTextAreaElement, "Morning group");
    act(() => button(box("Guruh ma'lumotlari")!, "Saqlash")!.click());
    await settle();
    const [id, payload] = classes.governanceUpdate.mock.calls[0];
    expect(id).toBe(45);
    expect(payload).toMatchObject({ description: "Morning group" });
    for (const field of LOCKED) expect(payload).not.toHaveProperty(field);
  });

  it("shows the server's reason when a save is refused", async () => {
    route(core());
    classes.governanceUpdate.mockRejectedValue({ response: { data: { detail: "lc-up sets room number for this class." } } });
    await renderPage("tab=details");
    act(() => button(box("Guruh ma'lumotlari")!, "Saqlash")!.click());
    await settle();
    expect(box("Guruh ma'lumotlari")!.textContent).toContain("lc-up sets room number for this class.");
  });

  it("closes archive and delete — lc-up owns the class — and says so in the menu, not in a paragraph", async () => {
    route(core());
    await renderPage();
    const header = host.querySelector("h1")!.closest("section") as HTMLElement;
    expect(header.querySelector('button[aria-label^="lc-up\'dan sinxronlanadi"]')).not.toBeNull();
    expect(header.textContent).not.toContain("lc-up'da boshqariladi");
    act(() => (host.querySelector('[aria-label="Boshqa amallar"]') as HTMLButtonElement).click());
    const items = [...host.querySelectorAll('[role="menuitem"]')];
    expect(items.map((i) => i.textContent)).toEqual([
      "Guruh ma'lumotlari",
      "ArxivlashBu guruhni lc-up boshqaradi: lc-up'da o'zgartiring.",
      "Guruhni o'chirishBu guruhni lc-up boshqaradi: lc-up'da o'zgartiring.",
    ]);
    expect(items.slice(1).map((i) => i.getAttribute("aria-disabled"))).toEqual(["true", "true"]);
  });

  it("says in the form why lc-up's fields are locked", async () => {
    route(core());
    await renderPage("tab=details");
    expect(box("Guruh ma'lumotlari")!.textContent).toContain("Bu guruh lc-up'dagi guruhiga ergashadi");
    // The group's name is said once, in the Summary, as plain text.
    expect(box("Qisqacha")!.textContent).toContain("G21 Math");
  });

  it("offers no student add or remove", async () => {
    route(core());
    await renderPage();
    const students = host.querySelector('aside[aria-label="Talabalar"]') as HTMLElement;
    expect(students.textContent).toContain("Talabalar lc-up'dan keladi");
    expect(button(students, "Qo'shish")).toBeUndefined();
    act(() => (students.querySelector('[aria-label="Aziz Tursunov: boshqa amallar"]') as HTMLButtonElement).click());
    expect([...students.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toEqual(["Profilni ochish"]);
  });

  it("keeps the teacher lc-up's and the support teachers ours", async () => {
    route(core());
    classes.removeSupportTeacher.mockResolvedValue(undefined);
    await renderPage("tab=staff");
    const staff = box("Xodimlar")!;
    expect(staff.textContent).toContain("lc-up'da belgilanadi");
    expect(button(staff, "O'qituvchi qilish")).toBeUndefined();
    act(() => button(staff, "Olib tashlash")!.click());
    await settle();
    expect(classes.removeSupportTeacher).toHaveBeenCalledWith(45, 4);
  });
});

describe("any other class", () => {
  it("is editable throughout and can be deleted after a confirm", async () => {
    route(core(UNPAIRED));
    classes.governanceDelete.mockResolvedValue(undefined);
    await renderPage("_changelist_filters=lcup%3Dunpaired&tab=details");
    expect(control("Nomi").disabled).toBe(false);
    expect(box("Guruh ma'lumotlari")!.textContent).not.toContain("lc-up'da belgilanadi");

    // Delete is the rare, destructive one: behind ⋮.
    expect(button(host, "Guruhni o'chirish")).toBeUndefined();
    act(() => (host.querySelector('[aria-label="Boshqa amallar"]') as HTMLButtonElement).click());
    act(() => button(host, "Guruhni o'chirish")!.click());
    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("ortga qaytarib bo'lmaydi");
    act(() => button(dialog, "O'chirish")!.click());
    await settle();
    expect(classes.governanceDelete).toHaveBeenCalledWith(45);
    expect(routerPush).toHaveBeenCalledWith("/ops/classrooms?lcup=unpaired");
  });

  it("archives from ⋮", async () => {
    route(core(UNPAIRED));
    classes.governanceUpdate.mockResolvedValue({});
    await renderPage();
    act(() => (host.querySelector('[aria-label="Boshqa amallar"]') as HTMLButtonElement).click());
    act(() => button(host, "Arxivlash")!.click());
    await settle();
    expect(classes.governanceUpdate).toHaveBeenCalledWith(45, { is_active: false });
  });

  it("names its support teachers in the header, not again in the Summary", async () => {
    route(core(UNPAIRED));
    await renderPage("tab=details");
    const header = host.querySelector("h1")!.closest("section") as HTMLElement;
    expect(header.querySelector('a[href="/ops/staff/4"]')?.textContent).toBe("Sardor TA");
    expect(box("Qisqacha")!.textContent).not.toContain("Yordamchi o'qituvchilar");
  });

  it("removes a student from the roster's ⋮", async () => {
    route(core(UNPAIRED));
    classes.removeMember.mockResolvedValue(undefined);
    await renderPage();
    const students = host.querySelector('aside[aria-label="Talabalar"]') as HTMLElement;
    act(() => (students.querySelector('[aria-label="Aziz Tursunov: boshqa amallar"]') as HTMLButtonElement).click());
    act(() => [...students.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((i) => i.textContent === "Olib tashlash")!.click());
    await settle();
    expect(classes.removeMember).toHaveBeenCalledWith(45, 7);
  });

  it("adds a student from the roster's Add, in a sheet", async () => {
    route(core(UNPAIRED));
    await renderPage();
    const students = host.querySelector('aside[aria-label="Talabalar"]') as HTMLElement;
    act(() => button(students, "Qo'shish")!.click());
    await settle();
    const sheet = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(sheet.textContent).toContain("Talaba qo'shish");
    expect(sheet.querySelector('input[placeholder^="Ism, login"]')).not.toBeNull();
  });
});

describe("the header", () => {
  /** The card holding the h1: the class's header. */
  const header = () => host.querySelector("h1")!.closest("section") as HTMLElement;

  it("titles the group with its teacher's surname and says its facts as lc-up's bold-label rows", async () => {
    route(core());
    await renderPage();
    expect(host.querySelector("h1")?.textContent).toBe("Junior G21 Math | Aliyev");
    const facts = Object.fromEntries([...header().querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]));
    expect(facts).toMatchObject({
      "O'qituvchi:": "Vali Aliyev",
      "Kurs:": "Junior Math",
      "Dars kunlari:": "Dushanba, Chorshanba, Juma",
      "Vaqt:": "14:00",
      "Xona:": "301-xona",
      "Narx:": "oyiga 500,000 so'm",
      "Boshlanish sanasi:": "1-sentabr, 2026",
      "Filial:": "Chilonzor",
    });
    expect(header().querySelector('[data-course="junior"]')?.textContent).toBe("Junior Math");
    expect(header().querySelector('a[href="/ops/staff/3"]')?.textContent).toBe("Vali Aliyev");
  });

  it("keeps the price to view_money", async () => {
    me = { role: "admin", permissions: ADMIN_ME.permissions.filter((p) => p !== "view_money") };
    route(core());
    await renderPage();
    expect(header().textContent).not.toContain("oyiga");
  });

  it("counts the students apart from the demo seats: 2 students · +1 demo, on the header, the tab count and the roster", async () => {
    const roster = PARTS.roster;
    PARTS.roster = {
      students: [
        ...(roster as { students: object[] }).students,
        { id: 9, name: "Demo Kid", username: "kid", avatar_url: null, section: "students", phone: "", joined_at: null, seat_status: "trial", seat_start_date: "2026-11-10", owes: null, attendance_rate: null, homework_rate: null, demo_lessons: 1 },
      ],
      left: [],
    };
    try {
      route(core({ demo: 1 }));
      await renderPage();
      expect(header().textContent).toContain("2 ta talaba · +1 demo");
      expect(classTabCounts(core({ demo: 1 })).students?.count).toBe("2 +1 demo");
      expect(classTabCounts(core({ students: 0, demo: 0 })).students).toBeUndefined();
      const aside = host.querySelector('aside[aria-label="Talabalar"]') as HTMLElement;
      expect(aside.textContent).toContain("+1 demo");
      const rows = [...aside.querySelectorAll('[data-testid="roster-row"]')].map((r) => r.textContent);
      expect(rows).toHaveLength(2);
      expect(rows.join()).not.toContain("Demo Kid");
      const block = aside.querySelector('[aria-label="Demo"]') as HTMLElement;
      expect(block.textContent).toContain("Demo (1)");
      expect(block.textContent).toContain("Demo Kid");
      expect(block.textContent).toContain("DEMO");
      expect(block.textContent).toContain("1 ta dars");
      // After the paying rows.
      expect(aside.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_CONTAINED_BY).toBeTruthy();
      expect(aside.textContent!.indexOf("Demo Kid")).toBeGreaterThan(aside.textContent!.indexOf("Public Person"));
    } finally {
      PARTS.roster = roster;
    }
  });

  it("a full class still counts the demo seat as a chair", async () => {
    route(core({ students: 2, demo: 1, max_students: 3 }));
    await renderPage();
    expect(header().textContent).toContain("To'lgan");
  });

  it("says whether today's lesson is marked", async () => {
    route(core({ glance: { ...core().glance, today: { lesson_time: "14:00", students: 2, marked: null } } }));
    await renderPage();
    expect(header().textContent).toContain("Bugun 14:00 · hali belgilanmagan");
    act(() => root.unmount());
    root = createRoot(host);
    route(core({ glance: { ...core().glance, today: { lesson_time: "14:00", students: 2, marked: { present: 1, late: 0, absent: 1, excused: 0 } } } }));
    await renderPage();
    expect(header().textContent).toContain("Bugun 14:00 · 2 / 2 ta talaba belgilandi");
  });

  it("says a cancelled lesson is cancelled, with the reason, instead of counting marks", async () => {
    const change = { kind: "cancel" as const, reason: "Teacher ill", new_day: null, text: "Lesson cancelled: Teacher ill" };
    route(core({ glance: { ...core().glance, today: { lesson_time: "20:00-22:00", students: 4, marked: null, change } } }));
    await renderPage();
    expect(header().textContent).toContain("Lesson cancelled: Teacher ill");
    expect(header().textContent).not.toContain("belgilan");
    expect(header().textContent).not.toContain("Bugun");
  });

  it("marks the last lesson from the header for an admin, and not for a teacher", async () => {
    route(core());
    await renderPage();
    expect(button(header(), "Chorshanba darsini belgilash")).toBeDefined();
    act(() => root.unmount());
    root = createRoot(host);
    me = { role: "teacher", permissions: TEACHER_ME.permissions };
    route(core());
    await renderPage();
    expect([...header().querySelectorAll("button")].some((b) => b.textContent?.endsWith("darsini belgilash"))).toBe(false);
  });

  it("opens the classroom register itself in a sheet", async () => {
    route(core());
    await renderPage();
    act(() => button(header(), "Chorshanba darsini belgilash")!.click());
    await settle();
    const sheet = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(sheet.textContent).toContain("Chorshanba darsini belgilash");
    expect(get).toHaveBeenCalledWith("/classes/45/attendance/sessions/");
    expect(sheet.textContent).toContain("Aziz Tursunov");
  });

  it("offers SMS all to the desk, prefilled with this class", async () => {
    route(core());
    await renderPage();
    const link = [...header().querySelectorAll("a")].find((a) => a.textContent === "Hammaga SMS");
    expect(link?.getAttribute("href")).toBe("/ops/sms/campaigns/new?classroom=45");
    act(() => root.unmount());
    root = createRoot(host);
    me = { role: "teacher", permissions: TEACHER_ME.permissions };
    route(core());
    await renderPage();
    expect([...header().querySelectorAll("a")].some((a) => a.textContent === "Hammaga SMS")).toBe(false);
  });

  it("counts what the tabs hold on the tabs", async () => {
    route(core());
    await renderPage();
    const tab = (name: string) => [...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.startsWith(name))!;
    expect(tab("Davomat").textContent).toBe("Davomat64%");
    expect(tab("Uy vazifasi").textContent).toBe("Uy vazifasi3");
  });

  it("says Full when the class has no seat left", async () => {
    route(core({ max_students: 2 }));
    await renderPage();
    expect(header().textContent).toContain("To'lgan");
  });
});

describe("the roster", () => {
  const aside = () => host.querySelector('aside[aria-label="Talabalar"]') as HTMLElement;

  it("numbers each student with a dot, their phone and what they owe, signed", async () => {
    route(core());
    await renderPage();
    const rows = [...aside().querySelectorAll('[data-testid="roster-row"]')];
    expect(rows.map((r) => r.querySelector('[role="img"]')?.getAttribute("aria-label"))).toEqual(["Qarzi bor", "Faol"]);
    expect(rows[0].textContent).toContain("+998 93 518 20 46");
    expect(rows[0].textContent).toContain("−250,000");
    expect(aside().querySelector('a[href="/ops/students/7"]')?.textContent).toBe("Aziz Tursunov");
    expect(aside().querySelector('a[href="/ops/public/8"]')?.textContent).toBe("Public Person");
    expect(aside().textContent).toContain("Qarzi bor1");
  });

  it("hides the debt from a viewer without view_money", async () => {
    me = { role: "admin", permissions: ADMIN_ME.permissions.filter((p) => p !== "view_money") };
    route(core());
    await renderPage();
    expect(aside().textContent).not.toContain("250,000");
    expect(aside().textContent).not.toContain("Qarzi bor");
  });

  it("sorts Z to A and back", async () => {
    route(core());
    await renderPage();
    act(() => (aside().querySelector('[aria-label="Z dan A gacha saralash"]') as HTMLButtonElement).click());
    const names = [...aside().querySelectorAll('[data-testid="roster-row"] a')].map((a) => a.textContent);
    expect(names).toEqual(["Public Person", "Aziz Tursunov"]);
  });
});

describe("the register grid", () => {
  it("draws the month's lessons by student, each cell its mark", async () => {
    route(core());
    await renderPage();
    const grid = box("Jurnal")!;
    const heads = [...grid.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["Talaba", "2-noyabr", "16-noyabr", "20-noyabr"]);
    const cells = (name: string) =>
      [...[...grid.querySelectorAll("tbody tr")].find((tr) => tr.textContent?.includes(name))!.querySelectorAll('[role="img"]')].map((c) =>
        c.getAttribute("aria-label"),
      );
    expect(cells("Aziz")).toEqual(["Keldi", "Sababli", "Hali belgilanmagan"]);
    // Joined on 9 Nov: the 2nd was before them; frozen since: the rest is frozen.
    expect(cells("Public")).toEqual(["Hali guruhda emas", "Muzlatilgan", "Muzlatilgan"]);
  });

  it("asks for another month", async () => {
    route(core());
    await renderPage();
    const october = [...box("Jurnal")!.querySelectorAll('[role="radio"]')].find((r) => r.textContent === "Oktabr") as HTMLElement;
    act(() => october.click());
    await settle();
    expect(get).toHaveBeenCalledWith("/classes/admin/classrooms/45/register/", { params: { month: "2026-10" } });
  });

  it("marks a demo student's row with the DEMO badge, after the paying rows", async () => {
    route(core());
    const base = get.getMockImplementation()!;
    get.mockImplementation((url: string, config?: unknown) => {
      if (url !== "/classes/admin/classrooms/45/register/") return base(url, config);
      return Promise.resolve({
        data: {
          ...(PARTS.register as object),
          students: [
            { id: 7, name: "Zoya Paying", section: "students", joined: "2026-10-01", seat_status: "active", is_demo: false, frozen_on: null, left: false, marks: {} },
            { id: 9, name: "Alim Trial", section: "students", joined: "2026-11-02", seat_status: "trial", is_demo: true, frozen_on: null, left: false, marks: { "2026-11-02": "PRESENT" } },
          ],
        },
      });
    });
    await renderPage();
    const rows = [...box("Jurnal")!.querySelectorAll("tbody tr")];
    expect(rows.map((tr) => tr.querySelector("td")?.textContent)).toEqual(["Zoya Paying", expect.stringContaining("Alim Trial")]);
    expect(rows[0].querySelector("td")?.textContent).not.toContain("DEMO");
    expect(rows[1].querySelector("td")?.textContent).toContain("DEMO");
  });

  it("says a failed load failed, with a retry", async () => {
    route(core());
    const base = get.getMockImplementation()!;
    get.mockImplementation((url: string, config?: unknown) =>
      url === "/classes/admin/classrooms/45/register/" ? Promise.reject(new Error("down")) : base(url, config),
    );
    await renderPage();
    const grid = box("Jurnal")!;
    expect(grid.textContent).toContain("Jurnal yuklanmadi.");
    expect(button(grid, "Qayta urinish")).toBeDefined();
  });
});

describe("the tabs", () => {
  it("open on Attendance, and fetch a part only when its tab opens", async () => {
    route(core());
    await renderPage();
    expect(partCalls().sort()).toEqual([
      "/classes/admin/classrooms/45/attendance/",
      "/classes/admin/classrooms/45/register/",
      "/classes/admin/classrooms/45/roster/",
    ]);
    act(() => root.unmount());
    root = createRoot(host);
    get.mockClear();
    await renderPage("tab=homework");
    expect(partCalls().sort()).toEqual(["/classes/admin/classrooms/45/homework/", "/classes/admin/classrooms/45/roster/"]);
  });

  it("are lc-up's, then Details; the old Overview opens Details", async () => {
    route(core());
    await renderPage("tab=overview");
    const tabs = [...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.replace(/\d+%?$/, ""));
    expect(tabs).toEqual(["Davomat", "Uy vazifasi", "Reyting", "Tarix", "Izohlar", "Telegram", "Xodimlar", "Batafsil"]);
    expect(box("Guruh ma'lumotlari")).not.toBeNull();
  });

  it("rank the students on Rating by attendance, and say the marks rating is not kept", async () => {
    route(core());
    await renderPage("tab=rating");
    const rating = box("Reyting")!;
    expect(rating.textContent).toContain("Baholar hozircha bu tizimda saqlanmaydi");
    expect([...rating.querySelectorAll("tbody tr")].map((tr) => tr.children[1].textContent)).toEqual(["Aziz Tursunov", "Public Person"]);
  });

  it("keep the group's notes on Izohlar", async () => {
    route(core());
    const fallback = get.getMockImplementation()!;
    get.mockImplementation((url: string, ...rest: unknown[]) =>
      url === "/office/notes/?classroom=45"
        ? Promise.resolve({ data: { rows: [{ id: 3, text: "Xona 301 ga ko'chdi", author: "Aziza", created_at: "2026-12-04T10:00:00+05:00", can_delete: false }] } })
        : fallback(url, ...rest),
    );
    await renderPage("tab=notes");
    expect(host.querySelector('[data-testid="not-kept"]')).toBeNull();
    const panel = host.querySelector('section[aria-label="Izohlar"]')!;
    expect(panel.querySelector("tbody tr")?.textContent).toContain("Xona 301 ga ko'chdi");
    expect(panel.querySelector('button[aria-label^="O\'chirish"]')).toBeNull();
  });

  it("colour a homework's share only once it is due", async () => {
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const earlier = new Date(Date.now() - 3 * 86_400_000).toISOString();
    PARTS.homework = {
      assignments: [
        { id: 1, title: "Not due yet", due_at: later, turned_in: 1, students: 7 },
        { id: 2, title: "Past due", due_at: earlier, turned_in: 1, students: 7 },
      ],
    };
    try {
      route(core());
      await renderPage("tab=homework");
      const cell = (title: string) =>
        [...box("Uy vazifasi")!.querySelectorAll("tbody tr")].find((tr) => tr.textContent?.includes(title))!.lastElementChild!;
      expect(cell("Not due yet").className).not.toContain("text-ms-critical-fg");
      expect(cell("Past due").className).toContain("text-ms-critical-fg");
    } finally {
      PARTS.homework = { assignments: [] };
    }
  });

  it("open in the address and keep the list it came from", async () => {
    route(core());
    await renderPage("_changelist_filters=q%3D301");
    const tab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => t.textContent === "Tarix")!;
    act(() => tab.click());
    expect(replace).toHaveBeenCalledWith("/ops/classrooms/45?_changelist_filters=q%3D301&tab=history", { scroll: false });
  });

  it("on a phone, put the roster in a Students tab after the Register", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("max-width: 767px"), media: query, addEventListener: () => {}, removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      route(core());
      await renderPage("tab=students");
      const tabs = [...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.replace(/\d+%?$/, ""));
      expect(tabs.slice(0, 4)).toEqual(["Jurnal", "Talabalar", "Uy vazifasi", "Tarix"]);
      expect(host.querySelector('aside[aria-label="Talabalar"]')).toBeNull();
      expect(box("Talabalar")!.querySelector('a[href="/ops/students/7"]')?.textContent).toBe("Aziz Tursunov");
    } finally {
      window.matchMedia = original;
    }
  });

  it("say a missing class does not exist", async () => {
    get.mockImplementation(() => Promise.reject({ response: { status: 404 } }));
    await renderPage();
    expect(host.textContent).toContain("Bunday guruh yo'q.");
  });
});

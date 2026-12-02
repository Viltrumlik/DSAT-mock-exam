/**
 * A lesson day cancelled or moved from the group page's register grid (owner, 2026-11-25): a "⋯" on a day only for
 * whoever holds manage_lessons, a struck-through cancelled column, where a moved lesson went or came from, and dialogs
 * that post the day and the reason, then say what the money did.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClassroomRegister } from "../classroomsApi";

const get = vi.fn();
const post = vi.fn();
let me: Record<string, unknown> | null = null;

vi.mock("@/lib/api", () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ me }) }));

const { RegisterGrid } = await import("../sections/RegisterGrid");

const REGISTER: ClassroomRegister = {
  month: "2026-12",
  months: ["2026-12"],
  today: "2026-12-09",
  dates: [
    { date: "2026-12-07", held: true, change: null },
    { date: "2026-12-09", held: false, change: { id: 11, kind: "cancel", reason: "Teacher ill", holiday: false } },
    { date: "2026-12-11", held: false, change: { id: 12, kind: "move", reason: "Room taken", holiday: false, new_day: "2026-12-12" } },
    { date: "2026-12-12", held: false, change: { id: 12, kind: "move", reason: "Room taken", holiday: false, from_day: "2026-12-11" } },
    { date: "2026-12-14", held: false, change: { id: 13, kind: "cancel", reason: "Independence Day", holiday: true } },
    { date: "2026-12-16", held: false, change: null },
  ],
  students: [
    {
      id: 1, name: "Ali Valiyev", section: "students", joined: "2026-11-01", seat_status: "active", frozen_on: null,
      left: false, marks: { "2026-12-07": "PRESENT" },
    },
  ],
};

const MONEY = { voided: 2, students: 2, amount: 77_000, charged: 0, charged_amount: 0, unfrozen: 0 };
/** A move between two days gone by: one lesson given back, the same one charged on its new day. */
const MOVED = { voided: 1, students: 1, amount: 38_500, charged: 1, charged_amount: 38_500, unfrozen: 0 };
const NONE = { voided: 0, students: 0, amount: 0, charged: 0, charged_amount: 0, unfrozen: 0 };

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  get.mockReset();
  post.mockReset();
  get.mockImplementation((url: string) => {
    if (url === "/classes/admin/classrooms/45/register/") return Promise.resolve({ data: REGISTER });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  me = { permissions: ["view_people", "manage_lessons"] };
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function settle() {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <RegisterGrid roomId={45} />
      </QueryClientProvider>,
    );
  });
  await settle();
}

async function click(el: Element | null | undefined) {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const dayMenu = (day: string) => host.querySelector(`button[aria-label="${day} darsini o'zgartirish"]`);
const menuItems = () => [...document.body.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim());
const item = (label: string) => [...document.body.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.trim() === label);
const dialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement | null;
const button = (label: string) => [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => b.textContent?.trim() === label);
const head = (day: string) => [...host.querySelectorAll("thead th")].find((th) => th.textContent?.startsWith(day)) as HTMLElement;

describe("Register grid — lesson changes", () => {
  it("offers no day menu without manage_lessons", async () => {
    me = { permissions: ["view_people", "manage_groups"] };
    await mount();
    expect(host.querySelectorAll(`button[aria-label$="darsini o'zgartirish"]`).length).toBe(0);
  });

  it("offers Cancel and Move on a day as the timetable has it, and Undo on a changed one, a centre holiday too", async () => {
    await mount();
    const days = [...host.querySelectorAll(`button[aria-label$="darsini o'zgartirish"]`)].map((b) => b.getAttribute("aria-label"));
    expect(days).toEqual(["7-dekabr", "9-dekabr", "11-dekabr", "12-dekabr", "14-dekabr", "16-dekabr"].map((d) => `${d} darsini o'zgartirish`));
    await click(dayMenu("7-dekabr"));
    expect(menuItems()).toEqual(["Darsni bekor qilish…", "Darsni ko'chirish…"]);
  });

  it("offers Undo on a changed day", async () => {
    await mount();
    await click(dayMenu("9-dekabr"));
    expect(menuItems()).toEqual(["Ortga qaytarish"]);
  });

  it("strikes a cancelled column through and says where a moved lesson went and came from", async () => {
    await mount();
    const struck = (day: string) => head(day).querySelector(".line-through")?.textContent;
    expect(struck("9-dekabr")).toBe("9-dekabr");
    expect(head("9-dekabr").textContent).toContain("Bekor qilindi: Teacher ill");
    expect(head("9-dekabr").querySelector("[title]")?.getAttribute("title")).toBe("Bekor qilindi: Teacher ill");
    expect(struck("11-dekabr")).toBeUndefined();
    expect(head("11-dekabr").textContent).toContain("12-dekabrga ko'chirildi");
    expect(head("12-dekabr").textContent).toContain("11-dekabrdan ko'chirildi");
    expect(struck("14-dekabr")).toBe("14-dekabr");
    expect(head("14-dekabr").textContent).toContain("Bekor qilindi: Independence Day");
    // Nobody had a lesson on a day off; the lesson moved in is there to be marked.
    const cells = [...host.querySelectorAll("tbody td span[role='img']")].map((c) => c.getAttribute("title"));
    expect(cells).toEqual(["Keldi", "Dars yo'q", "Dars yo'q", "Hali belgilanmagan", "Dars yo'q", "Hali belgilanmagan"]);
  });

  it("cancels a lesson with a reason, then says what came back", async () => {
    post.mockResolvedValue({ data: { change: { id: 21 }, money: MONEY } });
    await mount();
    await click(dayMenu("7-dekabr"));
    await click(item("Darsni bekor qilish…"));
    expect(dialog()?.textContent).toContain("7-dekabr darsi bekor qilinsinmi?");
    await click(button("Darsni bekor qilish"));
    expect(dialog()?.textContent).toContain("Darsni o'zgartirish uchun sabab kiriting.");
    expect(post).not.toHaveBeenCalled();
    setValue(dialog()!.querySelector("textarea")!, "Teacher ill");
    await click(button("Darsni bekor qilish"));
    expect(post).toHaveBeenCalledWith("/classes/admin/classrooms/45/lessons/cancel/", { day: "2026-12-07", reason: "Teacher ill" });
    expect(dialog()?.textContent).toContain("2 ta talabaga qaytarildi: 77,000 so'm");
    get.mockClear();
    await click(button("Tayyor"));
    expect(dialog()).toBeNull();
    expect(get).toHaveBeenCalledWith("/classes/admin/classrooms/45/register/", expect.anything());
  });

  it("says so when nothing had been charged", async () => {
    post.mockResolvedValue({ data: { change: { id: 21 }, money: NONE } });
    await mount();
    await click(dayMenu("16-dekabr"));
    await click(item("Darsni bekor qilish…"));
    setValue(dialog()!.querySelector("textarea")!, "Teacher ill");
    await click(button("Darsni bekor qilish"));
    expect(dialog()?.textContent).toContain("Bu kun uchun hech narsa hisoblanmagan, shuning uchun hech narsa qaytarilmaydi.");
  });

  it("moves a lesson to a new day, then says when it is charged", async () => {
    post.mockResolvedValue({ data: { change: { id: 22, new_day: "2026-12-17" }, money: MOVED } });
    await mount();
    await click(dayMenu("16-dekabr"));
    await click(item("Darsni ko'chirish…"));
    setValue(dialog()!.querySelector('input[type="date"]') as HTMLInputElement, "2026-12-17");
    setValue(dialog()!.querySelector("textarea")!, "Teacher at a seminar");
    await click(button("Darsni ko'chirish"));
    expect(post).toHaveBeenCalledWith("/classes/admin/classrooms/45/lessons/move/", {
      day: "2026-12-16", new_day: "2026-12-17", reason: "Teacher at a seminar",
    });
    expect(dialog()?.textContent).toContain("17-dekabr kuni hisoblandi");
    expect(dialog()?.textContent).toContain("Balanslar o'zgarmadi.");
  });

  it("says a lesson moved to a day nobody is charged for yet is held there", async () => {
    post.mockResolvedValue({ data: { change: { id: 22, new_day: "2026-12-17" }, money: NONE } });
    await mount();
    await click(dayMenu("16-dekabr"));
    await click(item("Darsni ko'chirish…"));
    setValue(dialog()!.querySelector('input[type="date"]') as HTMLInputElement, "2026-12-17");
    setValue(dialog()!.querySelector("textarea")!, "Teacher at a seminar");
    await click(button("Darsni ko'chirish"));
    expect(dialog()?.textContent).toContain("17-dekabr kuniga qoldirildi");
    expect(dialog()?.textContent).not.toContain("kuni hisoblandi");
    expect(dialog()?.textContent).toContain("Pul harakati bo'lmadi.");
  });

  it("keeps the server's refusal on screen", async () => {
    post.mockRejectedValue({ response: { data: { detail: "Junior G1 already has a lesson on 9 Dec. Choose a day it does not meet." } } });
    await mount();
    await click(dayMenu("16-dekabr"));
    await click(item("Darsni ko'chirish…"));
    setValue(dialog()!.querySelector('input[type="date"]') as HTMLInputElement, "2026-12-09");
    setValue(dialog()!.querySelector("textarea")!, "r");
    await click(button("Darsni ko'chirish"));
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      "Junior G1 already has a lesson on 9 Dec. Choose a day it does not meet.",
    );
  });

  it("undoes a change by its id, then says what it did to the balances", async () => {
    post.mockResolvedValue({ data: { change: { id: 12 }, money: MOVED } });
    await mount();
    await click(dayMenu("12-dekabr"));
    await click(item("Ortga qaytarish"));
    expect(dialog()?.textContent).toContain("Dars 11-dekabrga qaytadi va 12-dekabr kuni emas, o'sha kuni hisoblanadi.");
    await click(button("Ortga qaytarish"));
    expect(post).toHaveBeenCalledWith("/classes/admin/lesson-changes/12/undo/", {});
    expect(dialog()?.textContent).toContain("Balanslar o'zgarmadi.");
    await click(button("Tayyor"));
    expect(dialog()).toBeNull();
  });

  it("undoes a centre holiday from its column, for every group", async () => {
    post.mockResolvedValue({ data: { change: { id: 13 }, money: { ...NONE, charged: 3, charged_amount: 115_500 } } });
    await mount();
    await click(dayMenu("14-dekabr"));
    expect(menuItems()).toEqual(["Ortga qaytarish"]);
    await click(item("Ortga qaytarish"));
    expect(dialog()?.textContent).toContain("14-dekabr kuni barcha guruhlarning darsi qayta o'tadi va hisoblanadi.");
    await click(button("Ortga qaytarish"));
    expect(post).toHaveBeenCalledWith("/classes/admin/lesson-changes/13/undo/", {});
    expect(dialog()?.textContent).toContain("Jami hisoblandi: 115,500 so'm.");
  });
});

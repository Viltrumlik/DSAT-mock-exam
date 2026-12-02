/**
 * ⌘K (design handoff v0.3, Overlays board and Main · E, layer 3): every page this person may open,
 * and a few actions, one keystroke away. It is built from the menu the person already sees, so a
 * page hidden from a role's menu is never one search away.
 */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }) }));

const { CommandPalette } = await import("../CommandPalette");
const { consoleCommands } = await import("../commands");
const { OPS_NAV_GROUPS, visibleNav } = await import("@/features/ops/shell/opsNav");

type Cmd = ReturnType<typeof consoleCommands>[number];
const SUPER_ADMIN = { role: "super_admin", permissions: ["*"] };
/** What GET /users/me/ gives an administrator since the CRM permissions (PR 2). */
const ADMIN = {
  role: "admin",
  permissions: ["adjust_balance", "assign_access", "create_classroom", "debt_freeze", "edit_people", "enroll", "events_shop", "lcup_tools", "manage_groups", "manage_seats", "manage_tests", "manage_users", "send_debt_sms", "send_sms", "set_prices", "submit_test", "take_payment", "view_dashboard", "view_money", "view_people", "view_reports", "void_payment"],
};

let host: HTMLDivElement;
let root: Root;

function Harness({ commands }: { commands: Cmd[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button">before</button>
      <CommandPalette open={open} onOpenChange={setOpen} commands={commands} />
    </>
  );
}

function render(commands: Cmd[]) {
  act(() => root.render(<Harness commands={commands} />));
}

const key = (init: KeyboardEventInit, target: EventTarget = document) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
const combobox = () => document.body.querySelector<HTMLInputElement>('[role="combobox"]');
const options = () => [...document.body.querySelectorAll('[role="option"]')].map((o) => o.textContent ?? "");
function type(text: string) {
  const input = combobox()!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  push.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("CommandPalette", () => {
  it("opens with ⌘K and with Ctrl+K, and closes with Escape", () => {
    render(consoleCommands(visibleNav(OPS_NAV_GROUPS, SUPER_ADMIN)));
    expect(combobox()).toBeNull();
    key({ key: "k", metaKey: true });
    expect(combobox()).not.toBeNull();
    key({ key: "Escape" }, combobox()!);
    expect(combobox()).toBeNull();
    key({ key: "k", ctrlKey: true });
    expect(combobox()).not.toBeNull();
  });

  it("is a combobox driving a listbox", () => {
    render(consoleCommands(visibleNav(OPS_NAV_GROUPS, SUPER_ADMIN)));
    key({ key: "k", metaKey: true });
    const input = combobox()!;
    const listId = input.getAttribute("aria-controls")!;
    expect(document.getElementById(listId)?.getAttribute("role")).toBe("listbox");
    expect(input.getAttribute("aria-expanded")).toBe("true");
    const active = input.getAttribute("aria-activedescendant")!;
    expect(document.getElementById(active)?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(input);
  });

  it("filters by name, ignoring case, accents, apostrophes and punctuation", () => {
    const extra: Cmd = { id: "x", label: "Oʻquv markazi", group: "Actions", icon: "home", run: () => {} };
    render(consoleCommands(visibleNav(OPS_NAV_GROUPS, SUPER_ADMIN), [extra]));
    key({ key: "k", metaKey: true });
    type("lcup");
    expect(options().some((o) => o.includes("lc-up bog'lanishi"))).toBe(true);
    expect(options().some((o) => o.includes("Talabalar"))).toBe(false);
    type("o'quv");
    expect(options().some((o) => o.includes("Oʻquv markazi"))).toBe(true);
    type("SUPPORT soatlari");
    expect(options().some((o) => o.includes("Support soatlari"))).toBe(true);
    // "e'lon", "eʻlon" and "elon" all find E'lon yuborish.
    type("elon");
    expect(options().some((o) => o.includes("E'lon yuborish"))).toBe(true);
  });

  it("says so when nothing matches, rather than showing an empty box", () => {
    render(consoleCommands(visibleNav(OPS_NAV_GROUPS, SUPER_ADMIN)));
    key({ key: "k", metaKey: true });
    type("zzzz");
    expect(options()).toHaveLength(0);
    expect(document.body.textContent).toContain("“zzzz” topilmadi. Bo'lim nomini yozing — Talabalar, Moliya, Guruhlar.");
  });

  it("moves with the arrows, goes with Enter, and gives focus back", () => {
    render(consoleCommands(visibleNav(OPS_NAV_GROUPS, SUPER_ADMIN)));
    const before = host.querySelector("button")!;
    act(() => before.focus());
    key({ key: "k", metaKey: true });
    type("s");
    const first = combobox()!.getAttribute("aria-activedescendant");
    key({ key: "ArrowDown" }, combobox()!);
    const second = combobox()!.getAttribute("aria-activedescendant");
    expect(second).not.toBe(first);
    const target = document.getElementById(second!)!.getAttribute("data-href");
    key({ key: "Enter" }, combobox()!);
    expect(push).toHaveBeenCalledWith(target);
    expect(combobox()).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  it("does not offer a desk admin the pages their menu hides", () => {
    render(consoleCommands(visibleNav(OPS_NAV_GROUPS, ADMIN)));
    key({ key: "k", metaKey: true });
    const all = options().join("|");
    expect(all).toContain("Talabalar");
    expect(all).not.toContain("E'lon yuborish");
    expect(all).not.toContain("Jurnallar");
    expect(all).not.toContain("Midterm natijalari");
  });

  it("keeps Tab and Shift+Tab inside the dialog while it is open", () => {
    render(consoleCommands(visibleNav(OPS_NAV_GROUPS, SUPER_ADMIN)));
    key({ key: "k", metaKey: true });
    const dialog = document.body.querySelector('[role="dialog"]')!;
    const input = combobox()!;
    expect(document.activeElement).toBe(input);
    key({ key: "Tab", shiftKey: true }, input);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(input);
    key({ key: "Tab" }, document.activeElement!);
    expect(document.activeElement).toBe(input);
    key({ key: "Tab" }, input);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("runs an action and closes", () => {
    const run = vi.fn();
    render([{ id: "dark", label: "Dark theme", group: "Actions", icon: "moon", run }]);
    key({ key: "k", metaKey: true });
    key({ key: "Enter" }, combobox()!);
    expect(run).toHaveBeenCalledTimes(1);
    expect(combobox()).toBeNull();
  });
});

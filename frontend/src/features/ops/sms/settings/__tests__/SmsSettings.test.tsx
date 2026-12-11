import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let me: Record<string, unknown>;
vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me }),
}));
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { ACCOUNTANT_ME, ADMIN_ME } from "@/features/ops/testing/me";
import type { SmsSettings } from "../../smsApi";
import { EVENT_TEMPLATE, LAST_DAY_TEMPLATE, REJECTED_TEMPLATE, template } from "../../__tests__/fixtures";

/**
 * Sozlamalar › SMS shablonlar and Avto SMS: the SMS panel's own templates and automatic SMS in lc-up's layout. Pinned:
 * lc-up's columns, gone templates left out, the variables beside them, the four automatic kinds with whether each goes
 * out, a kind's save sending only its own fields through the panel's settings, and saving closed to `send_debt_sms` alone.
 */

const WELCOME_TEMPLATE = template({
  eskiz_id: 92001,
  pattern: "MASTER SAT'ga xush kelibsiz! Sayt: mastersat.uz Login: %w Parol: %w",
  original: "MASTER SAT'ga xush kelibsiz! Sayt: mastersat.uz Login: (LOGIN) Parol: (PAROL)",
  slots: [{ kind: "w", min: 1, max: 1 }, { kind: "w", min: 1, max: 1 }],
  guessed_roles: ["text", "text"],
});
const update = vi.fn();
const toast = vi.fn();
let settings: SmsSettings;

vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push: toast }) }));
vi.mock("@/features/ops/sms/SubmitTemplateModal", () => ({
  SubmitTemplateModal: () => <div role="dialog">submit-open</div>,
}));
vi.mock("@/features/ops/sms/smsHooks", () => ({
  useSmsSettings: () => ({ data: settings, isPending: false, isError: false, refetch: vi.fn() }),
  useSmsTemplates: () => ({
    data: {
      templates: [template(), LAST_DAY_TEMPLATE, EVENT_TEMPLATE, WELCOME_TEMPLATE, REJECTED_TEMPLATE, template({ eskiz_id: 40000, status: "gone", usable: false, original: "Eski matn" })],
      synced_at: null,
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useUpdateSmsSettings: () => ({ mutate: update, isPending: false }),
  useSyncTemplates: () => ({ mutate: vi.fn(), isPending: false }),
  useRenameTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDebtPreview: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }),
  useDebtSendNow: () => ({ mutate: vi.fn(), isPending: false }),
  useDebtRuns: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useBalancePreview: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }),
  useBalanceSendNow: () => ({ mutate: vi.fn(), isPending: false }),
  DEBT_POLL_FOR_MS: 120_000,
}));

const { SmsTemplatesSettings } = await import("../SmsTemplatesSettings");
const { AutoSmsSettings, kindState, startingWelcomeRoles } = await import("../AutoSmsSettings");

function settingsOf(over: Partial<SmsSettings> = {}): SmsSettings {
  return {
    debt_enabled: true,
    debt_hour: 10,
    warning_template_id: 64942,
    warning_pattern: template().pattern,
    warning_slots: ["student"],
    last_day_template_id: 52393,
    last_day_pattern: LAST_DAY_TEMPLATE.pattern,
    last_day_slots: ["student"],
    updated_at: null,
    updated_by_name: "",
    env_enabled: true,
    freeze_enabled: true,
    freeze_day: 6,
    balance_enabled: false,
    balance_hour: 10,
    low_template_id: null,
    low_pattern: "",
    low_slots: [],
    frozen_template_id: null,
    frozen_pattern: "",
    frozen_slots: [],
    balance_env_enabled: true,
    balance_billing_ready: true,
    welcome_enabled: false,
    welcome_since: null,
    welcome_template_id: null,
    welcome_pattern: "",
    welcome_slots: [],
    welcome_env_enabled: true,
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

async function render(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(node));
}

async function click(el: Element | undefined) {
  if (!el) throw new Error("nothing to click");
  await act(async () => (el as HTMLElement).click());
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  me = ADMIN_ME;
  settings = settingsOf();
  update.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("SMS shablonlar", () => {
  it("lists the templates in lc-up's columns, without the gone ones, with the variables beside them", async () => {
    await render(<SmsTemplatesSettings />);
    const heads = [...container.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads).toEqual(["T/R", "Nomi", "Izoh", "Holati"]);
    const rows = [...container.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toContain("1.");
    expect(rows[0]).toContain("(STUDENT), sizda");
    expect(rows[0]).toContain("Xizmat");
    expect(text()).not.toContain("Eski matn");
    expect(text()).toContain("Mavjud o'zgaruvchilar:");
    expect(text()).toContain("(STUDENT)");
  });

  it("creating a template opens the panel's moderation form; a desk with only debt SMS cannot", async () => {
    await render(<SmsTemplatesSettings />);
    await click(button("Shablon yaratish"));
    expect(text()).toContain("submit-open");
    await act(async () => root.unmount());
    container.remove();
    me = ACCOUNTANT_ME;
    await render(<SmsTemplatesSettings />);
    expect(button("Shablon yaratish")).toBeUndefined();
  });
});

describe("Avto SMS", () => {
  it("lists the five automatic kinds and whether each goes out", async () => {
    await render(<AutoSmsSettings />);
    const kinds = [...container.querySelectorAll('section[aria-label="SMS turi"] li')].map((li) => li.textContent ?? "");
    expect(kinds).toHaveLength(5);
    expect(kinds[4]).toContain("Xush kelibsiz (birinchi to'lov)");
    expect(kinds[4]).toContain("O'chirilgan");
    expect(kinds[0]).toContain("Qarz eslatmasi");
    expect(kinds[0]).toContain("Har kuni 10:00");
    expect(kinds[0]).toContain("Yoqilgan");
    expect(kinds[2]).toContain("Balans kam qolganda");
    expect(kinds[2]).toContain("O'chirilgan");
    expect(text()).toContain("Mavjud o'zgaruvchilar:");
  });

  it("says why a kind is held off", () => {
    expect(kindState(settingsOf({ env_enabled: false }), "debt")).toEqual({ on: false, why: "Serverda o'chirilgan" });
    expect(kindState(settingsOf({ freeze_enabled: false }), "debt").why).toBe("lc-up muzlatishi o'chiq");
    expect(kindState(settingsOf({ balance_enabled: true, balance_billing_ready: false }), "balance").why).toBe("Kassa hali bizniki emas");
    expect(kindState(settingsOf({ balance_enabled: true, balance_hour: 9 }), "balance")).toEqual({ on: true, why: "Har kuni 09:00" });
    expect(kindState(settingsOf({ welcome_env_enabled: false, welcome_enabled: true }), "welcome").why).toBe("Serverda o'chirilgan");
    expect(kindState(settingsOf({ welcome_enabled: true }), "welcome").why).toBe("Shablon tanlanmagan");
    expect(kindState(settingsOf({ welcome_enabled: true, welcome_pattern: WELCOME_TEMPLATE.pattern }), "welcome")).toEqual({
      on: true,
      why: "Birinchi to'lovdan keyin",
    });
  });

  it("a welcome template starts as login then password, keeping a guessed name", () => {
    expect(startingWelcomeRoles(WELCOME_TEMPLATE)).toEqual(["login", "password"]);
    expect(
      startingWelcomeRoles({ slots: [...WELCOME_TEMPLATE.slots, { kind: "w", min: 1, max: 4 }], guessed_roles: ["text", "text", "student"] }),
    ).toEqual(["login", "password", "student"]);
  });

  it("switching on the welcome SMS with its template saves its own fields, with no hour", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await render(<AutoSmsSettings />);
    await click([...container.querySelectorAll("section[aria-label='SMS turi'] li button")][4]);
    expect(text()).toContain("SMS matni: Xush kelibsiz (birinchi to'lov)");
    expect(text()).not.toContain("Yuborish vaqti");
    const options = [...container.querySelectorAll("section[aria-label='SMS matni'] select option")].map((o) => o.textContent ?? "");
    expect(options.some((o) => o.includes("xush kelibsiz"))).toBe(true);
    expect(options.some((o) => o.includes("qarzdorlik"))).toBe(false); // one slot: no room for a login and a password
    const pick = container.querySelector("section[aria-label='SMS matni'] select") as HTMLSelectElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(pick, "92001");
      pick.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(text()).toContain("Login: 901234567 Parol: 4567");
    await click(container.querySelector("button[role='switch']") ?? undefined);
    await click(button("Saqlash"));
    expect(confirm).toHaveBeenCalledWith("Xush kelibsiz SMS yoqilsinmi?");
    expect(update.mock.calls[0][0]).toEqual({ welcome_enabled: true, welcome_template_id: 92001, welcome_slots: ["login", "password"] });
  });

  it("a kind's save sends only what changed, through the panel's settings", async () => {
    await render(<AutoSmsSettings />);
    const hour = container.querySelector("section[aria-label='SMS matni'] select") as HTMLSelectElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(hour, "12");
      hour.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(button("Saqlash"));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toEqual({ debt_hour: 12 });
  });

  it("switching on the balance SMS asks first and saves its own switch", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await render(<AutoSmsSettings />);
    await click([...container.querySelectorAll("section[aria-label='SMS turi'] li button")][2]);
    expect(text()).toContain("SMS matni: Balans kam qolganda");
    await click(container.querySelector("button[role='switch']") ?? undefined);
    await click(button("Saqlash"));
    expect(confirm).toHaveBeenCalled();
    expect(update.mock.calls[0][0]).toEqual({ balance_enabled: true });
  });

  it("a desk with only debt SMS reads but cannot save", async () => {
    me = ACCOUNTANT_ME;
    await render(<AutoSmsSettings />);
    expect(text()).toContain("Qarz eslatmasi");
    expect(button("Saqlash")).toBeUndefined();
  });
});

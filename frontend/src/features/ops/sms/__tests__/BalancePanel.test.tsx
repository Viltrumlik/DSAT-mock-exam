import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The console reads permissions (plan 2026-11-12-crm-roles): an administrator's.
vi.mock("@/hooks/useMe", async (importOriginal) => {
  const { ADMIN_ME: me } = await import("@/features/ops/testing/me");
  return { ...(await importOriginal<typeof import("@/hooks/useMe")>()), useMe: () => ({ me }) };
});
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { money } from "../format";
import type { BalancePreview, SmsSettings } from "../smsApi";
import { template } from "./fixtures";

/**
 * The balance SMS's knobs. Worth pinning: it starts off with no template, Save sends only what changed (a template
 * id with its slots), turning it on and off asks first, the server's master switch is named when it holds the SMS
 * off, and "Send now" asks with the count and the price and is dead while the list is blocked.
 */

const update = vi.fn();
const sendNow = vi.fn();
const confirmSpy = vi.fn();
const previewCalls = vi.fn();
let settings: SmsSettings;
let preview: BalancePreview;

const LOW = template({
  eskiz_id: 91001,
  pattern: "MASTER SAT: %w{1,4} hisobingizda %w{1,3} so'm qoldi.",
  original: "MASTER SAT: (STUDENT), hisobingizda (SUM) so'm qoldi.",
  slots: [{ kind: "w", min: 1, max: 4 }, { kind: "w", min: 1, max: 3 }],
  guessed_roles: ["student", "text"],
});
const FROZEN = template({
  eskiz_id: 91002,
  pattern: "MASTER SAT: %w{1,4} hisobingiz minusga tushdi.",
  original: "MASTER SAT: (STUDENT), hisobingiz minusga tushdi.",
  slots: [{ kind: "w", min: 1, max: 4 }],
  guessed_roles: ["student"],
});

/** A number slot holds neither a name nor the balance: the server would refuse it, so it is not offered. */
const NUMBER = template({
  eskiz_id: 91005,
  pattern: "Qoldi %d so'm.",
  original: "Qoldi (SUM) so'm.",
  slots: [{ kind: "d", min: 1, max: 1 }],
  guessed_roles: ["text"],
});
/** A balance slot of two words would cut "1 234 567" short: only the name fits it. */
const NARROW = template({
  eskiz_id: 91006,
  pattern: "%w{1,4} qoldi %w{1,2}",
  original: "(STUDENT) qoldi (SUM)",
  slots: [{ kind: "w", min: 1, max: 4 }, { kind: "w", min: 1, max: 2 }],
  guessed_roles: ["student", "text"],
});

vi.mock("@/features/ops/sms/smsHooks", () => ({
  useSmsSettings: () => ({ data: settings, isPending: false, isError: false, refetch: vi.fn() }),
  useSmsTemplates: () => ({ data: { templates: [LOW, FROZEN, NUMBER, NARROW], synced_at: null }, isPending: false, isError: false, refetch: vi.fn() }),
  useUpdateSmsSettings: () => ({ mutate: update, isPending: false }),
  useBalancePreview: (...args: unknown[]) => {
    previewCalls(...args);
    return { data: preview, isPending: false, isError: false, refetch: vi.fn() };
  },
  useBalanceSendNow: () => ({ mutate: sendNow, isPending: false }),
  DEBT_POLL_FOR_MS: 120_000,
}));

const { BalancePanel } = await import("@/features/ops/sms/BalancePanel");

function settingsOf(over: Partial<SmsSettings> = {}): SmsSettings {
  return {
    debt_enabled: true,
    debt_hour: 10,
    warning_template_id: 64942,
    warning_pattern: template().pattern,
    warning_slots: ["student"],
    last_day_template_id: 52393,
    last_day_pattern: template().pattern,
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

function previewOf(over: Partial<BalancePreview> = {}): BalancePreview {
  return {
    day: "2026-11-25",
    blocked: "",
    skipped: { no_phone: 1 },
    count: 2,
    cost: 340,
    low: [
      { name: "Testov Ali", phone: "998901112233", balance: 50000, text: "MASTER SAT: Testov Ali, hisobingizda 50 000 so'm qoldi.", parts: 1 },
    ],
    frozen: [
      { name: "Testov Vali", phone: "998901112244", balance: -5000, text: "MASTER SAT: Testov Vali, hisobingiz minusga tushdi.", parts: 1 },
    ],
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const buttons = () => Array.from(document.body.querySelectorAll("button"));
const button = (label: string) => buttons().find((b) => b.textContent?.trim() === label);
const controlOf = (label: string) =>
  Array.from(document.body.querySelectorAll("label")).find((l) => l.textContent?.trim().startsWith(label))!.control as
    | HTMLInputElement
    | HTMLSelectElement;
const theSwitch = () => document.body.querySelector<HTMLButtonElement>('[role="switch"]')!;

async function setValue(el: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function render() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<BalancePanel />));
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  confirmSpy.mockReset().mockReturnValue(true);
  vi.stubGlobal("confirm", confirmSpy);
  update.mockReset();
  sendNow.mockReset();
  previewCalls.mockReset();
  settings = settingsOf();
  preview = previewOf();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("BalancePanel — settings", () => {
  it("starts off, at 10:00, asking for both templates", async () => {
    await render();
    expect(theSwitch().getAttribute("aria-checked")).toBe("false");
    expect(controlOf("Yuborish vaqti").value).toBe("10");
    expect(controlOf("Balans kam").value).toBe("");
    expect(controlOf("Qarz uchun muzlatilgan").value).toBe("");
    expect(text()).toContain("Pastdagi ikkala shablonni tanlang va saqlang");
    expect(text()).toContain("Toshkent vaqti, kuniga bir marta.");
  });

  it("offers the hours 08 to 20 and only usable templates", async () => {
    await render();
    const hours = Array.from(controlOf("Yuborish vaqti").querySelectorAll("option")).map((o) => o.textContent);
    expect([hours[0], hours[hours.length - 1], hours.length]).toEqual(["08:00", "20:00", 13]);
    const ids = Array.from(controlOf("Balans kam").querySelectorAll("option")).map((o) => o.value);
    expect(ids).toEqual(["", "91001", "91002", "91006"]); // 91005 has a number slot: not fillable
  });

  it("saves a picked template with its slots: the student the server guessed, the rest the balance", async () => {
    await render();
    await setValue(controlOf("Balans kam") as HTMLSelectElement, "91001");
    expect(text()).toContain("MASTER SAT: Test Testov, hisobingizda 77 000 so'm qoldi.");
    await act(async () => button("Saqlash")!.click());
    expect(update.mock.calls[0][0]).toEqual({ low_template_id: 91001, low_slots: ["student", "balance"] });
  });

  it("offers the balance only for a word slot of three words or more", async () => {
    await render();
    await setValue(controlOf("Balans kam") as HTMLSelectElement, "91006");
    const roles = (n: number) =>
      Array.from(controlOf(`${n}-o'zgaruvchi`).querySelectorAll("option")).map((o) => o.value);
    expect(roles(1)).toEqual(["student", "balance"]);
    expect(roles(2)).toEqual(["student"]);
    await act(async () => button("Saqlash")!.click());
    expect(update.mock.calls[0][0]).toEqual({ low_template_id: 91006, low_slots: ["student", "student"] });
  });

  it("saves only what changed", async () => {
    settings = settingsOf({
      low_template_id: 91001, low_pattern: LOW.pattern, low_slots: ["student", "balance"],
      frozen_template_id: 91002, frozen_pattern: FROZEN.pattern, frozen_slots: ["student"],
    });
    await render();
    await act(async () => button("Saqlash")!.click());
    expect(update).not.toHaveBeenCalled();
    expect(text()).toContain("Hech narsa o'zgarmadi.");
    await setValue(controlOf("Yuborish vaqti") as HTMLSelectElement, "14");
    await act(async () => button("Saqlash")!.click());
    expect(update.mock.calls[0][0]).toEqual({ balance_hour: 14 });
  });

  it("asks before turning it on, and sends nothing when declined", async () => {
    await render();
    await act(async () => theSwitch().click());
    confirmSpy.mockReturnValueOnce(false);
    await act(async () => button("Saqlash")!.click());
    expect(update).not.toHaveBeenCalled();
    await act(async () => button("Saqlash")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Balans SMS yoqilsinmi?");
    expect(update.mock.calls[0][0]).toEqual({ balance_enabled: true });
  });

  it("asks before turning it off", async () => {
    settings = settingsOf({ balance_enabled: true });
    await render();
    await act(async () => theSwitch().click());
    await act(async () => button("Saqlash")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Balans SMS o'chirilsinmi?");
    expect(update.mock.calls[0][0]).toEqual({ balance_enabled: false });
  });

  it("names the server's master switch when it holds the SMS off, and locks the switch", async () => {
    settings = settingsOf({ balance_env_enabled: false });
    await render();
    expect(text()).toContain("Serverning asosiy kaliti (SMS_BALANCE_WARNINGS_ENABLED) o'chiq");
    expect(theSwitch().disabled).toBe(true);
  });

  it("says when billing is not ready", async () => {
    settings = settingsOf({ balance_billing_ready: false });
    await render();
    expect(text()).toContain("kassa bizniki bo'lishini");
  });

  it("shows the server's reason when a save is refused", async () => {
    update.mockImplementation((_p: unknown, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: { code: "slots", detail: "Slot 2 cannot hold the balance." } } }),
    );
    await render();
    await setValue(controlOf("Yuborish vaqti") as HTMLSelectElement, "11");
    await act(async () => button("Saqlash")!.click());
    expect(text()).toContain("Slot 2 cannot hold the balance.");
  });
});

describe("BalancePanel — today's list", () => {
  it("lists who would get what, and who is left out", async () => {
    await render();
    expect(text()).toContain("2 ta SMS");
    expect(text()).toContain(money(340));
    expect(text()).toContain("Balans kam · 1");
    expect(text()).toContain("Qarz uchun muzlatilgan · 1");
    expect(text()).toContain("Testov Ali");
    expect(text()).toContain(money(50000));
    expect(text()).toContain("hisobingiz minusga tushdi");
    expect(text()).toContain("lc-up'da telefon yo'q: 1");
  });

  it("asks before Send now, with the count and the price", async () => {
    sendNow.mockImplementation((_v: unknown, opts: { onSuccess: () => void }) => opts.onSuccess());
    await render();
    await act(async () => button("Hozir yuborish: 2 ta oila")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain(`hozir 2 ta oilaga yuborilsinmi (~${money(340)})?`);
    expect(sendNow).toHaveBeenCalled();
    expect(text()).toContain("Navbatga qo'yildi");
  });

  it("sends nothing when the confirmation is declined", async () => {
    confirmSpy.mockReturnValue(false);
    await render();
    await act(async () => button("Hozir yuborish: 2 ta oila")!.click());
    expect(sendNow).not.toHaveBeenCalled();
  });

  it("follows the run after Send now: the list is asked again for a while", async () => {
    sendNow.mockImplementation((_v: unknown, opts: { onSuccess: () => void }) => opts.onSuccess());
    await render();
    expect(previewCalls.mock.lastCall?.[0] ?? 0).toBe(0);
    const before = Date.now();
    await act(async () => button("Hozir yuborish: 2 ta oila")!.click());
    expect(Number(previewCalls.mock.lastCall?.[0])).toBeGreaterThanOrEqual(before + 120_000);
  });

  it("will not send now while blocked, and says why", async () => {
    preview = previewOf({ blocked: "the balance SMS is switched off in /ops/sms" });
    await render();
    expect(button("Hozir yuborish: 2 ta oila")!.disabled).toBe(true);
    expect(text()).toContain("the balance SMS is switched off in /ops/sms");
  });

  it("has nothing to send when nobody is low", async () => {
    preview = previewOf({ count: 0, cost: 0, low: [], frozen: [], skipped: {} });
    await render();
    expect(button("Hozir yuborish: 0 ta oila")!.disabled).toBe(true);
    expect(text()).toContain("Hozir hech kim balans SMS olmaydi.");
  });

  it("warns that it may have gone out when Send now got no answer", async () => {
    sendNow.mockImplementation((_v: unknown, opts: { onError: (e: unknown) => void }) => opts.onError(new Error("Network Error")));
    await render();
    await act(async () => button("Hozir yuborish: 2 ta oila")!.click());
    expect(text()).toContain("Server buni allaqachon yuborgan bo'lishi mumkin — qayta urinishdan oldin ro'yxatni tekshiring.");
  });
});

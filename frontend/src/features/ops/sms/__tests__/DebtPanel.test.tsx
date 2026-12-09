import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The console reads permissions (plan 2026-11-12-crm-roles): an administrator's.
vi.mock("@/hooks/useMe", async (importOriginal) => {
  const { ADMIN_ME: me } = await import("@/features/ops/testing/me");
  return { ...(await importOriginal<typeof import("@/hooks/useMe")>()), useMe: () => ({ me }) };
});
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { money, todayInTashkent } from "../format";
import type { DebtPreview, SmsSettings } from "../smsApi";
import { EVENT_TEMPLATE, LAST_DAY_TEMPLATE, REJECTED_TEMPLATE, template } from "./fixtures";

/**
 * The debt warning's knobs. Worth pinning: Save sends only what changed (a template id with its
 * slots), turning it off asks first, the server's master switch is named when it holds the
 * warning off, and "Send now" exists only on a warning day and asks with the count and the price.
 */

const update = vi.fn();
const sendNow = vi.fn();
const confirmSpy = vi.fn();
const previewCalls = vi.fn();
const runsCalls = vi.fn();
const templatesRefetch = vi.fn();
let settings: SmsSettings;
let preview: DebtPreview;
let templatesFailed = false;

vi.mock("@/features/ops/sms/smsHooks", () => ({
  useSmsSettings: () => ({ data: settings, isPending: false, isError: false, refetch: vi.fn() }),
  useSmsTemplates: () =>
    templatesFailed
      ? { data: undefined, isPending: false, isError: true, refetch: templatesRefetch }
      : {
          data: { templates: [template(), LAST_DAY_TEMPLATE, EVENT_TEMPLATE, REJECTED_TEMPLATE], synced_at: null },
          isPending: false,
          isError: false,
          refetch: templatesRefetch,
        },
  useUpdateSmsSettings: () => ({ mutate: update, isPending: false }),
  useDebtPreview: (...args: unknown[]) => {
    previewCalls(...args);
    return { data: preview, isPending: false, isError: false, refetch: vi.fn() };
  },
  useDebtSendNow: () => ({ mutate: sendNow, isPending: false }),
  useDebtRuns: (...args: unknown[]) => {
    runsCalls(...args);
    return {
      data: [{ run_on: "2026-10-01", total: 12, by_status: { DELIVERED: 11, UNDELIVERED: 1 }, parts: 12, cost: 2040 }],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
  DEBT_POLL_FOR_MS: 120_000,
}));

const { DebtPanel } = await import("@/features/ops/sms/DebtPanel");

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

function previewOf(over: Partial<DebtPreview> = {}): DebtPreview {
  return {
    day: "2099-11-01",
    is_last_day: false,
    blocked: "",
    skipped: { not_freezable: 22 },
    count: 2,
    sent_today: 0,
    to_send: 2,
    cost: 340,
    warnings: [
      {
        lcup_student_id: 101, name: "Karimova Malika", phone: "998901234567", debt: 150000,
        text: "MASTER SAT'dan yozyabmiz. Karimova Malika, sizda qarzdorlik mavjud.", parts: 1,
      },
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
  await act(async () => root.render(<DebtPanel />));
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  confirmSpy.mockReset().mockReturnValue(true);
  vi.stubGlobal("confirm", confirmSpy);
  update.mockReset();
  sendNow.mockReset();
  previewCalls.mockReset();
  runsCalls.mockReset();
  templatesRefetch.mockReset();
  templatesFailed = false;
  settings = settingsOf();
  preview = previewOf();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("DebtPanel — settings", () => {
  it("shows the live settings: on, 10:00, #64942 for days 1–4 and #52393 for day 5", async () => {
    await render();
    expect(theSwitch().getAttribute("aria-checked")).toBe("true");
    expect(controlOf("Yuborish vaqti").value).toBe("10");
    expect(controlOf("1–4-kunlar").value).toBe("64942");
    expect(controlOf("5-kun").value).toBe("52393");
    expect(text()).toContain("MASTER SAT'dan yozyabmiz. Test Testov, sizda");
  });

  it("offers the hours 08 to 20 and only usable templates", async () => {
    await render();
    const hours = Array.from(controlOf("Yuborish vaqti").querySelectorAll("option")).map((o) => o.textContent);
    expect(hours[0]).toBe("08:00");
    expect(hours[hours.length - 1]).toBe("20:00");
    expect(hours).toHaveLength(13);
    const ids = Array.from(controlOf("1–4-kunlar").querySelectorAll("option")).map((o) => o.value);
    expect(ids).not.toContain("50000");
  });

  it("saves only what changed", async () => {
    await render();
    await setValue(controlOf("Yuborish vaqti") as HTMLSelectElement, "9");
    await act(async () => button("Saqlash")!.click());
    expect(update.mock.calls[0][0]).toEqual({ debt_hour: 9 });
  });

  it("sends a new template with its slots", async () => {
    await render();
    await setValue(controlOf("5-kun") as HTMLSelectElement, "70001");
    // A number slot can only be the debt; the word slot defaults to the student.
    await act(async () => button("Saqlash")!.click());
    expect(update.mock.calls[0][0]).toEqual({ last_day_template_id: 70001, last_day_slots: ["student", "debt"] });
  });

  it("asks before turning the warning off, and sends nothing when declined", async () => {
    await render();
    await act(async () => theSwitch().click());
    confirmSpy.mockReturnValueOnce(false);
    await act(async () => button("Saqlash")!.click());
    expect(update).not.toHaveBeenCalled();
    await act(async () => button("Saqlash")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Qarz eslatmasi o'chirilsinmi?");
    expect(update.mock.calls[0][0]).toEqual({ debt_enabled: false });
  });

  it("says so when the template list did not load, instead of offering none", async () => {
    templatesFailed = true;
    await render();
    expect(text()).toContain("Xatolik yuz berdi: shablonlar ro'yxati yuklanmadi.");
    await act(async () => button("Qayta urinish")!.click());
    expect(templatesRefetch).toHaveBeenCalled();
    // The hour and the switch still save.
    expect(controlOf("Yuborish vaqti").value).toBe("10");
  });

  it("names the server's master switch when it holds the warning off, and locks the switch", async () => {
    settings = settingsOf({ env_enabled: false });
    await render();
    expect(text()).toContain("Serverning asosiy kaliti (SMS_DEBT_WARNINGS_ENABLED) o'chiq");
    expect(theSwitch().disabled).toBe(true);
  });

  it("shows the server's reason when a save is refused", async () => {
    update.mockImplementation((_p: unknown, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: { code: "template", detail: "That template is not usable." } } }),
    );
    await render();
    await setValue(controlOf("Yuborish vaqti") as HTMLSelectElement, "11");
    await act(async () => button("Saqlash")!.click());
    expect(text()).toContain("That template is not usable.");
  });
});

describe("DebtPanel — the next warning day and the history", () => {
  it("lists who would get the next warning, who is left out, and the past runs", async () => {
    await render();
    expect(text()).toContain("1-noyabr, 2099");
    expect(text()).toContain("2 ta talaba");
    expect(text()).toContain(money(340));
    expect(text()).toContain("Karimova Malika");
    expect(text()).toContain(money(150000));
    expect(text()).toContain("not freezable: 22");
    expect(text()).toContain("1-oktabr, 2026");
    expect(text()).toContain(money(2040));
  });

  it("has no Send now on a day that is not a warning day", async () => {
    await render();
    expect(buttons().some((b) => b.textContent?.startsWith("Hozir yuborish"))).toBe(false);
  });

  it("offers Send now on a warning day, asking with the count and the price", async () => {
    preview = previewOf({ day: todayInTashkent() });
    sendNow.mockImplementation((_v: unknown, opts: { onSuccess: () => void }) => opts.onSuccess());
    await render();
    await act(async () => button("Hozir yuborish: 2 ta talaba")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain(`hozir 2 ta talabaga yuborilsinmi (~${money(340)})?`);
    expect(sendNow).toHaveBeenCalled();
    expect(text()).toContain("Navbatga qo'yildi");
  });

  it("counts what is left to send today, not the whole list", async () => {
    preview = previewOf({ day: todayInTashkent(), count: 5, sent_today: 3, to_send: 2, cost: 340 });
    await render();
    expect(text()).toContain("bugun 3 tasi yuborilgan");
    expect(button("Hozir yuborish: 2 ta talaba")).toBeDefined();
    await act(async () => button("Hozir yuborish: 2 ta talaba")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain(`hozir 2 ta talabaga yuborilsinmi (~${money(340)})?`);
  });

  it("has no Send now once today's warnings are all out", async () => {
    preview = previewOf({ day: todayInTashkent(), count: 2, sent_today: 2, to_send: 0, cost: 0 });
    await render();
    expect(text()).toContain("Bugun allaqachon yuborilgan");
    expect(buttons().some((b) => b.textContent?.startsWith("Hozir yuborish"))).toBe(false);
  });

  it("will not send now while the day is blocked, and says why", async () => {
    preview = previewOf({ day: todayInTashkent(), blocked: "3 warnings is more than 2: a person checks lc-up's balances first" });
    await render();
    expect(button("Hozir yuborish: 2 ta talaba")!.disabled).toBe(true);
    expect(text()).toContain("a person checks lc-up's balances first");
  });

  it("follows the run after Send now: the list and the history poll for a while", async () => {
    preview = previewOf({ day: todayInTashkent() });
    sendNow.mockImplementation((_v: unknown, opts: { onSuccess: () => void }) => opts.onSuccess());
    await render();
    expect(previewCalls.mock.lastCall?.[1] ?? 0).toBe(0);
    const before = Date.now();
    await act(async () => button("Hozir yuborish: 2 ta talaba")!.click());
    const until = Number(previewCalls.mock.lastCall?.[1]);
    expect(until).toBeGreaterThanOrEqual(before + 120_000);
    expect(Number(runsCalls.mock.lastCall?.[0])).toBe(until);
  });

  it("warns that it may have gone out when Send now got no answer", async () => {
    preview = previewOf({ day: todayInTashkent() });
    sendNow.mockImplementation((_v: unknown, opts: { onError: (e: unknown) => void }) => opts.onError(new Error("Network Error")));
    await render();
    await act(async () => button("Hozir yuborish: 2 ta talaba")!.click());
    expect(text()).toContain("Server buni allaqachon yuborgan bo'lishi mumkin — qayta urinishdan oldin ro'yxatni tekshiring.");
  });

  it("stops following once nothing is left to send", async () => {
    preview = previewOf({ day: todayInTashkent() });
    sendNow.mockImplementation((_v: unknown, opts: { onSuccess: () => void }) => opts.onSuccess());
    await render();
    await act(async () => button("Hozir yuborish: 2 ta talaba")!.click());
    expect(Number(previewCalls.mock.lastCall?.[1])).toBeGreaterThan(0);
    preview = previewOf({ day: todayInTashkent(), sent_today: 2, to_send: 0, cost: 0 });
    await act(async () => root.render(<DebtPanel />));
    await act(async () => root.render(<DebtPanel />));
    expect(Number(previewCalls.mock.lastCall?.[1])).toBe(0);
    expect(Number(runsCalls.mock.lastCall?.[0])).toBe(0);
  });

  it("will not send now while the warning is off", async () => {
    preview = previewOf({ day: todayInTashkent() });
    settings = settingsOf({ debt_enabled: false });
    await render();
    expect(button("Hozir yuborish: 2 ta talaba")!.disabled).toBe(true);
  });

  it("says why nothing would go out when the day is blocked", async () => {
    preview = previewOf({ blocked: "The lc-up debt freeze is off.", count: 0, cost: 0, warnings: [] });
    await render();
    expect(text()).toContain("The lc-up debt freeze is off.");
  });
});

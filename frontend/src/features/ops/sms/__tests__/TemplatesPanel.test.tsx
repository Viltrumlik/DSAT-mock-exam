import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { EVENT_TEMPLATE, REJECTED_TEMPLATE, template } from "./fixtures";

/**
 * The eskiz templates as the panel caches them: what eskiz approved beside what was written, the
 * slots, the parts, and the warning that one non-Latin character doubles the price. Refresh asks
 * eskiz again; New template opens the moderation form.
 */

const templates = vi.fn();
const sync = vi.fn();
const rename = vi.fn();
const toast = vi.fn();
const refetch = vi.fn();

vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push: toast }) }));
vi.mock("@/features/ops/sms/smsHooks", () => ({
  useSmsTemplates: () => templates(),
  useSyncTemplates: () => ({ mutate: sync, isPending: false }),
  useRenameTemplate: () => ({ mutate: rename, isPending: false }),
}));
vi.mock("@/features/ops/sms/SubmitTemplateModal", () => ({
  SubmitTemplateModal: () => <div role="dialog">submit-open</div>,
}));

const { TemplatesPanel } = await import("@/features/ops/sms/TemplatesPanel");

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label)!;

const ROWS = [
  template(),
  template({ ...EVENT_TEMPLATE, status: "reklama" }),
  template({
    eskiz_id: 61001, status: "moderation", usable: false, pattern: "Oʻquvchi %w", original: "Oʻquvchi (STUDENT)",
    ascii: false, submitted_by_name: "Admin Aliyev", submitted_at: "2026-10-18T12:00:00+05:00",
  }),
  REJECTED_TEMPLATE,
];

async function render(state: Record<string, unknown>) {
  templates.mockReturnValue({ isPending: false, isError: false, refetch, ...state });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<TemplatesPanel />));
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  sync.mockReset();
  toast.mockReset();
  refetch.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("TemplatesPanel", () => {
  it("shows each template: id, status, pattern, original, slots, parts and the ASCII warning", async () => {
    await render({ data: { templates: ROWS, synced_at: "2026-10-18T09:00:00+05:00" } });
    const rows = [...container.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(rows[0]).toContain("64942");
    expect(rows[0]).toContain("Xizmat");
    expect(rows[0]).toContain("%w{1,4} sizda");
    expect(rows[0]).toContain("(STUDENT), sizda");
    expect(rows[0]).toContain("1–4 ta so'z · Talaba ismi");
    expect(rows[1]).toContain("Reklama narxi");
    expect(rows[1]).toContain("raqam · Hammaga bir xil matn");
    expect(rows[2]).toContain("Moderatsiyada");
    expect(rows[2]).toContain("Oddiy lotin emas");
    expect(rows[2]).toContain("Admin Aliyev");
    expect(rows[3]).toContain("Rad etilgan");
    expect(rows[0]).not.toContain("Oddiy lotin emas");
    expect(text()).toContain("Oxirgi yangilanish: 18-oktabr, 2026");
  });

  it("refreshes from eskiz and says what changed", async () => {
    sync.mockImplementation((_v: unknown, opts: { onSuccess: (r: unknown) => void }) =>
      opts.onSuccess({ added: 1, updated: 31, gone: 0, total: 32 }),
    );
    await render({ data: { templates: ROWS, synced_at: null } });
    await act(async () => button("eskizdan yangilash").click());
    expect(sync).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith({
      tone: "success",
      message: "Shablonlar yangilandi: 1 ta qo'shildi, 31 ta yangilandi, 0 ta o'chirildi — jami 32 ta.",
    });
  });

  it("says when eskiz could not be reached", async () => {
    sync.mockImplementation((_v: unknown, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: { detail: "eskiz did not answer." } } }),
    );
    await render({ data: { templates: ROWS, synced_at: null } });
    await act(async () => button("eskizdan yangilash").click());
    expect(toast).toHaveBeenCalledWith({ tone: "error", message: "eskiz did not answer." });
  });

  it("opens the new-template form", async () => {
    await render({ data: { templates: ROWS, synced_at: null } });
    await act(async () => button("Yangi shablon").click());
    expect(text()).toContain("submit-open");
  });

  it("says the list is empty until the first refresh, and offers a retry when it did not load", async () => {
    await render({ data: { templates: [], synced_at: null } });
    expect(text()).toContain("Hali shablon yo'q");
    expect(text()).toContain("Hali yangilanmagan");
    await act(async () => root.unmount());
    container.remove();

    await render({ isError: true, data: undefined });
    expect(text()).toContain("Xatolik yuz berdi: shablonlar yuklanmadi.");
    await act(async () => button("Qayta urinish").click());
    expect(refetch).toHaveBeenCalled();
  });

  describe("a template's name", () => {
    const nameButton = (id: number) => document.body.querySelector<HTMLButtonElement>(`[aria-label="Shablon ${id} nomi"]`)!;
    const input = () => document.body.querySelector<HTMLInputElement>('input[aria-label="Shablon nomi"]');
    const type = async (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input()!, value);
        input()!.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const press = async (key: string) =>
      act(async () => void input()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));

    beforeEach(() => rename.mockReset());

    it("shows the name, how often it went out and when last", async () => {
      await render({
        data: {
          synced_at: null,
          templates: [template({ alias: "Debt reminder", label: "Debt reminder", used_count: 12, last_used_at: "2026-10-18T12:00:00+05:00" }), EVENT_TEMPLATE],
        },
      });
      expect(nameButton(64942).textContent).toBe("Debt reminder");
      expect(nameButton(70001).textContent).toBe("Nom qo'shish");
      expect(text()).toContain("Ishlatilgan");
      expect(text()).toContain("Oxirgi marta");
      const [first] = [...container.querySelectorAll("tbody tr")];
      expect(first.textContent).toContain("12");
      expect(first.textContent).toContain("18-oktabr, 2026");
    });

    it("Enter saves once, trimmed, and says so", async () => {
      await render({ data: { templates: [template()], synced_at: null } });
      await act(async () => nameButton(64942).click());
      await type("  Debt reminder ");
      await press("Enter");
      await press("Enter");
      expect(rename).toHaveBeenCalledTimes(1);
      expect(rename.mock.calls[0][0]).toEqual({ eskizId: 64942, alias: "Debt reminder" });
      await act(async () => {
        rename.mock.calls[0][1].onSuccess();
        rename.mock.calls[0][1].onSettled();
      });
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ tone: "success" }));
      expect(input()).toBeNull();
    });

    it("Esc cancels", async () => {
      await render({ data: { templates: [template({ alias: "Old", label: "Old" })], synced_at: null } });
      await act(async () => nameButton(64942).click());
      await type("New");
      await press("Escape");
      expect(rename).not.toHaveBeenCalled();
      expect(input()).toBeNull();
      expect(nameButton(64942).textContent).toBe("Old");
    });

    it("an unchanged name asks nothing", async () => {
      await render({ data: { templates: [template({ alias: "Old", label: "Old" })], synced_at: null } });
      await act(async () => nameButton(64942).click());
      await press("Enter");
      expect(rename).not.toHaveBeenCalled();
      expect(input()).toBeNull();
    });

    it("a refusal says why and keeps what was typed", async () => {
      await render({ data: { templates: [template()], synced_at: null } });
      await act(async () => nameButton(64942).click());
      await type("x");
      await press("Enter");
      await act(async () => {
        rename.mock.calls[0][1].onError({ response: { data: { detail: "Too long." } } });
        rename.mock.calls[0][1].onSettled();
      });
      expect(toast).toHaveBeenCalledWith({ tone: "error", message: "Too long." });
      expect(input()?.value).toBe("x");
    });
  });
});

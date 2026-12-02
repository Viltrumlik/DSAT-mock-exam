import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { money } from "../format";
import { campaign, message } from "./fixtures";

/**
 * One campaign: what it said, to whom, when, how each SMS went — and only the buttons its state
 * allows: Cancel while it waits, Retry failed once it is done with failures. Both ask first.
 */

const detail = vi.fn();
const stats = vi.fn();
const cancel = vi.fn();
const retry = vi.fn();
const confirmSpy = vi.fn();
let overviewData: { price_per_part: number } | undefined = { price_per_part: 170 };

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("@/features/ops/sms/smsHooks", () => ({
  useSmsCampaign: () => detail(),
  useCancelCampaign: () => ({ mutate: cancel, isPending: false }),
  useRetryCampaign: () => ({ mutate: retry, isPending: false }),
  useSmsOverview: () => ({ data: overviewData }),
  useSmsStats: (range: unknown) => stats(range) ?? { data: undefined },
}));
vi.mock("@/features/ops/sms/charts/OperatorChart", () => ({
  OperatorChart: ({ data }: { data: unknown[] }) => <div>operator-chart-{data.length}</div>,
}));
vi.mock("@/features/ops/sms/UndeliveredList", () => ({
  UndeliveredList: ({ filter, pricePerPart, emptyText }: { filter: { campaign: number }; pricePerPart: number; emptyText?: string }) => (
    <div>undelivered-{filter.campaign}-{pricePerPart}-{emptyText}</div>
  ),
}));

const { CampaignPage } = await import("@/features/ops/sms/CampaignPage");

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);

const refetch = vi.fn();

async function render(state: Record<string, unknown>, id = 7) {
  detail.mockReturnValue({ isPending: false, isError: false, refetch, dataUpdatedAt: 1, ...state });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<CampaignPage id={id} />));
}

/** Waiting for a time still ahead. */
const LATER = campaign({ scheduled_at: "2099-10-20T09:30:00+05:00" });
const DONE = campaign({
  status: "DONE",
  started_at: "2026-10-20T09:30:00+05:00",
  finished_at: "2026-10-20T09:30:09+05:00",
  result: {
    sent: 2, failed: 1, rejected: 0, uncertain: 0, delivered: 1, undelivered: 0, errors: 0,
    skipped: { no_phone: [{ user_id: 11, name: "Sardor Rasulov" }] },
  },
});
const DONE_MESSAGES = [
  message(),
  message({ id: 4, status: "FAILED", user: { id: 9, name: "Bekzod Aliyev" }, phone: "998935550000", error: "HTTP 500" }),
];

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  confirmSpy.mockReset().mockReturnValue(true);
  vi.stubGlobal("confirm", confirmSpy);
  cancel.mockReset();
  retry.mockReset();
  refetch.mockReset();
  overviewData = { price_per_part: 170 };
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("CampaignPage", () => {
  it("shows Cancel while it is scheduled, and no Retry", async () => {
    await render({ data: { campaign: LATER, messages: [] } });
    expect(text()).toContain("Rejalashtirilgan");
    expect(text()).toContain("Group: Junior G21 | Math");
    expect(text()).toContain("Admin Aliyev");
    expect(button("Kampaniyani bekor qilish")).toBeDefined();
    expect(button("Yuborilmaganlarni qayta yuborish")).toBeUndefined();
    expect(text()).toContain("Hali hech narsa yuborilmagan.");
  });

  it("cancels only after asking", async () => {
    await render({ data: { campaign: LATER, messages: [] } });
    confirmSpy.mockReturnValueOnce(false);
    await act(async () => button("Kampaniyani bekor qilish")!.click());
    expect(cancel).not.toHaveBeenCalled();
    await act(async () => button("Kampaniyani bekor qilish")!.click());
    expect(cancel).toHaveBeenCalled();
  });

  it("shows the result, each recipient's SMS, and Retry failed once done — never Cancel", async () => {
    await render({ data: { campaign: DONE, messages: DONE_MESSAGES } });
    expect(button("Kampaniyani bekor qilish")).toBeUndefined();
    expect(button("Yuborilmaganlarni qayta yuborish")).toBeDefined();
    expect(text()).toContain("2 ta yuborildi");
    expect(text()).toContain("1 ta yetkazildi");
    expect(text()).toContain("1 ta yuborilmadi");
    expect(text()).toContain("Sardor Rasulov");
    const rows = [...container.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(rows[0]).toContain("Malika Karimova");
    expect(rows[0]).toContain("Yetkazildi");
    expect(rows[1]).toContain("Bekzod Aliyev");
    expect(rows[1]).toContain("HTTP 500");
  });

  it("retries the failed ones after asking with their count and price", async () => {
    retry.mockImplementation((_v: unknown, opts: { onSuccess: (r: { queued: number }) => void }) => opts.onSuccess({ queued: 1 }));
    await render({ data: { campaign: DONE, messages: DONE_MESSAGES } });
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(confirmSpy).toHaveBeenCalledWith(`SMS yuborilmagan 1 ta qabul qiluvchiga (~${money(170)}) qayta yuborilsinmi?`);
    expect(retry).toHaveBeenCalled();
    expect(text()).toContain("1 ta qabul qiluvchiga qayta yuborilmoqda.");
  });

  it("says it is starting, with no Cancel, once its time has come", async () => {
    await render({ data: { campaign: campaign({ scheduled_at: "2020-01-01T09:30:00+05:00" }), messages: [] } });
    expect(button("Kampaniyani bekor qilish")).toBeUndefined();
    expect(text()).toContain("Boshlanmoqda…");
  });

  it("offers Retry on a campaign that stopped, saying it also sends to the ones not reached", async () => {
    const stopped = campaign({
      ...DONE,
      status: "FAILED",
      error: "eskiz kept failing — stopped after 1 sent; press Retry to continue",
    });
    retry.mockImplementation((_v: unknown, opts: { onSuccess: (r: { queued: number }) => void }) => opts.onSuccess({ queued: 4 }));
    await render({ data: { campaign: stopped, messages: DONE_MESSAGES } });
    expect(text()).toContain("press Retry to continue");
    await act(async () => button("Qayta urinish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toBe(
      `Kampaniya davom ettirilsinmi? U SMS yuborilmagan 1 ta qabul qiluvchiga (~${money(170)}) va hali yetib bormagan hammaga qayta yuboradi.`,
    );
    expect(text()).toContain("4 ta qabul qiluvchiga qayta yuborilmoqda.");
  });

  it("says the cost is unknown while the price has not loaded", async () => {
    overviewData = undefined;
    await render({ data: { campaign: DONE, messages: DONE_MESSAGES } });
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(confirmSpy).toHaveBeenCalledWith("SMS yuborilmagan 1 ta qabul qiluvchiga (~ narxi noma'lum) qayta yuborilsinmi?");
  });

  it("after a retry, refetches and hides Retry until the server answers again", async () => {
    retry.mockImplementation((_v: unknown, opts: { onSuccess: (r: { queued: number }) => void }) => opts.onSuccess({ queued: 1 }));
    await render({ data: { campaign: DONE, messages: DONE_MESSAGES }, dataUpdatedAt: 1 });
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(refetch).toHaveBeenCalled();
    expect(button("Yuborilmaganlarni qayta yuborish")).toBeUndefined();
    // The same (old) answer again: still hidden.
    await act(async () => root.render(<CampaignPage id={7} />));
    expect(button("Yuborilmaganlarni qayta yuborish")).toBeUndefined();
    // A fresh answer that still has FAILED rows: back.
    detail.mockReturnValue({
      isPending: false, isError: false, refetch, dataUpdatedAt: Date.now() + 1_000,
      data: { campaign: DONE, messages: DONE_MESSAGES },
    });
    await act(async () => root.render(<CampaignPage id={7} />));
    expect(button("Yuborilmaganlarni qayta yuborish")).toBeDefined();
  });

  it("has no Retry when nothing failed", async () => {
    await render({ data: { campaign: DONE, messages: [message()] } });
    expect(button("Yuborilmaganlarni qayta yuborish")).toBeUndefined();
  });

  it("shows the server's reason when an action is refused", async () => {
    cancel.mockImplementation((_v: unknown, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: { code: "not_scheduled", detail: "It has already started." } } }),
    );
    await render({ data: { campaign: LATER, messages: [] } });
    await act(async () => button("Kampaniyani bekor qilish")!.click());
    expect(text()).toContain("It has already started.");
  });

  it("says a bad address is no campaign, and offers a retry when it did not load", async () => {
    await render({}, 0);
    expect(text()).toContain("Bunday kampaniya yo'q.");
    await act(async () => root.unmount());
    container.remove();

    await render({ isError: true, data: undefined });
    expect(text()).toContain("Xatolik yuz berdi: kampaniya yuklanmadi.");
  });

  describe("the new parts", () => {
    const DONE = campaign({
      status: "DONE",
      scheduled_at: "2026-10-20T09:30:00+05:00",
      result: { sent: 2, failed: 0, rejected: 0, uncertain: 0, delivered: 1, undelivered: 1, errors: 0, skipped: {} },
    });

    beforeEach(() => stats.mockReset().mockReturnValue({ data: { by_operator: [{ operator: "Beeline" }] } }));

    it("Repeat opens the composer prefilled from this campaign", async () => {
      await render({ data: { campaign: DONE, messages: [] } });
      const link = Array.from(document.body.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Takrorlash")!;
      expect(link.getAttribute("href")).toBe("/ops/sms/campaigns/new?from=7");
    });

    it("once it went out: its operators, from its own day, and what did not arrive", async () => {
      await render({ data: { campaign: DONE, messages: [message()] } });
      const asked = stats.mock.calls.at(-1)![0];
      expect(asked.campaign).toBe(7);
      expect(asked.from).toBe("2026-10-20");
      expect(text()).toContain("operator-chart-1");
      expect(text()).toContain("undelivered-7-170");
    });

    it("makes no claim about what arrived: a delivery report can come later", async () => {
      await render({ data: { campaign: DONE, messages: [message()] } });
      expect(text()).toContain("Hozircha yetkazilmagan SMS yo'q.");
    });

    it("while it is sending: neither, since both would be out of date at once", async () => {
      await render({ data: { campaign: campaign({ status: "SENDING", result: { delivered: 1, undelivered: 0 } }), messages: [message()] } });
      expect(text()).not.toContain("operator-chart");
      expect(text()).not.toContain("undelivered-");
    });

    it("before it goes out: neither", async () => {
      await render({ data: { campaign: LATER, messages: [] } });
      expect(text()).not.toContain("operator-chart");
      expect(text()).not.toContain("undelivered-");
    });

    it("offers no resend until the price is known", async () => {
      overviewData = undefined;
      await render({ data: { campaign: DONE, messages: [message()] } });
      expect(text()).not.toContain("undelivered-");
      overviewData = { price_per_part: 170 };
    });
  });
});

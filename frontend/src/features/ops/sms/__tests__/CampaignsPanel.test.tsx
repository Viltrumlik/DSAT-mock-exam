import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { campaign } from "./fixtures";

/** The campaigns list: what each one says, to whom, when, how it went — and the way to a new one. */

const campaigns = vi.fn();
const refetch = vi.fn();

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("@/features/ops/sms/smsHooks", () => ({ useSmsCampaigns: () => campaigns() }));

const { CampaignsPanel, resultLabel } = await import("@/features/ops/sms/CampaignsPanel");

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label)!;

async function render(state: Record<string, unknown>) {
  campaigns.mockReturnValue({ isPending: false, isError: false, refetch, ...state });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<CampaignsPanel />));
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  refetch.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("CampaignsPanel", () => {
  it("lists each campaign with its status, text, audience, time, counts and author", async () => {
    await render({
      data: [
        campaign(),
        campaign({
          id: 8, status: "DONE", audience: "debtors", audience_ids: [], audience_label: "Qarzdorlar",
          result: { sent: 12, failed: 1, rejected: 0, uncertain: 0, delivered: 10, undelivered: 1, errors: 0, skipped: {} },
        }),
      ],
    });
    const [scheduled, done] = [...container.querySelectorAll("li")];
    expect(scheduled.textContent).toContain("Rejalashtirilgan");
    expect(scheduled.textContent).toContain("MASTER SAT'dan yozyabmiz. (STUDENT), sizda");
    expect(scheduled.textContent).toContain("Group: Junior G21 | Math");
    expect(scheduled.textContent).toContain("20-oktabr, 2026");
    expect(scheduled.textContent).toContain("Admin Aliyev");
    expect(scheduled.querySelector('a[href="/ops/sms/campaigns/7"]')).not.toBeNull();
    expect(done.textContent).toContain("Tayyor");
    expect(done.textContent).toContain("Qarzdorlar");
    expect(done.textContent).toContain("12 ta yuborildi · 10 ta yetkazildi · 1 ta yuborilmadi");
  });

  it("rings a campaign with what was delivered of what went out", async () => {
    await render({
      data: [
        campaign({ status: "DONE", result: { sent: 140, failed: 1, rejected: 1, uncertain: 0, delivered: 128, undelivered: 12, errors: 0, skipped: {} } }),
      ],
    });
    expect(container.querySelector("li svg text")?.textContent).toBe("128/142");
    expect(container.querySelector('li [role="img"]')?.getAttribute("aria-label")).toBe("142 tadan 128 tasi yetkazildi");
  });

  it("counts what has gone so far while it is sending", () => {
    expect(resultLabel({ result: { delivered: 41, undelivered: 2 } })).toBe("43 ta yuborildi · 41 ta yetkazildi");
  });

  it("has no ring before anything goes out, and a live dot only while sending", async () => {
    await render({ data: [campaign(), campaign({ id: 8, status: "SENDING", result: { delivered: 3, undelivered: 1 } })] });
    const [scheduled, sending] = [...container.querySelectorAll("li")];
    expect(scheduled.querySelector("svg text")).toBeNull();
    expect(scheduled.querySelector('[aria-label="Hozir yuborilmoqda"]')).toBeNull();
    expect(sending.querySelector("svg text")?.textContent).toBe("3/4");
    expect(sending.querySelector('[aria-label="Hozir yuborilmoqda"]')).not.toBeNull();
  });

  it("New campaign goes to the composer's page", async () => {
    await render({ data: [] });
    const link = Array.from(document.body.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Yangi kampaniya")!;
    expect(link.getAttribute("href")).toBe("/ops/sms/campaigns/new");
  });

  it("says there are none yet, and offers a retry when the list did not load", async () => {
    await render({ data: [] });
    expect(text()).toContain("Hali kampaniya yo'q");
    await act(async () => root.unmount());
    container.remove();

    await render({ isError: true, data: undefined });
    expect(text()).toContain("Xatolik yuz berdi: kampaniyalar yuklanmadi.");
    await act(async () => button("Qayta urinish").click());
    expect(refetch).toHaveBeenCalled();
  });
});

/**
 * Moliya as lc-up's seven pages (moliya/PLAN.md, part 3): their order, words and permissions, and where an old
 * `/ops/finance?tab=…` link lands now.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));

const { MOLIYA_PAGE_IDS, MOLIYA_PAGE_LABEL, MOLIYA_PAGE_NEEDS, moliyaHref, oldFinanceHref } = await import("../financeTabs");
const { default: OldFinancePage } = await import("@/app/(ops)/ops/finance/page");

describe("Moliya's pages", () => {
  it("are lc-up's seven, in lc-up's order and words, each under /ops/finance", () => {
    expect(MOLIYA_PAGE_IDS.map((id) => MOLIYA_PAGE_LABEL[id])).toEqual([
      "Kassa",
      "To'lovlar",
      "Qo'shimcha daromadlar",
      "Xarajatlar",
      "Ish haqi",
      "Qarzdorlar",
      "Bonus va jarima",
    ]);
    expect(MOLIYA_PAGE_IDS.map(moliyaHref)).toEqual([
      "/ops/finance/kassa",
      "/ops/finance/tolovlar",
      "/ops/finance/daromadlar",
      "/ops/finance/xarajatlar",
      "/ops/finance/ish-haqi",
      "/ops/finance/qarzdorlar",
      "/ops/finance/bonus-jarima",
    ]);
  });

  it("each needs view_money, as the old ledger, payments, expenses and debtors tabs did; Kassa also opens to the totals", () => {
    for (const id of MOLIYA_PAGE_IDS) {
      expect(MOLIYA_PAGE_NEEDS[id]).toEqual(id === "kassa" ? ["view_money", "view_reports"] : ["view_money"]);
    }
  });
});

describe("oldFinanceHref", () => {
  it("sends each old tab to its new page, and the ledger, overview and reports to Kassa's tab", () => {
    expect(oldFinanceHref("debtors")).toBe("/ops/finance/qarzdorlar");
    expect(oldFinanceHref("payments")).toBe("/ops/finance/tolovlar");
    expect(oldFinanceHref("expenses")).toBe("/ops/finance/xarajatlar");
    expect(oldFinanceHref("ledger")).toBe("/ops/finance/kassa?tab=solishtirish");
    expect(oldFinanceHref("overview")).toBe("/ops/finance/kassa?tab=umumiy");
    expect(oldFinanceHref("reports")).toBe("/ops/finance/kassa?tab=hisobotlar");
  });

  it("opens Kassa, Moliya's first page, with no tab or an unknown one", () => {
    expect(oldFinanceHref(null)).toBe("/ops/finance/kassa");
    expect(oldFinanceHref("")).toBe("/ops/finance/kassa");
    expect(oldFinanceHref("nope")).toBe("/ops/finance/kassa");
  });
});

describe("the old /ops/finance page", () => {
  let host: HTMLElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    replace.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    window.history.replaceState(null, "", "/");
  });

  it("only redirects, by the tab in its address", async () => {
    window.history.replaceState(null, "", "/ops/finance?tab=debtors");
    await act(async () => root.render(<OldFinancePage />));
    expect(replace).toHaveBeenCalledWith("/ops/finance/qarzdorlar");
    expect(host.textContent).toContain("Yo'naltirilmoqda");
  });

  it("lands a bare /ops/finance on Kassa", async () => {
    window.history.replaceState(null, "", "/ops/finance");
    await act(async () => root.render(<OldFinancePage />));
    expect(replace).toHaveBeenCalledWith("/ops/finance/kassa");
  });
});

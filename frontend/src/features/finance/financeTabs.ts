import { P } from "@/features/ops/permissions";

/**
 * The Finance page's tabs, apart from the page: Next lets a `page.tsx` export nothing else, and the
 * console's sidebar and ⌘K list the same tabs, in the same words.
 *
 * In lc-up's order (Debtors board, owner 22 Nov 2026: lc-up's Moliya opens straight on Qarzdorlar): Debtors first,
 * then the payments, the centre's expenses (they leave lc-up too, owner 22 Nov 2026), the centre's own ledger, and the
 * month's totals. lc-up's "Extra income" is not kept here, so it is not a tab.
 */
export type FinanceTab = "overview" | "debtors" | "payments" | "expenses" | "reports" | "ledger";

export const FINANCE_TAB_IDS: readonly FinanceTab[] = ["debtors", "payments", "expenses", "reports", "ledger", "overview"];

/** In lc-up's words (console-uz glossary): the centre's own ledger is lc-up's Kassa. */
export const FINANCE_TAB_LABEL: Record<FinanceTab, string> = {
  overview: "Umumiy",
  debtors: "Qarzdorlar",
  payments: "To'lovlar",
  expenses: "Xarajatlar",
  reports: "Hisobotlar",
  ledger: "Kassa",
};

/**
 * What each tab needs (plan 2026-11-12-crm-roles): the overview is the month's totals (`view_reports`); the other
 * tabs are the money itself (`view_money`). The page shows only the tabs a person may open; so does the sidebar.
 */
export const FINANCE_TAB_NEEDS: Record<FinanceTab, readonly string[]> = {
  overview: [P.viewReports],
  debtors: [P.viewMoney],
  payments: [P.viewMoney],
  expenses: [P.viewMoney],
  // A period's money totals (lc-up's "Hisobotlar", owner 22 Nov 2026).
  reports: [P.viewReports],
  ledger: [P.viewMoney],
};

/**
 * Moliya as lc-up's pages (moliya/PLAN.md, owner 2026-12-02: "7 tasi, KPI keyin"): the rail's Moliya opens a flyout of
 * these, in lc-up's order, each its own route under `/ops/finance/<slug>`. Ustama va KPI waits for the owner's rule.
 */
export type MoliyaPage = "kassa" | "tolovlar" | "daromadlar" | "xarajatlar" | "ish-haqi" | "qarzdorlar" | "bonus-jarima";

export const MOLIYA_PAGE_IDS: readonly MoliyaPage[] = ["kassa", "tolovlar", "daromadlar", "xarajatlar", "ish-haqi", "qarzdorlar", "bonus-jarima"];

export const MOLIYA_PAGE_LABEL: Record<MoliyaPage, string> = {
  kassa: "Kassa",
  tolovlar: "To'lovlar",
  daromadlar: "Qo'shimcha daromadlar",
  xarajatlar: "Xarajatlar",
  "ish-haqi": "Ish haqi",
  qarzdorlar: "Qarzdorlar",
  "bonus-jarima": "Bonus va jarima",
};

/**
 * Who opens each page: what the old tab it replaces needed (plan decision 6, "the existing ones"). Kassa is the old
 * ledger's; the new extra income, salaries and bonuses are read with `view_money` like the expenses.
 */
export const MOLIYA_PAGE_NEEDS: Record<MoliyaPage, readonly string[]> = {
  // Kassa also holds the old Umumiy and Hisobotlar tabs: whoever could open those keeps a way in (any of these).
  kassa: [...new Set([...FINANCE_TAB_NEEDS.ledger, ...FINANCE_TAB_NEEDS.overview, ...FINANCE_TAB_NEEDS.reports])],
  tolovlar: FINANCE_TAB_NEEDS.payments,
  daromadlar: FINANCE_TAB_NEEDS.expenses,
  xarajatlar: FINANCE_TAB_NEEDS.expenses,
  "ish-haqi": FINANCE_TAB_NEEDS.expenses,
  qarzdorlar: FINANCE_TAB_NEEDS.debtors,
  "bonus-jarima": FINANCE_TAB_NEEDS.expenses,
};

export function moliyaHref(page: MoliyaPage): string {
  return `/ops/finance/${page}`;
}

/**
 * Where an old `/ops/finance?tab=…` link lands now: Qarzdorlar, To'lovlar and Xarajatlar are their own pages; the
 * ledger, the overview and the reports live as Kassa's tabs until part 4. No tab (or an unknown one) opens Kassa,
 * Moliya's first page.
 */
export function oldFinanceHref(tab: string | null | undefined): string {
  switch (tab) {
    case "debtors":
      return moliyaHref("qarzdorlar");
    case "payments":
      return moliyaHref("tolovlar");
    case "expenses":
      return moliyaHref("xarajatlar");
    // The Kassa page's own tab ids (features/finance/kassa/KassaPage.tsx).
    case "ledger":
      return `${moliyaHref("kassa")}?tab=solishtirish`;
    case "overview":
      return `${moliyaHref("kassa")}?tab=umumiy`;
    case "reports":
      return `${moliyaHref("kassa")}?tab=hisobotlar`;
    default:
      return moliyaHref("kassa");
  }
}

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

"use client";

import { useState } from "react";
import { BarChart3, LayoutGrid, Scale, Wallet, type LucideIcon } from "lucide-react";
import { EmptyState, Tabs, useTabParam } from "@/features/console/ui";
import { FinanceOverviewPanel, MonthPicker, currentMonth } from "../FinancePanels";
import { FINANCE_TAB_NEEDS } from "../financeTabs";
import { LedgerPanel } from "../LedgerPanel";
import { ReportsPanel } from "../ReportsPanel";
import { useCan } from "@/features/ops/useCan";
import { KassaView } from "./KassaView";

/**
 * /ops/finance/kassa (part 3, owner 2026-12-02: "7 tasi, KPI keyin"): lc-up's Kassa first, then the pages that had
 * their own tabs on the old Moliya page and stay with the kassa until part 4 — the ledger's reconciliation with lc-up
 * ("Solishtirish", the old "Kassa" tab), the month's totals ("Umumiy") and a period's reports ("Hisobotlar"). Each tab
 * asks what the old page's tab asked (`FINANCE_TAB_NEEDS`); the panels are the same components.
 */

export type KassaTab = "kassa" | "solishtirish" | "umumiy" | "hisobotlar";

const TABS: { id: KassaTab; label: string; icon: LucideIcon; needs: readonly string[] }[] = [
  { id: "kassa", label: "Kassa", icon: Wallet, needs: FINANCE_TAB_NEEDS.ledger },
  { id: "solishtirish", label: "Solishtirish", icon: Scale, needs: FINANCE_TAB_NEEDS.ledger },
  { id: "umumiy", label: "Umumiy", icon: LayoutGrid, needs: FINANCE_TAB_NEEDS.overview },
  { id: "hisobotlar", label: "Hisobotlar", icon: BarChart3, needs: FINANCE_TAB_NEEDS.reports },
];

export function KassaPage() {
  const can = useCan();
  const shown = TABS.filter((t) => can(...t.needs));
  const ids = shown.map((t) => t.id);
  const [tab, setTab] = useTabParam<KassaTab>(ids, ids[0] ?? "kassa");
  const [month, setMonth] = useState(currentMonth);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Kassa</h1>
      {shown.length === 0 ? (
        <EmptyState title="Ruxsat yo'q" detail="Kassani ko'rish uchun moliyaga ruxsat kerak." />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-ms-border">
            <Tabs<KassaTab>
              label="Kassa bo'limlari"
              idPrefix="kassa"
              value={tab}
              onChange={setTab}
              tree
              className="min-w-0 border-b-0"
              tabs={shown.map((t) => ({ id: t.id, label: t.label, icon: t.icon }))}
            />
            {tab === "umumiy" ? (
              <div className="pb-1.5">
                <MonthPicker value={month} onChange={setMonth} />
              </div>
            ) : null}
          </div>
          <div role="tabpanel" id={`kassa-${tab}-panel`} aria-labelledby={`kassa-${tab}`} className="min-w-0">
            {tab === "kassa" ? <KassaView /> : null}
            {tab === "solishtirish" ? <LedgerPanel /> : null}
            {tab === "umumiy" ? <FinanceOverviewPanel month={month} debtorsHref="/ops/finance/qarzdorlar" /> : null}
            {tab === "hisobotlar" ? <ReportsPanel /> : null}
          </div>
        </>
      )}
    </div>
  );
}

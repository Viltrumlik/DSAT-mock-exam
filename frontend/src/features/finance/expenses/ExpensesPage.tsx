"use client";

import { Suspense } from "react";
import { Banknote, Flag, List } from "lucide-react";
import { TabPanel, Tabs, useTabParam } from "@/features/console/ui";
import { ExpensesPanel } from "../ExpensesPanel";
import { ExpenseTypesPanel } from "./ExpenseTypesPanel";
import { FixedExpensesPanel } from "./FixedExpensesPanel";

/**
 * /ops/finance/xarajatlar — lc-up's "Xarajatlar" (Moliya flyout, item 4): O'zgaruvchi xarajatlar (the existing
 * expenses list), O'zgarmas xarajatlar and Xarajat turlari, as tabs with lc-up's icons. lc-up's "Xarajatlarni
 * rejalashtirish" and "Boshqa xodimlar" tabs are left out (plan, part 3). The open tab is in the address (`?tab=`).
 */

type ExpenseTab = "ozgaruvchi" | "ozgarmas" | "turlar";

const TAB_IDS: readonly ExpenseTab[] = ["ozgaruvchi", "ozgarmas", "turlar"];

function ExpensesPageInner() {
  const [tab, setTab] = useTabParam<ExpenseTab>(TAB_IDS, "ozgaruvchi");
  return (
    <div className="flex flex-col gap-5">
      <header className="animate-ms-fade-in">
        <h1 className="text-ms-title text-ms-fg">Xarajatlar</h1>
      </header>
      <Tabs<ExpenseTab>
        label="Xarajatlar bo'limlari"
        idPrefix="expenses"
        value={tab}
        onChange={setTab}
        tree
        tabs={[
          { id: "ozgaruvchi", label: "O'zgaruvchi xarajatlar", icon: Banknote },
          { id: "ozgarmas", label: "O'zgarmas xarajatlar", icon: Flag },
          { id: "turlar", label: "Xarajat turlari", icon: List },
        ]}
      />
      <TabPanel idPrefix="expenses" id={tab} className="min-w-0">
        {tab === "ozgaruvchi" ? <ExpensesPanel showCategories={false} /> : null}
        {tab === "ozgarmas" ? <FixedExpensesPanel /> : null}
        {tab === "turlar" ? <ExpenseTypesPanel /> : null}
      </TabPanel>
    </div>
  );
}

export function ExpensesPage() {
  // useSearchParams (the open tab) needs a Suspense boundary above it, or the production build's prerender fails.
  return (
    <Suspense fallback={null}>
      <ExpensesPageInner />
    </Suspense>
  );
}

"use client";

import { Suspense } from "react";
import { Banknote, LayoutGrid, Package } from "lucide-react";
import { TabPanel, Tabs, useTabParam } from "@/features/console/ui";
import { IncomesPanel } from "./IncomesPanel";
import { ProductTypesPanel } from "./ProductTypesPanel";
import { ProductsPanel } from "./ProductsPanel";

/**
 * /ops/finance/daromadlar — lc-up's "Qo'shimcha daromadlar" (Moliya flyout, item 3): Daromadlar, Mahsulotlar and
 * Mahsulot turi as tabs with lc-up's icons. lc-up's Buyurtmalar and Xaridorlar tabs are left out (plan, part 3). The
 * open tab is in the address (`?tab=`), so a link and Back land on it.
 */

type IncomeTab = "daromadlar" | "mahsulotlar" | "turlar";

const TAB_IDS: readonly IncomeTab[] = ["daromadlar", "mahsulotlar", "turlar"];

function IncomePageInner() {
  const [tab, setTab] = useTabParam<IncomeTab>(TAB_IDS, "daromadlar");
  return (
    <div className="flex flex-col gap-5">
      <header className="animate-ms-fade-in">
        <h1 className="text-ms-title text-ms-fg">Qo&apos;shimcha daromadlar</h1>
        <p className="mt-1 text-[14px] text-ms-fg-2">Mahsulot sotuvlari va boshqa daromadlar</p>
      </header>
      <Tabs<IncomeTab>
        label="Qo'shimcha daromadlar bo'limlari"
        idPrefix="income"
        value={tab}
        onChange={setTab}
        tree
        tabs={[
          { id: "daromadlar", label: "Daromadlar", icon: Banknote },
          { id: "mahsulotlar", label: "Mahsulotlar", icon: Package },
          { id: "turlar", label: "Mahsulot turi", icon: LayoutGrid },
        ]}
      />
      <TabPanel idPrefix="income" id={tab} className="min-w-0">
        {tab === "daromadlar" ? <IncomesPanel /> : null}
        {tab === "mahsulotlar" ? <ProductsPanel /> : null}
        {tab === "turlar" ? <ProductTypesPanel /> : null}
      </TabPanel>
    </div>
  );
}

export function IncomePage() {
  // useSearchParams (the open tab) needs a Suspense boundary above it, or the production build's prerender fails.
  return (
    <Suspense fallback={null}>
      <IncomePageInner />
    </Suspense>
  );
}

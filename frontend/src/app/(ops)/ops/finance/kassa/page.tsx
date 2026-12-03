"use client";

import { Suspense } from "react";
import { KassaPage } from "@/features/finance/kassa/KassaPage";

/** Moliya › Kassa (part 3): lc-up's Kassa, with the reconciliation, the month's totals and the reports as its tabs. */
export default function OpsFinanceKassaPage() {
  // The open tab is in the address (useSearchParams), which needs a Suspense boundary for the production build.
  return (
    <Suspense fallback={null}>
      <KassaPage />
    </Suspense>
  );
}

"use client";

import { Suspense } from "react";
import { PaymentsPage } from "@/features/finance/payments/PaymentsPage";

/** Moliya › To'lovlar (part 3): lc-up's list of students' payments. */
export default function OpsFinancePaymentsPage() {
  // Dan and Gacha may arrive in the address (Kassa's "batafsil"), read with useSearchParams: a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <PaymentsPage />
    </Suspense>
  );
}

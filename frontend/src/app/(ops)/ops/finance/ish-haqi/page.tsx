"use client";

import { Suspense } from "react";
import { SalariesPage } from "@/features/finance/salaries/SalariesPage";

export default function OpsSalariesPage() {
  // useSearchParams (the open tab) needs a Suspense boundary above it, or the production build's prerender fails.
  return (
    <Suspense fallback={null}>
      <SalariesPage />
    </Suspense>
  );
}

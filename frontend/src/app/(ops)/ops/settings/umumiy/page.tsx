"use client";

import { Suspense } from "react";
import { GeneralSettingsPage } from "@/features/ops/settings/umumiy/GeneralSettingsPage";

/** Sozlamalar › Umumiy sozlamalar (lc-up's "Tizim sozlamalari" and "Ma'lumotlar"): what the centre has set, read only. */
export default function OpsSettingsGeneralPage() {
  // The open tab is read from the address (`?tab=`): useSearchParams needs a Suspense boundary above it.
  return (
    <Suspense fallback={null}>
      <GeneralSettingsPage />
    </Suspense>
  );
}

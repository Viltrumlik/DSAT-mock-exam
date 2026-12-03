"use client";

import { Suspense } from "react";
import { RolesPage } from "@/features/ops/settings/lavozimlar/RolesPage";

/** Sozlamalar › Ofis › Lavozimlar (lc-up's "Lavozimlar ro'yhati"): the roles, who holds them and what each gives. */
export default function OpsSettingsRolesPage() {
  // The chosen role is read from the address (`?role=`): useSearchParams needs a Suspense boundary above it.
  return (
    <Suspense fallback={null}>
      <RolesPage />
    </Suspense>
  );
}

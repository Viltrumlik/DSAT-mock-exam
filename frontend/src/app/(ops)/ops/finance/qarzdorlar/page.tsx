"use client";

import { DebtorsPanel, SmsDebtorsLink } from "@/features/finance/DebtorsPanel";
import { useDebtors } from "@/features/finance/financeHooks";
import { PageTitle } from "@/features/finance/salaries/moliyaKit";

/**
 * Moliya › Qarzdorlar (lc-up's `08`): every student who owes, as the old Debtors tab showed them, on its own page with
 * lc-up's title and count — and the IZOH column lc-up keeps beside each debtor.
 */
export default function OpsDebtorsPage() {
  // The same list the panel shows (one request, cached): its length is the title's count — students, not families.
  const count = useDebtors().data?.length;
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Qarzdorlar ro'yhati" count={count ?? null}>
        <SmsDebtorsLink />
      </PageTitle>
      <DebtorsPanel />
    </div>
  );
}

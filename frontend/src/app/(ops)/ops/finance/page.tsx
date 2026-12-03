"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { oldFinanceHref } from "@/features/finance/financeTabs";

/**
 * Moliya was one page with tabs until part 3 split it into lc-up's pages (moliya/PLAN.md, owner 2026-12-02). This
 * address stays only so old links and bookmarks still arrive: `?tab=debtors` at Qarzdorlar, `?tab=payments` at
 * To'lovlar, `?tab=expenses` at Xarajatlar, the ledger, overview and reports at Kassa's tab, anything else at Kassa.
 * The query string is read in an effect, not through useSearchParams, so no Suspense is needed. The panels it used to
 * show stay in `features/finance/` for the new pages.
 */
export default function OpsFinanceRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace(oldFinanceHref(new URLSearchParams(window.location.search).get("tab")));
  }, [router]);
  return <p className="text-[13px] text-ms-fg-3">Yo&apos;naltirilmoqda…</p>;
}

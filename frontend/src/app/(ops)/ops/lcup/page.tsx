"use client";

import { Suspense } from "react";
import { Tabs, useTabParam } from "@/features/console/ui";
import { AccountsPanel, ArchivePanel, AttendancePushesPanel, GroupsPanel, StatusPanel, StudentsPanel, TeachersPanel } from "@/features/lcup/LcupPanels";
import { useLcupStatus } from "@/features/lcup/lcupHooks";
import { LCUP_TAB_IDS, LCUP_TAB_LABEL, type LcupTab } from "@/features/lcup/lcupTabs";

/**
 * The lc-up link: the centre's CRM is the master for groups and who is in them, and our classes
 * follow it. This page is where an administrator settles what the sync could not decide alone —
 * which of our classes an lc-up group is, which account an lc-up student is — and watches the
 * sync itself. Accounts and classes are only created after the initial review is marked done.
 *
 * In the console's look (PR 12b): its header, the tabs in the address (`?tab=groups`) so the Status
 * tiles and a link land on a tab, and on each tab what waits in it, from the same status the Status
 * tab reads.
 */

const TAB_IDS = LCUP_TAB_IDS;
const LABEL = LCUP_TAB_LABEL;

function LcupPage() {
  const [tab, setTab] = useTabParam(TAB_IDS, "status");
  const c = useLcupStatus().data?.counts;
  // Work to do is amber; claimed-or-not accounts are a plain count.
  const waiting: Partial<Record<LcupTab, { count: number; tone?: "attention" }>> = c
    ? {
        groups: { count: c.groups_pending, tone: "attention" },
        students: { count: c.needs_review_students + c.unmatched_students, tone: "attention" },
        teachers: { count: c.needs_review_teachers, tone: "attention" },
        accounts: { count: c.unclaimed_accounts },
      }
    : {};
  return (
    <div className="flex flex-col gap-4">
      <header className="animate-ms-fade-in flex flex-col gap-1">
        <h1 className="text-ms-title text-ms-fg">{"lc-up bog'lanishi"}</h1>
        <p className="max-w-3xl text-[14px] text-ms-fg-2">
          {"Guruhlar va ularning a'zolari markazning CRM tizimiga ergashadi. lc-up guruhlarini guruhlarimizga bog'lang, sinxronlash mos topa olmagan talaba va o'qituvchilarni bog'lang va har bir sinxronlashni kuzatib boring."}
        </p>
      </header>
      <Tabs<LcupTab>
        label="lc-up bo'limlari"
        idPrefix="lcup"
        value={tab}
        onChange={setTab}
        tree
        tabs={TAB_IDS.map((id) => {
          const w = waiting[id];
          return { id, label: LABEL[id], count: w && w.count > 0 ? w.count : undefined, tone: w?.tone };
        })}
      />
      <div role="tabpanel" id={`lcup-${tab}-panel`} aria-labelledby={`lcup-${tab}`} className="min-w-0">
        {tab === "status" ? <StatusPanel /> : null}
        {tab === "groups" ? <GroupsPanel /> : null}
        {tab === "students" ? <StudentsPanel /> : null}
        {tab === "teachers" ? <TeachersPanel /> : null}
        {tab === "accounts" ? <AccountsPanel /> : null}
        {tab === "attendance" ? <AttendancePushesPanel /> : null}
        {tab === "archive" ? <ArchivePanel /> : null}
      </div>
    </div>
  );
}

export default function OpsLcupPage() {
  // useSearchParams (the open tab) needs a Suspense boundary above it, or the production build's prerender fails.
  return (
    <Suspense fallback={null}>
      <LcupPage />
    </Suspense>
  );
}

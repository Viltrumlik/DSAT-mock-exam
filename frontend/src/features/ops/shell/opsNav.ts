import { Archive, BarChart3, BookOpen, GraduationCap, Layers, LayoutGrid, Settings, ShoppingBag, Wallet, type LucideIcon } from "lucide-react";
import type { IconName } from "@/components/ui/Icon";
import type { ConsoleLang } from "@/features/console/ui/lang";
import { MOLIYA_PAGE_LABEL, MOLIYA_PAGE_NEEDS, moliyaHref } from "@/features/finance/financeTabs";
import { ARCHIVE_TAB_IDS, ARCHIVE_TAB_LABEL } from "@/features/ops/archive/archiveTabs";
import { LCUP_TAB_IDS, LCUP_TAB_LABEL, TRIALS_TAB_IDS, TRIALS_TAB_LABEL } from "@/features/lcup/lcupTabs";
import { P, holds, isDeskViewer, type MeLike } from "@/features/ops/permissions";
import { REPORTS, REPORT_GROUP_LABEL, reportHref, type ReportGroup } from "@/features/reports/registry";
import { SMS_TAB_IDS, SMS_TAB_LABEL, SMS_TAB_NEEDS } from "@/features/ops/sms/smsTabs";
import { UMUMIY_TAB_IDS, UMUMIY_TAB_LABEL } from "@/features/ops/settings/umumiy/umumiyTabs";

export type { MeLike };

/**
 * The sections that can carry a count beside their label. Counts sit only on verdicts (owner, 22 Nov 2026):
 * Today's "Needs you" and Finance's debtors.
 */
export type OpsNavCountKey = "debtors";

/** One of a page's own tabs (synced with `?tab=`): ⌘K lists them and the breadcrumb names the open one. */
export type OpsNavTab = {
  id: string;
  label: string;
  /** Shown only to a viewer holding one of these — the same rule the page applies to its own tab bar. */
  requires?: readonly string[];
};

/**
 * The ops console's navigation (console-uz/PLAN.md, owner 2026-12-02): lc-up's places on a 96 px rail — Dashboard,
 * Talabalar, Guruhlar, Moliya, Sozlamalar, Arxiv, Market, and our Ta'lim — each holding the pages that match it.
 * The daily lc-up jobs (Talabalar, Guruhlar, Moliya, Arxiv) are `main`: the phone's tabs.
 *
 * Serves admin.mastersat.uz. The console is governance only — the teacher workspace lives on its
 * own subdomain (teacher.mastersat.uz) and is reached from there, not from here.
 *
 * Who sees what (plan 2026-11-12-crm-roles, PR 3), each rule only avoiding a page the server would refuse or
 * the owner keeps off the desk:
 * - `requires`: the permissions the page's API checks; the item shows to whoever holds one of them;
 * - `superAdminOnly` items are the super admin's alone;
 * - `notForDesk` items are kept off the desk's console (the owner's list for admins, 2026-10): hidden from
 *   anyone who holds a CRM permission, unless they are the owner.
 * A section whose items are all filtered out is dropped, caption included.
 */
export type OpsNavItem = {
  href: string;
  label: string;
  /** A design icon (`<Icon name>`), from the redesign's set. */
  icon: IconName;
  /** The sidebar tile's hue — one per section, never red / green / amber (those are verdicts). */
  tone?: string;
  /** Match the path exactly rather than as a prefix — only the dashboards, since every page sits under their root. */
  exact?: boolean;
  superAdminOnly?: boolean;
  /** Shown only to a viewer holding one of these permissions: the ones the page's API checks. */
  requires?: readonly string[];
  /**
   * Shown only to these roles, and to the owner (`isOpsSuperAdmin`): for a page whose API checks the role, not a
   * permission (the test copy's Toolbox: super_admin, admin or a superuser), so a per-person tick cannot differ.
   */
  roles?: readonly string[];
  /** The owner keeps this off the desk's console: hidden from desk viewers (`isDeskViewer`). */
  notForDesk?: boolean;
  /** A page reached from another (Timetable from Groups and the top bar): routed and guarded, not listed. */
  hidden?: boolean;
  /** One of the daily lc-up jobs: drawn a little taller in the sidebar. */
  main?: boolean;
  /** A small word the sidebar draws after the label ("TEST" on the test copy's Toolbox). */
  badge?: string;
  /** A verdict waiting behind this page — the shell fetches it and the sidebar draws it beside the label. */
  countKey?: OpsNavCountKey;
  /** The page's own tabs, in its own words; the first is the one it opens on. */
  tabs?: readonly OpsNavTab[];
};

export type OpsNavGroup = {
  id: string;
  /** A sub-heading inside a section; `null` for a section's single uncaptioned group. */
  caption: string | null;
  items: readonly OpsNavItem[];
};

/** One section of the sidebar: its caption over its pages. In the admin console, one of lc-up's places on the rail. */
export type ConsoleCategory = {
  id: string;
  label: string;
  icon: IconName;
  /** lc-up's rail icon (lucide, drawn 24 px at stroke 1.7 over the label); the builder's sidebar does not use it. */
  railIcon?: LucideIcon;
  /** `G` then this letter jumps here from anywhere. */
  letter: string;
  /** A section that is one dashboard page (Today, Studio home): drawn without a caption, first. */
  home?: boolean;
  /**
   * The place's one page keeps lc-up's kinds as its tabs (Arxiv: Talabalar, Guruhlar): the rail opens a flyout of
   * those tabs instead of linking straight to the page.
   */
  tabsFlyout?: boolean;
  groups: readonly OpsNavGroup[];
};

const tabsOf = <T extends string>(ids: readonly T[], label: Record<T, string>, needs?: Record<T, readonly string[]>): OpsNavTab[] =>
  ids.map((id) => (needs ? { id, label: label[id], requires: needs[id] } : { id, label: label[id] }));

/** The tile hues of the Rail board (sky, indigo, violet, cyan, pink, purple, slate). */
const HUE = {
  blue: "#2a68c0",
  indigo: "#6366f1",
  violet: "#8b5cf6",
  sky: "#0ea5e9",
  cyan: "#0891b2",
  pink: "#ec4899",
  purple: "#a855f7",
  slate: "#64748b",
} as const;

/**
 * lc-up's places, in lc-up's order, each holding our pages that match it (console-uz/PLAN.md, owner 2026-12-02:
 * "sidebarni ham deyarli bir xil … positionlari ham bir xil"). Our learning pages sit in one extra place, Ta'lim, after
 * Market. lc-up's places whose pages do not exist here yet (Lidlar, O'qituvchilar, Hisobotlar, Xodimlar davomati) are not
 * shown; each appears in its own slot when its part lands. A place with one page and no caption is a plain link on the
 * rail; any other opens a flyout listing its groups, the captions being lc-up's nested headings (Sozlamalar › Ofis ›
 * Xodimlar). Every page keeps the rules it had before the move, so nobody gains or loses one (`opsNav.test.ts` pins it).
 */
export const OPS_CATEGORIES: readonly ConsoleCategory[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: "grid",
    railIcon: LayoutGrid,
    letter: "D",
    home: true,
    groups: [{ id: "home", caption: null, items: [{ href: "/ops", label: "Bugun", icon: "ms-today", tone: HUE.blue, exact: true, main: true }] }],
  },
  {
    id: "students",
    label: "Talabalar",
    icon: "cap",
    railIcon: GraduationCap,
    letter: "T",
    groups: [
      {
        id: "students",
        caption: null,
        items: [
          { href: "/ops/students", label: "Talabalar", icon: "users", tone: HUE.indigo, main: true, requires: [P.viewPeople] },
          // Demo (trial) students and lc-up members missing from a class list (owner, 2026-10-20).
          { href: "/ops/trials", label: "Demo darslar", icon: "ms-trial", tone: HUE.sky, requires: [P.enroll], tabs: tabsOf(TRIALS_TAB_IDS, TRIALS_TAB_LABEL) },
          // Accounts from the public site — they see only Mock Exam and Events. `/ops/users` redirects to Students
          // and is not listed.
          { href: "/ops/public", label: "Ommaviy foydalanuvchilar", icon: "user", tone: HUE.indigo, requires: [P.viewPeople] },
        ],
      },
    ],
  },
  {
    id: "groups",
    label: "Guruhlar",
    icon: "layers",
    railIcon: Layers,
    // G is the jump's own key, so Guruhlar takes the U of gUruhlar.
    letter: "U",
    groups: [
      {
        id: "groups",
        caption: null,
        items: [
          // lc-up calls them groups; the pages are still `/ops/classrooms`.
          { href: "/ops/classrooms", label: "Guruhlar", icon: "layers", tone: HUE.violet, main: true, requires: [P.viewPeople] },
          // The whole week's lessons, rooms × hours — opened from Guruhlar and the top bar's calendar.
          { href: "/ops/timetable", label: "Dars jadvali", icon: "cal", tone: HUE.violet, hidden: true, requires: [P.viewPeople] },
        ],
      },
    ],
  },
  {
    id: "finance",
    label: "Moliya",
    icon: "wallet",
    railIcon: Wallet,
    letter: "M",
    groups: [
      {
        id: "finance",
        caption: null,
        items: [
          // lc-up's Moliya pages in lc-up's order (moliya/PLAN.md, owner 2026-12-02): the rail opens a flyout of them.
          // Each keeps what the old finance tab it replaces needed (`MOLIYA_PAGE_NEEDS`); the debtors' count rides on
          // Qarzdorlar. The old `/ops/finance?tab=…` addresses redirect (`oldFinanceHref`).
          { href: moliyaHref("kassa"), label: MOLIYA_PAGE_LABEL.kassa, icon: "wallet", tone: HUE.sky, main: true, requires: MOLIYA_PAGE_NEEDS.kassa },
          { href: moliyaHref("tolovlar"), label: MOLIYA_PAGE_LABEL.tolovlar, icon: "ms-paid", tone: HUE.sky, requires: MOLIYA_PAGE_NEEDS.tolovlar },
          { href: moliyaHref("daromadlar"), label: MOLIYA_PAGE_LABEL.daromadlar, icon: "tag", tone: HUE.sky, requires: MOLIYA_PAGE_NEEDS.daromadlar },
          { href: moliyaHref("xarajatlar"), label: MOLIYA_PAGE_LABEL.xarajatlar, icon: "clipboard", tone: HUE.sky, requires: MOLIYA_PAGE_NEEDS.xarajatlar },
          { href: moliyaHref("ish-haqi"), label: MOLIYA_PAGE_LABEL["ish-haqi"], icon: "user", tone: HUE.sky, requires: MOLIYA_PAGE_NEEDS["ish-haqi"] },
          {
            href: moliyaHref("qarzdorlar"),
            label: MOLIYA_PAGE_LABEL.qarzdorlar,
            icon: "alert",
            tone: HUE.sky,
            countKey: "debtors",
            requires: MOLIYA_PAGE_NEEDS.qarzdorlar,
          },
          { href: moliyaHref("bonus-jarima"), label: MOLIYA_PAGE_LABEL["bonus-jarima"], icon: "award", tone: HUE.sky, requires: MOLIYA_PAGE_NEEDS["bonus-jarima"] },
        ],
      },
    ],
  },
  {
    id: "settings",
    label: "Sozlamalar",
    icon: "sliders",
    railIcon: Settings,
    letter: "S",
    // lc-up's Sozlamalar flyout in lc-up's order (part 5, owner 2026-12-03): Umumiy sozlamalar on its own, then Ofis,
    // O'quv bo'limi and SMS under lc-up's headings; our Ruxsatlar and Filiallar close Ofis, and our system pages keep
    // their own heading, Tizim. lc-up's places we keep no data for (Chek sozlama, Daraja testi, Imtihon shablonlar,
    // Chat sozlamalari, Formalar, Hisob-kitoblar, AI integratsiyasi) are not listed.
    groups: [
      {
        id: "general",
        caption: null,
        items: [
          // What the centre has set, read only (the server's switches, the branches, the cutover): the owner's.
          {
            href: "/ops/settings/umumiy",
            label: "Umumiy sozlamalar",
            icon: "sliders",
            tone: HUE.slate,
            requires: [P.manageStaff],
            tabs: tabsOf(UMUMIY_TAB_IDS, UMUMIY_TAB_LABEL),
          },
        ],
      },
      {
        id: "office",
        caption: "Ofis",
        items: [
          // The roles, how many hold each and what each gives: the owner's, like the staff writes.
          { href: "/ops/settings/lavozimlar", label: "Lavozimlar", icon: "shield", tone: HUE.slate, requires: [P.manageStaff] },
          { href: "/ops/staff", label: "Xodimlar", icon: "users", tone: HUE.slate, requires: [P.manageUsers] },
          { href: "/ops/settings/xonalar", label: "Xonalar", icon: "ms-room", tone: HUE.slate, requires: [P.viewPeople] },
          { href: "/ops/settings/bayram-kunlari", label: "Bayram kunlari", icon: "cal", tone: HUE.slate, requires: [P.viewPeople] },
          { href: "/ops/settings/tolov-turlari", label: "To'lov turlari", icon: "wallet", tone: HUE.slate, requires: [P.viewPeople] },
          { href: "/ops/settings/sabablar", label: "Sabablar", icon: "clipboard", tone: HUE.slate, requires: [P.viewPeople] },
          { href: "/ops/settings/teglar", label: "Teglar", icon: "tag", tone: HUE.slate, requires: [P.viewPeople] },
          { href: "/ops/settings/chegirma-turlari", label: "Chegirma turlari", icon: "gift", tone: HUE.slate, requires: [P.viewPeople] },
          { href: "/ops/access", label: "Ruxsatlar", icon: "key", tone: HUE.slate, requires: [P.manageUsers, P.assignAccess] },
          // Regions, branches, and which branch each group meets at. Without it the branch leaderboard has nothing
          // to group by.
          { href: "/ops/branches", label: "Filiallar", icon: "ms-branch", tone: HUE.slate, requires: [P.manageGroups] },
        ],
      },
      {
        id: "study",
        caption: "O'quv bo'limi",
        items: [
          { href: "/ops/settings/kurslar", label: "Kurslar", icon: "book", tone: HUE.slate, requires: [P.viewPeople] },
          { href: "/ops/settings/ball-tangalar", label: "Ball va tangalar", icon: "ms-coins", tone: HUE.slate, requires: [P.viewPeople] },
        ],
      },
      {
        id: "sms",
        caption: "SMS",
        items: [
          // The eskiz SMS account: balance, the journal of every SMS, campaigns, the debt warning, templates.
          {
            href: "/ops/sms",
            label: "SMS",
            icon: "msg",
            tone: HUE.purple,
            requires: [P.sendSms, P.sendDebtSms],
            tabs: tabsOf(SMS_TAB_IDS, SMS_TAB_LABEL, SMS_TAB_NEEDS),
          },
          { href: "/ops/settings/sms-shablonlar", label: "SMS shablonlar", icon: "file", tone: HUE.purple, requires: [P.sendSms, P.sendDebtSms] },
          { href: "/ops/settings/avto-sms", label: "Avto SMS", icon: "send", tone: HUE.purple, requires: [P.sendSms, P.sendDebtSms] },
        ],
      },
      {
        id: "system",
        caption: "Tizim",
        items: [
          // Who teaches support, and which hours they are available.
          { href: "/ops/support", label: "Support soatlari", icon: "ms-support", tone: HUE.cyan, requires: [P.manageGroups] },
          // The centre's CRM: pair lc-up groups with our classes, settle unmatched students.
          { href: "/ops/lcup", label: "lc-up bog'lanishi", icon: "ms-sync", tone: HUE.slate, requires: [P.lcupTools], tabs: tabsOf(LCUP_TAB_IDS, LCUP_TAB_LABEL) },
          // Raising the minimum iOS version stops every older app at an update screen.
          { href: "/ops/mobile", label: "Mobil ilova", icon: "ms-appversion", tone: HUE.cyan, superAdminOnly: true },
          // A broadcast cannot be recalled — super admins only, like the endpoint.
          { href: "/ops/broadcast", label: "E'lon yuborish", icon: "ms-broadcast", tone: HUE.purple, superAdminOnly: true },
          // The test copy's toolbox: its time machine, test students, the messages it would have sent. Only where the
          // build says so (NEXT_PUBLIC_STAGING_TOOLBOX=1); the owner and admins, by role, as its API allows.
          ...(process.env.NEXT_PUBLIC_STAGING_TOOLBOX === "1"
            ? [
                {
                  href: "/ops/toolbox",
                  label: "Toolbox",
                  icon: "history",
                  tone: HUE.slate,
                  badge: "TEST",
                  roles: ["admin"],
                } satisfies OpsNavItem,
              ]
            : []),
        ],
      },
    ],
  },
  {
    // lc-up's Hisobotlar, after Sozlamalar (part 4, user 2026-12-03): a flyout of the reports under lc-up's group
    // headings. Money reports need view_reports, the people ones view_people, staff activity is the owner's.
    id: "reports",
    label: "Hisobotlar",
    icon: "columns",
    railIcon: BarChart3,
    letter: "H",
    groups: (["moliya", "oquvchilar", "oqituvchilar", "kommunikatsiya", "tizim"] as ReportGroup[]).map((group) => ({
      id: `reports-${group}`,
      caption: REPORT_GROUP_LABEL[group],
      items: REPORTS.filter((r) => r.group === group).map((r) =>
        r.needs
          ? { href: reportHref(r.slug), label: r.label, icon: "columns" as IconName, tone: HUE.indigo, requires: r.needs }
          : { href: reportHref(r.slug), label: r.label, icon: "columns" as IconName, tone: HUE.indigo, superAdminOnly: true },
      ),
    })),
  },
  {
    id: "archive",
    label: "Arxiv",
    icon: "archive",
    railIcon: Archive,
    letter: "A",
    // lc-up's Arxiv opens a flyout of its kinds; ours lists the page's tabs (owner 2026-12-02).
    tabsFlyout: true,
    groups: [
      {
        id: "archive",
        caption: null,
        // Students who left a group, with the group, the date and the balance they left with; the archived groups.
        items: [
          {
            href: "/ops/archive",
            label: "Arxiv",
            icon: "archive",
            tone: HUE.slate,
            main: true,
            requires: [P.viewPeople],
            tabs: tabsOf(ARCHIVE_TAB_IDS, ARCHIVE_TAB_LABEL),
          },
        ],
      },
    ],
  },
  {
    id: "market",
    label: "Market",
    icon: "ms-coins",
    railIcon: ShoppingBag,
    // M is Moliya's, so Market takes the K of marKet.
    letter: "K",
    groups: [
      {
        id: "market",
        caption: null,
        // Stock, prices and the collection queue — a desk job, not super_admin-only.
        items: [{ href: "/ops/shop", label: "Market", icon: "ms-coins", tone: HUE.pink, requires: [P.eventsShop] }],
      },
    ],
  },
  {
    id: "learning",
    label: "Ta'lim",
    icon: "book",
    railIcon: BookOpen,
    letter: "L",
    groups: [
      {
        id: "learning",
        caption: null,
        items: [
          { href: "/ops/journals", label: "Jurnallar", icon: "ms-journal", tone: HUE.cyan, notForDesk: true },
          // Reports only — midterm authoring still lives in the Builder console.
          { href: "/ops/midterms", label: "Midterm natijalari", icon: "ms-midterm", tone: HUE.indigo, notForDesk: true },
          // Invigilated full-mock sittings: mint the sitting + its code here, then a teacher runs the room on the day.
          { href: "/ops/mock-sessions", label: "Mock imtihonlar", icon: "ms-room", tone: HUE.violet, notForDesk: true },
          { href: "/ops/exam-dates", label: "Imtihon sanalari", icon: "ms-examdate", tone: HUE.sky, notForDesk: true },
          // Workshops, talks and open days: the desk publishes them and marks who came.
          { href: "/ops/events", label: "Tadbirlar", icon: "cal", tone: HUE.pink, requires: [P.eventsShop] },
          { href: "/ops/surveys", label: "So'rovnomalar", icon: "clipboard", tone: HUE.violet, superAdminOnly: true },
          // The ring of circles across the top of every student's dashboard.
          { href: "/ops/stories", label: "Storilar", icon: "ms-story", tone: HUE.purple, requires: [P.eventsShop], notForDesk: true },
          // What the class bot posts into the class Telegram groups: event posts and written ones.
          { href: "/ops/telegram-posts", label: "Telegram postlar", icon: "ms-classpost", tone: HUE.sky, requires: [P.eventsShop] },
        ],
      },
    ],
  },
];

/** Every group of every category, in rail order — what ⌘K, the breadcrumb and the scope tests read. */
export function flattenCategories(categories: readonly ConsoleCategory[]): OpsNavGroup[] {
  return categories.flatMap((c) => c.groups);
}

export const OPS_NAV_GROUPS: readonly OpsNavGroup[] = flattenCategories(OPS_CATEGORIES);

/** The old one-page Moliya: routed (it redirects), not listed. */
const OLD_FINANCE = "/ops/finance";

export function isOpsSuperAdmin(me: MeLike): boolean {
  if (!me) return false;
  const role = String(me.role ?? "").trim().toLowerCase();
  return role === "super_admin" || Boolean(me.is_superuser);
}

/** Whether this viewer may see one item (see "Who sees what" above). */
export function canSeeItem(item: OpsNavItem, me: MeLike): boolean {
  if (item.superAdminOnly && !isOpsSuperAdmin(me)) return false;
  if (item.roles && !isOpsSuperAdmin(me) && !item.roles.includes(String(me?.role ?? "").trim().toLowerCase())) return false;
  if (item.notForDesk && isDeskViewer(me)) return false;
  return holds(me, ...(item.requires ?? []));
}

/** The item as this viewer sees it: its tabs cut to the ones they may open, as its own tab bar does. */
function withVisibleTabs(item: OpsNavItem, me: MeLike): OpsNavItem {
  if (!item.tabs?.some((t) => t.requires)) return item;
  return { ...item, tabs: item.tabs.filter((t) => holds(me, ...(t.requires ?? []))) };
}

/** The groups and items this viewer may see, in nav order; empty groups are dropped. */
export function visibleNav(groups: readonly OpsNavGroup[], me: MeLike): OpsNavGroup[] {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => canSeeItem(item, me)).map((item) => withVisibleTabs(item, me)) }))
    .filter((group) => group.items.length > 0);
}

/**
 * Whether this viewer may open a console path: the nav item it sits under decides. A path no item lists is
 * kept off the desk like `notForDesk` items (the old Assignments notice, the design page), except
 * `/ops/users`, which only redirects to Students, and the old `/ops/finance`, which only redirects to Moliya's pages.
 */
export function opsPathAllowed(pathname: string, me: MeLike, groups: readonly OpsNavGroup[] = OPS_NAV_GROUPS): boolean {
  if (pathname === "/ops/users" || pathname.startsWith("/ops/users/")) {
    return holds(me, P.viewPeople);
  }
  // The old one-page Moliya only redirects now (to Kassa, or the page its `?tab=` names): whoever could open it may
  // still follow an old link, and the page they land on is guarded on its own.
  if (pathname === OLD_FINANCE) return holds(me, P.viewMoney, P.viewReports);
  const item = activeNavItem(pathname, groups);
  if (item) return canSeeItem(item, me);
  return !isDeskViewer(me);
}

/**
 * The groups a console WITHOUT the admin scoping shows (the builder): only `superAdminOnly` is
 * applied, and a group left empty is dropped.
 */
export function visibleByRole(groups: readonly OpsNavGroup[], me: MeLike): OpsNavGroup[] {
  const superAdmin = isOpsSuperAdmin(me);
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.superAdminOnly || superAdmin) }))
    .filter((group) => group.items.length > 0);
}

/** The categories this viewer may open, each with only its visible groups; an emptied category disappears. */
export function visibleCategories(
  categories: readonly ConsoleCategory[],
  me: MeLike,
  visible: (groups: readonly OpsNavGroup[], me: MeLike) => OpsNavGroup[] = visibleNav,
): ConsoleCategory[] {
  return categories.map((c) => ({ ...c, groups: visible(c.groups, me) })).filter((c) => c.groups.length > 0);
}

/** Where clicking a category goes: its first page. */
export function firstHref(category: Pick<ConsoleCategory, "groups">): string {
  return category.groups[0]?.items[0]?.href ?? "";
}

/** A link's path without its query or hash: "/ops/classrooms?status=active" → "/ops/classrooms". */
export function pathOnly(href: string): string {
  return href.split(/[?#]/)[0];
}

export function isOpsNavActive(pathname: string, item: Pick<OpsNavItem, "href" | "exact">): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * The nav item a path sits under — the LONGEST matching href, so a nested item lights only itself and
 * not its parent too, and `/ops/classrooms/12/roster` is Classrooms.
 * The panel marks only this item; `null` when no item matches.
 */
export function activeNavItem(pathname: string, groups: readonly OpsNavGroup[]): OpsNavItem | null {
  let best: OpsNavItem | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      if (isOpsNavActive(pathname, item) && (!best || item.href.length > best.href.length)) {
        best = item;
      }
    }
  }
  return best;
}

/** The category a path (or a link with a query) belongs to, and the page in it; `null` outside the map. */
export function categoryOf(
  href: string,
  categories: readonly ConsoleCategory[],
): { category: ConsoleCategory; item: OpsNavItem } | null {
  const item = activeNavItem(pathOnly(href), flattenCategories(categories));
  if (!item) return null;
  const category = categories.find((c) => c.groups.some((g) => g.items.includes(item)));
  return category ? { category, item } : null;
}

/** The admin console's routed pages that no rail item lists, in Uzbek (their crumb would otherwise be the address). */
const UNLISTED_LABEL: Readonly<Record<string, string>> = {
  "/ops/users": "Foydalanuvchilar",
  "/ops/finance": "Moliya",
  "/ops/assignments": "Uy vazifalari",
  "/ops/design": "Dizayn",
};

/**
 * The section a path belongs to — the nav item whose href it sits under (longest match), so a
 * deeper page such as `/ops/classrooms/12/roster` resolves to Classrooms. A console path the nav
 * does not list (`/ops/users`, `/ops/assignments`) is named after its first segment.
 *
 * Defaults to the ops console; the builder passes its own groups and root.
 */
export function sectionFor(
  pathname: string,
  groups: readonly OpsNavGroup[] = OPS_NAV_GROUPS,
  root = "/ops",
): { href: string; label: string } | null {
  const best = activeNavItem(pathname, groups);
  if (best) return { href: best.href, label: best.label };

  if (!pathname.startsWith(`${root}/`)) return null;
  const segment = pathname.slice(root.length + 1).split(/[/?#]/)[0];
  const named = UNLISTED_LABEL[`${root}/${segment}`];
  if (named) return { href: `${root}/${segment}`, label: named };
  const words = segment.replace(/[-_]+/g, " ").trim();
  if (!words) return null;
  return { href: `${root}/${segment}`, label: words.charAt(0).toUpperCase() + words.slice(1) };
}

/** The breadcrumb's label for a path, or `null` outside the console. */
export function sectionLabel(pathname: string): string | null {
  return sectionFor(pathname)?.label ?? null;
}

/** One step of the top bar's breadcrumb; the last one is where you are and has no link. */
export type Crumb = { label: string; href?: string };

/**
 * The breadcrumb (TopBar board): the page, then the open tab or the open record — "Moliya › Qarzdorlar",
 * "Guruhlar › Junior G21 · Math", "Talabalar". A dashboard is its own name ("Bugun"). A page reached from another and
 * not listed (Dars jadvali) sits under the listed page before it: "Guruhlar › Dars jadvali". A console path the map
 * does not list keeps "Admin › Foydalanuvchilar".
 *
 * `tabs` are the page's tabs as the page itself publishes them (or the map's), `tab` the open one;
 * `detail` names the record a deeper path shows (from the recently opened list), when known.
 */
export function crumbsFor(
  pathname: string,
  {
    categories,
    root,
    rootLabel,
    tabs,
    tab,
    detail,
  }: {
    categories: readonly ConsoleCategory[];
    root: string;
    rootLabel: string;
    tabs?: readonly OpsNavTab[] | null;
    tab?: string | null;
    detail?: string | null;
  },
): Crumb[] {
  const found = categoryOf(pathname, categories);
  if (!found) {
    const section = sectionFor(pathname, flattenCategories(categories), root);
    return section ? [{ label: rootLabel, href: root }, { label: section.label }] : [{ label: rootLabel }];
  }
  const { category, item } = found;
  if (category.home && pathname === item.href) return [{ label: item.label }];

  const crumbs: Crumb[] = [];
  if (item.hidden) {
    const siblings = category.groups.flatMap((g) => g.items);
    const parent = siblings
      .slice(0, siblings.indexOf(item))
      .reverse()
      .find((i) => !i.hidden);
    if (parent) crumbs.push({ label: parent.label, href: parent.href });
  }
  let third: string | null = null;
  if (pathname !== item.href) {
    third = detail ?? null;
  } else {
    const list = tabs ?? item.tabs ?? null;
    if (list && list.length > 0) third = (list.find((t) => t.id === tab) ?? list[0]).label;
  }
  // A page whose first tab carries its own name (Kassa › Kassa, Ish haqi › Ish haqi) says it once.
  if (third === item.label) third = null;
  crumbs.push(third ? { label: item.label, href: item.href } : { label: item.label });
  if (third) crumbs.push({ label: third });
  return crumbs;
}

/**
 * What one console's frame needs to know: where it lives, what it is called, and its map. The ops
 * console and the builder (questions.mastersat.uz, owner 2026-10-15: "opsga styledan ko'chirib")
 * wear the same frame; only this differs.
 */
export type ConsoleConfig = {
  /** The console's home: the logo's link, the root of unlisted paths. */
  root: string;
  /** The word on the rail's console pill: "admin", "builder". */
  brand: string;
  /** The console's name: "Admin", "Builder" — the first crumb of an unlisted path, the nav's accessible labels. */
  crumb: string;
  /** Where the folded-sidebar preference is remembered. */
  collapseKey: string;
  /** The rail's categories, each with its groups. */
  categories: readonly ConsoleCategory[];
  /** Every group of every category, flat (⌘K, the breadcrumb of unlisted paths). */
  groups: readonly OpsNavGroup[];
  /** The groups and items this viewer may see, in nav order. */
  visible: (groups: readonly OpsNavGroup[], me: MeLike) => OpsNavGroup[];
  /**
   * The design's two temperatures: Admin is calm and squarer; the Builder is rounder and roomier
   * (`data-ms-temp="builder"` on the shell, owner 2026-10-15: "django paneldek zerikarli oddiy bo'lib
   * qolmasligi kerak").
   */
  temp: "admin" | "builder";
  /**
   * How the frame lists the categories: "lcup" is lc-up's 96 px rail with a flyout per place and its top bar (the
   * admin console, owner 2026-12-02); "sidebar" is the one-level light sidebar that folds to icons (the builder, which
   * keeps its look).
   */
  rail: "lcup" | "sidebar";
  /** The frame's words: Uzbek in the admin console ("ingliz tili kerak emas"), English kept only in the builder. */
  lang: ConsoleLang;
};

export const OPS_CONSOLE: ConsoleConfig = {
  root: "/ops",
  brand: "admin",
  crumb: "Admin",
  collapseKey: "mastersat.ops.sidebar.v2.folded",
  categories: OPS_CATEGORIES,
  groups: OPS_NAV_GROUPS,
  visible: visibleNav,
  temp: "admin",
  rail: "lcup",
  lang: "uz",
};

/**
 * The Archive page's tabs, apart from the page, as lc-up's Arxiv kinds: the rail's Arxiv flyout, ⌘K and the breadcrumb
 * list the same tabs in the same words. Talabalar first (the page opens on it), then Guruhlar.
 */
export type ArchiveTab = "students" | "groups";

export const ARCHIVE_TAB_IDS: readonly ArchiveTab[] = ["students", "groups"];

export const ARCHIVE_TAB_LABEL: Record<ArchiveTab, string> = { students: "Talabalar", groups: "Guruhlar" };

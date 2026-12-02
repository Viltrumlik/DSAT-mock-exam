"use client";

import { Suspense, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { isOpsNavActive, type ConsoleCategory, type OpsNavItem } from "./opsNav";

export const LCUP_RAIL_ID = "ops-rail";

/** The pages a place lists on the rail and in its flyout: routed-only pages (Dars jadvali) are left out. */
function listedItems(category: ConsoleCategory): OpsNavItem[] {
  return category.groups.flatMap((g) => g.items).filter((i) => !i.hidden);
}

/**
 * A place with one page and no caption is a plain link; any other opens its flyout (PLAN console-uz, Navigation map).
 * A place whose page's tabs are lc-up's kinds (Arxiv) opens a flyout of those tabs.
 */
export function isPlainPlace(category: ConsoleCategory): boolean {
  if (category.tabsFlyout && (listedItems(category)[0]?.tabs?.length ?? 0) > 0) return false;
  return listedItems(category).length === 1 && category.groups.every((g) => g.caption === null);
}

/** One line of a flyout: a page, or one of a tab-flyout page's tabs (`tab` set). */
type FlyoutLine = { href: string; label: string; page: OpsNavItem; tab?: string };

/**
 * lc-up's sidebar (owner 2026-12-02: "sidebarni ham deyarli bir xil … positionlari ham bir xil"), measured from the
 * owner's capture: a 96 px white column with a 1 px line on its right; each place a 75×58 tile, 7 px apart — a 24 px
 * icon at stroke 1.7 over a 12 px label that may wrap to two lines; the open place filled #5272be with white icon and
 * label; a light tint on hover. A place with one page is a link to it. A place with more (Talabalar, Sozlamalar,
 * Ta'lim) carries a small "›" at its top right and opens a flyout to the right with its groups under lc-up's nested
 * headings (Sozlamalar › Ofis › Xodimlar). The flyout is a menu: ↑ ↓ Home End move, Enter opens, Esc or a click
 * outside closes it and gives focus back to its place; going anywhere closes it too.
 *
 * No counts on the rail, as lc-up has none (owner 2026-12-02): Needs you and the debtors stay on the pages and the
 * dashboard. Arxiv opens a flyout of its kinds, the archive page's tabs (`?tab=`).
 */
export function LcupRail({
  label,
  categories,
  pathname,
  activeHref,
}: {
  /** The nav's name for a screen reader: "Admin bo'limlari". */
  label: string;
  /** The places this viewer may open, in order. */
  categories: readonly ConsoleCategory[];
  pathname: string;
  /** The item the page sits under (longest match). */
  activeHref: string | null;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [top, setTop] = useState(0);
  const flyoutId = useId();
  const openers = useRef(new Map<string, HTMLButtonElement>());
  const flyout = useRef<HTMLDivElement | null>(null);
  // Focus the flyout's first page once it is drawn (a click or a key opened it).
  const focusFirst = useRef(false);

  // Going somewhere closes the flyout.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(null);
  }

  const close = (refocus: boolean) => {
    const id = open;
    setOpen(null);
    if (refocus && id) openers.current.get(id)?.focus();
  };

  const toggle = (id: string, el: HTMLButtonElement) => {
    if (open === id) {
      setOpen(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    setTop(Math.max(8, rect.top));
    focusFirst.current = true;
    setOpen(id);
  };

  useEffect(() => {
    if (!open) return;
    if (focusFirst.current) {
      focusFirst.current = false;
      flyout.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (flyout.current?.contains(t) || openers.current.get(open)?.contains(t)) return;
      setOpen(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = [...(flyout.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      list[(i + list.length) % list.length]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (e.key === "Escape" || e.key === "ArrowLeft") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Tab") close(false);
  };

  const openCategory = categories.find((c) => c.id === open) ?? null;
  const tile =
    "ms-transition relative flex h-[58px] w-[75px] shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] px-1 text-center text-[12px] font-medium leading-[14px] outline-none focus-visible:shadow-[0_0_0_2px_var(--ms-ring)]";

  return (
    <nav
      id={LCUP_RAIL_ID}
      aria-label={label}
      className="fixed inset-y-0 left-0 z-30 hidden w-24 flex-col border-r border-ms-border bg-ms-card md:flex"
    >
      <ul className="flex min-h-0 flex-1 flex-col items-center gap-[7px] overflow-y-auto overscroll-contain px-2.5 pb-3 pt-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {categories.map((c) => {
          const items = listedItems(c);
          if (items.length === 0) return null;
          const all = c.groups.flatMap((g) => g.items);
          const on = all.some((i) => i.href === activeHref) || (activeHref === null && all.some((i) => isOpsNavActive(pathname, i)));
          const Glyph = c.railIcon;
          const look = on ? "bg-ms-primary text-white" : "text-ms-fg-2 hover:bg-ms-primary-soft hover:text-ms-primary-text";
          const body = (
            <>
              {Glyph ? <Glyph aria-hidden size={24} strokeWidth={1.7} className="shrink-0" /> : <Icon name={c.icon} size="xl" />}
              <span className="line-clamp-2 break-words">{c.label}</span>
            </>
          );
          if (isPlainPlace(c)) {
            const item = items[0];
            return (
              <li key={c.id}>
                <Link
                  href={item.href}
                  data-rail-item={c.id}
                  aria-current={on ? "page" : undefined}
                  className={cn(tile, look)}
                >
                  {body}
                </Link>
              </li>
            );
          }
          const expanded = open === c.id;
          return (
            <li key={c.id}>
              <button
                ref={(el) => {
                  if (el) openers.current.set(c.id, el);
                  else openers.current.delete(c.id);
                }}
                type="button"
                data-rail-item={c.id}
                aria-haspopup="menu"
                aria-expanded={expanded}
                aria-controls={expanded ? flyoutId : undefined}
                aria-current={on ? "true" : undefined}
                onClick={(e) => toggle(c.id, e.currentTarget)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                    e.preventDefault();
                    if (open !== c.id) toggle(c.id, e.currentTarget);
                    else flyout.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
                  }
                }}
                className={cn(tile, look, expanded && !on && "bg-ms-primary-soft text-ms-primary-text")}
              >
                {body}
                <ChevronRight aria-hidden size={12} strokeWidth={2} className="absolute right-1 top-1.5 opacity-70" />
              </button>
            </li>
          );
        })}
      </ul>

      {openCategory ? (
        <div
          ref={flyout}
          id={flyoutId}
          role="menu"
          aria-label={openCategory.label}
          data-rail-flyout={openCategory.id}
          onKeyDown={onMenuKey}
          style={{ top, maxHeight: `calc(100dvh - ${top}px - 8px)` }}
          className="animate-ms-dialog-in fixed left-[100px] z-50 flex w-64 origin-top-left flex-col overflow-y-auto rounded-[10px] border border-ms-border bg-ms-card p-1.5 text-ms-fg shadow-ms-2"
        >
          <div role="none" className="mb-1 rounded-[6px] bg-ms-surface px-3 py-2 text-[14px] font-bold text-ms-fg">
            {openCategory.label}
          </div>
          {/* The open tab is read from the address; a Suspense boundary keeps that read out of the server render. */}
          <Suspense fallback={null}>
            <FlyoutGroups category={openCategory} activeHref={activeHref} onPick={() => close(false)} />
          </Suspense>
        </div>
      ) : null}
    </nav>
  );
}

/** A flyout's groups and lines: pages, or a tab-flyout page's tabs, the one you are on marked. */
function FlyoutGroups({ category, activeHref, onPick }: { category: ConsoleCategory; activeHref: string | null; onPick: () => void }) {
  const search = useSearchParams();
  return (
    <>
      {category.groups.map((g) => {
        const items = g.items.filter((i) => !i.hidden);
        if (items.length === 0) return null;
        // A tab-flyout place lists its page's tabs, each opening the page on that tab.
        const lines: FlyoutLine[] =
          category.tabsFlyout && items[0]?.tabs?.length
            ? items.flatMap((page) => (page.tabs ?? []).map((t) => ({ href: `${page.href}?tab=${t.id}`, label: t.label, page, tab: t.id })))
            : items.map((page) => ({ href: page.href, label: page.label, page }));
        return (
          <div key={g.id} role="group" aria-label={g.caption ?? category.label} className="flex flex-col">
            {g.caption ? (
              <div aria-hidden className="px-3 pb-1 pt-2.5 text-[12px] font-semibold uppercase tracking-[.04em] text-ms-fg-3">
                {g.caption}
              </div>
            ) : null}
            {lines.map((line) => {
              const onPage = line.page.href === activeHref;
              const tabs = line.page.tabs ?? [];
              const openTab = tabs.some((t) => t.id === search?.get("tab")) ? search?.get("tab") : tabs[0]?.id;
              const here = onPage && (line.tab === undefined || line.tab === openTab);
              return (
                <Link
                  key={line.href}
                  href={line.href}
                  role="menuitem"
                  tabIndex={-1}
                  data-nav-item={line.href}
                  aria-current={here ? "page" : undefined}
                  onClick={onPick}
                  className={cn(
                    "ms-transition flex min-h-9 items-center gap-2 rounded-[6px] px-3 py-1.5 text-[14px] leading-5 outline-none hover:bg-ms-surface-2 focus:bg-ms-surface-2",
                    here ? "font-semibold text-ms-primary-text" : "text-ms-fg",
                  )}
                >
                  <span className="min-w-0 flex-1">{line.label}</span>
                  {line.page.badge && line.tab === undefined ? (
                    <span className="rounded-[4px] border border-ms-attention-line bg-ms-attention-soft px-1.5 text-[10.5px] font-bold uppercase leading-[16px] tracking-wide text-ms-attention-fg">
                      {line.page.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

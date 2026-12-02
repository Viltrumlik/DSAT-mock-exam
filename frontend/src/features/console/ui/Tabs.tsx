"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";
import { usePublishTabs } from "../pageOutline";
import { Menu } from "./Menu";

/**
 * Underline tabs (design handoff v0.3, Controls board · Chips and tabs): the open tab is kept in the
 * address as `?tab=`, so a link, a reload and Back all land on it. A count or verdict follows a tab's name
 * only when it is worth knowing before opening ("Groups 3", "Attendance 72 %"). ← → Home End move between
 * tabs (WAI-ARIA tabs, automatic activation); on a phone the row scrolls sideways and keeps the open tab
 * in view.
 *
 * In the admin console it is lc-up's tab bar (owner 2026-12-02): a white bar, an icon before each tab that has one
 * (`icon`, lucide), the open tab's words in #5272be over a 3 px #5272be underline. The builder keeps its own look.
 */
export type TabItem<T extends string> = {
  id: T;
  label: ReactNode;
  /** lc-up's icon before the name (lucide), e.g. `Wallet` before "Xarajatlar". Decorative: the name says it. */
  icon?: LucideIcon;
  /** After the name: a count (3) or a verdict ("72 %"). */
  count?: number | string;
  /** The count's tone when it is a warning: "critical" for 2 unpaid, "attention" for 1 late. */
  tone?: "critical" | "attention";
  disabled?: boolean;
};

const COUNT_TONE = {
  neutral: "bg-ms-surface-2 text-ms-fg-2",
  critical: "bg-ms-critical-soft text-ms-critical-fg",
  attention: "bg-ms-attention-soft text-ms-attention-fg",
} as const;

export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  idPrefix = "tab",
  ids,
  tree = false,
  more,
  className,
}: {
  /** The row's name for a screen reader: "Student sections". */
  label: string;
  tabs: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Tab `i` is `${idPrefix}-${id}`; its panel should carry `aria-labelledby` with that id. */
  idPrefix?: string;
  /** A page that already names its tabs and panels its own way (the detail pages' `person-tab-…`). */
  ids?: { tab: (id: T) => string; panel: (id: T) => string };
  /** A page's top row: also drawn as a tree under the page in the console's panel (Shell v0.4). */
  tree?: boolean;
  /**
   * One line, never two: the tabs that do not fit go under a menu with these words ("Yana"), and the open tab is
   * always one of those shown (the student page's twelve tabs, owner 2026-12-02: lc-up's row is one line).
   */
  more?: string;
  className?: string;
}) {
  usePublishTabs(
    tree,
    tabs
      .filter((t) => !t.disabled)
      .map((t) => ({ id: t.id, label: typeof t.label === "string" ? t.label : t.id, count: t.count, tone: t.tone })),
    value,
    onChange as (id: string) => void,
  );
  const tabDom = (id: T) => (ids ? ids.tab(id) : `${idPrefix}-${id}`);
  const panelDom = (id: T) => (ids ? ids.panel(id) : `${idPrefix}-${id}-panel`);
  const row = useRef<HTMLDivElement | null>(null);
  const enabled = tabs.filter((t) => !t.disabled);
  const tabEl = (id: T) => [...(row.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])].find((el) => el.id === tabDom(id));

  // `more`: how many tabs fit on the row (null until measured: every tab is drawn, so each can be measured).
  const widths = useRef(new Map<string, number>());
  const [fit, setFit] = useState<number | null>(null);
  const shape = tabs.map((t) => `${t.id}:${typeof t.label === "string" ? t.label : ""}:${t.count ?? ""}`).join("|");
  useLayoutEffect(() => {
    if (!more) return;
    widths.current.clear();
    setFit(null);
  }, [more, shape]);
  useLayoutEffect(() => {
    if (!more || !row.current) return;
    const el = row.current;
    const measure = () => {
      el.querySelectorAll<HTMLElement>('[role="tab"]').forEach((b) => {
        if (b.offsetWidth) widths.current.set(b.id, b.offsetWidth);
      });
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const room = el.clientWidth - (parseFloat(getComputedStyle(el).paddingLeft) || 0) - (parseFloat(getComputedStyle(el).paddingRight) || 0);
      const ws = tabs.map((t) => widths.current.get(tabDom(t.id)) ?? 0);
      const all = ws.reduce((a, w) => a + w + gap, 0) - gap;
      if (all <= room || ws.every((w) => w === 0)) {
        setFit((f) => (f === tabs.length ? f : tabs.length));
        return;
      }
      const room2 = room - 96; // the "Yana" button
      let used = 0;
      let n = 0;
      for (const w of ws) {
        if (used + w > room2) break;
        used += w + gap;
        n += 1;
      }
      setFit((f) => (f === n ? f : Math.max(1, n)));
    };
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shape` stands for the tabs
  }, [more, shape, fit === null]);
  const overflowing = Boolean(more) && fit !== null && fit < tabs.length;
  let shown = new Set(tabs.map((t) => t.id));
  if (overflowing && fit !== null) {
    const first = tabs.slice(0, fit).map((t) => t.id);
    // The open tab is always on the row: it takes the last place when it would be under "Yana".
    if (!first.includes(value)) first.splice(Math.max(0, fit - 1), 1, value);
    shown = new Set(first);
  }
  const hiddenTabs = tabs.filter((t) => !shown.has(t.id));

  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [value]);

  // An arrow key can pick a tab that sits under "Yana": it is still `hidden` until the new value renders, and focusing a
  // hidden button does nothing. So the focus moves once that tab is on the row (Codex on #434).
  const focusAfterRender = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focusAfterRender.current !== null && focusAfterRender.current === value) {
      focusAfterRender.current = null;
      tabEl(value)?.focus();
    }
  });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = enabled.findIndex((t) => t.id === value);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? enabled.length - 1 : (at + step + enabled.length) % enabled.length;
    const id = enabled[next]?.id;
    if (!id) return;
    focusAfterRender.current = id;
    onChange(id);
    tabEl(id)?.focus();
  };

  return (
    <div
      ref={row}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        // With `more` nothing scrolls (the menu would be clipped): the row holds what fits.
        more ? "flex gap-1 border-b border-ms-border" : "flex gap-1 overflow-x-auto border-b border-ms-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        "[[data-ms-temp=admin]_&]:gap-2 [[data-ms-temp=admin]_&]:bg-ms-card [[data-ms-temp=admin]_&]:px-1.5",
        // In the admin console a row of tabs wider than its card wraps, so no tab hides behind a sideways scroll
        // (the student page's twelve tabs in its 880 px column, 2026-12-02) — unless the rest go under `more`.
        more ? "flex-nowrap items-center" : "[[data-ms-temp=admin]_&]:flex-wrap",
        className,
      )}
    >
      {tabs.map((t) => {
        const on = t.id === value;
        const Glyph = t.icon;
        return (
          <button
            key={t.id}
            id={tabDom(t.id)}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panelDom(t.id)}
            tabIndex={on ? 0 : -1}
            hidden={!shown.has(t.id)}
            disabled={t.disabled}
            onClick={() => onChange(t.id)}
            className={cn(
              "group relative -mb-px inline-flex h-12 shrink-0 items-center gap-2 whitespace-nowrap px-3.5 text-[15px] leading-none",
              "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ms-ring disabled:cursor-not-allowed",
              on ? "font-bold text-ms-fg" : t.disabled ? "font-medium text-ms-fg-disabled" : "font-medium text-ms-fg-3 hover:text-ms-fg",
              // lc-up: the open tab in primary, regular weight; the others in the page's ink.
              on
                ? "[[data-ms-temp=admin]_&]:font-medium [[data-ms-temp=admin]_&]:text-ms-primary"
                : !t.disabled && "[[data-ms-temp=admin]_&]:text-ms-fg [[data-ms-temp=admin]_&]:hover:text-ms-primary",
            )}
          >
            {Glyph ? <Glyph aria-hidden size={18} strokeWidth={1.9} data-tab-icon className="shrink-0" /> : null}
            {t.label}
            {t.count !== undefined && t.count !== null && t.count !== "" ? (
              <span data-tab-count className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[12px] font-semibold tabular-nums", COUNT_TONE[t.tone ?? "neutral"])}>
                {t.count}
              </span>
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-3.5 bottom-0 h-[3px] rounded-t-[3px] transition-colors duration-150 [[data-ms-temp=admin]_&]:inset-x-0 [[data-ms-temp=admin]_&]:rounded-none",
                on ? "bg-ms-primary" : t.disabled ? "bg-transparent" : "bg-transparent group-hover:bg-ms-border-strong",
              )}
            />
          </button>
        );
      })}
      {overflowing && more ? (
        <span className="ml-auto shrink-0 pr-1" data-tab-more>
          <Menu
            label={more}
            text={more}
            icon="down"
            items={hiddenTabs.map((t) => ({
              label: `${typeof t.label === "string" ? t.label : t.id}${t.count !== undefined && t.count !== null && t.count !== "" ? ` · ${t.count}` : ""}`,
              onSelect: () => onChange(t.id),
            }))}
          />
        </span>
      ) : null}
    </div>
  );
}

/** The panel under a tab row: labelled by its tab, focusable so Tab moves from the row into it. */
export function TabPanel({ idPrefix = "tab", id, children, className }: { idPrefix?: string; id: string; children: ReactNode; className?: string }) {
  return (
    <div role="tabpanel" id={`${idPrefix}-${id}-panel`} aria-labelledby={`${idPrefix}-${id}`} tabIndex={0} className={cn("focus-visible:outline-none", className)}>
      {children}
    </div>
  );
}

/** Which tab is open, from `?tab=` (or `key`); an unknown value falls back. Setting it replaces the address. */
export function useTabParam<T extends string>(allowed: readonly T[], fallback: T, key = "tab"): [T, (id: T) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params?.get(key) ?? "";
  const value = (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
  const set = useCallback(
    (id: T) => {
      const next = new URLSearchParams(params?.toString() ?? "");
      if (id === fallback) next.delete(key);
      else next.set(key, id);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : (pathname ?? ""), { scroll: false });
    },
    [params, router, pathname, key, fallback],
  );
  return [value, set];
}

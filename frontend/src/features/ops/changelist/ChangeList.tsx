"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { Icon, type IconName } from "@/components/ui/Icon";
import { RollNumber } from "@/features/console/RollNumber";
import { clearFlash, markReturn, peekFlash } from "@/features/console/flash";
import { toast } from "@/features/console/toast";
import {
  BulkBar,
  Button,
  Checkbox,
  ChipCount,
  EmptyRow,
  EmptyState,
  ErrorState,
  FilterChip,
  Pagination,
  SearchField,
  Sheet,
  bulkButtonClass,
  buttonClass,
  chipClass,
  follow,
  pageWindow,
  usePresence,
  uzCount,
  uzNumber,
  type Verdict,
} from "@/features/console/ui";
import { useConsoleLang, type ConsoleLang } from "@/features/console/ui/lang";
import { cn } from "@/lib/cn";
import { PAGE_SIZES, useChangeListParams, type ChangeListPatch } from "./useChangeListParams";

export { pageWindow } from "@/features/console/ui";

/**
 * A list page (design handoff v0.3, DataDisplay board, "The changelist, rebuilt"): Django admin's
 * shape — search, a filter column with a count beside every choice, actions on ticked rows — with
 * the console's hierarchy. One card holds the toolbar (title, count, search, the page's button), a
 * chip bar (quick filters, the filters in force), the filter column on the left and the table;
 * ticking a row brings up the bulk bar. The state lives in the address (useChangeListParams); the
 * data comes from the page's own query, so this draws whatever list it is handed.
 */

export type ChangeListFilterOption = { value: string; label: string; count: number };

export type ChangeListFilter = {
  key: string;
  label: string;
  options: ChangeListFilterOption[];
  selected: string | null;
};

/** The page of results a changelist draws — the shape `GET /users/admin/people/` answers with. */
export type ChangeListData<R> = {
  count: number;
  page: number;
  pages: number;
  page_size: number;
  /** The ordering the server applied (its default when the address names none). */
  ordering?: string;
  results: R[];
  filters: ChangeListFilter[];
};

export type ChangeListColumn<R> = {
  key: string;
  label: string;
  render: (row: R) => ReactNode;
  /** Server ordering key: ascending is `sortKey`, descending `-sortKey`. */
  sortKey?: string;
  /** Instead of `sortKey`, for a column that sorts one way only (e.g. `{ desc: "debt" }`). */
  sortKeys?: { asc?: string; desc?: string };
  /** Classes for the column's header and cells (width, alignment, truncation). */
  className?: string;
  /** A money or status cell's verdict: `globals.css` tints the cell (red owes, green paid, amber attention). */
  verdict?: (row: R) => Verdict | undefined;
  /** The cell holds its own controls (a menu, a chip that opens a card): a click in it does not open the row. */
  interactive?: boolean;
  /** The header names the column for a screen reader only (a row's ⋮ menu). */
  hideLabel?: boolean;
  /**
   * For the first column, instead of `render`: the column decides which part opens the row (`link` wraps it) —
   * a name is the link, the badges and the line under it are not.
   */
  renderLinked?: (row: R, link: (children: ReactNode) => ReactNode) => ReactNode;
};

/**
 * lc-up's list shape (canvas boards "Students" and "Groups", 22 Nov 2026), instead of the one-card changelist: the
 * title with its count and the page size on the page, the quick chips under it, a filter card of fields, then the
 * table in its own card with "1–20 of 573" and the pages under it. Errors and empty results take the table's place
 * and keep the filters above them.
 */
export type ChangeListBoard = {
  /** The chip row under the title (All / Owe money / …). */
  chips?: ReactNode;
  /** The filter card's fields, in a grid; "Clear filters" follows them while anything is set. */
  filters?: ReactNode;
  /** Fields after the board's own (the existing list's other filters): folded behind "More filters" on a phone. */
  moreFilters?: ReactNode;
  /** How many of `moreFilters` are set, for the fold's button. */
  moreActive?: number;
  /** Whether a search or filter is in force (offers "Clear filters"). */
  narrowed: boolean;
  /** Clears every search and filter the page owns. */
  onClear: () => void;
  /** Number the rows down the page, as lc-up does ("#"). */
  numbered?: boolean;
  /** The table's least width before its card scrolls sideways (phones): "min-w-[1040px]". */
  minWidthClass?: string;
  /** "Could not load students." */
  errorTitle: string;
  /** "No students match these filters". */
  emptyTitle: string;
  emptyDetail?: string;
};

export type ChangeListAction = {
  key: string;
  /** The whole name: "Freeze selected students" (the button's accessible name). */
  label: string;
  /** What the bulk bar shows: "Freeze". Defaults to `label`. */
  short?: string;
  icon?: IconName;
  /** Resolve `true` when the action went through: the selection then clears, as after a Django action. */
  run: (ids: number[]) => void | boolean | Promise<boolean | void>;
};

export type ChangeListProps<R extends { id: number }> = {
  title: string;
  /** For counts: "219 students", "1 student". */
  noun: { singular: string; plural: string };
  columns: ChangeListColumn<R>[];
  data: ChangeListData<R> | undefined;
  /** True only while there is nothing to show yet; a page change keeps the previous rows. */
  loading: boolean;
  error: boolean;
  /** A new page is on its way while the previous one is still shown. */
  fetching?: boolean;
  onRetry: () => void;
  /** The filter keys this list understands; other query keys are ignored. */
  filterKeys?: readonly string[];
  actions?: ChangeListAction[];
  onRowClick?: (row: R) => void;
  /** Each row's change form. The first cell becomes a link, so it opens in a new tab. */
  rowHref?: (row: R) => string;
  /** The page's own controls beside the search, e.g. "Add student" (the screen's one primary button). */
  headerAction?: ReactNode;
  searchPlaceholder?: string;
  /** Names a row for its checkbox's label; defaults to the id. */
  rowLabel?: (row: R) => string;
  /** Rows with the same key share a header row, drawn before the first of them (the SMS journal's days). */
  groupBy?: (row: R) => string;
  groupLabel?: (key: string) => ReactNode;
  /** A card per row below the `sm` breakpoint, instead of the table (under the same group headers). */
  mobileCard?: (row: R) => ReactNode;
  /**
   * The filters in force, as chips, when the page knows them better than the filter column does
   * (the SMS journal's dates are not facets). By default: each chosen filter, "Status: Frozen".
   */
  filterChips?: { key: string; label: string }[];
  /** lc-up's list shape instead of the one-card changelist (the Students and Groups lists). */
  board?: ChangeListBoard;
  /** The first column is a person's name: in the admin console it is a link in the primary blue, as lc-up draws it. */
  personLinks?: boolean;
};

type Noun = { singular: string; plural: string };
type Words = {
  number: (n: number) => string;
  count: (n: number, noun: Noun) => string;
  selectAll: string;
  selectRow: (label: string) => string;
  noneMatch: (noun: Noun) => string;
  tryAnother: string;
  clearFilters: string;
  clearAll: string;
  cleared: (n: number) => string;
  perPage: string;
  filters: string;
  fewerFilters: string;
  moreFilters: string;
  serverSilent: string;
  retry: string;
  pagination: string;
  range: (from: string, to: string, count: number, noun: Noun) => string;
  previous: string;
  next: string;
  page: (n: number) => string;
  search: (noun: Noun) => string;
  quick: (label: string) => string;
  all: string;
  errorWhat: (noun: Noun) => string;
  loading: string;
  showMore: (n: number) => string;
};

/**
 * The frame's own words. The admin console reads Uzbek; the builder's question bank draws this same frame and keeps
 * its English (`useConsoleLang`). The words a page passes in (title, noun, columns, filters) are the page's own.
 */
const WORDS: Record<ConsoleLang, Words> = {
  uz: {
    number: (n: number) => uzNumber(n),
    count: (n, noun) => uzCount(n, noun.singular),
    selectAll: "Sahifadagi barchasini tanlash",
    selectRow: (label: string) => `Tanlash: ${label}`,
    noneMatch: () => "Ma'lumot topilmadi",
    tryAnother: "Boshqa so'z bilan qidiring yoki filtrlarni tozalang.",
    clearFilters: "Tozalash",
    clearAll: "Tozalash",
    cleared: (n: number) => `${n} ta filtr tozalandi`,
    perPage: "tadan",
    filters: "Filtrlar",
    fewerFilters: "Kamroq filtr",
    moreFilters: "Ko'proq filtr",
    serverSilent: "Server javob bermadi. Filtrlaringiz saqlanib qoldi.",
    retry: "Qayta urinish",
    pagination: "Sahifalar",
    range: (from, to, count, noun) => `${from}–${to} / ${uzCount(count, noun.singular)}`,
    previous: "Oldingi sahifa",
    next: "Keyingi sahifa",
    page: (n: number) => `${n}-sahifa`,
    search: () => "Qidirish…",
    quick: (label: string) => `Tezkor filtr: ${label}`,
    all: "Barchasi",
    errorWhat: (noun) => `${noun.plural} ro'yxati`,
    loading: "Yuklanmoqda…",
    showMore: (n: number) => `Yana ${n} tasini ko'rsatish`,
  },
  en: {
    number: (n: number) => n.toLocaleString("en-US"),
    count: (n, noun) => `${n.toLocaleString("en-US")} ${n === 1 ? noun.singular : noun.plural}`,
    selectAll: "Select all on this page",
    selectRow: (label: string) => `Select ${label}`,
    noneMatch: (noun) => `No ${noun.plural} match`,
    tryAnother: "Try another search, or clear the filters.",
    clearFilters: "Clear filters",
    clearAll: "Clear all",
    cleared: (n: number) => `Cleared ${n} ${n === 1 ? "filter" : "filters"}`,
    perPage: "per page",
    filters: "Filters",
    fewerFilters: "Fewer filters",
    moreFilters: "More filters",
    serverSilent: "The server did not answer. Your filters are kept.",
    retry: "Retry",
    pagination: "Pagination",
    range: (from, to, count) => `${from}–${to} of ${count.toLocaleString("en-US")}`,
    previous: "Previous page",
    next: "Next page",
    page: (n: number) => `Page ${n}`,
    search: (noun) => `Search ${noun.plural}`,
    quick: (label: string) => `Quick filter: ${label}`,
    all: "All",
    errorWhat: (noun) => noun.plural,
    loading: "Loading…",
    showMore: (n: number) => `Show ${n} more`,
  },
};

function sortKeysOf<R>(col: ChangeListColumn<R>): { asc?: string; desc?: string } | null {
  if (col.sortKeys) return col.sortKeys;
  if (col.sortKey) return { asc: col.sortKey, desc: `-${col.sortKey}` };
  return null;
}

/** Ascending → descending → ascending; a one-way column toggles between itself and the default. */
function nextOrdering(keys: { asc?: string; desc?: string }, current: string): string | null {
  if (current && current === keys.asc) return keys.desc ?? null;
  if (current && current === keys.desc) return keys.asc ?? null;
  return keys.asc ?? keys.desc ?? null;
}

/** The quick chips are the first filter's choices, while there are few enough to sit in one bar. */
const QUICK_MAX = 6;

export function ChangeList<R extends { id: number }>({
  title,
  noun,
  columns,
  data,
  loading,
  error,
  fetching = false,
  onRetry,
  filterKeys,
  actions,
  onRowClick,
  rowHref,
  headerAction,
  searchPlaceholder,
  rowLabel,
  groupBy,
  groupLabel,
  mobileCard,
  filterChips,
  board,
  personLinks = false,
}: ChangeListProps<R>) {
  const router = useRouter();
  const pathname = usePathname();
  const lang = useConsoleLang();
  const w = WORDS[lang];
  // The admin console (Uzbek) draws lc-up's list: strips, the empty list as its head and one red row. The builder's
  // question bank draws this same frame in English and keeps its look.
  const admin = lang === "uz";
  const { params, queryString, hrefFor, update } = useChangeListParams(filterKeys);
  const rows = data?.results;
  const filters = data?.filters ?? [];
  const active = params.filters;
  const ordering = params.o || data?.ordering || "";
  const hasActions = Boolean(actions && actions.length > 0);

  // ── Selection: per page, as in Django. A new search, filter, sort or page starts empty. ──
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [selectionFor, setSelectionFor] = useState(queryString);
  if (selectionFor !== queryString) {
    setSelectionFor(queryString);
    setSelected(new Set());
  }
  // Only rows on the page count, so a row that left the list (deleted, refiltered) cannot be acted on.
  const selectedIds = (rows ?? []).filter((r) => selected.has(r.id)).map((r) => r.id);
  const allSelected = Boolean(rows && rows.length > 0 && selectedIds.length === rows.length);
  const someSelected = selectedIds.length > 0 && !allSelected;

  const toggleOne = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set((rows ?? []).map((r) => r.id)));

  // ── Bulk actions ──
  const [running, setRunning] = useState(false);
  const runAction = async (action: ChangeListAction) => {
    if (selectedIds.length === 0) return;
    setRunning(true);
    try {
      const done = await action.run(selectedIds);
      if (done === true) setSelected(new Set());
    } finally {
      setRunning(false);
    }
  };

  // ── Filters sheet (below 1600 px, where the column does not fit) ──
  const [sheetOpen, setSheetOpen] = useState(false);
  // The board's further filters, folded behind "Filtrlar" until asked for (open from the start while one is set).
  const [moreOpen, setMoreOpen] = useState(() => Boolean(board?.moreActive));
  const moreId = useId();

  // ── The bulk bar sinks out after the last tick is cleared, still saying how many it held ──
  const barOpen = hasActions && selectedIds.length > 0;
  const bar = usePresence(barOpen, 120);
  const [barCount, setBarCount] = useState(0);
  if (selectedIds.length > 0 && selectedIds.length !== barCount) setBarCount(selectedIds.length);

  // ── "You are here": the row you open is noted; coming back to this list, it glows once ──
  const [flashId] = useState(() => peekFlash(pathname));
  const [flashLive, setFlashLive] = useState(true);
  const rowsShown = rows?.length ?? 0;
  useEffect(() => {
    if (!flashId || !rowsShown) return;
    clearFlash();
    [...document.querySelectorAll<HTMLElement>("[data-row-id]")].find((el) => el.dataset.rowId === flashId)?.scrollIntoView?.({ block: "nearest" });
    const t = window.setTimeout(() => setFlashLive(false), 1600);
    return () => window.clearTimeout(t);
  }, [flashId, rowsShown]);

  const go = (patch: ChangeListPatch, keepPage = false) => update(patch, keepPage);
  const numbered = Boolean(board?.numbered);
  const colSpan = columns.length + (hasActions ? 1 : 0) + (numbered ? 1 : 0);
  const count = data?.count ?? 0;
  const page = data?.page ?? params.page;
  const pages = data?.pages ?? 1;
  const pageSize = data?.page_size || params.pageSize;
  /** The "#" of the page's first row: lc-up numbers down the whole list, not each page. */
  const firstNumber = (page - 1) * pageSize + 1;
  const countText = w.count(count, noun);

  // The filters in force, as chips; "Clear all" clears exactly these.
  const chips =
    filterChips ??
    filters.flatMap((f) => {
      const value = active[f.key];
      if (!value) return [];
      const option = f.options.find((o) => o.value === value);
      return [{ key: f.key, label: `${f.label}: ${option?.label ?? value}` }];
    });
  const clearChips: ChangeListPatch = Object.fromEntries(chips.map((c) => [c.key, null]));
  // Clearing filters is exactly reversible, so it runs at once and offers Undo (Overlays board).
  const clearAll = () => {
    const before: ChangeListPatch = Object.fromEntries(chips.map((c) => [c.key, active[c.key] ?? null]));
    const n = chips.length;
    go(clearChips);
    toast.show({ icon: "filter", message: w.cleared(n), undo: () => go(before) });
  };
  const quick = filters[0] && filters[0].options.length <= QUICK_MAX ? filters[0] : null;
  const narrowed = Boolean(params.q) || chips.length > 0;

  const filterColumn = (onPicked?: () => void, trailing?: ReactNode) => (
    <FilterColumn
      filters={filters}
      active={active}
      hrefFor={hrefFor}
      trailing={trailing}
      words={w}
      onPick={(patch) => {
        go(patch);
        onPicked?.();
      }}
    />
  );

  const table = (
    <table
      className={cn(
        // `ms-strips`: lc-up's row strips in the admin console (globals.css); nothing outside it reads the class.
        "ms-strips w-full text-(length:--ms-fs-row)",
        board ? board.minWidthClass : "border-separate border-spacing-0",
      )}
    >
      <thead>
        <tr>
          {hasActions ? (
            <th scope="col" className={cn(board ? "" : "sticky top-0 z-10", "w-px border-b border-ms-border bg-ms-card pl-5 pr-1 text-left")}>
              <Checkbox
                label={w.selectAll}
                checked={allSelected}
                indeterminate={someSelected}
                onChange={toggleAll}
                disabled={!rows || rows.length === 0}
              />
            </th>
          ) : null}
          {numbered ? (
            <th scope="col" className="w-px whitespace-nowrap px-3 text-left text-[13px] tabular-nums">
              #
            </th>
          ) : null}
          {columns.map((col, i) => {
            const keys = sortKeysOf(col);
            const dir = keys ? (ordering === keys.asc ? "asc" : ordering === keys.desc ? "desc" : null) : null;
            return (
              <th
                key={col.key}
                scope="col"
                aria-sort={keys ? (dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none") : undefined}
                className={cn(
                  board ? "" : "sticky top-0 z-10",
                  "h-11 whitespace-nowrap border-b border-ms-border bg-ms-card px-3 text-left text-[13px] font-medium text-ms-fg-3",
                  i === 0 && !hasActions && "pl-5",
                  i === columns.length - 1 && "pr-5",
                  col.className,
                )}
              >
                {keys ? (
                  <button
                    type="button"
                    data-dir={dir ?? undefined}
                    onClick={() => go({ o: nextOrdering(keys, ordering) })}
                    className={cn("ms-transition inline-flex items-center gap-1 rounded-[6px] hover:text-ms-fg", dir && "text-ms-fg")}
                  >
                    {col.label}
                    <Icon
                      name={dir ? "up" : "sort"}
                      size="sm"
                      className={cn("ms-transition size-3.5", dir === "desc" && "rotate-180", !dir && "opacity-50")}
                    />
                  </button>
                ) : col.hideLabel ? (
                  <span className="sr-only">{col.label}</span>
                ) : (
                  col.label
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {loading && !rows ? (
          Array.from({ length: 8 }, (_, i) => (
            <tr key={i} data-skeleton>
              {Array.from({ length: colSpan }, (_, j) => (
                <td key={j} className={cn("h-(--ms-h-row) border-b border-ms-line px-3", j === 0 && "pl-5")}>
                  <div className="animate-ms-shimmer h-3 rounded-[6px]" style={{ width: j === 0 && hasActions ? 20 : `${[70, 55, 80, 45, 60][(i + j) % 5]}%` }} />
                </td>
              ))}
            </tr>
          ))
        ) : (!rows || rows.length === 0) && admin ? (
          <EmptyRow
            colSpan={colSpan}
            title={w.noneMatch(noun)}
            detail={board ? board.emptyDetail : narrowed ? w.tryAnother : undefined}
            action={
              board?.narrowed || chips.length ? (
                <Button size="sm" variant="ghost" onClick={board ? board.onClear : clearAll}>
                  {w.clearFilters}
                </Button>
              ) : undefined
            }
          />
        ) : !rows || rows.length === 0 ? (
          <tr>
            <td colSpan={colSpan}>
              <EmptyState
                title={w.noneMatch(noun)}
                art={narrowed ? "magnifier" : undefined}
                detail={narrowed ? w.tryAnother : undefined}
                action={
                  chips.length ? (
                    <Button size="sm" onClick={clearAll}>
                      {w.clearFilters}
                    </Button>
                  ) : undefined
                }
              />
            </td>
          </tr>
        ) : (
          rows.map((row, index) => {
            const group = groupBy?.(row);
            const newGroup = group !== undefined && (index === 0 || groupBy?.(rows[index - 1]) !== group);
            const isSelected = selected.has(row.id);
            const href = rowHref?.(row);
            const openRow = href
              ? (e: MouseEvent<HTMLTableRowElement>) => {
                  // A held modifier asks for a new tab: that is the first cell's link,
                  // never a navigation in place that throws the list away.
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  markReturn(pathname, row.id);
                  router.push(href);
                }
              : onRowClick
                ? () => onRowClick(row)
                : undefined;
            const cell = cn(
              "h-(--ms-h-row) border-b border-ms-line px-3 py-1.5 align-middle text-ms-fg",
              isSelected ? "bg-ms-primary-soft" : "group-hover/row:bg-ms-surface",
              flashLive && flashId === String(row.id) && "animate-ms-flash",
            );
            return (
              <Fragment key={row.id}>
                {newGroup ? (
                  <tr>
                    <td
                      colSpan={colSpan}
                      data-group-header
                      className="sticky top-11 z-[1] border-b border-ms-border bg-ms-surface px-5 py-1.5 text-[13px] font-semibold text-ms-fg-2"
                    >
                      {groupLabel ? groupLabel(group!) : group}
                    </td>
                  </tr>
                ) : null}
                <tr
                  data-row-id={row.id}
                  onClick={openRow}
                  className={cn("group/row animate-ms-fade-in [&:last-child>td]:border-b-0", openRow && "cursor-pointer")}
                  style={{ animationDelay: `${Math.min(index, 12) * 18}ms` }}
                >
                  {hasActions ? (
                    <td className={cn(cell, "w-px pl-5 pr-1")} onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        label={w.selectRow(String(rowLabel ? rowLabel(row) : row.id))}
                        checked={isSelected}
                        onChange={() => toggleOne(row.id)}
                      />
                    </td>
                  ) : null}
                  {numbered ? (
                    <td data-row-number className={cn(cell, "w-px whitespace-nowrap tabular-nums text-ms-fg-3")}>
                      {firstNumber + index}
                    </td>
                  ) : null}
                  {columns.map((col, i) => (
                    <td
                      key={col.key}
                      data-verdict={col.verdict?.(row)}
                      onClick={col.interactive ? (e) => e.stopPropagation() : undefined}
                      className={cn(
                        cell,
                        "whitespace-nowrap",
                        i === 0 && !hasActions && "pl-5",
                        i === columns.length - 1 && "pr-5",
                        col.className,
                      )}
                    >
                      {/* The first column opens the row, as Django links it to the change form —
                          and gives the keyboard a way in, which a clickable <tr> does not.
                          With `rowHref` it is a real link: cmd-click and middle-click open
                          a new tab, and its click stops here so the row does not navigate
                          a second time. */}
                      {i === 0 && href && col.renderLinked ? (
                        col.renderLinked(row, (children) => (
                          <Link
                            href={href}
                            prefetch={false}
                            onClick={(e) => {
                              e.stopPropagation();
                              markReturn(pathname, row.id);
                            }}
                            data-name-link={personLinks || undefined}
                            className="rounded-[6px] font-semibold text-ms-fg hover:text-ms-primary-text hover:underline"
                          >
                            {children}
                          </Link>
                        ))
                      ) : i === 0 && href ? (
                        <Link
                          href={href}
                          // A page of 50–100 rows would otherwise prefetch every change form on view.
                          prefetch={false}
                          onClick={(e) => {
                            e.stopPropagation();
                            markReturn(pathname, row.id);
                          }}
                          data-name-link={personLinks || undefined}
                          className="block max-w-full truncate rounded-[6px] text-left font-semibold text-ms-fg hover:text-ms-primary-text hover:underline"
                        >
                          {col.render(row)}
                        </Link>
                      ) : i === 0 && onRowClick ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRowClick(row);
                          }}
                          className="block max-w-full truncate rounded-[6px] text-left font-semibold text-ms-fg hover:text-ms-primary-text hover:underline"
                        >
                          {col.render(row)}
                        </button>
                      ) : (
                        col.render(row)
                      )}
                    </td>
                  ))}
                </tr>
              </Fragment>
            );
          })
        )}
      </tbody>
    </table>
  );

  const bulkBar = bar.mounted ? (
    <div className="pointer-events-none sticky bottom-4 z-30 mt-3 flex justify-center px-4">
      <BulkBar count={selectedIds.length || barCount} closing={bar.closing} onClear={() => setSelected(new Set())}>
        {actions!.map((a) => (
          <button
            key={a.key}
            type="button"
            aria-label={a.label}
            title={a.label}
            disabled={running}
            onClick={() => void runAction(a)}
            className={bulkButtonClass}
          >
            {a.icon ? <Icon name={a.icon} size="sm" /> : null}
            {a.short ?? a.label}
          </button>
        ))}
      </BulkBar>
    </div>
  ) : null;

  if (board) {
    // The admin console keeps the table on an empty list (its head and one red row); the empty card is the builder's.
    const empty = !admin && !loading && !error && Boolean(rows) && rows!.length === 0;
    const from = count === 0 ? 0 : firstNumber;
    const to = Math.min(count, page * pageSize);
    const fmt = w.number;
    const pageLink = (p: number, content: ReactNode, label: string) => (
      <a
        key={label}
        href={hrefFor({ p }, true)}
        aria-label={label}
        onClick={(e) => follow(e, () => go({ p }, true))}
        className={buttonClass({ variant: "ghost", size: "sm", square: true, className: "tabular-nums" })}
      >
        {content}
      </a>
    );
    const step = (p: number, icon: "left" | "right", label: string) =>
      p >= 1 && p <= pages ? (
        pageLink(p, <Icon name={icon} size="sm" />, label)
      ) : (
        <button key={label} type="button" disabled aria-label={label} className={buttonClass({ variant: "ghost", size: "sm", square: true })}>
          <Icon name={icon} size="sm" />
        </button>
      );
    return (
      <div className="flex min-w-0 flex-col gap-4">
        {/* ── title, how many, rows per page, the page's own buttons ── */}
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-ms-title text-ms-fg">{title}</h1>
          {data ? (
            <span
              data-list-count
              title={countText}
              className="inline-flex h-7 items-center rounded-ms-badge bg-ms-surface-2 px-2.5 text-[14px] font-semibold tabular-nums text-ms-fg-2"
            >
              <RollNumber value={w.number(count)} />
            </span>
          ) : null}
          {headerAction ? <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">{headerAction}</div> : null}
        </header>

        {board.chips ? <div className="flex min-w-0 flex-wrap items-center gap-2">{board.chips}</div> : null}

        {board.filters ? (
          <div
            role="group"
            aria-label={w.filters}
            // lc-up's filter card: one row of fields (36 px) with "Filtrlar" after them, which opens the list's other
            // filters in a second row; "Tozalash" ends the row.
            className="flex min-w-0 flex-col gap-2 rounded-ms-card border border-ms-border bg-ms-card p-4 [--ms-h-ctl:36px]"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2 [&>*:not([data-filter-button])]:min-w-[150px] [&>*:not([data-filter-button])]:flex-[1_1_150px]">
              {board.filters}
              {board.moreFilters ? (
                <Button
                  data-filter-button
                  icon="sliders"
                  aria-expanded={moreOpen}
                  aria-controls={moreId}
                  onClick={() => setMoreOpen((v) => !v)}
                  className="shrink-0"
                >
                  {`${w.filters}${board.moreActive ? ` (${board.moreActive})` : ""}`}
                </Button>
              ) : null}
              <Button data-filter-button variant="ghost" onClick={board.onClear} disabled={!board.narrowed} className="shrink-0">
                {w.clearFilters}
              </Button>
            </div>
            {board.moreFilters ? (
              <div
                id={moreId}
                data-more-filters
                hidden={!moreOpen}
                className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,180px),1fr))] items-center gap-2 border-t border-ms-border pt-3"
              >
                {board.moreFilters}
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-ms-card border border-ms-critical-line bg-ms-critical-soft px-4 py-3 text-[14px] text-ms-critical-fg"
          >
            <Icon name="alert" className="shrink-0" />
            <p className="min-w-0 flex-1">
              <b className="font-semibold">{board.errorTitle}</b> {w.serverSilent}
            </p>
            <Button size="sm" icon="refresh" onClick={onRetry}>
              {w.retry}
            </Button>
          </div>
        ) : empty ? (
          <div className="rounded-ms-card border border-ms-border bg-ms-card">
            <EmptyState
              title={board.emptyTitle}
              art={board.narrowed ? "magnifier" : undefined}
              detail={board.emptyDetail}
              action={
                board.narrowed ? (
                  <Button size="sm" onClick={board.onClear}>
                    {w.clearFilters}
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <section className="ms-list-frame min-w-0 rounded-ms-card border border-ms-border bg-ms-card">
            <BoardScroll fetching={fetching} busy={loading || fetching}>
              {table}
            </BoardScroll>
            {data ? (
              <nav aria-label={w.pagination} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ms-border px-4 py-3 text-[14px]">
                <span className="tabular-nums text-ms-fg-2">{count > 0 ? w.range(fmt(from), fmt(to), count, noun) : w.count(0, noun)}</span>
                {/* "20 tadan" at the foot beside the pages, where lc-up has it. */}
                <label className="inline-flex items-center gap-2 text-[14px] text-ms-fg-2">
                  <span className="sr-only">Sahifadagi qatorlar</span>
                  <select
                    value={pageSize}
                    onChange={(e) => go({ ps: Number(e.target.value) })}
                    className="ms-transition h-8 rounded-ms-ctl border border-ms-border-input bg-ms-card pl-2.5 pr-1 text-[14px] tabular-nums text-ms-fg focus-visible:border-ms-primary"
                  >
                    {PAGE_SIZES.map((n) => (
                      <option key={n} value={n}>
                        {n} {w.perPage}
                      </option>
                    ))}
                  </select>
                </label>
                {pages > 1 ? (
                  <div className="ml-auto flex flex-wrap items-center gap-1">
                    {step(page - 1, "left", w.previous)}
                    {pageWindow(page, pages).map((n, i) =>
                      n === "…" ? (
                        <span key={`gap-${i}`} aria-hidden="true" className="px-1 text-ms-fg-3">
                          …
                        </span>
                      ) : n === page ? (
                        <span
                          key={n}
                          aria-current="page"
                          className={buttonClass({ variant: "subtle", size: "sm", square: true, className: "tabular-nums" })}
                        >
                          {n}
                        </span>
                      ) : (
                        pageLink(n, n, w.page(n))
                      ),
                    )}
                    {step(page + 1, "right", w.next)}
                  </div>
                ) : null}
              </nav>
            ) : null}
          </section>
        )}

        {bulkBar}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <section className="ms-list-frame animate-ms-card-in overflow-hidden rounded-ms-card bg-ms-card shadow-ms-1">
        {/* ── toolbar ── */}
        {/* In the admin console the frame is the page (lc-up): its title and chips line up with the row strips. */}
        <header className={cn("flex flex-wrap items-center gap-3 border-b border-ms-border py-4", admin ? "px-0" : "px-5")}>
          <h1 className="text-ms-title text-ms-fg">
            {title}
            {data ? (
              <>
                {" "}
                <RollNumber value={w.number(count)} className="font-medium text-ms-fg-3" />
              </>
            ) : null}
          </h1>
          <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
            <SearchField
              value={params.q}
              placeholder={searchPlaceholder ?? w.search(noun)}
              onSearch={(q) => go({ q })}
              className="sm:w-[340px]"
            />
            {filters.length > 0 ? (
              <Button icon="sliders" onClick={() => setSheetOpen(true)} aria-expanded={sheetOpen} className="min-[1600px]:hidden">
                {w.filters}
                {chips.length ? ` (${chips.length})` : ""}
              </Button>
            ) : null}
            {headerAction}
          </div>
        </header>

        {/* ── chip bar: quick filters, the filters in force, how many ── */}
        {quick || chips.length || data ? (
          <div className={cn("flex flex-wrap items-center gap-2 border-b border-ms-border py-3", admin ? "px-0" : "px-5")}>
            {quick ? (
              <div role="group" aria-label={w.quick(quick.label)} className="flex flex-wrap items-center gap-2">
                {[{ value: null as string | null, label: w.all, count: undefined as number | undefined }, ...quick.options].map((item) => {
                  const on = item.value === (active[quick.key] ?? null);
                  const patch = { [quick.key]: item.value };
                  return (
                    <a
                      key={item.value ?? "__all"}
                      href={hrefFor(patch)}
                      aria-current={on ? "true" : undefined}
                      onClick={(e) => follow(e, () => go(patch))}
                      className={chipClass(on, item.count === 0)}
                    >
                      {item.label}
                      {item.count !== undefined ? <ChipCount n={item.count} on={on} /> : null}
                    </a>
                  );
                })}
              </div>
            ) : null}
            {chips.length ? (
              <>
                {quick ? <span aria-hidden="true" className="mx-1.5 h-6 w-px bg-ms-border-strong" /> : null}
                {chips.map((c) => (
                  <FilterChip key={c.key} label={c.label} onRemove={() => go({ [c.key]: null })} />
                ))}
                <Button variant="ghost" size="sm" onClick={clearAll}>
                  {w.clearAll}
                </Button>
              </>
            ) : null}
            {data ? <span className="ml-auto text-[14px] tabular-nums text-ms-fg-2">{countText}</span> : null}
          </div>
        ) : null}

        {/* The filter column needs 264 px beside a seven-column table: from 1600 px wide. Narrower,
            the same filters open in a side sheet, and the chip bar keeps the quick ones in view. */}
        <div className={cn("grid", filters.length > 0 && "min-[1600px]:grid-cols-[264px_minmax(0,1fr)]")}>
          {filters.length > 0 ? (
            <aside aria-label={w.filters} className="relative hidden min-h-[28rem] border-r border-ms-border bg-ms-surface min-[1600px]:block">
              {/* Scrolls within the table's height rather than stretching the card past it. */}
              <div className="absolute inset-0 overflow-y-auto px-4 pb-5 pt-1">{filterColumn()}</div>
            </aside>
          ) : null}

          <div className="min-w-0">
            {error ? (
              <div className="p-5">
                <ErrorState what={w.errorWhat(noun)} onRetry={onRetry} />
              </div>
            ) : (
              <div
                className={cn(
                  // Its own scroll pane from md up, so the header row can stick while the rows scroll
                  // (a sticky header cannot stick to the page through a horizontal-scroll wrapper).
                  "overflow-x-auto transition-opacity md:max-h-[calc(100dvh-17rem)] md:overflow-y-auto",
                  fetching && "opacity-60",
                  mobileCard && "hidden sm:block",
                )}
                aria-busy={loading || fetching || undefined}
              >
                {table}
              </div>
            )}

            {mobileCard && !error && (!rows || rows.length === 0) ? (
              <p data-mobile-state className="px-5 py-8 text-center text-[15px] text-ms-fg-2 sm:hidden">
                {loading && !rows ? w.loading : `${w.noneMatch(noun)}.`}
              </p>
            ) : null}
            {mobileCard && rows && rows.length > 0 && !error ? (
              <ul className={cn("divide-y divide-ms-line sm:hidden", fetching && "opacity-60")}>
                {rows.map((row, index) => {
                  const group = groupBy?.(row);
                  const newGroup = group !== undefined && (index === 0 || groupBy?.(rows[index - 1]) !== group);
                  return (
                    <Fragment key={row.id}>
                      {newGroup ? (
                        <li className="sticky top-0 z-[1] bg-ms-surface px-5 py-1.5 text-[13px] font-semibold text-ms-fg-2">
                          {groupLabel ? groupLabel(group!) : group}
                        </li>
                      ) : null}
                      <li data-mobile-card>
                        {onRowClick ? (
                          <button type="button" onClick={() => onRowClick(row)} className="ms-transition block w-full px-5 py-3 text-left hover:bg-ms-surface">
                            {mobileCard(row)}
                          </button>
                        ) : (
                          <div className="px-5 py-3">{mobileCard(row)}</div>
                        )}
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
            ) : null}

            {data && !error ? (
              <div className={cn(!admin && "border-t border-ms-border")}>
                <Pagination
                  page={page}
                  pages={pages}
                  count={count}
                  // The size the server applied, so "1–25 of 219" counts the rows actually shown.
                  pageSize={data.page_size || params.pageSize}
                  pageSizes={PAGE_SIZES}
                  noun={noun}
                  hrefFor={(p) => hrefFor({ p }, true)}
                  onPage={(p) => go({ p }, true)}
                  onPageSize={(ps) => go({ ps })}
                />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* ── bulk bar: floats at the bottom of the screen while rows are ticked ── */}
      {bulkBar}

      {/* ── filters as a side sheet below 1600 px (in a portal: a transformed ancestor would trap `fixed`) ── */}
      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={w.filters} className="min-[1600px]:hidden">
        {filterColumn(() => setSheetOpen(false))}
      </Sheet>
    </div>
  );
}

// ─── Board table frame ───────────────────────────────────────────────────────

/**
 * The board's table frame. It scrolls sideways only while the table is wider than its card (a phone): a card that
 * always scrolls would clip every row's ⋮ menu, which opens below its button inside the card.
 */
function BoardScroll({ children, fetching, busy }: { children: ReactNode; fetching: boolean; busy: boolean }) {
  const frame = useRef<HTMLDivElement | null>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const inner = el.firstElementChild as HTMLElement | null;
      setScrolls(Boolean(inner) && inner!.scrollWidth > el.clientWidth + 1);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={frame}
      data-scrolls={scrolls || undefined}
      aria-busy={busy || undefined}
      // `relative`: an absolutely placed child (a checkbox's hidden input, a header named for screen readers only)
      // must be clipped here, not stretch the page sideways from an ancestor's corner.
      className={cn("relative transition-opacity", scrolls ? "overflow-x-auto" : "overflow-visible", fetching && "opacity-60")}
    >
      {children}
    </div>
  );
}

// ─── Filter column ───────────────────────────────────────────────────────────

/** A long group shows its first choices and "Show N more" (the chosen one always shows). */
const GROUP_SHOWN = 6;

function FilterColumn({
  filters,
  active,
  hrefFor,
  onPick,
  trailing,
  words: w,
}: {
  filters: ChangeListFilter[];
  active: Record<string, string>;
  hrefFor: (patch: ChangeListPatch) => string;
  onPick: (patch: ChangeListPatch) => void;
  /** The sheet's heading and close button. */
  trailing?: ReactNode;
  words: Words;
}) {
  return (
    <div className="text-[14px]">
      {trailing ? (
        <div className="flex items-center justify-between border-b border-ms-border px-2 pb-3">
          <h2 className="text-[17px] font-semibold text-ms-fg">{w.filters}</h2>
          {trailing}
        </div>
      ) : null}
      {filters.map((f) => (
        <FilterGroup key={f.key} filter={f} current={active[f.key] ?? null} hrefFor={hrefFor} onPick={onPick} words={w} />
      ))}
    </div>
  );
}

function FilterGroup({
  filter: f,
  current,
  hrefFor,
  onPick,
  words: w,
}: {
  filter: ChangeListFilter;
  current: string | null;
  hrefFor: (patch: ChangeListPatch) => string;
  onPick: (patch: ChangeListPatch) => void;
  words: Words;
}) {
  const [open, setOpen] = useState(false);
  const items: Array<{ value: string | null; label: string; count?: number }> = [{ value: null, label: w.all }, ...f.options];
  const shown = open || items.length <= GROUP_SHOWN + 1 ? items : items.filter((it, i) => i < GROUP_SHOWN || it.value === current);
  const hidden = items.length - shown.length;

  return (
    <section className="border-b border-ms-border py-3.5 last:border-b-0">
      <h3 className="px-2 pb-1.5 text-[14px] font-semibold text-ms-fg">{f.label}</h3>
      <ul className="flex flex-col gap-px">
        {shown.map((item) => {
          const on = item.value === current;
          const zero = item.count === 0;
          const patch = { [f.key]: item.value };
          return (
            <li key={item.value ?? "__all"}>
              <a
                href={hrefFor(patch)}
                aria-current={on ? "true" : undefined}
                onClick={(e) => follow(e, () => onPick(patch))}
                className={cn(
                  "ms-transition flex min-h-9 items-center gap-2.5 rounded-[8px] px-2",
                  on
                    ? "bg-ms-primary-soft font-semibold text-ms-primary-text"
                    : zero
                      ? "text-ms-fg-disabled hover:bg-ms-surface-2"
                      : "text-ms-fg-2 hover:bg-ms-surface-2 hover:text-ms-fg",
                )}
              >
                {on ? <Icon name="check" size="sm" className="shrink-0" /> : null}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.count !== undefined ? (
                  <span className={cn("shrink-0 text-[13px] font-medium tabular-nums", on ? "text-ms-primary-text" : zero ? "text-ms-fg-disabled" : "text-ms-fg-3")}>
                    {w.number(item.count)}
                  </span>
                ) : null}
              </a>
            </li>
          );
        })}
      </ul>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ms-press mt-px flex min-h-9 w-full items-center rounded-[8px] px-2 text-left font-semibold text-ms-primary-text hover:bg-ms-surface-2"
        >
          {w.showMore(hidden)}
        </button>
      ) : null}
    </section>
  );
}

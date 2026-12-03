"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Eye, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  ChipCount,
  DateField,
  ErrorState,
  FilterRow,
  LoadingState,
  Pagination,
  Select,
  TextInput,
  buttonClass,
  chipClass,
  uzNumber,
} from "@/features/console/ui";
import { formatPhone } from "@/features/ops/people/format";
import { monthBounds } from "@/features/finance/salaries/moliyaKit";
import { useReportOptions, type GroupRef, type ReportFilters } from "../api/students";

/**
 * What the student reports share (lc-up's report anatomy, part 4 RULES): the title and its one-line note, one filter
 * row (period, group, teacher, course, "Tozalash"), the chip row over a table with "Jami", the student's name as a
 * link to their page, the group with its teacher under it, and the AMALLAR "Batafsil".
 */

export type ScopeState = { from: string; to: string; group: string; teacher: string; course: string };

/** The filter row's state: this month by default (lc-up opens every report on it), or the bounds given. */
export function useScopeFilters(initial?: { from: string; to: string }) {
  const [bounds] = useState(() => initial ?? monthBounds());
  const blank: ScopeState = { ...bounds, group: "", teacher: "", course: "" };
  const [state, setState] = useState<ScopeState>(blank);
  const set = (part: Partial<ScopeState>) => setState((s) => ({ ...s, ...part }));
  const filtered =
    state.from !== bounds.from || state.to !== bounds.to || Boolean(state.group || state.teacher || state.course);
  return { state, set, clear: () => setState(blank), filtered, bounds };
}

/** The request's filters, period left out where a report has none. */
export function requestOf(s: ScopeState, period = true): ReportFilters {
  return period
    ? { from: s.from, to: s.to, group: s.group, teacher: s.teacher, course: s.course }
    : { group: s.group, teacher: s.teacher, course: s.course };
}

/** "YYYY-MM" of a day: the month a report's follow-ups belong to. */
export const monthOf = (iso: string) => iso.slice(0, 7);

/** lc-up's filter row for a student report: Dan, Gacha (when it has a period), Guruh, O'qituvchi, Kurs, then the
 * report's own fields, then Tozalash. */
export function ScopeFilters({
  label,
  scope,
  period = true,
  extraActive = false,
  onClearExtra,
  children,
}: {
  label: string;
  scope: ReturnType<typeof useScopeFilters>;
  period?: boolean;
  /** Whether one of the report's own fields (`children`) is set; Tozalash then clears it too. */
  extraActive?: boolean;
  onClearExtra?: () => void;
  children?: ReactNode;
}) {
  const options = useReportOptions();
  const { state, set, clear, filtered } = scope;
  const groups = (options.data?.groups ?? []).filter(
    (g) => (!state.teacher || String(g.teacher_id) === state.teacher) && (!state.course || g.course === state.course),
  );
  return (
    <FilterRow
      label={label}
      onClear={() => {
        clear();
        onClearExtra?.();
      }}
      canClear={filtered || extraActive}
      shown={7}
    >
      {period ? <DateField aria-label="Sanadan boshlab" placeholder="Sanadan boshlab" value={state.from} max={state.to} onChange={(from) => set({ from })} /> : null}
      {period ? <DateField aria-label="Sanagacha" placeholder="Sanagacha" value={state.to} min={state.from} onChange={(to) => set({ to })} /> : null}
      <Select<string>
        aria-label="Guruhlar"
        placeholder="Guruhni tanlang"
        value={state.group || null}
        onChange={(group) => set({ group })}
        options={groups.map((g) => ({ value: String(g.id), label: g.name }))}
      />
      <Select<string>
        aria-label="Ustoz bo'yicha"
        placeholder="Ustoz bo'yicha"
        value={state.teacher || null}
        onChange={(teacher) => set({ teacher, group: "" })}
        options={(options.data?.teachers ?? []).map((t) => ({ value: String(t.id), label: t.name }))}
      />
      <Select<string>
        aria-label="Kurs bo'yicha"
        placeholder="Kurs bo'yicha"
        value={state.course || null}
        onChange={(course) => set({ course, group: "" })}
        options={(options.data?.courses ?? []).map((c) => ({ value: c.key, label: c.label }))}
      />
      {children}
    </FilterRow>
  );
}

export function ReportTitle({ title, note, children }: { title: string; note: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h1 className="text-ms-title text-ms-fg">{title}</h1>
        <p className="text-[14px] text-ms-fg-3">{note}</p>
      </div>
      <span className="flex-1" />
      {children}
    </header>
  );
}

/** lc-up's number cards: one row, equal widths. */
export function Cards({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 [&>*]:min-w-0">
      {children}
    </section>
  );
}

/** A report's body while it loads or when it failed; null when the data is there. */
export function Pending({ q, what }: { q: { isLoading: boolean; error: unknown; data: unknown; refetch: () => unknown }; what: string }) {
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState what={what} onRetry={() => void q.refetch()} />;
  return null;
}

/** The chips over a table (lc-up's "Hammasi", "Past ball", "Bog'lanilmagan"…), a name search, and "Jami". */
export function ChipBar<T extends string>({
  chips,
  value,
  onChange,
  search,
  onSearch,
  searchLabel = "Ism yoki telefon…",
  total,
}: {
  chips: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  search?: string;
  onSearch?: (q: string) => void;
  searchLabel?: string;
  total: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-ms-border px-4 py-3">
      {onSearch ? (
        <TextInput
          aria-label="Qidirish"
          type="search"
          placeholder={searchLabel}
          value={search ?? ""}
          onChange={(e) => onSearch(e.target.value)}
          prefix={<Search aria-hidden size={15} className="text-ms-fg-3" />}
          shellClassName="w-full max-w-[17rem]"
        />
      ) : null}
      <div role="group" aria-label="Saralash" className="flex min-w-0 flex-wrap gap-2">
        {chips.map((c) => (
          <button key={c.id} type="button" aria-pressed={value === c.id} onClick={() => onChange(c.id)} className={chipClass(value === c.id, c.count === 0)}>
            {c.label}
            {c.count !== undefined ? <ChipCount n={c.count} on={value === c.id} /> : null}
          </button>
        ))}
      </div>
      <p className="ml-auto text-[14px] text-ms-fg-2" aria-live="polite">
        {total}
      </p>
    </div>
  );
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Whether a row's name or phone holds the search. */
export function matches(row: { name: string; phone?: string }, q: string): boolean {
  const text = q.trim().toLowerCase();
  if (!text) return true;
  if (row.name.toLowerCase().includes(text)) return true;
  const d = digits(text);
  return Boolean(d) && digits(row.phone ?? "").includes(d);
}

export const studentHref = (id: number) => `/ops/students/${id}`;

/** O'QUVCHI: the name, a link to the student's page, and the phone under it. */
export function StudentName({ id, name, phone }: { id: number | null; name: string; phone?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      {id !== null ? (
        <Link href={studentHref(id)} prefetch={false} data-name-link className="font-medium text-ms-primary-text hover:underline">
          {name}
        </Link>
      ) : (
        <span className="font-medium">{name}</span>
      )}
      {phone ? <span className="text-[13px] tabular-nums text-ms-fg-3">{formatPhone(phone)}</span> : null}
    </span>
  );
}

/** GURUH / USTOZ: the group in ink, its teacher under it in grey (lc-up's two lines). */
export function GroupCell({ group }: { group: GroupRef | null | undefined }) {
  if (!group) return <span className="text-ms-fg-3">—</span>;
  return (
    <span className="flex min-w-0 flex-col">
      <span className="max-w-[18rem] truncate font-medium" title={group.name}>
        {group.name}
      </span>
      {group.teacher ? <span className="text-[13px] text-ms-fg-3">{group.teacher}</span> : null}
    </span>
  );
}

/** A student's several groups, each on its own two lines. */
export function GroupsCell({ groups }: { groups: GroupRef[] }) {
  if (!groups.length) return <span className="text-ms-fg-3">Guruhsiz</span>;
  return (
    <span className="flex flex-col gap-1">
      {groups.map((g) => (
        <GroupCell key={g.id ?? g.name} group={g} />
      ))}
    </span>
  );
}

/** AMALLAR: lc-up's "Batafsil", to the student's page. */
export function DetailLink({ id, name }: { id: number | null; name: string }) {
  if (id === null) return null;
  return (
    <Link
      href={studentHref(id)}
      prefetch={false}
      aria-label={`Batafsil: ${name}`}
      className={buttonClass({ variant: "secondary", size: "sm", className: "gap-1.5 border-ms-primary text-ms-primary-text" })}
    >
      <Eye aria-hidden size={15} />
      Batafsil
    </Link>
  );
}

/** lc-up's grade chip: the mark (5…2) in its colour, the percentage after it. */
export function MarkChip({ mark, percent, title }: { mark: number; percent?: number | null; title?: string }) {
  const tone =
    mark >= 5
      ? "border-ms-positive-line bg-ms-positive-soft text-ms-positive-fg"
      : mark === 4
        ? "border-ms-info-line bg-ms-info-soft text-ms-info-fg"
        : mark === 3
          ? "border-ms-attention-line bg-ms-attention-soft text-ms-attention-fg"
          : "border-ms-critical-line bg-ms-critical-soft text-ms-critical-fg";
  return (
    <span title={title} data-mark={mark} className={cn("inline-flex h-6 items-center gap-1 rounded-ms-badge border px-1.5 text-[12.5px] font-semibold tabular-nums", tone)}>
      {mark}
      {percent !== undefined && percent !== null ? <span className="font-normal opacity-80">· {percent}%</span> : null}
    </span>
  );
}

/** "12-dekabr 14:05" from an ISO moment, in the viewer's clock. */
export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "03.12.2026" from "2026-12-03". */
export function dayText(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}.${m}.${y}` : "—";
}

/** A number with at most one decimal, as the server rounds it: 82.8, 3.6, 1,100. */
export const dec = (v: number) => (Number.isInteger(v) ? uzNumber(v) : (Math.round(v * 10) / 10).toFixed(1));

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${dec(v)}%`);

/** A client-side page of rows (lc-up's lists page by 50). */
export function usePaged<T>(rows: readonly T[], size = 50) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(page, pages);
  const shown = useMemo(() => rows.slice((at - 1) * size, at * size), [rows, at, size]);
  return { page: at, pages, shown, setPage, offset: (at - 1) * size, size };
}

/** The page row under a table, when there is more than one page. */
export function Pager({ paged, count, noun = "o'quvchi" }: { paged: ReturnType<typeof usePaged>; count: number; noun?: string }) {
  if (paged.pages <= 1) return null;
  return (
    <Pagination
      page={paged.page}
      pages={paged.pages}
      count={count}
      pageSize={paged.size}
      pageSizes={[paged.size]}
      noun={{ singular: noun, plural: noun }}
      hrefFor={(p) => `?page=${p}`}
      onPage={paged.setPage}
      onPageSize={() => undefined}
    />
  );
}

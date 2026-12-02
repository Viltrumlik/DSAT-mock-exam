"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { buttonClass } from "@/features/console/ui";
import { skipLabel } from "./format";
import type { Skipped } from "./smsApi";

/**
 * What the SMS panels share. Drawn like the console's changelists and /ops/finance: hairline
 * borders, 13px text, 34px rows — figures and tables, no tiles.
 *
 * A failed read renders an error with a retry, never the empty state: "no SMS were sent" and
 * "the journal did not load" must not look the same on a page about money.
 */

// `cn` does not merge Tailwind classes, so a cell's alignment is never set twice: the shared
// classes carry no alignment, a cell adds its own.
// The console's look (design handoff v0.3, PR 13a): cards, hairline tables, console buttons. `relative`, not
// `overflow-hidden`: a table scrolls in its own `overflow-x-auto`, and a positioned sr-only label in a cell
// must stay inside the box.
export const BOX = "relative rounded-ms-card bg-ms-card shadow-ms-1";
export const CAPTION_TEXT = "text-ms-over text-ms-fg-3";
// `ms-strips`: lc-up's row strips in the admin console (globals.css).
export const TABLE = "ms-strips w-full border-separate border-spacing-0 text-[14px] text-ms-fg";
export const TH = "h-10 whitespace-nowrap border-b border-ms-border bg-ms-card px-3 text-left text-[13px] font-medium text-ms-fg-3 first:pl-5 last:pr-5";
export const TD = "h-11 border-b border-ms-line px-3 py-1 first:pl-5 last:pr-5";
export const TR = "ms-transition hover:bg-ms-surface [&:last-child>td]:border-b-0";
/** A link that looks like a small primary Button: where a click goes to another page. */
export const LINK_BUTTON = buttonClass({ variant: "primary", size: "sm" });
export const LINK_BUTTON_SECONDARY = buttonClass({ size: "sm" });
export const TEXT_BUTTON =
  "rounded-[6px] text-[14px] font-medium text-ms-primary-text hover:underline disabled:cursor-not-allowed disabled:text-ms-fg-disabled disabled:hover:no-underline";

/** A hairline box with a caption row; `actions` sit at the caption's right. */
export function Section({
  title,
  actions,
  children,
  className,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(BOX, className)}>
      <div className="flex min-h-12 flex-wrap items-center gap-2 border-b border-ms-line px-5 py-2.5">
        <h2 className={CAPTION_TEXT}>{title}</h2>
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Loading() {
  return (
    <div role="status" aria-busy className="flex flex-col gap-3">
      <span className="sr-only">Yuklanmoqda…</span>
      <div className="h-24 animate-ms-shimmer rounded-ms-card bg-ms-surface-2" />
      <div className="h-48 animate-ms-shimmer rounded-ms-card bg-ms-surface-2" />
    </div>
  );
}

/** "Xatolik yuz berdi: <what> yuklanmadi." and a retry. `what` is an Uzbek noun in the nominative ("jurnal"). */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-4 py-3 text-[14px]">
      <span className="font-semibold text-ms-critical-fg">Xatolik yuz berdi: {what} yuklanmadi.</span>{" "}
      <button type="button" onClick={onRetry} className={TEXT_BUTTON}>
        Qayta urinish
      </button>
    </div>
  );
}

/**
 * The words of an API refusal: the contract's `{detail}`, or `fallback` when the body is anything
 * else — an HTML 502 from the proxy, a bare string, nothing at all.
 */
export function errorText(e: unknown, fallback = "Amal bajarilmadi. Qayta urinib ko'ring."): string {
  const data = (e as { response?: { data?: unknown } })?.response?.data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const detail = (data as Record<string, unknown>).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return fallback;
}

/**
 * A paid POST that failed with no HTTP answer — the network, a timeout, or the auth layer's
 * AUTH_TEMPORAL_STALE (which rejects an answer that did arrive) — may well have reached the
 * server and sent its SMS. So may a 5xx: a create commits and queues before its response is built,
 * and a gateway answers 502 for a worker killed in between. Only a refusal means nothing went out.
 */
export function mayHaveBeenSent(e: unknown): boolean {
  const response = (e as { response?: { status?: number } } | null | undefined)?.response;
  return !response || (response.status ?? 0) >= 500;
}

export const MAYBE_SENT = "Server buni allaqachon yuborgan bo'lishi mumkin — qayta urinishdan oldin ro'yxatni tekshiring.";

/** `errorText` for a POST that costs money: no answer, or a 5xx, is "it may have gone", never "try again". */
export function paidErrorText(e: unknown, fallback?: string): string {
  return mayHaveBeenSent(e) ? MAYBE_SENT : errorText(e, fallback);
}

/** Who a send leaves out, by reason, with their names. Reasons with nobody are left out. */
export function SkippedList({ skipped }: { skipped: Skipped | undefined }) {
  const rows = Object.entries(skipped ?? {}).filter(([, people]) => (people?.length ?? 0) > 0);
  if (rows.length === 0) return <p className="text-[13px] text-ms-fg-3">Hech kim chiqarib tashlanmaydi.</p>;
  return (
    <ul className="space-y-1.5 text-[13px]">
      {rows.map(([reason, people]) => (
        <li key={reason}>
          <span className="font-semibold text-ms-fg">
            {skipLabel(reason)} · {people!.length}
          </span>
          <span className="text-ms-fg-3">: {people!.map((p) => p.name || `#${p.user_id}`).join(", ")}</span>
        </li>
      ))}
    </ul>
  );
}

"use client";

import { useId } from "react";
import Link from "next/link";
import { Info, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";
import { Tooltip } from "@/features/console/ui";

/**
 * lc-up's icon actions on a person's or a group's card (owner 2026-12-02: "functionlarga iconlar bering"): a glyph in
 * the console's blue — ✎ edit, ✉ message, a wallet for a payment — named by its tooltip and its `aria-label`. One that
 * is closed stays where it is, grey, and its tooltip says why (`reason`), so no sentence sits in the card for it.
 * `round` is lc-up's small soft circle (the ⋯ and coins buttons beside a name).
 */
export function IconAction({
  label,
  icon: Glyph,
  onClick,
  href,
  reason,
  round = false,
  className,
}: {
  /** What it does, in words: "Tahrirlash". The tooltip and the accessible name. */
  label: string;
  icon: LucideIcon;
  onClick?: () => void;
  /** A link instead of a button (SMS opens the composer, a call opens the phone). */
  href?: string;
  /** Why it is closed; set, the action does nothing and says this instead. */
  reason?: string | null;
  round?: boolean;
  className?: string;
}) {
  const why = useId();
  const closed = Boolean(reason);
  const look = cn(
    "ms-press inline-grid shrink-0 place-items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ms-ring",
    round ? "size-8 rounded-full bg-ms-primary-soft" : "size-9 rounded-ms-btn",
    closed
      ? "cursor-not-allowed text-ms-fg-disabled"
      : round
        ? "text-ms-primary hover:bg-ms-primary-soft-2"
        : "text-ms-primary hover:bg-ms-primary-soft",
    className,
  );
  const glyph = <Glyph aria-hidden size={round ? 16 : 20} strokeWidth={2} />;
  const control =
    href && !closed ? (
      <Link href={href} prefetch={false} aria-label={label} className={look}>
        {glyph}
      </Link>
    ) : (
      <button
        type="button"
        aria-label={label}
        aria-disabled={closed || undefined}
        aria-describedby={closed ? why : undefined}
        onClick={closed ? undefined : onClick}
        className={look}
      >
        {glyph}
        {closed ? (
          <span id={why} className="sr-only">
            {reason}
          </span>
        ) : null}
      </button>
    );
  return (
    <Tooltip label={closed ? `${label}: ${reason}` : label} wrap={closed}>
      {control}
    </Tooltip>
  );
}

/**
 * A small ⓘ whose tooltip explains a figure or a state ("lc-up'dan olingan · yangilangan: …") — the explanation lc-up
 * never prints in the card. Focusable, so a keyboard or a tap shows it too; its name is the explanation itself.
 */
export function InfoTip({ text, icon: Glyph = Info, className }: { text: string; icon?: LucideIcon; className?: string }) {
  return (
    <Tooltip label={text} wrap>
      <button
        type="button"
        aria-label={text}
        className={cn(
          "inline-grid size-6 shrink-0 place-items-center rounded-full text-ms-fg-3 hover:bg-ms-surface-2 hover:text-ms-fg focus-visible:outline-2 focus-visible:outline-ms-ring",
          className,
        )}
      >
        <Glyph aria-hidden size={15} strokeWidth={2} />
      </button>
    </Tooltip>
  );
}

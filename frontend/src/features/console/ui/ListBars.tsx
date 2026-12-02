"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { buttonClass } from "./Button";
import { uzMoney } from "./uz";

/**
 * lc-up's total over a list (owner capture, Moliya › Xarajatlar): "Jami: 0 so'm", the word in ink and the sum in lc-up's
 * teal (`--ms-total`, #54baca in admin). Give `amount` for money; give `value` for anything else ("Jami: 573").
 * While the list loads, pass `amount={null}` and it shows "…" rather than a zero.
 */
export function TotalLine({
  amount,
  value,
  label = "Jami",
  className,
}: {
  amount?: number | null;
  value?: ReactNode;
  label?: string;
  className?: string;
}) {
  const shown = value ?? (amount === null || amount === undefined ? "…" : uzMoney(amount));
  return (
    <p data-total className={cn("text-[15px] leading-6 text-ms-fg", className)}>
      {label}: <b className="font-semibold tabular-nums text-ms-total">{shown}</b>
    </p>
  );
}

/**
 * lc-up's filter row (owner capture, every list page): one row of inputs, equal widths, wrapping on a narrow screen,
 * and "Tozalash" at its end, which puts every filter back. `onClear` resets the page's own filter state; `canClear`
 * false greys it out when nothing is set.
 */
export function FilterRow({
  children,
  onClear,
  canClear = true,
  label = "Filtrlar",
  className,
}: {
  children: ReactNode;
  onClear: () => void;
  canClear?: boolean;
  /** The row's name for a screen reader. */
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-filter-row
      className={cn("flex flex-wrap items-center gap-3 [&>*:not([data-filter-clear])]:min-w-0 [&>*:not([data-filter-clear])]:flex-[1_1_150px]", className)}
    >
      {children}
      <button
        type="button"
        data-filter-clear
        onClick={onClear}
        disabled={!canClear}
        className={buttonClass({ variant: "secondary", className: "shrink-0" })}
      >
        Tozalash
      </button>
    </div>
  );
}

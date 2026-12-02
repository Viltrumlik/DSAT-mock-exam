"use client";

import { Children, useId, useState, type ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";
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
 * lc-up's filter row (owner capture, every list page): one row of its first fields (`shown`, 6 by default), equal widths,
 * then "Filtrlar", which opens the rest in a second row, and "Tozalash", which puts every filter back. `onClear` resets
 * the page's own filter state; `canClear` false greys it out when nothing is set. `moreActive` is how many of the folded
 * fields are set: the fold then starts open and its button counts them.
 */
export function FilterRow({
  children,
  onClear,
  canClear = true,
  label = "Filtrlar",
  shown = 6,
  moreActive = 0,
  className,
}: {
  children: ReactNode;
  onClear: () => void;
  canClear?: boolean;
  /** The row's name for a screen reader. */
  label?: string;
  /** How many fields stay in the row; the rest wait behind "Filtrlar". */
  shown?: number;
  moreActive?: number;
  className?: string;
}) {
  const fields = Children.toArray(children);
  const first = fields.slice(0, shown);
  const rest = fields.slice(shown);
  const [open, setOpen] = useState(moreActive > 0);
  const restId = useId();
  const grow = "[&>*:not([data-filter-button])]:min-w-0 [&>*:not([data-filter-button])]:flex-[1_1_150px]";
  const clear = (
    <button
      type="button"
      data-filter-button
      data-filter-clear
      onClick={onClear}
      disabled={!canClear}
      className={buttonClass({ variant: "secondary", className: "shrink-0" })}
    >
      Tozalash
    </button>
  );
  if (rest.length === 0) {
    return (
      <div role="group" aria-label={label} data-filter-row className={cn("flex flex-wrap items-center gap-3", grow, className)}>
        {first}
        {clear}
      </div>
    );
  }
  return (
    <div role="group" aria-label={label} data-filter-row className={cn("flex flex-col gap-3", className)}>
      <div className={cn("flex flex-wrap items-center gap-3", grow)}>
        {first}
        {rest.length ? (
          <button
            type="button"
            data-filter-button
            data-filter-more
            aria-expanded={open}
            aria-controls={restId}
            onClick={() => setOpen((v) => !v)}
            className={buttonClass({ variant: "secondary", className: "shrink-0 gap-1.5" })}
          >
            <Icon name="sliders" size="sm" />
            {moreActive ? `Filtrlar (${moreActive})` : "Filtrlar"}
          </button>
        ) : null}
        {clear}
      </div>
      {rest.length ? (
        <div id={restId} hidden={!open} data-more-filters className={cn("flex flex-wrap items-center gap-3", grow)}>
          {rest}
        </div>
      ) : null}
    </div>
  );
}

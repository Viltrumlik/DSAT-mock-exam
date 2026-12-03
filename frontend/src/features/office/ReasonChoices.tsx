"use client";

import { chipClass } from "@/features/console/ui";
import { cn } from "@/lib/cn";
import { useOfficeOptions, type ReasonKind } from "./officeApi";

/**
 * Sozlamalar › Sabablar's ready reasons for one step, under the form's reason field: each as a chip that fills the
 * field, and the same list as the field's `<datalist>` (`id`, for its `list`). The field stays free text: a reason
 * that is not on the list is typed. Nothing shows while there are none.
 */
export function ReasonChoices({
  kind,
  id,
  value,
  onPick,
  className,
}: {
  kind: ReasonKind;
  /** The datalist's id: the reason field's `list`. */
  id: string;
  value: string;
  onPick: (reason: string) => void;
  className?: string;
}) {
  const options = useOfficeOptions();
  const reasons = options.data?.reasons?.[kind] ?? [];
  return (
    <>
      <datalist id={id}>
        {reasons.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      {reasons.length ? (
        <span role="group" aria-label="Tayyor sabablar" className={cn("flex flex-wrap gap-1.5", className)}>
          {reasons.map((r) => (
            <button key={r} type="button" aria-pressed={value.trim() === r} onClick={() => onPick(r)} className={cn(chipClass(value.trim() === r), "h-7 px-2.5 text-[13px]")}>
              {r}
            </button>
          ))}
        </span>
      ) : null}
    </>
  );
}

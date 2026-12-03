import { cn } from "@/lib/cn";

/** A student's tag as lc-up draws it: "#VIP" on a soft wash of the tag's own colour, a dot in the colour itself. */
export function TagChip({ tag, className }: { tag: { name: string; color: string }; className?: string }) {
  return (
    <span
      data-tag
      className={cn(
        "inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border px-2 text-[13px] font-medium leading-none text-ms-fg",
        className,
      )}
      style={{ borderColor: `${tag.color}66`, background: `${tag.color}1a` }}
    >
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: tag.color }} />
      <span className="truncate">#{tag.name}</span>
    </span>
  );
}

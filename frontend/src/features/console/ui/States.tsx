import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Illustration, type IllustrationName } from "../graphics/Illustration";
import { buttonClass } from "./Button";
import { useConsoleLang } from "./lang";

/**
 * What failed, and "Qayta urinish". Never drawn like an empty list: an error is not zero (design handoff v0.3, rule 4).
 * `what` names what did not load, in Uzbek and in the nominative ("talabalar ro'yxati"): it reads
 * "Xatolik yuz berdi: talabalar ro'yxati yuklanmadi."
 */
export function ErrorState({ what, onRetry }: { what?: string; onRetry: () => void }) {
  // The builder keeps its English (`useConsoleLang`); its pages pass an English `what`.
  const en = useConsoleLang() === "en";
  let line = en ? "Something went wrong." : "Xatolik yuz berdi.";
  if (what) line = en ? `Couldn’t load ${what}. This is not zero.` : `Xatolik yuz berdi: ${what} yuklanmadi.`;
  return (
    <div role="alert" className="animate-ms-fade-in flex items-center gap-3 rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3.5 py-3 text-[14px]">
      <Icon name="alert" className="shrink-0 text-ms-critical-fg" />
      <span className="flex-1 text-ms-fg">{line}</span>
      <button type="button" onClick={onRetry} className={buttonClass({ variant: "ghost", size: "sm", className: "text-ms-primary-text" })}>
        {en ? "Retry" : "Qayta urinish"}
      </button>
    </div>
  );
}

/**
 * Nothing to show: why, and the next thing to do. With no title it says lc-up's "Ma'lumot topilmadi".
 *
 * In the admin console it is lc-up's empty row: the title alone in #dc3545 (`--ms-critical`), no icon, less air
 * (owner 2026-12-02: the look "iloji boricha bir xil"). An illustration (`art`) is a deliberate choice and stays. The
 * builder keeps its own look (an icon over a dark title).
 */
export function EmptyState({
  icon = "search",
  art,
  title = "Ma'lumot topilmadi",
  detail,
  action,
}: {
  icon?: IconName;
  /** A spot illustration in place of the icon (Graphics board): one per screen, never in a dialog. */
  art?: IllustrationName;
  title?: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div
      data-empty
      className="animate-ms-fade-in flex flex-col items-center gap-2 px-5 py-12 text-center [[data-ms-temp=admin]_&]:gap-1.5 [[data-ms-temp=admin]_&]:py-8"
    >
      {art ? (
        <Illustration name={art} decorative className="mb-2 w-[200px]" />
      ) : (
        <span className="mb-1 grid size-12 place-items-center rounded-full bg-ms-surface-2 text-ms-fg-3 [[data-ms-temp=admin]_&]:hidden">
          <Icon name={icon} size="lg" />
        </span>
      )}
      <b className="text-[16px] font-semibold text-ms-fg [[data-ms-temp=admin]_&]:text-[15px] [[data-ms-temp=admin]_&]:font-medium [[data-ms-temp=admin]_&]:text-ms-critical">
        {title}
      </b>
      {detail ? <p className="max-w-sm text-[14px] text-ms-fg-2">{detail}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/**
 * An empty list in the admin console, as lc-up draws it (owner 2026-12-02): the table keeps its head and has one row,
 * "Ma'lumot topilmadi" in red across every column (`globals.css`, `tr[data-empty-row]`). A grey line under it may say
 * why; an action (Tozalash) may follow.
 */
export function EmptyRow({
  colSpan,
  title = "Ma'lumot topilmadi",
  detail,
  action,
}: {
  colSpan: number;
  title?: string;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <tr data-empty-row>
      <td colSpan={colSpan}>
        {title}
        {detail ? <span className="mt-1 block text-[13px] text-ms-fg-3">{detail}</span> : null}
        {action ? <span className="mt-2 block">{action}</span> : null}
      </td>
    </tr>
  );
}

/** Still coming: a turning ring and "Yuklanmoqda…", announced politely. For a list or a panel with no skeleton. */
export function LoadingState({ label, className }: { label?: string; className?: string }) {
  const fallback = useConsoleLang() === "en" ? "Loading…" : "Yuklanmoqda…";
  return (
    <div role="status" aria-live="polite" className={className ?? "flex items-center justify-center gap-2 px-5 py-8 text-[14px] text-ms-fg-3"}>
      <span className="animate-ms-spin inline-flex">
        <Icon name="loader" size="sm" />
      </span>
      {label ?? fallback}
    </div>
  );
}

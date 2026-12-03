import type { CSSProperties, ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";
import { buttonClass } from "../ui";
import { useConsoleLang } from "../ui/lang";

/**
 * Marks a dashboard card for the console panel's "On this page" (Shell v0.4): its title, and an id to scroll to.
 * A card whose title is not plain text is left out.
 */
export function sectionMark(title: unknown): { id?: string; "data-ms-section"?: string } {
  if (typeof title !== "string" || !title.trim()) return {};
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return { id: `section-${slug || "card"}`, "data-ms-section": title };
}

/** A Today card; `delay` puts it in reading order as the page arrives. */
export function Card({
  title,
  children,
  action,
  aside,
  icon,
  delay = 0,
  className = "",
  style,
}: {
  title: ReactNode;
  /** Before the title: lc-up's coloured square saying what the card is about. */
  icon?: ReactNode;
  children: ReactNode;
  /** Right of the title: a link or a quiet note. */
  action?: ReactNode;
  /** Right beside the title: a count, a badge. */
  aside?: ReactNode;
  delay?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <section
      {...sectionMark(title)}
      className={`animate-ms-card-in flex min-w-0 flex-col gap-3.5 rounded-ms-card border border-ms-border bg-ms-card px-5 pb-5 pt-[18px] shadow-ms-1 ${className}`}
      style={{ animationDelay: `${delay}ms`, ...style }}
    >
      <div className="flex items-center gap-2.5">
        {icon}
        <h2 className="text-ms-h text-ms-fg">{title}</h2>
        {aside}
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * What failed and "Qayta urinish" — never drawn as a zero. `what` is a nominative Uzbek noun ("lc-up qarzlari"):
 * it reads "Xatolik yuz berdi: lc-up qarzlari yuklanmadi". Studio home in the builder draws it too, and the builder
 * keeps its English (`useConsoleLang`), so there `what` is English and it reads "Couldn’t load …".
 */
export function Failed({ what, why, retry }: { what: string; why?: string; retry: () => void }) {
  const en = useConsoleLang() === "en";
  return (
    <div className="animate-ms-fade-in flex items-start gap-3 rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3.5 py-3 text-[14px]">
      <Icon name="alert" className="mt-0.5 shrink-0 text-ms-critical-fg" />
      <span className="flex flex-1 flex-col gap-0.5">
        <b className="font-semibold text-ms-fg">{en ? `Couldn’t load ${what}` : `Xatolik yuz berdi: ${what} yuklanmadi`}</b>
        <span className="text-ms-fg-2">{why ?? (en ? "This is not zero." : "Bu nol degani emas.")}</span>
      </span>
      <button type="button" onClick={retry} className={buttonClass({ variant: "ghost", size: "sm", className: "text-ms-primary-text" })}>
        {en ? "Retry" : "Qayta urinish"}
      </button>
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 py-1">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="animate-ms-shimmer h-4 rounded-[6px]" style={{ width: `${80 - i * 15}%` }} />
      ))}
    </div>
  );
}

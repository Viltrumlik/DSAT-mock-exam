"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { openShortcuts } from "./ShortcutsDialog";
import { usePresence } from "./ui/presence";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";

import { Icon, type IconName } from "@/components/ui/Icon";
import { authApi } from "@/lib/api";
import { avatarTone, displayName, initials, isReadOnly, roleLabel, roleLabelUz, type MeLike } from "./person";
import { Avatar } from "./ui";
import { useConsoleLang } from "./ui/lang";

/** Literal class names so Tailwind sees them: the six muted avatar tones. */
const THEMES: { value: "light" | "dark" | "system"; label: string; uz: string; icon: IconName }[] = [
  { value: "light", label: "Light", uz: "Yorug'", icon: "sun" },
  { value: "dark", label: "Dark", uz: "Qorong'i", icon: "moon" },
  { value: "system", label: "System", uz: "Tizim", icon: "monitor" },
];

function ReadOnlyBadge() {
  const en = useConsoleLang() === "en";
  return (
    <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-ms-neutral-soft px-2 text-[12px] font-semibold text-ms-neutral-fg">
      <Icon name="eye" size="sm" />
      {en ? "Read-only" : "Faqat o'qish"}
    </span>
  );
}

/**
 * The person in the top bar (design handoff v0.3, Shell board): initials, name and role, and a menu
 * with the theme, the keyboard shortcuts and Log out. A menu button (WAI-ARIA APG): opening focuses
 * the first item, arrows move, Escape closes and focus returns to the button. An auditor sees a
 * "Read-only" badge beside their name.
 */
export function UserMenu({ me, variant = "bar" }: { me: MeLike; variant?: "bar" | "rail" | "avatar" }) {
  const queryClient = useQueryClient();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const { mounted, closing } = usePresence(open, 120);
  const [loggingOut, setLoggingOut] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();

  const name = displayName(me);
  // The admin console's words are Uzbek; the builder keeps its English menu (`useConsoleLang`).
  const en = useConsoleLang() === "en";
  const role = en ? roleLabel(me) : roleLabelUz(me);
  const readOnly = isReadOnly(me);

  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])];

  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  // A click anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function onMenuKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      list[(at + step + list.length) % list.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      (e.key === "Home" ? list[0] : list[list.length - 1])?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  const itemClass =
    "ms-transition flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[15px] text-ms-fg outline-none hover:bg-ms-surface-2 focus-visible:bg-ms-surface-2";

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={[name, role, readOnly ? (en ? "read-only" : "faqat o'qish") : ""].filter(Boolean).join(", ")}
        onClick={() => setOpen((o) => !o)}
        className={
          variant === "rail"
            ? "grid size-11 place-items-center rounded-full outline-none focus-visible:shadow-[0_0_0_2px_#7ea6f2]"
            : variant === "avatar"
              ? "ms-transition grid size-11 shrink-0 place-items-center rounded-full outline-none hover:bg-ms-surface-2 focus-visible:shadow-[0_0_0_2px_var(--ms-ring)]"
              : "ms-transition flex min-h-11 items-center gap-2.5 rounded-full py-1 pl-1 pr-1 hover:bg-ms-surface-2 md:pr-2.5"
        }
      >
        <Avatar
          name={name || initials(me)}
          tone={avatarTone(me)}
          className={variant === "rail" ? "size-10 text-[14px] shadow-[0_0_0_2px_var(--ms-rail-bg),0_0_0_3.5px_var(--ms-rail-line)]" : "size-9 text-[13px]"}
        />
        <span className={variant === "bar" ? "hidden min-w-0 flex-col text-left leading-tight md:flex" : "hidden"}>
          <span className="max-w-[14rem] truncate text-[14px] font-semibold text-ms-fg">{name}</span>
          <span className="text-[12px] text-ms-fg-3">{role}</span>
        </span>
        {readOnly && variant === "bar" ? (
          <span className="hidden lg:inline-flex">
            <ReadOnlyBadge />
          </span>
        ) : null}
        {variant === "bar" ? <Icon name="down" size="sm" className="hidden text-ms-fg-3 md:block" /> : null}
      </button>

      {mounted ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={en ? "Account" : "Hisob"}
          onKeyDown={onMenuKey}
          className={`${closing ? "animate-ms-dialog-out pointer-events-none" : "animate-ms-dialog-in"} ${
            // From the rail's bottom corner the menu opens to the right, its bottom on the avatar's.
            variant === "rail" ? "bottom-0 left-full ml-3 origin-bottom-left" : "right-0 top-full mt-2 origin-top-right"
          } absolute z-50 w-72 rounded-ms-pop border border-ms-border bg-ms-card p-1.5 text-ms-fg shadow-ms-2`}
        >
          <div role="none" className="flex flex-col gap-1 px-2.5 pb-2.5 pt-2">
            <span className="truncate text-[15px] font-semibold text-ms-fg">{name}</span>
            <span className="flex items-center gap-2 text-[13px] text-ms-fg-3">
              {role}
              {readOnly ? <ReadOnlyBadge /> : null}
            </span>
          </div>
          <div role="separator" className="-mx-1.5 my-1.5 h-px bg-ms-border" />

          <div role="none" className="px-2.5 pb-1 pt-1.5 text-[13px] font-semibold text-ms-fg-3">{en ? "Theme" : "Mavzu"}</div>
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="menuitemradio"
              aria-checked={theme === t.value}
              tabIndex={-1}
              onClick={() => {
                setTheme(t.value);
                close();
              }}
              className={itemClass}
            >
              <Icon name={t.icon} className="text-ms-fg-2" />
              {en ? t.label : t.uz}
              {theme === t.value ? <Icon name="check" size="sm" className="ml-auto text-ms-primary-text" /> : null}
            </button>
          ))}

          <div role="separator" className="-mx-1.5 my-1.5 h-px bg-ms-border" />
          <div role="none" className="px-2.5 pb-1 pt-1.5 text-[13px] font-semibold text-ms-fg-3">{en ? "Keyboard" : "Klaviatura"}</div>
          <div role="none" className="flex flex-col gap-1 px-2.5 pb-1.5 text-[14px] text-ms-fg-2">
            <span className="flex items-center justify-between">
              {en ? "Search pages" : "Bo'limlarni qidirish"}
              <kbd className="rounded-[6px] border border-ms-border-strong px-1.5 font-ms-mono text-[12px] text-ms-fg-2">⌘ K</kbd>
            </span>
            {/* lc-up's rail does not fold: only the builder's sidebar has `[`. */}
            {en ? (
              <span className="flex items-center justify-between">
                Fold the menu
                <kbd className="rounded-[6px] border border-ms-border-strong px-1.5 font-ms-mono text-[12px] text-ms-fg-2">[</kbd>
              </span>
            ) : null}
          </div>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              close();
              openShortcuts();
            }}
            className={itemClass}
          >
            <Icon name="keyboard" className="text-ms-fg-2" />
            {en ? "All keyboard shortcuts" : "Barcha tezkor tugmalar"}
            <kbd className="ml-auto rounded-[6px] border border-ms-border-strong px-1.5 font-ms-mono text-[12px] text-ms-fg-2">?</kbd>
          </button>

          <div role="separator" className="-mx-1.5 my-1.5 h-px bg-ms-border" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={loggingOut || undefined}
            onClick={() => {
              if (loggingOut) return;
              setLoggingOut(true);
              void authApi.logout(queryClient);
            }}
            className={itemClass}
          >
            <Icon name="logout" className="text-ms-fg-2" />
            {en ? (loggingOut ? "Logging out…" : "Log out") : loggingOut ? "Chiqilmoqda…" : "Chiqish"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

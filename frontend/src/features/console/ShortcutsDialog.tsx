"use client";

import { useEffect, useId, useState } from "react";

import { Dialog } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { useConsoleLang } from "./ui/lang";

/** Ask the shell to show the list from anywhere (the user menu's "Keyboard shortcuts"). */
export const SHORTCUTS_EVENT = "ms:shortcuts";
export function openShortcuts(): void {
  window.dispatchEvent(new Event(SHORTCUTS_EVENT));
}

const ROWS: { keys: string[]; what: string }[] = [
  { keys: ["⌘", "K"], what: "Jump to a section or a page" },
  { keys: ["/"], what: "Search this list" },
  { keys: ["["], what: "Fold the sidebar to icons, or open it again" },
  { keys: ["G", "…"], what: "Jump to a section: G, then T Today, D Daily work, E Teaching, C Centre, O Content, S People & system" },
  { keys: ["?"], what: "This list" },
  { keys: ["Esc"], what: "Close what is open" },
];

/** The admin console's list, in Uzbek: lc-up's rail does not fold, and G jumps to its places. */
function rowsUz(sections: readonly { letter: string; label: string }[]): { keys: string[]; what: string }[] {
  return [
    { keys: ["⌘", "K"], what: "Bo'lim yoki sahifaga o'tish" },
    { keys: ["/"], what: "Shu ro'yxatda qidirish" },
    { keys: ["G", "…"], what: `Bo'limga o'tish: G, keyin ${sections.map((s) => `${s.letter} ${s.label}`).join(", ")}` },
    { keys: ["?"], what: "Shu ro'yxat" },
    { keys: ["Esc"], what: "Ochiq oynani yopish" },
  ];
}

/**
 * The keyboard shortcuts (design handoff v0.3, Overlays board, "Keyboard shortcuts"): `?` anywhere
 * but in a field, or the user menu. Windows reads ⌘ as Ctrl. In the admin console (`sections` given, Uzbek) the
 * G-jumps are its own places; the builder keeps the list it had.
 */
export function ShortcutsDialog({ sections }: { sections?: readonly { letter: string; label: string }[] } = {}) {
  const en = useConsoleLang() === "en";
  const rows = !en && sections ? rowsUz(sections) : ROWS;
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      setOpen(true);
    };
    const onAsk = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener(SHORTCUTS_EVENT, onAsk);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(SHORTCUTS_EVENT, onAsk);
    };
  }, []);

  return (
    <Dialog open={open} onClose={() => setOpen(false)} labelledBy={id} width={460}>
      <div className="flex flex-col gap-4 px-[22px] pb-2 pt-[22px]">
        <h2 id={id} className="text-[20px] font-bold text-ms-fg">
          {en ? "Keyboard shortcuts" : "Tezkor tugmalar"}
        </h2>
        <dl className="flex flex-col">
          {rows.map((r) => (
            <div key={r.what} className="flex items-center justify-between gap-4 border-b border-ms-line py-2.5 last:border-b-0">
              <dt className="text-[15px] text-ms-fg-2">{r.what}</dt>
              <dd className="flex shrink-0 gap-1">
                {r.keys.map((k) => (
                  <kbd
                    key={k}
                    className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[6px] border border-ms-border-strong bg-ms-surface px-1.5 font-ms-mono text-[12px] text-ms-fg-2 shadow-[inset_0_-1px_0_var(--ms-border-strong)]"
                  >
                    {k}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="mt-3 flex justify-end border-t border-ms-border bg-ms-surface px-5 py-3.5">
        <Button variant="secondary" data-autofocus onClick={() => setOpen(false)}>
          {en ? "Done" : "Tayyor"}
        </Button>
      </div>
    </Dialog>
  );
}

"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Which words the shared console parts speak. The admin console is Uzbek only (PLAN console-uz, 2026-12-02: "ingliz
 * tili kerak emas"), so Uzbek is the default and an `/ops` page never asks. The builder (questions.mastersat.uz) is out
 * of that plan and must read as it did, so its shell (`BUILDER_CONSOLE.lang`) sets "en" for the few shared words it
 * shows: the top bar, ⌘K, the user menu, toasts, the confirm dialog.
 */
export type ConsoleLang = "uz" | "en";

const LangContext = createContext<ConsoleLang>("uz");

export function ConsoleLangProvider({ lang, children }: { lang: ConsoleLang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

/** "uz" everywhere but inside the builder's shell. */
export function useConsoleLang(): ConsoleLang {
  return useContext(LangContext);
}

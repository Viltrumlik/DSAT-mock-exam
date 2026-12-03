"use client";

import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

/**
 * After a write in the admin console, everything on screen is read again (owner, 2026-12-03: "agar to'lov qilinsa
 * yoki shunday muhim ishlar qilinsa sayt joyida reload qilib yangi ma'lumot ko'rsatilsin"). A payment saved on the
 * student's page did not show until the page was reloaded: each write named only the queries it knew of (the ledger's),
 * while the same money is also read by the profile, its history, Moliya's lists, the Kassa, the reports and the debt
 * ticker. So no single write has to know every reader any more: once ANY write succeeds, every query is marked stale
 * and the ones on screen are fetched again, in place. The ones off screen are fetched when they are next shown.
 *
 * A write that must not do this (one fired very often, like an autosave) says so with `meta: { refresh: false }`.
 * The builder's console is left as it was: it autosaves as an author types.
 */
export function refreshesPage(meta: Record<string, unknown> | undefined): boolean {
  return meta?.refresh !== false;
}

/** Starts watching `client`'s writes; returns the function that stops it. */
export function watchWrites(client: QueryClient): () => void {
  return client.getMutationCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    if (!refreshesPage(event.mutation.meta)) return;
    void client.invalidateQueries();
  });
}

/** While the admin console is open (`enabled`), a successful write reads the screen again. */
export function useRefreshAfterWrites(enabled: boolean): void {
  const client = useQueryClient();
  useEffect(() => (enabled ? watchWrites(client) : undefined), [client, enabled]);
}

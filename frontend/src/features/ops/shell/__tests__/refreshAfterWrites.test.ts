import { describe, expect, it, vi } from "vitest";
import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { refreshesPage, watchWrites } from "../refreshAfterWrites";

/** One query on screen (an active observer) that counts its fetches, and a client that never refetches by itself. */
async function screen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  let fetches = 0;
  const shown = new QueryObserver(client, { queryKey: ["person", 1, "history"], queryFn: async () => ++fetches });
  const hide = shown.subscribe(() => {});
  await vi.waitFor(() => expect(fetches).toBe(1));
  return { client, fetches: () => fetches, hide };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("refreshAfterWrites (owner 2026-12-03: a payment shows at once)", () => {
  it("reads the screen again after a successful write, even one that names no query", async () => {
    const { client, fetches, hide } = await screen();
    const stop = watchWrites(client);
    await new MutationObserver(client, { mutationFn: async () => ({ balance: 500_000 }) }).mutate();
    await vi.waitFor(() => expect(fetches()).toBe(2));
    stop();
    hide();
  });

  it("leaves the screen alone when the write fails", async () => {
    const { client, fetches, hide } = await screen();
    const stop = watchWrites(client);
    await expect(
      new MutationObserver(client, { mutationFn: async () => Promise.reject(new Error("400")) }).mutate(),
    ).rejects.toThrow("400");
    await settle();
    expect(fetches()).toBe(1);
    stop();
    hide();
  });

  it("skips a write that opts out (an autosave)", async () => {
    const { client, fetches, hide } = await screen();
    const stop = watchWrites(client);
    await new MutationObserver(client, { mutationFn: async () => "saved", meta: { refresh: false } }).mutate();
    await settle();
    expect(fetches()).toBe(1);
    stop();
    hide();
  });

  it("stops watching once stopped (the builder's console never starts)", async () => {
    const { client, fetches, hide } = await screen();
    watchWrites(client)();
    await new MutationObserver(client, { mutationFn: async () => "ok" }).mutate();
    await settle();
    expect(fetches()).toBe(1);
    hide();
  });

  it("refreshes unless told not to", () => {
    expect(refreshesPage(undefined)).toBe(true);
    expect(refreshesPage({})).toBe(true);
    expect(refreshesPage({ refresh: true })).toBe(true);
    expect(refreshesPage({ refresh: false })).toBe(false);
  });
});

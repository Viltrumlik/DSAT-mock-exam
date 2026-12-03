"use client";

import { useOfficeOptions } from "./officeApi";

/**
 * Sozlamalar › To'lov turlari decides which payment methods the forms offer (take payment, expense, salary, income).
 * A form keeps its own list of methods and passes it through `offered`: a method switched off is left out. While the
 * setting is loading, or if it did not load, every method is offered — a form is never left with nothing to pick, and
 * the server takes all three either way. Lists that FILTER recorded rows keep every method: history keeps its words.
 */
export function offered<T extends { value: string }>(all: readonly T[], active: readonly string[] | null | undefined): T[] {
  if (!active || active.length === 0) return [...all];
  const kept = all.filter((m) => active.includes(m.value));
  return kept.length ? kept : [...all];
}

/** The form's methods, less the ones switched off. */
export function useOfferedMethods<T extends { value: string }>(all: readonly T[]): T[] {
  const options = useOfficeOptions();
  return offered(all, options.data?.active_methods);
}

/** The method a form shows: the one picked while it is still offered, else the first offered. */
export function pickedMethod<T extends { value: string }>(picked: string | null | undefined, methods: readonly T[]): string {
  return methods.some((m) => m.value === picked) ? (picked as string) : (methods[0]?.value ?? "");
}

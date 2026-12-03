/**
 * Small DOM helpers for the Moliya page tests (Qo'shimcha daromadlar, Xarajatlar). Sheets, dialogs and menus render
 * into `document.body`, so every lookup searches the whole document.
 */
import { act } from "react";

export async function flush(ticks = 6) {
  for (let tick = 0; tick < ticks; tick++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

export async function wait(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
  await flush();
}

export async function click(el: Element | null | undefined) {
  if (!el) throw new Error("nothing to click");
  await act(async () => {
    (el as HTMLElement).click();
  });
  await flush();
}

/** A button by its words or its aria-label. */
export function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
  if (!found) throw new Error(`no button ${name}`);
  return found as HTMLButtonElement;
}

export function maybeButton(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name) as
    | HTMLButtonElement
    | undefined;
}

export function labelled(label: string): HTMLElement {
  const el = document.querySelector(`[aria-label="${label}"]`);
  if (!el) throw new Error(`no element labelled ${label}`);
  return el as HTMLElement;
}

/** The control a Field's label names (the label's `for`). */
export function fieldControl(label: string): HTMLElement {
  const lab = [...document.querySelectorAll("label")].find((l) => l.textContent?.replace(/\(ixtiyoriy\)/, "").trim() === label);
  if (!lab) throw new Error(`no field ${label}`);
  const el = document.getElementById(lab.htmlFor);
  if (!el) throw new Error(`field ${label} has no control`);
  return el;
}

/** Types into a native input, textarea or select as React expects it. */
export async function fill(el: HTMLElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await flush(2);
}

/** Opens a console Select and picks the option with these words. */
export async function pick(selectButton: HTMLElement, option: string) {
  await click(selectButton);
  const found = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes(option));
  if (!found) throw new Error(`no option ${option}`);
  await click(found);
}

export function menuItem(name: string): HTMLElement {
  const found = [...document.querySelectorAll('[role="menuitem"]')].find((o) => o.textContent?.startsWith(name));
  if (!found) throw new Error(`no menu item ${name}`);
  return found as HTMLElement;
}

export function apiError(status: number, detail: string) {
  return Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status, data: { detail } } });
}

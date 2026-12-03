/**
 * What the Moliya page tests share: a mounted page with a fresh query client, `@/lib/api` answered by URL, and the
 * console controls driven the way a person drives them (a Select opened and an option clicked, a field found by its
 * label). Dialogs live in a portal, so everything is looked up in `document`.
 */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

export type Answer = unknown | Error | ((params: Record<string, string> | undefined) => unknown);

let host: HTMLElement | null = null;
let root: Root | null = null;

export function setUp() {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
}

export function tearDown() {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
}

/** Answers GETs by URL; an Error rejects like axios with a server `detail`. */
export function answerGets(get: { mockImplementation: (fn: (url: string, config?: { params?: Record<string, string> }) => unknown) => unknown }, answers: Record<string, Answer>) {
  get.mockImplementation(async (url: string, config?: { params?: Record<string, string> }) => {
    if (!(url in answers)) throw new Error(`unexpected GET ${url}`);
    const a = answers[url];
    if (a instanceof Error) throw a;
    return { data: typeof a === "function" ? (a as (p?: Record<string, string>) => unknown)(config?.params) : a };
  });
}

/** An axios-like refusal carrying the server's words. */
export function refusal(status: number, detail: string): Error {
  return Object.assign(new Error(detail), { response: { status, data: { detail } } });
}

export async function flush() {
  for (let tick = 0; tick < 40; tick++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, tick < 5 ? 0 : 5));
    });
    if (tick >= 5 && !document.querySelector('[role="status"]')) break;
  }
}

export async function mount(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    root!.render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  });
  await flush();
}

export const text = () => document.body.textContent ?? "";

export function button(name: string, scope: ParentNode = document): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
  if (!found) throw new Error(`no button ${name}`);
  return found as HTMLButtonElement;
}

export function hasButton(name: string, scope: ParentNode = document): boolean {
  return [...scope.querySelectorAll("button")].some((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
}

export async function click(el: Element) {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await flush();
}

/** The control a Field labels (`<label for>`), or one named by `aria-label`. */
export function control(label: string, scope: ParentNode = document): HTMLElement {
  const byAria = scope.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (byAria) return byAria;
  const tag = [...scope.querySelectorAll("label")].find((l) => l.textContent?.replace("(ixtiyoriy)", "").trim() === label);
  const el = tag?.htmlFor ? document.getElementById(tag.htmlFor) : null;
  if (!el) throw new Error(`no control ${label}`);
  return el;
}

/** Opens a console Select and picks the option with these words. */
export async function pick(label: string, option: string, scope: ParentNode = document) {
  await click(control(label, scope));
  const found = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.trim().startsWith(option));
  if (!found) throw new Error(`no option ${option}`);
  await click(found);
}

/** Types into an input or a textarea as React sees typing. */
export async function type(label: string, value: string, scope: ParentNode = document) {
  const el = control(label, scope) as HTMLInputElement | HTMLTextAreaElement;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** A closed button: its words, then (for a screen reader) why it is closed. */
export function closedButton(name: string, scope: ParentNode = document): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find((b) => b.getAttribute("aria-disabled") === "true" && b.textContent?.startsWith(name));
  if (!found) throw new Error(`no closed button ${name}`);
  return found as HTMLButtonElement;
}

/** A row's ⋮, then one of its items. */
export async function rowAction(menuLabel: string, item: string) {
  await click(button(menuLabel));
  const found = [...document.querySelectorAll('[role="menuitem"]')].find((o) => o.textContent?.trim() === item);
  if (!found) throw new Error(`no menu item ${item}`);
  await click(found);
}

export function dialog(): HTMLElement {
  const d = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1);
  if (!d) throw new Error("no dialog");
  return d;
}

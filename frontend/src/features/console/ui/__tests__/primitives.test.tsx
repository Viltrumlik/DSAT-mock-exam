/**
 * The console's controls (design handoff v0.3, Controls + DataDisplay boards): what each promises
 * the list pages — a square icon button, a verdict that is a word, a checkbox that is a real one,
 * chips that name and drop a filter, pages that count, a bulk bar that counts and clears, and an
 * error that never looks empty.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Badge, BulkBar, Button, Checkbox, DemoBadge, EmptyState, ErrorState, FilterChip, LoadingState, Pagination, buttonClass } from "..";

let host: HTMLDivElement;
let root: Root;
const render = (node: React.ReactNode) => act(() => root.render(node));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("Button", () => {
  it("is a plain button unless told otherwise, square when it has only an icon", () => {
    render(
      <>
        <Button icon="plus">Add student</Button>
        <Button size="sm" icon="more" aria-label="Actions" />
      </>,
    );
    const [words, square] = [...host.querySelectorAll("button")];
    expect(words.type).toBe("button");
    expect(words.className).toContain("px-[18px]");
    expect(square.className).toContain("size-9");
    expect(square.className).not.toContain("px-3");
    expect(square.getAttribute("aria-label")).toBe("Actions");
  });

  it("dresses a link the same way", () => {
    expect(buttonClass({ variant: "primary" })).toContain("bg-ms-primary");
    expect(buttonClass()).toContain("bg-ms-surface-2");
  });
});

describe("Badge", () => {
  it("always carries its word, with an icon or a dot beside it", () => {
    render(
      <>
        <Badge tone="frozen" icon="snow">Frozen for debt</Badge>
        <Badge tone="positive" dot>Active</Badge>
      </>,
    );
    const [frozen, active] = [...host.querySelectorAll(":scope > span")];
    expect(frozen.textContent).toBe("Frozen for debt");
    expect(frozen.className).toContain("bg-ms-frozen-soft");
    expect(frozen.querySelector("svg")).not.toBeNull();
    expect(active.querySelector("span.rounded-full")).not.toBeNull();
  });
});

describe("DemoBadge", () => {
  it("is a filled DEMO pill in the demo tone, a word and never colour alone", () => {
    render(<DemoBadge />);
    const badge = host.querySelector(":scope > span")!;
    expect(badge.textContent).toBe("DEMO");
    expect(badge.className).toContain("bg-ms-attention-fg");
    expect(badge.className).toContain("text-white");
    // Dark: the light amber with black text, so the word keeps its contrast on both themes.
    expect(badge.className).toContain("dark:bg-ms-attention");
    expect(badge.className).toContain("dark:text-black");
  });

  it("is the Badge's `demo` tone, for a caller that wants its own words", () => {
    render(<Badge tone="demo">Demo (2)</Badge>);
    expect(host.querySelector(":scope > span")!.className).toContain("bg-ms-attention-fg");
  });
});

describe("Checkbox", () => {
  it("is a real checkbox with a name, and says “some” as indeterminate", () => {
    const onChange = vi.fn();
    render(<Checkbox label="Select all on this page" checked={false} indeterminate onChange={onChange} />);
    const input = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(input.getAttribute("aria-label")).toBe("Select all on this page");
    expect(input.indeterminate).toBe(true);
    act(() => input.click());
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("FilterChip", () => {
  it("names the filter with its value in bold, and drops it with its own ×", () => {
    const onRemove = vi.fn();
    render(<FilterChip label="Filial: Chilonzor" onRemove={onRemove} />);
    const chip = host.querySelector("[data-filter-chip]")!;
    expect(chip.textContent).toBe("Filial: Chilonzor");
    expect(chip.querySelector("b")?.textContent).toBe("Chilonzor");
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Olib tashlash: Filial: Chilonzor"]')!.click());
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe("Pagination", () => {
  const props = {
    pages: 9,
    count: 219,
    pageSize: 25,
    pageSizes: [25, 50, 100],
    noun: { singular: "talaba", plural: "talabalar" },
    hrefFor: (p: number) => `/ops/students?p=${p}`,
    onPageSize: vi.fn(),
  };

  it("says which rows are shown and of how many, as lc-up does: '26–50 / 219 ta talaba', '25 tadan'", () => {
    render(<Pagination {...props} page={2} onPage={vi.fn()} />);
    expect(host.textContent).toContain("26–50 / 219 ta talaba");
    expect([...host.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["25 tadan", "50 tadan", "100 tadan"]);
    expect(host.querySelector("nav")?.getAttribute("aria-label")).toBe("Sahifalar");
    // The open page is filled, as lc-up's is.
    const open = host.querySelector('[aria-current="page"]')!;
    expect(open.textContent).toBe("2");
    expect(open.className).toContain("bg-ms-primary");
    expect(host.querySelector('a[aria-label="3-sahifa"]')).not.toBeNull();
  });

  it("groups big counts by spaces", () => {
    render(<Pagination {...props} count={12500} pages={500} page={1} onPage={vi.fn()} />);
    expect(host.textContent).toContain("1–25 / 12 500 ta talaba");
  });

  it("cannot step before the first page, and steps by a real link otherwise", () => {
    const onPage = vi.fn();
    render(<Pagination {...props} page={1} onPage={onPage} />);
    const prev = host.querySelector<HTMLButtonElement>('[aria-label="Oldingi sahifa"]')!;
    expect(prev.tagName).toBe("BUTTON");
    expect(prev.disabled).toBe(true);
    const next = host.querySelector<HTMLAnchorElement>('a[aria-label="Keyingi sahifa"]')!;
    expect(next.getAttribute("href")).toBe("/ops/students?p=2");
    act(() => next.click());
    expect(onPage).toHaveBeenCalledWith(2);
  });
});

describe("BulkBar", () => {
  it("counts the ticked rows and clears them", () => {
    const onClear = vi.fn();
    render(
      <BulkBar count={2} onClear={onClear}>
        <button type="button">Freeze</button>
      </BulkBar>,
    );
    const bar = host.querySelector('[role="toolbar"][aria-label="Ommaviy amallar"]')!;
    expect(bar.textContent).toContain("2 ta tanlandi");
    act(() => bar.querySelector<HTMLButtonElement>('button[aria-label="Tanlovni bekor qilish"]')!.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe("states", () => {
  it("an error names what failed and offers Qayta urinish; it is never an empty state", () => {
    const onRetry = vi.fn();
    render(<ErrorState what="talabalar ro'yxati" onRetry={onRetry} />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Xatolik yuz berdi: talabalar ro'yxati yuklanmadi.");
    expect(host.querySelector("button")?.textContent).toBe("Qayta urinish");
    act(() => host.querySelector("button")!.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
    act(() => root.render(<ErrorState onRetry={onRetry} />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Xatolik yuz berdi.");
  });

  it("says lc-up's 'Ma'lumot topilmadi' when an empty list names nothing else, red only in the admin console", () => {
    render(<EmptyState />);
    const title = host.querySelector("[data-empty] b")!;
    expect(title.textContent).toBe("Ma'lumot topilmadi");
    expect(title.className).toContain("[[data-ms-temp=admin]_&]:text-ms-critical");
    // The builder's look (no admin scope) keeps its icon and dark title.
    expect(title.className).toContain("text-ms-fg");
  });

  it("says it is still loading in words, politely", () => {
    render(<LoadingState />);
    const status = host.querySelector('[role="status"]')!;
    expect(status.textContent).toBe("Yuklanmoqda…");
    expect(status.getAttribute("aria-live")).toBe("polite");
  });

  it("an empty state says why and offers the next step", () => {
    render(<EmptyState title="No students match" detail="Try another search." action={<button type="button">Clear filters</button>} />);
    expect(host.textContent).toContain("No students match");
    expect(host.textContent).toContain("Clear filters");
  });
});

import { useState } from "react";
/**
 * lc-up's list parts in the admin console (console-uz/PLAN.md, owner 2026-12-02): "Jami: 0 so'm" in teal, one row of
 * filters with "Tozalash" at its end, a tab bar with an icon before each tab — and the builder's few shared words,
 * which stay English inside its own `ConsoleLangProvider`.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Archive, Wallet } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/ops/finance",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const { ConfirmDialog, ConsoleLangProvider, FilterRow, StatTile, Tabs, TotalLine } = await import("..");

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

describe("TotalLine", () => {
  it("says 'Jami: 35,000 so'm', the sum in lc-up's teal", () => {
    render(<TotalLine amount={35000} />);
    const line = host.querySelector("[data-total]")!;
    expect(line.textContent).toBe("Jami: 35,000 so'm");
    expect(line.querySelector("b")?.className).toContain("text-ms-total");
  });

  it("shows '…' while the list loads, never a zero, and takes any value", () => {
    render(<TotalLine amount={null} />);
    expect(host.textContent).toBe("Jami: …");
    act(() => root.render(<TotalLine value="573" />));
    expect(host.textContent).toBe("Jami: 573");
    act(() => root.render(<TotalLine label="Qarz" amount={-153846} />));
    expect(host.textContent).toBe("Qarz: −153,846 so'm");
  });
});

describe("FilterRow", () => {
  it("is one row of the page's inputs with Tozalash at its end", () => {
    const onClear = vi.fn();
    render(
      <FilterRow onClear={onClear}>
        <input aria-label="Sabab bo'yicha" />
        <input aria-label="Gacha" />
      </FilterRow>,
    );
    const row = host.querySelector('[role="group"][aria-label="Filtrlar"]')!;
    expect([...row.children].map((c) => c.getAttribute("aria-label") ?? c.textContent)).toEqual(["Sabab bo'yicha", "Gacha", "Tozalash"]);
    act(() => row.querySelector<HTMLButtonElement>("[data-filter-clear]")!.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("keeps its first fields in the row and the rest behind Filtrlar, every one still there", () => {
    render(
      <FilterRow onClear={() => {}} shown={2}>
        <input aria-label="Ism" />
        <input aria-label="Telefon" />
        <input aria-label="Guruh" />
        <input aria-label="Kurs" />
      </FilterRow>,
    );
    const more = host.querySelector<HTMLButtonElement>("[data-filter-more]")!;
    expect(more.textContent).toBe("Filtrlar");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    const folded = host.querySelector<HTMLElement>("[data-more-filters]")!;
    expect(folded.hidden).toBe(true);
    expect([...folded.querySelectorAll("input")].map((i) => i.getAttribute("aria-label"))).toEqual(["Guruh", "Kurs"]);
    act(() => more.click());
    expect(folded.hidden).toBe(false);
    expect(more.getAttribute("aria-expanded")).toBe("true");
  });

  it("opens the fold from the start while one of its fields is set, and counts them", () => {
    render(
      <FilterRow onClear={() => {}} shown={1} moreActive={1}>
        <input aria-label="Ism" />
        <input aria-label="Guruh" />
      </FilterRow>,
    );
    expect(host.querySelector("[data-filter-more]")!.textContent).toBe("Filtrlar (1)");
    expect(host.querySelector<HTMLElement>("[data-more-filters]")!.hidden).toBe(false);
  });

  it("greys Tozalash out when nothing is set", () => {
    render(
      <FilterRow onClear={() => {}} canClear={false}>
        <input aria-label="Ism" />
      </FilterRow>,
    );
    expect(host.querySelector<HTMLButtonElement>("[data-filter-clear]")!.disabled).toBe(true);
  });
});

describe("Tabs", () => {
  it("draws lc-up's icon before a tab's name, and underlines the open one", () => {
    render(
      <Tabs
        label="Moliya bo'limlari"
        value="expenses"
        onChange={() => {}}
        tabs={[
          { id: "expenses", label: "Xarajatlar", icon: Wallet },
          { id: "archive", label: "Arxiv", icon: Archive },
          { id: "plain", label: "Hisobotlar" },
        ]}
      />,
    );
    const tabs = [...host.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(["Xarajatlar", "Arxiv", "Hisobotlar"]);
    expect(tabs[0].querySelector("svg.lucide-wallet")?.getAttribute("aria-hidden")).toBe("true");
    expect(tabs[1].querySelector("svg.lucide-archive")).not.toBeNull();
    expect(tabs[2].querySelector("svg")).toBeNull();
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    // lc-up's look applies only inside the admin console: the open tab in primary over the 3 px line.
    expect(tabs[0].className).toContain("[[data-ms-temp=admin]_&]:text-ms-primary");
    expect(tabs[0].querySelector("span[aria-hidden]")?.className).toContain("h-[3px]");
    expect(host.querySelector('[role="tablist"]')?.className).toContain("[[data-ms-temp=admin]_&]:bg-ms-card");
  });
});

describe("Tabs with `more`", () => {
  // jsdom lays nothing out: each tab is 100 px and the row 360 px, so three fit beside "Yana" and the rest go under it.
  const ids = ["a", "b", "c", "d", "e", "f"] as const;
  const draw = (value: (typeof ids)[number], onChange = vi.fn()) =>
    render(<Tabs label="Bo'limlar" value={value} onChange={onChange} more="Yana" tabs={ids.map((id) => ({ id, label: id.toUpperCase() }))} />);
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "tab" ? 100 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "tablist" ? 360 : 0;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps one line: what does not fit goes under 'Yana', never onto a second row", () => {
    draw("a");
    const shown = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].filter((t) => !t.hidden).map((t) => t.textContent);
    expect(shown).toEqual(["A", "B"]);
    expect(host.querySelector('[role="tablist"]')?.className).not.toContain("flex-wrap");
    expect(host.querySelector('button[aria-label="Yana"], [data-tab-more] button')?.textContent).toBe("Yana");
  });

  it("always shows the open tab, and opens a hidden one from the menu", () => {
    const onChange = vi.fn();
    draw("f", onChange);
    const shown = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].filter((t) => !t.hidden).map((t) => t.textContent);
    expect(shown).toEqual(["A", "F"]);
    act(() => (host.querySelector("[data-tab-more] button") as HTMLButtonElement).click());
    const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((i) => i.textContent)).toEqual(["B", "C", "D", "E"]);
    act(() => items[2].click());
    expect(onChange).toHaveBeenCalledWith("d");
  });

  it("moves keyboard focus onto a tab the arrow key brings out from under 'Yana'", () => {
    function Live() {
      const [value, setValue] = useState<(typeof ids)[number]>("b");
      return <Tabs label="Bo'limlar" value={value} onChange={setValue} more="Yana" tabs={ids.map((id) => ({ id, label: id.toUpperCase() }))} />;
    }
    // A browser ignores focus() on a `hidden` button; jsdom does not, so the test teaches it to.
    const focus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement) {
      if (!this.hidden) focus.call(this);
    });
    render(<Live />);
    const tab = (label: string) => [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === label)!;
    expect(tab("C").hidden).toBe(true);
    act(() => tab("B").focus());
    act(() => tab("B").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(tab("C").hidden).toBe(false);
    expect(document.activeElement).toBe(tab("C"));
  });
});

describe("the builder's shared words", () => {
  const dialog = (lang?: "en") => {
    const node = (
      <ConfirmDialog open onClose={() => {}} title="?" icon="trash" confirmLabel="OK" typeToConfirm="DELETE" onConfirm={async () => {}}>
        <p>body</p>
      </ConfirmDialog>
    );
    return lang ? <ConsoleLangProvider lang={lang}>{node}</ConsoleLangProvider> : node;
  };

  it("are Uzbek in the admin console", () => {
    render(dialog());
    expect(document.body.textContent).toContain("Bekor qilish");
    expect(document.body.textContent).toContain("Tasdiqlash uchun DELETE deb yozing");
    act(() => root.render(<StatTile label="Savollar" state="error" onRetry={() => {}} />));
    expect(host.textContent).toContain("Yuklanmadi.");
    expect(host.textContent).toContain("Qayta urinish");
  });

  it("stay English in the builder", () => {
    render(dialog("en"));
    expect(document.body.textContent).toContain("Cancel");
    expect(document.body.textContent).toContain("Type DELETE to confirm");
    act(() =>
      root.render(
        <ConsoleLangProvider lang="en">
          <StatTile label="Questions" state="error" onRetry={() => {}} />
        </ConsoleLangProvider>,
      ),
    );
    expect(host.textContent).toContain("Couldn’t load it.");
    expect(host.textContent).toContain("Retry");
  });
});

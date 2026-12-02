/**
 * /ops/assignments in the console's look: it says the work moved to the Teacher Portal, and its one link goes to
 * the portal's classrooms.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const { default: Page } = await import("../page");

let host: HTMLElement;
let root: Root;

beforeEach(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("Assignments moved", () => {
  it("says where assignments went, and links there", () => {
    expect(host.querySelector("h1")!.textContent).toBe("Uy vazifalari O'qituvchi portaliga ko'chirildi");
    expect(host.textContent).toContain(
      "Endi o'qituvchilar guruh topshiriqlarini (uy vazifalari, testlar, past paperlar, midtermlar) o'z guruh sahifasida yaratadi va boshqaradi. Admin faqat nazorat qiladi.",
    );
    const link = host.querySelector("a")!;
    expect(link.textContent?.trim()).toBe("O'qituvchi portalini ochish");
    const base = process.env.NEXT_PUBLIC_TEACHER_PORTAL_URL || "https://teacher.mastersat.uz";
    expect(link.getAttribute("href")).toBe(`${base}/teacher/classrooms`);
  });
});

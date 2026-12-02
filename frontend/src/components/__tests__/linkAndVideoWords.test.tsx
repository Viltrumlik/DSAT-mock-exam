/**
 * MultiLinkInput and LessonVideoField are shared by the teacher portal's AssignmentForm and the admin console's
 * journal editors. The teacher portal passes no words and must read as it always has, in English; the admin
 * console (Uzbek only) passes its own.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import LessonVideoField from "@/components/LessonVideoField";
import MultiLinkInput from "@/components/MultiLinkInput";
import { LINK_INPUT_UZ, VIDEO_FIELD_UZ } from "@/features/journals/journalParts";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const noop = () => {};
const ticket = async () => ({ key: "k", upload_url: "https://upload.test", headers: {} }) as never;
const LINKS = [{ url: "https://example.com/a", label: "Slides" }];

function renderBoth(uzbek: boolean) {
  act(() =>
    root.render(
      <>
        <MultiLinkInput value={LINKS} onChange={noop} words={uzbek ? LINK_INPUT_UZ : undefined} />
        <LessonVideoField
          url=""
          onUrlChange={noop}
          videoKey={null}
          onVideoKeyChange={noop}
          removed={false}
          onRemovedChange={noop}
          existingUrl="https://videos.test/lesson.mp4"
          requestUpload={ticket}
          words={uzbek ? VIDEO_FIELD_UZ : undefined}
        />
      </>,
    ),
  );
}

describe("the shared link list and lesson video field", () => {
  it("keep their English when the caller passes no words (the teacher portal)", () => {
    renderBoth(false);
    const name = host.querySelector<HTMLInputElement>('input[type="text"]')!;
    expect(name.placeholder).toBe("Name (optional)");
    expect(name.getAttribute("aria-label")).toBe("Link name");
    expect(host.querySelector('[aria-label="Remove link"]')).not.toBeNull();
    expect(host.textContent).toContain("Add another link");
    expect(host.textContent).toContain("Upload from computer");
    expect(host.textContent).toContain("up to 2.0 GB");
    expect(host.textContent).toContain("Current video");
    expect(host.textContent).toContain("Remove video");
    expect(host.querySelector<HTMLInputElement>('input[id="video-url"]')!.placeholder).toBe(
      "…or paste a YouTube, Vimeo, Loom, or Google Drive link",
    );
  });

  it("speak Uzbek when the admin console passes its words", () => {
    renderBoth(true);
    const name = host.querySelector<HTMLInputElement>('input[type="text"]')!;
    expect(name.placeholder).toBe("Nomi (ixtiyoriy)");
    expect(name.getAttribute("aria-label")).toBe("Havola nomi");
    expect(host.querySelector('[aria-label="Havolani olib tashlash"]')).not.toBeNull();
    expect(host.textContent).toContain("Yana havola qo'shish");
    expect(host.textContent).toContain("Kompyuterdan yuklash");
    expect(host.textContent).toContain("2.0 GB gacha");
    expect(host.textContent).toContain("Joriy video");
    expect(host.textContent).toContain("Videoni olib tashlash");
    expect(host.querySelector<HTMLInputElement>('input[id="video-url"]')!.placeholder).toBe(
      "…yoki YouTube, Vimeo, Loom yoki Google Drive havolasini qo'ying",
    );
    expect(host.textContent).not.toContain("Add another link");
  });
});

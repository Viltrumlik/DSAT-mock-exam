/**
 * The session's homework editor in the console's look: the brief, the picked content (cart), the content tabs
 * (Pastpapers / Assessments / Vocabulary / Submission) with their searches, filters and empty states, the ready
 * line, and Save with the same payload — a refusal shows the server's words, or the editor's own.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = { get: vi.fn(), lesson: vi.fn(), contentOptions: vi.fn(), saveLesson: vi.fn(), videoUploadUrl: vi.fn() };
const routerPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
  usePathname: () => "/ops/journals/3/lessons/12",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/features/journals/api", () => ({
  journalsApi: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (api as Record<string, (...x: unknown[]) => unknown>)[k](...a) }),
}));

const { default: JournalLessonEditor } = await import("../JournalLessonEditor");

const JOURNAL = { id: 3, subject: "ENGLISH", subject_label: "English", level: "middle", level_label: "Middle", display_title: "English Middle" };
function lesson(over: Record<string, unknown> = {}) {
  return {
    id: 12,
    journal_id: 3,
    lesson_number: 2,
    lesson_type: "HOMEWORK",
    status: "DRAFT",
    title: "",
    instructions: "",
    external_url: "",
    external_urls: [],
    external_url_labels: [],
    video_url: "",
    video_file_url: null,
    allow_file_upload: false,
    practice_scope: "BOTH",
    practice_test_ids: [],
    practice_test_pack_ids: [],
    vocabulary_set_ids: [],
    assessments: [],
    attachment_urls: [],
    midterm: null,
    ...over,
  };
}
const OPTIONS = {
  subject: "ENGLISH",
  level: "middle",
  practice_tests: [],
  practice_test_packs: [],
  assessment_sets: [
    { id: 31, title: "Inference drill", subject: "english", source: "SQB", category: "Reading", description: "", question_count: 12 },
    { id: 32, title: "Grammar set", subject: "english", source: "EXTERNAL", category: "", description: "", question_count: 8 },
  ],
  vocabulary_sections: [
    { id: 1, title: "College Panda", sets: [{ id: 101, title: "Set 1", word_count: 25 }, { id: 102, title: "Set 2", word_count: 20 }] },
  ],
};

let host: HTMLElement;
let root: Root;

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}
async function render() {
  await act(async () => {
    root.render(<JournalLessonEditor journalId={3} lessonId={12} />);
  });
  await settle();
}
async function click(el: Element) {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
}
async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}
async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
const buttonIn = (el: ParentNode, words: string) =>
  Array.from(el.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim().startsWith(words))!;
const tab = (name: string) =>
  Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((b) => b.textContent?.trim() === name)!;
const panel = () => host.querySelector<HTMLElement>('[role="tabpanel"]')!;
const card = (title: string) =>
  Array.from(panel().querySelectorAll<HTMLButtonElement>("button[aria-pressed]")).find((b) => b.textContent?.includes(title))!;
const cart = () => Array.from(host.querySelectorAll<HTMLElement>("li[data-cart]")).map((li) => li.textContent);
const title = () => host.querySelector<HTMLInputElement>("#jl-title")!;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  for (const f of [...Object.values(api), routerPush]) f.mockReset();
  api.get.mockResolvedValue(JOURNAL);
  api.lesson.mockResolvedValue(lesson());
  api.contentOptions.mockResolvedValue(OPTIONS);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("loading", () => {
  it("shows the brief, the empty cart and the scoped assessments", async () => {
    await render();
    expect(api.contentOptions).toHaveBeenCalledWith("ENGLISH", "middle", 12);
    expect(host.querySelector("h1")!.textContent).toBe("2-dars uy vazifasi");
    expect(host.textContent).toContain("English Middle");
    expect(host.textContent).toContain("Qoralama");
    expect(host.querySelector('label[for="jl-title"]')!.textContent).toBe("Sarlavha");
    expect(host.querySelector('label[for="jl-inst"]')!.textContent).toBe("Ko'rsatmalar *");
    expect(host.textContent).toContain("Talabalarga nima qilish kerakligini aniq yozing — bu asosiy topshiriq matni.");
    expect(host.textContent).toContain("Muddati — keyingi dars");
    expect(host.textContent).toContain("Hali hech narsa tanlanmagan. Kutubxonadan test yoki past paper qo'shing.");
    expect(host.textContent).toContain("0 ta tanlandi");
    expect(host.textContent).toContain("Talabalar uchun ko'rsatma yozing.");

    expect(Array.from(host.querySelectorAll('[role="tab"]')).map((t) => t.textContent?.trim())).toEqual([
      "Past paperlar",
      "Testlar",
      "Lug'at",
      "Topshirish",
    ]);
    expect(tab("Testlar").getAttribute("aria-selected")).toBe("true");
    expect(card("Inference drill").textContent).toContain("SQB");
    expect(card("Inference drill").textContent).toContain("Reading");
    expect(card("Inference drill").textContent).toContain("12 ta savol");
    expect(panel().textContent).toContain("Faqat Middle english to'plamlari ko'rsatilgan — materiallar shu jurnal darajasiga moslangan.");
    // The sources in the console's Uzbek; publishers' names stay names.
    expect(Array.from(panel().querySelectorAll('select[aria-label="Manba"] option')).map((o) => o.textContent)).toEqual([
      "Barcha manbalar",
      "SQB",
      "SAToplam",
      "Tashqi manba",
    ]);
  });

  it("says when the lesson could not load, with the way back", async () => {
    api.lesson.mockRejectedValue(new Error("down"));
    await render();
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Xatolik yuz berdi: dars yuklanmadi.");
    await click(buttonIn(host, "Jurnalga qaytish"));
    expect(routerPush).toHaveBeenCalledWith("/ops/journals/3");
  });
});

describe("picking content", () => {
  it("adds an assessment to the cart and names the homework after it, and removes it again", async () => {
    await render();
    await click(card("Inference drill"));
    expect(card("Inference drill").getAttribute("aria-pressed")).toBe("true");
    expect(cart()).toEqual(["Inference drillReading · 12 ta savol"]);
    expect(title().value).toBe("Inference drill");
    expect(host.textContent).toContain("1 ta tanlandi");

    await click(host.querySelector('[aria-label="Olib tashlash: Inference drill"]')!);
    expect(cart()).toEqual([]);
    expect(card("Inference drill").getAttribute("aria-pressed")).toBe("false");
  });

  it("searches and filters the assessments, and says when none match", async () => {
    await render();
    await type(panel().querySelector<HTMLInputElement>('input[placeholder="Qidirish…"]')!, "grammar");
    expect(card("Grammar set")).toBeDefined();
    expect(card("Inference drill")).toBeUndefined();
    await type(panel().querySelector<HTMLInputElement>('input[placeholder="Qidirish…"]')!, "");
    await choose(panel().querySelector<HTMLSelectElement>('select[aria-label="Manba"]')!, "SQB");
    expect(card("Inference drill")).toBeDefined();
    expect(card("Grammar set")).toBeUndefined();
    await type(panel().querySelector<HTMLInputElement>('input[placeholder="Qidirish…"]')!, "zzz");
    expect(panel().textContent).toContain("Test to'plamlari topilmadi");
    expect(panel().textContent).toContain("middle english to'plamlarini Builder'da yarating.");
  });

  it("shows the pastpapers' empty state", async () => {
    await render();
    await click(tab("Past paperlar"));
    expect(panel().textContent).toContain("Ma'lumot topilmadi");
    expect(panel().textContent).toContain("Qidiruv yoki filtrlarni tozalab ko'ring.");
    expect(panel().querySelector('[role="radiogroup"][aria-label="Mintaqa"]')).not.toBeNull();
  });

  it("dates a pastpaper card in the console's Uzbek", async () => {
    api.contentOptions.mockResolvedValue({
      ...OPTIONS,
      practice_tests: [
        { id: 51, title: "March 2024 US", subject: "READING_WRITING", form_type: "US", label: "A", practice_date: "2024-03-09", collection_name: "" },
      ],
    });
    await render();
    await click(tab("Past paperlar"));
    expect(card("March 2024 US").textContent).toContain("9-mart, 2024");
    expect(card("March 2024 US").textContent).not.toContain("March 9, 2024");
  });

  it("picks vocabulary sets section by section", async () => {
    await render();
    await click(tab("Lug'at"));
    const section = panel().querySelector<HTMLButtonElement>('button[data-vocab-section="1"]')!;
    expect(section.textContent).toContain("2 ta to'plam · 45 ta so'z");
    await click(section);
    await click(panel().querySelector('button[data-vocab-set="101"]')!);
    expect(panel().textContent).toContain("2 tadan 1 tasi tanlandi");
    await click(buttonIn(panel(), "Barcha bo'limlar"));
    expect(panel().querySelector('button[data-vocab-section="1"]')!.textContent).toContain("1 ta tanlandi");
    expect(host.textContent).toContain("Talabalar uchun ko'rsatma yozing.");
  });
});

describe("saving", () => {
  it("saves the same payload and goes back to the journal", async () => {
    api.saveLesson.mockResolvedValue(lesson());
    await render();
    await click(card("Inference drill"));
    await type(host.querySelector<HTMLTextAreaElement>("#jl-inst")!, "Do the drill.");
    expect(host.textContent).toContain("Saqlashga tayyor.");
    await click(tab("Lug'at"));
    await click(panel().querySelector('button[data-vocab-section="1"]')!);
    await click(panel().querySelector('button[data-vocab-set="102"]')!);
    await click(tab("Topshirish"));
    // The shared link list and video field, in the words the console passes them.
    expect(panel().textContent).toContain("Yana havola qo'shish");
    expect(panel().textContent).toContain("Kompyuterdan yuklash");
    expect(panel().textContent).not.toContain("Add another link");
    const toggle = panel().querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    await click(buttonIn(host, "Darsni saqlash"));
    expect(api.saveLesson).toHaveBeenCalledTimes(1);
    expect(api.saveLesson).toHaveBeenCalledWith(3, 12, {
      title: "Inference drill",
      instructions: "Do the drill.",
      external_urls: [],
      external_url_labels: [],
      video_url: "",
      allow_file_upload: true,
      practice_scope: "ENGLISH",
      assessment_set_ids: [31],
      vocabulary_set_ids: [102],
      practice_test_ids: [],
      practice_test_pack_ids: [],
    });
    expect(routerPush).toHaveBeenCalledWith("/ops/journals/3");
  });

  it("says what the file switch alone needs", async () => {
    await render();
    await type(host.querySelector<HTMLTextAreaElement>("#jl-inst")!, "Do it.");
    expect(host.textContent).toContain("Material yoki fayl qo'shing yoki fayl topshirishni yoqing.");
    await click(tab("Topshirish"));
    await click(panel().querySelector('[role="switch"]')!);
    expect(host.textContent).toContain("Saqlashga tayyor.");
  });

  it("shows a refusal in the server's words, or its own", async () => {
    api.saveLesson.mockRejectedValueOnce({ response: { status: 400, data: { detail: "Instructions are required." } } });
    await render();
    await click(buttonIn(host, "Darsni saqlash"));
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Instructions are required.");
    api.saveLesson.mockRejectedValueOnce(new Error("down"));
    await click(buttonIn(host, "Darsni saqlash"));
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Xatolik yuz berdi: dars saqlanmadi.");
    expect(routerPush).not.toHaveBeenCalled();
  });

  it("cancels back to the journal", async () => {
    await render();
    await click(buttonIn(host, "Bekor qilish"));
    expect(routerPush).toHaveBeenCalledWith("/ops/journals/3");
    expect(api.saveLesson).not.toHaveBeenCalled();
  });
});

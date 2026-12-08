/**
 * Eslatmalar (owner 2026-12-04): a student's Eslatma tab and a group's Izohlar read the notes newest first with who
 * wrote them and when, add one from the box, and take one off only where the server says the viewer may; the student
 * card's ESLATMA shows the latest and its flag adds one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, button, click, dialog, hasButton, mount, refusal, setUp, tearDown, text, type } from "@/features/finance/salaries/__tests__/harness";

const get = vi.fn();
const post = vi.fn();
const del = vi.fn();
vi.mock("@/lib/api", () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    put: vi.fn(),
    patch: vi.fn(),
    delete: (...a: unknown[]) => del(...a),
  },
}));

const { NotesPanel, NoteCard } = await import("../NotesPanel");

const MINE = { id: 2, text: "Onasi qo'ng'iroq qildi\nkeyingi hafta to'laydi", author: "Aziza Karimova", created_at: "2026-12-04T10:05:00+05:00", can_delete: true };
const THEIRS = { id: 1, text: "ertaga keladi", author: "Bekzod", created_at: "2026-12-03T09:00:00+05:00", can_delete: false };

beforeEach(() => {
  setUp();
  get.mockReset();
  post.mockReset();
  del.mockReset();
});
afterEach(tearDown);

describe("NotesPanel", () => {
  it("lists the notes newest first with IZOH, HODIM, VAQT, and a bin only on the ones the viewer may take off", async () => {
    answerGets(get, { "/office/notes/?student=7": { rows: [MINE, THEIRS] } });
    await mount(<NotesPanel owner={{ student: 7 }} title="Eslatmalar" />);
    const heads = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toEqual(["T/R", "Izoh", "Hodim", "Vaqt", "O'chirish"]);
    const rows = [...document.querySelectorAll("tbody tr")];
    expect(rows.map((r) => r.children[1].textContent)).toEqual([MINE.text, THEIRS.text]);
    expect(rows[0].children[2].textContent).toBe("Aziza Karimova");
    expect(rows[0].children[3].textContent).toContain("2026");
    expect(rows[0].querySelector("button")).not.toBeNull();
    expect(rows[1].querySelector("button")).toBeNull();
  });

  it("adds a group's note from the box and empties it", async () => {
    answerGets(get, { "/office/notes/?classroom=45": { rows: [] } });
    post.mockResolvedValue({ data: { ...MINE, id: 9, text: "Xona 301" } });
    await mount(<NotesPanel owner={{ classroom: 45 }} title="Izohlar" />);
    expect(button("Qo'shish").disabled).toBe(true);
    await type("Yangi eslatma", "  Xona 301 ");
    await click(button("Qo'shish"));
    expect(post).toHaveBeenCalledWith("/office/notes/", { classroom: 45, text: "Xona 301" });
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("");
  });

  it("shows the server's refusal and keeps the text", async () => {
    answerGets(get, { "/office/notes/?student=7": { rows: [] } });
    post.mockRejectedValue(refusal(400, "Ko'pi bilan 500 ta belgi bo'lsin."));
    await mount(<NotesPanel owner={{ student: 7 }} title="Eslatmalar" />);
    await type("Yangi eslatma", "uzun");
    await click(button("Qo'shish"));
    expect(text()).toContain("Ko'pi bilan 500 ta belgi bo'lsin.");
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("uzun");
  });

  it("asks before taking a note off, then deletes it", async () => {
    answerGets(get, { "/office/notes/?student=7": { rows: [MINE] } });
    del.mockResolvedValue({ data: null });
    await mount(<NotesPanel owner={{ student: 7 }} title="Eslatmalar" />);
    await click(document.querySelector<HTMLButtonElement>("tbody tr button")!);
    expect(dialog().textContent).toContain("Eslatmani o'chirasizmi?");
    expect(del).not.toHaveBeenCalled();
    await click(button("O'chirish", dialog()));
    expect(del).toHaveBeenCalledWith("/office/notes/2/");
  });

  it("a failed read is an error, not an empty list", async () => {
    answerGets(get, { "/office/notes/?student=7": refusal(500, "x") });
    await mount(<NotesPanel owner={{ student: 7 }} title="Eslatmalar" />);
    expect(text()).toContain("eslatmalar yuklanmadi");
    expect(document.querySelector("tbody")).toBeNull();
  });
});

describe("NoteCard", () => {
  it("shows the latest note with its author, opens all of them, and the flag adds one", async () => {
    answerGets(get, { "/office/notes/?student=7": { rows: [MINE, THEIRS] } });
    post.mockResolvedValue({ data: MINE });
    const openAll = vi.fn();
    await mount(<NoteCard studentId={7} onOpenAll={openAll} />);
    const card = document.querySelector('section[aria-label="Eslatma"]')!;
    expect(card.textContent).toContain("keyingi hafta to'laydi");
    expect(card.textContent).toContain("Aziza Karimova");
    expect(card.textContent).not.toContain("ertaga keladi");
    await click(button("Hammasi (2)"));
    expect(openAll).toHaveBeenCalled();

    await click(button("Eslatma qo'shish"));
    await type("Eslatma", "Telefon o'zgardi", dialog());
    await click(button("Qo'shish", dialog()));
    expect(post).toHaveBeenCalledWith("/office/notes/", { student: 7, text: "Telefon o'zgardi" });
    expect(hasButton("Bekor qilish")).toBe(false);
  });

  it("with no notes shows only the heading and the flag", async () => {
    answerGets(get, { "/office/notes/?student=7": { rows: [] } });
    await mount(<NoteCard studentId={7} />);
    expect(document.querySelector('section[aria-label="Eslatma"]')?.textContent).toBe("Eslatma");
  });
});

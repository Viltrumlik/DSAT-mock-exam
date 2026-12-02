import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The post form. What is worth pinning: it counts against the limit Telegram will apply, it
 * asks first and names how many groups, and a picture turns the body into a multipart form.
 */

const save = vi.fn();
const confirmSpy = vi.fn();

const GROUPS = [
  { id: 1, name: "Senior G1 Math", subject: "MATH", level: "senior", chat_id: "-1001" },
  { id: 2, name: "Junior G2 Math", subject: "MATH", level: "junior", chat_id: "-1002" },
  { id: 3, name: "Senior G3 English", subject: "ENGLISH", level: "senior", chat_id: "-1003" },
  { id: 4, name: "Senior G4 English", subject: "ENGLISH", level: "senior", chat_id: "-1003" },
];
let groupsEnabled = true;

vi.mock("@/features/ops/telegram-posts/telegramPostsHooks", () => ({
  useSavePost: () => ({ mutate: save, isPending: false }),
  useTelegramGroups: () => ({ data: { enabled: groupsEnabled, groups: GROUPS } }),
}));

const { PostForm } = await import("@/features/ops/telegram-posts/PostForm");
type FormPost = NonNullable<React.ComponentProps<typeof PostForm>["post"]>;

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label)!;
/** The control a visible label is bound to — what a click on the label focuses. */
const controlOf = (label: string) =>
  Array.from(document.body.querySelectorAll("label")).find((l) => l.textContent?.trim() === label)!.control;
const radio = (label: string) =>
  Array.from(document.body.querySelectorAll("label")).find((l) => l.textContent?.trim() === label)!.querySelector("input")!;

async function typeMessage(value: string) {
  const area = document.body.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function choosePicture() {
  const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(["png"], "mock.png", { type: "image/png" });
  await act(async () => {
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  return file;
}

async function render(post: FormPost | null = null) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<PostForm post={post} onClose={vi.fn()} />));
}

function weeklyPost(over: Record<string, unknown> = {}): FormPost {
  return {
    id: 7, kind: "MANUAL", text: "Ertaga mock!", preview: "Ertaga mock!", image_url: null,
    button_text: "", button_url: "", subjects: [], levels: [], classroom_ids: [],
    when: "WEEKLY", send_at: null, weekdays: [5], time_of_day: "18:00:00", is_paused: false, deleted_at: null,
    event_id: null, event_title: "", created_at: "2026-10-17T10:00:00+05:00", audience_label: "All groups",
    next_send_at: "2026-10-24T18:00:00+05:00", last_run: null, state: "scheduled", runs: [],
    ...over,
  } as FormPost;
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  confirmSpy.mockReturnValue(true);
  vi.stubGlobal("confirm", confirmSpy);
  groupsEnabled = true;
  save.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("PostForm", () => {
  it("counts against 4096, and against 1024 once a picture is chosen", async () => {
    await render();
    await typeMessage("Ertaga mock!");
    expect(text()).toContain("12/4096 belgi");
    await choosePicture();
    expect(text()).toContain("12/1024 belgi");
  });

  it("asks first, naming how many groups — one per chat", async () => {
    await render();
    await typeMessage("Ertaga mock!");
    await act(async () => button("Hozir joylash").click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Bu post hozir 3 ta Telegram guruhga joylansinmi?");
    const body = save.mock.calls[0][0].body;
    expect(body).toMatchObject({ text: "Ertaga mock!", when: "NOW", subjects: [], levels: [], classroom_ids: [] });
  });

  it("sends nothing when the confirm is declined", async () => {
    confirmSpy.mockReturnValue(false);
    await render();
    await typeMessage("Ertaga mock!");
    await act(async () => button("Hozir joylash").click());
    expect(save).not.toHaveBeenCalled();
  });

  it("will not schedule a weekly post with no day", async () => {
    await render();
    await typeMessage("Ertaga mock!");
    await act(async () => radio("Har hafta").click());
    await act(async () => button("Rejalashtirish").click());
    expect(text()).toContain("Kamida bitta kunni tanlang.");
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("sends a picture as multipart, with the lists as JSON strings", async () => {
    await render();
    await typeMessage("Ertaga mock!");
    const file = await choosePicture();
    await act(async () => button("Hozir joylash").click());
    const body = save.mock.calls[0][0].body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("subjects")).toBe("[]");
    expect(body.get("image")).toBe(file);
  });

  it("warns when posting is switched off on the server, and not otherwise", async () => {
    await render();
    expect(text()).not.toContain("post joylash o'chirilgan");
    await act(async () => root.unmount());
    container.remove();

    groupsEnabled = false;
    await render();
    expect(text()).toContain(
      "Bu serverda post joylash o'chirilgan — “Hozir” postlari rad etiladi; rejalashtirilgan postlar yoqilgach o'z vaqtida chiqadi.",
    );
  });

  it("shows the server's reason when a save is refused", async () => {
    save.mockImplementation((_vars: unknown, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: { code: "already_ran", detail: "This post has already run — its timing can't change." } } }),
    );
    await render();
    await typeMessage("Ertaga mock!");
    await act(async () => button("Hozir joylash").click());
    expect(text()).toContain("This post has already run — its timing can't change.");
  });

  it("joins the field errors of a refused save", async () => {
    save.mockImplementation((_vars: unknown, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: { button_url: ["Enter a valid URL."], text: ["Too long."] } } }),
    );
    await render();
    await typeMessage("Ertaga mock!");
    await act(async () => button("Hozir joylash").click());
    expect(text()).toContain("Enter a valid URL. Too long.");
  });

  it("says a plain sentence, not the body's letters, when the refusal is not JSON", async () => {
    save.mockImplementation((_vars: unknown, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: "<html>413 Request Entity Too Large</html>" } }),
    );
    await render();
    await typeMessage("Ertaga mock!");
    await act(async () => button("Hozir joylash").click());
    expect(text()).toContain("Saqlanmadi. Qayta urinib ko'ring.");
    expect(text()).not.toContain("< h t m l >");
    expect(text()).not.toContain("413");
  });

  it("binds each label to the control it names", async () => {
    await render();
    expect(controlOf("Xabar")).toBe(document.body.querySelector("textarea"));
    expect(controlOf("Rasm")).toBe(document.body.querySelector('input[type="file"]'));
    expect(controlOf("Tugma matni")?.tagName).toBe("INPUT");
    expect(controlOf("Tugma havolasi")?.tagName).toBe("INPUT");
    expect(controlOf("Tugma matni")).not.toBe(controlOf("Tugma havolasi"));
    await act(async () => radio("Bir marta, belgilangan vaqtda").click());
    expect(controlOf("Chiqish vaqti")).toBe(document.body.querySelector('input[type="datetime-local"]'));
  });

  it("says the send time is read on Tashkent's clock", async () => {
    await render();
    expect(text()).not.toContain("Toshkent vaqti.");
    await act(async () => radio("Bir marta, belgilangan vaqtda").click());
    expect(text()).toContain("Toshkent vaqti.");
    expect(text()).not.toContain("Your device's time.");
  });

  it("lets a post that has not run change its timing", async () => {
    await render(weeklyPost());
    expect(radio("Hozir").disabled).toBe(false);
    expect(radio("Bir marta, belgilangan vaqtda").disabled).toBe(false);
    expect(radio("Har hafta").disabled).toBe(false);
    expect(text()).not.toContain("Bu post allaqachon ishlagan");
  });

  it("locks the timing of a post that has already run, but not the rest", async () => {
    await render(
      weeklyPost({ last_run: { run_on: "2026-10-17", total: 26, sent: 26, failed: 0, missed: 0, pending: 0, deleted: 0, uncertain: 0 } }),
    );
    expect(text()).toContain("Bu post allaqachon ishlagan — vaqtini o'zgartirib bo'lmaydi.");
    expect(radio("Hozir").disabled).toBe(true);
    expect(radio("Bir marta, belgilangan vaqtda").disabled).toBe(true);
    expect(radio("Har hafta").disabled).toBe(true);
    // Which days and what time a weekly post goes out stays editable; only the kind of timing is fixed.
    const days = Array.from(document.body.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    expect(days.length).toBeGreaterThan(0);
    expect(days.every((d) => !d.disabled)).toBe(true);
    expect(document.body.querySelector<HTMLInputElement>('input[type="time"]')!.disabled).toBe(false);
    expect(document.body.querySelector<HTMLTextAreaElement>("textarea")!.disabled).toBe(false);
  });

  it("saves an edit of a post that has run, keeping its timing kind", async () => {
    await render(
      weeklyPost({ last_run: { run_on: "2026-10-17", total: 26, sent: 26, failed: 0, missed: 0, pending: 0, deleted: 0, uncertain: 0 } }),
    );
    await act(async () => button("Rejalashtirish").click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Bu post 3 ta Telegram guruh uchun rejalashtirilsinmi?");
    expect(save.mock.calls[0][0]).toMatchObject({ id: 7, body: { when: "WEEKLY", weekdays: [5] } });
  });
});

/**
 * The list shows a scheduled post at Tashkent's hour (#364); its edit form has to agree. On a
 * device three hours behind (Europe/Kyiv in November) it used to show a 16:00 post as 13:00 and
 * to save a typed 16:00 as 19:00 Tashkent.
 */
describe("PostForm on a device outside Tashkent", () => {
  const FOUR_PM = "2026-11-09T16:00:00+05:00";
  let savedTz: string | undefined;

  beforeAll(() => {
    savedTz = process.env.TZ;
    process.env.TZ = "Europe/Kyiv";
  });

  afterAll(() => {
    if (savedTz === undefined) delete process.env.TZ;
    else process.env.TZ = savedTz;
  });

  it("really is on the other clock — otherwise nothing below proves anything", () => {
    expect(new Date(FOUR_PM).getHours()).toBe(13);
  });

  it("edits a 16:00 post as 16:00 and saves it untouched as 16:00", async () => {
    await render(weeklyPost({ when: "ONCE", send_at: FOUR_PM, weekdays: [], time_of_day: null }));
    const field = controlOf("Chiqish vaqti") as HTMLInputElement;
    expect(field.value).toBe("2026-11-09T16:00");

    await act(async () => button("Rejalashtirish").click());
    expect(save.mock.calls[0][0]).toMatchObject({
      id: 7, body: { when: "ONCE", send_at: "2026-11-09T11:00:00.000Z" },
    });
  });
});

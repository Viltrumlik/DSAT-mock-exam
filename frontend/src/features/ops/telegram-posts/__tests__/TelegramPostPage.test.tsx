import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

/** A post's page: who got it, what failed, and the buttons that act on exactly that. */

const useTelegramPost = vi.fn();
const act_ = vi.fn();
const confirmSpy = vi.fn();
let actionPending = false;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("@/features/ops/telegram-posts/telegramPostsHooks", () => ({
  useTelegramPost: (id: number) => useTelegramPost(id),
  usePostAction: () => ({ mutate: act_, isPending: actionPending }),
  useSavePost: () => ({ mutate: vi.fn(), isPending: false }),
  useTelegramGroups: () => ({ data: { enabled: true, groups: [] } }),
}));

const { TelegramPostPage } = await import("@/features/ops/telegram-posts/TelegramPostPage");

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

function run(sent: number, failed: number, missed = 0, uncertain = 0) {
  return { run_on: "2026-10-17", total: sent + failed + missed, sent, failed, missed, pending: 0, deleted: 0, uncertain };
}

function detail(over: Record<string, unknown> = {}) {
  return {
    id: 7, kind: "MANUAL", text: "Ertaga mock!", preview: "Ertaga mock!", image_url: null,
    button_text: "", button_url: "", subjects: [], levels: [], classroom_ids: [],
    when: "WEEKLY", send_at: null, weekdays: [5], time_of_day: "18:00:00", is_paused: false, deleted_at: null,
    event_id: null, event_title: "", created_at: "2026-10-17T10:00:00+05:00", audience_label: "All groups",
    next_send_at: "2026-10-24T18:00:00+05:00",
    last_run: run(1, 1),
    state: "failed",
    runs: [{
      run_on: "2026-10-17",
      deliveries: [
        { id: 1, chat_id: "-1001", group_names: "Senior G1 Math", status: "SENT", error: "", sent_at: hoursAgo(1), attempts: 1 },
        { id: 2, chat_id: "-1002", group_names: "Junior G2 Math", status: "FAILED", error: "403: Forbidden: bot was kicked", sent_at: null, attempts: 1 },
      ],
    }],
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);

async function render(id = 7) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<TelegramPostPage id={id} />));
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  confirmSpy.mockReturnValue(true);
  vi.stubGlobal("confirm", confirmSpy);
  actionPending = false;
  act_.mockReset();
  useTelegramPost.mockReturnValue({ data: detail(), isPending: false, isError: false, refetch: vi.fn() });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("TelegramPostPage", () => {
  it("lists every group of the run, with the reason a send failed", async () => {
    await render();
    expect(text()).toContain("Senior G1 Math");
    expect(text()).toContain("Junior G2 Math");
    expect(text()).toContain("403: Forbidden: bot was kicked");
  });

  it("names a post that goes out now without an empty slot in its header", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ when: "NOW", weekdays: [], time_of_day: null, next_send_at: null }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(text()).toContain("Hozir · All groups");
    expect(text()).not.toContain("·  ·");
  });

  it("retries only when something failed", async () => {
    await render();
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(act_.mock.calls[0][0]).toBe("retry");
    useTelegramPost.mockReturnValue({
      data: detail({ last_run: run(2, 0), state: "scheduled" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await act(async () => root.render(<TelegramPostPage id={7} />));
    expect(button("Yuborilmaganlarni qayta yuborish")).toBeUndefined();
  });

  it("asks before retrying, naming how many groups failed — and sends nothing if declined", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ last_run: run(24, 2), state: "failed" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Bu post 2 ta Telegram guruhga qayta yuborilsinmi?");
    expect(act_.mock.calls[0][0]).toBe("retry");

    act_.mockClear();
    confirmSpy.mockReturnValue(false);
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(act_).not.toHaveBeenCalled();
  });

  it("asks to retry only the groups that certainly did not get it, and says how many it leaves alone", async () => {
    useTelegramPost.mockReturnValue({
      // 3 failed, 1 of them uncertain: it may already be in its group, so it is not resent.
      data: detail({ last_run: run(23, 3, 0, 1), state: "failed" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toBe(
      "Bu post 2 ta Telegram guruhga qayta yuborilsinmi? 1 tasida post allaqachon bo'lishi mumkin, ularga qayta yuborilmaydi — qo'lda tekshiring.",
    );
    expect(act_.mock.calls[0][0]).toBe("retry");
  });

  it("asks without the warning when every failure is certain", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ last_run: run(24, 2, 0, 0), state: "failed" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toBe("Bu post 2 ta Telegram guruhga qayta yuborilsinmi?");
  });

  it("does nothing, and says why, when every failure may already be in its group", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ last_run: run(24, 2, 0, 2), state: "failed" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(act_).not.toHaveBeenCalled();
    expect(text()).toContain("Qayta yuboriladigan narsa yo'q — yuborilmagan guruhlarda post allaqachon bo'lishi mumkin. Ularni qo'lda tekshiring.");
  });

  it("reports the failures a retry left alone", async () => {
    act_.mockImplementation((_action: string, opts: { onSuccess: (d: unknown) => void }) =>
      opts.onSuccess({ result: { queued: 2, uncertain: 1 }, post: detail() }),
    );
    useTelegramPost.mockReturnValue({
      data: detail({ last_run: run(23, 3, 0, 1), state: "failed" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Yuborilmaganlarni qayta yuborish")!.click());
    expect(text()).toContain("2 ta guruhga qayta yuborilmoqda.");
    expect(text()).toContain("1 tasida post allaqachon bo'lishi mumkin, ularga qayta yuborilmadi — qo'lda tekshiring.");
  });

  it("asks before sending the missed ones, naming how many groups missed — and sends nothing if declined", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ last_run: run(23, 0, 3), state: "missed" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("O'tkazib yuborilganlarni hozir yuborish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Bu post uni o'tkazib yuborgan 3 ta Telegram guruhga hozir yuborilsinmi?");
    expect(act_.mock.calls[0][0]).toBe("send-missed");

    act_.mockClear();
    confirmSpy.mockReturnValue(false);
    await act(async () => button("O'tkazib yuborilganlarni hozir yuborish")!.click());
    expect(act_).not.toHaveBeenCalled();
  });

  it("asks before deleting from the groups, and says what was too old", async () => {
    act_.mockImplementation((_action: string, opts: { onSuccess: (d: unknown) => void }) =>
      opts.onSuccess({ result: { deleted: 1, too_old: 1, failed: 0, in_flight: 0 }, post: detail() }),
    );
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    const question = String(confirmSpy.mock.calls[0][0]);
    expect(question).toContain("Bu post 1 ta Telegram guruhdan o'chirilsin va butunlay to'xtatilsinmi?");
    expect(question).toContain("Bot 48 soatdan eski xabarlarni o'chira olmaydi.");
    expect(act_.mock.calls[0][0]).toBe("delete-from-groups");
    expect(text()).toContain("1 tasi juda eski — qo'lda o'chiring.");
    expect(text()).not.toContain("hali yuborilmoqda");
  });

  it("says how many groups may still hold the post after a delete", async () => {
    act_.mockImplementation((_action: string, opts: { onSuccess: (d: unknown) => void }) =>
      opts.onSuccess({ result: { deleted: 1, too_old: 0, failed: 0, in_flight: 0, unknown: 2 }, post: detail() }),
    );
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    expect(text()).toContain("1 ta guruhdan o'chirildi.");
    expect(text()).toContain("2 tasi guruhida qolgan bo'lishi mumkin — qo'lda tekshiring.");
  });

  it("does not mention groups that may still hold the post when there are none", async () => {
    act_.mockImplementation((_action: string, opts: { onSuccess: (d: unknown) => void }) =>
      opts.onSuccess({ result: { deleted: 1, too_old: 0, failed: 0, in_flight: 0, unknown: 0 }, post: detail() }),
    );
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    expect(text()).not.toContain("guruhida qolgan bo'lishi mumkin");
  });

  it("counts the groups to delete from the sends of the last 48 hours, not from the last run", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({
        // The last run says 26 sent; only two of those messages are young enough to take down.
        last_run: run(26, 0),
        state: "sent",
        runs: [
          {
            run_on: "2026-10-17",
            deliveries: [
              { id: 1, chat_id: "-1001", group_names: "Senior G1 Math", status: "SENT", error: "", sent_at: hoursAgo(2), attempts: 1 },
              { id: 2, chat_id: "-1002", group_names: "Junior G2 Math", status: "SENT", error: "", sent_at: hoursAgo(47), attempts: 1 },
              { id: 3, chat_id: "-1003", group_names: "Senior G3 English", status: "SENT", error: "", sent_at: hoursAgo(49), attempts: 1 },
              { id: 4, chat_id: "-1004", group_names: "Junior G4 English", status: "FAILED", error: "403", sent_at: null, attempts: 1 },
            ],
          },
        ],
      }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Bu post 2 ta Telegram guruhdan o'chirilsin va butunlay to'xtatilsinmi?");
  });

  it("still says the post stops for good when every send is older than 48 hours", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({
        last_run: run(26, 0),
        state: "sent",
        runs: [{
          run_on: "2026-10-10",
          deliveries: [
            { id: 1, chat_id: "-1001", group_names: "Senior G1 Math", status: "SENT", error: "", sent_at: hoursAgo(24 * 7), attempts: 1 },
          ],
        }],
      }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    const question = String(confirmSpy.mock.calls[0][0]);
    expect(question).toContain("Bu post 0 ta Telegram guruhdan o'chirilsin va butunlay to'xtatilsinmi?");
    expect(question).toContain("Bot 48 soatdan eski xabarlarni o'chira olmaydi.");
    expect(act_.mock.calls[0][0]).toBe("delete-from-groups");
  });

  it("says a post that was never sent has nothing to take down", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ last_run: null, state: "scheduled", runs: [] }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain(
      "Bu post butunlay to'xtatilsinmi? U hali hech bir guruhga yuborilmagan.",
    );
    expect(act_.mock.calls[0][0]).toBe("delete-from-groups");
  });

  it("says how many sends were still in flight when the post was deleted", async () => {
    act_.mockImplementation((_action: string, opts: { onSuccess: (d: unknown) => void }) =>
      opts.onSuccess({ result: { deleted: 1, too_old: 0, failed: 0, in_flight: 2 }, post: detail() }),
    );
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    expect(text()).toContain("1 ta guruhdan o'chirildi.");
    expect(text()).toContain("2 tasi hali yuborilmoqda — yetib borishi bilan o'chiriladi.");
  });

  it("does nothing when the delete is declined", async () => {
    confirmSpy.mockReturnValue(false);
    await render();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    expect(act_).not.toHaveBeenCalled();
  });

  it("shows the server's reason when an action is refused, and a plain sentence when the body is not JSON", async () => {
    act_.mockImplementationOnce((_action: string, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: { code: "deleted", detail: "This post was deleted from the groups." } } }),
    );
    await render();
    await act(async () => button("To'xtatish")!.click());
    expect(text()).toContain("This post was deleted from the groups.");

    act_.mockImplementationOnce((_action: string, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ response: { data: "<html><body>413 Request Entity Too Large</body></html>" } }),
    );
    await act(async () => button("To'xtatish")!.click());
    expect(text()).toContain("Bo'lmadi. Qayta urinib ko'ring.");
    expect(text()).not.toContain("<html>");
    expect(text()).not.toContain("This post was deleted from the groups.");
  });

  it("disables the action buttons while an action is in flight", async () => {
    actionPending = true;
    await render();
    for (const label of ["To'xtatish", "Yuborilmaganlarni qayta yuborish", "Guruhlardan o'chirish"]) {
      expect((button(label) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("says so when the address is not a post, rather than loading forever", async () => {
    // A disabled v5 query reports "pending" forever — which is what a NaN id gives.
    useTelegramPost.mockReturnValue({ data: undefined, isPending: true, isError: false, refetch: vi.fn() });
    await render(Number.NaN);
    expect(text()).toContain("Bunday post yo'q.");
    expect(text()).not.toContain("Yuklanmoqda…");
    expect(document.querySelector('a[href="/ops/telegram-posts"]')).not.toBeNull();
  });

  it("offers Resume on a paused once-post, which has no Pause", async () => {
    // The server lets any post be paused; a once-post paused that way must not be stranded.
    useTelegramPost.mockReturnValue({
      data: detail({ when: "ONCE", send_at: "2026-10-24T18:00:00+05:00", weekdays: [], time_of_day: null, is_paused: true, state: "paused", next_send_at: null, last_run: null, runs: [] }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(button("Davom ettirish")).toBeDefined();
    expect(button("To'xtatish")).toBeUndefined();
    await act(async () => button("Davom ettirish")!.click());
    expect(act_.mock.calls[0][0]).toBe("resume");
  });

  it("offers no Pause on a once-post that is not paused", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ when: "ONCE", send_at: "2026-10-24T18:00:00+05:00", weekdays: [], time_of_day: null, last_run: null, runs: [] }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(button("To'xtatish")).toBeUndefined();
    expect(button("Davom ettirish")).toBeUndefined();
  });

  it("offers no Resume on a deleted post", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ is_paused: true, deleted_at: hoursAgo(1), state: "deleted", runs: [] }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(button("Davom ettirish")).toBeUndefined();
  });

  it("keeps Delete from groups while a message from the last 48 hours is still up, even on a deleted post", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({
        deleted_at: hoursAgo(1), state: "deleted", last_run: run(1, 0),
        runs: [{
          run_on: "2026-10-17",
          deliveries: [
            // The take-down failed for this group: the message is still there, and the verb is idempotent.
            { id: 1, chat_id: "-1001", group_names: "Senior G1 Math", status: "SENT", error: "Delete failed: kicked", sent_at: hoursAgo(2), attempts: 1 },
            { id: 2, chat_id: "-1002", group_names: "Junior G2 Math", status: "DELETED", error: "", sent_at: hoursAgo(2), attempts: 1 },
          ],
        }],
      }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(button("Guruhlardan o'chirish")).toBeDefined();
    await act(async () => button("Guruhlardan o'chirish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Bu post 1 ta Telegram guruhdan o'chirilsin");
    expect(act_.mock.calls[0][0]).toBe("delete-from-groups");
  });

  it("drops Delete from groups on a deleted post with nothing left that the bot can take down", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({
        deleted_at: hoursAgo(1), state: "deleted",
        runs: [{
          run_on: "2026-10-10",
          deliveries: [
            { id: 1, chat_id: "-1001", group_names: "Senior G1 Math", status: "SENT", error: "", sent_at: hoursAgo(24 * 7), attempts: 1 },
            { id: 2, chat_id: "-1002", group_names: "Junior G2 Math", status: "DELETED", error: "", sent_at: hoursAgo(1), attempts: 1 },
          ],
        }],
      }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(button("Guruhlardan o'chirish")).toBeUndefined();
  });

  it("sends an event's post back to its event for edits", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ kind: "EVENT_REMINDER", when: "EVENT", event_id: 3, event_title: "Admission Workshop" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(button("Tahrirlash")).toBeUndefined();
    expect(text()).toContain("Admission Workshop");
    expect(button("To'xtatish")).toBeDefined();
  });
});

/**
 * A post goes out to class groups at an hour in Tashkent. On a laptop three hours behind
 * (Europe/Kyiv in November) this page used to print the device's hours for the next send and
 * for each group's delivery.
 */
describe("TelegramPostPage on a device outside Tashkent", () => {
  /** 16:00 on the 9th in Tashkent — 13:00 on the device. */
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

  it("says when the post next goes out by the school's clock", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({ next_send_at: "2026-11-14T18:00:00+05:00" }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(text()).toMatch(/Keyingisi: 14-noyabr, 2026, 18:00/);
  });

  it("says when each group got it by the school's clock", async () => {
    useTelegramPost.mockReturnValue({
      data: detail({
        runs: [{
          run_on: "2026-11-09",
          deliveries: [
            { id: 1, chat_id: "-1001", group_names: "Senior G1 Math", status: "SENT", error: "", sent_at: FOUR_PM, attempts: 1 },
          ],
        }],
      }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    const sentCell = Array.from(document.body.querySelectorAll("td")).find((td) =>
      /\d:\d\d/.test(td.textContent ?? ""),
    );
    expect(sentCell?.textContent).toMatch(/^(16:00(:00)?|0?4:00(:00)?\sPM)$/);
  });
});

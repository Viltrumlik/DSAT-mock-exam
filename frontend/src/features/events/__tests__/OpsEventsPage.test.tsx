import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The ops console's events page.
 *
 * Two properties are worth the test: publishing asks first — it mails every student in the
 * learning center and cannot be undone — and marking is only offered once the door is open,
 * so the desk is not handed a button the server will refuse.
 */

const useAdminEvents = vi.fn();
const useEventRegistrations = vi.fn();
const useTicket = vi.fn();
const publish = vi.fn();
const save = vi.fn();
const mark = vi.fn();
const confirmSpy = vi.fn();

vi.mock("@/features/events/eventsHooks", () => ({
  useAdminEvents: () => useAdminEvents(),
  useEventRegistrations: (id: number) => useEventRegistrations(id),
  useSaveEvent: () => ({ mutate: save, isPending: false }),
  useDeleteEvent: () => ({ mutate: vi.fn(), isPending: false }),
  usePublishEvent: () => ({ mutate: publish, isPending: false }),
  useCancelEvent: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkAttendance: () => ({ mutate: mark, isPending: false }),
  useTicket: (code: string) => useTicket(code),
}));

const useTelegramGroups = vi.fn();
vi.mock("@/features/ops/telegram-posts/telegramPostsHooks", () => ({
  useTelegramGroups: () => useTelegramGroups(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

const OpsEventsPage = (await import("@/app/(ops)/ops/events/page")).default;

function event(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    title: "Robotics open day",
    description: "",
    cover_image_url: null,
    starts_at: "2026-09-25T15:00:00+05:00",
    ends_at: "2026-09-25T17:00:00+05:00",
    location: "Fergana city branch, room 3",
    seats: 30,
    seats_left: 18,
    status: "DRAFT",
    my_registration: null,
    can_sign_up: false,
    can_cancel: false,
    ...over,
  };
}

function registration(over: Record<string, unknown> = {}) {
  return {
    id: 9,
    student: 5,
    student_name: "Aziza Karimova",
    phone: "+998901234567",
    status: "REGISTERED",
    registered_at: "2026-09-20T10:00:00+05:00",
    attendance: null,
    marked_at: null,
    ticket_code: "4K29-7XPD",
    ...over,
  };
}

function ticketLookup(over: Record<string, unknown> = {}) {
  return {
    registration_id: 9,
    ticket_code: "4K29-7XPD",
    student_name: "Aziza Karimova",
    status: "REGISTERED",
    attendance: null,
    marked_at: null,
    marked_by_name: "",
    can_mark: true,
    reason: "",
    marking_opens_at: "2026-09-25T13:00:00+05:00",
    event: {
      id: 1, title: "Robotics open day", starts_at: "2026-09-25T15:00:00+05:00",
      ends_at: "2026-09-25T17:00:00+05:00", location: "Fergana city branch, room 3",
      status: "PUBLISHED",
    },
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? "";
const buttonLabelled = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);

/** Types into the ticket-code box the same way a person pastes a scanned or dictated code. */
async function typeCode(value: string) {
  const input = document.body.querySelector<HTMLInputElement>('input[placeholder="4K29-7XPD"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function render() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<OpsEventsPage />));
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  confirmSpy.mockReturnValue(true);
  vi.stubGlobal("confirm", confirmSpy);
  useAdminEvents.mockReturnValue({ data: [event()], isPending: false, isError: false, refetch: vi.fn() });
  useEventRegistrations.mockReturnValue({
    data: { registrations: [], counts: { registered: 0, attended: 0, missed: 0, not_marked: 0, cancelled: 0 }, marking_opens_at: "2026-09-25T13:00:00+05:00" },
    isPending: false, isError: false, refetch: vi.fn(),
  });
  useTicket.mockReturnValue({ data: undefined, isPending: false, isError: false, refetch: vi.fn() });
  useTelegramGroups.mockReturnValue({
    data: {
      enabled: true,
      groups: [
        { id: 1, name: "Senior G1 Math", subject: "MATH", level: "senior", chat_id: "-1001" },
        { id: 2, name: "Junior G2 English", subject: "ENGLISH", level: "junior", chat_id: "-1002" },
      ],
    },
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("OpsEventsPage", () => {
  it("lists the events with their state and how many seats are taken", async () => {
    await render();
    expect(text()).toContain("Robotics open day");
    expect(text()).toContain("12/30");
    expect(text()).toContain("Qoralama");
  });

  it("asks before publishing, because publishing is the send", async () => {
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(confirmSpy).toHaveBeenCalled();
    expect(String(confirmSpy.mock.calls[0][0])).toContain("har bir talabaga email yuborilsin");
    expect(publish).toHaveBeenCalledWith(1);
  });

  it("publishes nothing when the confirmation is declined", async () => {
    confirmSpy.mockReturnValue(false);
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(publish).not.toHaveBeenCalled();
  });

  it("does not offer Publish on an event that is already published", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(buttonLabelled("Nashr qilish")).toBeUndefined();
  });

  it("names the Telegram groups in the Publish confirm", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ telegram_post: true, telegram_audience: { subjects: ["MATH"], levels: [] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("1 ta Telegram guruhga joylansinmi");
  });

  it("still mentions Telegram in the confirm while the groups are loading", async () => {
    useTelegramGroups.mockReturnValue({ data: undefined, isPending: true, isError: false });
    useAdminEvents.mockReturnValue({
      data: [event({ telegram_post: true, telegram_audience: { subjects: [], levels: [] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toBe(
      "“Robotics open day” nashr qilinsin, har bir talabaga email yuborilsin va Telegram guruhlarga joylansinmi? Buni ortga qaytarib bo'lmaydi.",
    );
  });

  it("still mentions Telegram in the confirm when the groups failed to load", async () => {
    useTelegramGroups.mockReturnValue({ data: undefined, isPending: false, isError: true });
    useAdminEvents.mockReturnValue({
      data: [event({ telegram_post: true, telegram_audience: { subjects: [], levels: [] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("Telegram guruhlarga joylansinmi");
  });

  it("leaves Telegram out of the confirm only when the server has posting switched off", async () => {
    useTelegramGroups.mockReturnValue({ data: { enabled: false, groups: [] }, isPending: false, isError: false });
    useAdminEvents.mockReturnValue({
      data: [event({ telegram_post: true, telegram_audience: { subjects: [], levels: [] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toBe(
      "“Robotics open day” nashr qilinsin va har bir talabaga email yuborilsinmi? Buni ortga qaytarib bo'lmaydi.",
    );
  });

  it("says so when the audience reaches no group, rather than hiding Telegram", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ telegram_post: true, telegram_audience: { subjects: ["ENGLISH"], levels: ["senior"] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).toContain("0 ta Telegram guruhga joylansinmi");
  });

  it("leaves Telegram out of the confirm when the box is unticked", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ telegram_post: false, telegram_audience: { subjects: [], levels: [] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Nashr qilish")!.click());
    expect(String(confirmSpy.mock.calls[0][0])).not.toContain("Telegram");
  });

  it("says a fully deleted announcement is deleted, rather than 0/0", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED", telegram: { post_id: 9, sent: 0, failed: 0, total: 0, deleted: 26 } })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    const link = document.querySelector<HTMLAnchorElement>('a[href="/ops/telegram-posts/9"]');
    expect(link?.textContent).toBe("Telegram post o'chirilgan");
  });

  it("keeps the counts when some of the announcement is still up", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED", telegram: { post_id: 9, sent: 3, failed: 0, total: 3, deleted: 23 } })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(document.querySelector<HTMLAnchorElement>('a[href="/ops/telegram-posts/9"]')?.textContent).toBe("Telegram 3/3");
  });

  it("links a published event to its Telegram post", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED", telegram: { post_id: 9, sent: 25, failed: 1, total: 26 } })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    const link = document.querySelector<HTMLAnchorElement>('a[href="/ops/telegram-posts/9"]');
    expect(link?.textContent).toBe("Telegram 25/26 · 1 ta yuborilmadi");
  });

  it("offers the Telegram choice in the form", async () => {
    await render();
    await act(async () => buttonLabelled("Tadbir qo'shish")!.click());
    expect(text()).toContain("Telegram guruhlarga joylash");
    expect(text()).toContain("2 ta Telegram guruhga boradi.");
  });

  it("offers the Telegram choice when editing a draft, without the published hint", async () => {
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());
    expect(text()).toContain("Telegram guruhlarga joylash");
    expect(text()).toContain("Nashr qilganingizda joylanadi");
    expect(text()).not.toContain("Allaqachon nashr qilingan");
  });

  it("keeps the Telegram choice on a published event, and says it only moves the reminder", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({
        status: "PUBLISHED", telegram_post: true, telegram_audience: { subjects: [], levels: [] },
        telegram: { post_id: 9, sent: 2, failed: 0, total: 2, deleted: 0 },
      })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());
    expect(text()).toContain("Telegram guruhlarga joylash");
    expect(text()).toContain("Allaqachon nashr qilingan — bu faqat bir kun oldingi kechki eslatmani o'zgartiradi.");
    expect(text()).not.toContain("Telegram postlarsiz nashr qilingan");
    expect(text()).not.toContain("Nashr qilganingizda joylanadi");
    await act(async () => buttonLabelled("Qoralamani saqlash")!.click());
    expect(save.mock.calls[0][0].body).toMatchObject({
      telegram_post: true, telegram_audience: { subjects: [], levels: [] },
    });
  });

  it("offers no Telegram choice on an event published without Telegram posts, only a note", async () => {
    // Publishing made no announcement and no reminder, and the switch is not retroactive: a box
    // here would promise a post that never comes.
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED", telegram_post: true, telegram_audience: { subjects: [], levels: [] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());
    expect(text()).toContain("Tadbirni tahrirlash");
    expect(text()).toContain("Telegram postlarsiz nashr qilingan — buni o'zgartirish hech narsa joylamaydi.");
    expect(text()).not.toContain("Telegram guruhlarga joylash");
    expect(text()).not.toContain("Allaqachon nashr qilingan");
    expect(text()).not.toContain("guruhga boradi");
  });

  it("sends no Telegram fields when the form shows no Telegram choice", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED", telegram_post: true, telegram_audience: { subjects: ["MATH"], levels: [] }, telegram: null })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());
    await act(async () => buttonLabelled("Qoralamani saqlash")!.click());
    expect(save).toHaveBeenCalledTimes(1);
    const body = save.mock.calls[0][0].body as Record<string, unknown>;
    expect(body.title).toBe("Robotics open day");
    expect(body).not.toHaveProperty("telegram_post");
    expect(body).not.toHaveProperty("telegram_audience");
  });

  it("sends no Telegram fields for a cancelled event either", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "CANCELLED", telegram_post: true, telegram_audience: { subjects: [], levels: [] } })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());
    await act(async () => buttonLabelled("Qoralamani saqlash")!.click());
    const body = save.mock.calls[0][0].body as Record<string, unknown>;
    expect(body).not.toHaveProperty("telegram_post");
    expect(body).not.toHaveProperty("telegram_audience");
  });

  it("keeps the choice, and sends it, on a draft", async () => {
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());
    expect(text()).toContain("Telegram guruhlarga joylash");
    expect(text()).not.toContain("Telegram postlarsiz nashr qilingan");
    await act(async () => buttonLabelled("Qoralamani saqlash")!.click());
    expect(save.mock.calls[0][0].body).toMatchObject({
      telegram_post: true, telegram_audience: { subjects: [], levels: [] },
    });
  });

  it("hides the Telegram choice on a cancelled event", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "CANCELLED", telegram_post: true, telegram_audience: { subjects: [], levels: [] } })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());
    expect(text()).toContain("Tadbirni tahrirlash");
    expect(text()).not.toContain("Telegram guruhlarga joylash");
  });

  it("says the list failed rather than showing an empty console", async () => {
    useAdminEvents.mockReturnValue({ data: undefined, isPending: false, isError: true, refetch: vi.fn() });
    await render();
    expect(text()).toContain("tadbirlar yuklanmadi");
    expect(text()).not.toContain("Hali tadbir yo'q");
  });

  it("disables Attended and Missed before the marking window opens", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        // An hour from now — the desk is not handed a button the server would refuse.
        marking_opens_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    expect((buttonLabelled("Keldi") as HTMLButtonElement).disabled).toBe(true);
    expect((buttonLabelled("Kelmadi") as HTMLButtonElement).disabled).toBe(true);
  });

  it("enables marking once the door is open, and Attended calls the mutation", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        // An hour ago — the window is open.
        marking_opens_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    const attended = buttonLabelled("Keldi") as HTMLButtonElement;
    expect(attended.disabled).toBe(false);
    await act(async () => attended.click());
    expect(mark).toHaveBeenCalledWith({ id: 9, attendance: "ATTENDED" });
  });

  it("shows each registration's ticket code", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    expect(text()).toContain("4K29-7XPD");
  });

  it("filters the list to registrations whose code matches what is typed", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [
          registration({ id: 9, student_name: "Aziza Karimova", ticket_code: "4K29-7XPD" }),
          registration({ id: 10, student_name: "Bekzod Yusupov", ticket_code: "9Q11-3ZZZ" }),
        ],
        counts: { registered: 2, attended: 0, missed: 0, not_marked: 2, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    await typeCode("4K29");
    expect(text()).toContain("Aziza Karimova");
    expect(text()).not.toContain("Bekzod Yusupov");
  });

  it("looks a full code up on the server and narrows to the ticket it resolves to", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [
          registration({ id: 9, student_name: "Aziza Karimova", ticket_code: "4K29-7XPD" }),
          registration({ id: 10, student_name: "Bekzod Yusupov", ticket_code: "9Q11-3ZZZ" }),
        ],
        counts: { registered: 2, attended: 0, missed: 0, not_marked: 2, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    useTicket.mockReturnValue({ data: ticketLookup(), isPending: false, isError: false, refetch: vi.fn() });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    await typeCode("4K29-7XPD");
    expect(useTicket).toHaveBeenCalledWith("4K297XPD");
    expect(text()).toContain("Aziza Karimova");
    expect(text()).not.toContain("Bekzod Yusupov");
  });

  it("says when a full code belongs to a different event", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    useTicket.mockReturnValue({
      data: ticketLookup({
        event: {
          id: 2, title: "Career talk", starts_at: "2026-09-26T10:00:00+05:00",
          ends_at: "2026-09-26T11:00:00+05:00", location: "", status: "PUBLISHED",
        },
      }),
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    await typeCode("9Q11-3ZZZ");
    expect(text()).toContain("Bu chipta “Career talk” tadbiri uchun.");
    // A code for someone else's event must not leave this event's own list showing.
    expect(text()).not.toContain("Aziza Karimova");
  });

  it("says a full code the server does not know is not a ticket", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    useTicket.mockReturnValue({ data: undefined, isPending: false, isError: true, refetch: vi.fn() });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    await typeCode("ZZZZ-ZZZZ");
    expect(text()).toContain("Bunday kodli chipta yo'q.");
    // An unknown code must not leave this event's own list showing either.
    expect(text()).not.toContain("Aziza Karimova");
  });

  it("says it is checking while a full code's lookup is in flight", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    useTicket.mockReturnValue({ data: undefined, isPending: true, isError: false, refetch: vi.fn() });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    await typeCode("4K29-7XPD");
    expect(text()).toContain("Kod tekshirilmoqda…");
  });

  it("cleans a lower-case, space-separated paste before calling the lookup", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    useTicket.mockReturnValue({ data: ticketLookup(), isPending: false, isError: false, refetch: vi.fn() });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    await typeCode("4k29 7xpd");
    expect(useTicket).toHaveBeenCalledWith("4K297XPD");
  });

  it("treats a 9-character input as a partial code rather than a full one", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    await typeCode("4K29-7XPDX");
    expect(text()).not.toContain("Aziza Karimova");
    expect(text()).toContain("Bu kod bo'yicha hech narsa topilmadi.");
    expect(useTicket).not.toHaveBeenCalledWith("4K297XPDX");
  });

  it("shows when each registration registered", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED" })], isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration({ registered_at: "2026-09-20T10:00:00+05:00" })],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-09-25T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    expect(text()).toContain("20-sentabr, 2026, 10:00");
  });
});

/**
 * The events console is read at the door, in Tashkent — but also from wherever an admin's
 * laptop happens to be. On a device three hours behind (Europe/Kyiv in November) it used to
 * print the device's hours: a 16:00 event listed at 13:00, the door "opening" at 13:00.
 */
describe("OpsEventsPage on a device outside Tashkent", () => {
  /** 16:00 on the 9th in Tashkent — 13:00 on the device. */
  const FOUR_PM = "2026-11-09T16:00:00+05:00";
  /** A marking window that has not opened yet whenever this runs: 16:00 in Tashkent. */
  const DOOR_OPENS = "2030-11-11T16:00:00+05:00";
  /** The hour, in whichever clock style the runner's locale uses, seconds or not. */
  const SIXTEEN = /(16:00|\b0?4:00(:00)?\sPM)/;
  const THIRTEEN = /(13:00|\b0?1:00(:00)?\sPM)/;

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

  it("lists the event at the school's hour", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ starts_at: FOUR_PM, ends_at: "2026-11-09T18:00:00+05:00" })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    expect(text()).toMatch(SIXTEEN);
    expect(text()).not.toMatch(THIRTEEN);
  });

  it("says when marking opens by the school's clock", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED", starts_at: "2030-11-11T18:00:00+05:00", ends_at: "2030-11-11T20:00:00+05:00" })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration()],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: DOOR_OPENS,
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    expect(text()).toMatch(/Kelganlarni 16:00 dan belgilash mumkin/);
  });

  it("shows when a registration came in by the school's clock", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ status: "PUBLISHED", starts_at: "2026-11-12T18:00:00+05:00", ends_at: "2026-11-12T20:00:00+05:00" })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    useEventRegistrations.mockReturnValue({
      data: {
        registrations: [registration({ registered_at: FOUR_PM })],
        counts: { registered: 1, attended: 0, missed: 0, not_marked: 1, cancelled: 0 },
        marking_opens_at: "2026-11-01T13:00:00+05:00",
      },
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Kim keldi")!.click());
    expect(text()).toMatch(SIXTEEN);
    expect(text()).not.toMatch(THIRTEEN);
  });

  it("edits a 16:00 event as 16:00 and saves it untouched as 16:00", async () => {
    useAdminEvents.mockReturnValue({
      data: [event({ starts_at: FOUR_PM, ends_at: "2026-11-09T18:00:00+05:00" })],
      isPending: false, isError: false, refetch: vi.fn(),
    });
    await render();
    await act(async () => buttonLabelled("Tahrirlash")!.click());

    const fields = Array.from(document.body.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]'));
    expect(fields.map((f) => f.value)).toEqual(["2026-11-09T16:00", "2026-11-09T18:00"]);

    await act(async () => buttonLabelled("Qoralamani saqlash")!.click());
    expect(save.mock.calls[0][0].body).toMatchObject({
      starts_at: "2026-11-09T11:00:00.000Z",
      ends_at: "2026-11-09T13:00:00.000Z",
    });
  });
});

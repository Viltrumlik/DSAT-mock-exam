/**
 * /ops/support in the console's look: the teacher list (rows, the Off badge, the count), its empty and failed
 * states, the Weekly hours editor for the picked teacher — the week saved with the same PUT body as before,
 * the server's own words when it refuses, the "not set yet" and "every day off" notices — and the Session
 * report tab. The axios instance is mocked, so the real `opsSupportApi` builds every request.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.fn();
const put = vi.fn();

vi.mock("@/lib/api", () => ({ default: { get: (...a: unknown[]) => get(...a), put: (...a: unknown[]) => put(...a) } }));
vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/ops/support", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push: vi.fn() }) }));
// The report has its own tests; here only that the tab opens it.
vi.mock("@/features/supportReport/SupportReportPage", () => ({ SupportReportPage: () => <div>session report body</div> }));

const { default: Page } = await import("../page");

const TEACHERS = [
  { id: 7, name: "Dilafruz Ibrokhimjonova", email: "dilafruz@example.com", subject: "math", is_active: true },
  { id: 8, name: "", email: "nodir@example.com", subject: "both", is_active: false },
];

const LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function schedule(over: Record<string, unknown> = {}) {
  return {
    support_teacher: { id: 7, name: "Dilafruz Ibrokhimjonova" },
    configured: true,
    open_hour: 8,
    close_hour: 18,
    days: LABELS.map((label, weekday) => ({ weekday, label, is_working: weekday < 6, start_hour: 8, end_hour: 18 })),
    ...over,
  };
}

let teachers: () => Promise<unknown>;
let hours: () => Promise<unknown>;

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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );
  });
  await settle();
}
async function click(el: Element | null | undefined) {
  expect(el, "element to click").toBeTruthy();
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
}
async function choose(el: Element | null, value: string) {
  expect(el, "select").toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
const text = () => host.textContent ?? "";
const button = (words: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null;
const select = (name: string) => host.querySelector(`select[aria-label="${name}"]`);
/** The switch whose label is the day's name. */
const daySwitch = (day: string) => {
  const label = [...host.querySelectorAll("label")].find((l) => l.textContent === day);
  return label ? document.getElementById(label.htmlFor) : null;
};
/** A teacher's row in the list: initials, name, subject. */
const teacherRow = (name: string) => [...host.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent?.includes(name)) ?? null;
async function pickDilafruz() {
  await click(teacherRow("Dilafruz Ibrokhimjonova"));
}

beforeEach(() => {
  get.mockReset();
  put.mockReset();
  teachers = async () => ({ data: { results: TEACHERS } });
  hours = async () => ({ data: schedule() });
  get.mockImplementation((url: string) => (url === "/users/" ? teachers() : hours()));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("/ops/support — Weekly hours", () => {
  it("lists the support teachers with their subject, the count and Off, and asks for a pick", async () => {
    await render();

    expect(text()).toContain("Support soatlari");
    expect(text()).toContain("Kim support o'tadi va talabalar unga haftaning qaysi soatlarida yozila oladi.");
    const tabs = [...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
    expect(tabs).toEqual(["Haftalik soatlar", "Mashg'ulotlar hisoboti"]);
    expect(text()).toContain("Yordamchi o'qituvchilar2");
    expect(text()).toContain("Dilafruz Ibrokhimjonova");
    expect(text()).toContain("Math");
    // No name: the email stands in, and "both" reads as Both.
    expect(text()).toContain("nodir@example.com");
    expect(text()).toContain("Ikkalasi");
    expect(text()).toContain("Faol emas");
    expect(text()).toContain("Yordamchi o'qituvchini tanlang");
    expect(text()).toContain("Talabalar unga yozila oladigan soatlarni belgilash uchun chapdagi ro'yxatdan birini tanlang.");
    expect(get).toHaveBeenCalledWith("/users/", { params: { role: "support_teacher" } });
  });

  it("says when the school has no support teachers yet", async () => {
    teachers = async () => ({ data: { results: [] } });
    await render();
    expect(text()).toContain("Hali yordamchi o'qituvchi yo'q");
    expect(text()).toContain("Uni Xodimlar bo'limida yordamchi o'qituvchi lavozimi bilan yarating.");
  });

  it("says the list didn't load — never 'no support teachers' — and Try again asks again", async () => {
    teachers = async () => {
      throw new Error("boom");
    };
    await render();
    expect(text()).toContain("Xatolik yuz berdi: ro'yxat yuklanmadi.");
    expect(text()).not.toContain("Hali yordamchi o'qituvchi yo'q");

    teachers = async () => ({ data: { results: TEACHERS } });
    await click(button("Qayta urinish"));
    expect(text()).toContain("Dilafruz Ibrokhimjonova");
  });

  it("opens the picked teacher's week, marked pressed, with each day's hours", async () => {
    await render();
    await pickDilafruz();

    expect(teacherRow("Dilafruz Ibrokhimjonova")?.getAttribute("aria-pressed")).toBe("true");
    expect(teacherRow("nodir@example.com")?.getAttribute("aria-pressed")).toBe("false");
    expect(text()).toContain("Haftalik soatlar · Dilafruz Ibrokhimjonova");
    expect(get).toHaveBeenCalledWith("/classes/support/working-hours/", { params: { support_teacher: 7 } });
    expect(text()).toContain("Bir marta belgilanadi: siz o'zgartirmaguningizcha talabalar har hafta shu soatlarda Dilafruz bilan mashg'ulotga yozila oladi.");
    expect((select("Dushanba — boshlanish soati") as HTMLSelectElement).value).toBe("8");
    expect((select("Dushanba — tugash soati") as HTMLSelectElement).value).toBe("18");
    expect(text()).toContain("oxirgi mashg'ulot 17:00");
    // Sunday is off: no hours, the words instead.
    expect(daySwitch("Yakshanba")?.getAttribute("aria-checked")).toBe("false");
    expect(select("Yakshanba — boshlanish soati")).toBeNull();
    expect(text()).toContain("Ishlamaydi");
    // Nothing changed yet, so nothing to save.
    expect((button("Ish soatlarini saqlash") as HTMLButtonElement).disabled).toBe(true);
    expect(button("Bekor qilish")).toBeNull();
  });

  it("saves the whole week with the same PUT body, and says so", async () => {
    put.mockResolvedValue({ data: { ...schedule(), bookings_outside_schedule: [] } });
    await render();
    await pickDilafruz();

    await choose(select("Dushanba — boshlanish soati"), "10");
    await choose(select("Dushanba — tugash soati"), "15");
    expect(text()).toContain("oxirgi mashg'ulot 14:00");
    await click(button("Barcha kunlarga qo'llash"));
    await click(daySwitch("Shanba"));
    expect(daySwitch("Shanba")?.getAttribute("aria-checked")).toBe("false");

    await click(button("Ish soatlarini saqlash"));

    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith("/classes/support/working-hours/", {
      support_teacher: 7,
      days: [
        { weekday: 0, is_working: true, start_hour: 10, end_hour: 15 },
        { weekday: 1, is_working: true, start_hour: 10, end_hour: 15 },
        { weekday: 2, is_working: true, start_hour: 10, end_hour: 15 },
        { weekday: 3, is_working: true, start_hour: 10, end_hour: 15 },
        { weekday: 4, is_working: true, start_hour: 10, end_hour: 15 },
        { weekday: 5, is_working: false, start_hour: 10, end_hour: 15 },
        { weekday: 6, is_working: false, start_hour: 8, end_hour: 18 },
      ],
    });
    expect(text()).toContain("Ish soatlari saqlandi. Ular hozirdan boshlab amal qiladi.");
  });

  it("names the bookings a narrower week leaves outside it", async () => {
    put.mockResolvedValue({
      data: {
        ...schedule(),
        bookings_outside_schedule: [
          { booking_id: 1, student: "Aziza", starts_at: "2026-11-16T16:00:00+05:00" },
          { booking_id: 2, student: "Bekzod", starts_at: "2026-11-17T16:00:00+05:00" },
        ],
      },
    });
    await render();
    await pickDilafruz();
    await choose(select("Seshanba — tugash soati"), "12");
    await click(button("Ish soatlarini saqlash"));

    expect(text()).toContain(
      "Ish soatlari saqlandi. Mavjud 2 ta yozilish endi bu soatlardan tashqarida qoldi. Ular bekor qilinmaydi: kerak bo'lmasa, Dilafruz ularni o'qituvchi portalidan bekor qilishi mumkin.",
    );
  });

  it("shows the server's own words when it refuses the week, and its fallback otherwise", async () => {
    put.mockRejectedValueOnce({ response: { data: { detail: "Hours must fall between 08:00 and 18:00." } } });
    await render();
    await pickDilafruz();
    await choose(select("Dushanba — boshlanish soati"), "9");
    await click(button("Ish soatlarini saqlash"));
    expect(text()).toContain("Hours must fall between 08:00 and 18:00.");
    expect(text()).not.toContain("Ish soatlari saqlandi.");

    put.mockRejectedValueOnce(new Error("network"));
    await click(button("Ish soatlarini saqlash"));
    expect(text()).toContain("Xatolik yuz berdi: soatlar saqlanmadi.");
  });

  it("Discard puts the saved week back", async () => {
    await render();
    await pickDilafruz();
    await choose(select("Dushanba — boshlanish soati"), "11");
    expect((button("Ish soatlarini saqlash") as HTMLButtonElement).disabled).toBe(false);

    await click(button("Bekor qilish"));
    expect((select("Dushanba — boshlanish soati") as HTMLSelectElement).value).toBe("8");
    expect(button("Bekor qilish")).toBeNull();
    expect((button("Ish soatlarini saqlash") as HTMLButtonElement).disabled).toBe(true);
  });

  it("says when nobody has set the week up, and when every day is switched off", async () => {
    hours = async () => ({
      data: schedule({
        configured: false,
        days: LABELS.map((label, weekday) => ({ weekday, label, is_working: weekday === 0, start_hour: 8, end_hour: 18 })),
      }),
    });
    await render();
    await pickDilafruz();
    expect(text()).toContain(
      "Jadval hali belgilanmagan, shuning uchun hozir talabalar har kuni 08:00–18:00 oralig'ida Dilafruz bilan mashg'ulotga yozila oladi (platforma standarti). Uni almashtirish uchun pastda saqlang.",
    );

    await click(daySwitch("Dushanba"));
    expect(text()).toContain("Barcha kunlar o'chirilgan. Saqlasangiz, Dilafruz talabalarning yozilish kalendaridan butunlay olib tashlanadi.");
    // With no working day there is nothing to copy across.
    expect(button("Barcha kunlarga qo'llash")).toBeNull();
  });

  it("says the week didn't load — never 'works no days' — and Try again asks again", async () => {
    hours = async () => {
      throw new Error("boom");
    };
    await render();
    await pickDilafruz();
    expect(text()).toContain("Xatolik yuz berdi: haftalik jadval yuklanmadi.");
    expect(button("Ish soatlarini saqlash")).toBeNull();

    hours = async () => ({ data: schedule() });
    await click(button("Qayta urinish"));
    expect(select("Dushanba — boshlanish soati")).not.toBeNull();
  });
});

describe("/ops/support — Session report", () => {
  it("opens the report under its own tab, with its own description", async () => {
    await render();
    await click([...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Mashg'ulotlar hisoboti"));

    expect(text()).toContain("session report body");
    expect(text()).toContain("O'tkazilgan barcha support mashg'ulotlari: kimga, qachon, nima bo'yicha yordam berilgan va qanday yakunlangan.");
    expect(text()).not.toContain("Yordamchi o'qituvchini tanlang");
    expect(host.querySelector('[role="tabpanel"]')?.getAttribute("aria-labelledby")).toBe("support-sessions");
  });
});

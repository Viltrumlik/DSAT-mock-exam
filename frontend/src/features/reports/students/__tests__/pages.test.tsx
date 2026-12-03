/** The eight student report pages (lc-up r07–r13, r25): title, cards, the strip table, chips, links, export, states. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerGets, button, click, mount, refusal, setUp, tearDown, text } from "@/features/finance/salaries/__tests__/harness";
import { APP, ATTENDANCE, COINS, EXAMS, LEFT, OPTIONS, RETENTION, RISK, SCORES, followUp } from "./fixtures";

const state = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));
const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a: unknown[]) => get(...a), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
const csv = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock("@/features/finance/csv", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/finance/csv")>()),
  downloadCsv: (...a: unknown[]) => csv.download(...a),
}));

const { ADMIN_ME } = await import("@/features/ops/testing/me");
const { default: BallarPage } = await import("@/app/(ops)/ops/reports/ballar/page");
const { default: DavomatPage } = await import("@/app/(ops)/ops/reports/davomat/page");
const { default: XavfliPage } = await import("@/app/(ops)/ops/reports/xavfli-oquvchilar/page");
const { default: ChiqishPage } = await import("@/app/(ops)/ops/reports/chiqish-sabablari/page");
const { default: RetentionPage } = await import("@/app/(ops)/ops/reports/retention/page");
const { default: ImtihonlarPage } = await import("@/app/(ops)/ops/reports/imtihonlar/page");
const { default: TangalarPage } = await import("@/app/(ops)/ops/reports/tangalar/page");
const { default: StudentAppPage } = await import("@/app/(ops)/ops/reports/student-app/page");

const R = "/reports/students";

function answer(extra: Record<string, unknown>) {
  answerGets(get, { [`${R}/options/`]: OPTIONS, [`${R}/followups/`]: [], ...extra });
}

const rowNames = () => [...document.querySelectorAll("tbody a[data-name-link]")].map((a) => a.textContent);
const hrefOf = (name: string) => [...document.querySelectorAll("a[data-name-link]")].find((a) => a.textContent === name)?.getAttribute("href");

beforeEach(() => {
  setUp();
  state.me = ADMIN_ME;
  get.mockReset();
  csv.download.mockReset();
});
afterEach(tearDown);

describe("Ballar hisoboti", () => {
  it("opens on lc-up's Past ball chip, with the cards, the marks and a link to the student", async () => {
    answer({ [`${R}/ballar/`]: SCORES });
    await mount(<BallarPage />);
    expect(text()).toContain("Ballar hisoboti");
    expect(text()).toContain("Past ball (1–2)");
    expect(text()).toContain("e'tibor kerak");
    expect(rowNames()).toEqual(["Aziz Weak"]);
    expect(hrefOf("Aziz Weak")).toBe("/ops/students/11");
    expect(document.querySelectorAll("tbody [data-mark]").length).toBeGreaterThan(0);
    expect(text()).toContain("Bog'lanilmagan");
    await click(button("Hammasi3"));
    expect(rowNames()).toEqual(["Aziz Weak", "Bek Good", "Dilshod None"]);
    await click(button("Baholanmaganlar1"));
    expect(rowNames()).toEqual(["Dilshod None"]);
  });

  it("exports the rows on screen", async () => {
    answer({ [`${R}/ballar/`]: SCORES });
    await mount(<BallarPage />);
    await click(button("Excelga eksport qilish"));
    expect(csv.download).toHaveBeenCalledTimes(1);
    expect((csv.download.mock.calls[0][1] as unknown[]).length).toBe(1);
  });

  it("a failed read is an error, not an empty list", async () => {
    answer({ [`${R}/ballar/`]: refusal(500, "down") });
    await mount(<BallarPage />);
    expect(text()).toContain("ballar hisoboti yuklanmadi");
    expect(text()).not.toContain("Ma'lumot topilmadi");
  });
});

describe("Davomat (umumiy)", () => {
  it("lists who missed, the reason and the follow-up", async () => {
    answer({ [`${R}/davomat/`]: ATTENDANCE, [`${R}/followups/`]: [followUp(21, "davomat", true, "Kasal ekan")] });
    await mount(<DavomatPage />);
    expect(text()).toContain("Davomat (umumiy)");
    expect(text()).toContain("ketma-ket 3+ dars kelmagan");
    expect(rowNames()).toEqual(["Malika Kelmadi", "Sardor Bir"]);
    expect(text()).toContain("Kasal");
    expect(text()).toContain("Sababli");
    expect(document.querySelector('[data-followup="talked"]')?.textContent).toContain("Ko'tardi");
    expect(text()).toContain("Kasal ekan");
    await click(button("Bog'lanilmagan1"));
    expect(rowNames()).toEqual(["Sardor Bir"]);
  });

  it("an empty period is lc-up's red row", async () => {
    answer({ [`${R}/davomat/`]: { ...ATTENDANCE, rows: [], days: [] } });
    await mount(<DavomatPage />);
    expect(document.querySelector("tr[data-empty-row]")?.textContent).toContain("Ma'lumot topilmadi");
  });
});

describe("Xavfli o'quvchilar", () => {
  it("shows the rule, the reasons hit and the attendance and score", async () => {
    answer({ [`${R}/xavfli/`]: RISK });
    await mount(<XavfliPage />);
    expect(text()).toContain("Xavfli o'quvchilar");
    expect(text()).toContain("75% dan past");
    expect([...document.querySelectorAll("tbody [data-risk]")].map((e) => e.getAttribute("data-risk"))).toEqual(["absences", "midterm", "debt"]);
    expect(text()).toContain("300/800");
    await click(button("Bir oydan ortiq qarz1"));
    expect(rowNames()).toEqual(["Qarz Bor"]);
  });
});

describe("Guruhdan chiqish sabablari", () => {
  it("lists the removals with state, reason and who, and the share by reason", async () => {
    answer({ [`${R}/chiqish/`]: LEFT });
    await mount(<ChiqishPage />);
    expect(text()).toContain("Guruhdan o'chirilgan talabalar");
    expect(text()).toContain("Eng ko'p sabab");
    expect(rowNames()).toEqual(["Jo'rayeva Shahzoda", "Toshmatov Laylo"]);
    expect(text()).toContain("Qodirov Temur");
    expect(text()).toContain("Muzlatilgan");
    expect(button("Sabab: Toshmatov Laylo").textContent).toContain("Sabab belgilanmagan");
    await click(button("Muzlatilgan1"));
    expect(rowNames()).toEqual(["Toshmatov Laylo"]);
  });
});

describe("Retention", () => {
  it("draws the cards, the panels and the month table", async () => {
    answer({ [`${R}/retention/`]: RETENTION });
    await mount(<RetentionPage />);
    expect(text()).toContain("Retention (ushlab qolish)");
    expect(text()).toContain("82.8%");
    expect(text()).toContain("Qaysi kurslardan ko'proq chiqib ketmoqda");
    expect(text()).toContain("Senior Math");
    expect(text()).toContain("Eng yaxshi");
    expect(text()).toContain("Diqqat");
    expect(text()).toContain("Retention dinamikasi");
    expect(document.querySelectorAll("tbody tr").length).toBe(2);
    await click(button("Excelga eksport qilish"));
    expect(csv.download).toHaveBeenCalledTimes(1);
  });
});

describe("Imtihon hisoboti", () => {
  it("shows groups, then teachers, then who failed", async () => {
    answer({ [`${R}/imtihonlar/`]: EXAMS });
    await mount(<ImtihonlarPage />);
    expect(text()).toContain("Imtihon olingan guruh");
    expect(text()).toContain("Month 3");
    expect(text()).toContain("Mock");
    expect(text()).toContain("33.3%");
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    await click(tabs.find((t) => t.textContent?.startsWith("Ustozlar"))!);
    expect(text()).toContain("Nodir Ustoz");
    await click(tabs.find((t) => t.textContent?.startsWith("Yiqilganlar"))!);
    expect(rowNames()).toEqual(["Bobur Yiqildi"]);
  });
});

describe("Tanga hisoboti", () => {
  it("shows the totals and the ledger, signed", async () => {
    answer({ [`${R}/tangalar/`]: COINS });
    await mount(<TangalarPage />);
    expect(text()).toContain("+285");
    expect(text()).toContain("−36");
    expect(text()).toContain("+2");
    expect(text()).toContain("−2");
    expect(text()).toContain("Avtomatik");
    expect(hrefOf("Qodirov Otabek")).toBe("/ops/students/62");
  });

  it("exports every row the filters match, not just the page", async () => {
    answer({ [`${R}/tangalar/`]: (p?: Record<string, string>) => (p?.export ? { ...COINS, rows: [...COINS.rows, ...COINS.rows] } : COINS) });
    await mount(<TangalarPage />);
    await click(button("Excelga eksport qilish"));
    expect((csv.download.mock.calls[0][1] as unknown[]).length).toBe(4);
  });
});

describe("Student app", () => {
  it("puts who never signed in first and counts the days", async () => {
    answer({ [`${R}/app/`]: APP });
    await mount(<StudentAppPage />);
    expect(text()).toContain("ilovadan foydalanganlar");
    expect(rowNames()).toEqual(["Never Kirgan", "Today Kirgan"]);
    expect(text()).toContain("Hech kirmagan");
    await click(button("Bugun1"));
    expect(rowNames()).toEqual(["Today Kirgan"]);
  });
});

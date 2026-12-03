/**
 * Finance › Debtors (Debtors and PhoneDebtors boards, owner 22 Nov 2026): every student who owes — those in no group
 * too — the biggest debt first, balances as signed numbers in a tinted cell, the student's own phone and a parent's,
 * the filters and status chips, the freeze exemption behind the row's ⋮, and a failed read that must not look like
 * "nobody owes".
 */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ me: null as unknown }));

vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));

const get = vi.fn();
const post = vi.fn();

vi.mock("@/lib/api", () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const { ACCOUNTANT_ME, ADMIN_ME, OWNER_ME } = await import("@/features/ops/testing/me");
const { DebtorsPanel, SmsDebtorsLink, passes } = await import("../DebtorsPanel");

const MINUS = "−";
const URL = "/lcup/finance/debtors/";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  state.me = ADMIN_ME;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  get.mockReset();
  post.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function flush() {
  // A few ticks, then more while the panel is still empty or loading: a full, busy test run can need more than five.
  for (let tick = 0; tick < 60; tick++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, tick < 5 ? 0 : 10));
    });
    if (tick >= 4 && host.textContent && !host.querySelector('[aria-busy="true"], .animate-ms-shimmer')) break;
  }
}

async function mount(ui: ReactElement, body: unknown) {
  get.mockImplementation(async (url: string) => {
    if (url !== URL) throw new Error(`unexpected GET ${url}`);
    if (body instanceof Error) throw body;
    return { data: body };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  });
  await flush();
}

function byText(selector: string, text: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.trim() === text);
  if (!found) throw new Error(`no ${selector} "${text}" in: ${document.body.textContent}`);
  return found;
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
  await flush();
}

async function choose(label: string, value: string) {
  const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
}

async function type(label: string, text: string) {
  const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
}

const tableRows = () => [...host.querySelectorAll("table tbody tr")];
const tableText = () => tableRows().map((tr) => tr.textContent ?? "");

function debtor(overrides: object) {
  return {
    link_id: 1,
    lcup_student_id: 101,
    name: "Aziz Tursunov",
    user: { id: 9, name: "Aziz Tursunov", username: "aziz", section: "students" },
    phone: "+998901112233",
    parent_phone: "+998907778899",
    groups: ["Junior G21 | Math | Vali"],
    group_rows: [{ name: "Junior G21 | Math | Vali", level: "junior", classroom_id: 21 }],
    teachers: ["Vali Karimov"],
    in_group: true,
    debt: 600_000,
    last_payment_on: "2026-09-04",
    frozen: false,
    exempt: false,
    ...overrides,
  };
}

const MALIKA = debtor({
  link_id: 2,
  lcup_student_id: 102,
  name: "Malika Saidova",
  user: null,
  phone: "+998935550011",
  parent_phone: "",
  groups: [],
  group_rows: [],
  teachers: [],
  in_group: false,
  debt: 400_000,
  last_payment_on: null,
});
const BOBUR = debtor({
  link_id: 3,
  lcup_student_id: 103,
  name: "Bobur Aliev",
  user: { id: 10, name: "Bobur Aliev", username: "bobur", section: "public" },
  phone: "+998944440000",
  parent_phone: "",
  groups: ["Senior G5 | English"],
  group_rows: [{ name: "Senior G5 | English", level: "senior", classroom_id: null }],
  teachers: ["Dilnoza Rahimova"],
  debt: 300_000,
  frozen: true,
});
const AZIZ = debtor({ debt: 900_000 });

describe("the debtors list", () => {
  it("lists every student who owes, those in no group too, the biggest debt first", async () => {
    // The server's order is not trusted: the table sorts by the debt itself.
    await mount(<DebtorsPanel />, [MALIKA, BOBUR, AZIZ]);
    const rows = tableText();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("Aziz Tursunov");
    expect(rows[1]).toContain("Malika Saidova");
    expect(rows[2]).toContain("Bobur Aliev");
    expect(rows[0].startsWith("1")).toBe(true);
    expect(host.textContent).toContain("Jami: 1,600,000 so'm · 3 ta talaba");
  });

  it("counts students, and how many of them are in no group", async () => {
    await mount(<DebtorsPanel />, [AZIZ, MALIKA, BOBUR]);
    const glance = host.querySelector('section[aria-label="Qarz qisqacha"]')!.textContent ?? "";
    expect(glance).toContain("Qarzdor talabalar3");
    expect(glance).toContain("1 tasi guruhsiz");
    expect(glance).toMatch(/Jami qarz1,600,000\s*so'm/);
    expect(glance).toContain("Qarz uchun muzlatilgan1");
  });

  it("shows a balance as a signed number in a critical cell, with no words beside it", async () => {
    await mount(<DebtorsPanel />, [AZIZ]);
    // lc-up's "−900,000 so'm": the unit after the number in the cell, the head just "Balans".
    expect(byText("th", "Balans")).toBeTruthy();
    const cell = byText("td", `${MINUS}900,000 so'm`);
    expect(cell.getAttribute("data-verdict")).toBe("critical");
    expect(tableText()[0]).not.toMatch(/Qarzi bor|To'langan|Qarzda|Oldindan/);
  });

  it("links the student, gives the parent's phone under the name and the student's own beside it", async () => {
    await mount(<DebtorsPanel />, [AZIZ, BOBUR]);
    const name = byText("table a", "Aziz Tursunov");
    expect(name.getAttribute("href")).toBe("/ops/students/9");
    // A learner who became public lives under /ops/public.
    expect(byText("table a", "Bobur Aliev").getAttribute("href")).toBe("/ops/public/10");
    expect(tableText()[0]).toContain("Ota-ona +998 90 777 88 99");
    expect(tableText()[0]).toContain("+998 90 111 22 33");
    expect(tableText()[0]).toContain("4-sentabr, 2026"); // the last payment, as lc-up writes a date
    const call = host.querySelector<HTMLAnchorElement>(`table a[aria-label="Qo'ng'iroq qilish: Aziz Tursunov"]`);
    expect(call?.getAttribute("href")).toBe("tel:+998901112233");
  });

  it("draws a group as a course tag that opens the class, and a student in no group as such", async () => {
    await mount(<DebtorsPanel />, [AZIZ, MALIKA]);
    const tag = host.querySelector<HTMLElement>('table [data-course="junior"]');
    expect(tag?.textContent).toBe("Junior G21 | Math | Vali");
    expect(tag?.closest("a")?.getAttribute("href")).toBe("/ops/classrooms/21");
    expect(tableText()[1]).toContain("Guruhsiz");
    expect(tableText()[1]).toContain("Akkaunti yo'q");
  });

  it("draws a card per student on a phone", async () => {
    await mount(<DebtorsPanel />, [AZIZ, MALIKA]);
    const cards = [...host.querySelectorAll('ul[aria-label="Qarzdor talabalar"] > li')];
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain(`${MINUS}900,000`);
    expect(cards[1].textContent).toContain("Guruhsiz");
  });
});

describe("filters", () => {
  it("narrows by name, phone, group and teacher, and clears", async () => {
    await mount(<DebtorsPanel />, [AZIZ, MALIKA, BOBUR]);
    await type("Ism", "malika");
    expect(tableText()).toHaveLength(1);
    expect(tableText()[0]).toContain("Malika Saidova");

    await click(byText("button", "Tozalash"));
    await type("Telefon", "90 777 88");
    expect(tableText().map((r) => r.includes("Aziz Tursunov"))).toEqual([true]);

    await click(byText("button", "Tozalash"));
    await choose("Guruh", "Senior G5 | English");
    expect(tableText()).toHaveLength(1);
    expect(host.textContent).toContain("Jami: 300,000 so'm · 1 ta talaba");

    await click(byText("button", "Tozalash"));
    await choose("O'qituvchi", "Vali Karimov");
    expect(tableText()[0]).toContain("Aziz Tursunov");
    expect(tableText()).toHaveLength(1);
  });

  it("counts each status chip against the other filters, and filters by it", async () => {
    await mount(<DebtorsPanel />, [AZIZ, MALIKA, BOBUR]);
    const chip = (label: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Holat"] button')].find((b) => b.textContent?.startsWith(label))!;
    expect(chip("Barchasi").textContent).toBe("Barchasi 3");
    expect(chip("Guruhsiz").textContent).toBe("Guruhsiz 1");
    expect(chip("Qarz uchun muzlatilgan").textContent).toBe("Qarz uchun muzlatilgan 1");

    await click(chip("Guruhsiz"));
    expect(chip("Guruhsiz").getAttribute("aria-pressed")).toBe("true");
    expect(tableText().map((r) => r.includes("Malika Saidova"))).toEqual([true]);

    // Another filter changes what the chips count.
    await click(chip("Guruhsiz"));
    await choose("O'qituvchi", "Vali Karimov");
    expect(chip("Barchasi").textContent).toBe("Barchasi 1");
    expect(chip("Guruhsiz").textContent).toBe("Guruhsiz 0");
  });

  it("says so when nothing matches, apart from nobody owing", async () => {
    await mount(<DebtorsPanel />, [AZIZ]);
    await type("Ism", "nobody like this");
    // lc-up's empty list: the table's head stays, with one red row.
    const empty = host.querySelector("table tbody tr[data-empty-row]");
    expect(empty?.textContent).toContain("Ma'lumot topilmadi");
    expect(empty?.textContent).toContain("Ko'proq talabani ko'rish uchun filtrni tozalang.");
    expect(host.querySelector("table thead")?.textContent).toContain("Talaba");
    expect(host.textContent).not.toContain("Qarzdorlar yo'q");
  });

  it("matches a phone by its digits, whatever the spaces", () => {
    const f = { name: "", phone: "935 550", group: "", teacher: "", status: "" as const };
    expect(passes(MALIKA as never, f)).toBe(true);
    expect(passes(AZIZ as never, f)).toBe(false);
  });
});

describe("pages", () => {
  it("pages a long list, 150 a page unless asked otherwise", { timeout: 20000 }, async () => {
    const many = Array.from({ length: 160 }, (_, i) => debtor({ link_id: 100 + i, lcup_student_id: 1000 + i, name: `Student ${i}`, debt: 1000 + i }));
    await mount(<DebtorsPanel />, many);
    expect(tableRows()).toHaveLength(150);
    expect(host.querySelector('nav[aria-label="Sahifalar"]')?.textContent).toContain("1–150 / 160 ta talaba · eng katta qarz birinchi");
    const size = host.querySelector<HTMLSelectElement>('nav[aria-label="Sahifalar"] select')!;
    await act(async () => {
      size.value = "50";
      size.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
    expect(tableRows()).toHaveLength(50);
  });
});

describe("the row's ⋮ and the freeze", () => {
  it("asks first, then exempts the student from the freeze", async () => {
    post.mockResolvedValue({ data: { link_id: 3, exempt: true } });
    await mount(<DebtorsPanel />, [BOBUR]);
    expect(tableText()[0]).toContain("Muzlatilgan");

    await click(host.querySelector<HTMLButtonElement>('table button[aria-label="Amallar: Bobur Aliev"]')!);
    await click(byText('[role="menuitem"]', "Muzlatishdan ozod qilish"));
    expect(post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Hozir muzlatilgan — darhol muzdan chiqariladi.");

    await click(byText("button", "Ha, ozod qilish"));
    expect(post).toHaveBeenCalledWith("/lcup/finance/exempt/3/", { exempt: true });
  });

  it("removes an exemption", async () => {
    post.mockResolvedValue({ data: { link_id: 1, exempt: false } });
    await mount(<DebtorsPanel />, [debtor({ exempt: true })]);
    expect(tableText()[0]).toContain("Ozod");
    await click(host.querySelector<HTMLButtonElement>('table button[aria-label="Amallar: Aziz Tursunov"]')!);
    await click(byText('[role="menuitem"]', "Ozodlikni bekor qilish"));
    expect(post).toHaveBeenCalledWith("/lcup/finance/exempt/1/", { exempt: false });
  });

  it("offers an SMS to the student through the composer", async () => {
    await mount(<DebtorsPanel />, [AZIZ]);
    await click(host.querySelector<HTMLButtonElement>('table button[aria-label="Amallar: Aziz Tursunov"]')!);
    expect(byText('[role="menuitem"]', "SMS yuborish…").getAttribute("href")).toBe("/ops/sms/campaigns/new?student=9");
  });

  it("offers only what the viewer may do: no SMS without send_sms", async () => {
    state.me = { ...ACCOUNTANT_ME, permissions: ACCOUNTANT_ME.permissions.filter((p) => p !== "debt_freeze") };
    await mount(<DebtorsPanel />, [AZIZ]);
    await click(host.querySelector<HTMLButtonElement>('table button[aria-label="Amallar: Aziz Tursunov"]')!);
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent);
    expect(items).toEqual(["Talaba sahifasini ochish"]);
  });
});

describe("SMS this list", () => {
  it("opens the composer on every debtor, for whoever may send", async () => {
    await mount(<SmsDebtorsLink />, []);
    expect(byText("a", "Ro'yxatga SMS yuborish").getAttribute("href")).toBe("/ops/sms/campaigns/new?audience=debtors");
  });

  it("is not offered to someone the composer would refuse", async () => {
    state.me = ACCOUNTANT_ME;
    await mount(<SmsDebtorsLink />, []);
    expect(host.textContent).not.toContain("SMS yuborish");
  });
});

describe("states", () => {
  it("shows an error with Retry, not the empty state, when the list does not load", async () => {
    await mount(<DebtorsPanel />, new Error("boom"));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Xatolik yuz berdi: qarzdorlar ro'yxati yuklanmadi.");
    expect(host.textContent).toContain("Qayta urinish");
    expect(host.textContent).not.toContain("Qarzdorlar yo'q");
  });

  it("is calm when nobody owes anything", async () => {
    await mount(<DebtorsPanel />, []);
    expect(host.textContent).toContain("Qarzdorlar yo'q");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("IZOH (lc-up's note beside a debtor)", () => {
  const NOTED = debtor({ account_id: 9, note: "Dekabr oxirida to'laydi" });
  const izoh = () => tableRows()[0].querySelectorAll("td")[6];

  it("shows the note in its own column after the balance", async () => {
    await mount(<DebtorsPanel />, [NOTED]);
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads.indexOf("Izoh")).toBe(heads.indexOf("Balans") + 1);
    expect(izoh().textContent).toBe("Dekabr oxirida to'laydi");
    // Without manage_expenses it is just words.
    expect(izoh().querySelector("button")).toBeNull();
  });

  it("opens the note in a small dialog and saves it on the debtor's ledger account", async () => {
    state.me = OWNER_ME;
    post.mockResolvedValue({ data: { account_id: 9, note: "Yanvarda", updated_at: "2026-12-03T10:00:00+05:00" } });
    await mount(<DebtorsPanel />, [NOTED]);
    await click(izoh().querySelector("button")!);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Izoh: Aziz Tursunov");
    const area = dialog.querySelector("textarea")!;
    expect(area.value).toBe("Dekabr oxirida to'laydi");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Yanvarda");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(byText("button", "Saqlash"));
    expect(post).toHaveBeenCalledWith("/billing/accounts/9/note/", { note: "Yanvarda" });
  });

  it("offers to write one where there is none, but not for a student with no ledger account", async () => {
    state.me = OWNER_ME;
    await mount(<DebtorsPanel />, [debtor({ account_id: 9, note: "" }), debtor({ link_id: 3, lcup_student_id: 103, name: "Zero Account", debt: 100, account_id: null, note: "" })]);
    expect(izoh().querySelector("button")?.getAttribute("aria-label")).toBe("Izoh yozish: Aziz Tursunov");
    expect(tableRows()[1].querySelectorAll("td")[6].querySelector("button")).toBeNull();
  });
});

/**
 * Sozlamalar › Kurslar and Ball va tangalar: the course list in lc-up's words, add / edit / archive sent as the API
 * takes them, read-only for the desk; the coin settings shown as the server prices them, and each card saving only
 * what changed. Also the group form's price, which follows the matching course unless typed by hand.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, click, fieldControl, fill, flush, maybeButton, pick } from "@/features/finance/income/__tests__/dom";

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();

vi.mock("@/lib/api", () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
    delete: vi.fn(),
  },
}));

const { CoursesPage, suggestedName } = await import("../CoursesPage");
const { CoinsPage } = await import("../CoinsPage");
const { courseFor } = await import("../catalogApi");
const { withCoursePrice, BLANK } = await import("@/features/ops/classrooms/CreateClassroomModal");

const COURSES = [
  {
    id: 1, name: "Junior Math", level: "junior", subject: "MATH", key: "Junior Math", monthly_price: 500000, lessons_per_month: 12,
    lesson_minutes: 90, description: "Asosiy kurs", archived: false, groups: 3, updated_at: null, updated_by: "",
  },
  {
    id: 2, name: "Individualniy Math", level: "", subject: "MATH", key: "", monthly_price: 3000000, lessons_per_month: 8,
    lesson_minutes: 60, description: "", archived: false, groups: 0, updated_at: null, updated_by: "",
  },
  {
    id: 3, name: "Senior English", level: "senior", subject: "ENGLISH", key: "Senior English", monthly_price: 450000, lessons_per_month: 12,
    lesson_minutes: 90, description: "", archived: true, groups: 0, updated_at: null, updated_by: "",
  },
] as const;

const COINS = {
  attendance: [
    { event: "ATTENDANCE_PRESENT", label: "Vaqtida qatnashganlar", points: 5, grants_xp: true, default: 5, saved: false },
    { event: "ATTENDANCE_LATE", label: "Kech qolib qatnashganlar", points: 3, grants_xp: true, default: 3, saved: false },
  ],
  reasons: [
    { event: "HOMEWORK", label: "Uy vazifasi (100% bajarilganda)", points: 15, grants_xp: true, default: 15, saved: false },
    { event: "MIDTERM_PASS", label: "Midterm'dan o'tdi", points: 20, grants_xp: true, default: 20, saved: true },
  ],
  points_per_coin: 10,
  season: "Season 1",
  support_group_step: 5,
  support_group_step_default: 5,
  support_group_max: 2,
  support_ladder: [10, 15],
  can_manage: true,
};

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  get.mockReset();
  post.mockReset();
  patch.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function serve({ manage = true, coins = COINS as unknown, failCourses = false } = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === "/catalog/courses/") {
      if (failCourses) throw apiError(500, "boom");
      return { data: { courses: COURSES, can_manage: manage } };
    }
    if (url === "/catalog/coins/") return { data: { ...(coins as object), can_manage: manage } };
    throw new Error(`unexpected GET ${url}`);
  });
}

async function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  });
  await flush();
}

describe("Kurslar", () => {
  it("lists the courses with price, lessons, length and live groups; archived ones marked", async () => {
    serve();
    await mount(<CoursesPage />);
    expect(host.textContent).toContain("Kurslar ro'yxati");
    expect(host.querySelector("[data-list-count]")?.textContent).toBe("2");
    const heads = [...host.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    expect(heads.slice(0, 7)).toEqual(["T/R", "Nomi", "Oylik narx", "Oyiga darslar", "Dars davomiyligi", "Guruhlar", "Izoh"]);
    const [junior, individual, senior] = [...host.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(junior).toContain("500,000 so'm");
    expect(junior).toContain("12 ta dars");
    expect(junior).toContain("90 daqiqa");
    expect(junior).toContain("3 ta guruh");
    expect(individual).toContain("3,000,000 so'm");
    expect(individual).toContain("—");
    expect(senior).toContain("Arxivlangan");
    expect(maybeButton("Arxivdan chiqarish: Senior English")).toBeDefined();
  });

  it("adds a course named like the reports when no name is typed", async () => {
    serve();
    post.mockResolvedValue({ data: COURSES[0] });
    await mount(<CoursesPage />);
    await click(button("Kurs qo'shish"));
    await pick(fieldControl("Daraja"), "Middle");
    await fill(fieldControl("Oylik narx"), "550000");
    await click(button("Saqlash"));
    expect(post).toHaveBeenCalledWith("/catalog/courses/", {
      name: "Middle Math", subject: "MATH", level: "middle", monthly_price: 550000, lessons_per_month: 12, lesson_minutes: 90, description: "",
    });
  });

  it("edits and archives through the course's own address, and says a refusal in the server's words", async () => {
    serve();
    patch.mockRejectedValueOnce(apiError(400, "Junior Math kursi allaqachon bor"));
    await mount(<CoursesPage />);
    await click(button("Tahrirlash: Junior Math"));
    await fill(fieldControl("Oylik narx"), "650000");
    await click(button("Saqlash"));
    expect(patch.mock.calls[0][0]).toBe("/catalog/courses/1/");
    expect(patch.mock.calls[0][1]).toMatchObject({ monthly_price: 650000, name: "Junior Math" });
    expect(document.body.textContent).toContain("allaqachon bor");
    patch.mockResolvedValueOnce({ data: COURSES[0] });
    await click(button("Arxivlash: Junior Math"));
    expect(patch).toHaveBeenLastCalledWith("/catalog/courses/1/", { archived: true });
  });

  it("is read-only for the desk", async () => {
    serve({ manage: false });
    await mount(<CoursesPage />);
    expect(maybeButton("Kurs qo'shish")).toBeUndefined();
    expect(maybeButton("Tahrirlash: Junior Math")).toBeUndefined();
  });

  it("a failed load is an error, not an empty list", async () => {
    serve({ failCourses: true });
    await mount(<CoursesPage />);
    expect(host.textContent).toContain("Xatolik yuz berdi: kurslar ro'yxati yuklanmadi.");
  });

  it("names a course as the reports do", () => {
    expect(suggestedName("junior", "MATH")).toBe("Junior Math");
    expect(suggestedName("", "ENGLISH")).toBe("");
  });
});

/** The Saqlash of one card. */
const saveIn = (card: string) => document.querySelector(`section[aria-label="${card}"] button`) as HTMLButtonElement;

describe("Ball va tangalar", () => {
  it("shows what attendance and each earning pays, and the coin settings", async () => {
    serve();
    await mount(<CoinsPage />);
    expect((fieldControl("Vaqtida qatnashganlar") as HTMLInputElement).value).toBe("5");
    expect((fieldControl("Kech qolib qatnashganlar") as HTMLInputElement).value).toBe("3");
    expect((fieldControl("Kelmagan") as HTMLInputElement).value).toBe("0");
    expect(host.textContent).toContain("Uy vazifasi (100% bajarilganda)");
    expect((fieldControl("1 tanga uchun necha ball") as HTMLInputElement).value).toBe("10");
    expect(host.textContent).toContain("1 ta talaba — 10 ball, 2 ta talaba — 15 ball");
  });

  it("each card saves only what changed", async () => {
    serve();
    patch.mockResolvedValue({ data: COINS });
    await mount(<CoinsPage />);
    await fill(fieldControl("Vaqtida qatnashganlar"), "6");
    await click(saveIn("Darsda ishtiroki uchun ballar soni"));
    expect(patch).toHaveBeenLastCalledWith("/catalog/coins/", { points: { ATTENDANCE_PRESENT: 6 } });

    await fill(document.querySelector('[aria-label="Midterm\'dan o\'tdi: ball"]') as HTMLElement, "25");
    await click(saveIn("Ball uchun sabablar"));
    expect(patch).toHaveBeenLastCalledWith("/catalog/coins/", { points: { MIDTERM_PASS: 25 } });

    await fill(fieldControl("Support: har bir qo'shimcha talaba uchun"), "7");
    await click(saveIn("Tanga sozlamalari"));
    expect(patch).toHaveBeenLastCalledWith("/catalog/coins/", { support_group_step: 7 });
  });

  it("is read-only for the desk", async () => {
    serve({ manage: false });
    await mount(<CoinsPage />);
    expect(maybeButton("Saqlash")).toBeUndefined();
    expect((fieldControl("Vaqtida qatnashganlar") as HTMLInputElement).readOnly).toBe(true);
  });
});

describe("The group form's price", () => {
  const courses = COURSES as unknown as Parameters<typeof courseFor>[0];

  it("finds the live course of a level and subject", () => {
    expect(courseFor(courses, "junior", "MATH")?.id).toBe(1);
    expect(courseFor(courses, "senior", "ENGLISH")).toBeNull(); // archived
    expect(courseFor(courses, "", "MATH")).toBeNull();
  });

  it("follows the course until a price is typed by hand", () => {
    const picked = withCoursePrice({ ...BLANK, subject: "MATH", level: "junior" }, courses);
    expect(picked.monthlyPrice).toBe("500000");
    // Another level with no course clears the prefilled price.
    expect(withCoursePrice({ ...picked, level: "middle" }, courses).monthlyPrice).toBe("");
    // A typed price stays.
    const typed = { ...picked, monthlyPrice: "420000", priceTyped: true };
    expect(withCoursePrice({ ...typed, level: "middle" }, courses).monthlyPrice).toBe("420000");
    // Even one typed equal to the course's price: it is the operator's, not the course's.
    const same = { ...picked, monthlyPrice: "500000", priceTyped: true };
    expect(withCoursePrice({ ...same, level: "middle" }, courses).monthlyPrice).toBe("500000");
    // Emptied by hand, the field follows the course again.
    expect(withCoursePrice({ ...BLANK, subject: "MATH", level: "junior", priceTyped: false }, courses).monthlyPrice).toBe("500000");
    // No courses loaded: nothing changes.
    expect(withCoursePrice({ ...BLANK, level: "junior" }, undefined).monthlyPrice).toBe("");
  });
});

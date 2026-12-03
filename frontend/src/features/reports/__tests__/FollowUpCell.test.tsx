/** lc-up's GAPLASHILDIMI: the three faces, the dialog that marks and unmarks, and who may write. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, click, dialog, hasButton, mount, refusal, setUp, tearDown, text, type } from "@/features/finance/salaries/__tests__/harness";

const state = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("@/hooks/useMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMe")>()),
  useMe: () => ({ me: state.me }),
}));
const post = vi.fn();
const del = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: (...a: unknown[]) => post(...a), patch: vi.fn(), delete: (...a: unknown[]) => del(...a) } }));

const { ACCOUNTANT_ME, ADMIN_ME } = await import("@/features/ops/testing/me");
const { FollowUpCell } = await import("../FollowUpCell");

const STUDENT = { id: 5, name: "Aziz Tursunov" };
const MARK = { student: 5, report: "davomat" as const, month: "2026-12", talked: false, note: "O'chiq", by: "Ali Admin", at: "2026-12-03T10:00:00+05:00" };

beforeEach(() => {
  setUp();
  state.me = ADMIN_ME;
  post.mockReset();
  del.mockReset();
});
afterEach(tearDown);

describe("FollowUpCell", () => {
  it("reads Bog'lanilmagan until a call is marked", async () => {
    await mount(<FollowUpCell student={STUDENT} report="davomat" month="2026-12" mark={undefined} />);
    expect(text()).toContain("Bog'lanilmagan");
  });

  it("shows Ko'tarmadi in red with its note", async () => {
    await mount(<FollowUpCell student={STUDENT} report="davomat" month="2026-12" mark={MARK} />);
    expect(document.querySelector('[data-followup="no-answer"]')?.textContent).toContain("Ko'tarmadi");
    expect(text()).toContain("O'chiq");
  });

  it("marks a call with a note", async () => {
    post.mockResolvedValue({ data: { ...MARK, talked: true, note: "Ertaga keladi" } });
    await mount(<FollowUpCell student={STUDENT} report="davomat" month="2026-12" mark={undefined} />);
    await click(button("Gaplashildimi: Aziz Tursunov"));
    expect(dialog().textContent).toContain("Ko'tardi");
    await type("Izoh", "Ertaga keladi", dialog());
    await click(button("Saqlash", dialog()));
    expect(post).toHaveBeenCalledWith("/reports/students/followups/", { student: 5, report: "davomat", month: "2026-12", talked: true, note: "Ertaga keladi" });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("takes a mark away", async () => {
    del.mockResolvedValue({ data: null });
    await mount(<FollowUpCell student={STUDENT} report="davomat" month="2026-12" mark={MARK} />);
    await click(button("Gaplashildimi: Aziz Tursunov"));
    await click(button("Belgini olib tashlash", dialog()));
    expect(del).toHaveBeenCalledWith("/reports/students/followups/", { params: { student: "5", report: "davomat", month: "2026-12" } });
  });

  it("keeps the dialog open with the server's refusal", async () => {
    post.mockRejectedValue(refusal(403, "Ruxsat yo'q"));
    await mount(<FollowUpCell student={STUDENT} report="davomat" month="2026-12" mark={undefined} />);
    await click(button("Gaplashildimi: Aziz Tursunov"));
    await click(button("Saqlash", dialog()));
    expect(dialog().textContent).toContain("Ruxsat yo'q");
  });

  it("only shows for someone without edit_people", async () => {
    state.me = ACCOUNTANT_ME;
    await mount(<FollowUpCell student={STUDENT} report="davomat" month="2026-12" mark={undefined} />);
    expect(text()).toContain("Bog'lanilmagan");
    expect(hasButton("Gaplashildimi: Aziz Tursunov")).toBe(false);
  });

  it("as a leaving reason it asks for the reason itself", async () => {
    post.mockResolvedValue({ data: { ...MARK, report: "chiqish", talked: true, note: "Transfer" } });
    await mount(<FollowUpCell student={STUDENT} report="chiqish" month="2026-12" variant="reason" reason="Sabab belgilanmagan" mark={undefined} />);
    expect(text()).toContain("Sabab belgilanmagan");
    await click(button("Sabab: Aziz Tursunov"));
    expect(button("Saqlash", dialog()).disabled).toBe(true);
    await type("Sabab", "Transfer", dialog());
    await click(button("Saqlash", dialog()));
    expect(post).toHaveBeenCalledWith("/reports/students/followups/", { student: 5, report: "chiqish", month: "2026-12", talked: true, note: "Transfer" });
  });
});

/**
 * The debtors' list reaches the page as the server sends it: `account_id` and `note` (moliya part 3, IZOH) are not
 * dropped by a field whitelist — a mapper that dropped new fields once crashed prod. And the note's own POST.
 */
import { describe, expect, it, vi } from "vitest";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }));

const { financeApi } = await import("../financeApi");

describe("financeApi debtors", () => {
  it("keeps account_id and note on every row", async () => {
    get.mockResolvedValue({ data: [{ link_id: 1, name: "A", debt: 5, account_id: 9, note: "Ertaga" }, { link_id: 2, name: "B", debt: 1, account_id: null, note: "" }] });
    const rows = await financeApi.debtors();
    expect(get).toHaveBeenCalledWith("/lcup/finance/debtors/");
    expect(rows.map((r) => [r.account_id, r.note])).toEqual([
      [9, "Ertaga"],
      [null, ""],
    ]);
  });

  it("saves a note on the ledger account", async () => {
    post.mockResolvedValue({ data: { account_id: 9, note: "Ertaga", updated_at: "x" } });
    expect(await financeApi.setNote(9, "Ertaga")).toMatchObject({ note: "Ertaga" });
    expect(post).toHaveBeenCalledWith("/billing/accounts/9/note/", { note: "Ertaga" });
  });
});

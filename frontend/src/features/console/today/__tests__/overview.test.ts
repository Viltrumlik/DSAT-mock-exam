/** What the Shortcuts card counts the groups by: the classroom list's Status facet, else its total. */
import { describe, expect, it } from "vitest";

import { classCounts } from "../cards";

describe("Today's cards", () => {
  it("reads the active groups off the classroom list's Status facet, else only the total", () => {
    expect(classCounts({ count: 40, filters: [{ key: "status", options: [{ value: "active", count: 34 }, { value: "archived", count: 6 }] }] })).toEqual({ total: 40, active: 34 });
    expect(classCounts({ count: 14 })).toEqual({ total: 14, active: null });
  });
});

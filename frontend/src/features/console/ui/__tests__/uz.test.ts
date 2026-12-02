/**
 * The admin console's Uzbek words for dates, weekdays, money and counts (PLAN console-uz, 2026-12-02): lc-up's own
 * forms — "1-dekabr, 2026", "Du Se Ch Pa Ju Sh Ya", "35,000 so'm", "588 ta talaba".
 */
import { describe, expect, it } from "vitest";

import {
  UZ_MONTHS,
  UZ_WEEKDAYS,
  UZ_WEEKDAYS_SHORT,
  uzCount,
  uzDate,
  uzDateShort,
  uzMoney,
  uzMonth,
  uzNumber,
  uzWeekday,
} from "../uz";
import { signedAmount } from "../ruled";

describe("uzMonth", () => {
  it("names the month 1–12 in lower case, as lc-up writes it", () => {
    expect(uzMonth(1)).toBe("yanvar");
    expect(uzMonth(9)).toBe("sentabr");
    expect(uzMonth(12)).toBe("dekabr");
    expect(UZ_MONTHS).toHaveLength(12);
    expect(UZ_MONTHS).toEqual(["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"]);
  });

  it("has nothing for a number that is not a month", () => {
    expect(uzMonth(0)).toBe("");
    expect(uzMonth(13)).toBe("");
    expect(uzMonth(Number.NaN)).toBe("");
  });
});

describe("uzDate", () => {
  it("writes a calendar day as '1-dekabr, 2026', with no time-zone shift", () => {
    expect(uzDate("2026-12-01")).toBe("1-dekabr, 2026");
    expect(uzDate("2027-01-31")).toBe("31-yanvar, 2027");
  });

  it("reads a moment in Tashkent", () => {
    // 20:30 UTC on 30 Nov is already 1 Dec in Tashkent (UTC+5).
    expect(uzDate("2026-11-30T20:30:00Z")).toBe("1-dekabr, 2026");
    expect(uzDate(new Date("2026-03-08T10:00:00+05:00"))).toBe("8-mart, 2026");
  });

  it("has a short form without the year", () => {
    expect(uzDateShort("2026-12-01")).toBe("1-dekabr");
    expect(uzDateShort("2026-11-30T20:30:00Z")).toBe("1-dekabr");
  });

  it("is empty for no date or a broken one", () => {
    expect(uzDate(null)).toBe("");
    expect(uzDate(undefined)).toBe("");
    expect(uzDate("")).toBe("");
    expect(uzDate("not a date")).toBe("");
    expect(uzDateShort(new Date(Number.NaN))).toBe("");
  });
});

describe("weekdays", () => {
  it("are Monday first, two letters each", () => {
    expect(UZ_WEEKDAYS_SHORT).toEqual(["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"]);
    expect(UZ_WEEKDAYS).toEqual(["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"]);
  });

  it("names a day's weekday in full", () => {
    // 1 Dec 2026 is a Tuesday.
    expect(uzWeekday("2026-12-01")).toBe("Seshanba");
    expect(uzWeekday("2026-12-06")).toBe("Yakshanba");
    expect(uzWeekday(null)).toBe("");
  });
});

describe("money and numbers", () => {
  it("groups digits by commas, as lc-up does, and puts so'm after", () => {
    expect(uzMoney(35000)).toBe("35,000 so'm");
    expect(uzMoney(0)).toBe("0 so'm");
    expect(uzMoney(1250000)).toBe("1,250,000 so'm");
    expect(uzMoney(-153846)).toBe("−153,846 so'm");
    expect(uzNumber(588)).toBe("588");
    expect(uzNumber(135500000)).toBe("135,500,000");
  });

  it("groups exactly as the console's signed balances do", () => {
    for (const n of [0, 7, 999, 1000, -41666, 1250000]) expect(uzMoney(n)).toBe(`${signedAmount(n)} so'm`);
  });

  it("is empty for a missing amount", () => {
    expect(uzMoney(null)).toBe("");
    expect(uzMoney(undefined)).toBe("");
    expect(uzMoney(Number.NaN)).toBe("");
  });
});

describe("uzCount", () => {
  it("counts the way lc-up does, with no plural: '588 ta talaba'", () => {
    expect(uzCount(588, "talaba")).toBe("588 ta talaba");
    expect(uzCount(1, "guruh")).toBe("1 ta guruh");
    expect(uzCount(0, "to'lov")).toBe("0 ta to'lov");
    expect(uzCount(12500, "SMS")).toBe("12,500 ta SMS");
  });
});

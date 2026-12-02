import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  campaignBadge,
  dateTime,
  fillPattern,
  hourLabel,
  isAscii,
  kindLabel,
  money,
  roleLabel,
  skipLabel,
  slotLabel,
  slotsOf,
  smsParts,
  splitCounts,
  statusBadge,
  templateBadge,
  templateOption,
  todayInTashkent,
} from "../format";

/**
 * The words and numbers the SMS panel prints. Money is what an admin weighs before a paid send,
 * so its shape is pinned exactly: digits grouped by threes and the currency kept on the same line.
 */

const NB = " ";

describe("money", () => {
  it("groups by threes with commas, as lc-up does, and keeps so'm on the line with a non-breaking space", () => {
    expect(money(1020)).toBe(`1,020${NB}so'm`);
    expect(money(170)).toBe(`170${NB}so'm`);
    expect(money(1_250_000)).toBe(`1,250,000${NB}so'm`);
  });

  it("keeps the sign of a debt and never prints -0", () => {
    expect(money(-150_000)).toBe(`-150,000${NB}so'm`);
    expect(money(0)).toBe(`0${NB}so'm`);
    expect(money(-0.2)).toBe(`0${NB}so'm`);
  });

  it("is a dash when there is no figure", () => {
    expect(money(null)).toBe("—");
    expect(money(undefined)).toBe("—");
    expect(money(Number.NaN)).toBe("—");
  });
});

describe("smsParts", () => {
  it("counts plain ASCII at 160, then 153 a part", () => {
    expect(smsParts("a".repeat(160))).toBe(1);
    expect(smsParts("a".repeat(161))).toBe(2);
    expect(smsParts("a".repeat(306))).toBe(2);
    expect(smsParts("a".repeat(307))).toBe(3);
  });

  it("counts any non-ASCII text at 70, then 67 a part", () => {
    expect(smsParts("ʻ".repeat(70))).toBe(1);
    expect(smsParts("ʻ".repeat(71))).toBe(2);
    expect(smsParts(`${"a".repeat(69)}ʻ`)).toBe(1);
  });

  it("is 0 for nothing written", () => {
    expect(smsParts("")).toBe(0);
  });

  it("knows ASCII from not", () => {
    expect(isAscii("MASTER SAT'dan")).toBe(true);
    expect(isAscii("Oʻzbekiston")).toBe(false);
  });
});

describe("fillPattern", () => {
  const pattern = "MASTER SAT'dan yozyabmiz. %w{1,4} sizda %d so'm qarz. %w";

  it("fills each slot in order, cutting words to the slot's maximum", () => {
    expect(fillPattern(pattern, ["Karimova Malika Akmal qizi Jr,", "150000", "Rahmat"])).toBe(
      "MASTER SAT'dan yozyabmiz. Karimova Malika Akmal qizi sizda 150000 so'm qarz. Rahmat",
    );
  });

  it("takes one word for a bare %w and turns curly apostrophes plain", () => {
    expect(fillPattern("Salom %w!", ["Gʻulom Ali"])).toBe("Salom G'ulom!");
  });

  it("marks an empty slot instead of dropping it", () => {
    expect(fillPattern("Salom %w!", [""])).toBe("Salom …!");
  });
});

describe("labels", () => {
  it("names a template by its name in a picker", () => {
    const t = { label: "Debt reminder", original: "Salom (STUDENT)", pattern: "Salom %w", status: "reklama" as const };
    expect(templateOption(t)).toBe("Debt reminder · Salom (STUDENT) (reklama narxi)");
  });

  it("names every SMS status, and shows an unknown one as it came", () => {
    expect(statusBadge("DELIVERED")).toEqual({ variant: "success", label: "Yetkazildi" });
    expect(statusBadge("UNDELIVERED").label).toBe("Yetkazilmadi");
    expect(statusBadge("UNCERTAIN").variant).toBe("warning");
    expect(statusBadge("WHATEVER")).toEqual({ variant: "neutral", label: "WHATEVER" });
  });

  it("names the kinds, the roles and the skip reasons", () => {
    expect(kindLabel("debt_warning")).toBe("Qarz eslatmasi");
    expect(kindLabel("campaign")).toBe("Kampaniya");
    expect(kindLabel("test")).toBe("Test");
    expect(roleLabel("student")).toBe("Talaba ismi");
    expect(roleLabel("debt")).toBe("Qarz summasi");
    expect(roleLabel("text")).toBe("Hammaga bir xil matn");
    expect(skipLabel("no_phone")).toBe("lc-up'da telefon yo'q");
    expect(skipLabel("not_freezable")).toBe("not freezable");
    expect(skipLabel("same_phone")).toBe("Telefon bir xil — aka-ukalarga bitta SMS");
    expect(skipLabel("stale_balance")).toBe("Balans eskirgan");
  });

  it("calls a reklama template ad price, and both moderation spellings moderation", () => {
    expect(templateBadge("service").label).toBe("Xizmat");
    expect(templateBadge("reklama").label).toBe("Reklama narxi");
    expect(templateBadge("moderation").label).toBe("Moderatsiyada");
    expect(templateBadge("inproccess").label).toBe("Moderatsiyada");
    expect(templateBadge("gone").label).toBe("O'chirilgan");
  });

  it("names the campaign statuses", () => {
    expect(campaignBadge("SCHEDULED").label).toBe("Rejalashtirilgan");
    expect(campaignBadge("DONE").variant).toBe("success");
    expect(campaignBadge("CANCELLED").label).toBe("Bekor qilingan");
  });

  it("reads a pattern's slots in order", () => {
    expect(slotsOf("%w{1,4} sizda %d so'm. %w")).toEqual([
      { kind: "w", min: 1, max: 4 },
      { kind: "d", min: 1, max: 1 },
      { kind: "w", min: 1, max: 1 },
    ]);
    expect(slotsOf("No slots here.")).toEqual([]);
  });

  it("describes a slot", () => {
    expect(slotLabel({ kind: "w", min: 1, max: 4 })).toBe("1–4 ta so'z");
    expect(slotLabel({ kind: "w", min: 1, max: 1 })).toBe("1 ta so'z");
    expect(slotLabel({ kind: "d", min: 1, max: 1 })).toBe("raqam");
  });

  it("writes an hour as a clock time", () => {
    expect(hourLabel(8)).toBe("08:00");
    expect(hourLabel(20)).toBe("20:00");
  });
});

describe("splitCounts", () => {
  it("counts undelivered, rejected and failed as not delivered, and the rest as other", () => {
    expect(splitCounts(10, { DELIVERED: 5, UNDELIVERED: 1, REJECTED: 1, FAILED: 1, SENT: 1, UNCERTAIN: 1 })).toEqual({
      delivered: 5,
      notDelivered: 3,
      other: 2,
    });
    expect(splitCounts(0, {})).toEqual({ delivered: 0, notDelivered: 0, other: 0 });
  });
});

describe("todayInTashkent", () => {
  it("is the Tashkent calendar day, whatever the machine's zone", () => {
    // 20:30 UTC is already the next day in Tashkent (UTC+5).
    expect(todayInTashkent(new Date("2026-10-31T20:30:00Z"))).toBe("2026-11-01");
    expect(todayInTashkent(new Date("2026-10-31T18:30:00Z"))).toBe("2026-10-31");
  });
});

/**
 * The composer schedules a campaign at a Tashkent hour and labels it so; the campaign page that
 * says when it "Goes out" must name the same hour. On a device three hours behind (Europe/Kyiv
 * in November) a campaign set for 10:00 used to read "07:00" there.
 */
describe("dateTime on a device outside Tashkent", () => {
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
    expect(new Date("2026-11-09T16:00:00+05:00").getHours()).toBe(13);
  });

  it("names the hour and the day by Tashkent's clock", () => {
    expect(dateTime("2026-11-09T16:00:00+05:00")).toBe("9-noyabr, 2026, 16:00");
    // 01:00 on the 10th in Tashkent is still the 9th on the device.
    expect(dateTime("2026-11-10T01:00:00+05:00")).toBe("10-noyabr, 2026, 01:00");
    expect(dateTime(null)).toBe("—");
  });
});

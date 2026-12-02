import { signedAmount } from "./ruled";

/**
 * The admin console's Uzbek forms for dates, weekdays, money and counts (PLAN console-uz, 2026-12-02: "to'liq admin
 * panelni o'zbek tiliga qaytaring"), written the way lc-up writes them: "1-dekabr, 2026", "Du Se Ch Pa Ju Sh Ya",
 * "35,000 so'm", "588 ta talaba". Uzbek Latin with the ASCII apostrophe (So'm, O'qituvchi), as lc-up has it.
 *
 * Every day is a day in Tashkent: a calendar day ("2026-12-01") is read as written, a moment (a full ISO time or a
 * `Date`) is turned into the Tashkent day it fell on.
 */

const TZ = "Asia/Tashkent";

/** The months, January first, in lower case as lc-up writes them in a date ("1-dekabr"). */
export const UZ_MONTHS = [
  "yanvar",
  "fevral",
  "mart",
  "aprel",
  "may",
  "iyun",
  "iyul",
  "avgust",
  "sentabr",
  "oktabr",
  "noyabr",
  "dekabr",
] as const;

/** A calendar's column heads, Monday first. */
export const UZ_WEEKDAYS_SHORT = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"] as const;

/** The weekdays in full, Monday first. */
export const UZ_WEEKDAYS = ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"] as const;

/** Month 1–12 → "yanvar" … "dekabr"; "" for anything else. */
export function uzMonth(month: number): string {
  return Number.isInteger(month) && month >= 1 && month <= 12 ? UZ_MONTHS[month - 1] : "";
}

/** The Tashkent day a value names, as [year, month 1–12, day]; `null` when there is none. */
function dayOf(value: string | Date | null | undefined): [number, number, number] | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") {
    const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (plain) {
      const [y, m, d] = [Number(plain[1]), Number(plain[2]), Number(plain[3])];
      return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? [y, m, d] : null;
    }
  }
  const moment = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(moment.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(moment);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return [part("year"), part("month"), part("day")];
}

/** "2026-12-01" → "1-dekabr, 2026"; a moment → its Tashkent day; "" for no date. */
export function uzDate(value: string | Date | null | undefined): string {
  const day = dayOf(value);
  return day ? `${day[2]}-${uzMonth(day[1])}, ${day[0]}` : "";
}

/** The short form, without the year: "2026-12-01" → "1-dekabr". */
export function uzDateShort(value: string | Date | null | undefined): string {
  const day = dayOf(value);
  return day ? `${day[2]}-${uzMonth(day[1])}` : "";
}

/** The weekday of a day in full: "2026-12-01" → "Seshanba"; "" for no date. */
export function uzWeekday(value: string | Date | null | undefined): string {
  const day = dayOf(value);
  if (!day) return "";
  const sunday0 = new Date(Date.UTC(day[0], day[1] - 1, day[2])).getUTCDay();
  return UZ_WEEKDAYS[(sunday0 + 6) % 7];
}

/** A number grouped by commas as lc-up writes it, a true minus: 135500000 → "135,500,000". The console's one grouping (`signedAmount`). */
export function uzNumber(n: number): string {
  return signedAmount(n);
}

/** Money as lc-up writes it: 35000 → "35,000 so'm", −153846 → "−153,846 so'm"; "" when there is no amount. */
export function uzMoney(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "";
  return `${signedAmount(amount)} so'm`;
}

/** A count with its noun and no plural, as Uzbek and lc-up have it: (588, "talaba") → "588 ta talaba". */
export function uzCount(n: number, noun: string): string {
  return `${uzNumber(n)} ta ${noun}`;
}

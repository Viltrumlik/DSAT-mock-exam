import { uzDate, uzDateShort, uzMonth, uzWeekday } from "@/features/console/ui/uz";

/**
 * The words the student profile and the group page share for a group's facts (lc-up structure, 22 Nov 2026):
 * its days ("Du Ch Ju"), a calendar day as lc-up writes it ("23-oktabr, 2026"), and a weekday's name.
 */

/** `Classroom.lesson_days`: odd days are Monday, Wednesday, Friday; even days Tuesday, Thursday, Saturday. */
export const DAYS_TEXT: Record<string, string> = { ODD: "Du Ch Ju", EVEN: "Se Pa Sh" };

export function daysText(days: string | null | undefined): string {
  return days ? (DAYS_TEXT[days] ?? days) : "";
}

/** The same days in full, as lc-up's group card lists them: "Dushanba, Chorshanba, Juma". */
export const DAYS_FULL: Record<string, string> = { ODD: "Dushanba, Chorshanba, Juma", EVEN: "Seshanba, Payshanba, Shanba" };

export function daysFull(days: string | null | undefined): string {
  return days ? (DAYS_FULL[days] ?? days) : "";
}

/** A lesson's time as lc-up writes it: "16:00 - 18:00" (a start alone stays "16:00"). */
export function lessonTimeText(time: string | null | undefined): string {
  return String(time ?? "")
    .split(/\s*[-–]\s*/)
    .filter(Boolean)
    .join(" - ");
}

/** "Du Ch Ju · 16:00–18:00", whichever half is known; "" when neither is. */
export function scheduleLine(days: string | null | undefined, time: string | null | undefined): string {
  return [daysText(days), (time ?? "").replace("-", "–")].filter(Boolean).join(" · ");
}

/**
 * "23-oktabr, 2026". A bare day ("YYYY-MM-DD") is read as it is — `new Date` would take it as UTC midnight, the day
 * before west of Greenwich; a moment is read on the school's clock (Tashkent). "—" for nothing.
 */
export function dayText(value: string | null | undefined): string {
  if (!value) return "—";
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.test(value);
  if (!bare && Number.isNaN(new Date(value).getTime())) return "—";
  return uzDate(value) || "—";
}

/** "2-noyabr" — a register column's head. */
export function shortDay(iso: string): string {
  return /^(\d{4})-(\d{2})-(\d{2})$/.test(iso) ? uzDateShort(iso) || iso : iso;
}

/** "Dushanba" for "2026-11-23" (a bare day, read as it is). */
export function weekdayOf(iso: string): string {
  return /^(\d{4})-(\d{2})-(\d{2})$/.test(iso) ? uzWeekday(iso) : "";
}

/** "2026-11" → the month segment's name, "Noyabr" (on its own, so capitalised). */
export function monthShort(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  const name = m ? uzMonth(Number(m[2])) : "";
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : month;
}

/** A teacher's surname for a group's title ("Foundation G13 | Math | Aliyev"): the last word of the display name. */
export function teacherSurname(name: string | null | undefined): string {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.length ? words[words.length - 1] : "";
}

/** "Foundation G13 | Math | Aliyev": the group's name and its teacher's surname, as lc-up titles a group. */
export function groupTitle(name: string, teacher: string | null | undefined): string {
  const surname = teacherSurname(teacher);
  return surname ? `${name} | ${surname}` : name;
}

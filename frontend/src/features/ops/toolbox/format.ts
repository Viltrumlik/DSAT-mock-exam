import { uzDate, uzDateShort } from "@/features/console/ui";

/** "2026-11-27" → "27-noyabr, 2026". Read as written: `new Date("2026-11-27")` is midnight UTC, and the copy moves `Date`. */
export function dayText(iso: string | null | undefined): string {
  const text = uzDate(String(iso ?? "").slice(0, 10));
  return text || (iso ? String(iso) : "—");
}

/** The calendar day `days` after "YYYY-MM-DD". */
export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** A moment, in Tashkent: "25-noyabr, 14:05". */
export function stampText(iso: string | null | undefined): string {
  if (!iso) return "—";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return String(iso);
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tashkent" });
  return `${uzDateShort(at)}, ${time}`;
}

/** "+1 kun", "+3 kun": no plural after a number. */
export function offsetText(days: number): string {
  return `+${days} kun`;
}

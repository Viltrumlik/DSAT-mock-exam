import type { PeopleSection } from "@/features/ops/changelist/peopleApi";
import { uzDate } from "@/features/console/ui";
import { formatDate, formatMoment, statusLabel } from "@/features/ops/users/peopleColumns";
import type { PersonCore } from "./personApi";

/** "+998 90 123 45 67" from the stored digits ("998901234567"); anything else as it is. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const d = phone.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("998")) {
    return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  }
  return phone;
}

/** Each people list's name, as the sidebar and the breadcrumb say it. */
export const LIST_LABEL: Record<PeopleSection, string> = { students: "Talabalar", public: "Ommaviy foydalanuvchilar", staff: "Xodimlar" };

/** The account's state in words; a debt freeze says it lifts itself, which an admin's does not. */
export function statusText(person: Pick<PersonCore, "frozen_reason" | "status" | "is_frozen">): string {
  if (person.frozen_reason === "debt") return "Muzlatilgan — to'lanmagan (to'langach ochiladi)";
  if (person.frozen_reason === "admin") return "Muzlatilgan — admin tomonidan";
  return statusLabel(person.status, person.is_frozen);
}

/**
 * A calendar day ("YYYY-MM-DD") as the changelist writes dates: "15-oktabr, 2026". A bare day is read as written
 * (`new Date` would take it as UTC midnight, the day before anywhere west of Greenwich).
 */
export function formatDay(day: string | null | undefined): string {
  if (!day) return "—";
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? uzDate(day) || "—" : formatDate(day);
}

/** "15-oktabr, 2026 14:05" — a moment, to the minute, by the school's clock. */
export function formatDateTime(iso: string | null | undefined): string {
  return formatMoment(iso);
}

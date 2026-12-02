/**
 * The one line under each data graphic (design handoff v0.3, Graphics board · 2): what the shape says that
 * the numbers alone do not. Pure functions, so every sentence is tested.
 */
/** "none": a lesson day that passed with no mark (not held, or not marked) — not counted either way. */
export type Mark = "present" | "late" | "absent" | "excused" | "coming" | "none";
export type WeekdayRow = { day: string; marks: Mark[] };

/** A row's day ("Du", or an older "Mon") → its name inside a sentence, lower case as Uzbek writes it: "juma". */
const DAY_NAME: Record<string, string> = {
  Du: "dushanba",
  Se: "seshanba",
  Ch: "chorshanba",
  Pa: "payshanba",
  Ju: "juma",
  Sh: "shanba",
  Ya: "yakshanba",
  Mon: "dushanba",
  Tue: "seshanba",
  Wed: "chorshanba",
  Thu: "payshanba",
  Fri: "juma",
  Sat: "shanba",
  Sun: "yakshanba",
};
const dayName = (d: string) => DAY_NAME[d] ?? d.toLowerCase();
const and = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} va ${xs[xs.length - 1]}`);
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * "8 ta jumadan 5 tasida kelmagan." — the weekday a learner keeps missing, out of the lessons already held (coming
 * ones don't count; excused ones count as held, not missed). Only said when it stands out: two misses or more
 * and at least 40 % of that day's lessons. `note` names the days that are fine.
 */
export function attendanceFinding(rows: readonly WeekdayRow[]): { line: string; note?: string } {
  const stats = rows.map((r) => {
    const held = r.marks.filter((m) => m !== "coming" && m !== "none");
    const missed = held.filter((m) => m === "absent").length;
    return { day: r.day, held: held.length, missed, rate: held.length ? missed / held.length : 0 };
  });
  const worst = [...stats].filter((s) => s.missed >= 2 && s.rate >= 0.4).sort((a, b) => b.rate - a.rate || b.missed - a.missed)[0];
  if (!worst) {
    const missed = stats.reduce((n, s) => n + s.missed, 0);
    return { line: missed ? "Qoldirilgan darslar biror kunga to'planib qolmagan." : "Qoldirilgan dars yo'q." };
  }
  const fine = stats.filter((s) => s !== worst && s.held > 0 && s.rate < 0.2).map((s) => dayName(s.day));
  return {
    line: `${worst.held} ta ${dayName(worst.day)}dan ${worst.missed} tasida kelmagan.`,
    note: fine.length ? `${capital(and(fine))} kunlari muammo yo'q — ${dayName(worst.day)} kunlari haqida ota-onadan so'rab ko'ring.` : undefined,
  };
}

/** "6 ta mockda +240, maqsadgacha 160." · "4 ta mockda +80 — maqsadga erishildi." · "3 ta mockda −30, maqsadgacha 220." */
export function scoreFinding(totals: readonly number[], target: number | null): string {
  if (!totals.length) return "Hali mock yo'q.";
  const first = totals[0];
  const last = totals[totals.length - 1];
  const delta = last - first;
  const change = totals.length === 1 ? "Hozircha 1 ta mock" : `${totals.length} ta mockda ${delta >= 0 ? "+" : "−"}${Math.abs(delta)}`;
  if (target === null) return `${change}.`;
  return last >= target ? `${change} — maqsadga erishildi.` : `${change}, maqsadgacha ${target - last}.`;
}

/** "Taxminan 8 kunda tugaydi" · "Bugun tugaydi" · "30 kundan ko'proqqa yetadi" — at the spend given. */
export function runwayFinding(balance: number, perDay: number, horizon = 30): string {
  if (perDay <= 0) return "Oxirgi paytda sarf bo'lmagan.";
  const d = Math.floor(balance / perDay);
  if (d <= 0) return "Bugun tugaydi";
  if (d > horizon) return `${horizon} kundan ko'proqqa yetadi`;
  return `Taxminan ${d} kunda tugaydi`;
}

/** Round a chart's top up to a friendly number: 37 → 40, 412 → 500, 0 → 1. */
export function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  const f = n / p;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 4 ? 4 : f <= 5 ? 5 : 10;
  return step * p;
}

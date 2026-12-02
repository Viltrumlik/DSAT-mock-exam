/**
 * Turning the statistics payload into the words on the page.
 *
 * Pure and separate from the components because the rules that matter here are the ones a
 * type-check cannot enforce:
 *
 * 1. **A null rate is "we do not know", never 0%.** An empty roster, a month nobody sat and a
 *    cohort in which nobody passed all arrive as `null`, and printing 0% for any of them
 *    reports a class as having failed when it was never measured.
 * 2. **No raw DB enum reaches the screen.** READING_WRITING is "Reading & Writing", ENGLISH
 *    is "English", `schedule` is "From the timetable".
 * 3. **The page states its own rule.** These figures are used to judge teachers, so the
 *    sentence describing what was measured is built from the payload's own `definition`
 *    block rather than written here and left to drift out of step with the backend.
 */
import type {
  ClassroomMidtermRow,
  DefinitionKey,
  MidtermType,
  MonthBasis,
  MonthKey,
  StatsDefinition,
  Tally,
} from "./types";
import { DEFINITION_KEYS } from "./types";
import { uzCount, uzMonth } from "@/features/console/ui";

/** The one em dash on this page, and it means exactly one thing: no number exists. */
export const NO_VALUE = "—";

/**
 * A rate as a percentage, or the em dash when there is none.
 *
 * `null` is never 0: see the module docstring. Callers pair this with {@link rateReason} so
 * the dash is explained on hover rather than left as a shrug.
 */
export function formatRate(rate: number | null | undefined): string {
  if (rate == null || !Number.isFinite(rate)) return NO_VALUE;
  return `${rate}%`;
}

/**
 * Why a rate is missing, for the `title` on the em dash.
 *
 * The two causes are genuinely different — nobody on the roster, versus nobody among the
 * passers — and an admin chasing a blank cell needs to know which one they have.
 */
export function rateReason(kind: "pass" | "share" | "attendance", roster: number): string {
  if (kind === "share") {
    return "Bu oy hech kim o'tmadi, shuning uchun birinchi urinish / qayta topshirish ulushi yo'q.";
  }
  if (roster === 0) {
    return "Bu oy bu yerda hech bir talaba imtihon topshirishi kerak emas edi, shuning uchun foiz hisoblanmaydi.";
  }
  return "Bu qator uchun foiz hisoblanmadi.";
}

/** "9 / 10" — the counts a rate is made of, always shown beside it. */
export function formatShare(numerator: number, denominator: number): string {
  return `${numerator} / ${denominator}`;
}

/**
 * Why a row's headcount and its rate's denominator are different numbers.
 *
 * Every ranked row prints both — "12 classes · 180 students" beside "150 of 210" — and they
 * disagree for two ordinary reasons: a class that sat two papers this month is on the roster
 * twice, and 112 of the school's 226 students hold two active memberships, so a student in
 * two of the pooled classes is counted in both. Neither is a bug, and neither is obvious.
 * A row that shows two denominators and reconciles neither is read as one of them being
 * wrong.
 *
 * `null` when they agree, so nothing is explained that needs no explaining.
 */
export function rosterNote(roster: number, distinctStudents: number): string | null {
  if (roster === distinctStudents) return null;
  return (
    `Ikki xil son, ikkalasi ham to'g'ri: bu qatorda ${plural(distinctStudents, "talaba")} bor ` +
    `va ulardan ${roster} ta imtihon kutilgan. Shu guruhlarning ikkitasida o'qiydigan talaba ` +
    `ikkalasida ham hisoblanadi, ikki imtihon topshirgan guruh esa har imtihon uchun bir marta — ` +
    `bu yerdagi har bir foiz ${roster} ga nisbatan.`
  );
}

/**
 * The sub-line under a ranked row's name: what the row is added up over.
 *
 * Names the number the rate is actually over whenever it differs from the headcount, so the
 * bottom of the fraction is never a figure that appears nowhere else on the row.
 */
export function groupSubline(row: {
  classrooms: number;
  distinct_students: number;
  roster: number;
}): string {
  const parts = [
    plural(row.classrooms, "guruh"),
    plural(row.distinct_students, "talaba"),
  ];
  if (row.roster !== row.distinct_students) parts.push(`${plural(row.roster, "imtihon")} kutilgan`);
  return parts.join(" · ");
}

/**
 * `"2026-09"` → `"Sentabr 2026"`. An unparseable key is returned untouched.
 *
 * Deliberately not `toLocaleString`: the month key is a plain string the backend computed in
 * the school's timezone, and handing it to `Date` would re-interpret it in the browser's and
 * slide a September sitting into August for anyone west of Tashkent.
 */
export function monthLabel(month: MonthKey | null | undefined): string {
  if (!month) return "";
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  const name = uzMonth(Number(m[2]));
  return name ? `${name[0].toUpperCase()}${name.slice(1)} ${m[1]}` : month;
}

/* ── a month the school has not reached ─────────────────────────────────────────────── */

/**
 * What a figure reads as in a month nobody has sat yet.
 *
 * Deliberately NOT {@link NO_VALUE}: the em dash means "there was nothing to divide by", and
 * a scheduled month is not that — the roster is known, the papers are booked, and the answer
 * simply does not exist yet. Two different absences of a number, two different words.
 */
export const SCHEDULED = "Rejalashtirilgan";

/** Whether `month` is one of the months nobody has sat yet, per the payload's own list. */
export function isScheduledMonth(
  month: MonthKey | null | undefined,
  futureMonths: readonly MonthKey[] | undefined,
): boolean {
  return Boolean(month) && (futureMonths ?? []).includes(month as MonthKey);
}

/**
 * The picker's option text. A scheduled month says so IN THE OPTION.
 *
 * The backend refuses to open on a future month, but the picker still offers it — and it sorts
 * first, directly under the reader's cursor. Choosing it has to be an informed choice rather
 * than the discovery that the school scored zero.
 */
export function monthOptionLabel(
  month: MonthKey,
  futureMonths: readonly MonthKey[] | undefined,
): string {
  return isScheduledMonth(month, futureMonths)
    ? `${monthLabel(month)} (rejalashtirilgan)`
    : monthLabel(month);
}

/**
 * The newest month in `months` that has actually been sat — what a reader stranded on a
 * scheduled month should be offered instead. `null` when every month is still ahead.
 *
 * The same choice `stats.default_month` makes on the server, made again here only to label a
 * button; the month the page opens on is always the backend's answer, never this one.
 */
export function latestSatMonth(
  months: readonly MonthKey[] | undefined,
  futureMonths: readonly MonthKey[] | undefined,
): MonthKey | null {
  return (months ?? []).find((m) => !isScheduledMonth(m, futureMonths)) ?? null;
}

/** "Midterm 12 Retake", "A va B", "A, B va C" — a list of names in a sentence. */
export function titleList(titles: readonly string[]): string {
  if (titles.length === 0) return "";
  if (titles.length === 1) return titles[0];
  return `${titles.slice(0, -1).join(", ")} va ${titles[titles.length - 1]}`;
}

/**
 * How a `(classroom, paper)` pair got its month.
 *
 * Only `schedule` is a stated fact; the rest are inferences, and the page says so rather
 * than presenting a paper dated by its creation timestamp as though somebody had timetabled
 * it.
 */
export const MONTH_BASIS_LABEL: Record<MonthBasis, string> = {
  schedule: "Dars jadvalidan",
  first_sitting: "Birinchi topshirishdan",
  published: "Nashr sanasidan",
  created: "Yaratilgan sanadan",
};

//: All four open on the same clause on purpose — the row says WHICH basis, the note says why
//: — and all four now say "booked" rather than "timetabled", which is the word the rest of
//: the page uses for the same act.
export const MONTH_BASIS_NOTE: Record<MonthBasis, string> = {
  schedule: "Bu guruhda shu imtihon uchun rejalashtirilgan sana bor, oy shu sanadan olinadi.",
  first_sitting:
    "Bu imtihon bu guruh uchun hech rejalashtirilmagan, shuning uchun oy — bu yerda kimdir uni birinchi topshirgan oy.",
  published:
    "Bu imtihon bu guruh uchun hech rejalashtirilmagan va uni hech kim yakunlamagan, shuning uchun oy — imtihon nashr qilingan sana.",
  created:
    "Bu imtihon bu guruh uchun hech rejalashtirilmagan, uni hech kim yakunlamagan va u nashr qilinmagan, shuning uchun oy — imtihon yaratilgan sana.",
};

/** True when the month was inferred rather than timetabled — worth flagging on the row. */
export function isInferredMonth(basis: MonthBasis | null | undefined): boolean {
  return basis != null && basis !== "schedule";
}

const MIDTERM_TYPE_LABELS: Record<MidtermType, string> = {
  PRE_MIDTERM: "Pre-midterm",
  MIDTERM: "Midterm",
  RETAKE: "Qayta topshirish",
};

export function midtermTypeLabel(type: string): string {
  return MIDTERM_TYPE_LABELS[type as MidtermType] ?? type;
}

/**
 * `Midterm.subject` → English. This vocabulary (READING_WRITING / MATH) is the paper's, and
 * is NOT the classroom's (ENGLISH / MATH) — the two disagree on exactly one value, which is
 * why each has its own map instead of one shared guess.
 */
const MIDTERM_SUBJECT_LABELS: Record<string, string> = {
  READING_WRITING: "Reading & Writing",
  MATH: "Math",
};

export function midtermSubjectLabel(subject: string | null | undefined): string {
  if (!subject) return "";
  return MIDTERM_SUBJECT_LABELS[subject] ?? subject;
}

/** "500 / 800" — a pass mark is meaningless without the ceiling it is out of. */
export function formatPassMark(passMark: number | null, ceiling: number | null): string {
  if (passMark == null) return "Baholanmaydi";
  return ceiling ? `${passMark} / ${ceiling}` : String(passMark);
}

/**
 * True when the papers in one month are scored on different ceilings.
 *
 * 72 out of 100 and 640 out of 800 are not the same achievement, and a table that lists them
 * in one column invites exactly that comparison. Pass RATES are always comparable; scores are
 * not, and the page warns when both appear.
 */
export function hasMixedScales(rows: Pick<ClassroomMidtermRow, "score_ceiling">[]): boolean {
  const ceilings = new Set(rows.map((r) => r.score_ceiling).filter((c) => c != null));
  return ceilings.size > 1;
}

/** Headline label for each definition key — the left column of "what these numbers mean". */
const DEFINITION_LABELS: Record<DefinitionKey, string> = {
  pass_rate: "O'tish foizi",
  absent_counts_as: "Kelmagan talaba",
  rollup: "Filial, bo'lim va o'qituvchi foizlari",
  denominator: "Maxraj",
  first_try_share: "Birinchi urinish ulushi",
  excluded: "Hisobga olinmaydi",
  month: "Imtihon qaysi oyga tushadi",
  empty_denominator: "Maxraj nol bo'lsa",
  default_month: "Sahifa qaysi oyda ochiladi",
};

export type DefinitionEntry = { key: DefinitionKey; label: string; text: string };

/** The definition block as ordered rows, skipping anything the backend did not send. */
export function definitionEntries(definition: StatsDefinition | undefined): DefinitionEntry[] {
  if (!definition) return [];
  return DEFINITION_KEYS.filter((key) => Boolean(definition[key])).map((key) => ({
    key,
    label: DEFINITION_LABELS[key],
    text: definition[key] as string,
  }));
}

/**
 * The one quiet line the page always shows, built from the payload's own definition.
 *
 * Five readers of an unlabelled percentage will assume five different rules; this is the
 * sentence that stops that happening. It degrades to a plain English statement of the same
 * rule if the backend ever stops sending a key.
 */
export function definitionLine(definition: StatsDefinition | undefined): string {
  const rate =
    definition?.pass_rate ??
    "imtihon topshirishi kerak bo'lgan barcha talabalar ichida o'tganlar ulushi";
  const absent = definition?.absent_counts_as ?? "o'tmagan";
  return (
    `O'tish foizi — ${rate}. Kelmagan talaba: ${absent}. ` +
    `Filial, bo'lim yoki o'qituvchi natijasi ularning guruhlarini qo'shib hisoblanadi — ` +
    `foizlarning o'rtachasi emas, shuning uchun 4 kishilik guruh 30 kishilik guruhdan og'ir kelmaydi.`
  );
}

/**
 * "84% passed first time · 16% needed the retake", or null when nobody passed.
 *
 * A share of the PASSERS, never of the roster — the owner's "keyingi bosqichga o'tgan
 * o'quvchilardan" is explicitly about the students who got through.
 */
export function passerSplit(tally: Pick<Tally, "first_try_share" | "retake_share" | "passed">):
  | { first: string; retake: string }
  | null {
  if (tally.passed <= 0 || tally.first_try_share == null) return null;
  return {
    first: formatRate(tally.first_try_share),
    retake: formatRate(tally.retake_share),
  };
}

/**
 * The server's name for a branch or teacher bucket that has none. It is the payload's word, matched as sent;
 * {@link shownName} is what the reader sees in its place.
 */
export const UNASSIGNED = "Unassigned";

/** What the console calls that bucket on screen. */
export const UNASSIGNED_LABEL = "Belgilanmagan";

export function isUnassigned(row: { id: number | null; name: string }): boolean {
  return row.id == null || row.name === UNASSIGNED;
}

/** A row's name as the reader sees it: the server's "Unassigned" becomes "Belgilanmagan". */
export function shownName(name: string): string {
  return name === UNASSIGNED ? UNASSIGNED_LABEL : name;
}

/** What "Unassigned" actually means, per table. A real data gap, never a zero. */
export const UNASSIGNED_BRANCH_NOTE =
  "Filiali belgilanmagan guruhlar. Yaratish formasidagi xato tufayli ularda filial bo'sh qolgan va keyin to'ldirilmagan — bu yozuvdagi ma'lum bo'shliq, hech narsa to'plamagan filial emas.";

export const UNASSIGNED_TEACHER_NOTE =
  "O'qituvchisi biriktirilmagan guruhlar. Ularning talabalari baribir o'quv markaz jamiga kiradi.";

/** "1 ta imtihon" / "3 ta imtihon": Uzbek puts no plural after a number. */
export function plural(count: number, noun: string): string {
  return uzCount(count, noun);
}

/* ── what the one chart is allowed to plot ──────────────────────────────────────────── */

/**
 * The fewest groups worth drawing a chart of.
 *
 * Two bars are a sentence, not a chart: the ranked table beside them already says which is
 * higher and by how much, in numbers, with the counts attached. Three is where the shape of
 * a distribution starts carrying information a column of percentages does not.
 */
export const MIN_CHART_GROUPS = 3;

export type ChartBar = { name: string; rate: number };

/**
 * The bars, and only the bars that mean what a bar means.
 *
 * Two exclusions, and the second is the one that mattered. A row with no rate cannot be
 * plotted at all. And the **"Unassigned" bucket is a hole in the record, not a group** —
 * classrooms created since the branch field was dropped from the create form carry
 * `branch = NULL` and were never backfilled, so plotting them alongside Chilonzor and
 * Yunusobod puts "Unassigned 62%" in a chart titled *Pass rate by branch* and invites a
 * director to read a failing branch where there is a data-entry gap spanning every branch.
 * The ranked table keeps the row and marks it as the gap it is; the chart must not average
 * it in among real ones.
 */
export function chartBars<T extends { id: number | null; name: string; pass_rate: number | null }>(
  rows: readonly T[],
  max: number,
  /**
   * What counts as a gap here. Overridable because `id: null` does not mean the same thing at
   * every level of the hierarchy: a DEPARTMENT node is `id: null` because subject is not a
   * record, and it is a real group with real students — treating it as a hole would drop
   * English and Math out of their own chart.
   */
  isGap: (row: T) => boolean = isUnassigned,
): { bars: ChartBar[]; unrated: number; gaps: number; truncated: number } {
  const gaps = rows.filter(isGap).length;
  const plottable = rows.filter((r) => !isGap(r) && r.pass_rate != null);
  const unrated = rows.length - gaps - plottable.length;
  const bars = plottable
    .slice(0, max)
    .map((r) => ({ name: r.name, rate: r.pass_rate as number }));
  return { bars, unrated, gaps, truncated: plottable.length - bars.length };
}

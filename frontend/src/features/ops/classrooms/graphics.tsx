"use client";

import { BarChart, type BarSeries } from "@/features/console/graphics";
import { UZ_WEEKDAYS_SHORT, uzDateShort } from "@/features/console/ui";
import type { ClassroomAttendance, ClassroomHomework } from "./classroomsApi";

/**
 * The class page's two graphics (design handoff v0.3, Graphics board; PR 11a): its lessons as stacked bars
 * (who came, who was late, who missed) and its homework as handed in vs not — each with the one line that says
 * what the shape shows, and a Table view for the numbers.
 */

/** "4-noyabr" from "YYYY-MM-DD". */
export const shortDay = (iso: string) => uzDateShort(iso);
/** "Ch 4-noyabr" from "YYYY-MM-DD". */
export const fullDay = (iso: string) => `${UZ_WEEKDAYS_SHORT[(new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7]} ${shortDay(iso)}`;
/** The Tashkent day of a moment, "YYYY-MM-DD" — a due time near midnight belongs to the centre's day. */
export const tashkentDay = (moment: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(moment));

type Lesson = ClassroomAttendance["sessions"][number];
const markedIn = (l: Lesson) => l.present + l.late + l.absent + l.excused;

/** The one line under "Darslar": the lesson most were missing from, or that attendance held. Oldest first in. */
export function lessonsFinding(lessons: readonly Lesson[]): string {
  if (!lessons.length) return "";
  // A register opened but not marked yet says nothing about who came: it is not a lesson nobody missed.
  const marked = lessons.filter((l) => markedIn(l) > 0);
  if (!marked.length) return "Bu jurnallarda hali hech narsa belgilanmagan.";
  // The latest of the worst: a tie goes to the most recent lesson.
  const worst = marked.reduce((w, l) => (l.absent >= w.absent ? l : w));
  if (worst.absent === 0) return `Belgilangan oxirgi ${marked.length} ta darsda hech kim dars qoldirmadi.`;
  const total = markedIn(worst);
  if (worst.absent * 4 >= total) return `Eng ko'p qoldirilgan: ${fullDay(worst.date)}, ${total} tadan ${worst.absent} tasi kelmadi.`;
  return `Davomat barqaror: bir darsda ko'pi bilan ${worst.absent} ta talaba kelmadi.`;
}

type Assignment = ClassroomHomework["assignments"][number];

/** The one line under "Topshirildi": how many assignments had under half handed in. */
export function homeworkFinding(rows: readonly Pick<Assignment, "turned_in" | "students">[]): string {
  if (!rows.length) return "";
  // With nobody sitting in the class there is no share to judge: an empty class did not "hand it in".
  const judged = rows.filter((r) => r.students > 0);
  if (!judged.length) return "Guruhda bularni topshiradigan talaba yo'q.";
  const under = judged.filter((r) => r.turned_in * 2 < r.students).length;
  if (under === 0) return judged.length === 1 ? "Talabalarning kamida yarmi topshirdi." : `${judged.length} ta vazifaning har birini talabalarning kamida yarmi topshirdi.`;
  return `${judged.length} ta vazifadan ${under} tasini talabalarning yarmidan kami topshirdi.`;
}

const LESSON_SERIES: BarSeries[] = [
  { label: "Keldi", tone: "positive" },
  { label: "Kechikdi", tone: "attention" },
  { label: "Kelmadi", tone: "critical" },
  { label: "Sababli", tone: "neutral" },
];

/** The last 12 registers, oldest first (the API gives them newest first). */
export function LessonsChart({ sessions }: { sessions: ClassroomAttendance["sessions"] }) {
  const lessons = sessions.slice(0, 12).reverse();
  if (!lessons.length) return null;
  return (
    <BarChart
      title="Darslar"
      sub={`Oxirgi ${lessons.length} ta jurnal, har bir ustun — butun guruh`}
      labelHead="Dars"
      series={LESSON_SERIES}
      bars={lessons.map((l) => ({ label: shortDay(l.date), full: fullDay(l.date), values: [l.present, l.late, l.absent, l.excused] }))}
      insight={lessonsFinding(lessons)}
    />
  );
}

const HOMEWORK_SERIES: BarSeries[] = [
  { label: "Topshirildi", tone: "positive" },
  { label: "Topshirilmadi", tone: "neutral" },
];

/** Each dated assignment already due, oldest first; one not due yet is progress, not a verdict. */
export function HandedInChart({ assignments, now = Date.now() }: { assignments: ClassroomHomework["assignments"]; now?: number }) {
  const due = assignments
    .filter((a) => a.due_at != null && new Date(a.due_at).getTime() <= now)
    .slice(0, 12)
    .reverse();
  if (!due.length) return null;
  return (
    <BarChart
      title="Topshirildi"
      sub={`Muddati o'tgan oxirgi ${due.length} ta vazifa, muddati bo'yicha`}
      labelHead="Vazifa"
      series={HOMEWORK_SERIES}
      bars={due.map((a) => {
        const day = tashkentDay(a.due_at!);
        return { label: shortDay(day), full: `${a.title} · muddati ${fullDay(day)}`, values: [a.turned_in, Math.max(0, a.students - a.turned_in)] };
      })}
      insight={homeworkFinding(due)}
    />
  );
}

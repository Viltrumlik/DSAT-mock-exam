"use client";

import { Fragment, type ReactNode } from "react";
import Link from "next/link";

import { Mail, RefreshCw } from "lucide-react";
import { Badge, Button, CourseTag, Menu, buttonClass, courseLevelOf, courseName, uzCount, uzDate, uzWeekday, type MenuItem } from "@/features/console/ui";
import { roomLabel } from "@/features/console/timetable/timetable";
import { daysFull, groupTitle, lessonTimeText } from "@/features/ops/detail/groupFacts";
import { InfoTip } from "@/features/ops/detail/IconAction";
import { NEW_CAMPAIGN_PATH } from "@/features/ops/sms/smsTabs";
import { SUBJECT_LABEL, monthlyPriceText } from "./ClassroomList";
import type { ClassroomCore } from "./classroomsApi";

/**
 * The group page's header card (Group board, lc-up structure, 22 Nov 2026; owner 2026-12-02 "chalkash … lc-updagidek
 * qiling"): the group's name and its teacher's surname as the title with only the states worth seeing beside it
 * (archived, full, today's register), then lc-up's facts as bold-label rows — teacher, course, days in full, time,
 * room, students, price, start, branch. Actions on the right: SMS all (the composer with this class as the
 * audience), ⋮ (details, archive, delete — closed, with lc-up named as the reason, while lc-up runs the class) and the
 * primary "Mark …'s lesson", which opens the register. lc-up's sync is the ⟳ beside the title, said in its tooltip.
 */

/** "2 ta talaba · +1 demo": the demo seats are no students, so they are said apart. */
export function studentsText(room: Pick<ClassroomCore, "students" | "demo">): string {
  const demo = room.demo ?? 0;
  return `${uzCount(room.students, "talaba")}${demo ? ` · +${demo} demo` : ""}`;
}

/** Today's register in words: "Bugun 15:00 · 3 / 18 ta talaba belgilandi", in the colour of how far it is. */
export function todayBadge(room: ClassroomCore): { text: string; tone: "positive" | "attention" } | null {
  const today = room.glance.today;
  if (!today) return null;
  if (today.change) return { text: today.change.text, tone: "attention" };
  const when = today.lesson_time ? `Bugun ${today.lesson_time}` : "Bugun";
  const m = today.marked;
  if (!m) return { text: `${when} · hali belgilanmagan`, tone: "attention" };
  const marked = m.present + m.late + m.absent + m.excused;
  return { text: `${when} · ${marked} / ${uzCount(today.students, "talaba")} belgilandi`, tone: marked >= today.students ? "positive" : "attention" };
}

/**
 * The lesson "Mark …'s lesson" opens: today's when the class meets today, else the last one held. A lesson called off
 * or moved away today is none to mark (the header says why): it offers the last one held before today instead, and
 * nothing when the only register is today's (opened before the change; Undo brings the lesson back).
 */
export function lessonToMark(room: ClassroomCore, todayIso: string): { date: string; today: boolean } | null {
  const today = room.glance.today;
  if (today && !today.change) return { date: todayIso, today: true };
  const last = room.glance.last_lesson;
  if (!last || (today?.change && last === todayIso)) return null;
  return { date: last, today: last === todayIso };
}

/** One of lc-up's group facts: "O'qituvchi: Toshmatov Bekzod", the label in bold. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <dt className="text-[14px] font-semibold text-ms-fg">{label}:</dt>
      <dd className="m-0 min-w-0 break-words text-[14px] text-ms-fg-2">{children}</dd>
    </div>
  );
}

/** The group's facts in lc-up's words, only those the class has. */
function facts(room: ClassroomCore, canMoney: boolean): { label: string; value: ReactNode }[] {
  const out: { label: string; value: ReactNode }[] = [];
  out.push({
    label: "O'qituvchi",
    value: room.teacher ? (
      <Link href={`/ops/staff/${room.teacher.id}`} prefetch={false} className="font-medium text-ms-primary-text hover:underline">
        {room.teacher.name}
      </Link>
    ) : (
      <span className="text-ms-attention-fg">{"O'qituvchi yo'q"}</span>
    ),
  });
  if (room.tas.length) {
    out.push({
      label: "Yordamchi",
      value: room.tas.map((t, i) => (
        <Fragment key={t.id}>
          {i ? ", " : ""}
          <Link href={`/ops/staff/${t.id}`} prefetch={false} className="font-medium text-ms-primary-text hover:underline">
            {t.name}
          </Link>
        </Fragment>
      )),
    });
  }
  const level = courseLevelOf(room.level, room.name);
  const course = courseName(room.level, room.subject) || SUBJECT_LABEL[room.subject] || room.subject;
  if (course) {
    out.push({
      label: "Kurs",
      value: (
        <CourseTag level={level} size="sm">
          {course}
        </CourseTag>
      ),
    });
  }
  if (room.lesson_days) out.push({ label: "Dars kunlari", value: daysFull(room.lesson_days) });
  if (room.lesson_time) out.push({ label: "Vaqt", value: lessonTimeText(room.lesson_time) });
  if (room.room_number) out.push({ label: "Xona", value: roomLabel(room.room_number) });
  out.push({ label: "Talabalar", value: studentsText(room) });
  if (canMoney && room.monthly_price != null) out.push({ label: "Narx", value: monthlyPriceText(room.monthly_price) });
  if (room.start_date) out.push({ label: "Boshlanish sanasi", value: uzDate(room.start_date) });
  if (room.branch) out.push({ label: "Filial", value: room.branch.name });
  return out;
}

const MANAGED = "Bu guruhni lc-up boshqaradi: lc-up'da o'zgartiring.";

export function ClassHeader({
  room,
  busy,
  canMessage,
  canManage,
  canMoney,
  mark,
  onMark,
  onDetails,
  onToggleActive,
  onDelete,
}: {
  room: ClassroomCore;
  busy: boolean;
  /** Whoever holds `send_sms`: the SMS panel's campaigns are theirs alone. */
  canMessage: boolean;
  /** Whoever holds `manage_groups`: archiving and deleting a class go through its governance endpoints. */
  canManage: boolean;
  /** `view_money`: the group's price. */
  canMoney: boolean;
  /** The lesson the primary button marks; null hides it (no lesson yet, or the viewer cannot mark). */
  mark: { date: string; today: boolean } | null;
  onMark: () => void;
  /** ⋮ "Group details": the Details tab (the class's form). */
  onDetails: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
}) {
  const managed = room.lcup?.managed ?? false;
  // A demo seat still takes a chair: a class is full by everyone sitting in it.
  const full = room.max_students != null && room.students + (room.demo ?? 0) >= room.max_students;
  const today = todayBadge(room);
  const items: MenuItem[] = [{ label: "Guruh ma'lumotlari", icon: "pencil", onSelect: onDetails }];
  if (canManage) {
    // lc-up runs a paired group: archive and delete stay in sight, closed, and say where they are done.
    items.push(
      managed
        ? { label: room.is_active ? "Arxivlash" : "Tiklash", icon: room.is_active ? "archive" : "undo", disabledReason: MANAGED }
        : { label: room.is_active ? "Arxivlash" : "Tiklash", icon: room.is_active ? "archive" : "undo", onSelect: onToggleActive },
    );
    items.push(
      "separator",
      managed
        ? { label: "Guruhni o'chirish", icon: "trash", disabledReason: MANAGED }
        : { label: "Guruhni o'chirish", icon: "trash", danger: true, onSelect: onDelete },
    );
  }
  return (
    <section aria-label="Guruh" className="flex flex-col gap-5 rounded-ms-card border border-ms-border bg-ms-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-[1_1_420px] flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-ms-title min-w-0 break-words text-ms-fg">{groupTitle(room.name, room.teacher?.name)}</h1>
          {room.lcup?.managed ? (
            <InfoTip
              icon={RefreshCw}
              text="lc-up'dan sinxronlanadi: ma'lumotlari, o'qituvchisi va talabalari lc-up'dan keladi, ularni o'sha yerda o'zgartiring."
            />
          ) : null}
          {room.is_active ? null : <Badge tone="neutral" icon="archive">Arxivlangan</Badge>}
          {full ? <Badge tone="attention" dot>{"To'lgan"}</Badge> : null}
          {today ? <Badge tone={today.tone} icon="ms-today">{today.text}</Badge> : null}
          {room.lcup && !room.lcup.managed ? <Badge tone="attention" icon="warn">lc-up guruhi kuzatilmaydi</Badge> : null}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2.5 md:w-auto">
          {canMessage ? (
            <Link href={`${NEW_CAMPAIGN_PATH}?classroom=${room.id}`} className={buttonClass({ className: "max-md:flex-1" })}>
              <Mail aria-hidden size={18} strokeWidth={2} />
              Hammaga SMS
            </Link>
          ) : null}
          <Menu label="Boshqa amallar" variant="secondary" items={items} disabled={busy} />
          {mark ? (
            <Button variant="primary" icon="ms-present" className="max-md:w-full" onClick={onMark}>
              {uzWeekday(mark.date)} darsini belgilash
            </Button>
          ) : null}
        </div>
      </div>
      <dl className="m-0 grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {facts(room, canMoney).map((f) => (
          <Fact key={f.label} label={f.label}>
            {f.value}
          </Fact>
        ))}
      </dl>
    </section>
  );
}

"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  Badge,
  CourseTag,
  EmptyRow,
  ErrorState,
  Field,
  LoadingState,
  MoneyInput,
  Select,
  TextArea,
  TextInput,
  uzCount,
  uzMoney,
} from "@/features/console/ui";
import { IconAction } from "@/features/ops/detail/IconAction";
import { LIST_TABLE, TD, TD_R, TH, TH_R, TR } from "@/features/finance/FinancePanels";
import { AddButton, CARD, FormSheet, ListHead, Refusal } from "@/features/finance/income/listParts";
import { levelLabel } from "@/lib/levels";
import {
  useAddCourse,
  useChangeCourse,
  useCourses,
  type Course,
  type CourseBody,
  type CourseLevel,
  type CourseSubject,
} from "./catalogApi";

/**
 * Sozlamalar › Kurslar (lc-up's "Kurslar ro'yhati", s11): the centre's courses with their monthly price, lessons a
 * month and a lesson's length. lc-up draws them as cards; here they are the console's ruled list, with the live groups
 * each course has. A course is named by level + subject the way the reports name a group's course, so Kurs bo'yicha
 * daromad and the dashboard keep their own keys; the group form takes its price from the matching course. Nothing is
 * deleted: lc-up's ⋮ › O'chirish is our archive.
 */

const SUBJECTS: { value: CourseSubject; label: string }[] = [
  { value: "MATH", label: "Math" },
  { value: "ENGLISH", label: "English" },
];

const LEVELS_BY_SUBJECT: Record<CourseSubject, CourseLevel[]> = {
  MATH: ["foundation", "junior", "middle", "senior"],
  ENGLISH: ["junior", "middle", "senior"],
};

/** The Select's value for "no level" (it needs a non-empty string). */
const NO_LEVEL = "none";

type Draft = {
  name: string;
  subject: CourseSubject;
  level: CourseLevel;
  price: number | null;
  lessons: string;
  minutes: string;
  description: string;
};

const BLANK: Draft = { name: "", subject: "MATH", level: "junior", price: null, lessons: "12", minutes: "90", description: "" };

function draftOf(c: Course): Draft {
  return {
    name: c.name,
    subject: c.subject,
    level: c.level,
    price: c.monthly_price,
    lessons: String(c.lessons_per_month),
    minutes: String(c.lesson_minutes),
    description: c.description,
  };
}

/** "Junior Math": what the course is called when no name is typed. */
export function suggestedName(level: CourseLevel, subject: CourseSubject): string {
  const s = subject === "MATH" ? "Math" : "English";
  return level ? `${levelLabel(level)} ${s}` : "";
}

function bodyOf(d: Draft): CourseBody {
  return {
    name: d.name.trim() || suggestedName(d.level, d.subject),
    subject: d.subject,
    level: d.level,
    monthly_price: d.price ?? undefined,
    lessons_per_month: Number(d.lessons) || undefined,
    lesson_minutes: Number(d.minutes) || undefined,
    description: d.description.trim(),
  };
}

export function CoursesPage() {
  const list = useCourses();
  const add = useAddCourse();
  const change = useChangeCourse();
  const retire = useChangeCourse();
  const [editing, setEditing] = useState<Course | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(BLANK);

  const start = (row: Course | "new") => {
    add.reset();
    change.reset();
    setDraft(row === "new" ? BLANK : draftOf(row));
    setEditing(row);
  };

  const header = (
    <header className="animate-ms-fade-in">
      <h1 className="text-ms-title text-ms-fg">Kurslar</h1>
    </header>
  );
  if (list.isLoading) return <div className="flex flex-col gap-5">{header}<LoadingState /></div>;
  if (list.error || !list.data)
    return (
      <div className="flex flex-col gap-5">
        {header}
        <ErrorState what="kurslar ro'yxati" onRetry={() => void list.refetch()} />
      </div>
    );

  const { courses, can_manage: manage } = list.data;
  const live = courses.filter((c) => !c.archived);
  const write = editing === "new" ? add : change;
  const columns = manage ? 8 : 7;
  const levels = LEVELS_BY_SUBJECT[draft.subject];
  const canSave = draft.price !== null && Boolean(draft.name.trim() || draft.level);

  return (
    <div className="flex flex-col gap-5">
      {header}
      <section aria-label="Kurslar ro'yxati" className={CARD}>
        <ListHead title="Kurslar ro'yxati" count={live.length}>
          {manage ? <AddButton label="Kurs qo'shish" onClick={() => start("new")} /> : null}
        </ListHead>
        <Refusal error={retire.error} />
        <div className="overflow-x-auto">
          <table className={LIST_TABLE}>
            <caption className="sr-only">Kurslar ro&apos;yxati</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(TH_R, "w-16")}>T/R</th>
                <th scope="col" className={TH}>Nomi</th>
                <th scope="col" className={TH_R}>Oylik narx</th>
                <th scope="col" className={TH_R}>Oyiga darslar</th>
                <th scope="col" className={TH_R}>Dars davomiyligi</th>
                <th scope="col" className={TH_R}>Guruhlar</th>
                <th scope="col" className={TH}>Izoh</th>
                {manage ? (
                  <th scope="col" className={cn(TH, "w-0")}>
                    <span className="sr-only">Amallar</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {courses.length === 0 ? <EmptyRow colSpan={columns} /> : null}
              {courses.map((c, i) => (
                <tr key={c.id} className={TR}>
                  <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                  <td className={TD}>
                    <span className="inline-flex items-center gap-2">
                      <CourseTag level={c.level || null} size="sm">
                        <span className={cn("font-semibold", c.archived && "text-ms-fg-3")}>{c.name}</span>
                      </CourseTag>
                      {c.archived ? <Badge tone="line">Arxivlangan</Badge> : null}
                    </span>
                  </td>
                  <td className={TD_R}>{uzMoney(c.monthly_price)}</td>
                  <td className={TD_R}>{uzCount(c.lessons_per_month, "dars")}</td>
                  <td className={TD_R}>{c.lesson_minutes} daqiqa</td>
                  <td className={TD_R}>{c.key ? uzCount(c.groups, "guruh") : "—"}</td>
                  <td className={cn(TD, "max-w-[18rem] truncate text-ms-fg-2")} title={c.description || undefined}>
                    {c.description || "—"}
                  </td>
                  {manage ? (
                    <td className={TD}>
                      <span className="flex items-center justify-end gap-1">
                        <IconAction label={`Tahrirlash: ${c.name}`} icon={Pencil} onClick={() => start(c)} />
                        <IconAction
                          label={c.archived ? `Arxivdan chiqarish: ${c.name}` : `Arxivlash: ${c.name}`}
                          icon={c.archived ? ArchiveRestore : Archive}
                          reason={retire.isPending ? "Saqlanmoqda…" : null}
                          onClick={() => retire.mutate({ id: c.id, archived: !c.archived })}
                        />
                      </span>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {manage ? (
        <FormSheet
          open={editing !== null}
          onClose={() => setEditing(null)}
          title={editing === "new" ? "Kurs qo'shish" : "Kursni tahrirlash"}
          canSave={canSave}
          busy={write.isPending}
          error={write.error}
          onSubmit={() => {
            const done = { onSuccess: () => setEditing(null) };
            if (editing === "new") add.mutate(bodyOf(draft), done);
            else if (editing) change.mutate({ id: editing.id, ...bodyOf(draft) }, done);
          }}
        >
          <Field label="Fan">
            <Select<CourseSubject>
              value={draft.subject}
              options={SUBJECTS}
              onChange={(subject) =>
                setDraft({ ...draft, subject, level: LEVELS_BY_SUBJECT[subject].includes(draft.level) || !draft.level ? draft.level : "" })
              }
            />
          </Field>
          <Field label="Daraja" help="Guruhning darajasi va fani shu kursga mos kelsa, guruh narxi shu kursdan olinadi.">
            <Select<string>
              value={draft.level || NO_LEVEL}
              options={[
                ...levels.map((l) => ({ value: l as string, label: levelLabel(l) })),
                { value: NO_LEVEL, label: "Darajasiz (masalan, individual)" },
              ]}
              onChange={(v) => setDraft({ ...draft, level: v === NO_LEVEL ? "" : (v as CourseLevel) })}
            />
          </Field>
          <Field label="Nomi" optional={Boolean(draft.level)}>
            <TextInput
              maxLength={80}
              value={draft.name}
              placeholder={suggestedName(draft.level, draft.subject) || "Kurs nomi"}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </Field>
          <Field label="Oylik narx">
            <MoneyInput value={draft.price} onChange={(price) => setDraft({ ...draft, price })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Oyiga darslar soni">
              <TextInput inputMode="numeric" value={draft.lessons} onChange={(e) => setDraft({ ...draft, lessons: e.target.value.replace(/\D/g, "") })} />
            </Field>
            <Field label="Dars davomiyligi">
              <TextInput
                inputMode="numeric"
                suffix="daqiqa"
                value={draft.minutes}
                onChange={(e) => setDraft({ ...draft, minutes: e.target.value.replace(/\D/g, "") })}
              />
            </Field>
          </div>
          <Field label="Izoh" optional>
            <TextArea rows={3} maxLength={1000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </Field>
        </FormSheet>
      ) : null}
    </div>
  );
}

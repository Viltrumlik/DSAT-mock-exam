"use client";

import { BookCheck, CalendarCheck, CalendarDays, History, ListChecks } from "lucide-react";
import { cn } from "@/lib/cn";
import { Fieldset, PartBody, Pill, StatTile, Table, Td, TONE_TEXT, WIDE_ONLY } from "@/features/ops/people/Fieldset";
import { formatDateTime } from "@/features/ops/people/format";
import { uzDate } from "@/features/console/ui";
import { rateTone } from "@/features/ops/people/PersonHeader";
import { PUSH } from "@/features/ops/people/sections/AttendanceSection";
import { HandedInChart, LessonsChart } from "../graphics";
import {
  useClassroomPart,
  type ClassroomAttendance,
  type ClassroomHistory,
  type ClassroomHomework,
} from "../classroomsApi";

/**
 * The class's read-only tabs — attendance, homework, history — each its own request, read the way
 * the person page reads them: a count in the colour of what it means (present green, absent red),
 * what lc-up was sent as a badge, a share handed in in the colour of its verdict, and the history
 * as a timeline.
 */

/** A count that is not zero, in its mark's colour; a zero stays quiet. */
function Count({ n, tone }: { n: number; tone: "success" | "warning" | "danger" | "info" }) {
  return <span className={cn("tabular-nums", n > 0 ? cn("font-semibold", TONE_TEXT[tone]) : "text-ms-fg-3")}>{n}</span>;
}

export function ClassAttendanceSection({ id }: { id: number }) {
  const query = useClassroomPart<ClassroomAttendance>(id, "attendance");
  return (
    <Fieldset title="Davomat" icon={CalendarCheck} description="Har bir belgilangan dars, eng yangisi birinchi, va lc-up'ga nima yuborilgani">
      <PartBody
        query={query}
        isEmpty={(d) => d.sessions.length === 0}
        render={(d) => (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <StatTile
                label="Umumiy"
                value={d.rate == null ? "—" : `${Math.round(d.rate)}%`}
                icon={CalendarCheck}
                tone={rateTone(d.rate)}
                sub="kelgan yoki kechikkan, barcha belgilangan darslar bo'yicha"
              />
              <StatTile
                label="Oxirgi dars"
                value={uzDate(d.sessions[0]?.date) || "—"}
                icon={CalendarDays}
                tone="primary"
                sub={`quyida oxirgi ${d.sessions.length} ta dars`}
              />
            </div>
            <LessonsChart sessions={d.sessions} />
            <Table
              head={[
                "Sana",
                "Keldi",
                { label: "Kechikdi", className: WIDE_ONLY },
                "Kelmadi",
                { label: "Sababli", className: WIDE_ONLY },
                { label: "lc-up", className: WIDE_ONLY },
              ]}
            >
              {d.sessions.map((s) => (
                <tr key={s.date}>
                  <Td className="tabular-nums text-ms-fg-3">{uzDate(s.date) || "—"}</Td>
                  <Td>
                    <Count n={s.present} tone="success" />
                  </Td>
                  <Td className={WIDE_ONLY}>
                    <Count n={s.late} tone="warning" />
                  </Td>
                  <Td>
                    <Count n={s.absent} tone="danger" />
                  </Td>
                  <Td className={WIDE_ONLY}>
                    <Count n={s.excused} tone="info" />
                  </Td>
                  <Td className={WIDE_ONLY}>
                    {s.lcup_push ? (
                      <Pill tone={PUSH[s.lcup_push]?.tone ?? "neutral"}>{PUSH[s.lcup_push]?.label ?? s.lcup_push}</Pill>
                    ) : (
                      <span className="text-ms-fg-3">—</span>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      />
    </Fieldset>
  );
}

export function ClassHomeworkSection({ id }: { id: number }) {
  const query = useClassroomPart<ClassroomHomework>(id, "homework");
  return (
    <Fieldset title="Uy vazifasi" icon={BookCheck} description="E'lon qilingan uy vazifalari, muddati bo'yicha, va kim topshirgani">
      <PartBody
        query={query}
        isEmpty={(d) => d.assignments.length === 0}
        render={(d) => (
          <div className="space-y-5">
            <HandedInChart assignments={d.assignments} />
            <Table head={["Nomi", { label: "Muddati", className: WIDE_ONLY }, "Topshirdi"]}>
              {d.assignments.map((a) => {
                // A share handed in is a verdict only once the work is due; before that it is progress.
                const due = a.due_at == null || new Date(a.due_at).getTime() <= Date.now();
                const rate = due && a.students > 0 ? (100 * a.turned_in) / a.students : null;
                return (
                  <tr key={a.id}>
                    <Td wrap className="font-medium sm:max-w-[24rem] sm:truncate">
                      {a.title}
                    </Td>
                    <Td className={`${WIDE_ONLY} tabular-nums text-ms-fg-3`}>
                      {a.due_at ? formatDateTime(a.due_at) : "Muddatsiz"}
                    </Td>
                    <Td className={cn("font-semibold tabular-nums", TONE_TEXT[rateTone(rate)])}>
                      {a.turned_in} / {a.students}
                    </Td>
                  </tr>
                );
              })}
            </Table>
          </div>
        )}
      />
    </Fieldset>
  );
}

export function ClassHistorySection({ id }: { id: number }) {
  const query = useClassroomPart<ClassroomHistory>(id, "history");
  return (
    <Fieldset title="Tarix" icon={History} tone="neutral" description="Kim qo'shildi, chiqib ketdi yoki rolini o'zgartirdi, eng yangisi birinchi">
      <PartBody
        query={query}
        isEmpty={(d) => d.items.length === 0}
        render={(d) => (
          <>
            <ol className="ml-1.5 border-l border-ms-border">
              {d.items.map((item, i) => (
                <li key={`${item.at}-${i}`} className="relative break-words py-2 pl-6">
                  <span
                    aria-hidden
                    className="absolute -left-[5px] top-[15px] h-2.5 w-2.5 rounded-full bg-ms-primary ring-4 ring-ms-card"
                  />
                  <span className="text-xs tabular-nums text-ms-fg-3">{formatDateTime(item.at)}</span>
                  {" · "}
                  <span className="font-medium text-ms-fg">{item.title}</span>
                  {item.by ? <span className="text-ms-fg-3"> · {item.by} tomonidan</span> : null}
                </li>
              ))}
            </ol>
            {d.truncated ? (
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-ms-fg-3">
                <ListChecks aria-hidden className="h-3.5 w-3.5" />
                Oxirgi 200 tasi ko&apos;rsatilmoqda.
              </p>
            ) : null}
          </>
        )}
      />
    </Fieldset>
  );
}

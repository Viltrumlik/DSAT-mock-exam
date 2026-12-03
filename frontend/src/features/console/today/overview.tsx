"use client";

import Link from "next/link";
import type { UseQueryResult } from "@tanstack/react-query";

import { Icon } from "@/components/ui/Icon";
import { hhmm, type LessonRow, type LessonsToday } from "../lessonsToday";
import { Badge, buttonClass } from "../ui";
import { nowState, roomLabel, timeSpan } from "../timetable/timetable";
import { Card, Failed, Skeleton } from "./parts";

type Q<T> = Pick<UseQueryResult<T>, "data" | "isPending" | "isError" | "refetch">;

// ─── Lessons now ─────────────────────────────────────────────────────────────

function NowRow({ l }: { l: LessonRow }) {
  const st = nowState(l);
  const href = l.register.marked > 0 ? `/ops/classrooms/${l.classroom.id}` : `/ops/classrooms/${l.classroom.id}?tab=attendance`;
  return (
    <li>
      <Link href={href} className="ms-transition -mx-2 flex min-w-0 items-center gap-3 rounded-[8px] border-b border-ms-line px-2 py-2.5 hover:bg-ms-row-hover">
        <Badge tone="line" className="min-w-[74px] justify-center">
          {roomLabel(l.classroom.room)}
        </Badge>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14.5px] font-semibold text-ms-fg">{l.classroom.name}</span>
          <span className={`truncate text-[13px] ${l.teacher ? "text-ms-fg-3" : "font-semibold text-ms-attention-fg"}`}>{l.teacher?.name ?? "O'qituvchi yo'q"}</span>
        </span>
        <Badge tone={st.tone}>{st.label}</Badge>
      </Link>
    </li>
  );
}

/** "Lessons now · 14:00–16:00" (Today board): each class on now — its room, group, teacher and who came — and the timetable. */
export function LessonsNowCard({ lessons }: { lessons: Q<LessonsToday> }) {
  const d = lessons.data;
  const now = (d?.lessons ?? []).filter((l) => l.phase === "now");
  const span = timeSpan(now);
  const upcoming = (d?.lessons ?? []).filter((l) => l.phase === "upcoming" && l.starts_at);
  const nextAt = upcoming.length ? hhmm(upcoming[0].starts_at) : "";
  const nextCount = upcoming.filter((l) => hhmm(l.starts_at) === nextAt).length;
  return (
    <Card
      title={span ? `Hozirgi darslar · ${span}` : "Hozirgi darslar"}
      action={
        <Link href="/ops/timetable" className={buttonClass({ variant: "subtle", size: "sm" })}>
          <Icon name="cal" size="sm" />
          Dars jadvalini ochish
        </Link>
      }
    >
      {lessons.isPending ? (
        <Skeleton rows={4} />
      ) : lessons.isError ? (
        <Failed what="bugungi darslar" retry={() => void lessons.refetch()} />
      ) : now.length ? (
        <ul className="-mt-1 flex flex-col [&>li:last-child>a]:border-b-0">
          {now.map((l) => (
            <NowRow key={l.classroom.id} l={l} />
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-ms-fg-2">
          Hozir dars yo&apos;q.
          {nextAt ? ` Keyingisi: ${nextAt} · ${nextCount} ta dars.` : d?.lessons.length ? " Bugun boshqa dars yo'q." : ""}
        </p>
      )}
    </Card>
  );
}

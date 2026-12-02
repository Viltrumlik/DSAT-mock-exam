"use client";

import Link from "next/link";
import type { LessonChange, LessonChangeList } from "@/features/ops/classrooms/lessonChangesApi";
import { Button, uzDateShort } from "../ui";

/** What happened to the lesson: "Bekor qilindi", or "9-dekabrga ko'chirildi". */
export function changeText(change: LessonChange): string {
  return change.kind === "move" && change.new_day ? `${uzDateShort(change.new_day)}ga ko'chirildi` : "Bekor qilindi";
}

/**
 * "Lesson changes" under the timetable (owner, 2026-11-25): every live lesson change of the days that can be changed,
 * a month back to two months ahead — centre holidays first, then the class changes by day, as the server orders them —
 * ruled like every admin table, each with Undo for whoever holds `manage_lessons`. A holiday is undone here, or from
 * its column in any group's register.
 */
export function LessonChangesTable({
  list,
  canUndo,
  onUndo,
}: {
  list: LessonChangeList;
  canUndo: boolean;
  onUndo: (change: LessonChange) => void;
}) {
  return (
    <section aria-label="Dars o'zgarishlari" className="flex flex-col gap-2">
      <h2 className="text-ms-h text-ms-fg">{"Dars o'zgarishlari"}</h2>
      {list.changes.length ? (
        <div className="overflow-x-auto rounded-[10px] border border-ms-grid">
          <table className="w-full min-w-[560px] text-left">
            <thead>
              <tr>
                <th className="px-3.5">Kun</th>
                <th className="px-3.5">Guruh</th>
                <th className="px-3.5">{"O'zgarish"}</th>
                <th className="px-3.5">Sabab</th>
                {canUndo ? (
                  <th className="px-3.5">
                    <span className="sr-only">Ortga qaytarish</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {list.changes.map((change) => (
                <tr key={change.id}>
                  <td className="whitespace-nowrap px-3.5 tabular-nums">{uzDateShort(change.day)}</td>
                  <td className="px-3.5 font-semibold">
                    {change.classroom_id ? (
                      <Link href={`/ops/classrooms/${change.classroom_id}`} className="hover:underline">
                        {change.classroom}
                      </Link>
                    ) : (
                      "Markaz dam olish kuni"
                    )}
                  </td>
                  <td className="px-3.5">{changeText(change)}</td>
                  <td className="px-3.5">{change.reason}</td>
                  {canUndo ? (
                    <td className="px-3.5 text-right">
                      <Button size="sm" variant="ghost" icon="undo" onClick={() => onUndo(change)}>
                        Ortga qaytarish
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[14px] text-ms-fg-2">
          {`${uzDateShort(list.from)}dan ${uzDateShort(list.to)}gacha bekor qilingan yoki ko'chirilgan dars yo'q.`}
        </p>
      )}
    </section>
  );
}

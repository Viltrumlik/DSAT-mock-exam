"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { Icon } from "@/components/ui/Icon";
import { P, holds } from "@/features/ops/permissions";
import { isOpsSuperAdmin } from "@/features/ops/shell/opsNav";
import { useMe } from "@/hooks/useMe";
import { attentionCount, useAdminAttention } from "../attention";
import { AttentionList } from "../AttentionList";
import { fetchLessonsToday, lessonsTodayKey } from "../lessonsToday";
import { Button, ErrorState, buttonClass, tashkentToday, uzDateShort, uzWeekday } from "../ui";
import { PlatformCard, ShortcutsCard, markAttendanceHref } from "./cards";
import { CourseCards, PeriodSwitch, TileGrid, TileSkeleton, TopTeachers, YearChart, defaultPeriod, updatedAt } from "./Dashboard";
import { dashboardKey, fetchDashboard, type DashPeriod } from "./dashboardApi";
import { LessonsDialog } from "./LessonsDialog";
import { LessonsNowCard } from "./overview";
import { Card } from "./parts";

/** "Yakshanba, 22-noyabr", by the learning center's clock. */
export function todayDate(now = new Date()): string {
  return `${uzWeekday(now)}, ${uzDateShort(now)}`;
}

/**
 * /ops — the Dashboard, lc-up's (user 2026-12-03: "hatto dashboardni ham lc-upga yaqin qiling functionlariga
 * ui/uxlarigacha"). On top lc-up's period switch (Bugun · Haftalik · Oy · Dan - gacha) and "Keshni yangilash"; then
 * its tiles, six to a row, each to its page; then what the desk works from every day, which lc-up has no place for —
 * today's lessons, "Davomatni belgilash", "E'tibor talab qiladi" and the lessons on now; then lc-up's course, branch
 * and top-teacher cards and the year of money. The people half needs `view_people`, the money half `view_reports`; a
 * half the reader may not see is not drawn, and a failed read says so, never zero.
 */
export function TodayPage() {
  const { me } = useMe();
  const superAdmin = isOpsSuperAdmin(me);
  const may = (...codes: string[]) => Boolean(me) && holds(me, ...codes);
  const desk = may(P.viewPeople);
  const reports = may(P.viewReports);
  const dash = desk || reports;
  const attention = useAdminAttention(me ?? null);
  const needsYou = attention.length > 0;
  const count = attentionCount(attention);
  const [lessonsOpen, setLessonsOpen] = useState(false);
  const thisYear = Number(tashkentToday().slice(0, 4));
  const [period, setPeriod] = useState<DashPeriod>(() => defaultPeriod());
  const [year, setYear] = useState(thisYear);

  const board = useQuery({
    queryKey: dashboardKey(period, year),
    queryFn: () => fetchDashboard(period, year),
    enabled: dash && (period.kind !== "range" || (Boolean(period.from) && Boolean(period.to) && period.from <= period.to)),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const lessons = useQuery({ queryKey: lessonsTodayKey, queryFn: fetchLessonsToday, enabled: desk, staleTime: 60_000, refetchInterval: 120_000 });
  const lessonCount = lessons.data?.counts.lessons;
  const updated = updatedAt(board.data?.generated_at);

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <h1 className="sr-only">Dashboard</h1>
      {dash ? (
        <div className="animate-ms-fade-in flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <PeriodSwitch value={period} onChange={setPeriod} />
          <span className="ml-auto flex items-center gap-2.5">
            {updated ? (
              <span data-updated className="text-[13px] text-ms-fg-3">
                Yangilangan: {updated}
              </span>
            ) : null}
            <Button variant="ghost" icon="refresh" className="border border-ms-border bg-ms-card text-ms-primary-text" onClick={() => void board.refetch()}>
              Keshni yangilash
            </Button>
          </span>
        </div>
      ) : null}

      {dash ? (
        board.data ? (
          <TileGrid data={board.data} />
        ) : board.isError ? (
          <ErrorState what="ko'rsatkichlar" onRetry={() => void board.refetch()} />
        ) : (
          <TileSkeleton count={desk && reports ? 18 : 9} />
        )
      ) : null}

      {desk || needsYou ? (
        <section aria-label="Bugungi ish" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <h2 className="min-w-0 flex-[1_1_260px] text-ms-h text-ms-fg">
              Bugun <span className="font-medium text-ms-fg-3">· {todayDate()}</span>
            </h2>
            {desk ? (
              <>
                <Button variant="secondary" icon="cal" aria-haspopup="dialog" onClick={() => setLessonsOpen(true)}>
                  Bugungi darslar
                  {lessonCount !== undefined ? (
                    <span data-lessons-count className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-ms-card px-1.5 text-[12px] font-semibold tabular-nums text-ms-fg-2">
                      {lessonCount}
                    </span>
                  ) : null}
                </Button>
                <Link href={markAttendanceHref(lessons.data)} className={buttonClass({ variant: "primary" })}>
                  <Icon name="ms-present" />
                  Davomatni belgilash
                </Link>
              </>
            ) : null}
          </div>
          <div className={`grid items-start gap-4 ${needsYou && desk ? "lg:grid-cols-2" : ""}`}>
            {needsYou ? (
              <Card
                title="E'tibor talab qiladi"
                delay={100}
                aside={
                  count ? (
                    <span key={count} data-needs-count className="animate-ms-pop inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-ms-danger-btn px-1.5 text-[12px] font-semibold tabular-nums text-white">
                      {count}
                    </span>
                  ) : undefined
                }
                action={count ? <span className="text-[13px] text-ms-fg-3">eng shoshilinchi birinchi</span> : undefined}
              >
                <AttentionList sources={attention} illustrate />
              </Card>
            ) : null}
            {desk ? <LessonsNowCard lessons={lessons} /> : null}
          </div>
        </section>
      ) : null}

      {board.data ? (
        <>
          <CourseCards data={board.data} />
          <TopTeachers data={board.data} />
          <YearChart data={board.data} year={year} onYear={setYear} thisYear={thisYear} />
        </>
      ) : null}

      <div className={`grid items-start gap-4 ${superAdmin ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]" : ""}`}>
        {superAdmin ? <PlatformCard delay={420} /> : null}
        <ShortcutsCard me={me} delay={460} />
      </div>

      {desk ? <LessonsDialog open={lessonsOpen} onClose={() => setLessonsOpen(false)} /> : null}
    </div>
  );
}

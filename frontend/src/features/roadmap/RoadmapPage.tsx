"use client";

/**
 * Student Roadmap — the course as a path you walk, one illustrated level at a time.
 *
 * Built 1:1 from the approved mockup (`mastersat-roadmap-v9.html`), the same way the student
 * dashboard was: a scoped `.rmap` block in globals.css holds the palette, the 3-D button
 * shadows and the animations so none of it leaks into the rest of the app.
 *
 * It replaces a vertical list of level cards. The data behind it is unchanged — the same
 * `GET /api/classes/roadmap/` payload, the same rule that only the student's OWN level is
 * openable — but a list answered "what is in this course" while a student mostly wants to
 * know "where am I, and what is next". A path answers that without being read.
 *
 * **Level state is derived here, not sent.** The server says which level `is_own_level` and
 * whether each level's journal is published; everything below that rung is done, everything
 * above it is locked, and a level with no published journal is coming soon. Deriving it in one
 * function keeps the banner, the veil and the circles from ever disagreeing.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ChevronDown,
  CircleDot,
  Clock,
  Check,
  Lock,
  Mountain,
  RefreshCw,
  Star,
  Trophy,
} from "lucide-react";

import { useMe } from "@/hooks/useMe";

import { useRoadmap } from "./hooks";
import { RoadmapStage } from "./RoadmapStage";
import { sceneKeyFor } from "./scenes";
import type { RoadmapLesson, RoadmapLevel, RoadmapTrack } from "./types";

type LevelState = "done" | "current" | "locked" | "coming_soon";

/**
 * Where this rung sits relative to the student.
 *
 * `ownIndex < 0` means the track never names an own level — a student between classes, or one
 * whose classroom has no level set. Everything then reads as `coming_soon` rather than
 * `locked`: nothing is being withheld from them, the ladder simply has no "you are here" yet,
 * and a wall of padlocks would say the wrong thing.
 */
function levelStateFor(level: RoadmapLevel, index: number, ownIndex: number): LevelState {
  if (!level.journal_published) return "coming_soon";
  if (ownIndex < 0) return "coming_soon";
  if (index < ownIndex) return "done";
  if (index === ownIndex) return "current";
  return "locked";
}

function Pill({ state }: { state: LevelState }) {
  if (state === "coming_soon") {
    return (
      <span className="rm-pill">
        <Clock size={14} strokeWidth={2.4} aria-hidden /> Coming soon
      </span>
    );
  }
  if (state === "locked") {
    return (
      <span className="rm-pill">
        <Lock size={14} strokeWidth={2.4} aria-hidden /> Locked
      </span>
    );
  }
  if (state === "done") {
    return (
      <span className="rm-pill">
        <Check size={14} strokeWidth={2.8} aria-hidden /> Completed
      </span>
    );
  }
  return (
    <span className="rm-pill">
      <CircleDot size={14} strokeWidth={2.4} aria-hidden /> Your level
    </span>
  );
}

function LevelSection({
  track,
  level,
  index,
  ownIndex,
}: {
  track: RoadmapTrack;
  level: RoadmapLevel;
  index: number;
  ownIndex: number;
}) {
  const state = levelStateFor(level, index, ownIndex);
  // Open the student's own level, closed elsewhere — the page is very tall and opening all of
  // them would bury the one rung they came to see.
  const [open, setOpen] = useState(state === "current");
  const sceneKey = sceneKeyFor(track.subject, level.level);

  const done = level.lessons.filter((l) => l.state === "completed").length;
  const subtitle = level.lessons.length
    ? state === "current"
      ? `${done} of ${level.lessons.length} lessons done`
      : `${level.lessons.length} lessons`
    : "Lessons are being prepared";

  return (
    <section className="rm-lv" data-state={state} data-open={open}>
      <button
        type="button"
        className="rm-banner"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          <b>{level.level_label}</b>
          <span className="rm-sub">{subtitle}</span>
        </span>
        <Pill state={state} />
        <span className="rm-chev">
          <ChevronDown size={22} strokeWidth={2.6} aria-hidden />
        </span>
      </button>

      {open ? (
        <RoadmapStage
          level={level}
          sceneKey={sceneKey}
          levelLocked={state === "locked"}
          ownClassroomId={track.own_classroom_id}
        />
      ) : null}
    </section>
  );
}

/**
 * The step a student should take now: the first open lesson of their own level they have not finished, and
 * where its one button goes — the reading first when it has unread reading, else the homework.
 */
function todayStep(track: RoadmapTrack | null, ownIndex: number) {
  const level = track && ownIndex >= 0 ? track.levels[ownIndex] : null;
  if (!level || !track) return null;
  const lessons = level.lessons ?? [];
  const i = lessons.findIndex((l) => l.state === "available");
  if (i < 0) return { level, lesson: null as RoadmapLesson | null, index: -1 };
  return { level, lesson: lessons[i], index: i };
}

function TodayCard({ track, ownIndex }: { track: RoadmapTrack; ownIndex: number }) {
  const router = useRouter();
  const step = todayStep(track, ownIndex);
  if (!step) return null;
  const { lesson } = step;
  if (!lesson) {
    return (
      <section className="rk-card rk-today" aria-label="Today's step">
        <span className="rk-kicker">Today&apos;s step</span>
        <div className="rk-title">All caught up!</div>
        <p style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--rm-ink-2)" }}>
          Your next homework comes after your next lesson.
        </p>
      </section>
    );
  }
  const hasReading = Boolean(lesson.has_roadmap && lesson.delivery_id);
  const read = !hasReading || Boolean(lesson.roadmap_read);
  const readHref = hasReading ? `/roadmap/${lesson.delivery_id}` : null;
  const homeworkHref =
    lesson.assignment_id && track.own_classroom_id
      ? `/classes/${track.own_classroom_id}/assignments/${lesson.assignment_id}`
      : null;
  const go = !read ? readHref : homeworkHref;
  const steps = [
    ...(hasReading ? [{ label: "Read the lesson", done: read }] : []),
    { label: "Do your homework", done: false },
    { label: "Win your star", done: false },
  ];
  const nowIndex = steps.findIndex((s) => !s.done);
  return (
    <section className="rk-card rk-today" aria-label="Today's step">
      <span className="rk-kicker">Today&apos;s step</span>
      <div className="rk-lesson">
        <span className="rk-num" aria-hidden>{lesson.lesson_number}</span>
        <div>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--rm-brand)" }}>Lesson {lesson.lesson_number}</div>
          <div className="rk-title">{lesson.title || `Lesson ${lesson.lesson_number}`}</div>
        </div>
      </div>
      <ol className="rk-steps">
        {steps.map((s, i) => (
          <li key={s.label} className="rk-step" data-done={s.done} data-now={i === nowIndex}>
            <span className="rk-dot" aria-hidden>{s.done ? <Check size={20} strokeWidth={3} /> : i + 1}</span>
            <span className="rk-label">
              {s.label}
              {s.done ? <span className="sr-only"> — done</span> : null}
            </span>
          </li>
        ))}
      </ol>
      <button type="button" className="rk-go" disabled={!go} onClick={() => go && router.push(go)}>
        {go ? (
          <>
            {!read ? "Let's read!" : "Let's go!"} <ArrowRight size={22} strokeWidth={2.8} aria-hidden />
          </>
        ) : (
          "Homework comes after your lesson"
        )}
      </button>
    </section>
  );
}

function StatsCards({ track, ownIndex }: { track: RoadmapTrack; ownIndex: number }) {
  const level = ownIndex >= 0 ? track.levels[ownIndex] : null;
  if (!level) return null;
  const lessons = (level.lessons ?? []).filter((l) => !l.is_midterm);
  const stars = lessons.filter((l) => l.state === "completed").length;
  const all = level.lessons ?? [];
  const from = Math.max(0, all.findIndex((l) => l.state !== "completed"));
  const test = all.findIndex((l, i) => i >= from && l.is_midterm && l.state !== "completed");
  return (
    <div className="rk-stats">
      <div className="rk-stat">
        <b>
          <Star size={26} fill="#f5b400" color="#f5b400" aria-hidden /> {stars}
        </b>
        <span>stars of {lessons.length}</span>
      </div>
      {test >= 0 ? (
        <div className="rk-stat">
          <b>
            <Trophy size={26} color="#d97706" aria-hidden /> {test - from}
          </b>
          <span>{test - from === 1 ? "step" : "steps"} to the Big Test</span>
        </div>
      ) : (
        <div className="rk-stat">
          <b>
            <Mountain size={26} color="#0d5c5a" aria-hidden /> {all.length - stars}
          </b>
          <span>steps left in {level.level_label}</span>
        </div>
      )}
    </div>
  );
}

function LevelsCard({ track, ownIndex }: { track: RoadmapTrack; ownIndex: number }) {
  return (
    <section className="rk-card" aria-label="Levels">
      <span className="rk-kicker" style={{ color: "var(--rm-ink-2)" }}>Levels</span>
      <ul className="rk-levels">
        {track.levels.map((level, i) => {
          const state = levelStateFor(level, i, ownIndex);
          const done = (level.lessons ?? []).filter((l) => l.state === "completed").length;
          const total = level.lessons?.length ?? 0;
          return (
            <li key={level.level} className="rk-level" data-state={state}>
              <span className="rk-level-ic" aria-hidden>
                {state === "locked" ? <Lock size={20} strokeWidth={2.4} /> : state === "done" ? <Check size={22} strokeWidth={3} /> : level.level_label.charAt(0)}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{level.level_label}</b>
                <small>
                  {state === "current"
                    ? `You are here · ${done} of ${total}`
                    : state === "done"
                      ? "Finished"
                      : state === "locked"
                        ? `Opens after ${track.levels[i - 1]?.level_label ?? "the level before"}`
                        : "Coming soon"}
                </small>
                {state === "current" && total > 0 ? (
                  <span className="rk-bar" style={{ display: "block", marginTop: 6 }}>
                    <i style={{ width: `${Math.round((done / total) * 100)}%` }} />
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function RoadmapPage() {
  // isPending (status), NOT isLoading (isPending && isFetching): react-query v5 defaults to
  // networkMode "online", so an offline mount pauses the fetch → isLoading is false while
  // there is still no data. Gating on isPending keeps that from falling through to the empty
  // state and telling an enrolled student they have no classes.
  const { data, isPending, isError, refetch } = useRoadmap();
  const { me } = useMe();
  const rawName = (me as { first_name?: unknown } | null | undefined)?.first_name;
  const firstName = typeof rawName === "string" ? rawName.trim() : "";
  const tracks = useMemo(() => data?.tracks ?? [], [data]);

  const [subject, setSubject] = useState<string | null>(null);
  const activeSubject = subject ?? tracks[0]?.subject ?? null;
  const track = tracks.find((t) => t.subject === activeSubject) ?? tracks[0] ?? null;

  const ownIndex = track ? track.levels.findIndex((l) => l.is_own_level) : -1;

  // Land the student on their own level rather than at the top of a very long page. Once per
  // subject, and never fighting a scroll they have already started — `jumped` makes the jump
  // a one-shot, so React re-rendering the list cannot yank the page back.
  const jumped = useRef<string | null>(null);
  useEffect(() => {
    if (!track || isPending) return;
    if (jumped.current === track.subject) return;
    jumped.current = track.subject;
    const id = window.setTimeout(() => {
      document
        .querySelector('.rmap .rm-node[data-state="current"]')
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 300);
    return () => window.clearTimeout(id);
  }, [track, isPending]);

  const ready = !isPending && !isError && track && track.levels.length > 0;

  return (
    <div className="rmap" style={{ maxWidth: ready ? 1240 : 720, width: "100%", margin: "0 auto", padding: "4px 0 80px" }}>
      <header className="rm-head" style={{ marginBottom: 16 }}>
        <h1 className="rk-hi">{firstName ? `Hi, ${firstName}!` : "My path"}</h1>
        <p className="rk-sub">Your path, step by step. Finish a level to open the next one.</p>
      </header>

      {!isPending && !isError && tracks.length > 1 ? (
        <div className="rm-subjects" role="tablist" aria-label="Subject">
          {tracks.map((t) => (
            <button
              key={t.subject}
              type="button"
              role="tab"
              className="rm-subject"
              aria-selected={t.subject === activeSubject}
              onClick={() => setSubject(t.subject)}
            >
              {t.subject_label}
            </button>
          ))}
        </div>
      ) : null}

      {isPending ? (
        <RoadmapLoading />
      ) : isError ? (
        <RoadmapError onRetry={() => void refetch()} />
      ) : !track || track.levels.length === 0 ? (
        <RoadmapEmpty />
      ) : (
        <div className="rk-layout">
          <aside className="rk-side">
            <TodayCard track={track} ownIndex={ownIndex} />
            <StatsCards track={track} ownIndex={ownIndex} />
            <LevelsCard track={track} ownIndex={ownIndex} />
          </aside>
          <div style={{ minWidth: 0 }}>
            {track.levels.map((level, i) => (
              <LevelSection
                key={`${track.subject}-${level.level}`}
                track={track}
                level={level}
                index={i}
                ownIndex={ownIndex}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function RoadmapLoading() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="dz-skel" style={{ height: 76, borderRadius: 20 }} />
      ))}
    </div>
  );
}

function RoadmapError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rk-state" role="alert">
      <span className="rk-state-pic" style={{ background: "#fff3ee", color: "#c2410c" }}>
        <RefreshCw size={52} strokeWidth={2} aria-hidden />
      </span>
      <h2>Oops! It didn&apos;t load</h2>
      <p>Nothing is lost. Check your internet and try again.</p>
      <button type="button" className="rk-go" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function RoadmapEmpty() {
  const router = useRouter();
  return (
    <div className="rk-state">
      <span className="rk-state-pic" style={{ background: "#fff3c4", color: "#a15c00" }}>
        <Mountain size={56} strokeWidth={2} aria-hidden />
      </span>
      <h2>Your path starts in a class</h2>
      <p>Ask your teacher for the class code. Then your map appears here.</p>
      <button type="button" className="rk-go is-green" onClick={() => router.push("/classes")}>
        Join a class <ArrowRight size={22} strokeWidth={2.8} aria-hidden />
      </button>
    </div>
  );
}

export default RoadmapPage;

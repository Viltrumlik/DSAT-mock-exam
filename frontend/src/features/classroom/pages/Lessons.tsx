"use client";

/**
 * The teacher's lesson plan for one classroom.
 *
 * The admin authors a Journal per (subject, level); this is where a teacher delivers it.
 * A lesson opens into two panels that mirror the admin editor — Homework (hand it out)
 * and Classwork (the in-room timetable, with a button per item to open it to the class).
 */

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  ExternalLink,
  GraduationCap,
  Timer,
} from "lucide-react";
import { midtermApi } from "@/lib/midtermApi";
import VideoPlayer from "@/components/VideoPlayer";
import { normalizeApiError } from "@/lib/apiError";
import { pushGlobalToast } from "@/lib/toastBus";
import { Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, LoadingState, Pill, Tabs } from "../ui";
import { capabilitiesFor } from "../capabilities";
import { classroomKeys } from "../queryKeys";
import { ClassworkTeacherPanel } from "./ClassworkTeacherPanel";
import {
  useGrantItem,
  useGrantMidterm,
  useLessonDetail,
  useLessonPlan,
  useReleaseHomework,
  useRescheduleLessons,
  useRevokeGrant,
  isNotApproved,
} from "../lessonsHooks";
import type { LessonItem, LessonRow } from "../lessonsApi";
import type { ClassroomWithRole } from "../types";

/** Read-only list of a lesson's external links (prefers the multi list, falls back to
 *  the legacy single link) so a teacher can see and share them with the class. */
/** Compact lesson-video player for the teacher panel (so the teacher can preview/play the
 *  recording they'll share with the class). Renders nothing when no video is set. */
function LessonVideo({ url }: { url?: string }) {
  if (!url) return null;
  return (
    <div className="mt-3 max-w-md">
      <VideoPlayer url={url} />
    </div>
  );
}

/**
 * A link shows its NAME when the author gave it one ("Youtube"), and the raw URL when they
 * did not — which is every link authored before names existed, so the fallback is the
 * common case rather than an edge one. The `title` keeps the real destination reachable on
 * hover for a named link.
 */
function LessonLinks({
  urls,
  labels,
  single,
}: {
  urls?: string[];
  labels?: string[];
  single?: string;
}) {
  const list = urls?.length
    ? urls.map((url, i) => ({ url, label: labels?.[i] ?? "" }))
    : single
      ? [{ url: single, label: "" }]
      : [];
  if (list.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1.5">
      {list.map((link, i) => (
        <li key={i}>
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            title={link.label ? link.url : undefined}
            className="inline-flex max-w-full items-center gap-2 text-sm text-primary hover:underline"
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{link.label || link.url}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return "No date";
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

function itemLabel(item: LessonItem): string {
  if (item.resource_type === "vocabulary_set") {
    const words = item.word_count != null ? ` · ${item.word_count} words` : "";
    return `${item.title || `Vocabulary #${item.resource_id}`}${words}`;
  }
  if (item.title) return item.title;
  if (item.resource_type === "practice_test") return `Past paper #${item.resource_id}`;
  if (item.resource_type === "practice_test_pack") return `Pack #${item.resource_id}`;
  return `Assessment #${item.resource_id}`;
}

/** One openable item + its "give the class access" button. */
function ItemRow({
  item,
  classId,
  lessonId,
  disabled,
  grantId,
}: {
  item: LessonItem;
  classId: number;
  lessonId: number;
  disabled: boolean;
  /** Present once the item has been opened — lets the teacher undo a mis-press. */
  grantId?: number;
}) {
  const grant = useGrantItem(classId, lessonId);
  const revoke = useRevokeGrant(classId, lessonId);
  const [confirmUnapproved, setConfirmUnapproved] = useState(false);
  const body = {
    block: item.block,
    resource_type: item.resource_type,
    resource_id: item.resource_id,
  };
  const open = (allowUnapproved = false) =>
    grant.mutate(
      { ...body, allowUnapproved },
      {
        // The server refuses content that has not passed review. That is a question for
        // the teacher, not a dead end — ask, then repeat the press with their consent.
        onError: (e) => isNotApproved(e) && setConfirmUnapproved(true),
        onSuccess: () => setConfirmUnapproved(false),
      },
    );
  return (
    <li className="flex items-center gap-3 py-2.5">
      <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{itemLabel(item)}</span>
      {item.given ? (
        <span className="flex items-center gap-2">
          <Pill tone="success">
            <Check className="mr-1 h-3 w-3" aria-hidden />
            Given
          </Pill>
          {grantId != null && (
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || revoke.isPending}
              onClick={() => revoke.mutate(grantId)}
              title="Remove this from the class's list. Students already working on it keep their progress."
            >
              {revoke.isPending ? "Undoing…" : "Undo"}
            </Button>
          )}
        </span>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || grant.isPending}
          onClick={() => open()}
        >
          {grant.isPending ? "Opening…" : "Access to class"}
        </Button>
      )}
      <ConfirmDialog
        open={confirmUnapproved}
        title="This hasn't been approved yet"
        description={`“${itemLabel(item)}” is still in review. Give it to the class anyway?`}
        confirmLabel="Give it anyway"
        tone="primary"
        loading={grant.isPending}
        onConfirm={() => open(true)}
        onCancel={() => setConfirmUnapproved(false)}
      />
    </li>
  );
}

function ClassworkPanel({
  detail,
  classId,
  canManage,
  canAward,
}: {
  detail: NonNullable<ReturnType<typeof useLessonDetail>["data"]>;
  classId: number;
  canManage: boolean;
  /**
   * Manager tier (OWNER + TEACHER), separate from `canManage` above — that one is
   * `canManageAssignments`, which includes TAs. Opening an item to the class is a TA's job;
   * minting points is not.
   */
  canAward: boolean;
}) {
  const cw = detail.classwork;
  // (resource_type, resource_id) -> grant id, so a given item can offer Undo.
  const grantIdFor = new Map(
    (detail.grants || []).map((g) => [`${g.resource_type}:${g.resource_id}`, g.id]),
  );
  if (!cw) {
    return <EmptyState title="No classwork" description="This session has no in-class plan." />;
  }
  return (
    <div className="space-y-4">
      {/* First, because handing the lesson to the class and paying for it are the two
          things a teacher does with this tab; the timetable is reference material. */}
      <ClassworkTeacherPanel classId={classId} lessonId={detail.lesson_id} canManage={canAward} />

      <Card>
        <CardHeader
          title="Lesson timetable"
          description="Follow this during the lesson."
          actions={<span className="text-sm font-semibold">{cw.total_minutes} min total</span>}
        />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <tbody>
              <tr className="border-b border-border">
                {cw.timetable.map((b) => (
                  <th key={b.key} className="px-3 py-2 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    {b.label}
                  </th>
                ))}
              </tr>
              <tr>
                {cw.timetable.map((b) => (
                  <td key={b.key} className="px-3 py-2 font-semibold text-foreground">
                    {b.minutes} <span className="text-xs font-normal text-muted-foreground">min</span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="New topic"
          description={cw.new_topic.title || "No title set"}
          actions={<span className="text-sm text-muted-foreground">{cw.new_topic.minutes} min</span>}
        />
        {cw.new_topic.instructions && (
          <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
            {cw.new_topic.instructions}
          </p>
        )}
        <LessonLinks
          urls={cw.new_topic.external_urls}
          labels={cw.new_topic.external_url_labels}
          single={cw.new_topic.external_url}
        />
        <LessonVideo url={cw.new_topic.video_file_url || cw.new_topic.video_url} />
        {cw.new_topic.items.length > 0 ? (
          <ul className="mt-3 divide-y divide-border">
            {cw.new_topic.items.map((it) => (
              <ItemRow
                key={`${it.resource_type}-${it.resource_id}`}
                item={it}
                classId={classId}
                lessonId={detail.lesson_id}
                disabled={!canManage}
                grantId={grantIdFor.get(`${it.resource_type}:${it.resource_id}`)}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No content attached.</p>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Exercises"
          description="In-class practice — open each item when the class reaches it."
          actions={<span className="text-sm text-muted-foreground">{cw.exercises.minutes} min</span>}
        />
        {cw.exercises.items.length > 0 ? (
          <ul className="mt-3 divide-y divide-border">
            {cw.exercises.items.map((it) => (
              <ItemRow
                key={`${it.resource_type}-${it.resource_id}`}
                item={it}
                classId={classId}
                lessonId={detail.lesson_id}
                disabled={!canManage}
                grantId={grantIdFor.get(`${it.resource_type}:${it.resource_id}`)}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No exercises attached.</p>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Revision"
          description="Work through mistakes on the exercises above."
          actions={<span className="text-sm text-muted-foreground">{cw.revision.minutes} min</span>}
        />
        {cw.revision.notes && (
          <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{cw.revision.notes}</p>
        )}
      </Card>
    </div>
  );
}

function HomeworkPanel({
  detail,
  classId,
  canManage,
  autoGives = false,
}: {
  detail: NonNullable<ReturnType<typeof useLessonDetail>["data"]>;
  classId: number;
  canManage: boolean;
  /** The automation gives this lesson's homework as the lesson ends; the teacher may still give it early. */
  autoGives?: boolean;
}) {
  const release = useReleaseHomework(classId, detail.lesson_id);
  const [confirmUnapproved, setConfirmUnapproved] = useState(false);
  const give = (allowUnapproved = false) =>
    release.mutate(allowUnapproved, {
      onError: (e) => isNotApproved(e) && setConfirmUnapproved(true),
      onSuccess: () => setConfirmUnapproved(false),
    });
  const hw = detail.homework;
  // The Assignment can be deleted from the Assignments tab while the delivery row keeps
  // homework_released_at set (the FK is SET_NULL). Without this the panel read "Given"
  // forever and offered no way to put the homework back.
  const assignmentGone = detail.homework_released && detail.assignment_id == null;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Homework"
          description={
            assignmentGone
              ? "This homework was given, but its assignment has since been deleted."
              : detail.homework_released
                ? detail.homework_released_automatically
                  ? "Given automatically when the lesson ended — due at the start of the next lesson."
                  : "Given to the class — due at the start of the next lesson."
                : autoGives
                  ? "Goes out by itself when this lesson ends. You can give it earlier."
                  : "Not given yet."
          }
          actions={
            detail.homework_released && !assignmentGone ? (
              <Pill tone="success">
                <Check className="mr-1 h-3 w-3" aria-hidden />
                {detail.homework_released_automatically ? "Given · auto" : "Given"}
              </Pill>
            ) : (
              <Button
                disabled={!canManage || release.isPending || hw.validation.length > 0}
                onClick={() => give()}
              >
                {release.isPending
                  ? "Giving…"
                  : assignmentGone
                    ? "Give again"
                    : "Give to class"}
              </Button>
            )
          }
        />
        {hw.instructions ? (
          <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{hw.instructions}</p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No instructions written.</p>
        )}
        <LessonLinks urls={hw.external_urls} labels={hw.external_url_labels} single={hw.external_url} />
        <LessonVideo url={hw.video_file_url || hw.video_url} />
        <ConfirmDialog
          open={confirmUnapproved}
          title="Some content hasn't been approved yet"
          description="An assessment in this homework is still in review. Give it to the class anyway?"
          confirmLabel="Give it anyway"
          loading={release.isPending}
          onConfirm={() => give(true)}
          onCancel={() => setConfirmUnapproved(false)}
        />
        {hw.validation.length > 0 && (
          <p className="mt-3 text-sm text-warning">
            An admin still has to finish this homework: {hw.validation.join("; ")}
          </p>
        )}
      </Card>

      {hw.assessments.length > 0 && (
        <Card>
          <CardHeader title="Assessments in this homework" />
          <ul className="mt-2 divide-y divide-border">
            {hw.assessments.map((a) => (
              <li key={a.resource_id} className="flex items-center gap-3 py-2.5">
                <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm">{a.title}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {(hw.practice_test_ids.length > 0 || hw.practice_test_pack_ids.length > 0) && (
        <Card>
          <CardHeader
            title="Past papers in this homework"
            description="Students get access when the homework is given."
          />
          <p className="mt-2 text-sm text-muted-foreground">
            {hw.practice_test_ids.length + hw.practice_test_pack_ids.length} item(s) attached.
          </p>
        </Card>
      )}

      {hw.vocabulary.length > 0 && (
        <Card>
          <CardHeader
            title="Vocabulary in this homework"
            description="Students study these word sets on the Vocabulary page when the homework is given."
          />
          <ul className="mt-2 divide-y divide-border">
            {hw.vocabulary.map((v) => (
              <li key={v.resource_id} className="flex items-center gap-3 py-2.5">
                <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm">{v.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{v.word_count} words</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function MidtermPanel({
  row,
  classId,
  canManage,
}: {
  row: LessonRow;
  classId: number;
  canManage: boolean;
}) {
  const grant = useGrantMidterm(classId, row.lesson_id);
  const qc = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [justIssued, setJustIssued] = useState<string | null>(null);
  const m = row.midterm;
  // Prefer the server's copy: local state alone meant a teacher who navigated away could
  // no longer read the code out to the class.
  const code = m?.start_code || justIssued;

  // Reuses the existing midterms-v2 start-code endpoint rather than duplicating it.
  const onStart = async () => {
    if (!m) return;
    setStarting(true);
    try {
      const res = await midtermApi.generateStartCode(classId, m.exam_id);
      setJustIssued(res.access_code);
      qc.invalidateQueries({ queryKey: classroomKeys.lesson(classId, row.lesson_id) });
      qc.invalidateQueries({ queryKey: classroomKeys.lessons(classId) });
      pushGlobalToast({ tone: "success", message: "Midterm started — read the code to the class." });
    } catch (e) {
      pushGlobalToast({ tone: "error", message: normalizeApiError(e).message });
    } finally {
      setStarting(false);
    }
  };

  if (!m) return <EmptyState title="No midterm" description="This session has no exam attached." />;
  return (
    <Card>
      <CardHeader
        title={m.title}
        description={`Class gets access ${m.access_days_before} day(s) before the session.`}
        actions={
          m.granted ? (
            <Pill tone="success">
              <Check className="mr-1 h-3 w-3" aria-hidden />
              Access given
            </Pill>
          ) : (
            <Button disabled={!canManage || grant.isPending} onClick={() => grant.mutate()}>
              {grant.isPending ? "Granting…" : "Access to class"}
            </Button>
          )
        }
      />
      {m.granted && !m.has_start_code && (
        // Access is not enough — can_start_midterm refuses with `midterm_no_code` until
        // a code exists. Generating it here keeps the teacher in the room rather than
        // sending them off to the Midterms tab mid-lesson.
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-warning">
            Students can&apos;t begin yet — they need the start code.
          </p>
          <Button disabled={!canManage || starting} onClick={onStart}>
            {starting ? "Starting…" : "Start midterm"}
          </Button>
        </div>
      )}
      {code && (
        <p className="mt-3 text-sm text-foreground">
          Read this code out to the class:{" "}
          <span className="font-mono text-lg font-bold tracking-widest">{code}</span>
        </p>
      )}
    </Card>
  );
}

function LessonDetailView({
  classId,
  lessonId,
  row,
  canManage,
  canAward,
  focusLabel,
  autoGives = false,
  onBack,
}: {
  classId: number;
  lessonId: number;
  row: LessonRow;
  /** See HomeworkPanel. */
  autoGives?: boolean;
  canManage: boolean;
  /** Manager tier only — see ClassworkPanel. */
  canAward: boolean;
  /** "Today's lesson" etc. when this is the plan's focus lesson; empty for any other. */
  focusLabel?: string;
  /** Back to the list of sessions, which is where the tab always opens. */
  onBack: () => void;
}) {
  const { data, isLoading, isError, refetch } = useLessonDetail(classId, lessonId);
  const [tab, setTab] = useState<"homework" | "classwork">("homework");

  if (isLoading) return <LoadingState label="Opening lesson…" />;
  if (isError || !data)
    return <ErrorState title="Lesson not available" message="Try again." onRetry={() => refetch()} />;

  const isMidterm = data.lesson_type === "MIDTERM";

  return (
    <div className="space-y-4">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        All lessons
      </button>

      <div className="flex flex-wrap items-center gap-2">
        {focusLabel && (
          <Pill tone="primary">{focusLabel}</Pill>
        )}
        <h2 className="text-xl font-bold text-foreground">
          {isMidterm ? data.midterm?.title || "Midterm" : `Lesson ${data.lesson_number}`}
        </h2>
        <span className="text-sm text-muted-foreground">{formatDate(data.scheduled_for)}</span>
      </div>

      {isMidterm ? (
        <MidtermPanel row={row} classId={classId} canManage={canManage} />
      ) : (
        <>
          <Tabs
            items={[
              { id: "homework", label: "Homework" },
              { id: "classwork", label: "Classwork" },
            ]}
            active={tab}
            onChange={(id) => setTab(id as "homework" | "classwork")}
          />
          {tab === "homework" ? (
            <HomeworkPanel detail={data} classId={classId} canManage={canManage} autoGives={autoGives} />
          ) : (
            <ClassworkPanel detail={data} classId={classId} canManage={canManage} canAward={canAward} />
          )}
        </>
      )}
    </div>
  );
}

export function Lessons({ classroom }: { classroom: ClassroomWithRole }) {
  const classId = classroom.id;
  const { data, isLoading, isError, refetch } = useLessonPlan(classId);
  // The tab opens on the list of every session and the teacher picks one: null = the
  // list, a number = that lesson. It used to land straight on the server's focus lesson
  // instead, and for a class without usable lesson dates that was Lesson 1, every time.
  const [openId, setOpenId] = useState<number | null>(null);
  const reschedule = useRescheduleLessons(classId);

  // Derive from capabilities, never by comparing role strings inline — capabilities.ts
  // is the single source of truth and already normalises legacy ADMIN/CO_TEACHER roles.
  const caps = capabilitiesFor(classroom.my_role);
  const canManage = caps.canManageAssignments;

  if (isLoading) return <LoadingState label="Loading lesson plan…" />;
  if (isError || !data)
    return <ErrorState title="Lessons unavailable" message="Try again." onRetry={() => refetch()} />;

  if (!data.bound) {
    return (
      <EmptyState
        title="No lesson plan for this class"
        description={
          data.reason === "no_level"
            ? "This classroom has no level set, so it can't be matched to a course plan. An admin can set it in Settings."
            : "The course plan for this subject and level hasn't been published yet. An admin publishes it from the Journals console."
        }
      />
    );
  }

  // The server still names a focus lesson — today's, else the nearest. It no longer opens
  // it; it marks it, so today's row is easy to find in a long plan. "undated" means the
  // class has no usable lesson dates, and then no row is "today", so nothing is marked.
  const focusLabel = { today: "Today's lesson", next: "Next lesson", last: "Most recent lesson", undated: "" }[
    data.focus ?? "undated"
  ];
  const isFocus = (lessonId: number) => !!focusLabel && lessonId === data.focus_lesson_id;

  const open = openId != null ? data.lessons.find((l) => l.lesson_id === openId) : undefined;
  // Lessons the automation will give by itself: from its start session on, not yet given, never a midterm.
  const auto = data.auto_release;
  const autoGives = (l: LessonRow) =>
    !!auto?.on && auto.from_session != null && l.lesson_type !== "MIDTERM" && !l.homework_released && l.lesson_number >= auto.from_session;
  if (open) {
    return (
      <LessonDetailView
        classId={classId}
        lessonId={open.lesson_id}
        row={open}
        canManage={canManage}
        canAward={caps.canManageClass}
        focusLabel={isFocus(open.lesson_id) ? focusLabel : ""}
        autoGives={autoGives(open)}
        onBack={() => setOpenId(null)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title={data.journal?.title || "Lesson plan"}
          description={`${data.lessons.length} session${data.lessons.length === 1 ? "" : "s"} · homework is due at the start of the next lesson${
            auto?.on && auto.from_session ? ` · from lesson ${auto.from_session}, homework goes out by itself as each lesson ends` : ""
          }`}
          actions={
            // Rescheduling is manager-only server-side (can_manage_class); showing it to
            // a TA would offer a control that always 403s.
            caps.canManageClass ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Starts
                <input
                  type="date"
                  defaultValue={data.starts_on ?? ""}
                  disabled={reschedule.isPending}
                  // onBlur, not onChange: a date input emits a change per keystroke while
                  // the year is typed, which would fire a whole-term reschedule per digit.
                  onBlur={(e) => {
                    const v = e.target.value;
                    if (v && v !== (data.starts_on ?? "")) reschedule.mutate(v);
                  }}
                  className="rounded-lg border border-border bg-card px-2 py-1 text-sm text-foreground focus:border-primary focus:outline-none"
                  title="Move the whole plan. Lessons already given keep the date they happened on."
                />
              </label>
            ) : undefined
          }
        />
      </Card>

      {data.lessons.length === 0 ? (
        <EmptyState
          title="No sessions yet"
          description="An admin hasn't added any sessions to this course plan."
        />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {data.lessons.map((l) => (
              <li key={l.lesson_id}>
                <button
                  onClick={() => setOpenId(l.lesson_id)}
                  aria-current={isFocus(l.lesson_id) ? "date" : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition-colors hover:bg-surface-2 ${
                    isFocus(l.lesson_id) ? "bg-primary/5" : ""
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      isFocus(l.lesson_id) ? "bg-primary text-primary-foreground" : "bg-surface-2 text-muted-foreground"
                    }`}
                  >
                    {l.lesson_number}
                  </span>
                  {l.lesson_type === "MIDTERM" ? (
                    <Timer className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  ) : (
                    <GraduationCap className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">
                      {l.lesson_type === "MIDTERM"
                        ? l.midterm?.title || "Midterm"
                        : l.title || `Lesson ${l.lesson_number}`}
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" aria-hidden />
                      {formatDate(l.scheduled_for)}
                    </span>
                  </span>
                  {isFocus(l.lesson_id) && <Pill tone="primary">{focusLabel}</Pill>}
                  {l.lesson_type === "MIDTERM"
                    ? l.midterm?.granted && <Pill tone="success">Access given</Pill>
                    : l.homework_released
                      ? <Pill tone="success">{l.homework_released_automatically ? "Homework given · auto" : "Homework given"}</Pill>
                      : autoGives(l) && <Pill>Auto</Pill>}
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

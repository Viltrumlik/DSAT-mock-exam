"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Icon, type IconName } from "@/components/ui/Icon";
import { LibraryError } from "@/features/builderLibrary/sectionParts";
import { Button } from "@/features/console/ui";
import { journalsApi } from "@/features/journals/api";
import type { Classwork, ContentOptions, JournalDetail } from "@/features/journals/types";
import { CONTROL, SERIF_AREA } from "@/features/questionsAdmin/questionLook";
import MultiLinkInput, { fromLinkRows, toLinkRows, type LinkRow } from "@/components/MultiLinkInput";
import LessonVideoField from "@/components/LessonVideoField";
import VocabPicker from "@/features/journals/VocabPicker";
import {
  CHIP_SM,
  FileDrop,
  JField,
  LINK_INPUT_UZ,
  LoadingLine,
  Medallion,
  PANEL,
  PendingFile,
  PickTick,
  StoredFile,
  VIDEO_FIELD_UZ,
} from "@/features/journals/journalParts";
import { cn } from "@/lib/cn";

/**
 * The classwork plan for one journal session: the timetable reminder and the five lesson blocks.
 *
 * In the console's look (design handoff v0.3). The words, the rules and the calls are the editor's own.
 */

/** A long text field in the console's shell (sans: these are the teacher's notes, not a question). */
const AREA = SERIF_AREA;

type Props = {
  journalId: number;
  lessonId: number;
  /** Supplies the subject/level used to scope the content pickers. */
  journal: JournalDetail;
  onSaved?: (cw: Classwork) => void;
};

/** The five lesson blocks, in running order — mirrors the classroom timetable. */
const BLOCK_META: Record<string, { label: string; icon: IconName }> = {
  HOMEWORK_REVIEW: { label: "Uy vazifasi", icon: "clipboard" },
  NEW_TOPIC: { label: "Yangi mavzu", icon: "book" },
  BREAK: { label: "Tanaffus", icon: "timer" },
  EXERCISES: { label: "Mashqlar", icon: "pencil" },
  REVISION: { label: "Takrorlash", icon: "refresh" },
};

export default function JournalClassworkEditor({
  journalId,
  lessonId,
  journal,
  onSaved,
}: Props) {
  const [cw, setCw] = useState<Classwork | null>(null);
  const [options, setOptions] = useState<ContentOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  // Durations
  const [mins, setMins] = useState({
    homework_review_minutes: 20,
    new_topic_minutes: 30,
    break_minutes: 10,
    exercises_minutes: 20,
    revision_minutes: 30,
  });
  // New topic
  const [topicTitle, setTopicTitle] = useState("");
  const [topicInstructions, setTopicInstructions] = useState("");
  const [topicLinks, setTopicLinks] = useState<LinkRow[]>([]);
  const [topicVideoUrl, setTopicVideoUrl] = useState("");
  const [topicVideoKey, setTopicVideoKey] = useState<string | null>(null);
  const [topicVideoRemoved, setTopicVideoRemoved] = useState(false);
  const [topicFiles, setTopicFiles] = useState<File[]>([]);
  const [topicAssessmentIds, setTopicAssessmentIds] = useState<Set<number>>(new Set());
  const [topicTestIds, setTopicTestIds] = useState<Set<number>>(new Set());
  // Exercises
  const [exAssessmentIds, setExAssessmentIds] = useState<Set<number>>(new Set());
  const [exTestIds, setExTestIds] = useState<Set<number>>(new Set());
  const [exVocabIds, setExVocabIds] = useState<Set<number>>(new Set());
  // Revision
  const [revisionNotes, setRevisionNotes] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, opts] = await Promise.all([
        journalsApi.classwork(journalId, lessonId),
        journalsApi.contentOptions(journal.subject, journal.level, lessonId),
      ]);
      setCw(data);
      setOptions(opts);
      setMins({
        homework_review_minutes: data.homework_review_minutes,
        new_topic_minutes: data.new_topic_minutes,
        break_minutes: data.break_minutes,
        exercises_minutes: data.exercises_minutes,
        revision_minutes: data.revision_minutes,
      });
      setTopicTitle(data.new_topic_title || "");
      setTopicInstructions(data.new_topic_instructions || "");
      setTopicLinks(
        data.new_topic_external_urls?.length
          ? toLinkRows(data.new_topic_external_urls, data.new_topic_external_url_labels)
          : data.new_topic_external_url
            ? [{ url: data.new_topic_external_url, label: "" }]
            : [],
      );
      setTopicVideoUrl(data.new_topic_video_file_url ? "" : data.new_topic_video_url || "");
      setTopicVideoKey(null);
      setTopicVideoRemoved(false);
      setTopicAssessmentIds(new Set(data.new_topic_assessments.map((a) => a.assessment_set_id)));
      setTopicTestIds(new Set(data.new_topic_practice_test_ids || []));
      setExAssessmentIds(new Set(data.exercise_assessments.map((a) => a.assessment_set_id)));
      setExTestIds(new Set(data.exercise_practice_test_ids || []));
      setExVocabIds(new Set(data.exercise_vocabulary_set_ids || []));
      setRevisionNotes(data.revision_notes || "");
    } catch {
      setError("Xatolik yuz berdi: sinf ishi rejasi yuklanmadi.");
    } finally {
      setLoading(false);
    }
  }, [journalId, lessonId, journal.subject, journal.level]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        ...mins,
        new_topic_title: topicTitle.trim(),
        new_topic_instructions: topicInstructions,
        new_topic_external_urls: fromLinkRows(topicLinks).urls,
        new_topic_external_url_labels: fromLinkRows(topicLinks).labels,
        video_url: topicVideoUrl.trim(),
        ...(topicVideoKey ? { video_key: topicVideoKey } : {}),
        ...(topicVideoRemoved && !topicVideoKey && !topicVideoUrl.trim() ? { remove_video: true } : {}),
        revision_notes: revisionNotes,
        new_topic_assessment_set_ids: [...topicAssessmentIds],
        new_topic_practice_test_ids: [...topicTestIds],
        exercise_assessment_set_ids: [...exAssessmentIds],
        exercise_practice_test_ids: [...exTestIds],
        exercise_vocabulary_set_ids: [...exVocabIds],
      };
      let saved = await journalsApi.saveClasswork(journalId, lessonId, body);
      if (topicFiles.length > 0) {
        const fd = new FormData();
        for (const f of topicFiles) fd.append("new_topic_attachment_file", f);
        saved = await journalsApi.saveClasswork(journalId, lessonId, fd);
        setTopicFiles([]);
      }
      setCw(saved);
      setSavedAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
      onSaved?.(saved);
    } catch {
      setError("Xatolik yuz berdi: sinf ishi rejasi saqlanmadi.");
    } finally {
      setSaving(false);
    }
  };

  const timetable = useMemo(
    () => [
      { key: "HOMEWORK_REVIEW", minutes: mins.homework_review_minutes },
      { key: "NEW_TOPIC", minutes: mins.new_topic_minutes },
      { key: "BREAK", minutes: mins.break_minutes },
      { key: "EXERCISES", minutes: mins.exercises_minutes },
      { key: "REVISION", minutes: mins.revision_minutes },
    ],
    [mins],
  );
  const totalMinutes = timetable.reduce((s, b) => s + (b.minutes || 0), 0);

  if (loading) {
    return <LoadingLine card>Sinf ishi yuklanmoqda…</LoadingLine>;
  }

  const review = cw?.homework_review ?? null;
  const TH = "border border-ms-line bg-ms-surface px-2 py-2";

  return (
    <div className="flex flex-col gap-5">
      {error && <LibraryError>{error}</LibraryError>}

      {/* ── Lesson timetable (reminder only) ───────────────────────────────── */}
      <section className={cn(PANEL, "animate-ms-card-in p-4 sm:p-5")}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold text-ms-fg">Dars jadvali</h2>
          <span className="text-[13px] font-medium tabular-nums text-ms-fg-2">Jami: {totalMinutes} daqiqa</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-center">
            <thead>
              <tr>
                <th className={cn(TH, "text-left text-[12px] font-semibold uppercase tracking-[0.04em] text-ms-fg-3")}>
                  Bosqich
                </th>
                {timetable.map((b) => (
                  <th key={b.key} className={cn(TH, "text-[13px] font-semibold text-ms-fg")}>
                    <span className="inline-flex items-center gap-1.5">
                      <Icon name={BLOCK_META[b.key].icon} size="sm" className="size-3.5 text-ms-primary-text" />
                      {BLOCK_META[b.key].label}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-ms-line px-2 py-2 text-left text-[12px] font-semibold uppercase tracking-[0.04em] text-ms-fg-3">
                  Vaqt
                </td>
                {timetable.map((b) => (
                  <td key={b.key} className="border border-ms-line px-2 py-2">
                    <span className="text-[14px] font-semibold tabular-nums text-ms-fg">{b.minutes}</span>
                    <span className="text-[13px] text-ms-fg-3"> daqiqa</span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2.5 text-[13px] text-ms-fg-3">
          Dars paytida o&apos;qituvchi uchun eslatma — istalgan bosqichni quyida o&apos;zgartiring.
        </p>
      </section>

      {/* ── 1. Homework review (derived from the previous session) ─────────── */}
      <BlockCard
        blockKey="HOMEWORK_REVIEW"
        minutes={mins.homework_review_minutes}
        onMinutes={(v) => setMins((m) => ({ ...m, homework_review_minutes: v }))}
        subtitle="O'tgan darsda berilgan uy vazifasini ko'rib chiqing — xatolarni tahlil qilish uchun har bir bandni oching."
      >
        {review ? (
          <div className="flex flex-col gap-2">
            <div className="text-[14px] font-semibold text-ms-fg">
              {review.lesson_number}-dars: {review.title || "Uy vazifasi"}
            </div>
            {review.instructions && (
              <p className="whitespace-pre-wrap text-[13px] text-ms-fg-2">
                {review.instructions}
              </p>
            )}
            <ul className="flex flex-col gap-1.5">
              {review.assessments.map((a) => (
                <ReviewItem key={`a-${a.id}`} icon="clipboard" label={a.title} kind="Test" />
              ))}
              {review.practice_test_ids.map((id) => (
                <ReviewItem key={`p-${id}`} icon="ms-pastpaper" label={`Past paper #${id}`} kind="Past paper" />
              ))}
              {review.attachment_urls.map((f, i) => (
                <ReviewItem key={`f-${i}`} icon="file" label={f.name} kind="Fayl" href={f.url} />
              ))}
              {(review.external_urls?.length
                ? toLinkRows(review.external_urls, review.external_url_labels)
                : review.external_url
                  ? [{ url: review.external_url, label: "" }]
                  : []
              ).map((l, i) => (
                <ReviewItem
                  key={`l-${i}`}
                  icon="external"
                  label={l.label || l.url}
                  kind="Havola"
                  href={l.url}
                />
              ))}
            </ul>
            {review.assessments.length === 0 &&
              review.practice_test_ids.length === 0 &&
              review.attachment_urls.length === 0 &&
              !review.external_urls?.length &&
              !review.external_url && (
                <p className="text-[13px] text-ms-fg-2">
                  Bu darsga hali material biriktirilmagan.
                </p>
              )}
          </div>
        ) : (
          <p className="text-[13px] text-ms-fg-2">
            Bu birinchi dars — ko&apos;rib chiqiladigan oldingi uy vazifasi yo&apos;q.
          </p>
        )}
      </BlockCard>

      {/* ── 2. New topic ───────────────────────────────────────────────────── */}
      <BlockCard
        blockKey="NEW_TOPIC"
        minutes={mins.new_topic_minutes}
        onMinutes={(v) => setMins((m) => ({ ...m, new_topic_minutes: v }))}
        subtitle="Uy vazifasi kabi to'ldiriladi: sarlavha, ko'rsatmalar, resurslar, fayllar va havolalar."
      >
        <div className="flex flex-col gap-4">
          <JField label="Sarlavha *" htmlFor="cw-title">
            <input
              id="cw-title"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              placeholder="Masalan: Chiziqli tenglamalar"
              className={CONTROL}
            />
          </JField>
          <JField label="Ko'rsatmalar *" htmlFor="cw-inst">
            <textarea
              id="cw-inst"
              value={topicInstructions}
              onChange={(e) => setTopicInstructions(e.target.value)}
              placeholder="Nimani va qanday o'rgatasiz"
              rows={6}
              className={AREA}
            />
          </JField>
          <JField label="Tashqi havolalar" hint="Havolaga nom bersangiz, talabalar manzil o'rniga nomni ko'radi.">
            <MultiLinkInput
              value={topicLinks}
              onChange={setTopicLinks}
              inputClassName={CONTROL}
              placeholder="https://example.com/slides"
              idPrefix="cw-url"
              words={LINK_INPUT_UZ}
            />
          </JField>
          <JField label="Dars videosi" hint="Yozuvni kompyuteringizdan yuklang yoki YouTube/Vimeo/Loom/Drive havolasini qo'ying.">
            <LessonVideoField
              url={topicVideoUrl}
              onUrlChange={setTopicVideoUrl}
              videoKey={topicVideoKey}
              onVideoKeyChange={setTopicVideoKey}
              removed={topicVideoRemoved}
              onRemovedChange={setTopicVideoRemoved}
              existingUrl={cw?.new_topic_video_file_url || cw?.new_topic_video_url || ""}
              requestUpload={(filename) => journalsApi.videoUploadUrl(filename)}
              inputClassName={CONTROL}
              idPrefix="cw-video"
              words={VIDEO_FIELD_UZ}
            />
          </JField>

          <JField label="Fayllar">
            <FileDrop htmlFor="cw-files" />
            <input
              id="cw-files"
              type="file"
              multiple
              hidden
              onChange={(e) => {
                setTopicFiles((prev) => [...prev, ...Array.from(e.target.files || [])]);
                e.target.value = "";
              }}
            />
            {(cw?.new_topic_attachment_urls.length ?? 0) > 0 && (
              <div className="mt-2 flex flex-col gap-1">
                {cw?.new_topic_attachment_urls.map((f, i) => (
                  <StoredFile key={i} href={f.url} name={f.name} />
                ))}
              </div>
            )}
            {topicFiles.length > 0 && (
              <div className="mt-2 flex flex-col gap-1">
                {topicFiles.map((f, i) => (
                  <PendingFile key={`${f.name}-${i}`} name={f.name} onRemove={() => setTopicFiles((p) => p.filter((_, j) => j !== i))} />
                ))}
              </div>
            )}
          </JField>

          <PickList
            title="Yangi mavzu uchun testlar"
            items={(options?.assessment_sets ?? []).map((a) => ({
              id: a.id,
              label: a.title,
              meta: `${a.category ? a.category + " · " : ""}${a.question_count} ta savol`,
            }))}
            selected={topicAssessmentIds}
            onToggle={(id) => toggle(setTopicAssessmentIds, id)}
            emptyText="Bu daraja uchun hali test to'plami yo'q."
          />
          <PickList
            title="Yangi mavzu uchun past paperlar"
            items={(options?.practice_tests ?? []).map((p) => ({
              id: p.id,
              label: String(p.title || `Past paper #${p.id}`),
              meta: String(p.collection_name || ""),
            }))}
            selected={topicTestIds}
            onToggle={(id) => toggle(setTopicTestIds, id)}
            emptyText="Bu fan uchun past paper yo'q."
          />
        </div>
      </BlockCard>

      {/* ── 3. Break ───────────────────────────────────────────────────────── */}
      <BlockCard
        blockKey="BREAK"
        minutes={mins.break_minutes}
        onMinutes={(v) => setMins((m) => ({ ...m, break_minutes: v }))}
        subtitle="Tayyorlanadigan narsa yo'q — tanaffusni o'qituvchi o'tkazadi. U faqat jadvalda ko'rinadi."
      >
        <p className="text-[13px] text-ms-fg-2">Sozlash shart emas.</p>
      </BlockCard>

      {/* ── 4. Exercises ───────────────────────────────────────────────────── */}
      <BlockCard
        blockKey="EXERCISES"
        minutes={mins.exercises_minutes}
        onMinutes={(v) => setMins((m) => ({ ...m, exercises_minutes: v }))}
        subtitle="Darsdagi mashqlar. Dars paytida o'qituvchi guruhga har bir bandga ruxsat beradi."
      >
        <div className="flex flex-col gap-4">
          <PickList
            title="Testlar"
            items={(options?.assessment_sets ?? []).map((a) => ({
              id: a.id,
              label: a.title,
              meta: `${a.category ? a.category + " · " : ""}${a.question_count} ta savol`,
            }))}
            selected={exAssessmentIds}
            onToggle={(id) => toggle(setExAssessmentIds, id)}
            emptyText="Bu daraja uchun hali test to'plami yo'q."
          />
          <PickList
            title="Past paperlar va mashq testlari"
            items={(options?.practice_tests ?? []).map((p) => ({
              id: p.id,
              label: String(p.title || `Past paper #${p.id}`),
              meta: String(p.collection_name || ""),
            }))}
            selected={exTestIds}
            onToggle={(id) => toggle(setExTestIds, id)}
            emptyText="Bu fan uchun past paper yo'q."
          />
          <div>
            <p className="mb-2 text-[14px] font-semibold text-ms-fg">Lug&apos;at</p>
            <VocabPicker
              sections={options?.vocabulary_sections ?? []}
              selectedIds={exVocabIds}
              onToggle={(id) => toggle(setExVocabIds, id)}
              inputClassName={CONTROL}
              idPrefix="cw-ex-vocab"
            />
          </div>
        </div>
      </BlockCard>

      {/* ── 5. Revision ────────────────────────────────────────────────────── */}
      <BlockCard
        blockKey="REVISION"
        minutes={mins.revision_minutes}
        onMinutes={(v) => setMins((m) => ({ ...m, revision_minutes: v }))}
        subtitle="Yuqoridagi mashqlardagi xatolar ustida ishlash — o'qituvchi ularni darsda qayta ochadi."
      >
        <div className="flex flex-col gap-3">
          {exAssessmentIds.size + exTestIds.size === 0 ? (
            <p className="text-[13px] text-ms-fg-2">
              Yuqorida mashq qo&apos;shing — takrorlash ularni qayta ochadi.
            </p>
          ) : (
            <p className="text-[13px] text-ms-fg-2">
              Takrorlash Mashqlar bo&apos;limida tanlangan {exAssessmentIds.size + exTestIds.size} ta bandni qamraydi.
            </p>
          )}
          <JField label="Takrorlash uchun izohlar" htmlFor="cw-rev">
            <textarea
              id="cw-rev"
              value={revisionNotes}
              onChange={(e) => setRevisionNotes(e.target.value)}
              placeholder="E'tibor qaratiladigan xatolar, ko'rsatiladigan yechilgan misollar…"
              rows={4}
              className={AREA}
            />
          </JField>
        </div>
      </BlockCard>

      {/* Save bar */}
      <div className="sticky bottom-0 z-[5] flex flex-wrap items-center gap-3 rounded-ms-card border border-ms-border bg-ms-card px-4 py-3 shadow-ms-2">
        <span className="min-w-0 flex-1 basis-[14rem] text-[13px] font-medium text-ms-fg-2">
          {cw?.is_ready ? "Sinf ishi tayyor." : "Tugatish uchun yangi mavzu sarlavhasi va ko'rsatmalarini yozing."}
          {savedAt ? ` Saqlandi: ${savedAt}.` : ""}
        </span>
        <Button variant="primary" onClick={save} state={saving ? "busy" : "idle"}>
          Sinf ishini saqlash
        </Button>
      </div>
    </div>
  );
}

function toggle(setter: React.Dispatch<React.SetStateAction<Set<number>>>, id: number) {
  setter((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
}

function BlockCard({
  blockKey,
  minutes,
  onMinutes,
  subtitle,
  children,
}: {
  blockKey: keyof typeof BLOCK_META | string;
  minutes: number;
  onMinutes: (v: number) => void;
  subtitle: string;
  children: React.ReactNode;
}) {
  const meta = BLOCK_META[blockKey] ?? { label: blockKey, icon: "book" as IconName };
  return (
    <section data-block={blockKey} className={cn(PANEL, "animate-ms-card-in p-5")}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Medallion icon={meta.icon} />
        <div className="min-w-0 flex-1 basis-[14rem]">
          <h3 className="text-[16px] font-semibold text-ms-fg">{meta.label}</h3>
          <p className="text-[13px] text-ms-fg-2">{subtitle}</p>
        </div>
        <label className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-ms-fg-2">Daqiqa</span>
          <span className="block w-20">
            <input
              type="number"
              min={0}
              max={180}
              value={minutes}
              onChange={(e) => onMinutes(Math.max(0, Number(e.target.value) || 0))}
              className={cn(CONTROL, "text-center tabular-nums")}
              aria-label={`${meta.label}: daqiqa`}
            />
          </span>
        </label>
      </div>
      {children}
    </section>
  );
}

function ReviewItem({
  icon,
  label,
  kind,
  href,
}: {
  icon: IconName;
  label: string;
  kind: string;
  href?: string;
}) {
  const inner = (
    <>
      <Icon name={icon} size="sm" className="size-3.5 text-ms-primary-text" />
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ms-fg">{label}</span>
      <span className={CHIP_SM}>{kind}</span>
    </>
  );
  return (
    <li>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="ms-transition flex items-center gap-2 rounded-ms-ctl border border-ms-border bg-ms-card px-3 py-2 hover:border-ms-primary hover:bg-ms-surface"
        >
          {inner}
        </a>
      ) : (
        <div className="flex items-center gap-2 rounded-ms-ctl border border-ms-border bg-ms-card px-3 py-2">{inner}</div>
      )}
    </li>
  );
}

function PickList({
  title,
  items,
  selected,
  onToggle,
  emptyText,
}: {
  title: string;
  items: { id: number; label: string; meta?: string }[];
  selected: Set<number>;
  onToggle: (id: number) => void;
  emptyText: string;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q
    ? items.filter(
        (it) => it.label.toLowerCase().includes(q) || (it.meta || "").toLowerCase().includes(q),
      )
    : items;
  return (
    <div data-picklist={title}>
      <div className="mb-2 flex items-center gap-2">
        <h4 className="text-[14px] font-semibold text-ms-fg">{title}</h4>
        <span className={CHIP_SM}>{selected.size} ta tanlandi</span>
      </div>
      {/* Search appears once the list is long enough to be worth filtering. */}
      {items.length > 5 && (
        <div className="relative mb-2">
          <Icon name="search" size="sm" className="pointer-events-none absolute left-3 top-1/2 z-[1] -translate-y-1/2 text-ms-fg-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Qidirish…"
            className={cn(CONTROL, "pl-9")}
          />
        </div>
      )}
      {items.length === 0 ? (
        <p className="rounded-ms-ctl border border-dashed border-ms-border-strong px-3 py-3 text-[13px] text-ms-fg-2">
          {emptyText}
        </p>
      ) : shown.length === 0 ? (
        <p className="rounded-ms-ctl border border-dashed border-ms-border-strong px-3 py-3 text-[13px] text-ms-fg-2">
          “{query}” bo&apos;yicha hech narsa topilmadi.
        </p>
      ) : (
        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
          {shown.map((it) => {
            const on = selected.has(it.id);
            return (
              <li key={it.id}>
                <button
                  type="button"
                  onClick={() => onToggle(it.id)}
                  aria-pressed={on}
                  className={cn(
                    "ms-transition flex w-full items-center gap-2.5 rounded-ms-ctl border px-3 py-2 text-left",
                    on ? "border-ms-primary bg-ms-primary-soft" : "border-ms-border bg-ms-card hover:border-ms-border-strong hover:bg-ms-surface",
                  )}
                >
                  <PickTick on={on} small />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-ms-fg">{it.label}</span>
                    {it.meta ? (
                      <span className="block truncate text-[12px] text-ms-fg-3">{it.meta}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

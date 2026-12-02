"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Icon } from "@/components/ui/Icon";
import { Badge, Button, EmptyState, buttonClass } from "@/features/console/ui";
import { OpsPageHeader } from "@/features/ops/OpsPageHeader";
import { CONTROL, SERIF_AREA } from "@/features/questionsAdmin/questionLook";
import { cn } from "@/lib/cn";
import { useMe } from "@/hooks/useMe";
import { levelLabel } from "@/lib/levels";
import { BOX, CheckRow, Field, INSET, Notice, STATUS_TONE, Shimmer, SurveyDialog } from "./surveyLook";
import {
  BLANK_DRAFT,
  DraftProblems,
  QuestionEditor,
  TYPE_LABELS,
  draftFrom,
  draftProblems,
  patchFrom,
  type QuestionDraft,
} from "./QuestionEditor";
import { SurveyResultsPanel } from "./SurveyResultsPanel";
import {
  isNumericType,
  type Survey,
  type SurveyPatch,
  type SurveyQuestion,
  type SurveyStatus,
} from "./surveysApi";
import {
  errorText,
  useAddQuestion,
  useAdminSurvey,
  useAdminSurveys,
  useCreateSurvey,
  useDeleteQuestion,
  useDeleteSurvey,
  useDuplicateSurvey,
  useReorderQuestions,
  useUpdateQuestion,
  useUpdateSurvey,
} from "./surveysHooks";

// SURVEY AUTHORING — super_admin only. The API enforces that on every endpoint; this page
// and its nav entry only avoid offering something the server would refuse.

const STATUS_LABELS: Record<SurveyStatus, string> = {
  DRAFT: "Qoralama",
  PUBLISHED: "Nashr qilingan",
  CLOSED: "Yopilgan",
};

/** One line describing how the question will behave, for the list. */
function questionSubtitle(q: SurveyQuestion): string {
  const bits: string[] = [TYPE_LABELS[q.question_type]];
  if (q.options?.length) bits.push(q.options.join(" · "));
  if (isNumericType(q.question_type)) bits.push(`${q.scale_min}–${q.scale_max}`);
  if (q.follow_up_threshold != null) bits.push(`${q.follow_up_threshold} dan past bo'lsa sababini so'raydi`);
  if (q.follow_up_options?.length) bits.push(`“${q.follow_up_options[0]}” tanlansa batafsil so'raydi`);
  return bits.join(" · ");
}

/** How a conditional question describes its own rule, for the list. */
function conditionSummary(q: SurveyQuestion, all: SurveyQuestion[]): string | null {
  if (!q.condition_question || !q.condition_operator) return null;
  const at = all.findIndex((x) => x.id === q.condition_question);
  const source = at >= 0 ? `${at + 1}-savol` : "oldingi savol";
  const value = Array.isArray(q.condition_value)
    ? q.condition_value.join(", ")
    : String(q.condition_value ?? "");
  switch (q.condition_operator) {
    case "AT_LEAST": return `faqat ${source} ≥ ${value} bo'lsa`;
    case "BELOW": return `faqat ${source} < ${value} bo'lsa`;
    case "ANY_OF": return `faqat ${source}: ${value} bo'lsa`;
    case "NONE_OF": return `faqat ${source}: ${value} bo'lmasa`;
    case "ANSWERED": return `faqat ${source}ga javob berilgan bo'lsa`;
    default: return null;
  }
}

function SortableQuestionRow({
  question,
  index,
  onEdit,
  onDelete,
  busy,
  allQuestions,
}: {
  question: SurveyQuestion;
  index: number;
  onEdit: () => void;
  onDelete: () => void;
  busy: boolean;
  allQuestions: SurveyQuestion[];
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: question.id,
  });
  return (
    <div
      ref={setNodeRef}
      data-question={question.id}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
      }}
      className="flex items-start gap-2 border-b border-ms-line px-1 py-3 last:border-b-0"
    >
      <button
        type="button"
        className="ms-transition mt-0.5 grid size-8 shrink-0 cursor-grab place-items-center rounded-ms-ctl text-ms-fg-3 hover:bg-ms-surface-2 hover:text-ms-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ms-ring active:cursor-grabbing"
        aria-label={`${index + 1}-savol tartibini o'zgartirish`}
        {...attributes}
        {...listeners}
      >
        <Icon name="grip" size="sm" />
      </button>
      <div className="min-w-0 flex-1 pt-1">
        <p className="text-[15px] font-semibold leading-[22px] text-ms-fg">
          <span className="mr-1.5 tabular-nums text-ms-fg-3">{index + 1}.</span>
          {question.prompt}
          {question.is_required && <span className="ml-1 text-ms-critical-fg">*</span>}
        </p>
        <p className="mt-0.5 text-[13px] text-ms-fg-2">{questionSubtitle(question)}</p>
        {conditionSummary(question, allQuestions) && (
          <Badge tone="info" icon="filter" className="mt-1.5">
            {conditionSummary(question, allQuestions)}
          </Badge>
        )}
      </div>
      <div className="flex items-center gap-0.5">
        {/* Editing exists at last. The PATCH endpoint has always been there; nothing called
            it, so a typo meant delete-and-retype — and delete is refused once anyone has
            replied, which made a typo permanent. */}
        <Button size="sm" variant="ghost" icon="pencil" onClick={onEdit} aria-label={`${index + 1}-savolni tahrirlash`} />
        <Button
          size="sm"
          variant="ghost"
          icon="trash"
          disabled={busy}
          onClick={onDelete}
          aria-label={`${index + 1}-savolni o'chirish`}
        />
      </div>
    </div>
  );
}

export function SurveyBuilderPage() {
  const { me } = useMe();
  const role = String((me as { role?: string } | undefined)?.role ?? "").toLowerCase();
  const isSuperAdmin =
    role === "super_admin" || Boolean((me as { is_superuser?: boolean } | undefined)?.is_superuser);

  const surveys = useAdminSurveys();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showResponses, setShowResponses] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const survey = useAdminSurvey(selectedId);

  const create = useCreateSurvey();
  const update = useUpdateSurvey(selectedId);
  const remove = useDeleteSurvey();
  const addQuestion = useAddQuestion(selectedId);
  const updateQuestion = useUpdateQuestion(selectedId);
  const deleteQuestion = useDeleteQuestion(selectedId);
  const reorder = useReorderQuestions(selectedId);
  const duplicate = useDuplicateSurvey();

  const [newTitle, setNewTitle] = useState("");
  // Which question is being written. `null` = nothing open; `"new"` = the add form; a number
  // = editing that question.
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [draft, setDraft] = useState<QuestionDraft>(BLANK_DRAFT);
  const [draftImage, setDraftImage] = useState<File | null>(null);
  // Errors raised inside the delete modal, rendered INSIDE it — the page-level Alert sits
  // under a z-[200] portal, so a failure there used to be invisible.
  const [modalError, setModalError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const detail = survey.data;

  // Half-written questions used to follow the author from one survey to the next.
  useEffect(() => {
    setEditing(null);
    setDraft(BLANK_DRAFT);
    setDraftImage(null);
    setPageError(null);
  }, [selectedId]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const mutationError =
    pageError ??
    errorText(create.error) ??
    errorText(update.error) ??
    errorText(addQuestion.error) ??
    errorText(updateQuestion.error) ??
    errorText(deleteQuestion.error) ??
    errorText(reorder.error) ??
    errorText(duplicate.error);

  if (!isSuperAdmin) {
    return (
      <div className={cn(BOX, "animate-ms-card-in flex items-start gap-3 p-5")}>
        <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-ms-surface-2 text-ms-fg-3">
          <Icon name="lock" />
        </span>
        <div className="min-w-0">
          <p className="text-[16px] font-semibold text-ms-fg">So&apos;rovnomalarni super admin boshqaradi.</p>
          <p className="mt-1 text-[14px] text-ms-fg-2">
            So&apos;rovnoma yaratish yoki nashr qilish uchun super adminga murojaat qiling.
          </p>
        </div>
      </div>
    );
  }

  const problems = draftProblems(draft);

  function openNew() {
    setDraft(BLANK_DRAFT);
    setDraftImage(null);
    setEditing("new");
    setPageError(null);
  }

  function openEdit(q: SurveyQuestion) {
    setDraft(draftFrom(q));
    setDraftImage(null);
    setEditing(q.id);
    setPageError(null);
  }

  async function saveDraft() {
    if (!selectedId || problems.length > 0) return;
    setPageError(null);
    try {
      if (editing === "new") {
        await addQuestion.mutateAsync({ body: patchFrom(draft), image: draftImage });
      } else if (typeof editing === "number") {
        await updateQuestion.mutateAsync({
          questionId: editing,
          patch: patchFrom(draft),
          image: draftImage,
        });
      }
      setEditing(null);
      setDraft(BLANK_DRAFT);
      setDraftImage(null);
    } catch (e) {
      // Caught, not left to reject unhandled — and shown, which is the part that was missing.
      setPageError(errorText(e) ?? "Xatolik yuz berdi: savol saqlanmadi.");
    }
  }

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id || !detail) return;
    const ids = detail.questions.map((q) => q.id);
    const from = ids.indexOf(Number(active.id));
    const to = ids.indexOf(Number(over.id));
    if (from === -1 || to === -1) return;
    setPageError(null);
    try {
      await reorder.mutateAsync(arrayMove(ids, from, to));
    } catch (e) {
      setPageError(errorText(e) ?? "Xatolik yuz berdi: yangi tartib saqlanmadi.");
    }
  }

  async function patchSurvey(
    patch: Parameters<typeof update.mutateAsync>[0]["patch"],
    image?: File | null,
  ) {
    setPageError(null);
    try {
      await update.mutateAsync({ patch, image });
    } catch (e) {
      setPageError(errorText(e) ?? "Xatolik yuz berdi: o'zgarish saqlanmadi.");
    }
  }

  // Shown both before anything is picked and if the detail request comes back empty.
  const pickASurvey = (
    <EmptyState
      icon="clipboard"
      title="So'rovnomani tanlang"
      detail="Ro'yxatdan birini tanlang yoki yangi so'rovnoma yaratib, savollar qo'shing."
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <OpsPageHeader
        section="Super admin"
        title="So'rovnomalar"
        description="Talabalarga savol bering. So'rovnomani yakunlagan talaba ball oladi, shuning uchun faqat nashr qilingan so'rovnomalarga javob berish mumkin."
      />

      {mutationError && <Notice tone="danger" title={mutationError} />}

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
        {/* ── Survey list + create ─────────────────────────────────────────── */}
        <section className={cn(BOX, "animate-ms-card-in flex flex-col gap-3 p-4")}>
          {/* Solid + inset, not dashed: the dashed border is EmptyState's material, and a
              live form wearing it reads as "nothing here" — the same box sits directly
              above the empty state in this rail. */}
          <div className={cn(INSET, "flex flex-col gap-3 p-3.5")}>
            <Field label="Yangi so'rovnoma" htmlFor="new-survey-title">
              <input
                id="new-survey-title"
                value={newTitle}
                maxLength={200}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="So'rovnoma nomi"
                className={CONTROL}
              />
            </Field>
            <Button
              variant="primary"
              size="sm"
              icon="plus"
              className="w-full"
              state={create.isPending ? "busy" : "idle"}
              disabled={!newTitle.trim() || create.isPending}
              onClick={async () => {
                setPageError(null);
                try {
                  const made = await create.mutateAsync({ title: newTitle.trim() });
                  setNewTitle("");
                  setSelectedId(made.id);
                  setShowResponses(false);
                } catch (e) {
                  setPageError(errorText(e) ?? "Xatolik yuz berdi: so'rovnoma yaratilmadi.");
                }
              }}
            >
              Yaratish
            </Button>
          </div>

          {surveys.isPending ? (
            <Shimmer rows={3} className="h-16" />
          ) : surveys.isError ? (
            <div className="flex flex-col gap-2">
              <Notice tone="danger" title="Xatolik yuz berdi: so'rovnomalar yuklanmadi">
                Ro&apos;yxat bu safar kelmadi.
              </Notice>
              <Button
                size="sm"
                variant="secondary"
                icon="refresh"
                className="w-full"
                onClick={() => void surveys.refetch()}
              >
                Qayta urinish
              </Button>
            </div>
          ) : (surveys.data?.length ?? 0) === 0 ? (
            <EmptyState
              icon="clipboard"
              title="Hali so'rovnoma yo'q"
              detail="Yuqorida yarating, u shu yerda paydo bo'ladi."
            />
          ) : (
            <div className="flex flex-col gap-1.5">
              {surveys.data?.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  data-survey={s.id}
                  aria-pressed={selectedId === s.id}
                  onClick={() => {
                    setSelectedId(s.id);
                    setShowResponses(false);
                  }}
                  className={cn(
                    "ms-transition w-full rounded-ms-ctl border px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ms-ring",
                    selectedId === s.id
                      ? "border-ms-primary bg-ms-primary-soft"
                      : "border-ms-border bg-ms-card hover:bg-ms-surface",
                  )}
                >
                  <p className="truncate text-[14px] font-semibold text-ms-fg">{s.title}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {/* `is_open`, not the status alone: a PUBLISHED survey whose closing
                        date has passed is no longer answerable, and the console used to
                        keep calling it Published. */}
                    <Badge tone={STATUS_TONE[s.status]} dot={s.status !== "DRAFT"}>
                      {s.status === "PUBLISHED" && !s.is_open ? "Muddati tugagan" : STATUS_LABELS[s.status]}
                    </Badge>
                    {s.allow_anonymous && (
                      <span title="Javoblar anonim bo'lishi mumkin" className="text-ms-fg-3">
                        <Icon name="shield" size="sm" className="size-3.5" />
                      </span>
                    )}
                    <span className="text-[12px] tabular-nums text-ms-fg-3">
                      {s.question_count} ta savol · {s.response_count} ta javob
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* ── Builder ──────────────────────────────────────────────────────── */}
        <section className={cn(BOX, "animate-ms-card-in min-w-0 p-4 sm:p-5")} style={{ animationDelay: "40ms" }}>
          {!selectedId ? (
            pickASurvey
          ) : survey.isPending ? (
            <div aria-busy="true" className="flex flex-col gap-3">
              <div className="h-7 w-1/2 animate-ms-shimmer rounded-ms-ctl bg-ms-surface-2" />
              <Shimmer rows={4} className="h-4" />
            </div>
          ) : survey.isError ? (
            <div className="flex flex-col items-start gap-3">
              <Notice tone="danger" title="Xatolik yuz berdi: so'rovnoma yuklanmadi">
                U o&apos;chirilgan yoki so&apos;rov yetib bormagan bo&apos;lishi mumkin.
              </Notice>
              <Button variant="secondary" icon="refresh" onClick={() => void survey.refetch()}>
                Qayta urinish
              </Button>
            </div>
          ) : !detail ? (
            pickASurvey
          ) : showResponses ? (
            <SurveyResultsPanel
              surveyId={detail.id}
              title={detail.title}
              onClose={() => setShowResponses(false)}
            />
          ) : (
            <SurveyEditor
              detail={detail}
              sensors={sensors}
              onDragEnd={onDragEnd}
              onShowResponses={() => setShowResponses(true)}
              onPatch={patchSurvey}
              onAskDelete={() => {
                setModalError(null);
                setConfirmDelete(true);
              }}
              onDuplicate={async () => {
                setPageError(null);
                try {
                  const copy = await duplicate.mutateAsync(detail.id);
                  setSelectedId(copy.id);
                  setShowResponses(false);
                } catch (e) {
                  setPageError(errorText(e) ?? "Xatolik yuz berdi: so'rovnoma nusxalanmadi.");
                }
              }}
              duplicating={duplicate.isPending}
              updating={update.isPending}
              deleting={deleteQuestion.isPending}
              editing={editing}
              draft={draft}
              draftImage={draftImage}
              problems={problems}
              saving={addQuestion.isPending || updateQuestion.isPending}
              onOpenNew={openNew}
              onOpenEdit={openEdit}
              onDraftChange={setDraft}
              onDraftImage={setDraftImage}
              onCancelEdit={() => setEditing(null)}
              onSaveDraft={saveDraft}
              onDeleteQuestion={(id) => {
                setPageError(null);
                deleteQuestion.mutate(id, {
                  onError: (e) =>
                    setPageError(errorText(e) ?? "Xatolik yuz berdi: savol o'chirilmadi."),
                });
              }}
            />
          )}
        </section>
      </div>

      {/* The copy names what the server will actually do. It used to promise that every reply
          would be deleted with it — and the server refuses outright once anyone has replied. */}
      <SurveyDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Bu so'rovnoma o'chirilsinmi?"
        description={
          detail?.response_count
            ? `“${detail.title}” so'rovnomasida ${detail.response_count} ta javob bor. Javobi bor so'rovnomani o'chirib bo'lmaydi — uning o'rniga uni yoping, javoblar saqlanib qoladi.`
            : `“${detail?.title ?? "Bu so'rovnoma"}” va uning savollari butunlay o'chiriladi. Buni ortga qaytarib bo'lmaydi.`
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Bekor qilish
            </Button>
            <Button
              variant="danger"
              icon="trash"
              state={remove.isPending ? "busy" : "idle"}
              disabled={Boolean(detail?.response_count) || remove.isPending}
              onClick={async () => {
                if (!selectedId) return;
                setModalError(null);
                try {
                  await remove.mutateAsync(selectedId);
                  setConfirmDelete(false);
                  setSelectedId(null);
                } catch (e) {
                  setModalError(errorText(e) ?? "Xatolik yuz berdi: so'rovnoma o'chirilmadi.");
                }
              }}
            >
              So&apos;rovnomani o&apos;chirish
            </Button>
          </>
        }
      >
        {modalError && <Notice tone="danger" title={modalError} />}
      </SurveyDialog>
    </div>
  );
}

/** The right-hand pane when a survey is selected and the replies are not showing. */
function SurveyEditor({
  detail,
  sensors,
  onDragEnd,
  onShowResponses,
  onPatch,
  onAskDelete,
  onDuplicate,
  duplicating,
  updating,
  deleting,
  editing,
  draft,
  draftImage,
  problems,
  saving,
  onOpenNew,
  onOpenEdit,
  onDraftChange,
  onDraftImage,
  onCancelEdit,
  onSaveDraft,
  onDeleteQuestion,
}: {
  detail: Survey;
  sensors: ReturnType<typeof useSensors>;
  onDragEnd: (e: DragEndEvent) => void;
  onShowResponses: () => void;
  // The real write surface, not an inline subset — an ad-hoc shape here is how a field the
  // server accepts ends up with no way to send it.
  onPatch: (patch: SurveyPatch, image?: File | null) => void;
  onAskDelete: () => void;
  onDuplicate: () => void;
  duplicating: boolean;
  updating: boolean;
  deleting: boolean;
  editing: number | "new" | null;
  draft: QuestionDraft;
  draftImage: File | null;
  problems: string[];
  saving: boolean;
  onOpenNew: () => void;
  onOpenEdit: (q: SurveyQuestion) => void;
  onDraftChange: (d: QuestionDraft) => void;
  onDraftImage: (f: File | null) => void;
  onCancelEdit: () => void;
  onSaveDraft: () => void;
  onDeleteQuestion: (id: number) => void;
}) {
  const [description, setDescription] = useState(detail.description);
  useEffect(() => setDescription(detail.description), [detail.id, detail.description]);
  const editingQuestion =
    typeof editing === "number" ? detail.questions.find((q) => q.id === editing) ?? null : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[16rem]">
          <h2 className="truncate text-[20px] font-bold leading-7 tracking-[-0.01em] text-ms-fg">{detail.title}</h2>
          <p className="mt-0.5 text-[13px] tabular-nums text-ms-fg-2">
            {detail.question_count} ta savol ·{" "}
            {detail.response_count} ta javob
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" icon="users" onClick={onShowResponses}>
            Javoblar
          </Button>
          {detail.status === "DRAFT" && (
            <Button
              size="sm"
              variant="primary"
              icon="send"
              state={updating ? "busy" : "idle"}
              disabled={detail.question_count === 0 || updating}
              title={detail.question_count === 0 ? "Avval savol qo'shing" : undefined}
              onClick={() => onPatch({ status: "PUBLISHED" })}
            >
              Nashr qilish
            </Button>
          )}
          {detail.status === "PUBLISHED" && (
            <Button
              size="sm"
              variant="secondary"
              icon="lock"
              state={updating ? "busy" : "idle"}
              disabled={updating}
              onClick={() => onPatch({ status: "CLOSED" })}
            >
              Yopish
            </Button>
          )}
          {/* Reopen. Closing sits one button away from Publish, and a survey closed by
              mistake — or closed on Friday when eight students were off ill — was a dead end
              with no way back short of the Django admin. */}
          {detail.status === "CLOSED" && (
            <Button
              size="sm"
              variant="secondary"
              icon="send"
              state={updating ? "busy" : "idle"}
              disabled={updating}
              onClick={() => onPatch({ status: "PUBLISHED" })}
            >
              Qayta ochish
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            icon="layers"
            state={duplicating ? "busy" : "idle"}
            disabled={duplicating}
            onClick={onDuplicate}
            title="So'rovnoma va uning savollarini yangi qoralamaga nusxalash"
          >
            Nusxalash
          </Button>
          <Button size="sm" variant="ghost" icon="trash" onClick={onAskDelete} aria-label="So'rovnomani o'chirish" />
        </div>
      </div>

      {/* ── Survey-level settings, none of which had a control before ──────── */}
      <div className={cn(INSET, "flex flex-col gap-4 p-4")}>
        <Field
          label="Kirish so'zi"
          htmlFor="survey-description"
          hint="Talaba formasida sarlavha ostida ko'rinadi."
        >
          <textarea
            id="survey-description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              if (description !== detail.description) onPatch({ description });
            }}
            className={SERIF_AREA}
          />
        </Field>
        {/* The survey's own picture. The backend, the API and the student's form have all
            carried this since it shipped; there was simply no way to set one, which is the
            same "the function exists and cannot be reached" shape as the question editor. */}
        <Field label="Rasm" hint="Ixtiyoriy. Talaba formasida sarlavha ostida ko'rinadi.">
          <div className="flex flex-col items-start gap-2">
            {detail.image_url && (
              <div className="w-full max-w-sm overflow-hidden rounded-ms-ctl border border-ms-border bg-ms-card">
                {/* `unoptimized`: the bucket is private, so this is a signed URL that expires
                    in an hour and Next's optimizer would cache a 403. */}
                <Image
                  src={detail.image_url}
                  alt=""
                  width={640}
                  height={360}
                  unoptimized
                  className="h-auto w-full object-contain"
                />
              </div>
            )}
            <label
              aria-disabled={updating || undefined}
              className={buttonClass({ variant: "secondary", size: "sm", className: updating ? undefined : "cursor-pointer" })}
            >
              <Icon name="image" size="sm" />
              {detail.image_url ? "Rasmni almashtirish" : "Rasm qo'shish"}
              <input
                type="file"
                accept="image/*"
                disabled={updating}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  // Sent on its own with an empty patch: the image rides multipart, and
                  // bundling it with the text fields would turn every keystroke-blur save
                  // into a re-upload of the same picture.
                  if (file) onPatch({}, file);
                }}
              />
            </label>
          </div>
        </Field>

        {/* WHO IT GOES TO. Until now every published survey went to the entire centre, and
            that single absence was the root of four separate complaints: you could not ask
            one year group, could not get a response RATE (no audience means no denominator),
            could not list who had not replied, and could not read results per class. */}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Kimga yuboriladi" htmlFor="survey-audience">
            <select
              id="survey-audience"
              value={detail.audience_kind}
              onChange={(e) =>
                onPatch({
                  audience_kind: e.target.value as Survey["audience_kind"],
                  // The old narrowing means nothing under a new kind, and a stale level left
                  // behind would quietly aim the survey at a group nobody chose.
                  audience_level: "",
                  audience_classrooms: [],
                  audience_branch: null,
                })
              }
              className={CONTROL}
            >
              <option value="ALL">O&apos;quv markazdagi hamma</option>
              <option value="LEVEL">Bitta daraja</option>
              <option value="CLASSROOMS">Tanlangan guruhlar</option>
              <option value="BRANCH">Bitta filial</option>
            </select>
          </Field>

          {detail.audience_kind === "LEVEL" && (
            <Field label="Qaysi daraja" htmlFor="survey-level">
              <select
                id="survey-level"
                value={detail.audience_level}
                onChange={(e) => onPatch({ audience_level: e.target.value })}
                className={CONTROL}
              >
                <option value="">— Darajani tanlang —</option>
                {["foundation", "junior", "middle", "senior"].map((l) => (
                  <option key={l} value={l}>{levelLabel(l)}</option>
                ))}
              </select>
            </Field>
          )}

          <Field
            label="Necha ball beradi"
            htmlFor="survey-points"
            hint={
              detail.points_award === 0
                ? "Hech narsa — ball yozuvi umuman yaratilmaydi."
                : "Talaba uni yakunlab oladigan ball."
            }
          >
            <input
              id="survey-points"
              type="number"
              min={0}
              max={500}
              value={detail.points_award}
              onChange={(e) => onPatch({ points_award: Number(e.target.value) || 0 })}
              className={CONTROL}
            />
          </Field>
        </div>

        {detail.audience_kind !== "ALL" && !detail.audience_level &&
          detail.audience_classrooms.length === 0 && !detail.audience_branch && (
            <Notice tone="warning" title="Bu so'rovnoma hozir hech kimga bormaydi">
              Kim uchunligini tanlang yoki yana hammaga qo&apos;ying.
            </Notice>
          )}

        <div className="grid gap-3 sm:grid-cols-2 sm:items-start">
          <Field
            label="Ochilish sanasi"
            htmlFor="survey-opens"
            hint="Ixtiyoriy. Hozir nashr qilsangiz, o'sha sanada o'zi ochiladi."
          >
            <input
              id="survey-opens"
              type="date"
              value={detail.opens_at ? detail.opens_at.slice(0, 10) : ""}
              onChange={(e) =>
                onPatch({ opens_at: e.target.value ? `${e.target.value}T00:00:00` : null })
              }
              className={CONTROL}
            />
          </Field>
          <Field
            label="Yopilish sanasi"
            htmlFor="survey-closes"
            hint="Ixtiyoriy. Shundan keyin javob qabul qilinmaydi."
          >
            <input
              id="survey-closes"
              type="date"
              value={detail.closes_at ? detail.closes_at.slice(0, 10) : ""}
              onChange={(e) =>
                onPatch({
                  // End of the chosen day, so "closes on the 5th" includes the 5th.
                  closes_at: e.target.value ? `${e.target.value}T23:59:59` : null,
                })
              }
              className={CONTROL}
            />
          </Field>
          <div className="sm:col-span-2">
            <CheckRow
              label="Talabalarga anonim javob berishga ruxsat berish"
              checked={detail.allow_anonymous}
              onChange={(on) => onPatch({ allow_anonymous: on })}
            />
            <p className="mt-0.5 text-[13px] leading-[18px] text-ms-fg-3">
              Har bir javobda talaba o&apos;zi tanlaydi. Ismi natijalarda ko&apos;rsatilmaydi — baribir
              bitta talabadan bitta javob, shuning uchun hech kim ikki marta javob bera olmaydi.
            </p>
          </div>
        </div>
      </div>

      {/* ── Questions ─────────────────────────────────────────────────────── */}
      {detail.questions.length === 0 ? (
        <EmptyState
          icon="clipboard"
          title="Hali savol yo'q"
          detail="Birinchisini quyida qo'shing — nashr qilishingiz bilan talabalar uni ko'radi."
        />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={(e) => {
            void onDragEnd(e);
          }}
        >
          <SortableContext
            items={detail.questions.map((q) => q.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="rounded-ms-card border border-ms-border px-2">
              {detail.questions.map((q, i) => (
                <SortableQuestionRow
                  key={q.id}
                  question={q}
                  index={i}
                  busy={deleting}
                  onEdit={() => onOpenEdit(q)}
                  onDelete={() => onDeleteQuestion(q.id)}
                  allQuestions={detail.questions}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {/* ── Add / edit a question ─────────────────────────────────────────── */}
      {editing === null ? (
        <Button variant="secondary" icon="plus" className="w-full" onClick={onOpenNew}>
          Savol qo&apos;shish
        </Button>
      ) : (
        <div className="animate-ms-fade-in flex flex-col gap-4 rounded-ms-card border border-ms-primary bg-ms-surface p-4 shadow-[0_0_0_3px_var(--ms-primary-soft)]">
          <p className="text-[15px] font-bold text-ms-fg">
            {editing === "new" ? "Yangi savol" : `${
              detail.questions.findIndex((q) => q.id === editing) + 1
            }-savolni tahrirlash`}
          </p>
          <QuestionEditor
            draft={draft}
            onChange={onDraftChange}
            image={draftImage}
            onImageChange={onDraftImage}
            existingImageUrl={editingQuestion?.image_url}
            idPrefix={`q-${editing}`}
            // Only the questions ABOVE this one — a condition may point backwards only, and
            // offering a later question would build a rule the server refuses on save.
            // A NEW question is appended last, so it may depend on any of them.
            earlierQuestions={
              editing === "new"
                ? detail.questions
                : detail.questions.slice(
                    0,
                    Math.max(0, detail.questions.findIndex((q) => q.id === editing)),
                  )
            }
          />
          <DraftProblems problems={problems} />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              icon="plus"
              state={saving ? "busy" : "idle"}
              disabled={problems.length > 0 || saving}
              onClick={onSaveDraft}
            >
              {editing === "new" ? "Savolni qo'shish" : "Saqlash"}
            </Button>
            <Button variant="ghost" onClick={onCancelEdit}>
              Bekor qilish
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

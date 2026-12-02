"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Icon } from "@/components/ui/Icon";
import { Button, buttonClass } from "@/features/console/ui";
import { CONTROL } from "@/features/questionsAdmin/questionLook";
import { cn } from "@/lib/cn";
import { CheckRow, Field, INSET, Notice } from "./surveyLook";
import {
  isChoiceType,
  isNumericType,
  type QuestionPatch,
  type SurveyConditionOperator,
  type SurveyQuestion,
  type SurveyQuestionType,
} from "./surveysApi";

export const TYPE_LABELS: Record<SurveyQuestionType, string> = {
  SHORT_TEXT: "Qisqa javob",
  LONG_TEXT: "Xatboshi",
  SINGLE_CHOICE: "Variantlar — bittasini tanlash",
  MULTI_CHOICE: "Katakchalar — istalgancha",
  SCALE: "Chiziqli shkala (tugmalar)",
  RATING: "Tavsiya slayderi",
  DATE: "Sana",
};

/** What each type is FOR, in the author's language. The type name alone does not say when
 *  to reach for a slider over a scale, and the two look identical in a dropdown. */
const TYPE_HINTS: Record<SurveyQuestionType, string> = {
  SHORT_TEXT: "Bir qator — ism, mavzu, son.",
  LONG_TEXT: "Xatboshi. Talabaning o'z so'zlari kerak bo'lganda ishlating.",
  SINGLE_CHOICE: "Radio tugmalar. Ro'yxatdan bitta javob.",
  MULTI_CHOICE: "Katakchalar. Mos kelganlarning hammasi.",
  SCALE: "Bosiladigan qisqa sonlar qatori. Taxminan 1–5 gacha qulay.",
  RATING: "Har ikki uchida jumla bo'lgan surma slayder. 0–10 uchun qulay.",
  DATE: "Kalendar sanasi.",
};

/** The defaults each type wants the first time it is chosen. */
function defaultsForType(type: SurveyQuestionType): Partial<QuestionPatch> {
  if (type === "RATING") {
    return {
      scale_min: 0,
      scale_max: 10,
      scale_low_label: "Would not recommend",
      scale_high_label: "Would recommend",
    };
  }
  if (type === "SCALE") return { scale_min: 1, scale_max: 5 };
  return {};
}

export interface QuestionDraft {
  prompt: string;
  help_text: string;
  question_type: SurveyQuestionType;
  is_required: boolean;
  options: string[];
  follow_up_options: string[];
  max_selections: number;
  scale_min: number;
  scale_max: number;
  scale_low_label: string;
  scale_high_label: string;
  follow_up_threshold: number | null;
  follow_up_placeholder: string;
  follow_up_required: boolean;
  condition_question: number | null;
  condition_operator: SurveyConditionOperator | "";
  condition_value: number | string[] | null;
}

export const BLANK_DRAFT: QuestionDraft = {
  prompt: "",
  help_text: "",
  question_type: "SHORT_TEXT",
  is_required: false,
  options: ["", ""],
  follow_up_options: [],
  max_selections: 0,
  scale_min: 1,
  scale_max: 5,
  scale_low_label: "",
  scale_high_label: "",
  follow_up_threshold: null,
  follow_up_placeholder: "",
  follow_up_required: false,
  condition_question: null,
  condition_operator: "",
  condition_value: null,
};

export function draftFrom(q: SurveyQuestion): QuestionDraft {
  return {
    prompt: q.prompt,
    help_text: q.help_text,
    question_type: q.question_type,
    is_required: q.is_required,
    options: q.options.length ? [...q.options] : ["", ""],
    follow_up_options: [...(q.follow_up_options ?? [])],
    max_selections: q.max_selections ?? 0,
    scale_min: q.scale_min,
    scale_max: q.scale_max,
    scale_low_label: q.scale_low_label,
    scale_high_label: q.scale_high_label,
    follow_up_threshold: q.follow_up_threshold,
    follow_up_placeholder: q.follow_up_placeholder,
    follow_up_required: q.follow_up_required,
    condition_question: q.condition_question,
    condition_operator: q.condition_operator,
    condition_value: q.condition_value,
  };
}

/** The draft as the API wants it — blanks stripped, options trimmed. */
export function patchFrom(draft: QuestionDraft): QuestionPatch {
  const options = draft.options.map((o) => o.trim()).filter(Boolean);
  const choice = isChoiceType(draft.question_type);
  const numeric = isNumericType(draft.question_type);
  return {
    prompt: draft.prompt.trim(),
    help_text: draft.help_text.trim(),
    question_type: draft.question_type,
    is_required: draft.is_required,
    options: choice ? options : [],
    // Only ever the triggers that survived the option list. An author who renames an option
    // after ticking it would otherwise send a trigger the server refuses.
    follow_up_options: choice
      ? draft.follow_up_options.filter((t) => options.includes(t))
      : [],
    // Only a checkbox question can carry a cap, and never one bigger than the list.
    max_selections:
      draft.question_type === "MULTI_CHOICE"
        ? Math.min(draft.max_selections || 0, options.length)
        : 0,
    scale_min: numeric ? draft.scale_min : 1,
    scale_max: numeric ? draft.scale_max : 5,
    scale_low_label: draft.question_type === "RATING" ? draft.scale_low_label.trim() : "",
    scale_high_label: draft.question_type === "RATING" ? draft.scale_high_label.trim() : "",
    follow_up_threshold: numeric ? draft.follow_up_threshold : null,
    follow_up_placeholder: draft.follow_up_placeholder.trim(),
    follow_up_required: draft.follow_up_required,
    // Both halves or neither — the server refuses half a rule, and an operator left behind
    // when the question is cleared would be an unsaveable draft the author cannot see.
    condition_question: draft.condition_operator ? draft.condition_question : null,
    condition_operator: draft.condition_question ? draft.condition_operator : "",
    condition_value: draft.condition_question && draft.condition_operator
      ? draft.condition_value
      : null,
  };
}

/** Why this draft cannot be saved yet, in the author's words. Empty means it can. */
export function draftProblems(draft: QuestionDraft): string[] {
  const problems: string[] = [];
  if (!draft.prompt.trim()) problems.push("Savolda so'raladigan narsa bo'lishi kerak.");
  const options = draft.options.map((o) => o.trim()).filter(Boolean);
  if (isChoiceType(draft.question_type)) {
    if (options.length < 1) problems.push("Tanlash uchun kamida bitta variant qo'shing.");
    if (new Set(options).size !== options.length) {
      problems.push("Ikki variantning matni bir xil — natijalarda ularni ajratib bo'lmaydi.");
    }
  }
  if (draft.question_type === "MULTI_CHOICE" && draft.max_selections > options.length) {
    problems.push(
      `Faqat ${options.length} ta variantdan tanlash mumkin, shuning uchun ${draft.max_selections} chegarasi hech narsa qilmaydi.`,
    );
  }
  if (isNumericType(draft.question_type)) {
    if (draft.scale_max <= draft.scale_min) {
      problems.push("Shkalaning yuqori qiymati pastkisidan katta bo'lishi kerak.");
    } else if (
      draft.follow_up_threshold != null &&
      !(draft.follow_up_threshold > draft.scale_min && draft.follow_up_threshold <= draft.scale_max)
    ) {
      problems.push(
        `Qoniqarli ball shkala ichida bo'lishi kerak — ${draft.scale_min} dan katta va ko'pi bilan ${draft.scale_max}.`,
      );
    }
  }
  return problems;
}

export function QuestionEditor({
  draft,
  onChange,
  image,
  onImageChange,
  existingImageUrl,
  idPrefix,
  earlierQuestions = [],
}: {
  draft: QuestionDraft;
  onChange: (next: QuestionDraft) => void;
  image: File | null;
  onImageChange: (file: File | null) => void;
  existingImageUrl?: string | null;
  idPrefix: string;
  /** Questions ABOVE this one — the only ones a condition may point at. */
  earlierQuestions?: SurveyQuestion[];
}) {
  const set = <K extends keyof QuestionDraft>(key: K, value: QuestionDraft[K]) =>
    onChange({ ...draft, [key]: value });

  const choice = isChoiceType(draft.question_type);
  const numeric = isNumericType(draft.question_type);
  // The follow-up block is worth showing only once something can open it.
  const hasTrigger = numeric ? draft.follow_up_threshold != null : draft.follow_up_options.length > 0;

  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!image) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(image);
    setPreview(url);
    // Revoked on unmount and on every replacement — an object URL held for the life of the
    // tab is a leak the size of the picture.
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const shownImage = preview ?? existingImageUrl ?? null;

  function setOption(index: number, text: string) {
    const before = draft.options[index];
    const options = draft.options.map((o, i) => (i === index ? text : o));
    // Renaming an option carries its trigger across, rather than silently un-ticking it.
    const follow_up_options = draft.follow_up_options.map((t) => (t === before ? text : t));
    onChange({ ...draft, options, follow_up_options });
  }

  function removeOption(index: number) {
    const removed = draft.options[index];
    onChange({
      ...draft,
      options: draft.options.filter((_, i) => i !== index),
      follow_up_options: draft.follow_up_options.filter((t) => t !== removed),
    });
  }

  function toggleTrigger(option: string, on: boolean) {
    set(
      "follow_up_options",
      on
        ? [...draft.follow_up_options, option]
        : draft.follow_up_options.filter((t) => t !== option),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Field label="Savol" htmlFor={`${idPrefix}-prompt`} required>
        <input
          id={`${idPrefix}-prompt`}
          value={draft.prompt}
          maxLength={500}
          onChange={(e) => set("prompt", e.target.value)}
          placeholder="Nimani so'ramoqchisiz?"
          className={CONTROL}
        />
      </Field>

      <Field
        label="Savol ostidagi izoh"
        htmlFor={`${idPrefix}-help`}
        hint="Ixtiyoriy. Talaba javob berishdan oldin o'qiydigan bir qator izoh."
      >
        <input
          id={`${idPrefix}-help`}
          value={draft.help_text}
          maxLength={300}
          onChange={(e) => set("help_text", e.target.value)}
          className={CONTROL}
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <Field
          label="Javob turi"
          htmlFor={`${idPrefix}-type`}
          hint={TYPE_HINTS[draft.question_type]}
        >
          <select
            id={`${idPrefix}-type`}
            value={draft.question_type}
            onChange={(e) => {
              const type = e.target.value as SurveyQuestionType;
              // Changing the type brings that type's defaults with it — otherwise picking
              // "Recommendation slider" gives a 1–5 slider with no labels, which is the
              // wrong control wearing the right name.
              onChange({ ...draft, question_type: type, ...defaultsForType(type) });
            }}
            className={CONTROL}
          >
            {(Object.keys(TYPE_LABELS) as SurveyQuestionType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-center px-1 sm:mt-[26px] sm:h-[var(--ms-h-ctl)]">
          <CheckRow label="Majburiy" checked={draft.is_required} onChange={(on) => set("is_required", on)} />
        </div>
      </div>

      {/* ── Options, each with its own "opens a follow-up" tick ─────────────── */}
      {choice && (
        <Field
          label="Variantlar"
          hint="“Taklifim bor” kabi variantga “batafsil so'raydi” belgisini qo'ysangiz, uning ostida matn maydoni ochiladi."
        >
          <div className="flex flex-col gap-2">
            {draft.options.map((opt, i) => {
              const trimmed = opt.trim();
              return (
                <div key={i} data-option={i} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1 basis-[14rem]">
                    <input
                      value={opt}
                      onChange={(e) => setOption(i, e.target.value)}
                      placeholder={`${i + 1}-variant`}
                      aria-label={`${i + 1}-variant`}
                      className={CONTROL}
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <CheckRow
                      label="batafsil so'raydi"
                      checked={Boolean(trimmed) && draft.follow_up_options.includes(trimmed)}
                      disabled={!trimmed}
                      onChange={(on) => toggleTrigger(trimmed, on)}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="x"
                      disabled={draft.options.length <= 1}
                      onClick={() => removeOption(i)}
                      aria-label={`${i + 1}-variantni olib tashlash`}
                    />
                  </div>
                </div>
              );
            })}
            <div>
              <Button
                size="sm"
                variant="secondary"
                icon="plus"
                onClick={() => set("options", [...draft.options, ""])}
              >
                Variant qo&apos;shish
              </Button>
            </div>
          </div>
        </Field>
      )}

      {draft.question_type === "MULTI_CHOICE" && (
        <Field
          label="Ko'pi bilan nechtasini tanlash mumkin"
          htmlFor={`${idPrefix}-cap`}
          hint={
            draft.max_selections
              ? `Ko'pi bilan ${draft.max_selections} tasini belgilash mumkin. Cheklov bo'lmasligi uchun 0 qoldiring.`
              : "0 — istalgancha belgilash mumkin degani."
          }
        >
          <div className="max-w-[10rem]">
            <input
              id={`${idPrefix}-cap`}
              type="number"
              min={0}
              max={draft.options.filter((o) => o.trim()).length}
              value={draft.max_selections}
              onChange={(e) => set("max_selections", Number(e.target.value) || 0)}
              className={CONTROL}
            />
          </div>
        </Field>
      )}

      {/* ── The numeric range, and the slider's two written ends ────────────── */}
      {numeric && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Eng kichik son" htmlFor={`${idPrefix}-min`}>
            <input
              id={`${idPrefix}-min`}
              type="number"
              min={0}
              max={100}
              value={draft.scale_min}
              onChange={(e) => set("scale_min", Number(e.target.value))}
              className={CONTROL}
            />
          </Field>
          <Field label="Eng katta son" htmlFor={`${idPrefix}-max`}>
            <input
              id={`${idPrefix}-max`}
              type="number"
              min={1}
              max={100}
              value={draft.scale_max}
              onChange={(e) => set("scale_max", Number(e.target.value))}
              className={CONTROL}
            />
          </Field>
        </div>
      )}

      {draft.question_type === "RATING" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Past uchidagi yozuv"
            htmlFor={`${idPrefix}-low`}
            hint="Savol aslida nima haqida bo'lsa, shuni yozing."
          >
            <input
              id={`${idPrefix}-low`}
              value={draft.scale_low_label}
              maxLength={80}
              onChange={(e) => set("scale_low_label", e.target.value)}
              placeholder="Tavsiya qilmayman"
              className={CONTROL}
            />
          </Field>
          <Field label="Yuqori uchidagi yozuv" htmlFor={`${idPrefix}-high`}>
            <input
              id={`${idPrefix}-high`}
              value={draft.scale_high_label}
              maxLength={80}
              onChange={(e) => set("scale_high_label", e.target.value)}
              placeholder="Tavsiya qilaman"
              className={CONTROL}
            />
          </Field>
        </div>
      )}

      {/* ── The satisfactory bar ────────────────────────────────────────────── */}
      {numeric && (
        <Field
          label="Qoniqarli ball"
          htmlFor={`${idPrefix}-threshold`}
          hint={
            draft.follow_up_threshold == null
              ? "Hech qachon sabab so'ralmasligi uchun bo'sh qoldiring."
              : `${draft.follow_up_threshold} dan past har qanday javobda sababi so'raladi. ${draft.follow_up_threshold} va undan yuqorida so'ralmaydi.`
          }
        >
          <div className="max-w-[10rem]">
            <input
              id={`${idPrefix}-threshold`}
              type="number"
              min={draft.scale_min + 1}
              max={draft.scale_max}
              value={draft.follow_up_threshold ?? ""}
              onChange={(e) =>
                set("follow_up_threshold", e.target.value === "" ? null : Number(e.target.value))
              }
              placeholder="Masalan: 8"
              className={CONTROL}
            />
          </div>
        </Field>
      )}

      {/* ── What the follow-up box says and whether it is compulsory ────────── */}
      {hasTrigger && (
        <div className={cn(INSET, "flex flex-col gap-3 p-3.5")}>
          <p className="text-[14px] font-semibold text-ms-fg">Qo&apos;shimcha javob maydoni</p>
          <Field
            label="Bo'sh maydonda nima yozilgan bo'ladi"
            htmlFor={`${idPrefix}-placeholder`}
            hint="Talaba yozishni boshlashi bilan yo'qoladi."
          >
            <input
              id={`${idPrefix}-placeholder`}
              value={draft.follow_up_placeholder}
              maxLength={200}
              onChange={(e) => set("follow_up_placeholder", e.target.value)}
              placeholder="Nega bu ballni qo'ydingiz?"
              className={CONTROL}
            />
          </Field>
          <CheckRow
            label="To'ldirish majburiy"
            checked={draft.follow_up_required}
            onChange={(on) => set("follow_up_required", on)}
          />
          {draft.follow_up_required && (
            <p className="flex items-start gap-1.5 text-[13px] font-medium leading-[18px] text-ms-attention-fg">
              <Icon name="warn" size="sm" className="mt-px size-3.5" />
              <span>
                Yozishga hech narsa topa olmagan talaba bu yerdan faqat javobini o&apos;zgartirib o&apos;ta
                oladi. Izoh juda zarur bo&apos;lmasa, ixtiyoriy qoldiring.
              </span>
            </p>
          )}
        </div>
      )}

      {/* ── Show this only sometimes ────────────────────────────────────────── */}
      <ConditionEditor draft={draft} onChange={onChange} earlier={earlierQuestions} idPrefix={idPrefix} />

      {/* ── Picture ─────────────────────────────────────────────────────────── */}
      <Field label="Rasm" hint="Ixtiyoriy. Javob maydoni ustida ko'rinadi.">
        <div className="flex flex-col gap-2">
          {shownImage && (
            <div className="relative w-full max-w-sm overflow-hidden rounded-ms-ctl border border-ms-border bg-ms-surface">
              <Image
                src={shownImage}
                alt=""
                width={640}
                height={360}
                unoptimized
                className="h-auto w-full object-contain"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className={buttonClass({ variant: "secondary", size: "sm", className: "cursor-pointer" })}>
              <Icon name="image" size="sm" />
              {shownImage ? "Rasmni almashtirish" : "Rasm qo'shish"}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => onImageChange(e.target.files?.[0] ?? null)}
              />
            </label>
            {image && (
              <Button size="sm" variant="ghost" icon="trash" onClick={() => onImageChange(null)}>
                Ortga qaytarish
              </Button>
            )}
          </div>
        </div>
      </Field>
    </div>
  );
}

/**
 * "Show this question only if…" — the branch the school asked for.
 *
 * The follow-up box above is the one-question version of this and can only ever ask for
 * prose on the UNSATISFACTORY side. This is the other half: a whole question, with its own
 * type and options, shown only when an earlier answer went a particular way. Asking "what
 * makes you recommend us? [teaching] [community] [exams]" of somebody who scored 5 is what
 * it exists to stop.
 */
/**
 * "When should students see this question?" — in sentences, not operators.
 *
 * The first version of this was three dropdowns reading `[3. test] [picked any of] [☐☐☐]`.
 * Every word in it was the schema's word rather than the school's, and the person using it
 * runs a learning centre. It is now a list of plain choices, each of which says what it does,
 * with one detail row and a sentence at the bottom restating the finished rule in English.
 *
 * The five modes map onto the same operators as before — nothing changed underneath.
 */

type ConditionMode = "ALWAYS" | "HIGH" | "LOW" | "PICKED" | "NOT_PICKED" | "ANSWERED";

const MODES: { value: ConditionMode; label: string; hint: string }[] = [
  { value: "ALWAYS", label: "Hamma ko'radi", hint: "Odatdagi holat." },
  {
    value: "HIGH",
    label: "Faqat YUQORI ball qo'ygan talabalar",
    hint: "Masalan: mamnun talabalardan nima yoqqanini so'rash.",
  },
  {
    value: "LOW",
    label: "Faqat PAST ball qo'ygan talabalar",
    hint: "Masalan: norozi talabalardan nima noto'g'ri bo'lganini so'rash.",
  },
  {
    value: "PICKED",
    label: "Faqat ma'lum javoblarni tanlagan talabalar",
    hint: "Masalan: faqat “Taklifim bor” ni belgilaganlar.",
  },
  {
    value: "NOT_PICKED",
    label: "Faqat ma'lum javoblarni TANLAMAGAN talabalar",
    hint: "Yuqoridagining teskarisi.",
  },
  {
    value: "ANSWERED",
    label: "Faqat oldingi savolga javob bergan talabalar",
    hint: "Nima deganidan qat'i nazar, biror narsa desa bo'ldi.",
  },
];

const MODE_OF: Record<string, ConditionMode> = {
  AT_LEAST: "HIGH",
  BELOW: "LOW",
  ANY_OF: "PICKED",
  NONE_OF: "NOT_PICKED",
  ANSWERED: "ANSWERED",
};
const OPERATOR_OF: Record<ConditionMode, SurveyConditionOperator | ""> = {
  ALWAYS: "",
  HIGH: "AT_LEAST",
  LOW: "BELOW",
  PICKED: "ANY_OF",
  NOT_PICKED: "NONE_OF",
  ANSWERED: "ANSWERED",
};

/** Which earlier questions a given mode can actually read. */
function sourcesFor(mode: ConditionMode, earlier: SurveyQuestion[]): SurveyQuestion[] {
  if (mode === "HIGH" || mode === "LOW") return earlier.filter((q) => isNumericType(q.question_type));
  if (mode === "PICKED" || mode === "NOT_PICKED") {
    return earlier.filter((q) => isChoiceType(q.question_type));
  }
  return earlier;
}

function ConditionEditor({
  draft,
  onChange,
  earlier,
  idPrefix,
}: {
  draft: QuestionDraft;
  onChange: (next: QuestionDraft) => void;
  earlier: SurveyQuestion[];
  idPrefix: string;
}) {
  const source = earlier.find((q) => q.id === draft.condition_question) ?? null;
  const mode: ConditionMode =
    draft.condition_question && draft.condition_operator
      ? MODE_OF[draft.condition_operator] ?? "ALWAYS"
      : "ALWAYS";
  const candidates = sourcesFor(mode, earlier);

  // Two options with the same TEXT are the same answer as far as the survey is concerned —
  // the stored answer IS the text. Showing them as separate boxes is what made ticking one
  // appear to tick all three. Collapse them, and say so, rather than drawing a control that
  // cannot mean what it looks like.
  const rawOptions = source?.options ?? [];
  const options = Array.from(new Set(rawOptions.map((o) => String(o))));
  const hasDuplicateOptions = options.length !== rawOptions.length;

  function setMode(next: ConditionMode) {
    if (next === "ALWAYS") {
      onChange({ ...draft, condition_question: null, condition_operator: "", condition_value: null });
      return;
    }
    // Keep the current source only if the new mode can actually read it; otherwise take the
    // first one that fits, so the author never lands on a rule that can never be true.
    const fits = sourcesFor(next, earlier);
    const keep = fits.find((q) => q.id === draft.condition_question) ?? fits[0] ?? null;
    onChange({
      ...draft,
      condition_operator: OPERATOR_OF[next],
      condition_question: keep?.id ?? null,
      condition_value: defaultValueFor(next, keep),
    });
  }

  function defaultValueFor(next: ConditionMode, q: SurveyQuestion | null | undefined) {
    if (!q) return null;
    if (next === "HIGH" || next === "LOW") {
      // Prefilled from the satisfactory score the author already set on that question —
      // the number they mean nine times out of ten.
      return q.follow_up_threshold ?? Math.ceil((q.scale_min + q.scale_max) / 2);
    }
    if (next === "PICKED" || next === "NOT_PICKED") return [];
    return null;
  }

  /** The finished rule, in one English sentence. */
  function preview(): string | null {
    if (mode === "ALWAYS" || !source) return null;
    const q = `“${source.prompt.slice(0, 40)}”`;
    const picked = Array.isArray(draft.condition_value) ? draft.condition_value : [];
    switch (mode) {
      case "HIGH":
        return `Faqat ${q} savoliga ${draft.condition_value} yoki undan yuqori ball qo'ygan talabalarga ko'rsatiladi.`;
      case "LOW":
        return `Faqat ${q} savoliga ${draft.condition_value} dan past ball qo'ygan talabalarga ko'rsatiladi.`;
      case "PICKED":
        return picked.length
          ? `Faqat ${q} savolida ${picked.map((p) => `“${p}”`).join(" yoki ")} javobini tanlagan talabalarga ko'rsatiladi.`
          : `${q} savolidagi qaysi javoblar uni ko'rsatishini tanlang.`;
      case "NOT_PICKED":
        return picked.length
          ? `Faqat ${q} savolida ${picked.map((p) => `“${p}”`).join(" yoki ")} javobini TANLAMAGAN talabalarga ko'rsatiladi.`
          : `${q} savolidagi qaysi javoblar uni yashirishini tanlang.`;
      case "ANSWERED":
        return `Faqat ${q} savoliga javob bergan talabalarga ko'rsatiladi.`;
      default:
        return null;
    }
  }

  if (earlier.length === 0) {
    return (
      <Field
        label="Qachon ko'rsatiladi"
        hint="Birinchi savol har doim ko'rsatiladi — qoida faqat o'zidan yuqoridagi savolga qaray oladi."
      >
        <p className="text-[14px] text-ms-fg-3">Bu savoldan yuqorida hali bog&apos;lanadigan savol yo&apos;q.</p>
      </Field>
    );
  }

  return (
    <Field label="Talabalar bu savolni qachon ko'rsin?">
      <div className={cn(INSET, "flex flex-col gap-3 p-3.5")}>
        <div className="flex flex-col gap-1.5">
          {MODES.map((m) => {
            const usable = m.value === "ALWAYS" || sourcesFor(m.value, earlier).length > 0;
            return (
              <label
                key={m.value}
                className={cn(
                  "ms-transition flex items-start gap-2.5 rounded-ms-ctl border px-3 py-2",
                  mode === m.value ? "border-ms-primary bg-ms-primary-soft" : "border-ms-border-input bg-ms-card hover:bg-ms-surface",
                  usable ? "cursor-pointer" : "cursor-not-allowed opacity-50",
                )}
              >
                <input
                  type="radio"
                  name={`${idPrefix}-cond-mode`}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--ms-primary)]"
                  checked={mode === m.value}
                  disabled={!usable}
                  onChange={() => setMode(m.value)}
                />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium leading-5 text-ms-fg">{m.label}</span>
                  <span className="block text-[13px] leading-[18px] text-ms-fg-3">
                    {usable
                      ? m.hint
                      : m.value === "HIGH" || m.value === "LOW"
                        ? "Bu savoldan yuqorida shkala yoki slayder savoli yo'q."
                        : "Bu savoldan yuqorida tanlov savoli yo'q."}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        {mode !== "ALWAYS" && (
          <div className="flex flex-col gap-3 border-t border-ms-line pt-3">
            <Field label="Qaysi savolga bergan javobiga qarab" htmlFor={`${idPrefix}-cond-q`}>
              <select
                id={`${idPrefix}-cond-q`}
                value={draft.condition_question == null ? "" : String(draft.condition_question)}
                onChange={(e) => {
                  const next = earlier.find((q) => String(q.id) === e.target.value) ?? null;
                  onChange({
                    ...draft,
                    condition_question: next?.id ?? null,
                    condition_value: defaultValueFor(mode, next),
                  });
                }}
                className={CONTROL}
              >
                {candidates.map((q) => (
                  <option key={q.id} value={String(q.id)}>
                    {earlier.indexOf(q) + 1}. {q.prompt.slice(0, 48)}
                  </option>
                ))}
              </select>
            </Field>

            {(mode === "HIGH" || mode === "LOW") && source && (
              <Field
                label={mode === "HIGH" ? "Yuqori ball —" : "Past ball —"}
                htmlFor={`${idPrefix}-cond-n`}
                hint={
                  mode === "HIGH"
                    ? `${draft.condition_value} yoki undan yuqori (${source.scale_max} dan).`
                    : `${draft.condition_value} dan past (${source.scale_max} dan).`
                }
              >
                <div className="max-w-[10rem]">
                  <input
                    id={`${idPrefix}-cond-n`}
                    type="number"
                    min={source.scale_min}
                    max={source.scale_max}
                    value={typeof draft.condition_value === "number" ? draft.condition_value : ""}
                    onChange={(e) =>
                      onChange({
                        ...draft,
                        condition_value: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className={CONTROL}
                  />
                </div>
              </Field>
            )}

            {(mode === "PICKED" || mode === "NOT_PICKED") && source && (
              <Field label={mode === "PICKED" ? "Qaysi javoblar" : "Qaysi javoblar chiqarib tashlansin"}>
                <div className="flex flex-col">
                  {hasDuplicateOptions && (
                    <p className="mb-1 flex items-start gap-1.5 text-[13px] font-medium leading-[18px] text-ms-attention-fg">
                      <Icon name="warn" size="sm" className="mt-px size-3.5" />
                      <span>
                        “{source.prompt.slice(0, 30)}” savolida bir xil nomli bir nechta variant bor,
                        shuning uchun qoida ularni ajrata olmaydi. O&apos;sha savolda ularning nomini
                        o&apos;zgartiring.
                      </span>
                    </p>
                  )}
                  {options.map((opt, i) => {
                    const chosen = Array.isArray(draft.condition_value)
                      ? draft.condition_value.map(String)
                      : [];
                    return (
                      <CheckRow
                        // Keyed by INDEX, not by text — two options with the same name gave
                        // React duplicate keys and made every one of them render as ticked
                        // the moment any single one was.
                        key={`${opt}-${i}`}
                        label={opt}
                        checked={chosen.includes(opt)}
                        onChange={(on) =>
                          onChange({
                            ...draft,
                            condition_value: on
                              ? [...chosen, opt]
                              : chosen.filter((c) => c !== opt),
                          })
                        }
                      />
                    );
                  })}
                </div>
              </Field>
            )}

            {/* The finished rule, restated in English. The single biggest thing that makes
                this readable without knowing what any of the controls are called. */}
            {preview() && (
              <p className="flex items-start gap-2 rounded-ms-ctl border border-ms-border bg-ms-card px-3 py-2 text-[14px] font-medium leading-5 text-ms-fg">
                <Icon name="filter" size="sm" className="mt-0.5 text-ms-primary-text" />
                <span>{preview()}</span>
              </p>
            )}
            <p className="text-[13px] leading-[18px] text-ms-fg-3">
              Mos kelmagan talabalar bu savolni hech qachon ko&apos;rmaydi, unga yozgan narsalari esa
              o&apos;chirib tashlanadi.
            </p>
          </div>
        )}
      </div>
    </Field>
  );
}

/** The reasons this draft cannot be saved, rendered where the author is looking. */
export function DraftProblems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  return (
    <Notice tone="warning" title={problems[0]}>
      {problems.length > 1 ? problems.slice(1).join(" ") : undefined}
    </Notice>
  );
}

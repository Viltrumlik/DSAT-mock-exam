"use client";

import { useId, useState } from "react";
import { X } from "lucide-react";

import { Button, Checkbox, Field, Input, SegmentedControl } from "../consoleKit";
import { cn } from "@/lib/cn";
import { money, plural } from "../format";
import { CAPTION_TEXT, LoadError, TEXT_BUTTON } from "../panelKit";
import type { AudienceBody, AudienceFilter, AudienceKind, AudienceOption, AudienceStudent } from "../smsApi";
import { STUDENT_SEARCH_MIN, useAudienceClassrooms, useAudienceOptions, useAudienceStudents } from "../smsHooks";
import type { AudienceValue } from "./useComposerDraft";

/** The server's caps: `campaigns.LIMIT` and `campaigns.MAX_GROUPS`. */
export const CAMPAIGN_LIMIT = 300;
export const MAX_GROUPS = 50;

const KIND_LABEL: Record<AudienceKind, string> = {
  student: "Talabalar",
  group: "Guruhlar",
  filter: "Filtr",
  debtors: "Qarzdorlar",
};

/** What the server is asked about; null until the audience is whole. */
export function audienceBody(value: AudienceValue): AudienceBody | null {
  const { audience, ids, filter, excluded } = value;
  const base: AudienceBody = { audience, audience_ids: [], excluded_user_ids: excluded };
  if (audience === "debtors") return base;
  if (audience === "filter") {
    return Object.values(filter).some((values) => values.length > 0) ? { ...base, audience_filter: filter } : null;
  }
  return ids.length > 0 ? { ...base, audience_ids: ids } : null;
}

function Chip({ active, label, count, onClick }: { active: boolean; label: string; count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-md border px-2 py-1 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ms-ring",
        active ? "border-ms-primary bg-ms-primary-soft font-medium text-ms-fg" : "border-ms-border text-ms-fg-3 hover:bg-ms-surface-2",
      )}
    >
      {label} <span className="tabular-nums opacity-70">{count}</span>
    </button>
  );
}

function StudentPicker({
  value,
  onChange,
  names,
}: {
  value: AudienceValue;
  onChange: (next: AudienceValue) => void;
  names?: Record<number, string>;
}) {
  const uid = useId();
  const [search, setSearch] = useState("");
  const [learned, setLearned] = useState<Record<number, string>>({});
  const students = useAudienceStudents(search);
  const hits = (students.data ?? []).filter((s) => !value.ids.includes(s.id));
  const nameOf = (id: number) => learned[id] ?? names?.[id] ?? `Talaba #${id}`;
  const full = value.ids.length >= CAMPAIGN_LIMIT;

  const add = (s: AudienceStudent) => {
    if (full) return;
    setLearned({ ...learned, [s.id]: s.name });
    onChange({ ...value, ids: [...value.ids, s.id] });
  };

  return (
    <div className="space-y-3">
      <Field
        label="Talabani topish"
        htmlFor={`${uid}-search`}
        hint={`Ism, login yoki lc-up'dagi ism — kamida ${STUDENT_SEARCH_MIN} ta harf. Ko'pi bilan ${CAMPAIGN_LIMIT} ta.`}
      >
        <Input id={`${uid}-search`} inputSize="sm" value={search} onChange={(e) => setSearch(e.target.value)} />
      </Field>
      {hits.length > 0 ? (
        <ul className="divide-y divide-ms-line border border-ms-border text-[13px]">
          {hits.map((s) => (
            <li key={s.id} className="flex items-center gap-2 px-3 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ms-fg">{s.name}</p>
                <p className="truncate text-[12px] text-ms-fg-3">
                  {[s.lcup_name, s.phone || "telefon yo'q", s.balance !== null ? money(s.balance) : ""].filter(Boolean).join(" · ")}
                </p>
              </div>
              <Button size="sm" variant="secondary" aria-label={`Qo'shish: ${s.name}`} disabled={full} onClick={() => add(s)}>
                {"Qo'shish"}
              </Button>
            </li>
          ))}
        </ul>
      ) : search.trim().length >= STUDENT_SEARCH_MIN && students.data && !students.isFetching ? (
        <p className="text-[13px] text-ms-fg-3">Mos bog&apos;langan talaba topilmadi.</p>
      ) : null}
      {value.ids.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {value.ids.map((id) => (
            <li key={id} className="inline-flex items-center gap-1 rounded-md border border-ms-border bg-ms-surface-2 px-2 py-0.5 text-[13px]">
              {nameOf(id)}
              <button
                type="button"
                aria-label={`Olib tashlash: ${nameOf(id)}`}
                onClick={() => onChange({ ...value, ids: value.ids.filter((x) => x !== id) })}
                className="rounded-sm text-ms-fg-3 hover:text-ms-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ms-ring"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function GroupPicker({ value, onChange }: { value: AudienceValue; onChange: (next: AudienceValue) => void }) {
  const uid = useId();
  const classrooms = useAudienceClassrooms();
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const rows = classrooms.data ?? [];
  const shown = term ? rows.filter((c) => c.name.toLowerCase().includes(term)) : rows;
  const full = value.ids.length >= MAX_GROUPS;

  const toggle = (id: number) =>
    onChange({ ...value, ids: value.ids.includes(id) ? value.ids.filter((x) => x !== id) : [...value.ids, id] });
  const selectShown = () => {
    const more = shown.map((c) => c.id).filter((id) => !value.ids.includes(id));
    onChange({ ...value, ids: [...value.ids, ...more].slice(0, MAX_GROUPS) });
  };

  if (classrooms.isError) return <LoadError what="guruhlar ro'yxati" onRetry={() => void classrooms.refetch()} />;

  return (
    <div className="space-y-2">
      <Field label="Guruhni topish" htmlFor={`${uid}-search`} hint="Ularning faol talabalari; ikkita guruhdagi talabaga bitta SMS boradi.">
        <Input id={`${uid}-search`} inputSize="sm" value={search} onChange={(e) => setSearch(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={TEXT_BUTTON} disabled={full} onClick={selectShown}>
          Ko&apos;rinayotganlarning barchasini tanlash
        </button>
        <button type="button" className={TEXT_BUTTON} disabled={value.ids.length === 0} onClick={() => onChange({ ...value, ids: [] })}>
          Tozalash
        </button>
        <span className="text-[12px] text-ms-fg-3">
          {plural(value.ids.length, "guruh")} tanlandi{full ? ` · Ko'pi bilan ${MAX_GROUPS} ta guruh` : ""}
        </span>
      </div>
      <ul className="max-h-64 divide-y divide-ms-line overflow-y-auto border border-ms-border text-[13px]">
        {shown.map((c) => {
          const checked = value.ids.includes(c.id);
          return (
            <li key={c.id} className="px-3 py-1.5">
              <Checkbox
                id={`${uid}-class-${c.id}`}
                checked={checked}
                disabled={full && !checked}
                onChange={() => toggle(c.id)}
                label={`${c.name} · ${plural(c.students, "talaba")}, ${c.with_phone} tasida telefon bor`}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FilterPicker({ value, onChange }: { value: AudienceValue; onChange: (next: AudienceValue) => void }) {
  const options = useAudienceOptions();
  if (options.isError) return <LoadError what="filtr variantlari" onRetry={() => void options.refetch()} />;

  const toggle = (key: keyof AudienceFilter, option: string | number) => {
    const chosen = value.filter[key] as (string | number)[];
    const next = chosen.includes(option) ? chosen.filter((x) => x !== option) : [...chosen, option];
    onChange({ ...value, filter: { ...value.filter, [key]: next } });
  };
  const row = (key: keyof AudienceFilter, caption: string, rows: AudienceOption<string | number>[] | undefined) =>
    rows && rows.length > 0 ? (
      <div key={key}>
        <p className={`${CAPTION_TEXT} mb-1`}>{caption}</p>
        <div className="flex flex-wrap gap-1.5">
          {rows.map((o) => (
            <Chip
              key={String(o.value)}
              active={(value.filter[key] as (string | number)[]).includes(o.value)}
              label={o.label}
              count={o.classes}
              onClick={() => toggle(key, o.value)}
            />
          ))}
        </div>
      </div>
    ) : null;

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ms-fg-3">
        Mos keladigan faol guruhlardagi talabalar. Har bir variantdagi son — u nechta guruhda borligi.
      </p>
      {row("subjects", "Fan", options.data?.subjects)}
      {row("levels", "Daraja", options.data?.levels)}
      {row("branches", "Filial", options.data?.branches)}
      {row("days", "Dars kunlari", options.data?.days)}
    </div>
  );
}

/** Who gets it: some students, some classes, a subject/level/branch slice, or every debtor. */
export function AudienceStep({
  value,
  onChange,
  allowed,
  names,
}: {
  value: AudienceValue;
  onChange: (next: AudienceValue) => void;
  allowed: AudienceKind[];
  /** Names the composer already knows, for students it was handed by id. */
  names?: Record<number, string>;
}) {
  return (
    <div className="space-y-3">
      <SegmentedControl<AudienceKind>
        ariaLabel="Kimga yuboriladi"
        size="sm"
        value={value.audience}
        // Another kind starts over: its ids mean something else, and nobody stays taken out unseen.
        onChange={(audience) => onChange({ ...value, audience, ids: [], excluded: [] })}
        options={allowed.map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))}
      />
      {value.audience === "student" ? <StudentPicker value={value} onChange={onChange} names={names} /> : null}
      {value.audience === "group" ? <GroupPicker value={value} onChange={onChange} /> : null}
      {value.audience === "filter" ? <FilterPicker value={value} onChange={onChange} /> : null}
      {value.audience === "debtors" ? (
        <p className="text-[13px] text-ms-fg-3">
          lc-up bilan bog&apos;langan va qarzi bor har bir talaba, muzlatilganlari ham — yuborilayotganda aniqlanadi.
        </p>
      ) : null}
    </div>
  );
}

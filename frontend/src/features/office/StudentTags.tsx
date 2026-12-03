"use client";

import { useState } from "react";
import { Tags } from "lucide-react";
import { FormDialog } from "@/features/finance/salaries/moliyaKit";
import { IconAction } from "@/features/ops/detail/IconAction";
import { P } from "@/features/ops/permissions";
import { CheckRow } from "@/features/ops/settings/settingsParts";
import { useCan } from "@/features/ops/useCan";
import { TagChip } from "./TagChip";
import { officeApi, useOfficeOptions, useOfficeWrite, useStudentTags, type TagCell } from "./officeApi";

/**
 * The student card's "Teglar" (Sozlamalar › Teglar): the student's tags as chips, and — with `edit_people` — the tag
 * icon that opens the list of live tags to tick. A tag archived since it was put on stays until it is taken off.
 */
export function StudentTags({ studentId }: { studentId: number }) {
  const query = useStudentTags(studentId);
  const can = useCan();
  const edit = can(P.editPeople);
  const [open, setOpen] = useState(false);
  const tags = query.data?.tags ?? [];

  if (query.isError) return <span className="text-ms-fg-3">Teglar yuklanmadi</span>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {query.isLoading ? <span className="text-ms-fg-3">…</span> : null}
      {!query.isLoading && tags.length === 0 ? <span className="text-ms-fg-3">Teg yo&apos;q</span> : null}
      {tags.map((t) => (
        <TagChip key={t.id} tag={t} />
      ))}
      {edit && !query.isLoading ? <IconAction icon={Tags} label="Teglarni o'zgartirish" onClick={() => setOpen(true)} className="size-7" /> : null}
      {open ? <TagPicker studentId={studentId} current={tags} onClose={() => setOpen(false)} /> : null}
    </span>
  );
}

function TagPicker({ studentId, current, onClose }: { studentId: number; current: TagCell[]; onClose: () => void }) {
  const options = useOfficeOptions();
  const save = useOfficeWrite((ids: number[]) => officeApi.setStudentTags(studentId, ids));
  const [picked, setPicked] = useState<Set<number>>(() => new Set(current.map((t) => t.id)));
  // The live tags, then any archived one still on the student (it can be taken off, not put on again).
  const live = options.data?.tags ?? [];
  const kept = current.filter((t) => !live.some((l) => l.id === t.id));
  const all = [...live, ...kept];

  const flip = (id: number, on: boolean) =>
    setPicked((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <FormDialog
      open
      title="Teglar"
      onClose={onClose}
      canSubmit={!options.isLoading}
      busy={save.isPending}
      error={save.error}
      submitLabel="Saqlash"
      onSubmit={() => save.mutate([...picked], { onSuccess: onClose })}
    >
      {options.isLoading ? <p className="text-ms-fg-3">Yuklanmoqda…</p> : null}
      {options.isError ? <p role="alert" className="text-ms-critical-fg">Teglar ro&apos;yxati yuklanmadi.</p> : null}
      {!options.isLoading && all.length === 0 ? (
        <p className="text-ms-fg-2">Hali teg yo&apos;q. Teglar Sozlamalar › Teglar sahifasida qo&apos;shiladi.</p>
      ) : null}
      <div className="flex flex-col gap-2.5">
        {all.map((t) => (
          <CheckRow key={t.id} checked={picked.has(t.id)} onChange={(on) => flip(t.id, on)}>
            <TagChip tag={t} />
            {t.archived ? <span className="ml-2 text-[13px] text-ms-fg-3">arxivlangan</span> : null}
          </CheckRow>
        ))}
      </div>
    </FormDialog>
  );
}

"use client";

import { useId, useState, type FormEvent } from "react";
import { PenLine, Phone, PhoneCall, PhoneOff } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, Dialog, Field, Segmented, TextArea } from "@/features/console/ui";
import { Refusal } from "@/features/finance/salaries/moliyaKit";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { useSetFollowUp, type FollowUp, type FollowUpReport } from "./api/students";

/**
 * lc-up's GAPLASHILDIMI cell (reports r08, r09, r25, r07's BOG'LANILMAGAN): "Bog'lanilmagan" in grey until somebody
 * calls; then "Ko'tardi" in green with the note under it, or "Ko'tarmadi" in red. A click opens a small dialog: the
 * answer, a note, and "Belgini olib tashlash" for a mark already there. Writing needs `view_people` and
 * `edit_people`; without them the cell only shows.
 *
 * `variant="reason"` is the Guruhdan chiqish report's SABAB: the same mark, its note the reason a student left.
 */

const NOTE_MAX = 500;

type Answer = "yes" | "no";

export function FollowUpCell({
  student,
  report,
  month,
  mark,
  variant = "call",
  reason,
}: {
  student: { id: number | null; name: string };
  report: FollowUpReport;
  /** "YYYY-MM": the report's month, which the mark belongs to. */
  month: string;
  mark: FollowUp | undefined;
  variant?: "call" | "reason";
  /** For `variant="reason"`: what the row says when nothing was written (a move, or "Sabab belgilanmagan"). */
  reason?: string;
}) {
  const can = useCan();
  const [open, setOpen] = useState(false);
  const writable = student.id !== null && can(P.viewPeople) && can(P.editPeople);

  let face;
  if (variant === "reason") {
    const text = mark?.note || reason || "Sabab belgilanmagan";
    face = (
      <span className={cn("inline-flex items-center gap-1.5", mark?.note ? "text-ms-positive-fg" : "text-ms-fg-2")}>
        <span className="line-clamp-2 max-w-[14rem] whitespace-normal text-left">{text}</span>
        {writable ? <PenLine aria-hidden size={14} className="shrink-0 text-ms-fg-3" /> : null}
      </span>
    );
  } else if (!mark) {
    face = (
      <span className="inline-flex h-7 items-center gap-1.5 rounded-ms-badge border border-ms-border bg-ms-surface px-2.5 text-[13px] text-ms-fg-2">
        <Phone aria-hidden size={14} />
        Bog&apos;lanilmagan
      </span>
    );
  } else {
    face = (
      <span className="inline-flex flex-col items-center gap-0.5">
        <span
          data-followup={mark.talked ? "talked" : "no-answer"}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-ms-badge border px-2.5 text-[13px] font-medium",
            mark.talked
              ? "border-ms-positive-line bg-ms-positive-soft text-ms-positive-fg"
              : "border-ms-critical-line bg-ms-critical-soft text-ms-critical-fg",
          )}
        >
          {mark.talked ? <PhoneCall aria-hidden size={14} /> : <PhoneOff aria-hidden size={14} />}
          {mark.talked ? "Ko'tardi" : "Ko'tarmadi"}
        </span>
        {mark.note ? (
          <span title={mark.note} className="max-w-[12rem] truncate text-[12px] italic text-ms-fg-3">
            {mark.note}
          </span>
        ) : null}
      </span>
    );
  }

  const label = variant === "reason" ? `Sabab: ${student.name}` : `Gaplashildimi: ${student.name}`;
  return (
    <>
      {writable ? (
        <button
          type="button"
          aria-label={label}
          onClick={() => setOpen(true)}
          className="rounded-ms-badge focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ms-ring"
        >
          {face}
        </button>
      ) : (
        <span aria-label={label} title={mark ? `${mark.by}${mark.note ? ` — ${mark.note}` : ""}` : undefined}>
          {face}
        </span>
      )}
      {open && student.id !== null ? (
        <FollowUpDialog
          student={{ id: student.id, name: student.name }}
          report={report}
          month={month}
          mark={mark}
          variant={variant}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function FollowUpDialog({
  student,
  report,
  month,
  mark,
  variant,
  onClose,
}: {
  student: { id: number; name: string };
  report: FollowUpReport;
  month: string;
  mark: FollowUp | undefined;
  variant: "call" | "reason";
  onClose: () => void;
}) {
  const save = useSetFollowUp();
  const titleId = useId();
  const [answer, setAnswer] = useState<Answer>(mark && !mark.talked ? "no" : "yes");
  const [note, setNote] = useState(mark?.note ?? "");
  const reasonOnly = variant === "reason";
  const canSubmit = reasonOnly ? note.trim().length > 0 : true;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit || save.isPending) return;
    save.mutate({ student: student.id, report, month, talked: reasonOnly ? true : answer === "yes", note: note.trim() }, { onSuccess: onClose });
  };
  const remove = () => save.mutate({ student: student.id, report, month, talked: true, note: "", remove: true }, { onSuccess: onClose });

  return (
    <Dialog open onClose={onClose} labelledBy={titleId} width={460} locked={save.isPending}>
      <form onSubmit={submit} aria-labelledby={titleId} className="flex min-h-0 flex-col">
        <div className="flex flex-col gap-4 overflow-y-auto px-[22px] pb-2 pt-[22px]">
          <h2 id={titleId} className="text-[20px] font-bold leading-7 text-ms-fg">
            {reasonOnly ? "Chiqish sababi" : "Gaplashildimi"}: {student.name}
          </h2>
          {reasonOnly ? null : (
            <Segmented<Answer>
              label="Qo'ng'iroq natijasi"
              value={answer}
              onChange={setAnswer}
              options={[
                { value: "yes", label: "Ko'tardi" },
                { value: "no", label: "Ko'tarmadi" },
              ]}
            />
          )}
          <Field label={reasonOnly ? "Sabab" : "Izoh"} optional={!reasonOnly} counter={`${note.length} / ${NOTE_MAX}`}>
            <TextArea data-autofocus rows={3} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {mark?.by ? (
            <p className="text-[13px] text-ms-fg-3">
              Oxirgi belgi: {mark.by}
            </p>
          ) : null}
          <Refusal error={save.error} />
        </div>
        <div className="mt-3 flex items-center gap-2 border-t border-ms-border bg-ms-surface px-5 py-3.5">
          {mark ? (
            <Button variant="ghost" onClick={remove} disabled={save.isPending} className="text-ms-critical-fg">
              Belgini olib tashlash
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            Bekor qilish
          </Button>
          <Button type="submit" variant="primary" disabled={!canSubmit} state={save.isPending ? "busy" : "idle"} busyLabel="Saqlanmoqda…">
            Saqlash
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

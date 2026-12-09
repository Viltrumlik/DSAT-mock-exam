"use client";

import { useState } from "react";
import { Flag, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatApiErrorForToast } from "@/lib/apiError";
import { Button, ConfirmDialog, EmptyRow, Field, TextArea } from "@/features/console/ui";
import { IconAction } from "@/features/ops/detail/IconAction";
import { formatDateTime } from "@/features/ops/people/format";
import { LIST_TABLE, LoadError, Loading, TD, TD_R, TH, TH_R, TR } from "@/features/finance/FinancePanels";
import { CARD, ListHead, Refusal } from "@/features/finance/income/listParts";
import { FormDialog } from "@/features/finance/salaries/moliyaKit";
import { officeApi, useNotes, useOfficeWrite, type NoteOwner, type NoteRow } from "./officeApi";

/** As long as the server takes (office.views_notes.MAX_TEXT). */
export const NOTE_MAX = 500;

/**
 * lc-up's "Eslatma" tab on a student and "Izoh" tab on a group (owner 2026-12-04: "eslatmalar kerak"): a box to write
 * a note in, then the notes, newest first — IZOH, HODIM, VAQT and lc-up's O'CHIRISH. A note is never edited; its
 * author or the owner can take it off (it is hidden, the row stays). Whoever opens the page can write one.
 */
export function NotesPanel({ owner, title }: { owner: NoteOwner; title: string }) {
  const query = useNotes(owner);
  const rows = query.data?.rows ?? [];
  const [removing, setRemoving] = useState<NoteRow | null>(null);

  return (
    <section aria-label={title} className={CARD}>
      <ListHead title={title} count={query.data ? rows.length : null} />
      <NoteForm owner={owner} />
      {query.isLoading ? (
        <Loading />
      ) : query.isError ? (
        <LoadError what="Xatolik yuz berdi: eslatmalar yuklanmadi." error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div className="overflow-x-auto">
          <table className={LIST_TABLE}>
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(TH_R, "w-12")}>T/R</th>
                <th scope="col" className={TH}>Izoh</th>
                <th scope="col" className={TH}>Hodim</th>
                <th scope="col" className={TH}>Vaqt</th>
                <th scope="col" className={cn(TH_R, "w-0")}>O&apos;chirish</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? <EmptyRow colSpan={5} /> : null}
              {rows.map((row, i) => (
                <tr key={row.id} className={TR}>
                  <td className={cn(TD_R, "align-top text-ms-fg-3")}>{i + 1}</td>
                  <td className={cn(TD, "min-w-[16rem] whitespace-pre-wrap break-words align-top")}>{row.text}</td>
                  <td className={cn(TD, "align-top text-ms-fg-2")}>{row.author || "—"}</td>
                  <td className={cn(TD, "align-top tabular-nums text-ms-fg-2")}>{formatDateTime(row.created_at)}</td>
                  <td className={cn(TD_R, "align-top")}>
                    {row.can_delete ? (
                      <IconAction icon={Trash2} label={`O'chirish: ${row.text.slice(0, 40)}`} onClick={() => setRemoving(row)} />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <RemoveNote note={removing} onClose={() => setRemoving(null)} />
    </section>
  );
}

/** The write box above the list: the text, how much is used, and Qo'shish. It empties once the note is saved. */
function NoteForm({ owner }: { owner: NoteOwner }) {
  const [text, setText] = useState("");
  const add = useOfficeWrite((value: string) => officeApi.addNote(owner, value));
  const ready = text.trim().length > 0 && !add.isPending;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) add.mutate(text.trim(), { onSuccess: () => setText("") });
      }}
    >
      <Field label="Yangi eslatma" help={`${text.length}/${NOTE_MAX}`}>
        <TextArea rows={2} maxLength={NOTE_MAX} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Refusal error={add.error} />
      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="sm" disabled={!ready} state={add.isPending ? "busy" : "idle"} busyLabel="Saqlanmoqda…">
          Qo&apos;shish
        </Button>
      </div>
    </form>
  );
}

function RemoveNote({ note, onClose }: { note: NoteRow | null; onClose: () => void }) {
  const remove = useOfficeWrite((id: number) => officeApi.removeNote(id));
  return (
    <ConfirmDialog
      open={note !== null}
      onClose={onClose}
      title="Eslatmani o'chirasizmi?"
      icon="trash"
      tone="critical"
      confirmLabel="O'chirish"
      onConfirm={async () => {
        if (!note) return;
        try {
          await remove.mutateAsync(note.id);
        } catch (e) {
          throw new Error(formatApiErrorForToast(e));
        }
      }}
    >
      <p className="whitespace-pre-wrap break-words text-[14px] text-ms-fg-2">{note?.text}</p>
    </ConfirmDialog>
  );
}

/**
 * lc-up's ESLATMA card under the student's card: the latest note with who wrote it and when, and the flag that adds
 * one. The rest are on the Eslatma tab (`onOpenAll`).
 */
export function NoteCard({ studentId, onOpenAll }: { studentId: number; onOpenAll?: () => void }) {
  const owner = { student: studentId };
  const query = useNotes(owner);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const add = useOfficeWrite((value: string) => officeApi.addNote(owner, value));
  const rows = query.data?.rows ?? [];
  const latest = rows[0];

  return (
    <section aria-label="Eslatma" className="flex min-w-0 flex-col gap-3 rounded-ms-card border border-ms-border bg-ms-card p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.04em] text-ms-fg-2">Eslatma</h2>
        <IconAction round icon={Flag} label="Eslatma qo'shish" onClick={() => setAdding(true)} />
      </div>
      {query.isLoading ? <p className="text-[14px] text-ms-fg-3">Yuklanmoqda…</p> : null}
      {query.isError ? <p role="alert" className="text-[14px] text-ms-critical-fg">Eslatmalar yuklanmadi.</p> : null}
      {latest ? (
        <div className="flex flex-col gap-1">
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-[14px] text-ms-fg">{latest.text}</p>
          <p className="text-[13px] text-ms-fg-3">
            {[latest.author, formatDateTime(latest.created_at)].filter(Boolean).join(" · ")}
          </p>
          {rows.length > 1 && onOpenAll ? (
            <button type="button" onClick={onOpenAll} className="self-start text-[13px] font-medium text-ms-primary-text hover:underline">
              Hammasi ({rows.length})
            </button>
          ) : null}
        </div>
      ) : null}
      <FormDialog
        open={adding}
        title="Eslatma qo'shish"
        onClose={() => setAdding(false)}
        canSubmit={text.trim().length > 0}
        busy={add.isPending}
        error={add.error}
        submitLabel="Qo'shish"
        onSubmit={() =>
          add.mutate(text.trim(), {
            onSuccess: () => {
              setText("");
              setAdding(false);
            },
          })
        }
      >
        <Field label="Eslatma" help={`${text.length}/${NOTE_MAX}`}>
          <TextArea data-autofocus rows={4} maxLength={NOTE_MAX} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </FormDialog>
    </section>
  );
}

"use client";

/**
 * A journal's "Guruhlar va avtomatika" tab (owner, 2026-12-11): the groups teaching this journal and, per group, the
 * automatic homework — each lesson's homework goes out by itself as the lesson ends. The admin switches it on per
 * group, from the next lesson or from next week; nothing before that point is given by it. Midterms and classwork stay
 * with the teacher. Below the table, what the automation did and what it skipped.
 */

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";

import { LibraryError } from "@/features/builderLibrary/sectionParts";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  RadioGroup,
  TextInput,
  uzDateShort,
  uzWeekday,
} from "@/features/console/ui";

import { journalsApi } from "./api";
import { LoadingLine } from "./journalParts";
import type { AutoReleaseEvent, AutoReleaseMode, AutoReleaseStart, AutoReleaseStep, JournalGroup, JournalGroups } from "./types";

const DAYS: Record<string, string> = { ODD: "Du · Ch · Ju", EVEN: "Se · Pa · Sh" };

const TIME = new Intl.DateTimeFormat("uz-UZ", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tashkent" });
const STAMP = new Intl.DateTimeFormat("uz-UZ", {
  day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tashkent",
});

function hhmm(iso: string): string {
  return TIME.format(new Date(iso));
}

/** "Du 14-dekabr, 18:00" — a coming lesson's end, when its homework goes out. */
function lessonEnd(step: AutoReleaseStep): string {
  return `${uzWeekday(step.day).slice(0, 2)} ${uzDateShort(step.day)}, ${hhmm(step.ends_at)}`;
}

const STEP_WORDS: Record<AutoReleaseStep["action"], string> = {
  release: "o'zi beriladi",
  midterm: "midterm — o'qituvchi beradi",
  not_ready: "tayyor emas — berilmaydi",
  released: "allaqachon berilgan",
};

function errorText(e: unknown, fallback: string): string {
  const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === "string" && detail ? detail : fallback;
}

export function JournalGroupsPanel({ journalId }: { journalId: number }) {
  const [data, setData] = useState<JournalGroups | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<JournalGroup | null>(null);
  const [stopping, setStopping] = useState<JournalGroup | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await journalsApi.groups(journalId));
    } catch (e) {
      setError(errorText(e, "Xatolik yuz berdi: guruhlar yuklanmadi."));
    }
  }, [journalId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return error ? (
      <div className="flex flex-col items-start gap-3">
        <LibraryError>{error}</LibraryError>
        <Button size="sm" icon="refresh" onClick={() => void load()}>Qayta urinish</Button>
      </div>
    ) : (
      <LoadingLine card className="w-full">Guruhlar yuklanmoqda…</LoadingLine>
    );
  }

  const onCount = data.groups.filter((g) => g.auto.on).length;

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Avtomatika qanday ishlaydi" className="rounded-ms-card border border-ms-border bg-ms-card px-4 py-3">
        <p className="text-[15px] font-semibold text-ms-fg">
          Uy vazifasi dars tugashi bilan o&apos;zi beriladi
          {onCount > 0 ? ` · ${onCount} ta guruhda yoqilgan` : ""}
        </p>
        <p className="mt-1 text-[14px] text-ms-fg-2">
          Muddati — keyingi dars boshlanishi. Boshlanish nuqtasidan oldingi darslar hech qachon berilmaydi. Midterm va
          sinf ishini o&apos;qituvchi beradi. O&apos;qituvchi vazifani oldinroq bergan bo&apos;lsa, ikkinchi marta berilmaydi.
        </p>
        {!data.eligible && (
          <p className="mt-2 text-[14px] font-semibold text-ms-attention-fg">
            Avtomatika hozircha faqat Foundation jurnallari uchun.
          </p>
        )}
      </section>

      {error && <LibraryError>{error}</LibraryError>}

      {data.groups.length === 0 ? (
        <div className="rounded-ms-card border border-dashed border-ms-border-strong bg-ms-card">
          <EmptyState icon="ms-journal" title="Bu jurnalni o'qiyotgan faol guruh yo'q." />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-ms-grid">
          <table className="w-full min-w-[960px] text-left">
            <thead>
              <tr>
                <th className="px-3.5">Guruh</th>
                <th className="px-3.5">{"O'qituvchi"}</th>
                <th className="px-3.5">Jadval</th>
                <th className="px-3.5 text-right">{"O'quvchilar"}</th>
                <th className="px-3.5">Berilgan</th>
                <th className="px-3.5">Avtomatika</th>
                <th className="px-3.5">Keyingi</th>
                {data.eligible && <th className="px-3.5"><span className="sr-only">Amal</span></th>}
              </tr>
            </thead>
            <tbody>
              {data.groups.map((g) => (
                <GroupRow
                  key={g.id}
                  group={g}
                  eligible={data.eligible}
                  onStart={() => setOpening(g)}
                  onStop={() => setStopping(g)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AutoLog events={data.log} />

      <StartDialog
        journalId={journalId}
        group={opening}
        onClose={() => setOpening(null)}
        onDone={async () => {
          setOpening(null);
          await load();
        }}
      />

      <ConfirmDialog
        open={stopping !== null}
        onClose={() => setStopping(null)}
        icon="timer"
        title={stopping ? `${stopping.name}: avtomatikani to'xtatasizmi?` : ""}
        confirmLabel="To'xtatish"
        busyLabel="To'xtatilmoqda…"
        onConfirm={async () => {
          if (!stopping) return;
          try {
            await journalsApi.stopAutoRelease(journalId, stopping.id);
          } catch (e) {
            throw new Error(errorText(e, "Xatolik yuz berdi: avtomatika to'xtatilmadi."));
          }
          setStopping(null);
          await load();
        }}
      >
        Berilgan vazifalar qoladi. Bundan keyin uy vazifasini o&apos;qituvchi o&apos;zi beradi.
      </ConfirmDialog>
    </div>
  );
}

function GroupRow({
  group: g, eligible, onStart, onStop,
}: {
  group: JournalGroup;
  eligible: boolean;
  onStart: () => void;
  onStop: () => void;
}) {
  const next = g.upcoming[0];
  return (
    <tr>
      <td className="px-3.5 font-semibold">
        <Link href={`/ops/classrooms/${g.id}`} className="hover:underline">{g.name}</Link>
      </td>
      <td className="px-3.5">{g.teacher || "—"}</td>
      <td className="whitespace-nowrap px-3.5 tabular-nums">
        {DAYS[g.lesson_days] ?? g.lesson_days} · {g.lesson_time || "—"}
      </td>
      <td className="px-3.5 text-right tabular-nums">{g.students}</td>
      <td className="whitespace-nowrap px-3.5 tabular-nums">
        {g.released === 0 ? "—" : `${g.released} ta`}
        {g.released_auto > 0 ? ` · ${g.released_auto} avto` : ""}
        {g.last_released_session ? <span className="text-ms-fg-2"> · oxirgi {g.last_released_session}-dars</span> : null}
      </td>
      <td className="px-3.5">
        {g.auto.on && g.auto.from_day ? (
          <Badge tone="positive" dot>
            {uzDateShort(g.auto.from_day)}, {g.auto.from_session}-darsdan
          </Badge>
        ) : (
          <Badge tone="neutral">{"O'chiq"}</Badge>
        )}
      </td>
      <td className="px-3.5">
        {next ? (
          <span className="whitespace-nowrap">
            <span className="font-semibold tabular-nums">{next.session}-dars</span>
            <span className="text-ms-fg-2"> · {lessonEnd(next)} · {STEP_WORDS[next.action]}</span>
          </span>
        ) : (
          <span className="text-ms-fg-3">—</span>
        )}
      </td>
      {eligible && (
        <td className="px-3.5 text-right">
          {g.auto.on ? (
            <Button size="sm" onClick={onStop}>{"To'xtatish"}</Button>
          ) : (
            <Button variant="primary" size="sm" icon="timer" onClick={onStart}>Yoqish</Button>
          )}
        </td>
      )}
    </tr>
  );
}

function StartDialog({
  journalId, group, onClose, onDone,
}: {
  journalId: number;
  group: JournalGroup | null;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const titleId = useId();
  const [mode, setMode] = useState<AutoReleaseMode>("next_lesson");
  const [session, setSession] = useState("");
  const [preview, setPreview] = useState<AutoReleaseStart | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A fresh dialog for each group.
  useEffect(() => {
    if (!group) return;
    setMode("next_lesson");
    setSession("");
    setPreview(null);
    setError(null);
  }, [group]);

  const sessionNumber = session.trim() === "" ? null : Number(session);
  const sessionBad = sessionNumber !== null && (!Number.isInteger(sessionNumber) || sessionNumber < 1);

  useEffect(() => {
    if (!group || sessionBad) return;
    let live = true;
    setLoading(true);
    setError(null);
    journalsApi
      .autoRelease(journalId, group.id, { mode, from_session: sessionNumber, preview: true })
      .then((p) => {
        if (!live) return;
        setPreview(p);
      })
      .catch((e) => {
        if (!live) return;
        setPreview(null);
        setError(errorText(e, "Xatolik yuz berdi: boshlanish hisoblanmadi."));
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [group, journalId, mode, sessionNumber, sessionBad]);

  const confirm = async () => {
    if (!group || !preview) return;
    setSaving(true);
    setError(null);
    try {
      await journalsApi.autoRelease(journalId, group.id, { mode, from_session: preview.from_session });
      await onDone();
    } catch (e) {
      setError(errorText(e, "Xatolik yuz berdi: avtomatika yoqilmadi."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={group !== null} onClose={onClose} labelledBy={titleId} width={560} locked={saving}>
      <div className="flex items-center gap-2 border-b border-ms-line py-3 pl-5 pr-3">
        <h2 id={titleId} className="flex-1 text-[18px] font-bold leading-6 text-ms-fg">
          {group ? `${group.name}: avtomatikani yoqish` : ""}
        </h2>
        <Button variant="ghost" size="sm" icon="x" aria-label="Yopish" tooltip={false} onClick={onClose} disabled={saving} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <RadioGroup
          legend="Qaysi darsdan boshlansin?"
          value={mode}
          onChange={(v) => {
            setMode(v);
            setSession("");
          }}
          options={[
            { value: "next_lesson", label: "Keyingi darsdan", description: "Bugungi dars hali tugamagan bo'lsa — shu darsdan." },
            { value: "next_week", label: "Keyingi haftadan", description: "Kelasi dushanbadan keyingi birinchi darsdan." },
          ]}
        />

        <Field
          label="Shu kuni o'tiladigan dars raqami"
          help={
            preview
              ? `Jurnal rejasi bo'yicha: ${preview.from_session}-dars, ${uzWeekday(preview.from_day)} ${uzDateShort(preview.from_day)}. Guruh orqada yoki oldinda bo'lsa, o'zgartiring.`
              : "Jurnal rejasidan olinadi; kerak bo'lsa o'zgartiring."
          }
          error={sessionBad ? "Dars raqami musbat butun son bo'lsin." : null}
        >
          <TextInput
            inputMode="numeric"
            value={session}
            placeholder={preview ? String(preview.from_session) : ""}
            onChange={(e) => setSession(e.target.value.replace(/[^\d]/g, ""))}
            shellClassName="w-28"
          />
        </Field>

        <section aria-label="Birinchi berilishlar" aria-busy={loading || undefined}>
          <h3 className="mb-2 text-[14px] font-semibold text-ms-fg">Birinchi berilishlar</h3>
          {error ? (
            <LibraryError>{error}</LibraryError>
          ) : !preview ? (
            <LoadingLine>Hisoblanmoqda…</LoadingLine>
          ) : preview.upcoming.length === 0 ? (
            <p className="text-[14px] text-ms-fg-2">Bu boshlanishdan keyin jurnalda dars qolmagan.</p>
          ) : (
            <div className="overflow-x-auto rounded-[10px] border border-ms-grid">
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th className="px-3">Dars tugaydi</th>
                    <th className="px-3">Dars</th>
                    <th className="px-3">Nima bo&apos;ladi</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.upcoming.map((s) => (
                    <tr key={`${s.day}-${s.session}`}>
                      <td className="whitespace-nowrap px-3 tabular-nums">{lessonEnd(s)}</td>
                      <td className="px-3">
                        <span className="font-semibold tabular-nums">{s.session}</span>
                        {s.title ? <span className="text-ms-fg-2"> · {s.title}</span> : null}
                      </td>
                      <td className={s.action === "release" ? "px-3" : "px-3 text-ms-attention-fg"}>{STEP_WORDS[s.action]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <div className="flex justify-end gap-2 border-t border-ms-line px-5 py-3">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Bekor qilish</Button>
        <Button
          variant="primary"
          size="sm"
          icon="timer"
          state={saving ? "busy" : "idle"}
          disabled={!preview || loading || sessionBad}
          onClick={confirm}
        >
          Yoqish
        </Button>
      </div>
    </Dialog>
  );
}

function eventText(e: AutoReleaseEvent): string {
  switch (e.type) {
    case "auto_released":
      return `${e.session}-dars uy vazifasi berildi${e.title ? ` (${e.title})` : ""}${e.warnings.length ? ` · ${e.warnings.join("; ")}` : ""}`;
    case "auto_release_skipped":
      return `${e.session}-dars berilmadi: ${e.message}`;
    case "auto_release_on":
      return `Yoqildi: ${e.from_day ? uzDateShort(e.from_day) : ""}, ${e.from_session}-darsdan${e.actor ? ` · ${e.actor}` : ""}`;
    default:
      return `To'xtatildi${e.actor ? ` · ${e.actor}` : ""}`;
  }
}

function AutoLog({ events }: { events: AutoReleaseEvent[] }) {
  return (
    <section aria-label="Avtomatika jurnali" className="flex flex-col gap-2">
      <h2 className="text-ms-h text-ms-fg">Avtomatika jurnali</h2>
      {events.length === 0 ? (
        <p className="text-[14px] text-ms-fg-2">Hali hech narsa bo&apos;lmadi.</p>
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-ms-grid">
          <table className="w-full min-w-[640px] text-left">
            <thead>
              <tr>
                <th className="px-3.5">Vaqt</th>
                <th className="px-3.5">Guruh</th>
                <th className="px-3.5">Nima bo&apos;ldi</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap px-3.5 tabular-nums">{STAMP.format(new Date(e.at))}</td>
                  <td className="whitespace-nowrap px-3.5 font-semibold">{e.classroom || "—"}</td>
                  <td className={e.type === "auto_release_skipped" ? "px-3.5 text-ms-attention-fg" : "px-3.5"}>{eventText(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

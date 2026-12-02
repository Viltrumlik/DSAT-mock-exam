"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import api from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, Button, CourseTag, Menu, Select, courseLevelOf, courseName, signedAmount, type MenuItem } from "@/features/console/ui";
import { AddSeatDialog, SeatActionDialog } from "@/features/ops/classrooms/sections/SeatDialogs";
import type { SeatAction } from "@/features/ops/classrooms/seatsApi";
import { dayText, daysFull, groupTitle, lessonTimeText } from "@/features/ops/detail/groupFacts";
import { InfoTip } from "@/features/ops/detail/IconAction";
import { LINK_CLASS } from "../Fieldset";
import type { PersonCore, PersonGroup } from "../personApi";

/**
 * The profile's Groups tab, lc-up's "Guruhlar" (owner 2026-12-02: "lc-updagidek qiling"): one card per group, side by
 * side when they fit — the group's name in an outlined box with its ⋮ (take payment / freeze / remove), then one
 * label-left / value-right row per fact (teacher, lesson days in full, time, course), a rule, the seat's status, its
 * dates and the price, and a full-width "Attendance & marks". Every action is one the console already had: the seat
 * tools (`classes/views_seats`, open once lc-up is off), the old remove of a seat not run by lc-up, the ledger's
 * payment. A seat lc-up runs says so by the ⟳ on its status row and as the reason its remove is closed.
 */

const SEAT: Record<string, { label: string; tone: "positive" | "demo" | "frozen" }> = {
  active: { label: "Faol", tone: "positive" },
  trial: { label: "DEMO", tone: "demo" },
  frozen: { label: "Muzlatilgan", tone: "frozen" },
};

function serverDetail(err: unknown): string | null {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === "string" ? detail : null;
}

/** One of lc-up's card rows: the label on the left in bold, the value on the right. */
function Row({ label, children, edit, wrap = false }: { label: string; children: ReactNode; edit?: ReactNode; wrap?: boolean }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-4">
      <dt className="min-w-0 text-[14px] font-semibold text-ms-fg">{label}:</dt>
      <dd className={cn("m-0 flex items-center justify-end gap-1 text-right text-[14px] text-ms-fg-2", wrap ? "min-w-0" : "shrink-0")}>
        {edit}
        <span className={wrap ? "min-w-0 break-words" : "whitespace-nowrap"}>{children}</span>
      </dd>
    </div>
  );
}

const MANAGED = "Bu o'rinni lc-up boshqaradi: lc-up'da o'zgartiring.";

type SeatStep = { action: SeatAction; group: PersonGroup; day?: string | null; dateLabel?: string };

export function GroupCards({
  person,
  onChanged,
  onAttendance,
  onPay,
  adding,
  onAdding,
}: {
  person: PersonCore;
  onChanged: () => void;
  /** "Attendance & marks": the profile's Attendance tab. */
  onAttendance: () => void;
  /** Take payment for this group, when the viewer may and the ledger takes money. */
  onPay?: (groupName: string) => void;
  /** The add-to-group picker is open (the left card's ⋮ "Add to group" opens it). */
  adding: boolean;
  onAdding: (open: boolean) => void;
}) {
  const { push } = useToast();
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [step, setStep] = useState<SeatStep | null>(null);
  /** Once lc-up is off: the class whose seat is being given, with its status and start date (AddSeatDialog). */
  const [seatIn, setSeatIn] = useState<{ id: number; name: string } | null>(null);
  const seatsOpen = person.seats_open ?? false;
  const student = { id: person.id, name: person.name || person.username };

  const run = async (call: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await call();
      push({ tone: "success", message: done });
      setPick(null);
      onAdding(false);
      onChanged();
    } catch (err) {
      push({ tone: "error", message: serverDetail(err) ?? "Bajarilmadi. Qayta urinib ko'ring." });
    } finally {
      setBusy(false);
    }
  };

  const remove = (g: PersonGroup) =>
    void run(() => api.patch(`/classes/${g.id}/members/${person.id}/`, { status: "REMOVED" }), `${g.name} guruhidan olib tashlandi.`);

  const add = () => {
    const room = person.open_classes.find((c) => String(c.id) === pick);
    if (!room) return;
    // After lc-up a seat starts its money on a date, trial or paid: the seat tools, never the bare roster add.
    if (seatsOpen) {
      setSeatIn({ id: room.id, name: room.name });
      return;
    }
    void run(() => api.post(`/classes/${room.id}/members/`, { user_id: person.id }), `${room.name} guruhiga qo'shildi.`);
  };

  /** The card's ⋮: take payment, then the seat's own step (freeze / return / activate), then remove. */
  const itemsFor = (g: PersonGroup): MenuItem[] => {
    const items: MenuItem[] = [];
    if (onPay) items.push({ label: "To'lov qabul qilish", icon: "ms-paid", onSelect: () => onPay(g.name) });
    const status = g.seat_status ?? "active";
    if (seatsOpen) {
      if (status === "active") items.push({ label: "Muzlatish", icon: "snow", onSelect: () => setStep({ action: "freeze", group: g }) });
      if (status === "frozen") items.push({ label: "Muzdan chiqarish", icon: "undo", onSelect: () => setStep({ action: "return", group: g }) });
      if (status === "trial") items.push({ label: "Faollashtirish", icon: "check", onSelect: () => setStep({ action: "activate", group: g }) });
      items.push({ label: "Guruhdan chiqarish", icon: "trash", danger: true, onSelect: () => setStep({ action: "leave", group: g }) });
    } else if (!g.lcup_managed) {
      items.push({ label: "Guruhdan chiqarish", icon: "trash", danger: true, onSelect: () => remove(g) });
    } else {
      // lc-up runs this seat: the step stays in sight, closed, and says where it is done.
      items.push({ label: "Guruhdan chiqarish", icon: "trash", disabledReason: MANAGED });
    }
    return items;
  };

  const n = person.groups.length;

  return (
    <section aria-label="Guruhlar" className="flex flex-col gap-6">
      {n === 0 ? <p className="rounded-ms-ctl border border-dashed border-ms-border-strong px-4 py-3.5 text-ms-fg-2">Hech qaysi guruhda emas.</p> : null}
      {n > 0 ? (
        <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]">
          {person.groups.map((g) => {
            const seat = SEAT[g.seat_status ?? ""];
            const items = itemsFor(g);
            const level = courseLevelOf(g.level, g.name);
            const course = courseName(g.level, g.subject);
            // ✎ on the activation date only where a tool changes it: the seat's Fix date, once lc-up is off.
            const fixable = seatsOpen && (g.seat_status === "active" || g.seat_status === "trial");
            return (
              <article
                key={g.id}
                data-testid="group-card"
                className="flex min-w-0 flex-col gap-4 rounded-ms-card border border-ms-border bg-ms-card p-5 shadow-ms-1"
              >
                {/* lc-up's title box: the group's name in an outline, in ink. */}
                <div className="flex items-start gap-2">
                  <Link
                    href={`/ops/classrooms/${g.id}`}
                    prefetch={false}
                    data-testid="group-title"
                    className="min-w-0 flex-1 rounded-ms-ctl border border-ms-fg-3 px-3 py-2 text-center text-[16px] font-semibold leading-6 text-ms-fg hover:border-ms-primary hover:text-ms-primary-text"
                  >
                    {groupTitle(g.name, g.teacher)}
                  </Link>
                  {items.length ? <Menu label={`Guruh amallari: ${g.name}`} items={items} disabled={busy} /> : null}
                </div>
                <dl className="m-0 flex flex-col gap-2.5">
                  <Row label="O'qituvchi" wrap>{g.teacher || "—"}</Row>
                  {g.lesson_days ? <Row label="Dars kunlari" wrap>{daysFull(g.lesson_days)}</Row> : null}
                  {g.lesson_time ? <Row label="Vaqt">{lessonTimeText(g.lesson_time)}</Row> : null}
                  {course ? (
                    <Row label="Kurs">
                      <CourseTag level={level} size="sm">
                        {course}
                      </CourseTag>
                    </Row>
                  ) : null}
                </dl>
                <hr className="m-0 border-ms-line" />
                <dl className="m-0 flex flex-col gap-2.5">
                  <Row
                    label="Holati"
                    edit={g.lcup_managed ? <InfoTip icon={RefreshCw} text="lc-up'dan sinxronlanadi: bu o'rinni lc-up boshqaradi." /> : null}
                  >
                    {seat ? (
                      <Badge tone={seat.tone} dot={seat.tone === "positive"}>
                        {seat.label}
                      </Badge>
                    ) : (
                      "—"
                    )}
                  </Row>
                  <Row label="Guruhga qo'shilgan sana">{dayText(g.joined_at)}</Row>
                  {g.start_date ? <Row label="Boshlanish sanasi">{dayText(g.start_date)}</Row> : null}
                  {g.seat_start_date || fixable ? (
                    <Row
                      label="Guruhda faollashtirilgan sana"
                      edit={
                        fixable ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon="pencil"
                            aria-label="Guruhda faollashtirilgan sanani o'zgartirish"
                            onClick={() => setStep({ action: "fix-date", group: g, day: g.seat_start_date, dateLabel: "Guruhda faollashtirilgan sana" })}
                          />
                        ) : null
                      }
                    >
                      {dayText(g.seat_start_date)}
                    </Row>
                  ) : null}
                  {g.monthly_price != null ? <Row label="Guruh narxi">{signedAmount(g.monthly_price)} so&apos;m</Row> : null}
                </dl>
                <Button variant="subtle" icon="calcheck" className="w-full" onClick={onAttendance}>
                  Davomat va baholar
                </Button>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Students only: the roster endpoint enrols student accounts alone (a public learner joins through lc-up). */}
      {person.section === "students" && person.open_classes.length > 0 ? (
        adding ? (
          <div className="flex flex-col gap-3 rounded-ms-card border border-dashed border-ms-border-strong p-4 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <span className="block text-[14px] font-medium leading-5 text-ms-fg">Boshqa guruhga qo&apos;shish</span>
              <Select<string>
                aria-label="Boshqa guruhga qo'shish"
                value={pick}
                onChange={setPick}
                placeholder={seatsOpen ? "Guruhni tanlang" : "lc-up boshqarmaydigan guruhni tanlang"}
                options={person.open_classes.map((c) => ({ value: String(c.id), label: c.name }))}
              />
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => onAdding(false)} disabled={busy}>
                Bekor qilish
              </Button>
              <Button variant="primary" icon="plus" disabled={busy || !pick} onClick={add}>
                Qo&apos;shish
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="secondary" icon="plus" className="self-start" onClick={() => onAdding(true)}>
            Boshqa guruhga qo&apos;shish
          </Button>
        )
      ) : null}

      {person.past_groups.length > 0 ? (
        <div>
          <h3 className="text-ms-over mb-2 text-ms-fg-3">Oldingi guruhlar</h3>
          <ul className="divide-y divide-ms-line rounded-ms-card border border-ms-border">
            {person.past_groups.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <Link href={`/ops/classrooms/${g.id}`} prefetch={false} className={`${LINK_CLASS} min-w-0 truncate`}>
                  {g.name}
                </Link>
                <span className="shrink-0 text-[13px] text-ms-fg-3">chiqib ketgan: {dayText(g.left_at)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {step ? (
        <SeatActionDialog
          roomId={step.group.id}
          student={student}
          action={step.action}
          trial={step.group.seat_status === "trial"}
          day={step.day}
          dateLabel={step.dateLabel}
          onClose={() => setStep(null)}
          onDone={() => {
            setStep(null);
            onChanged();
          }}
        />
      ) : null}
      {seatIn ? (
        <AddSeatDialog
          roomId={seatIn.id}
          student={student}
          onClose={() => setSeatIn(null)}
          onDone={() => {
            push({ tone: "success", message: `${seatIn.name} guruhiga qo'shildi.` });
            setSeatIn(null);
            setPick(null);
            onAdding(false);
            onChanged();
          }}
        />
      ) : null}
    </section>
  );
}

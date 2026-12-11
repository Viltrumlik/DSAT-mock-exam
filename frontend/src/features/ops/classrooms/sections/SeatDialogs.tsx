"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, inputShell, uzMoney } from "@/features/console/ui";
import { ConfirmDialog } from "@/features/ops/people/ConfirmDialog";
import { formatPhone } from "@/features/ops/people/format";
import { ReasonChoices } from "@/features/office/ReasonChoices";
import { serverReason, useClassroom } from "../classroomsApi";
import {
  activeClassrooms,
  addSeat,
  createStudent,
  seatAction,
  todayIso,
  type PhoneHolder,
  type SeatAction,
} from "../seatsApi";

/**
 * The steps before a seat changes: each asks for the date, with today as the default, and keeps the server's
 * reason on screen when it refuses. The server says what fits the seat; these only ask.
 */

/** The console's field box (44 px, focus ring). */
const INPUT = inputShell({ className: "w-full outline-none placeholder:text-ms-fg-3" });

function Reason({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="animate-ms-fade-in rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3 py-2 text-[14px] text-ms-critical-fg">
      {text}
    </p>
  ) : null;
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5 text-[14px] font-medium text-ms-fg">
      <span>{label}</span>
      {children}
    </label>
  );
}

/**
 * A label above and help below (the console Field's shape) around a native control with a fixed id. A field the
 * server refuses blank says so before the save, with the old form's red asterisk.
 */
function FormField({ id, label, hint, required = false, children }: { id: string; label: string; hint?: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-medium leading-5 text-ms-fg">
        {label}
        {required ? (
          <span aria-hidden className="ml-0.5 text-ms-critical-fg">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? <p className="text-[13px] leading-[18px] text-ms-fg-3">{hint}</p> : null}
    </div>
  );
}

const WORDS: Record<SeatAction, { title: (name: string) => string; confirm: string; date: string; body: string; danger?: boolean }> = {
  activate: {
    title: (name) => `${name} faollashtirilsinmi?`,
    confirm: "Faollashtirish",
    date: "To'lov boshlanadigan sana",
    body: "Shu sanadan boshlab u shu oyning qolgan darslari va undan keyingi butun oy uchun to'laydi.",
  },
  freeze: {
    title: (name) => `${name} muzlatilsinmi?`,
    confirm: "Muzlatish",
    date: "Muzlatilgan sana",
    body: "Shu sanagacha bo'lgan darslar to'lanadi. U qaytmaguncha undan keyin hech narsa hisoblanmaydi.",
  },
  return: {
    title: (name) => `${name} muzdan chiqarilsinmi?`,
    confirm: "Muzdan chiqarish",
    date: "Qaytish sanasi",
    body: "U shu sanadan boshlab darslar uchun to'laydi.",
  },
  move: {
    title: (name) => `${name} boshqa guruhga ko'chirilsinmi?`,
    confirm: "Ko'chirish",
    date: "Ko'chish sanasi",
    body: "U shu sanada bu guruhdan chiqib, boshqasiga qo'shiladi. Demo talaba demo bo'lib qoladi.",
  },
  leave: {
    title: (name) => `${name} bu guruhdan chiqarilsinmi?`,
    confirm: "Guruhdan chiqarish",
    date: "Oxirgi kun",
    body: "Shu sanagacha bo'lgan darslar to'lanadi, qolgani balansiga qaytadi. Oxirgi guruhidan chiqsa, u ommaviy akkauntga aylanadi, qarzi bo'lsa muzlatiladi.",
    danger: true,
  },
  "fix-date": {
    title: (name) => `${name}: sanani tuzatish`,
    confirm: "Sanani tuzatish",
    date: "To'g'ri sana",
    body: "Bu sana bilan bog'liq har qanday pul bekor qilinib, qaytadan yoziladi. Eski yozuvlar ko'rinib turadi.",
  },
};

/** A demo pays nothing, so these say so instead of speaking of paid lessons and balances. */
/** Under per-lesson billing: the first month is charged whole from the day, then each lesson day. */
function perLessonActivate(price: number | null | undefined): string {
  const first = price ? `guruhning oylik narxi (${uzMoney(price)})` : "guruhning oylik narxi";
  return `Shu sanadan boshlab birinchi oy to'liq hisoblanadi: ${first}. Undan keyin har bir dars kuni hisoblanadi.`;
}

const DEMO_BODY: Partial<Record<SeatAction, string>> = {
  leave: "Demo bepul, shuning uchun pul harakati bo'lmaydi. Oxirgi guruhidan chiqsa, u ommaviy akkauntga aylanadi, qarzi bo'lsa muzlatiladi.",
  "fix-date": "Demo bepul, shuning uchun pul harakati bo'lmaydi. Faqat sana o'zgaradi.",
};

export function SeatActionDialog({
  roomId,
  student,
  action,
  trial = false,
  day,
  dateLabel,
  words,
  onClose,
  onDone,
}: {
  roomId: number;
  student: { id: number; name: string };
  action: SeatAction;
  /** The seat is a demo (a trial seat). */
  trial?: boolean;
  /** Where the date starts: today, unless the date being fixed is known. */
  day?: string | null;
  dateLabel?: string;
  /** The page's own wording of the same action (/ops/trials: "Olib tashlash"). */
  words?: { title: string; confirm: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const said = WORDS[action];
  // A demo is removed, not "left": the page's own wording unless it gave one.
  const asked = words ?? (trial && action === "leave" ? { title: `${student.name} bu guruhdan olib tashlansinmi?`, confirm: "Olib tashlash" } : undefined);
  // Only Activate reads the group: its text depends on how the centre bills (the old monthly rule or per lesson).
  const room = useClassroom(roomId, action === "activate");
  const body = action === "activate" && room.data?.lesson_billing ? perLessonActivate(room.data.monthly_price) : said.body;
  const [date, setDate] = useState(day ?? todayIso());
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const reasonList = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rooms = useQuery({
    queryKey: ["ops", "classrooms", "active-names"],
    queryFn: activeClassrooms,
    enabled: action === "move",
  });

  const confirm = async () => {
    if (action === "move" && !target) return setError("Ko'chiriladigan guruhni tanlang.");
    setBusy(true);
    setError(null);
    try {
      await seatAction(
        roomId,
        student.id,
        action,
        action === "move"
          ? { date, to_classroom: Number(target), ...(reason.trim() ? { reason: reason.trim().slice(0, 240) } : {}) }
          : action === "leave" && reason.trim()
            ? { date, reason: reason.trim().slice(0, 240) }
            : { date },
      );
      onDone();
    } catch (e: unknown) {
      setError(serverReason(e, "Amalga oshmadi. Qayta urinib ko'ring."));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={asked?.title ?? said.title(student.name)}
      confirmLabel={asked?.confirm ?? said.confirm}
      cancelLabel="Bekor qilish"
      danger={said.danger}
      busy={busy}
      onCancel={() => (busy ? undefined : onClose())}
      onConfirm={() => void confirm()}
      body={
        <>
          <p>{(trial && DEMO_BODY[action]) || body}</p>
          <Labelled label={dateLabel ?? said.date}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={INPUT} />
          </Labelled>
          {action === "leave" ? (
            <div className="space-y-1.5">
              <Labelled label="Sabab (ixtiyoriy)">
                <input value={reason} list={reasonList} maxLength={240} onChange={(e) => setReason(e.target.value)} placeholder="Nega chiqmoqda?" className={INPUT} />
              </Labelled>
              <ReasonChoices kind="chiqish" id={reasonList} value={reason} onPick={setReason} />
            </div>
          ) : null}
          {action === "move" ? (
            // Another teacher's group is a leave for this teacher's LTV, so it asks why, as leaving does.
            <div className="space-y-1.5">
              <Labelled label="Sabab (ixtiyoriy)">
                <input value={reason} list={reasonList} maxLength={240} onChange={(e) => setReason(e.target.value)} placeholder="Nega ko'chmoqda?" className={INPUT} />
              </Labelled>
              <ReasonChoices kind="chiqish" id={reasonList} value={reason} onPick={setReason} />
            </div>
          ) : null}
          {action === "move" ? (
            rooms.isError ? (
              <p role="alert" className="rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-3 py-2 text-[14px] text-ms-critical-fg">
                Guruhlar yuklanmadi.{" "}
                <button type="button" className="font-semibold hover:underline" onClick={() => void rooms.refetch()}>
                  Qayta urinish
                </button>
              </p>
            ) : rooms.isPending ? (
              <p>Guruhlar yuklanmoqda…</p>
            ) : (
              <Labelled label="Qaysi guruhga">
                <select value={target} onChange={(e) => setTarget(e.target.value)} className={INPUT}>
                  <option value="">— Guruhni tanlang —</option>
                  {rooms.data
                    .filter((r) => r.id !== roomId)
                    .map((r) => (
                      <option key={r.id} value={String(r.id)}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </Labelled>
            )
          ) : null}
          <Reason text={error} />
        </>
      }
    />
  );
}

export function AddSeatDialog({
  roomId,
  student,
  onClose,
  onDone,
}: {
  roomId: number;
  student: { id: number; name: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<"trial" | "active">("trial");
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await addSeat(roomId, { user_id: student.id, status, date });
      onDone();
    } catch (e: unknown) {
      setError(serverReason(e, "Talaba qo'shilmadi."));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={`${student.name} bu guruhga qo'shilsinmi?`}
      confirmLabel="Guruhga qo'shish"
      cancelLabel="Bekor qilish"
      busy={busy}
      onCancel={() => (busy ? undefined : onClose())}
      onConfirm={() => void confirm()}
      body={
        <>
          <Labelled label="O'rin">
            <select value={status} onChange={(e) => setStatus(e.target.value as "trial" | "active")} className={INPUT}>
              <option value="trial">Demo: hozircha to&apos;lovsiz</option>
              <option value="active">{"To'lovli: shu kundan"}</option>
            </select>
          </Labelled>
          <Labelled label="Boshlanish sanasi">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={INPUT} />
          </Labelled>
          <Reason text={error} />
        </>
      }
    />
  );
}

export function NewStudentDialog({
  roomId,
  onClose,
  onDone,
}: {
  roomId: number;
  onClose: () => void;
  /** The class changed; the dialog stays open to say how they sign in. */
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    full_name: "", phone: "", parent_name: "", parent_phone: "", status: "trial" as "trial" | "active", date: todayIso(),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [holder, setHolder] = useState<PhoneHolder | null>(null);
  const [login, setLogin] = useState<{ phone: string; code: string } | null>(null);
  const titleId = useId();
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [field]: e.target.value });

  const submit = async () => {
    setBusy(true);
    setError(null);
    setHolder(null);
    try {
      const made = await createStudent(roomId, form);
      setLogin(made.login);
      onDone();
    } catch (e: unknown) {
      const data = (e as { response?: { data?: { code?: string; account?: PhoneHolder } } })?.response?.data;
      setError(serverReason(e, "Talaba yaratilmadi."));
      setHolder(data?.code === "phone_taken" && data.account ? data.account : null);
    } finally {
      setBusy(false);
    }
  };

  const addHolder = async (person: PhoneHolder) => {
    setBusy(true);
    setError(null);
    try {
      await addSeat(roomId, { user_id: person.id, status: form.status, date: form.date });
      onDone();
      onClose();
    } catch (e: unknown) {
      setError(serverReason(e, "Talaba qo'shilmadi."));
      setBusy(false);
    }
  };

  if (login) {
    return (
      <ConfirmDialog
        title="Talaba tayyor"
        confirmLabel="Tayyor"
        cancelLabel={null}
        busy={false}
        onCancel={onClose}
        onConfirm={onClose}
        body={
          <>
            <p>Unga quyidagilar bilan kirishini ayting:</p>
            <dl className="grid grid-cols-[6rem_1fr] gap-y-1.5 rounded-ms-ctl bg-ms-positive-soft px-4 py-3 text-ms-positive-fg">
              <dt>Login</dt>
              <dd className="font-semibold tabular-nums">{formatPhone(login.phone)}</dd>
              <dt>Parol</dt>
              <dd className="font-semibold tabular-nums">{login.code}</dd>
            </dl>
            <p>{"Shundan so'ng u o'z parolini tanlaydi. Bu parol 14 kun amal qiladi."}</p>
          </>
        }
      />
    );
  }

  return (
    <Dialog open onClose={onClose} labelledBy={titleId} width={520} locked={busy}>
      <div className="flex flex-col gap-4 overflow-y-auto px-[22px] pb-2 pt-[22px]">
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-[20px] font-bold leading-7 tracking-[-0.01em] text-ms-fg">
            Yangi talaba
          </h2>
          <p className="text-[14px] text-ms-fg-2">{"Markazga yangi kelgan talaba: yangi akkaunt va shu guruhdagi o'rni."}</p>
        </div>
        <Reason text={error} />
        {holder ? (
          <div className="flex flex-col gap-2 rounded-ms-ctl border border-ms-border p-3 text-[14px]">
            <span>
              <Link href={`/ops/${holder.section}/${holder.id}`} prefetch={false} className="font-medium text-ms-primary-text hover:underline">
                {holder.name}
              </Link>
              <span className="text-ms-fg-3"> · {holder.groups.join(", ") || "guruhsiz"}</span>
            </span>
            {holder.can_add ? (
              <Button disabled={busy} onClick={() => void addHolder(holder)}>
                {`Bu guruhga qo'shish: ${holder.name}`}
              </Button>
            ) : null}
          </div>
        ) : null}
        <FormField id="new-student-name" label="F.I.Sh." required>
          <input id="new-student-name" data-autofocus required value={form.full_name} onChange={set("full_name")} autoComplete="off" className={INPUT} />
        </FormField>
        <FormField id="new-student-phone" label="Telefon" hint="Bu uning logini. Birinchi marta shu raqam va uning oxirgi to'rt raqami bilan kiradi." required>
          <input id="new-student-phone" type="tel" required value={form.phone} onChange={set("phone")} placeholder="90 123 45 67" autoComplete="off" className={INPUT} />
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="new-student-parent" label="Ota-onaning ismi">
            <input id="new-student-parent" value={form.parent_name} onChange={set("parent_name")} placeholder="Ixtiyoriy" autoComplete="off" className={INPUT} />
          </FormField>
          <FormField id="new-student-parent-phone" label="Ota-onaning telefoni">
            <input id="new-student-parent-phone" type="tel" value={form.parent_phone} onChange={set("parent_phone")} placeholder="Ixtiyoriy" autoComplete="off" className={INPUT} />
          </FormField>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="new-student-status" label="O'rin">
            <select id="new-student-status" value={form.status} onChange={set("status")} className={INPUT}>
              <option value="trial">Demo: hozircha to&apos;lovsiz</option>
              <option value="active">{"To'lovli: shu kundan"}</option>
            </select>
          </FormField>
          <FormField id="new-student-date" label="Boshlanish sanasi">
            <input id="new-student-date" type="date" value={form.date} onChange={set("date")} className={INPUT} />
          </FormField>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-2 border-t border-ms-border bg-ms-surface px-5 py-3.5">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Bekor qilish
        </Button>
        <Button variant="primary" state={busy ? "busy" : "idle"} busyLabel="Yaratilmoqda…" onClick={() => void submit()}>
          Talaba yaratish
        </Button>
      </div>
    </Dialog>
  );
}

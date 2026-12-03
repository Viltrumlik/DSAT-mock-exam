"use client";

import { useEffect, useMemo, useState } from "react";
import { classesApi } from "@/lib/api";
import { levelsForSubject, levelLabel } from "@/lib/levels";
import { useBranches, useRegions } from "@/features/org/orgHooks";
import { Alert, Button, Checkbox, Field, Input, Modal, Select } from "@/components/ui";
import { uzCount, uzMoney } from "@/features/console/ui";
import { catalogApi, courseFor, type Course } from "@/features/catalog/catalogApi";
import { serverReason } from "./classroomsApi";
import { RoomOptions } from "@/features/office/RoomOptions";

/**
 * "Add classroom" — moved unchanged from the old Classroom governance page when Classrooms became a
 * changelist. Admins create classrooms here; teachers do not create their own. The teacher and the
 * support teachers are written server-side in the same request.
 */

type StaffOpt = { id: number; email: string; name: string; subject: string | null };

/**
 * Does this member of staff cover the classroom's subject? "both" covers either — a plain `===`
 * hid every support teacher this school has (all are `subject="both"`). A blank subject covers
 * nothing, as on the server.
 */
export function coversSubject(staffSubject: string | null | undefined, classDomain: string): boolean {
  const s = (staffSubject ?? "").trim().toLowerCase();
  if (!s) return false;
  return s === "both" || s === classDomain;
}

/** "math" | "english" for a classroom, mirroring `Classroom.domain_subject` on the server. */
export function classDomainOf(subject: string | null | undefined): string {
  return (subject ?? "").trim().toLowerCase() === "math" ? "math" : "english";
}

export type CreateForm = {
  name: string;
  subject: "ENGLISH" | "MATH";
  level: string;
  lesson_days: "ODD" | "EVEN";
  lesson_time: string;
  room_number: string;
  monthlyPrice: string;
  /** The price was typed by hand: the course no longer sets it (emptying the field hands it back to the course). */
  priceTyped: boolean;
  teacherId: string; // "" = assign a teacher later
  supportIds: number[];
  telegramChatId: string;
  /** Only a filter for the branch picker: a classroom stores its BRANCH. */
  regionId: string;
  branchId: string;
};
/**
 * The group's price follows its course (Sozlamalar › Kurslar): picking a level and subject puts the matching course's
 * monthly price in, unless a price was typed by hand — a typed price is never overwritten, even one that happens to
 * equal a course's price.
 */
export function withCoursePrice(next: CreateForm, courses: readonly Course[] | undefined): CreateForm {
  if (next.priceTyped || courses === undefined) return next;
  const course = courseFor(courses, next.level, next.subject);
  return { ...next, monthlyPrice: course ? String(course.monthly_price) : "" };
}

export const BLANK: CreateForm = {
  name: "", subject: "ENGLISH", level: "", lesson_days: "ODD", lesson_time: "", room_number: "", monthlyPrice: "",
  priceTyped: false, teacherId: "", supportIds: [], telegramChatId: "", regionId: "", branchId: "",
};

export function CreateClassroomModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  /** The new class's id (null if the server did not say) and what to tell the admin. */
  onCreated: (id: number | null, notice: string) => void;
}) {
  const [form, setForm] = useState<CreateForm>(BLANK);
  const [teachers, setTeachers] = useState<StaffOpt[]>([]);
  const [supportOpts, setSupportOpts] = useState<StaffOpt[]>([]);
  const [teachersFailed, setTeachersFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const regions = useRegions();
  const branches = useBranches();
  // The courses, for the price (Sozlamalar › Kurslar); without them (no view_people, or a failure) nothing is prefilled.
  const [courses, setCourses] = useState<Course[] | undefined>(undefined);
  const course = courseFor(courses, form.level, form.subject);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const choices = await classesApi.teacherChoices();
        if (!alive) return;
        setTeachers(choices.teachers);
        setSupportOpts(choices.support_teachers);
      } catch {
        // The pickers are optional: a class can be created and staffed later, but say so.
        if (alive) setTeachersFailed(true);
      }
    })();
    (async () => {
      try {
        const list = await catalogApi.courses();
        if (alive) setCourses(list.courses);
      } catch {
        // Optional: the price is typed by hand, as before.
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /** Branches inside the region chosen in this form. */
  const branchOptions = useMemo(
    () => (branches.data ?? []).filter((b) => String(b.region) === form.regionId && b.is_active),
    [branches.data, form.regionId],
  );
  /** Does the school have anywhere to put a classroom at all? */
  const hasAnyBranch = (branches.data ?? []).some((b) => b.is_active);

  async function submit() {
    if (!form.name.trim()) return setError("Guruh nomini kiriting.");
    if (!form.level) return setError("Guruh darajasini tanlang.");
    // Required only once the school has a branch: a school without regions is not blocked.
    if (hasAnyBranch && !form.branchId) return setError("Guruh o'tadigan hudud va filialni tanlang.");
    setBusy(true);
    setError(null);
    try {
      const made = await classesApi.create({
        name: form.name.trim(),
        subject: form.subject,
        level: form.level,
        lesson_days: form.lesson_days,
        lesson_time: form.lesson_time.trim() || undefined,
        room_number: form.room_number.trim() || undefined,
        monthly_price: form.monthlyPrice.trim() ? Number(form.monthlyPrice) : undefined,
        teacher_id: form.teacherId ? Number(form.teacherId) : undefined,
        telegram_chat_id: form.telegramChatId.trim() || undefined,
        support_teacher_ids: form.supportIds.length ? form.supportIds : undefined,
        branch: form.branchId ? Number(form.branchId) : undefined,
      });
      const assigned = form.teacherId ? " O'qituvchi biriktirildi va guruhga qo'shildi." : "";
      // What the SERVER accepted: an id whose role or subject does not hold is skipped.
      const supportCount = (made?.support_teacher_ids ?? []).length;
      const wanted = form.supportIds.length;
      const support =
        wanted === 0
          ? ""
          : supportCount === wanted
            ? ` ${uzCount(supportCount, "yordamchi o'qituvchi")} biriktirildi.`
            : ` ${wanted} ta yordamchi o'qituvchidan ${supportCount} tasi biriktirildi — qolganlari bu fanni o'qitmaydi.`;
      const id = typeof made?.id === "number" ? made.id : null;
      onCreated(id, `“${form.name.trim()}” guruhi yaratildi.${assigned}${support}`);
    } catch (e: unknown) {
      setError(serverReason(e, "Guruh yaratilmadi."));
    } finally {
      setBusy(false);
    }
  }

  const candidates = supportOpts.filter((o) => coversSubject(o.subject, classDomainOf(form.subject)));

  return (
    <Modal
      open
      onClose={onClose}
      title="Yangi guruh"
      description="Guruhni sozlang va o'qituvchisini biriktiring. O'qituvchilar guruhni o'zlari yarata olmaydi."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Bekor qilish
          </Button>
          <Button
            loading={busy}
            disabled={!form.name.trim() || !form.level || (hasAnyBranch && !form.branchId)}
            onClick={() => void submit()}
          >
            Guruh yaratish
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Guruh nomi" htmlFor="create-name" required>
          <Input
            id="create-name"
            required
            autoFocus
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="SAT Math — kechki guruh"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fan" htmlFor="create-subject">
            <Select
              id="create-subject"
              value={form.subject}
              onChange={(e) => {
                const subject = e.target.value as CreateForm["subject"];
                // Reset the level if the new subject has no such level (English has no Foundation).
                const levelOk = levelsForSubject(subject).includes(form.level as never);
                setForm(withCoursePrice({ ...form, subject, level: levelOk ? form.level : "" }, courses));
              }}
            >
              <option value="ENGLISH">English</option>
              <option value="MATH">Math</option>
            </Select>
          </Field>
          <Field label="Daraja" htmlFor="create-level" required>
            <Select
              id="create-level"
              required
              value={form.level}
              onChange={(e) => setForm(withCoursePrice({ ...form, level: e.target.value }, courses))}
            >
              <option value="">— Darajani tanlang —</option>
              {levelsForSubject(form.subject).map((l) => (
                <option key={l} value={l}>
                  {levelLabel(l)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Dars kunlari" htmlFor="create-days">
            <Select
              id="create-days"
              value={form.lesson_days}
              onChange={(e) => setForm({ ...form, lesson_days: e.target.value as CreateForm["lesson_days"] })}
            >
              <option value="ODD">Toq kunlar</option>
              <option value="EVEN">Juft kunlar</option>
            </Select>
          </Field>
          <Field label="Dars vaqti" htmlFor="create-time">
            <Input
              id="create-time"
              value={form.lesson_time}
              onChange={(e) => setForm({ ...form, lesson_time: e.target.value })}
              placeholder="18:00"
            />
          </Field>
          <Field label="Xona" htmlFor="create-room">
            <Input
              id="create-room"
              list="create-room-options"
              value={form.room_number}
              onChange={(e) => setForm({ ...form, room_number: e.target.value })}
              placeholder="Ixtiyoriy"
            />
            <RoomOptions id="create-room-options" />
          </Field>
          <Field
            label="Oylik narx (so'm)"
            htmlFor="create-price"
            hint={course ? `${course.name} kursi: ${uzMoney(course.monthly_price)}` : undefined}
          >
            <Input
              id="create-price"
              type="number"
              min={1}
              value={form.monthlyPrice}
              onChange={(e) => setForm({ ...form, monthlyPrice: e.target.value, priceTyped: e.target.value !== "" })}
              placeholder="Ixtiyoriy"
            />
          </Field>
        </div>
        {/* Two selects, ONE stored fact (the branch); the region only narrows the list. Shown only
            when the school has a branch at all. */}
        {hasAnyBranch ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hudud" htmlFor="create-region" required>
              <Select
                id="create-region"
                value={form.regionId}
                onChange={(e) => setForm({ ...form, regionId: e.target.value, branchId: "" })}
              >
                <option value="">— Hududni tanlang —</option>
                {(regions.data ?? []).map((r) => (
                  <option key={r.id} value={String(r.id)}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Filial"
              htmlFor="create-branch"
              required
              hint={
                form.regionId && branchOptions.length === 0
                  ? "Bu hududda hali filial yo'q — uni Filiallar sahifasida qo'shing."
                  : undefined
              }
            >
              <Select
                id="create-branch"
                disabled={!form.regionId}
                value={form.branchId}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
              >
                <option value="">{form.regionId ? "— Filialni tanlang —" : "— Avval hududni tanlang —"}</option>
                {branchOptions.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}

        <Field label="O'qituvchi" htmlFor="create-teacher">
          <Select
            id="create-teacher"
            value={form.teacherId}
            onChange={(e) => setForm({ ...form, teacherId: e.target.value })}
          >
            <option value="">{"— O'qituvchini keyinroq biriktirish —"}</option>
            {teachers.map((t) => (
              <option key={t.id} value={String(t.id)}>
                {t.name} ({t.email})
              </option>
            ))}
          </Select>
          {teachersFailed ? (
            <p role="status" className="mt-1 text-[12px] text-ms-fg-3">
              {"O'qituvchilar yuklanmadi. Guruhni yaratib, o'qituvchini keyinroq biriktirishingiz mumkin."}
            </p>
          ) : null}
        </Field>

        <Field
          label="Yordamchi o'qituvchilar"
          hint={
            candidates.length === 0
              ? "Bu fan bo'yicha hali yordamchi o'qituvchi yo'q."
              : "Ixtiyoriy. Ular baho qo'yadi, davomat oladi, bu talabalar esa ularga yozila oladi."
          }
        >
          {candidates.length === 0 ? null : (
            <div className="space-y-1.5 rounded-xl border border-border bg-surface-2 p-3">
              {candidates.map((o) => (
                <Checkbox
                  key={o.id}
                  label={`${o.name} (${o.email})`}
                  checked={form.supportIds.includes(o.id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      supportIds: e.target.checked
                        ? [...form.supportIds, o.id]
                        : form.supportIds.filter((x) => x !== o.id),
                    })
                  }
                />
              ))}
            </div>
          )}
        </Field>

        <Field
          label="Telegram guruhi"
          htmlFor="create-telegram-chat"
          hint="Ixtiyoriy va guruhni ulashning yagona yo'li. Botni guruhga administrator qilib qo'shing (taklif qilish + chetlatish huquqlari), u yerda /chatid yuboring va raqamni shu yerga qo'ying. Shundan so'ng har bir talaba guruh sahifasidan o'zining bir martalik taklif havolasini oladi, muzlatilgan akkaunt esa avtomatik chiqariladi."
        >
          <Input
            id="create-telegram-chat"
            value={form.telegramChatId}
            onChange={(e) => setForm({ ...form, telegramChatId: e.target.value })}
            placeholder="-1001234567890"
          />
        </Field>
      </div>
    </Modal>
  );
}

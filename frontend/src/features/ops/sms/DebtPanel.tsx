"use client";

/**
 * The automatic debt warning: the SMS a debtor gets each morning in the days before lc-up's
 * monthly debt freeze — one template for the earlier days, another ("Bugun oxirgi kun!") for the
 * last one. Here are its knobs (on/off, the hour, the two templates and what fills their slots),
 * the list the next warning day would send, "Send now" on a warning day, and the past runs.
 *
 * Three switches must all be on for a warning to go out: the server's SMS_DEBT_WARNINGS_ENABLED
 * (the master kill-switch, set in the environment), this panel's, and lc-up's debt freeze. The
 * panel can only turn its own; it says plainly when one of the others holds it off.
 *
 * Save sends only what changed. A template id always travels with its slots, and the server
 * refuses one that is not usable — so the hour can be saved even before the template list has
 * been synced.
 *
 * "Send now" counts what is still to go today (`to_send`), not the whole list: after a run, the
 * students already warned are never sent to again, so neither the button nor its price names them.
 * Once it is queued the list and the history are asked again every few seconds until nothing is
 * left to send (two minutes at most).
 */

import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { Alert, Button, Field, Select, Switch } from "./consoleKit";
import {
  dateTime,
  dayLabel,
  fillPattern,
  hourLabel,
  money,
  plural,
  roleLabel,
  sampleValues,
  skipLabel,
  slotLabel,
  slotsOf,
  smsParts,
  splitCounts,
  templateOption,
  todayInTashkent,
} from "./format";
import { BOX, CAPTION_TEXT, LoadError, Loading, Section, TABLE, TD, TH, TR, errorText, paidErrorText } from "./panelKit";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import type { EskizTemplate, SlotRole, SmsSettings, SmsSettingsPatch, TemplateSlot } from "./smsApi";
import {
  DEBT_POLL_FOR_MS,
  useDebtPreview,
  useDebtRuns,
  useDebtSendNow,
  useSmsSettings,
  useSmsTemplates,
  useUpdateSmsSettings,
} from "./smsHooks";

/** The hours the server accepts. */
export const DEBT_HOURS = Array.from({ length: 13 }, (_, i) => 8 + i);

/** A debt warning fills its slots with the student's name or the debt — nothing typed. */
export function debtRolesFor(slot: TemplateSlot): SlotRole[] {
  return slot.kind === "d" ? ["debt"] : ["student", "debt"];
}

/** A number slot is the debt; a word slot the student, unless the server guessed it is the debt. */
export function startingDebtRoles(t: Pick<EskizTemplate, "slots" | "guessed_roles">): SlotRole[] {
  return t.slots.map((slot, i) => (slot.kind === "d" || t.guessed_roles[i] === "debt" ? "debt" : "student"));
}

const sameRoles = (a: SlotRole[], b: SlotRole[]) => a.length === b.length && a.every((r, i) => r === b[i]);

/** `id` is null while nothing is picked (the balance SMS starts with no template). */
export type Choice = { id: number | null; roles: SlotRole[] };

/** "Days 1–4" and "Day 5" for a freeze on day 6. */
function dayLabels(freezeDay: number): { before: string; last: string } {
  const last = Math.max(1, freezeDay - 1);
  const before = last - 1;
  return {
    before: before >= 2 ? `1–${before}-kunlar` : before === 1 ? "1-kun" : "Oldingi kunlar",
    last: `${last}-kun`,
  };
}

/** One template's picker: the template, what fills each slot, and a sample. A debt warning's by default. */
export function TemplateChoice({
  label,
  hint,
  value,
  onChange,
  usable,
  savedPattern,
  rolesFor = debtRolesFor,
  startingRoles = startingDebtRoles,
}: {
  label: string;
  hint: string;
  value: Choice;
  onChange: (next: Choice) => void;
  usable: EskizTemplate[];
  /** The pattern the setting holds, for a template the list does not carry (not synced yet). */
  savedPattern: string;
  /** The roles a slot may take. */
  rolesFor?: (slot: TemplateSlot) => SlotRole[];
  /** The roles a freshly picked template starts with. */
  startingRoles?: (t: Pick<EskizTemplate, "slots" | "guessed_roles">) => SlotRole[];
}) {
  const uid = useId();
  const chosen = usable.find((t) => t.eskiz_id === value.id) ?? null;
  const pattern = chosen?.pattern ?? savedPattern;
  const slots = chosen?.slots ?? slotsOf(pattern);
  const sample = fillPattern(pattern, sampleValues(value.roles, []));
  const parts = smsParts(sample);

  const pick = (id: number) => {
    const t = usable.find((x) => x.eskiz_id === id);
    if (t) onChange({ id, roles: startingRoles(t) });
  };

  return (
    <div className="space-y-2 rounded-[16px] border border-ms-border p-4">
      <Field label={label} htmlFor={`${uid}-template`} hint={hint}>
        <Select id={`${uid}-template`} selectSize="sm" value={value.id === null ? "" : String(value.id)} onChange={(e) => pick(Number(e.target.value))}>
          {value.id === null ? <option value="">Tasdiqlangan shablonni tanlang</option> : null}
          {chosen || value.id === null ? null : <option value={value.id}>{`#${value.id} · shablonlar ro'yxatida yo'q — ro'yxatni yangilang`}</option>}
          {usable.map((t) => (
            <option key={t.eskiz_id} value={t.eskiz_id}>
              {templateOption(t)}
            </option>
          ))}
        </Select>
      </Field>
      {slots.map((slot, i) => (
        <Field key={i} label={`${i + 1}-o'zgaruvchi — ${slotLabel(slot)}`} htmlFor={`${uid}-role-${i}`}>
          <Select
            id={`${uid}-role-${i}`}
            selectSize="sm"
            value={value.roles[i] ?? "student"}
            onChange={(e) => onChange({ ...value, roles: value.roles.map((r, j) => (j === i ? (e.target.value as SlotRole) : r)) })}
          >
            {rolesFor(slot).map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </Select>
        </Field>
      ))}
      <div>
        <p className={`${CAPTION_TEXT} mb-1`}>Namuna</p>
        <p className="whitespace-pre-wrap rounded-ms-ctl bg-ms-surface-2 px-3 py-2 text-[14px]">{sample}</p>
        <p className="mt-1 text-[12px] text-ms-fg-3">Har biri: {plural(parts, "SMS qismi")}</p>
      </div>
    </div>
  );
}

function SettingsForm({ settings: s, usable }: { settings: SmsSettings; usable: EskizTemplate[] }) {
  const uid = useId();
  const update = useUpdateSmsSettings();
  const maySave = useCan()(P.sendSms);
  const [enabled, setEnabled] = useState(s.debt_enabled);
  const [hour, setHour] = useState(s.debt_hour);
  const [warning, setWarning] = useState<Choice>({ id: s.warning_template_id, roles: s.warning_slots });
  const [lastDay, setLastDay] = useState<Choice>({ id: s.last_day_template_id, roles: s.last_day_slots });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const days = dayLabels(s.freeze_day);

  const save = () => {
    setNotice(null);
    setError(null);
    const patch: SmsSettingsPatch = {};
    if (enabled !== s.debt_enabled) patch.debt_enabled = enabled;
    if (hour !== s.debt_hour) patch.debt_hour = hour;
    if (warning.id !== null && (warning.id !== s.warning_template_id || !sameRoles(warning.roles, s.warning_slots))) {
      patch.warning_template_id = warning.id;
      patch.warning_slots = warning.roles;
    }
    if (lastDay.id !== null && (lastDay.id !== s.last_day_template_id || !sameRoles(lastDay.roles, s.last_day_slots))) {
      patch.last_day_template_id = lastDay.id;
      patch.last_day_slots = lastDay.roles;
    }
    if (Object.keys(patch).length === 0) return setNotice("Hech narsa o'zgarmadi.");
    if (
      patch.debt_enabled === false &&
      !window.confirm("Qarz eslatmasi o'chirilsinmi? Qayta yoqilmaguncha hech qanday eslatma ketmaydi.")
    ) {
      return;
    }
    update.mutate(patch, {
      onSuccess: () => setNotice("Saqlandi."),
      onError: (e) => setError(errorText(e, "Saqlanmadi. Qayta urinib ko'ring.")),
    });
  };

  return (
    <Section
      title="Sozlamalar"
      actions={
        s.updated_at ? (
          <span className="text-[12px] text-ms-fg-3">
            O&apos;zgartirilgan: {dateTime(s.updated_at)}
            {s.updated_by_name ? ` · ${s.updated_by_name}` : ""}
          </span>
        ) : null
      }
    >
      <div className="space-y-3 px-3 py-3">
        {!s.env_enabled ? (
          <Alert tone="warning">
            Serverning asosiy kaliti (SMS_DEBT_WARNINGS_ENABLED) o&apos;chiq — bu yerda nima belgilangan bo&apos;lishidan
            qat&apos;i nazar, hech qanday eslatma ketmaydi. U server muhitida yoqiladi.
          </Alert>
        ) : null}
        {!s.freeze_enabled ? (
          <Alert tone="info">
            lc-up&apos;ning qarz uchun muzlatishi o&apos;chiq, shuning uchun eslatma ham ketmaydi: eslatma muzlatish haqida.
          </Alert>
        ) : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="flex flex-wrap items-end gap-6">
          <Switch
            id={`${uid}-on`}
            label="Qarz eslatmalarini yuborish"
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={!s.env_enabled}
          />
          <Field label="Yuborish vaqti" htmlFor={`${uid}-hour`} hint="Toshkent vaqti; yuborilmaganlari bir va ikki soatdan keyin qayta yuboriladi.">
            <Select id={`${uid}-hour`} selectSize="sm" value={String(hour)} onChange={(e) => setHour(Number(e.target.value))}>
              {DEBT_HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <TemplateChoice
            label={`${days.before} — eslatma`}
            hint={`Oxirgi kundan oldin; lc-up qarzdorlarni ${s.freeze_day}-kuni muzlatadi.`}
            value={warning}
            onChange={setWarning}
            usable={usable}
            savedPattern={s.warning_pattern}
          />
          <TemplateChoice
            label={`${days.last} — oxirgi kun`}
            hint="Muzlatishdan oldingi kun."
            value={lastDay}
            onChange={setLastDay}
            usable={usable}
            savedPattern={s.last_day_pattern}
          />
        </div>

        {/* The debt warning's settings are the SMS settings: changing them is `send_sms`'s. */}
        {maySave ? (
          <div className="flex justify-end">
            <Button size="sm" onClick={save} loading={update.isPending}>
              Saqlash
            </Button>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

function NextDay({
  settings,
  pollUntil,
  onSent,
  onSettled,
}: {
  settings: SmsSettings | undefined;
  /** Until when the list is asked again (0: not now). */
  pollUntil: number;
  onSent: () => void;
  onSettled: () => void;
}) {
  const preview = useDebtPreview("", pollUntil);
  const sendNow = useDebtSendNow();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = preview.data?.to_send;

  // Everything went out: stop asking.
  useEffect(() => {
    if (pollUntil > 0 && left === 0) onSettled();
  }, [pollUntil, left, onSettled]);

  if (preview.isPending) return <Loading />;
  if (preview.isError || !preview.data) {
    return <LoadError what="keyingi eslatma kuni" onRetry={() => void preview.refetch()} />;
  }

  const p = preview.data;
  const isToday = p.day === todayInTashkent();
  const enabled = Boolean(settings && settings.env_enabled && settings.debt_enabled && settings.freeze_enabled);
  const skipped = Object.entries(p.skipped ?? {}).filter(([, n]) => n > 0);

  const allOut = p.to_send === 0 && p.sent_today > 0;

  const onSendNow = () => {
    const at = settings ? ` Soat ${hourLabel(settings.debt_hour)} dagi yuborish ularni o'tkazib yuboradi.` : "";
    if (!window.confirm(`Bugungi qarz eslatmasi hozir ${plural(p.to_send, "talaba")}ga yuborilsinmi (~${money(p.cost)})?${at}`)) {
      return;
    }
    setNotice(null);
    setError(null);
    sendNow.mutate(undefined, {
      onSuccess: () => {
        setNotice("Navbatga qo'yildi — eslatmalar hozir yuborilmoqda. Pastdagi ro'yxat va tarix ular yetib borishi bilan yangilanadi.");
        onSent();
      },
      onError: (e) => setError(paidErrorText(e)),
    });
  };

  return (
    <Section
      title={`Keyingi eslatma kuni · ${dayLabel(p.day)}${p.is_last_day ? " · oxirgi kun" : ""}`}
      actions={
        !isToday ? null : allOut ? (
          <span className="text-[13px] font-medium text-ms-fg">Bugun allaqachon yuborilgan</span>
        ) : (
          <Button
            size="sm"
            onClick={onSendNow}
            loading={sendNow.isPending}
            disabled={!enabled || Boolean(p.blocked) || p.to_send === 0}
          >
            {`Hozir yuborish: ${plural(p.to_send, "talaba")}`}
          </Button>
        )
      }
    >
      <div className="space-y-3 px-3 py-3">
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {p.blocked ? <Alert tone="warning">{p.blocked}</Alert> : null}
        {isToday && !enabled ? (
          <p className="text-[13px] text-ms-fg-3">Eslatma o&apos;chiq, shuning uchun hozir yuborib bo&apos;lmaydi.</p>
        ) : null}
        <p className="text-[13px] tabular-nums text-ms-fg">
          <span className="font-semibold">{plural(p.count, "talaba")}</span>
          {isToday || p.sent_today > 0 ? ` · bugun ${p.sent_today} tasi yuborilgan · ${p.to_send} tasi yuboriladi` : ""}
          {` · ~${money(p.cost)}`}
          {skipped.length > 0 ? (
            <span className="text-ms-fg-3">
              {" "}
              · Chiqarib tashlanganlar: {skipped.map(([reason, n]) => `${skipLabel(reason)}: ${n}`).join(" · ")}
            </span>
          ) : null}
        </p>
        {p.warnings.length === 0 ? (
          <p className="text-[13px] text-ms-fg-3">O&apos;sha kuni hech kim eslatma olmaydi.</p>
        ) : (
          <div className={`${BOX} overflow-x-auto`}>
            <table className={TABLE}>
              <thead>
                <tr>
                  <th className={TH}>Talaba</th>
                  <th className={TH}>Telefon</th>
                  <th className={`${TH} text-right`}>Qarz</th>
                  <th className={TH}>Matn</th>
                  <th className={`${TH} text-right`}>Qismlar</th>
                </tr>
              </thead>
              <tbody>
                {p.warnings.map((w) => (
                  <tr key={w.lcup_student_id} className={TR}>
                    <td className={`${TD} whitespace-nowrap`}>{w.name}</td>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>{w.phone}</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{money(w.debt)}</td>
                    <td className={TD}>
                      <span title={w.text} className="block max-w-[26rem] truncate">
                        {w.text}
                      </span>
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>{w.parts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Section>
  );
}

function History({ pollUntil }: { pollUntil: number }) {
  const runs = useDebtRuns(pollUntil);
  if (runs.isPending) return <Loading />;
  if (runs.isError) return <LoadError what="tarix" onRetry={() => void runs.refetch()} />;
  const rows = runs.data ?? [];

  return (
    <Section title="Tarix · oxirgi 60 kun">
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-[13px] text-ms-fg-3">Hali qarz eslatmasi yuborilmagan.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH}>Kun</th>
                <th className={`${TH} text-right`}>SMS</th>
                <th className={`${TH} text-right`}>Yetkazildi</th>
                <th className={`${TH} text-right`}>Yetkazilmadi</th>
                <th className={`${TH} text-right`}>Boshqa</th>
                <th className={`${TH} text-right`}>Qismlar</th>
                <th className={`${TH} text-right`}>Narx</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const split = splitCounts(r.total, r.by_status);
                return (
                  <tr key={r.run_on} className={TR}>
                    <td className={`${TD} whitespace-nowrap`}>{dayLabel(r.run_on)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{r.total}</td>
                    <td className={`${TD} text-right tabular-nums`}>{split.delivered}</td>
                    <td className={`${TD} text-right tabular-nums`}>{split.notDelivered}</td>
                    <td className={`${TD} text-right tabular-nums`}>{split.other}</td>
                    <td className={`${TD} text-right tabular-nums`}>{r.parts}</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{money(r.cost)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

export function DebtPanel() {
  const settings = useSmsSettings();
  const templates = useSmsTemplates();
  const usable = useMemo(() => (templates.data?.templates ?? []).filter((t) => t.usable), [templates.data]);
  const [pollUntil, setPollUntil] = useState(0);
  const onSent = () => setPollUntil(Date.now() + DEBT_POLL_FOR_MS);
  const onSettled = useCallback(() => setPollUntil(0), []);

  return (
    <div className="space-y-4">
      {templates.isError ? <LoadError what="shablonlar ro'yxati" onRetry={() => void templates.refetch()} /> : null}
      {settings.isPending ? (
        <Loading />
      ) : settings.isError || !settings.data ? (
        <LoadError what="qarz eslatmasi sozlamalari" onRetry={() => void settings.refetch()} />
      ) : (
        <SettingsForm settings={settings.data} usable={usable} />
      )}
      <NextDay settings={settings.data} pollUntil={pollUntil} onSent={onSent} onSettled={onSettled} />
      <History pollUntil={pollUntil} />
    </div>
  );
}

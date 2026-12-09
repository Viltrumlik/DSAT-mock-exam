"use client";

import { useId, useMemo, useState } from "react";

import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { cn } from "@/lib/cn";
import { BALANCE_HOURS, balanceRolesFor, fillsBalanceSlots, startingBalanceRoles } from "../BalancePanel";
import { Alert, Badge, Button, Field, Select, Switch } from "../consoleKit";
import { DEBT_HOURS, TemplateChoice, type Choice } from "../DebtPanel";
import { dateTime, hourLabel } from "../format";
import { BOX, LoadError, Loading, errorText } from "../panelKit";
import type { EskizTemplate, SlotRole, SmsSettings, SmsSettingsPatch, TemplateSlot } from "../smsApi";
import { useSmsSettings, useSmsTemplates, useUpdateSmsSettings } from "../smsHooks";
import { SmsVariables } from "./SmsVariables";

/**
 * Sozlamalar › Avto SMS (lc-up's "Auto SMS", s16): the SMS this centre sends by itself, in lc-up's three columns — the
 * kinds (SMS turi), the chosen kind's text with a sample of what goes out (SMS matni, Yuborilgan sms misoli), and the
 * variables (Tavsif). They are the SMS panel's own automatic messages and are saved through its settings
 * (`/api/sms/admin/settings/`): the debt warning (the days before the freeze, and the last day) and the balance SMS
 * (low balance, frozen for debt). Each pair shares one switch and one hour, as the panel's settings do. The welcome SMS
 * (owner, 2026-12-09) has its own switch and no hour: it goes out within ten minutes of a new student's first payment,
 * 08:00–21:00. A kind cannot be added here as in lc-up: a new automatic SMS is new code. Reading is for whoever sends
 * SMS; saving needs `send_sms`.
 */

export type AutoKind = "warning" | "last_day" | "low" | "frozen" | "welcome";
type Family = "debt" | "balance" | "welcome";

export const AUTO_KINDS: { id: AutoKind; label: string; family: Family; hint: string }[] = [
  { id: "warning", label: "Qarz eslatmasi", family: "debt", hint: "Muzlatishdan oldingi kunlarda har kuni qarzdorlarga." },
  { id: "last_day", label: "Oxirgi kun eslatmasi", family: "debt", hint: "Muzlatishdan oldingi oxirgi kuni qarzdorlarga." },
  { id: "low", label: "Balans kam qolganda", family: "balance", hint: "Balans ikki dars narxidan kam qolganda, bir marta." },
  { id: "frozen", label: "Qarz uchun muzlatilganda", family: "balance", hint: "Akkaunt qarz uchun muzlatilganda, bir marta." },
  {
    id: "welcome",
    label: "Xush kelibsiz (birinchi to'lov)",
    family: "welcome",
    hint: "Yangi talaba birinchi to'lovni qilganda, bir marta: sayt, login va birinchi parol. Paroli bor talabaga yuborilmaydi.",
  },
];

/** A welcome slot is the login or the first password (both digits), or, for words, the student's name. */
export function welcomeRolesFor(slot: TemplateSlot): SlotRole[] {
  return slot.kind === "d" ? ["login", "password"] : ["student", "login", "password"];
}

/** A welcome template holds the login and the password at least: two slots. */
export const fillsWelcomeSlots = (t: Pick<EskizTemplate, "slots">) => t.slots.length >= 2;

/** The slot the server guessed is the student stays; the others are the login, then the password, then the name. */
export function startingWelcomeRoles(t: Pick<EskizTemplate, "slots" | "guessed_roles">): SlotRole[] {
  const left: SlotRole[] = ["login", "password"];
  return t.slots.map((_, i) => (t.guessed_roles[i] === "student" ? "student" : left.shift() ?? "student"));
}

const sameRoles = (a: SlotRole[], b: SlotRole[]) => a.length === b.length && a.every((r, i) => r === b[i]);

/** The kind's template as the settings hold it. */
function savedChoice(s: SmsSettings, kind: AutoKind): Choice {
  switch (kind) {
    case "warning":
      return { id: s.warning_template_id, roles: s.warning_slots };
    case "last_day":
      return { id: s.last_day_template_id, roles: s.last_day_slots };
    case "low":
      return { id: s.low_template_id, roles: s.low_slots };
    case "frozen":
      return { id: s.frozen_template_id, roles: s.frozen_slots };
    case "welcome":
      return { id: s.welcome_template_id, roles: s.welcome_slots };
  }
}

function savedPattern(s: SmsSettings, kind: AutoKind): string {
  return {
    warning: s.warning_pattern,
    last_day: s.last_day_pattern,
    low: s.low_pattern,
    frozen: s.frozen_pattern,
    welcome: s.welcome_pattern,
  }[kind];
}

/** Whether a kind's SMS would go out today, as far as this page can tell, and why not. */
export function kindState(s: SmsSettings, family: Family): { on: boolean; why: string } {
  if (family === "debt") {
    if (!s.env_enabled) return { on: false, why: "Serverda o'chirilgan" };
    if (!s.debt_enabled) return { on: false, why: "O'chirilgan" };
    if (!s.freeze_enabled) return { on: false, why: "lc-up muzlatishi o'chiq" };
    return { on: true, why: `Har kuni ${hourLabel(s.debt_hour)}` };
  }
  if (family === "welcome") {
    if (!s.welcome_env_enabled) return { on: false, why: "Serverda o'chirilgan" };
    if (!s.welcome_enabled) return { on: false, why: "O'chirilgan" };
    if (!s.welcome_pattern) return { on: false, why: "Shablon tanlanmagan" };
    return { on: true, why: "Birinchi to'lovdan keyin" };
  }
  if (!s.balance_env_enabled) return { on: false, why: "Serverda o'chirilgan" };
  if (!s.balance_enabled) return { on: false, why: "O'chirilgan" };
  if (!s.balance_billing_ready) return { on: false, why: "Kassa hali bizniki emas" };
  return { on: true, why: `Har kuni ${hourLabel(s.balance_hour)}` };
}

function KindForm({ s, kind, usable }: { s: SmsSettings; kind: (typeof AUTO_KINDS)[number]; usable: EskizTemplate[] }) {
  const uid = useId();
  const update = useUpdateSmsSettings();
  const maySave = useCan()(P.sendSms);
  const debt = kind.family === "debt";
  const welcome = kind.family === "welcome";
  const savedOn = debt ? s.debt_enabled : welcome ? s.welcome_enabled : s.balance_enabled;
  const savedHour = debt ? s.debt_hour : s.balance_hour;
  const envOn = debt ? s.env_enabled : welcome ? s.welcome_env_enabled : s.balance_env_enabled;
  const [enabled, setEnabled] = useState(savedOn);
  const [hour, setHour] = useState(savedHour);
  const [choice, setChoice] = useState<Choice>(() => savedChoice(s, kind.id));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = savedChoice(s, kind.id);
  const offered = debt ? usable : usable.filter(welcome ? fillsWelcomeSlots : fillsBalanceSlots);

  const save = () => {
    setNotice(null);
    setError(null);
    const patch: SmsSettingsPatch = {};
    if (enabled !== savedOn) patch[debt ? "debt_enabled" : welcome ? "welcome_enabled" : "balance_enabled"] = enabled;
    if (!welcome && hour !== savedHour) patch[debt ? "debt_hour" : "balance_hour"] = hour;
    if (choice.id !== null && (choice.id !== saved.id || !sameRoles(choice.roles, saved.roles))) {
      if (kind.id === "warning") Object.assign(patch, { warning_template_id: choice.id, warning_slots: choice.roles });
      if (kind.id === "last_day") Object.assign(patch, { last_day_template_id: choice.id, last_day_slots: choice.roles });
      if (kind.id === "low") Object.assign(patch, { low_template_id: choice.id, low_slots: choice.roles });
      if (kind.id === "frozen") Object.assign(patch, { frozen_template_id: choice.id, frozen_slots: choice.roles });
      if (kind.id === "welcome") Object.assign(patch, { welcome_template_id: choice.id, welcome_slots: choice.roles });
    }
    if (Object.keys(patch).length === 0) return setNotice("Hech narsa o'zgarmadi.");
    const what = debt ? "Qarz eslatmalari" : welcome ? "Xush kelibsiz SMS" : "Balans SMS";
    if (enabled !== savedOn && !window.confirm(enabled ? `${what} yoqilsinmi?` : `${what} o'chirilsinmi? Qayta yoqilmaguncha hech narsa yuborilmaydi.`)) {
      return;
    }
    update.mutate(patch, {
      onSuccess: () => setNotice("Saqlandi."),
      onError: (e) => setError(errorText(e, "Saqlanmadi. Qayta urinib ko'ring.")),
    });
  };

  return (
    <div className="space-y-3">
      {!envOn ? (
        <Alert tone="warning">
          Serverning asosiy kaliti o&apos;chiq: bu yerda nima belgilangan bo&apos;lishidan qat&apos;i nazar, bu SMS ketmaydi.
        </Alert>
      ) : null}
      {debt && !s.freeze_enabled ? (
        <Alert tone="info">lc-up&apos;ning qarz uchun muzlatishi o&apos;chiq, shuning uchun eslatma ham ketmaydi.</Alert>
      ) : null}
      {kind.family === "balance" && !s.balance_billing_ready ? (
        <Alert tone="info">Balans SMS kassa bizniki bo&apos;lishini va talabalar har dars uchun to&apos;lashini kutmoqda.</Alert>
      ) : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap items-end gap-6">
        <Switch
          id={`${uid}-on`}
          label={debt ? "Qarz eslatmalarini yuborish" : welcome ? "Xush kelibsiz SMS yuborish" : "Balans SMS yuborish"}
          checked={enabled}
          onCheckedChange={setEnabled}
          disabled={!envOn || !maySave}
        />
        {welcome ? null : (
          <Field label="Yuborish vaqti" htmlFor={`${uid}-hour`} hint="Toshkent vaqti.">
            <Select id={`${uid}-hour`} selectSize="sm" value={String(hour)} disabled={!maySave} onChange={(e) => setHour(Number(e.target.value))}>
              {(debt ? DEBT_HOURS : BALANCE_HOURS).map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <p className="text-[12px] text-ms-fg-3">
        {debt
          ? "Kalit va vaqt ikkala qarz eslatmasi uchun bitta."
          : welcome
            ? "To'lovdan keyin 10 daqiqa ichida, faqat 08:00–21:00 oralig'ida yuboriladi; kechasi to'laganga ertalab. Yoqilgandan oldingi to'lovlarga yuborilmaydi."
            : "Kalit va vaqt ikkala balans SMS uchun bitta."}
      </p>

      <TemplateChoice
        label="Shablon"
        hint={kind.hint}
        value={choice}
        onChange={setChoice}
        usable={offered}
        savedPattern={savedPattern(s, kind.id)}
        {...(debt
          ? {}
          : welcome
            ? { rolesFor: welcomeRolesFor, startingRoles: startingWelcomeRoles }
            : { rolesFor: balanceRolesFor, startingRoles: startingBalanceRoles })}
      />

      {maySave ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-ms-fg-3">
            {s.updated_at ? `O'zgartirilgan: ${dateTime(s.updated_at)}${s.updated_by_name ? ` · ${s.updated_by_name}` : ""}` : null}
          </span>
          <Button size="sm" onClick={save} loading={update.isPending}>
            Saqlash
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function AutoSmsSettings() {
  const settings = useSmsSettings();
  const templates = useSmsTemplates();
  const usable = useMemo(() => (templates.data?.templates ?? []).filter((t) => t.usable), [templates.data]);
  const [picked, setPicked] = useState<AutoKind>("warning");
  const kind = AUTO_KINDS.find((k) => k.id === picked) ?? AUTO_KINDS[0];
  const s = settings.data;

  return (
    <div className="flex flex-col gap-5">
      <header className="animate-ms-fade-in">
        <h1 className="text-ms-title text-ms-fg">Avto SMS</h1>
      </header>
      {templates.isError ? <LoadError what="shablonlar ro'yxati" onRetry={() => void templates.refetch()} /> : null}
      {settings.isPending ? (
        <Loading />
      ) : settings.isError || !s ? (
        <LoadError what="avto SMS sozlamalari" onRetry={() => void settings.refetch()} />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
          <section aria-label="SMS turi" className="flex flex-col gap-3">
            <h2 className="text-[20px] font-semibold text-ms-fg">SMS turi</h2>
            <ul className={`${BOX} divide-y divide-ms-line`}>
              {AUTO_KINDS.map((k) => {
                const state = kindState(s, k.family);
                return (
                  <li key={k.id}>
                    <button
                      type="button"
                      aria-pressed={k.id === picked}
                      onClick={() => setPicked(k.id)}
                      className={cn(
                        "ms-transition flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-ms-surface",
                        k.id === picked && "bg-ms-primary-soft",
                      )}
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-[15px] font-medium text-ms-fg">{k.label}</span>
                        <span className="text-[12px] text-ms-fg-3">{state.why}</span>
                      </span>
                      <Badge variant={state.on ? "success" : "neutral"}>{state.on ? "Yoqilgan" : "O'chirilgan"}</Badge>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section aria-label="SMS matni" className="flex flex-col gap-3">
            <h2 className="text-[20px] font-semibold text-ms-fg">SMS matni: {kind.label}</h2>
            <div className={`${BOX} p-4`}>
              <KindForm key={kind.id} s={s} kind={kind} usable={usable} />
            </div>
          </section>
          <SmsVariables />
        </div>
      )}
    </div>
  );
}

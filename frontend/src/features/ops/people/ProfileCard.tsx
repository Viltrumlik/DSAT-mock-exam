"use client";

import { useState, type ReactNode } from "react";
import { Coins, Link2, Mail, Pencil, Phone, Wallet } from "lucide-react";

import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { formatLastSeen } from "@/features/ops/users/peopleColumns";
import { NEW_CAMPAIGN_PATH } from "@/features/ops/sms/smsTabs";
import {
  Badge,
  Button,
  CourseTag,
  DemoBadge,
  Menu,
  balanceVerdict,
  courseLevelOf,
  signedAmount,
  uzMonth,
  verdictText,
  type GlanceFact,
  type MenuItem,
} from "@/features/console/ui";
import { dayText } from "@/features/ops/detail/groupFacts";
import { IconAction, InfoTip } from "@/features/ops/detail/IconAction";
import { formatDateTime, formatPhone } from "./format";
import { ONE_TIME_PASSWORD_ROLES, debtFreezeLift, lcupLinked, ledgerIsOurs, todayFact } from "./PersonHeader";
import type { PersonCore } from "./personApi";
import type { MonthPerformance } from "@/features/classroom/types";

/**
 * The student profile's left card in lc-up's shape (owner 2026-12-02: "elementlar bir-biriga yopishib ketgan …
 * lc-updagidek qiling"): the photo, the name and "ID:", lc-up's two round buttons (⋯ and the coins) on the right; one
 * row of figures as pills — the balance (signed, tinted — `view_money` only) and the coins; the facts as bold-label
 * rows; then one row of icon actions — ✎ edit, ✉ SMS, the wallet for Take payment, History. Where a figure comes from,
 * or why an action is closed, is said by its ⓘ or its tooltip, never as a line in the card. Nothing here is fetched:
 * it is the page's own payload.
 */

export type ProfileActions = {
  busy: boolean;
  /** ✎: the account and parent forms (the old Overview), in a sheet. */
  onEdit?: () => void;
  /** Take payment / refund / adjustment, when the viewer may and the ledger takes money. */
  onPay?: (kind: "payment" | "refund" | "adjust") => void;
  refundOpen?: boolean;
  adjustOpen?: boolean;
  /** Why Take payment is shown but closed ("Hozircha to'lovlar lc-up'da kiritiladi."): its tooltip. */
  payClosedReason?: string | null;
  /** Shown only with `take_payment`. */
  canTakePayment: boolean;
  /** `view_money`: the balance (the server leaves lc-up's money out without it too). */
  canMoney: boolean;
  canSms: boolean;
  /** The coins well's ✎ (the shop's permission, `events_shop`). */
  onEditCoins?: () => void;
  onAddToGroup?: () => void;
  /** lc-up's "Lid tarixi" button: opens the History tab. */
  onHistory?: () => void;
  /** Account actions (`mayChangeAccount`). */
  onToggleFreeze?: () => void;
  onOneTimePassword?: () => void;
  onRevoke?: () => void;
  onDelete?: () => void;
};

function Photo({ person }: { person: PersonCore }) {
  const name = person.name || person.username;
  return person.avatar_url ? (
    // eslint-disable-next-line @next/next/no-img-element -- a signed media URL, not a static asset
    <img src={person.avatar_url} alt={name} className="size-16 shrink-0 rounded-[16px] object-cover" />
  ) : (
    <span
      role="img"
      aria-label="Rasm yo'q"
      className="grid size-16 shrink-0 place-items-center rounded-[16px] bg-ms-surface-2 text-ms-fg-3"
    >
      <Icon name="image" size="lg" />
    </span>
  );
}

/**
 * The states worth seeing beside the name — only those that are not the usual: a freeze, DEMO, an open one-time
 * password, never signed in. An ordinary active account says nothing (lc-up's card has no "Active" chip).
 */
function StateBadges({ person }: { person: PersonCore }) {
  const otp = person.one_time_password;
  const badges = [
    person.frozen_reason === "debt" ? (
      <Badge key="frozen" tone="frozen" icon="snow">Qarz uchun muzlatilgan</Badge>
    ) : person.is_frozen ? (
      <Badge key="frozen" tone="frozen" icon="snow">Admin tomonidan muzlatilgan</Badge>
    ) : null,
    person.is_demo_only ? <DemoBadge key="demo" /> : null,
    otp ? (
      <Badge key="otp" tone={otp.locked ? "critical" : "attention"} icon="key">
        {otp.locked ? "Bir martalik parol bloklangan" : `Bir martalik parol · ${dayText(otp.expires_at)} gacha`}
      </Badge>
    ) : null,
    person.last_seen ? null : <Badge key="never" tone="neutral">Hech qachon kirmagan</Badge>,
  ].filter(Boolean);
  if (!badges.length) return null;
  return <div className="flex flex-wrap gap-2">{badges}</div>;
}

/** A frozen account, said in words: what still works and what lifts it. */
function FrozenNote({ person }: { person: PersonCore }) {
  if (!person.is_frozen) return null;
  const debt = person.frozen_reason === "debt";
  return (
    <div className="flex gap-2.5 rounded-ms-ctl bg-ms-frozen-soft px-3.5 py-3 text-[14px] leading-5 text-ms-frozen-fg">
      <Icon name="ms-freeze" size="sm" className="mt-0.5" />
      <p>
        {debt
          ? `Darsga kela oladi, lekin uy vazifasi va mocklarni ocha olmaydi. ${debtFreezeLift(person)}`
          : "Admin akkauntni muzdan chiqarmaguncha kirish yopiq qoladi."}
      </p>
    </div>
  );
}

/** lc-up's pill for a figure: the balance red below zero, green above; the coins amber. */
const PILL = {
  critical: "bg-ms-critical-soft text-ms-critical-fg shadow-[inset_0_0_0_1px_var(--ms-critical-line)]",
  positive: "bg-ms-positive-soft text-ms-positive-fg shadow-[inset_0_0_0_1px_var(--ms-positive-line)]",
  neutral: "bg-ms-surface-2 text-ms-fg shadow-[inset_0_0_0_1px_var(--ms-border)]",
  coins: "bg-ms-attention-soft text-ms-attention-fg shadow-[inset_0_0_0_1px_var(--ms-attention-line)]",
} as const;

function FigurePill({ tone, children }: { tone: keyof typeof PILL; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-7 items-center rounded-full px-2.5 text-[15px] font-semibold tabular-nums leading-none", PILL[tone])}>
      {children}
    </span>
  );
}

/** Where the balance comes from, said in its ⓘ rather than under it. */
function balanceSource(person: PersonCore): string {
  const lcup = person.lcup;
  if (!lcup) return "";
  const from = ledgerIsOurs(person)
    ? "Markaz kassasidagi balans, har to'lovda yangilanadi."
    : `lc-up'dagi balans. Oxirgi yangilanish: ${formatDateTime(lcup.updated_at)}.`;
  return lcup.exempt ? `${from} Qarz uchun muzlatilmaydi.` : from;
}

/** lc-up's figures row: "−153,846 balans (so'm)" · "120 ta tanga". */
function Figures({ person, canMoney }: { person: PersonCore; canMoney: boolean }) {
  const lcup = canMoney ? person.lcup : null;
  const coins = person.coins;
  if (!lcup && (coins === null || coins === undefined)) return null;
  const verdict = lcup ? balanceVerdict(lcup.balance) : undefined;
  return (
    <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
      {lcup ? (
        <span data-testid="balance" className="inline-flex items-center gap-2">
          <FigurePill tone={verdict === "critical" || verdict === "positive" ? verdict : "neutral"}>{lcup.balance === null ? "—" : signedAmount(lcup.balance)}</FigurePill>
          <span className="text-[14px] text-ms-fg-2">balans (so&apos;m)</span>
          <InfoTip text={balanceSource(person)} />
        </span>
      ) : null}
      {coins !== null && coins !== undefined ? (
        <span data-testid="coins" className="inline-flex items-center gap-2">
          <FigurePill tone="coins">{signedAmount(coins)}</FigurePill>
          <span className="text-[14px] text-ms-fg-2">ta tanga</span>
        </span>
      ) : null}
    </div>
  );
}

/** One of lc-up's bold-label rows: "Telefon raqam: +998 …". */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
      <dt className="text-[14px] font-semibold text-ms-fg">{label}:</dt>
      <dd className="m-0 min-w-0 break-words text-[14px] text-ms-fg-2">{children}</dd>
    </div>
  );
}

/** What the month's performance is made of, said in its ⓘ: "Davomat 92 % (11 / 12 dars) · Uy vazifa 82 % (8 ta)". */
export function performanceTip(p: MonthPerformance): string {
  const attendance = p.attendance_rate === null ? "Davomat: hali dars yo'q" : `Davomat ${Math.round(p.attendance_rate)} % (${p.attended} / ${p.lessons} dars)`;
  const homework =
    p.homework_rate === null ? "Uy vazifa: muddati o'tgani yo'q" : `Uy vazifa ${Math.round(p.homework_rate)} % (${p.homework_count} ta)`;
  return `${attendance} · ${homework}. Performans = davomat 50 % + uy vazifa 50 %, shu oy, guruhga qo'shilgan kundan.`;
}

/** The month's performance as one bold-label row; below 60 red, below 80 amber — the figure only. */
function PerformanceFact({ performance }: { performance: MonthPerformance }) {
  const rate = performance.rate;
  const tone = rate === null ? undefined : rate < 60 ? "critical" : rate < 80 ? "attention" : undefined;
  const month = uzMonth(Number(performance.month.slice(5, 7)));
  return (
    <Fact label={`Performans (${month})`}>
      <span className="inline-flex items-center gap-1.5">
        <span data-testid="performance" className={cn("tabular-nums", tone ? verdictText(tone) : undefined)}>
          {rate === null ? "—" : `${Math.round(rate)} %`}
        </span>
        <InfoTip text={performanceTip(performance)} />
      </span>
    </Fact>
  );
}

/** A glance fact's tone as text colour: only a verdict is coloured. */
const toneText = (tone: GlanceFact["tone"]) =>
  tone === "positive" || tone === "attention" || tone === "critical" ? verdictText(tone) : undefined;

const SUBJECT_LABEL: Record<string, string> = { math: "Math", english: "English", both: "Ikkalasi" };

function targetsText(sat: PersonCore["sat"]): string {
  const parts = [
    sat.target_english != null ? `EN ${sat.target_english}` : null,
    sat.target_math != null ? `Math ${sat.target_math}` : null,
    sat.target_score != null ? `Jami ${sat.target_score}` : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

/** The facts under "+ More information": only those the account has. */
function moreFacts(person: PersonCore): { label: string; value: ReactNode }[] {
  const out: { label: string; value: ReactNode }[] = [];
  if (person.username) out.push({ label: "Login", value: `@${person.username}` });
  if (person.email) out.push({ label: "Email", value: `${person.email}${person.email_verified ? " · tasdiqlangan" : " · tasdiqlanmagan"}` });
  out.push({ label: "Telegram", value: person.telegram_linked ? "Bog'langan" : "Bog'lanmagan" });
  out.push({ label: "lc-up yaratgan", value: person.lcup_created ? "Ha" : "Yo'q" });
  if (person.sat.exam_date) out.push({ label: "SAT imtihon sanasi", value: dayText(person.sat.exam_date) });
  const targets = targetsText(person.sat);
  if (targets) out.push({ label: "Maqsadlar", value: `${targets} · talaba belgilagan` });
  if (person.subject) out.push({ label: "Fan", value: SUBJECT_LABEL[person.subject] ?? person.subject });
  if (person.past_groups.length) out.push({ label: "Oldingi guruhlar", value: person.past_groups.map((g) => g.name).join(", ") });
  return out;
}

export function ProfileCard({
  person,
  actions,
  tags,
}: {
  person: PersonCore;
  actions: ProfileActions;
  /** The student's tags (Sozlamalar › Teglar), fetched by their own part (`features/office/StudentTags`). */
  tags?: ReactNode;
}) {
  const [more, setMore] = useState(false);
  const name = person.name || person.username;
  const today = person.glance?.today?.length ? todayFact(person) : null;
  const callPhone = person.parent?.phone || person.phone;
  const extra = moreFacts(person);
  const canOtp = ONE_TIME_PASSWORD_ROLES.has(person.role);
  const smsHref = `${NEW_CAMPAIGN_PATH}?student=${person.id}`;

  const menu: MenuItem[] = [];
  if (actions.onEdit) menu.push({ label: "Tahrirlash", icon: "pencil", onSelect: actions.onEdit });
  if (actions.onAddToGroup) menu.push({ label: "Guruhga qo'shish", icon: "userplus", onSelect: actions.onAddToGroup });
  if (actions.canSms) menu.push({ label: "SMS", icon: "msg", href: smsHref });
  if (actions.refundOpen && actions.onPay) menu.push({ label: "To'lovni qaytarish", icon: "undo", onSelect: () => actions.onPay?.("refund") });
  if (actions.adjustOpen && actions.onPay) menu.push({ label: "Tuzatish", icon: "wallet", onSelect: () => actions.onPay?.("adjust") });
  const account: MenuItem[] = [];
  if (actions.onToggleFreeze) account.push({ label: person.is_frozen ? "Muzdan chiqarish" : "Muzlatish", icon: "snow", onSelect: actions.onToggleFreeze });
  if (actions.onOneTimePassword && canOtp) {
    account.push(
      person.phone
        ? { label: "Bir martalik parol", icon: "key", onSelect: actions.onOneTimePassword }
        : { label: "Bir martalik parol", icon: "key", disabledReason: "Avval telefon raqamini qo'shing" },
    );
  }
  if (actions.onRevoke) account.push({ label: "Hamma qurilmalardan chiqarish", icon: "logout", onSelect: actions.onRevoke });
  if (actions.onDelete) account.push({ label: "Akkauntni o'chirish", icon: "trash", danger: true, onSelect: actions.onDelete });
  const items: MenuItem[] = menu.length && account.length ? [...menu, "separator", ...account] : [...menu, ...account];
  const payReason = actions.payClosedReason || (actions.onPay ? null : "Hozir to'lov qabul qilib bo'lmaydi.");

  return (
    <aside aria-label="Talaba" className="flex min-w-0 flex-col gap-6 rounded-ms-card border border-ms-border bg-ms-card p-6">
      {/* The person: photo, name, ID — lc-up's ⋯ and coins as two round buttons on the right. */}
      <div className="flex items-start gap-4">
        <Photo person={person} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-1">
          <h1 className="min-w-0 break-words text-[20px] font-semibold leading-[26px] text-ms-fg">{name}</h1>
          <span className="flex items-center gap-1.5 text-[14px] text-ms-fg-2">
            <span>
              <b className="font-semibold text-ms-fg">ID:</b> {person.id}
            </span>
            {lcupLinked(person) ? <InfoTip icon={Link2} text="lc-up bilan bog'langan" /> : null}
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-center gap-2">
          {items.length ? <Menu label="Boshqa amallar" variant="subtle" items={items} disabled={actions.busy} /> : null}
          {actions.onEditCoins && person.coins !== null && person.coins !== undefined ? (
            <IconAction round icon={Coins} label="Tangalarni tahrirlash" onClick={actions.onEditCoins} />
          ) : null}
        </div>
      </div>

      <StateBadges person={person} />
      <FrozenNote person={person} />
      <Figures person={person} canMoney={actions.canMoney} />

      <dl className="m-0 flex flex-col gap-3.5">
        <Fact label="Telefon raqam">{person.phone ? <span className="tabular-nums">{formatPhone(person.phone)}</span> : "—"}</Fact>
        {person.parent?.name || person.parent?.phone ? (
          <Fact label="Ota-ona">
            {[person.parent.name, person.parent.phone ? formatPhone(person.parent.phone) : ""].filter(Boolean).join(" · ")}
          </Fact>
        ) : null}
        {person.groups.length ? (
          <Fact label={person.groups.length === 1 ? "Guruh" : "Guruhlar"}>
            <span className="flex flex-wrap gap-1.5">
              {person.groups.map((g) => (
                <CourseTag key={g.id} level={courseLevelOf(g.level, g.name)} size="sm">
                  {g.name}
                </CourseTag>
              ))}
            </span>
          </Fact>
        ) : (
          <Fact label="Guruh">Hech qaysi guruhda emas</Fact>
        )}
        {tags ? <Fact label="Teglar">{tags}</Fact> : null}
        {today ? (
          <Fact label="Bugun">
            <span className={toneText(today.tone)}>{today.value}</span>
            {today.sub ? <span> · {today.sub}</span> : null}
          </Fact>
        ) : null}
        {person.glance?.performance ? <PerformanceFact performance={person.glance.performance} /> : null}
        <Fact label="Oxirgi faollik">{formatLastSeen(person.last_seen)}</Fact>
        <Fact label="Talaba qo'shilgan sana">{dayText(person.date_joined)}</Fact>
        {more
          ? extra.map((f) => (
              <Fact key={f.label} label={f.label}>
                {f.value}
              </Fact>
            ))
          : null}
      </dl>

      {extra.length ? (
        <button
          type="button"
          aria-expanded={more}
          onClick={() => setMore((v) => !v)}
          className="-mt-2 self-start text-[14px] font-medium text-ms-primary-text hover:underline"
        >
          {more ? "− Kamroq ma'lumot" : "+ Ko'proq ma'lumot"}
        </button>
      ) : null}

      {/* lc-up's action row: each action as its icon, then History. */}
      <div className="flex flex-wrap items-center gap-2 border-t border-ms-line pt-5">
        {actions.onEdit ? <IconAction icon={Pencil} label="Talabani tahrirlash" onClick={actions.onEdit} /> : null}
        {actions.canSms ? <IconAction icon={Mail} label="SMS yuborish" href={smsHref} /> : null}
        {actions.canTakePayment ? (
          <IconAction icon={Wallet} label="To'lov qabul qilish" reason={payReason} onClick={() => actions.onPay?.("payment")} />
        ) : null}
        {callPhone ? (
          <span className="md:hidden">
            <IconAction
              icon={Phone}
              label={person.parent?.phone ? "Ota-onaga qo'ng'iroq" : "Qo'ng'iroq qilish"}
              href={`tel:+${callPhone.replace(/\D/g, "")}`}
            />
          </span>
        ) : null}
        {actions.onHistory ? (
          <Button size="sm" variant="secondary" icon="history" className="ml-auto" onClick={actions.onHistory}>
            Tarix
          </Button>
        ) : null}
      </div>
    </aside>
  );
}

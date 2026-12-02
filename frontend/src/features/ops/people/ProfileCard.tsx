"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";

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
  buttonClass,
  courseLevelOf,
  signedAmount,
  verdictText,
  type GlanceFact,
  type MenuItem,
} from "@/features/console/ui";
import { dayText } from "@/features/ops/detail/groupFacts";
import { formatDateTime, formatPhone } from "./format";
import { ONE_TIME_PASSWORD_ROLES, debtFreezeLift, lcupLinked, ledgerIsOurs, todayFact } from "./PersonHeader";
import type { PersonCore } from "./personApi";

/**
 * The student profile's left card (StudentProfile board, lc-up structure, 22 Nov 2026): the photo, the name with
 * its ✎, the ID and the day the account was added, the balance (signed, tinted by its verdict — `view_money` only),
 * the coins when the student has a wallet, the desk's actions — Take payment, SMS, and lc-up's ⋮ items that exist
 * here — then the facts lc-up lists under them. Nothing here is fetched: it is the page's own payload.
 */

export type ProfileActions = {
  busy: boolean;
  /** ✎: the account and parent forms (the old Overview), in a sheet. */
  onEdit?: () => void;
  /** Take payment / refund / adjustment, when the viewer may and the ledger takes money. */
  onPay?: (kind: "payment" | "refund" | "adjust") => void;
  refundOpen?: boolean;
  adjustOpen?: boolean;
  /** Why Take payment is shown but closed ("O'tishgacha to'lovlar lc-up'da kiritiladi."). */
  payClosedReason?: string | null;
  /** Shown only with `take_payment`. */
  canTakePayment: boolean;
  /** `view_money`: the balance (the server leaves lc-up's money out without it too). */
  canMoney: boolean;
  canSms: boolean;
  /** The coins well's ✎ (the shop's permission, `events_shop`). */
  onEditCoins?: () => void;
  onAddToGroup?: () => void;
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

function StateBadges({ person }: { person: PersonCore }) {
  const otp = person.one_time_password;
  return (
    <div className="flex flex-wrap gap-1.5">
      {person.frozen_reason === "debt" ? (
        <Badge tone="frozen" icon="snow">Qarz uchun muzlatilgan</Badge>
      ) : person.is_frozen ? (
        <Badge tone="frozen" icon="snow">Admin tomonidan muzlatilgan</Badge>
      ) : (
        <Badge tone="positive" dot>Faol</Badge>
      )}
      {person.is_demo_only ? <DemoBadge /> : null}
      {lcupLinked(person) ? <Badge tone="line" icon="link">lc-up bog&apos;langan</Badge> : null}
      {otp ? (
        <Badge tone={otp.locked ? "critical" : "attention"} icon="key">
          {otp.locked ? "Bir martalik parol bloklangan" : `Bir martalik parol · ${dayText(otp.expires_at)} gacha`}
        </Badge>
      ) : null}
      {person.last_seen ? null : <Badge tone="neutral">Hech qachon kirmagan</Badge>}
    </div>
  );
}

/** A frozen account, said in words: what still works and what lifts it. */
function FrozenNote({ person }: { person: PersonCore }) {
  if (!person.is_frozen) return null;
  const debt = person.frozen_reason === "debt";
  return (
    <div className="flex gap-2.5 rounded-ms-ctl bg-ms-frozen-soft px-3.5 py-3 text-[14px] text-ms-frozen-fg">
      <Icon name="ms-freeze" size="sm" className="mt-0.5" />
      <p>
        <b>{debt ? "Qarz uchun muzlatilgan." : "Admin tomonidan muzlatilgan."}</b>{" "}
        {debt
          ? `Darsga kela oladi, lekin uy vazifasi va mocklarni ocha olmaydi. ${debtFreezeLift(person)}`
          : "Admin akkauntni muzdan chiqarmaguncha kirish yopiq qoladi."}
      </p>
    </div>
  );
}

function BalanceWell({ person }: { person: PersonCore }) {
  const lcup = person.lcup;
  if (!lcup) return null;
  const balance = lcup.balance;
  const verdict = balanceVerdict(balance);
  const tint = verdict === "critical" ? "bg-ms-critical-soft" : verdict === "positive" ? "bg-ms-positive-soft" : "bg-ms-surface";
  return (
    <div data-testid="balance" className={cn("flex flex-col gap-1 rounded-ms-ctl px-4 py-3.5", tint)}>
      <span className={cn("flex items-center gap-1.5 text-[13px] font-medium", verdict ? verdictText(verdict) : "text-ms-fg-2")}>
        <Icon name="wallet" size="sm" />
        Balans, so&apos;m
      </span>
      <span className={cn("text-[24px] font-bold leading-8 tabular-nums md:text-[22px]", verdictText(verdict))}>
        {balance === null ? "—" : signedAmount(balance)}
      </span>
      <span className="text-[12.5px] text-ms-fg-3">
        {/* The ledger is never behind; lc-up's balance is as of its last sync. */}
        {ledgerIsOurs(person) ? "Kassa · yangi" : `lc-up · yangilangan: ${formatDateTime(lcup.updated_at)}`}
        {lcup.exempt ? " · qarz uchun muzlatilmaydi" : ""}
      </span>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-[14px] text-ms-fg-3">{label}</dt>
      <dd className="m-0 min-w-0 break-words text-[14px] text-ms-fg">{children}</dd>
    </>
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

export function ProfileCard({ person, actions }: { person: PersonCore; actions: ProfileActions }) {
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

  return (
    <aside aria-label="Talaba" className="flex min-w-0 flex-col gap-[18px] rounded-ms-card border border-ms-border bg-ms-card p-[22px] md:max-w-[380px] md:flex-[1_1_320px]">
      <div className="flex items-center gap-3.5">
        <Photo person={person} />
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="flex items-center gap-1 text-[20px] font-bold leading-[26px] text-ms-fg">
            <span className="min-w-0 break-words">{name}</span>
            {actions.onEdit ? <Button variant="ghost" size="sm" icon="pencil" aria-label="Talabani tahrirlash" onClick={actions.onEdit} /> : null}
          </h1>
          <span className="text-[13px] text-ms-fg-3">
            ID {person.id} · qo&apos;shilgan: {dayText(person.date_joined)}
          </span>
        </div>
      </div>
      <StateBadges person={person} />
      <FrozenNote person={person} />
      {actions.canMoney ? <BalanceWell person={person} /> : null}
      {person.coins !== null && person.coins !== undefined ? (
        <div className="relative rounded-ms-ctl bg-ms-surface px-3 py-2.5">
          {actions.onEditCoins ? (
            <Button variant="ghost" size="sm" icon="pencil" aria-label="Tangalarni tahrirlash" className="absolute right-1.5 top-1.5" onClick={actions.onEditCoins} />
          ) : null}
          <div className="text-[13px] text-ms-fg-3">Tangalar</div>
          <div className="text-[20px] font-semibold tabular-nums text-ms-fg">{signedAmount(person.coins)}</div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {actions.canTakePayment ? (
            <Button
              variant="primary"
              icon="ms-paid"
              className="w-full md:w-auto md:flex-1"
              disabled={Boolean(actions.payClosedReason) || !actions.onPay}
              onClick={() => actions.onPay?.("payment")}
            >
              To&apos;lov qabul qilish
            </Button>
          ) : null}
          {callPhone ? (
            <a href={`tel:+${callPhone.replace(/\D/g, "")}`} className={buttonClass({ className: "flex-1 md:hidden" })}>
              <Icon name="phone" />
              {person.parent?.phone ? "Ota-onaga qo'ng'iroq" : "Qo'ng'iroq qilish"}
            </a>
          ) : null}
          {actions.canSms ? (
            <>
              <Link href={smsHref} className={buttonClass({ className: "flex-1 md:hidden" })}>
                <Icon name="msg" />
                SMS
              </Link>
              <Link href={smsHref} aria-label="SMS yuborish" title="SMS yuborish" className={buttonClass({ square: true, className: "max-md:hidden" })}>
                <Icon name="msg" />
              </Link>
            </>
          ) : null}
          {items.length ? <Menu label="Boshqa amallar" variant="secondary" items={items} disabled={actions.busy} /> : null}
        </div>
        {actions.canTakePayment && actions.payClosedReason ? <p className="text-[12.5px] text-ms-fg-3">{actions.payClosedReason}</p> : null}
      </div>

      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-2.5">
        <Fact label="Telefon">{person.phone ? <span className="tabular-nums">{formatPhone(person.phone)}</span> : "—"}</Fact>
        {person.parent?.name || person.parent?.phone ? (
          <Fact label="Ota-ona">
            {[person.parent.name, person.parent.phone ? formatPhone(person.parent.phone) : ""].filter(Boolean).join(" · ")}
          </Fact>
        ) : null}
        {person.groups.length ? (
          <Fact label={person.groups.length === 1 ? "Guruh" : "Guruhlar"}>
            <span className="flex flex-wrap gap-1">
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
        {today ? (
          <Fact label="Bugun">
            <span className={toneText(today.tone)}>{today.value}</span>
            {today.sub ? <span className="text-ms-fg-3"> · {today.sub}</span> : null}
          </Fact>
        ) : null}
        <Fact label="Oxirgi faollik">{formatLastSeen(person.last_seen)}</Fact>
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
          className="self-start text-[14px] font-medium text-ms-primary-text hover:underline"
        >
          {more ? "− Kamroq ma'lumot" : "+ Ko'proq ma'lumot"}
        </button>
      ) : null}
    </aside>
  );
}

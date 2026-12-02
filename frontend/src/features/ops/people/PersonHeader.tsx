"use client";

import type { ReactNode } from "react";

import { roleLabelUz } from "@/features/console/person";
import { formatDate, formatLastSeen } from "@/features/ops/users/peopleColumns";
import { Avatar, Badge, Button, DemoBadge, HeaderCard, Menu, groupDigits, uzNumber, type GlanceFact } from "@/features/console/ui";
import type { Tone as VerdictTone } from "@/features/console/ui";
import type { Tone } from "./Fieldset";
import { formatPhone } from "./format";
import type { PersonCore } from "./personApi";

/**
 * Who this is, at the top of every tab (design handoff v0.3, DataDisplay · Header card; PR 10a): the photo
 * (owner, 2026-10-15: "studentning ma'lumotlari yonida doim rasmi ham ko'rinib turishi kerak"), the name, how
 * to reach them, what they are and what state the account is in — then the glance facts, which answer the
 * desk's two questions first ("Did he come today?", "Does he owe?"), a notice that explains a frozen account
 * in words, and the tab row at the card's foot. The everyday actions are buttons; the rare and destructive
 * ones sit behind ⋯.
 */

/** Roles that may be given a one-time password here (users.views_people_detail.ONE_TIME_PASSWORD_ROLES). */
export const ONE_TIME_PASSWORD_ROLES = new Set(["student", "public_student", "teacher", "support_teacher"]);

/**
 * Green from 85 %, amber from 60 %, red below — the same reading for attendance and homework. Red is kept for
 * a real problem: with amber starting at 70 a 64 % attendance and 2 of 3 homeworks turned the whole glance red,
 * and red that is everywhere stops being read.
 */
export function rateTone(rate: number | null | undefined): Tone {
  if (rate == null) return "neutral";
  if (rate >= 85) return "success";
  if (rate >= 60) return "warning";
  return "danger";
}

/** The same reading in the console's verdict words. */
export function rateVerdict(rate: number | null | undefined): VerdictTone | undefined {
  if (rate == null) return undefined;
  return rate >= 85 ? "positive" : rate >= 60 ? "attention" : "critical";
}

const MARK: Record<string, { word: string; tone: VerdictTone }> = {
  PRESENT: { word: "Keldi", tone: "positive" },
  LATE: { word: "Kechikdi", tone: "attention" },
  ABSENT: { word: "Kelmadi", tone: "critical" },
  EXCUSED: { word: "Sababli", tone: "neutral" },
};

/** "Did he come today?" — the first class meeting today, and how many more. */
export function todayFact(person: PersonCore): GlanceFact {
  const today = person.glance?.today ?? [];
  if (!today.length) return { label: "Bugun", value: "Dars yo'q", sub: person.groups.length ? "bugun guruhlarida dars yo'q" : "guruhda emas" };
  const first = today[0];
  const mark = first.status ? MARK[first.status] : null;
  const where = [first.class_name, first.lesson_time ? `dars ${first.lesson_time}` : ""].filter(Boolean).join(" · ");
  return {
    label: "Bugun",
    value: mark ? mark.word : "Hali belgilanmagan",
    tone: mark?.tone,
    sub: today.length > 1 ? `${where} · yana ${today.length - 1} ta` : where,
  };
}

/** Whether the centre's own ledger holds the money (leaving lc-up, 1 Dec 2026): its money block then carries the
 * billing `rule` (`billing.reads.student_finance`), and payments are entered here. */
export function ledgerIsOurs(person: PersonCore): boolean {
  return Boolean(person.lcup?.rule || person.ledger?.payments_open);
}

/** Linked to a student in lc-up. Once the ledger is ours, someone made in the console has money but no link. */
export function lcupLinked(person: PersonCore): boolean {
  return person.lcup?.lcup_student_id != null;
}

/** What lifts a debt freeze: lc-up recording the payment while lc-up keeps the money, a payment here after it. */
export function debtFreezeLift(person: PersonCore): string {
  return person.lcup && !ledgerIsOurs(person)
    ? "lc-up to'lovni yozganda muzlatish ochiladi."
    : "To'lov qarzni yopganda muzlatish ochiladi.";
}

/** "Does he owe?" — the balance, lc-up's or the ledger's once it holds the money: a debt in so'm, or paid up. */
export function moneyFact(person: PersonCore): GlanceFact {
  if (!person.lcup) return { label: "Balans", value: "—", sub: "lc-up'ga bog'lanmagan" };
  const source = ledgerIsOurs(person) ? "kassa balansi" : "lc-up balansi";
  const balance = person.lcup.balance;
  if (balance !== null && balance < 0) {
    return { label: "Qarzi bor", value: groupDigits(String(Math.round(-balance))), unit: "so'm", tone: "critical", sub: person.lcup.exempt ? `${source} · qarz uchun muzlatilmaydi` : source };
  }
  return { label: "Balans", value: balance === null ? "—" : "To'langan", tone: balance === null ? undefined : "positive", sub: source };
}

function facts(person: PersonCore): GlanceFact[] {
  const seen: GlanceFact = { label: "Oxirgi faollik", value: formatLastSeen(person.last_seen), sub: `Qo'shilgan: ${formatDate(person.date_joined)}` };
  const g = person.glance;
  if (person.staff) {
    const w = person.staff.workload;
    return [
      { label: "Guruhlar", value: w.classes },
      { label: "Talabalar", value: w.students },
      { label: "Tekshirish kerak", value: w.to_review, tone: w.to_review > 0 ? "attention" : "positive", sub: w.to_review > 0 ? "topshiriqlar kutmoqda" : "hammasi tekshirilgan" },
      seen,
    ];
  }
  if (person.section === "public") {
    return [
      { label: "Mock imtihonlar", value: g?.mocks_taken ?? 0, sub: "topshirilgan" },
      { label: "Oxirgi mock", value: g?.last_mock_total != null ? uzNumber(g.last_mock_total) : "—", sub: g?.last_mock_total ? "umumiy ball" : "hali yo'q" },
      person.lcup ? moneyFact(person) : { label: "Qo'shilgan", value: formatDate(person.date_joined) },
      { ...seen, sub: person.lcup ? seen.sub : undefined },
    ];
  }
  const rate = g?.attendance_rate ?? null;
  return [
    todayFact(person),
    moneyFact(person),
    {
      label: "Davomat",
      value: rate == null ? "—" : `${Math.round(rate)} %`,
      tone: rateVerdict(rate),
      sub: rate == null ? "hali belgilanmagan" : `${person.groups.length} ta guruhda`,
    },
    seen,
  ];
}

function notice(person: PersonCore) {
  if (person.frozen_reason === "debt") {
    return {
      tone: "frozen" as const,
      icon: "ms-freeze" as const,
      title: "Qarz uchun muzlatilgan.",
      body: `Darsga kela oladi, lekin uy vazifasi va mocklarni ocha olmaydi. ${debtFreezeLift(person)}`,
    };
  }
  if (person.is_frozen) {
    return { tone: "frozen" as const, icon: "ms-freeze" as const, title: "Admin tomonidan muzlatilgan.", body: "Admin akkauntni muzdan chiqarmaguncha kirish yopiq qoladi." };
  }
  return undefined;
}

function badges(person: PersonCore): ReactNode {
  const otp = person.one_time_password;
  const role =
    person.section === "students" ? "Talaba" : person.section === "public" ? "Ommaviy foydalanuvchi" : roleLabelUz({ role: person.role }) || person.role;
  return (
    <>
      <Badge tone={person.section === "public" ? "info" : "neutral"} icon="user">{role}</Badge>
      {person.is_demo_only ? <DemoBadge /> : null}
      {person.frozen_reason === "debt" ? (
        <Badge tone="frozen" icon="snow">Qarz uchun muzlatilgan</Badge>
      ) : person.is_frozen ? (
        <Badge tone="frozen" icon="snow">Admin tomonidan muzlatilgan</Badge>
      ) : (
        <Badge tone="positive" dot>Faol</Badge>
      )}
      {lcupLinked(person) ? <Badge tone="line" icon="link">lc-up bog&apos;langan</Badge> : null}
      {otp ? (
        <Badge tone={otp.locked ? "critical" : "attention"} icon="key">
          {otp.locked ? "Bir martalik parol bloklangan" : `Bir martalik parol · ${formatDate(otp.expires_at)} gacha`}
        </Badge>
      ) : null}
      {person.last_seen ? null : <Badge tone="neutral">Hech qachon kirmagan</Badge>}
    </>
  );
}

function meta(person: PersonCore): ReactNode[] {
  const out: ReactNode[] = [];
  if (person.username) out.push(`@${person.username}`);
  if (person.phone) out.push(formatPhone(person.phone));
  if (person.email) {
    const [user, ...domain] = person.email.split("@");
    // A break allowed before the "@" only, so a phone splits "name" from "@domain".
    out.push(
      <span className="break-words">
        {user}
        <wbr />
        {domain.length ? `@${domain.join("@")}` : ""}
      </span>,
    );
  }
  if (person.parent?.name || person.parent?.phone) {
    out.push(`Ota-ona: ${[person.parent.name, person.parent.phone ? formatPhone(person.parent.phone) : ""].filter(Boolean).join(" · ")}`);
  }
  return out;
}

export function PersonHeader({
  person,
  busy,
  mayChange,
  onToggleFreeze,
  onOneTimePassword,
  onRevoke,
  onDelete,
  children,
}: {
  person: PersonCore;
  busy: boolean;
  /** Whether the viewer may change this account (`mayChangeAccount`): without it the actions are not offered. */
  mayChange: boolean;
  onToggleFreeze: () => void;
  onOneTimePassword: () => void;
  onRevoke: () => void;
  onDelete: () => void;
  /** The tab row, at the card's foot. */
  children?: ReactNode;
}) {
  const canOtp = ONE_TIME_PASSWORD_ROLES.has(person.role);
  return (
    <HeaderCard
      avatar={<Avatar name={person.name || person.username} src={person.avatar_url} size="lg" frozen={person.is_frozen} />}
      title={person.name || person.username}
      badges={badges(person)}
      meta={meta(person)}
      actions={
        !mayChange ? undefined : (
          <>
            {canOtp ? (
              <Button icon="key" disabled={busy || !person.phone} title={person.phone ? undefined : "Avval telefon raqamini qo'shing"} onClick={onOneTimePassword}>
                Bir martalik parol
              </Button>
            ) : null}
            <Button variant={person.is_frozen ? "primary" : "secondary"} icon="snow" disabled={busy} onClick={onToggleFreeze}>
              {person.is_frozen ? "Muzdan chiqarish" : "Muzlatish"}
            </Button>
            <Menu
              label="Boshqa amallar"
              disabled={busy}
              items={[
                { label: "Hamma qurilmalardan chiqarish", icon: "logout", onSelect: onRevoke },
                { label: "Akkauntni o'chirish", icon: "trash", danger: true, onSelect: onDelete },
              ]}
            />
          </>
        )
      }
      facts={facts(person)}
      notice={notice(person)}
    >
      {children}
    </HeaderCard>
  );
}

"use client";

import { useState } from "react";
import { CalendarClock, Receipt, ShieldAlert, Wallet } from "lucide-react";
import { uzMoney, type BadgeTone } from "@/features/console/ui";
import { Fieldset, Pill, Row, StatTile, SubHeading, Table, Td, WIDE_ONLY, type Tone } from "../Fieldset";
import { formatDateTime, formatDay } from "../format";
import type { PersonLcup } from "../personApi";

/** lc-up's side of a learner: what they owe, what they pay each month, and every payment. Read-only — lc-up is the ledger. */

const PAYMENTS_SHOWN = 10;

function linkLabel(status: string): string {
  if (status === "confirmed" || status === "auto") return "Bog'langan";
  if (status === "created") return "lc-up yaratgan";
  return status ? status.replace(/_/g, " ") : "—";
}

const PROMPT_LABELS: Record<string, string> = {
  pending: "So'ralgan, hali javob yo'q",
  confirmed: "Tasdiqlangan",
  not_me: "O'zi emasligini aytgan",
  superseded: "Almashtirilgan",
};

const KIND: Record<string, { label: string; tone: BadgeTone }> = {
  payment: { label: "To'lov", tone: "positive" },
  refund: { label: "Qaytarish", tone: "attention" },
  extra: { label: "Qo'shimcha", tone: "info" },
};

/**
 * What the debt freeze does to this learner, said as it is: "Muzlatilmagan" in green beside a
 * 650 000 so'm debt read as all clear, when the freeze was switched off — or about to act.
 */
export function freezeTile(
  lcup: PersonLcup,
  owes: boolean,
  today: number,
): { value: string; tone: Tone; sub: string } {
  const day = lcup.freeze_day;
  const perLesson = lcup.rule === "lesson";
  if (lcup.frozen_for_debt)
    return { value: "Muzlatilgan", tone: "warning", sub: perLesson ? "balans noldan past" : `${day}-sanadan keyin to'lanmagan` };
  if (lcup.exempt) return { value: "Muzlatishdan ozod", tone: "info", sub: "qarz uchun muzlatilmaydi" };
  if (!lcup.freeze_on) return { value: "O'chirilgan", tone: "neutral", sub: "hech kim qarz uchun muzlatilmaydi" };
  if (!owes) return { value: "Muzlatilmagan", tone: "success", sub: "qarz yo'q" };
  if (perLesson) return { value: "Keyingi tekshiruvda muzlatiladi", tone: "danger", sub: "balans noldan past" };
  if (today >= day) return { value: "Keyingi sinxronda muzlatiladi", tone: "danger", sub: `${day}-sanadan keyin ham qarzdor` };
  return { value: `${day}-sanada muzlatiladi`, tone: "warning", sub: "shu kungacha to'lanmasa" };
}

export function LcupSection({ lcup }: { lcup: PersonLcup }) {
  const [showAll, setShowAll] = useState(false);
  const payments = showAll ? lcup.payments : lcup.payments.slice(0, PAYMENTS_SHOWN);
  const owes = lcup.balance != null && lcup.balance < 0;

  return (
    <Fieldset title="lc-up va to'lovlar" icon={Wallet} tone={owes ? "danger" : "success"} description="lc-up'dan, markaz kassasi">
      <div className="grid gap-3 sm:grid-cols-3">
        {lcup.balance == null ? (
          <StatTile label="Balans" value="—" icon={Wallet} sub="lc-up aytmagan" />
        ) : owes ? (
          <StatTile label="Qarzi bor" value={uzMoney(-lcup.balance!)} icon={Wallet} tone="danger" sub={`yangilangan: ${formatDateTime(lcup.updated_at)}`} />
        ) : (
          <StatTile label="Balans" value="To'langan" icon={Wallet} tone="success" sub={`yangilangan: ${formatDateTime(lcup.updated_at)}`} />
        )}
        <StatTile
          label="Oylik to'lov"
          value={uzMoney(lcup.monthly_cost)}
          icon={CalendarClock}
          tone="primary"
          sub={lcup.groups.map((g) => g.name).join(", ") || "faol guruh yo'q"}
        />
        <StatTile label="Qarz muzlatish" icon={ShieldAlert} {...freezeTile(lcup, owes, new Date().getDate())} />
      </div>

      <div className="mt-5">
        <Row label="Bog'lanish">
          <Pill tone={lcup.status === "created" ? "info" : "neutral"}>{linkLabel(lcup.status)}</Pill>
        </Row>
        <Row label="lc-up ID">
          <span className="tabular-nums">{lcup.lcup_student_id}</span>
        </Row>
        <Row label="Telefon so'rovi">{lcup.phone_prompt ? (PROMPT_LABELS[lcup.phone_prompt] ?? lcup.phone_prompt) : "—"}</Row>
      </div>

      <div className="mt-6">
        <SubHeading>
          <span className="inline-flex items-center gap-1.5">
            <Receipt aria-hidden className="h-3.5 w-3.5" />
            To&apos;lovlar
          </span>
        </SubHeading>
        {lcup.payments.length === 0 ? (
          <p className="rounded-ms-ctl bg-ms-surface px-4 py-3 text-ms-fg-2">Hali to&apos;lov yo&apos;q.</p>
        ) : (
          <>
            {/* A phone keeps Date and Amount (a refund's "−" says its kind); the badge needs the room. */}
            <Table head={["Sana", { label: "Turi", className: WIDE_ONLY }, { label: "Summa", className: "text-right" }, { label: "Oy", className: WIDE_ONLY }, { label: "Guruh", className: WIDE_ONLY }]}>
              {payments.map((p) => {
                const kind = KIND[p.kind] ?? { label: p.kind, tone: "neutral" as BadgeTone };
                return (
                  <tr key={p.id}>
                    <Td className="tabular-nums text-ms-fg-3">{formatDay(p.date)}</Td>
                    <Td className={WIDE_ONLY}>
                      <Pill tone={kind.tone}>{kind.label}</Pill>
                    </Td>
                    <Td className={`text-right font-semibold tabular-nums ${p.kind === "refund" ? "text-ms-attention-fg" : "text-ms-fg"}`}>
                      {p.kind === "refund" ? "−" : ""}
                      {uzMoney(p.amount)}
                    </Td>
                    <Td className={`${WIDE_ONLY} tabular-nums text-ms-fg-3`}>{p.month || "—"}</Td>
                    <Td className={`${WIDE_ONLY} max-w-[12rem] truncate text-ms-fg-3`}>{p.group || "—"}</Td>
                  </tr>
                );
              })}
            </Table>
            {lcup.payments.length > PAYMENTS_SHOWN ? (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="mt-3 text-sm font-medium text-ms-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ms-ring"
              >
                {showAll ? "Kamroq ko'rsatish" : `Hammasini ko'rsatish (${lcup.payments.length})`}
              </button>
            ) : null}
          </>
        )}
      </div>
    </Fieldset>
  );
}

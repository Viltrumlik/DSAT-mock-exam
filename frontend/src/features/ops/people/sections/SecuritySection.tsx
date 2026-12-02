"use client";

import { KeyRound, Monitor, ShieldCheck, Smartphone } from "lucide-react";
import { formatDate, formatLastSeen } from "@/features/ops/users/peopleColumns";
import { buttonClass } from "@/features/console/ui";
import { Fieldset, PartBody, Pill, Row, SubHeading, Table, Td, WIDE_ONLY } from "../Fieldset";
import { describeDevice } from "../device";
import { formatDateTime, formatPhone } from "../format";
import { ONE_TIME_PASSWORD_ROLES } from "../PersonHeader";
import { usePersonPart, type PersonCore, type PersonSecurity } from "../personApi";

/**
 * How the account signs in, the one-time password if one is open, and every device signed in now.
 * "Log out everywhere" is in the header's More menu.
 */

const PHONE_OS = /iOS|Android/;

function OneTimePasswordCard({ person, onOneTimePassword }: { person: PersonCore; onOneTimePassword: () => void }) {
  const otp = person.one_time_password;
  const lastFour = person.phone.replace(/\D/g, "").slice(-4);
  return (
    <div
      className={
        otp
          ? "flex flex-col gap-3 rounded-[16px] border border-ms-attention-line bg-ms-attention-soft p-4 sm:flex-row sm:items-center sm:justify-between"
          : "flex flex-col gap-3 rounded-[16px] border border-ms-border p-4 sm:flex-row sm:items-center sm:justify-between"
      }
    >
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-ms-fg">
          <KeyRound aria-hidden className="h-4 w-4 text-ms-primary-text" />
          Bir martalik parol
          {otp ? (
            <Pill tone={otp.locked ? "critical" : otp.used ? "info" : "attention"}>
              {otp.locked ? "Noto'g'ri urinishlardan keyin bloklangan" : otp.used ? "Ishlatilgan — parol tanlanmoqda" : "Ishlatilishini kutmoqda"}
            </Pill>
          ) : null}
        </p>
        <p className="text-sm text-ms-fg-3">
          {otp
            ? `${formatPhone(person.phone)} va ${lastFour} bilan kiradi, so'ng yangi parol tanlaydi. ${formatDate(otp.expires_at)} gacha.`
            : "Parolini unutdimi? Uni olib tashlang: bir marta telefon raqami va uning oxirgi to'rt raqami bilan kiradi, so'ng yangisini tanlaydi."}
        </p>
      </div>
      <button
        type="button"
        onClick={onOneTimePassword}
        disabled={!person.phone}
        title={person.phone ? undefined : "Avval telefon raqamini qo'shing"}
        className={buttonClass({ size: "sm" })}
      >
        {otp ? "Yangisini berish" : "Bir martalik parol berish"}
      </button>
    </div>
  );
}

export function SecuritySection({
  id,
  person,
  onOneTimePassword,
}: {
  id: number;
  person?: PersonCore;
  onOneTimePassword?: () => void;
}) {
  const query = usePersonPart<PersonSecurity>(id, "security");
  return (
    <Fieldset title="Xavfsizlik" icon={ShieldCheck} tone="info" description="Qanday kiradi va hozir qayerda kirgan">
      <PartBody
        query={query}
        isEmpty={() => false}
        render={(d) => (
          <div className="space-y-6">
            <div>
              <Row label="Telegram">
                {d.telegram_linked ? <Pill tone="positive">Bog&apos;langan</Pill> : <Pill tone="line">Bog&apos;lanmagan</Pill>}
              </Row>
              <Row label="Email tasdiqlangan">
                {d.email_verified ? <Pill tone="positive">Ha</Pill> : <Pill tone="attention">Yo&apos;q</Pill>}
              </Row>
              <Row label="Parol o'zgartirilgan">{d.last_password_change ? formatDate(d.last_password_change) : "Hech qachon"}</Row>
            </div>

            {person && onOneTimePassword && ONE_TIME_PASSWORD_ROLES.has(person.role) ? (
              <OneTimePasswordCard person={person} onOneTimePassword={onOneTimePassword} />
            ) : null}

            <div>
              <SubHeading>Kirgan qurilmalar</SubHeading>
              {d.sessions.length === 0 ? (
                <p className="rounded-ms-ctl bg-ms-surface px-4 py-3 text-ms-fg-2">Kirgan qurilma yo&apos;q</p>
              ) : (
                <Table head={["Qurilma", { label: "IP", className: WIDE_ONLY }, { label: "Kirgan vaqti", className: WIDE_ONLY }, "Oxirgi faollik"]}>
                  {d.sessions.map((s) => {
                    const name = describeDevice(s.device);
                    const Icon = PHONE_OS.test(name) ? Smartphone : Monitor;
                    return (
                      <tr key={s.id}>
                        <Td className="max-w-[12rem] truncate font-medium sm:max-w-[20rem]">
                          <span className="inline-flex items-center gap-2">
                            <Icon aria-hidden className="h-4 w-4 shrink-0 text-ms-fg-3" />
                            <span title={s.device || undefined}>{name}</span>
                          </span>
                        </Td>
                        <Td className={`${WIDE_ONLY} tabular-nums text-ms-fg-3`}>{s.ip || "—"}</Td>
                        <Td className={`${WIDE_ONLY} tabular-nums text-ms-fg-3`}>{formatDateTime(s.created_at)}</Td>
                        <Td className="tabular-nums text-ms-fg-3">
                          {s.last_seen_at ? formatLastSeen(s.last_seen_at) : "—"}
                        </Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </div>
          </div>
        )}
      />
    </Fieldset>
  );
}

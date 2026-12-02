"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import { cn } from "@/lib/cn";
import type { BadgeTone } from "@/features/console/ui";
import { Fieldset, PartBody, Pill, Table, Td, TONE_TEXT, WIDE_ONLY } from "@/features/ops/people/Fieldset";
import {
  classroomKeys,
  removeTelegramMember,
  serverReason,
  useClassroomPart,
  type ClassroomTelegram,
  type ClassroomTelegramMember,
} from "../classroomsApi";

const STATUS: Record<ClassroomTelegramMember["status"], { label: string; tone: BadgeTone }> = {
  JOINED: { label: "Guruhda", tone: "positive" },
  PENDING: { label: "Taklif yuborilgan", tone: "info" },
  LEFT: { label: "Chiqib ketgan", tone: "neutral" },
  REMOVED: { label: "Chiqarilgan", tone: "neutral" },
};

/**
 * The class Telegram group (plan 2026-10-16): who is in it, which of them the bot looks after by
 * itself, who is frozen — and a Remove for the people the bot never will (members from before it
 * who have not signed in, accounts it cannot place). The owner's decision: those are the admin's
 * to remove by hand, once.
 */
export function TelegramSection({ id }: { id: number }) {
  const query = useClassroomPart<ClassroomTelegram>(id, "telegram");
  const qc = useQueryClient();
  const { push } = useToast();
  const [busy, setBusy] = useState<number | null>(null);

  const remove = async (m: ClassroomTelegramMember) => {
    setBusy(m.id);
    try {
      await removeTelegramMember(id, m.id);
      push({ tone: "success", message: `${m.name || m.telegram_display_name || "Foydalanuvchi"} Telegram guruhidan chiqarildi.` });
    } catch (e: unknown) {
      push({ tone: "error", message: serverReason(e, "Telegram uni guruhdan chiqarmadi.") });
    } finally {
      // Reload on a refusal too: a 409 can follow a changed row (someone already out is now marked REMOVED).
      await qc.invalidateQueries({ queryKey: classroomKeys.part(id, "telegram") });
      setBusy(null);
    }
  };

  return (
    <Fieldset title="Telegram" icon={Send} description="Guruhning Telegram guruhi: unda kimlar bor va bot kimni nazorat qiladi">
      <PartBody
        query={query}
        isEmpty={() => false}
        render={(d) =>
          !d.configured ? (
            <p className="text-sm text-ms-fg-3">
              {"Bu guruh uchun Telegram guruhi belgilanmagan. Botni guruhga admin qilib qo'shing (taklif qilish + bloklash huquqlari), u yerda /chatid yuboring va ID'ni guruh formasiga qo'ying."}
            </p>
          ) : (
            <>
              {d.health?.problem ? (
                <p className={cn("mb-4 text-sm font-medium", TONE_TEXT.danger)}>{d.health.problem}</p>
              ) : null}
              <p className="mb-4 text-sm text-ms-fg-3">
                {d.counts.in_group == null ? "Guruhda nechta kishi borligi noma'lum" : `${d.counts.in_group} kishi guruhda (bot va adminlar bilan)`} ·{" "}
                {d.counts.known} tasi MasterSAT akkaunti · {d.counts.managed} tasini bot nazorat qiladi · {d.counts.frozen_in_group} tasi muzlatilgan
              </p>
              <Table head={["Shaxs", { label: "Telegram", className: WIDE_ONLY }, "Holat", ""]}>
                {d.members.map((m) => (
                  <tr key={m.id}>
                    <Td wrap className="font-medium">
                      {m.name || <span className="text-ms-fg-3">MasterSAT akkaunti emas</span>}
                      {m.frozen ? (
                        <span className="ml-2 inline-block">
                          <Pill tone={m.frozen_for_debt ? "critical" : "frozen"}>{m.frozen_for_debt ? "Muzlatilgan — qarz" : "Muzlatilgan"}</Pill>
                        </span>
                      ) : null}
                    </Td>
                    <Td className={WIDE_ONLY}>
                      {m.telegram_username ? `@${m.telegram_username}` : m.telegram_display_name || "—"}
                    </Td>
                    <Td>
                      <Pill tone={STATUS[m.status].tone}>{STATUS[m.status].label}</Pill>
                      {m.status === "JOINED" && !m.managed ? (
                        <span className="ml-2 text-xs text-ms-fg-3">bot chiqarmaydi</span>
                      ) : null}
                    </Td>
                    <Td>
                      {m.status === "JOINED" ? (
                        <button
                          type="button"
                          disabled={busy === m.id}
                          onClick={() => remove(m)}
                          className={cn("text-sm font-medium hover:underline disabled:opacity-50", TONE_TEXT.danger)}
                        >
                          Olib tashlash
                        </button>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </Table>
            </>
          )
        }
      />
    </Fieldset>
  );
}

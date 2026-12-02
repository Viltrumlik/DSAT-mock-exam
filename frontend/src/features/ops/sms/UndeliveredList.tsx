"use client";

import { useMemo, useState } from "react";

import { useToast } from "@/components/ui";
import { dateTime, money } from "./format";
import { OperatorDot, StatusPill } from "./look";
import { LoadError, Loading, Section, TABLE, TD, TEXT_BUTTON, TH, TR, paidErrorText } from "./panelKit";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import type { SmsMessage } from "./smsApi";
import { useResendMessages, useSmsMessages } from "./smsHooks";

/**
 * What did not arrive — not delivered, refused, or eskiz never reached — with Resend, one at a time
 * or ticked together (plan 2026-11-01-sms-v2). Every resend is paid, so it asks first with the count
 * and the price, and the request is never retried. A delivered SMS is never in this list.
 */

export type UndeliveredFilter = { from?: string; to?: string; campaign?: number; automation?: number };

const PAGE = { q: "", o: "", page: 1, pageSize: 50 };
/** Why a debt warning that did not arrive has no Resend: its text names its day. */
const NOT_NOW = "Qarz eslatmasi faqat o'z kunida va eslatma yoqilgan bo'lsa qayta yuboriladi: matnda kun ko'rsatilgan, talaba esa o'shandan beri to'lagan bo'lishi mumkin.";

/**
 * Resend with the panel's one rule for paid sends: ask first with the count and the price, never
 * retry, and say how it went. The list and the journal's drawer both use it.
 */
export function useConfirmedResend(pricePerPart: number) {
  const resend = useResendMessages();
  const toast = useToast();
  const send = (targets: SmsMessage[], onDone?: () => void) => {
    // Never a paid send without its price in the question.
    if (!targets.length || resend.isPending || pricePerPart <= 0) return;
    const cost = targets.reduce((sum, m) => sum + m.parts * pricePerPart, 0);
    if (!window.confirm(`${targets.length} ta SMS qayta yuborilsinmi, ~${money(cost)}?`)) return;
    resend.mutate(
      targets.map((m) => m.id),
      {
        onSuccess: (result) => {
          onDone?.();
          toast({
            tone: "success",
            title: `${result.queued.length} ta SMS qayta yuborilmoqda`,
            description: result.not_resendable.length ? `${result.not_resendable.length} tasining holati allaqachon o'zgargan.` : undefined,
          });
        },
        onError: (e) => toast({ tone: "danger", title: "Qayta yuborilmadi", description: paidErrorText(e) }),
      },
    );
  };
  return { send, isPending: resend.isPending };
}

export function UndeliveredList({
  filter,
  pricePerPart,
  emptyText = "Bu davrdagi hamma SMS yetib bordi.",
}: {
  filter: UndeliveredFilter;
  pricePerPart: number;
  /** What an empty list means where it is shown. */
  emptyText?: string;
}) {
  const filters = useMemo(() => {
    const out: Record<string, string> = { resendable: "1" };
    for (const [key, value] of Object.entries(filter)) if (value !== undefined && value !== "") out[key] = String(value);
    return out;
  }, [filter]);
  const list = useSmsMessages({ ...PAGE, filters });
  const resend = useConfirmedResend(pricePerPart);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  // Resending is a send (`send_sms`); whoever only sends debt warnings reads this list.
  const mayResend = useCan()(P.sendSms);
  const canResend = (m: SmsMessage) => mayResend && m.can_resend;

  const rows = list.data?.results ?? [];
  const open = rows.filter(canResend);
  const chosen = open.filter((m) => picked.has(m.id));
  const send = (targets: SmsMessage[]) => resend.send(targets, () => setPicked(new Set()));

  const toggle = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  let body;
  if (list.isPending) {
    body = <div className="px-3 py-3"><Loading /></div>;
  } else if (list.isError || !list.data) {
    body = <div className="p-2"><LoadError what="yetib bormaganlar ro'yxati" onRetry={() => void list.refetch()} /></div>;
  } else if (!rows.length) {
    body = <p className="px-3 py-3 text-[13px] text-ms-fg-3">{emptyText}</p>;
  } else {
    body = (
      <>
        <table className={`${TABLE} hidden sm:table`}>
          <thead>
            <tr>
              <th className={`${TH} w-8`}>
                <input
                  type="checkbox"
                  aria-label="Barchasini tanlash"
                  disabled={!open.length}
                  checked={open.length > 0 && chosen.length === open.length}
                  onChange={() => setPicked(chosen.length === open.length ? new Set() : new Set(open.map((m) => m.id)))}
                />
              </th>
              <th className={TH}>Talaba</th>
              <th className={TH}>Manba</th>
              <th className={TH}>Telefon</th>
              <th className={TH}>Sabab</th>
              <th className={TH}>Yuborilgan</th>
              <th className={TH} />
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className={TR}>
                <td className={TD}>
                  <input
                    type="checkbox"
                    aria-label={`Tanlash: ${m.user?.name || m.phone}`}
                    disabled={!canResend(m)}
                    checked={picked.has(m.id)}
                    onChange={() => toggle(m.id)}
                  />
                </td>
                <td className={TD}>{m.user?.name || <span className="text-ms-fg-3">—</span>}</td>
                <td className={`${TD} max-w-[14rem] truncate`}>{m.source.label}</td>
                <td className={TD}>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <OperatorDot operator={m.operator} />
                    {m.phone}
                  </span>
                </td>
                <td className={TD}><StatusPill message={m} /></td>
                <td className={`${TD} text-ms-fg-3`}>{dateTime(m.created_at)}</td>
                <td className={`${TD} text-right`}>
                  {canResend(m) ? (
                    <button type="button" className={TEXT_BUTTON} disabled={resend.isPending} onClick={() => send([m])}>
                      Qayta yuborish
                    </button>
                  ) : (
                    <span className="text-[12px] text-ms-fg-3" title={NOT_NOW}>
                      Faqat o&apos;z kunida
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="divide-y divide-ms-line sm:hidden">
          {rows.map((m) => (
            <li key={m.id} className="flex items-start gap-2 px-3 py-2 text-[13px]">
              <input
                type="checkbox"
                aria-label={`Tanlash: ${m.user?.name || m.phone} (telefonda)`}
                className="mt-1"
                disabled={!canResend(m)}
                checked={picked.has(m.id)}
                onChange={() => toggle(m.id)}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-medium">{m.user?.name || m.phone}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill message={m} />
                  <OperatorDot operator={m.operator} />
                  <span className="text-ms-fg-3">{m.source.label}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <Section
      title={`Yetib bormadi${list.data ? ` (${list.data.count})` : ""}`}
      actions={
        chosen.length ? (
          <button type="button" className={TEXT_BUTTON} disabled={resend.isPending} onClick={() => send(chosen)}>
            {`${chosen.length} tasini qayta yuborish`}
          </button>
        ) : null
      }
    >
      {body}
    </Section>
  );
}

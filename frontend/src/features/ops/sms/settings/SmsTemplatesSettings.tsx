"use client";

import { useState } from "react";
import { FileText } from "lucide-react";

import { useToast } from "@/components/ToastProvider";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { EmptyRow } from "@/features/console/ui";
import { Badge, Button } from "../consoleKit";
import { templateBadge } from "../format";
import { BOX, LoadError, Loading, TABLE, TD, TH, TR, errorText } from "../panelKit";
import { useSmsTemplates, useSyncTemplates } from "../smsHooks";
import { SubmitTemplateModal } from "../SubmitTemplateModal";
import { NameCell } from "../TemplatesPanel";
import { SmsVariables } from "./SmsVariables";

/**
 * Sozlamalar › SMS shablonlar (lc-up's "SMS shablonlar ro'yxati", s15): the eskiz templates the SMS panel already keeps
 * (`/api/sms/admin/templates/`, the same list as /ops/sms › Shablonlar), in lc-up's four columns — T/R, Nomi, Izoh (the
 * text as it was written), Holati — with lc-up's Tavsif beside them. "Shablon yaratish" sends a new text to eskiz for
 * moderation (the panel's own form). Reading is for whoever sends SMS; naming, creating and refreshing need `send_sms`,
 * as the API says. Templates eskiz no longer lists are left out.
 */
export function SmsTemplatesSettings() {
  const templates = useSmsTemplates();
  const sync = useSyncTemplates();
  const { push } = useToast();
  const manage = useCan()(P.sendSms);
  const [submitting, setSubmitting] = useState(false);
  const rows = (templates.data?.templates ?? []).filter((t) => t.status !== "gone");

  const refresh = () =>
    sync.mutate(undefined, {
      onSuccess: (r) => push({ tone: "success", message: `Shablonlar yangilandi: jami ${r.total} ta.` }),
      onError: (e) => push({ tone: "error", message: errorText(e, "eskizga ulanib bo'lmadi. Qayta urinib ko'ring.") }),
    });

  return (
    <div className="flex flex-col gap-5">
      <header className="animate-ms-fade-in flex flex-wrap items-center gap-3">
        <h1 className="text-ms-title text-ms-fg">SMS shablonlar ro&apos;yxati</h1>
        <span className="flex-1" />
        {manage ? (
          <>
            <Button size="sm" variant="secondary" onClick={refresh} loading={sync.isPending}>
              eskizdan yangilash
            </Button>
            <Button size="sm" onClick={() => setSubmitting(true)}>
              <FileText className="h-4 w-4" aria-hidden />
              Shablon yaratish
            </Button>
          </>
        ) : null}
      </header>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        {templates.isPending ? (
          <Loading />
        ) : templates.isError ? (
          <LoadError what="shablonlar" onRetry={() => void templates.refetch()} />
        ) : (
          <div className={`${BOX} overflow-x-auto`}>
            <table className={TABLE}>
              <caption className="sr-only">SMS shablonlar ro&apos;yxati</caption>
              <thead>
                <tr>
                  <th scope="col" className={`${TH} w-14`}>T/R</th>
                  <th scope="col" className={TH}>Nomi</th>
                  <th scope="col" className={TH}>Izoh</th>
                  <th scope="col" className={TH}>Holati</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? <EmptyRow colSpan={4} /> : null}
                {rows.map((t, i) => {
                  const badge = templateBadge(t.status);
                  return (
                    <tr key={t.eskiz_id} className={`${TR} align-top`}>
                      <td className={`${TD} tabular-nums text-ms-fg-3`}>{i + 1}.</td>
                      <td className={`${TD} whitespace-nowrap font-semibold`}>{manage ? <NameCell t={t} /> : t.label}</td>
                      <td className={TD}>
                        <span className="block max-w-[28rem] whitespace-pre-wrap break-words">{t.original || t.pattern}</span>
                      </td>
                      <td className={TD}>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <SmsVariables />
      </div>

      {submitting ? <SubmitTemplateModal onClose={() => setSubmitting(false)} /> : null}
    </div>
  );
}

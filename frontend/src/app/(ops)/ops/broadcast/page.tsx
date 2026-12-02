"use client";

/**
 * Broadcast: one announcement to a whole audience, in every inbox it reaches (owner, 2026-10-13:
 * "Xabar yuborishda tanlash" — the learning center's students and the public learners are two
 * audiences now, and the sender picks).
 *
 * super_admin only, like the endpoint: a broadcast cannot be recalled once phones have buzzed,
 * so the page asks for a review that names the audience before anything goes out.
 *
 * In the console's look (design handoff v0.3): a card, the console's fields and buttons, the
 * review as a soft primary panel. The words, the review step and the call are the page's own.
 */

import { useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { Button, uzCount } from "@/features/console/ui";
import { OpsPageHeader } from "@/features/ops/OpsPageHeader";
import { AREA, CheckRow, FormField, Notice, Panel } from "@/features/ops/settings/settingsParts";
import { CONTROL } from "@/features/questionsAdmin/questionLook";
import {
  notificationsApi,
  type BroadcastAudience,
  type BroadcastPayload,
  type BroadcastResult,
} from "@/features/notifications/notificationsApi";
import { useMe } from "@/hooks/useMe";
import { formatApiErrorForToast } from "@/lib/apiError";

const AUDIENCES: { value: BroadcastAudience; label: string }[] = [
  { value: "centre_students", label: "Markaz talabalari" },
  { value: "public_students", label: "Ommaviy foydalanuvchilar" },
  { value: "all_students", label: "Barcha talabalar" },
  { value: "teachers", label: "O'qituvchilar" },
  { value: "staff", label: "Xodimlar" },
  { value: "all", label: "Hamma" },
];

const TITLE_MAX = 160;
const BODY_MAX = 400;

const audienceLabel = (value: BroadcastAudience) => AUDIENCES.find((a) => a.value === value)?.label ?? value;

export default function BroadcastPage() {
  const { me } = useMe();
  const role = String((me as { role?: string; is_superuser?: boolean } | undefined)?.role ?? "").toLowerCase();
  const isSuperAdmin = role === "super_admin" || Boolean((me as { is_superuser?: boolean } | undefined)?.is_superuser);

  const [audience, setAudience] = useState<BroadcastAudience>("centre_students");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [push, setPush] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState<BroadcastResult | null>(null);

  if (!isSuperAdmin) {
    return (
      <div className="flex flex-col gap-5">
        <OpsPageHeader section="E'lon yuborish" title="E'lon yuborish" />
        <Notice tone="info">E&apos;lonni faqat super admin yubora oladi.</Notice>
      </div>
    );
  }

  const review = () => {
    setFailure(null);
    setSent(null);
    if (!title.trim()) {
      setTitleError("Xabarga sarlavha yozing.");
      return;
    }
    setTitleError(null);
    setReviewing(true);
  };

  const send = async () => {
    setSending(true);
    setFailure(null);
    const payload: BroadcastPayload = { title: title.trim(), audience, push };
    if (body.trim()) payload.body = body.trim();
    if (link.trim()) payload.link_url = link.trim();
    try {
      setSent(await notificationsApi.broadcast(payload));
      setReviewing(false);
      setTitle("");
      setBody("");
      setLink("");
      setPush(false);
    } catch (err) {
      // The message stays as typed: a failed send must not cost the sender their words.
      setFailure(formatApiErrorForToast(err));
      setReviewing(false);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <OpsPageHeader
        section="E'lon yuborish"
        title="E'lon yuborish"
        description="Bitta e'lon butun auditoriyaga. U yetib borgan har bir kishining bildirishnomalariga tushadi va uni qaytarib olib bo'lmaydi."
      />

      <Panel title={"Yangi e'lon"} icon="ms-broadcast" className="max-w-3xl">
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <FormField label="Kimga" htmlFor="broadcast-audience">
            <select
              id="broadcast-audience"
              className={CONTROL}
              value={audience}
              disabled={reviewing}
              onChange={(e) => setAudience(e.target.value as BroadcastAudience)}
            >
              {AUDIENCES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField
            label="Sarlavha"
            htmlFor="broadcast-title"
            required
            error={titleError ?? undefined}
            hint={`${TITLE_MAX} ta belgigacha.`}
          >
            <input
              id="broadcast-title"
              className={CONTROL}
              value={title}
              maxLength={TITLE_MAX}
              disabled={reviewing}
              aria-invalid={titleError ? true : undefined}
              onChange={(e) => setTitle(e.target.value)}
            />
          </FormField>
          <FormField label="Xabar" htmlFor="broadcast-body" hint={`Ixtiyoriy. ${BODY_MAX} ta belgigacha.`}>
            <textarea
              id="broadcast-body"
              className={AREA}
              rows={3}
              value={body}
              maxLength={BODY_MAX}
              disabled={reviewing}
              onChange={(e) => setBody(e.target.value)}
            />
          </FormField>
          <FormField label="Havola" htmlFor="broadcast-link" hint="Ixtiyoriy. Saytdagi sahifa, masalan /events.">
            <input
              id="broadcast-link"
              className={CONTROL}
              value={link}
              placeholder="/events"
              disabled={reviewing}
              onChange={(e) => setLink(e.target.value)}
            />
          </FormField>
          <CheckRow id="broadcast-push" checked={push} disabled={reviewing} onChange={setPush}>
            Telefon va brauzerlarga push-bildirishnoma sifatida ham yuborish
          </CheckRow>

          {failure ? <Notice tone="danger">{failure}</Notice> : null}
          {sent ? (
            <Notice tone="success">
              Yuborildi: {uzCount(sent.recipients, "kishi")}
              {sent.notified !== sent.recipients ? ` (${sent.notified} tasida bildirishnomalar yoqilgan)` : ""}.
            </Notice>
          ) : null}

          {reviewing ? (
            <div className="animate-ms-fade-in flex flex-col gap-3 rounded-ms-ctl border border-ms-primary-soft-2 bg-ms-primary-soft p-4">
              <p className="flex items-start gap-2.5 text-[15px] leading-[22px] text-ms-fg">
                <Icon name="send" size="sm" className="mt-[3px] text-ms-primary-text" />
                <span className="min-w-0">
                  <span className="font-semibold">“{title.trim()}”</span> yuborilsinmi? Kimga:{" "}
                  <span className="font-semibold">{audienceLabel(audience)}</span>
                  {push ? ", push-bildirishnoma bilan" : ""}. Uni qaytarib olib bo&apos;lmaydi.
                </span>
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" disabled={sending} onClick={() => setReviewing(false)}>
                  Orqaga
                </Button>
                <Button variant="primary" icon="send" state={sending ? "busy" : "idle"} onClick={() => void send()}>
                  Yuborish
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <Button variant="primary" onClick={review}>
                {"Ko'rib chiqish"}
              </Button>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

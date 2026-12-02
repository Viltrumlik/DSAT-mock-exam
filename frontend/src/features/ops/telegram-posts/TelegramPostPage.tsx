"use client";

/**
 * /ops/telegram-posts/<id> — one post: what it says, who got it on each run, and the buttons
 * that act on exactly what the rows show. Deleting is the only way back from a wrong post, and
 * Telegram allows it for 48 hours, so the page says plainly what it could not take down.
 *
 * In the console's look (design handoff v0.3): the header's buttons, notices in their verdict's
 * tone, the message as a card and a hairline table per run. The words and the calls are the page's own.
 */

import Link from "next/link";
import { useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { Badge, Button, uzCount, uzDate, type BadgeTone } from "@/features/console/ui";
import { OpsPageHeader } from "@/features/ops/OpsPageHeader";
import { SCHOOL_TIME_ZONE } from "@/lib/schoolTime";
import { errorBody } from "./apiError";
import { PostForm } from "./PostForm";
import { STATE_BADGE, firstLine, kindLabel, plainText, scheduleLabel, tashkentDateTime } from "./audience";
import { BOX, CAPTION, CAPTION_ROW, LoadFailed, Notice, TEXT_LINK, dotted, toneOf } from "./telegramLook";
import type { DeliveryStatus, PostAction, PostActionResult } from "./telegramPostsApi";
import { usePostAction, useTelegramPost } from "./telegramPostsHooks";

const DELIVERY_BADGE: Record<DeliveryStatus, { tone: BadgeTone; label: string }> = {
  PENDING: { tone: "neutral", label: "Kutilmoqda" },
  SENDING: { tone: "attention", label: "Yuborilmoqda" },
  SENT: { tone: "positive", label: "Yuborildi" },
  FAILED: { tone: "critical", label: "Yuborilmadi" },
  MISSED: { tone: "attention", label: "O'tkazib yuborildi" },
  DELETED: { tone: "neutral", label: "O'chirilgan" },
};

/** "3 ta guruh": Uzbek puts no plural after a number. */
const plural = (n: number, word: string) => uzCount(n, word);

function errorText(e: unknown): string {
  const detail = errorBody(e)?.detail;
  return typeof detail === "string" ? detail : "Bo'lmadi. Qayta urinib ko'ring.";
}

/** Telegram lets a bot delete its own message for 48 hours after it was sent. */
const DELETE_WINDOW_MS = 48 * 3_600_000;

const BACK_LINK = "inline-flex items-center gap-1 self-start text-[14px] font-medium text-ms-fg-2 hover:text-ms-fg";
const TH = "h-10 whitespace-nowrap border-b border-ms-border px-3 text-left text-[13px] font-medium text-ms-fg-3 first:pl-5 last:pr-5";
const TD = "border-b border-ms-line px-3 py-2.5 first:pl-5 last:pr-5";

export function TelegramPostPage({ id }: { id: number }) {
  const post = useTelegramPost(id);
  const action = usePostAction(id);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  // A disabled v5 query reports "pending" forever, so a bad address has to be caught first.
  if (!Number.isInteger(id) || id <= 0) {
    return (
      <div className={`animate-ms-card-in flex flex-col items-center gap-2 px-5 py-10 text-center ${BOX}`}>
        <span className="grid size-12 place-items-center rounded-full bg-ms-surface-2 text-ms-fg-3">
          <Icon name="search" size="lg" />
        </span>
        <p className="text-[16px] font-semibold text-ms-fg">Bunday post yo&apos;q.</p>
        <Link href="/ops/telegram-posts" className={`text-[14px] ${TEXT_LINK}`}>
          Telegram postlarga qaytish
        </Link>
      </div>
    );
  }
  if (post.isPending) {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Yuklanmoqda…</span>
        <div className="h-16 animate-ms-shimmer rounded-ms-card bg-ms-surface-2" />
        <div className="h-40 animate-ms-shimmer rounded-ms-card bg-ms-surface-2" />
      </div>
    );
  }
  if (post.isError || !post.data) {
    return (
      <div className={BOX}>
        <LoadFailed onRetry={() => void post.refetch()}>Xatolik yuz berdi: post yuklanmadi.</LoadFailed>
      </div>
    );
  }

  const p = post.data;
  const state = STATE_BADGE[p.state];
  const stateTone = toneOf(state.variant);
  const last = p.last_run;
  const live = !p.deleted_at;
  const repeats = p.when === "WEEKLY" || p.when === "EVENT";
  const busy = action.isPending;
  const editable = live && p.kind === "MANUAL" && (p.when === "WEEKLY" || !last);

  // What the bot can still take down is read off the rows, not off the last run: a weekly post's
  // last run may be days old, and a run's `sent` counts messages already out of reach. It also keeps
  // the button for a post that is already deleted, so a message that would not come down can be
  // tried again (the server's verb is idempotent).
  const reachable = new Set(
    p.runs
      .flatMap((r) => r.deliveries)
      .filter((d) => d.status === "SENT" && d.sent_at && Date.now() - new Date(d.sent_at).getTime() < DELETE_WINDOW_MS)
      .map((d) => d.chat_id),
  );

  const perform = (verb: PostAction, describe: (result: PostActionResult) => string) => {
    setError(null);
    setNotice(null);
    setHint(null);
    action.mutate(verb, {
      onSuccess: (data) => setNotice(describe(data.result)),
      onError: (e) => setError(errorText(e)),
    });
  };

  const retry = () => {
    // Retry never resends a failure that may already be in its group (an interrupted send, no
    // answer from Telegram): a second copy in a class group cannot be unsent in bulk.
    const uncertain = last?.uncertain ?? 0;
    const n = (last?.failed ?? 0) - uncertain;
    if (n <= 0) {
      setError(null);
      setNotice(null);
      setHint("Qayta yuboriladigan narsa yo'q — yuborilmagan guruhlarda post allaqachon bo'lishi mumkin. Ularni qo'lda tekshiring.");
      return;
    }
    const question =
      `Bu post ${plural(n, "Telegram guruh")}ga qayta yuborilsinmi?` +
      (uncertain > 0 ? ` ${uncertain} tasida post allaqachon bo'lishi mumkin, ularga qayta yuborilmaydi — qo'lda tekshiring.` : "");
    if (!window.confirm(question)) return;
    perform("retry", (r) =>
      [
        `${plural(r.queued ?? 0, "guruh")}ga qayta yuborilmoqda.`,
        r.uncertain ? `${r.uncertain} tasida post allaqachon bo'lishi mumkin, ularga qayta yuborilmadi — qo'lda tekshiring.` : "",
      ].filter(Boolean).join(" "),
    );
  };

  const sendMissed = () => {
    const n = last?.missed ?? 0;
    if (!window.confirm(`Bu post uni o'tkazib yuborgan ${plural(n, "Telegram guruh")}ga hozir yuborilsinmi?`)) return;
    perform("send-missed", (r) => `${plural(r.queued ?? 0, "guruh")}ga hozir yuborilmoqda.`);
  };

  const deleteFromGroups = () => {
    const everSent = p.runs.some((r) => r.deliveries.some((d) => d.sent_at));
    const question = everSent
      ? `Bu post ${plural(reachable.size, "Telegram guruh")}dan o'chirilsin va butunlay to'xtatilsinmi? ` +
        "Bot 48 soatdan eski xabarlarni o'chira olmaydi."
      : "Bu post butunlay to'xtatilsinmi? U hali hech bir guruhga yuborilmagan.";
    if (!window.confirm(question)) return;
    perform("delete-from-groups", (r) =>
      [
        `${plural(r.deleted ?? 0, "guruh")}dan o'chirildi.`,
        r.too_old ? `${r.too_old} tasi juda eski — qo'lda o'chiring.` : "",
        r.failed ? `${r.failed} tasi o'chirilmadi.` : "",
        r.in_flight ? `${r.in_flight} tasi hali yuborilmoqda — yetib borishi bilan o'chiriladi.` : "",
        r.unknown ? `${r.unknown} tasi guruhida qolgan bo'lishi mumkin — qo'lda tekshiring.` : "",
      ].filter(Boolean).join(" "),
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <Link href="/ops/telegram-posts" className={BACK_LINK}>
        <Icon name="left" size="sm" />
        Telegram postlar
      </Link>

      <OpsPageHeader
        section="Telegram postlar"
        title={firstLine(p.preview || p.text) || "Post"}
        // A "Now" post has no schedule to name; an empty slot would leave "Now ·  · All groups".
        description={[kindLabel(p), scheduleLabel(p), p.audience_label].filter(Boolean).join(" · ")}
        actions={
          <>
            {editable ? (
              <Button size="sm" variant="secondary" icon="pencil" onClick={() => setEditing(true)}>
                Tahrirlash
              </Button>
            ) : null}
            {/* Resume for anything paused, whatever its kind: the server lets any post be paused. */}
            {live && p.is_paused ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => perform("resume", () => "Davom ettirildi. To'xtatilgan paytga tushganlar yuborilmay qoladi.")}
              >
                Davom ettirish
              </Button>
            ) : live && repeats ? (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => perform("pause", () => "To'xtatildi.")}>
                To&apos;xtatish
              </Button>
            ) : null}
            {live && last?.failed ? (
              <Button size="sm" variant="primary" icon="refresh" disabled={busy} onClick={retry}>
                Yuborilmaganlarni qayta yuborish
              </Button>
            ) : null}
            {live && last?.missed ? (
              <Button size="sm" variant="primary" icon="send" disabled={busy} onClick={sendMissed}>
                O&apos;tkazib yuborilganlarni hozir yuborish
              </Button>
            ) : null}
            {live || reachable.size > 0 ? (
              <Button size="sm" variant="danger" icon="trash" disabled={busy} onClick={deleteFromGroups}>
                Guruhlardan o&apos;chirish
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-ms-fg-2">
        <Badge tone={stateTone} dot={dotted(stateTone)}>
          {state.label}
        </Badge>
        {p.event_id ? (
          <Link href="/ops/events" className={`inline-flex items-center gap-1.5 ${TEXT_LINK}`}>
            <Icon name="ticket" size="sm" className="size-3.5" />
            Tadbir: {p.event_title}
          </Link>
        ) : null}
        {p.next_send_at ? (
          <span className="inline-flex items-center gap-1.5">
            <Icon name="clock" size="sm" className="size-3.5 text-ms-fg-3" />
            Keyingisi: {tashkentDateTime(p.next_send_at)}
          </span>
        ) : null}
      </div>

      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {hint ? <Notice tone="warning">{hint}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      <section className={`animate-ms-card-in p-5 ${BOX}`}>
        <p className={`mb-3 ${CAPTION}`}>Xabar</p>
        {p.image_url ? (
          // A signed, expiring R2 URL — not a host next/image is configured for.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image_url} alt="" className="mb-3 max-h-64 rounded-ms-ctl border border-ms-border" />
        ) : null}
        <p className="whitespace-pre-wrap text-[15px] leading-6 text-ms-fg">{plainText(p.preview || p.text)}</p>
      </section>

      {p.runs.length === 0 ? (
        <p className="text-[14px] text-ms-fg-3">Hali hech narsa yuborilmagan.</p>
      ) : (
        p.runs.map((run, i) => (
          <section key={run.run_on} style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }} className={`animate-ms-card-in ${BOX}`}>
            <div className={CAPTION_ROW}>
              <p className={`${CAPTION} tabular-nums`}>{uzDate(run.run_on) || run.run_on}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-[14px] text-ms-fg">
                <thead>
                  <tr>
                    <th className={TH}>Guruh</th>
                    <th className={TH}>Holat</th>
                    <th className={TH}>Yuborilgan vaqt</th>
                    <th className={TH}>Izoh</th>
                  </tr>
                </thead>
                <tbody>
                  {run.deliveries.map((d) => {
                    const badge = DELIVERY_BADGE[d.status];
                    return (
                      <tr key={d.id} className="ms-transition hover:bg-ms-surface [&:last-child>td]:border-b-0">
                        <td className={`${TD} font-medium`}>{d.group_names || d.chat_id}</td>
                        <td className={TD}>
                          <Badge tone={badge.tone} dot={dotted(badge.tone)}>
                            {badge.label}
                          </Badge>
                        </td>
                        <td className={`${TD} whitespace-nowrap text-[13px] tabular-nums text-ms-fg-2`}>
                          {d.sent_at ? new Date(d.sent_at).toLocaleTimeString("en-GB", { timeZone: SCHOOL_TIME_ZONE }) : ""}
                        </td>
                        <td className={`${TD} text-[13px] text-ms-fg-3`}>{d.error}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}

      {editing ? <PostForm post={p} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

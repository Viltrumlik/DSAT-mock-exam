"use client";

/**
 * /ops/sms/campaigns/<id> — one campaign: what it said, to whom, when, and how each SMS went.
 *
 * Only the buttons its state allows: Cancel while it is SCHEDULED for a time still ahead (the
 * server claims a campaign SCHEDULED→SENDING in one update, so a cancel that loses that race is
 * refused, and says so; once the time has come the page says "Starting…" instead), and Retry once
 * it is DONE with FAILED messages, or stopped (FAILED: eskiz kept failing). Retry is a resume: the
 * FAILED go again and, for a stopped one, everyone it had not reached yet. It never resends an
 * UNCERTAIN message — eskiz may already have it.
 *
 * The page asks again every few seconds while the campaign waits or goes out (`useSmsCampaign`).
 * After a Retry the button stays hidden until a fresh answer from the server still shows FAILED
 * rows: the old answer on screen must not offer the same Retry twice.
 */

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";

import { Alert, Badge, Button } from "./consoleKit";
import { OpsPageHeader } from "@/features/ops/OpsPageHeader";
import { OperatorChart } from "./charts/OperatorChart";
import { campaignBadge, dateTime, money, plural, roleLabel, statusBadge, todayInTashkent } from "./format";
import {
  BOX,
  CAPTION_TEXT,
  LINK_BUTTON_SECONDARY,
  LoadError,
  Loading,
  Section,
  SkippedList,
  TABLE,
  TD,
  TH,
  TR,
  errorText,
} from "./panelKit";
import type { Campaign } from "./smsApi";
import { useCancelCampaign, useRetryCampaign, useSmsCampaign, useSmsOverview, useSmsStats } from "./smsHooks";
import { UndeliveredList } from "./UndeliveredList";
import { NEW_CAMPAIGN_PATH, smsTabHref } from "./smsTabs";

const BACK = (
  <Link
    href={smsTabHref("campaigns")}
    className="inline-flex items-center gap-1 text-[13px] font-medium text-ms-fg-3 hover:text-ms-fg"
  >
    <Icon name="left" size="sm" className="size-4" />
    Kampaniyalar
  </Link>
);

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-2 border-b border-ms-border px-3 py-1.5 text-[13px] last:border-b-0">
      <dt className="text-ms-fg-3">{label}</dt>
      <dd className="min-w-0 break-words text-ms-fg">{children}</dd>
    </div>
  );
}

/** "Student's name · Same text for all: "Mock imtihon"" — what fills each slot. */
function slotsLabel(c: Campaign): string {
  if (c.slot_roles.length === 0) return "O'zgaruvchi yo'q";
  return c.slot_roles
    .map((role, i) => (role === "text" ? `${roleLabel(role)}: “${c.slot_texts[i] ?? ""}”` : roleLabel(role)))
    .join(" · ");
}

const RESULT_FIGURES: { key: keyof Campaign["result"]; label: string }[] = [
  { key: "sent", label: "ta yuborildi" },
  { key: "delivered", label: "ta yetkazildi" },
  { key: "undelivered", label: "ta yetkazilmadi" },
  { key: "failed", label: "ta yuborilmadi" },
  { key: "rejected", label: "ta rad etildi" },
  { key: "uncertain", label: "ta noaniq" },
  { key: "errors", label: "ta xato" },
];

/** How it went by operator, and what did not arrive, with Resend: once something has gone out. */
function Outcome({ campaign, pricePerPart }: { campaign: Campaign; pricePerPart: number | undefined }) {
  const stats = useSmsStats({
    from: todayInTashkent(new Date(campaign.scheduled_at)),
    to: todayInTashkent(),
    campaign: campaign.id,
  });
  return (
    <>
      {stats.data && stats.data.by_operator.length > 0 ? (
        <Section title="Operatorlar bo'yicha">
          <div className="px-3 py-2.5">
            <OperatorChart data={stats.data.by_operator} />
          </div>
        </Section>
      ) : null}
      {/* Without the price the confirm could not name what Resend costs. */}
      {pricePerPart ? (
        <UndeliveredList filter={{ campaign: campaign.id }} pricePerPart={pricePerPart} emptyText="Hozircha yetkazilmagan SMS yo'q." />
      ) : null}
    </>
  );
}

export function CampaignPage({ id }: { id: number }) {
  const detail = useSmsCampaign(id);
  const cancel = useCancelCampaign(id);
  const retry = useRetryCampaign(id);
  const overview = useSmsOverview();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** When the last Retry was accepted: Retry shows again only on an answer fetched after it. */
  const [retriedAt, setRetriedAt] = useState(0);

  // A disabled v5 query reports "pending" forever, so a bad address has to be caught first.
  if (!Number.isInteger(id) || id <= 0) {
    return (
      <div className="space-y-2 py-8 text-center">
        <p className="text-sm font-semibold text-ms-fg">Bunday kampaniya yo&apos;q.</p>
        {BACK}
      </div>
    );
  }
  if (detail.isPending) return <Loading />;
  if (detail.isError || !detail.data) {
    return (
      <div className="space-y-3">
        {BACK}
        <LoadError what="kampaniya" onRetry={() => void detail.refetch()} />
      </div>
    );
  }

  const { campaign: c, messages } = detail.data;
  const badge = campaignBadge(c.status);
  const failed = messages.filter((m) => m.status === "FAILED");
  const due = c.status === "SCHEDULED" && new Date(c.scheduled_at).getTime() <= Date.now();
  const canCancel = c.status === "SCHEDULED" && !due;
  const stopped = c.status === "FAILED";
  const canRetry =
    ((c.status === "DONE" && failed.length > 0) || stopped) && (detail.dataUpdatedAt ?? 0) > retriedAt;
  const busy = cancel.isPending || retry.isPending;
  const price = overview.data?.price_per_part;
  const started = c.status !== "SCHEDULED" && c.status !== "CANCELLED";

  const onCancel = () => {
    if (!window.confirm("Kampaniya bekor qilinsinmi? Hali hech narsa yuborilmagan va yuborilmaydi.")) return;
    setNotice(null);
    setError(null);
    cancel.mutate(undefined, {
      onSuccess: () => setNotice("Bekor qilindi. Hech narsa yuborilmadi."),
      onError: (e) => setError(errorText(e)),
    });
  };

  const onRetry = () => {
    const parts = failed.reduce((sum, m) => sum + (m.parts || 1), 0);
    const cost = price ? `~${money(parts * price)}` : "~ narxi noma'lum";
    const again = `SMS yuborilmagan ${plural(failed.length, "qabul qiluvchi")}ga (${cost})`;
    const question = stopped
      ? `Kampaniya davom ettirilsinmi? U ${again} va hali yetib bormagan hammaga qayta yuboradi.`
      : `${again} qayta yuborilsinmi?`;
    if (!window.confirm(question)) return;
    setNotice(null);
    setError(null);
    retry.mutate(undefined, {
      onSuccess: (r) => {
        setRetriedAt(Date.now());
        setNotice(`${plural(r.queued, "qabul qiluvchi")}ga qayta yuborilmoqda.`);
        void detail.refetch();
      },
      onError: (e) => setError(errorText(e)),
    });
  };

  return (
    <div className="space-y-4">
      {BACK}
      <OpsPageHeader
        section="SMS"
        title={`Kampaniya #${c.id}`}
        description={`${c.audience_label} · ${dateTime(c.scheduled_at)}`}
        actions={
          <>
            <Link href={`${NEW_CAMPAIGN_PATH}?from=${c.id}`} className={LINK_BUTTON_SECONDARY}>
              Takrorlash
            </Link>
            {canCancel ? (
              <Button size="sm" variant="danger" disabled={busy} onClick={onCancel}>
                Kampaniyani bekor qilish
              </Button>
            ) : due ? (
              <span role="status" className="text-[13px] font-medium text-ms-fg-3">
                Boshlanmoqda…
              </span>
            ) : null}
            {canRetry ? (
              <Button size="sm" disabled={busy} onClick={onRetry}>
                {stopped ? "Qayta urinish" : "Yuborilmaganlarni qayta yuborish"}
              </Button>
            ) : null}
          </>
        }
      />

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {c.error ? <Alert tone="danger">{c.error}</Alert> : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Section title="Kampaniya">
          <dl>
            <Row label="Holat">
              <Badge variant={badge.variant}>{badge.label}</Badge>
            </Row>
            <Row label="Kimga">{c.audience_label}</Row>
            <Row label="Yuborish vaqti">{dateTime(c.scheduled_at)}</Row>
            <Row label="Boshlangan">{dateTime(c.started_at)}</Row>
            <Row label="Tugagan">{dateTime(c.finished_at)}</Row>
            <Row label="Kim yaratgan">{c.created_by_name || "—"}</Row>
            <Row label="Yaratilgan">{dateTime(c.created_at)}</Row>
          </dl>
        </Section>

        <Section title={`Shablon #${c.template_eskiz_id}`}>
          <div className="space-y-2 px-3 py-2.5 text-[13px]">
            <p className="whitespace-pre-wrap">{c.original || c.pattern}</p>
            <p className="whitespace-pre-wrap text-ms-fg-3">{c.pattern}</p>
            <p>
              <span className="text-ms-fg-3">{"O'zgaruvchilar: "}</span>
              {slotsLabel(c)}
            </p>
          </div>
        </Section>
      </div>

      {started ? (
        <Section title="Natija">
          <div className="space-y-3 px-3 py-2.5">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] tabular-nums">
              {RESULT_FIGURES.map(({ key, label }) => (
                <li key={key}>
                  <span className="font-semibold text-ms-fg">{Number(c.result?.[key] ?? 0)}</span> {label}
                </li>
              ))}
            </ul>
            <div>
              <p className={`${CAPTION_TEXT} mb-1`}>Chiqarib tashlanganlar</p>
              <SkippedList skipped={c.result?.skipped} />
            </div>
          </div>
        </Section>
      ) : null}

      {/* Not while it sends: neither polls, and both would stay as they were at the first SMS. They
          mount fresh when it finishes (the page's own poll sees that), and a Retry starts this over. */}
      {started && c.status !== "SENDING" ? <Outcome campaign={c} pricePerPart={price} /> : null}

      {messages.length === 0 ? (
        <p className="text-[13px] text-ms-fg-3">Hali hech narsa yuborilmagan.</p>
      ) : (
        <div className={`${BOX} overflow-x-auto`}>
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH}>Qabul qiluvchi</th>
                <th className={TH}>Telefon</th>
                <th className={TH}>Holat</th>
                <th className={`${TH} text-right`}>Qismlar</th>
                <th className={TH}>Yuborilgan</th>
                <th className={TH}>Izoh</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => {
                const s = statusBadge(m.status);
                return (
                  <tr key={m.id} className={TR}>
                    <td className={`${TD} whitespace-nowrap`}>{m.user?.name || "—"}</td>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>{m.phone}</td>
                    <td className={TD}>
                      <span title={m.eskiz_status ? `eskiz: ${m.eskiz_status}` : undefined}>
                        <Badge variant={s.variant}>{s.label}</Badge>
                      </span>
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>{m.parts}</td>
                    <td className={`${TD} whitespace-nowrap`}>{dateTime(m.sent_at)}</td>
                    <td className={`${TD} text-ms-fg-3`}>{m.error}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

"use client";

/**
 * The eskiz templates, as the panel caches them (synced by Refresh here and every morning at
 * 09:00). eskiz sends only a text that matches one of its moderated templates character for
 * character, so each row shows both halves: the pattern eskiz approved, with its %w / %d slots,
 * beside the text as it was written, with its (STUDENT) placeholders — the panel guesses each
 * slot's role from those.
 *
 * Only `service` and `reklama` templates can be sent; `reklama` is billed at eskiz's advertising
 * price, so it reads "Ad price". One character outside plain Latin (an Uzbek ʻ or ‘) makes every
 * SMS of a template 70 characters a part instead of 160 — about twice the price — so it is flagged.
 */

import { useRef, useState } from "react";
import { FileText, RefreshCw } from "lucide-react";

import { useToast } from "@/components/ToastProvider";
import { Badge, Button, Input } from "./consoleKit";
import { dateTime, roleLabel, slotLabel, templateBadge } from "./format";
import { BOX, LoadError, Loading, TABLE, TD, TEXT_BUTTON, TH, TR, errorText } from "./panelKit";
import type { EskizTemplate } from "./smsApi";
import { useRenameTemplate, useSmsTemplates, useSyncTemplates } from "./smsHooks";
import { SubmitTemplateModal } from "./SubmitTemplateModal";

/** "1–4 words · Student's name; a number · Debt amount" — each slot and the role guessed for it. */
export function slotsSummary(t: Pick<EskizTemplate, "slots" | "guessed_roles">): string {
  if (t.slots.length === 0) return "—";
  return t.slots
    .map((slot, i) => [slotLabel(slot), t.guessed_roles[i] ? roleLabel(t.guessed_roles[i]) : ""].filter(Boolean).join(" · "))
    .join("; ");
}

const WIDE = "block max-w-[22rem] whitespace-pre-wrap break-words";

/** The panel's own name for a template, edited in place: Enter saves, Esc cancels. eskiz never sees it. */
export function NameCell({ t }: { t: EskizTemplate }) {
  const rename = useRenameTemplate();
  const { push } = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(t.alias);
  const saving = useRef(false);

  const save = () => {
    const alias = value.trim();
    if (alias === t.alias) return setEditing(false);
    if (saving.current) return;
    saving.current = true;
    rename.mutate(
      { eskizId: t.eskiz_id, alias },
      {
        onSuccess: () => {
          setEditing(false);
          push({ tone: "success", message: alias ? `Shablon #${t.eskiz_id} endi "${alias}" deb ataladi.` : `Shablon #${t.eskiz_id} endi nomsiz.` });
        },
        onError: (e) => push({ tone: "error", message: errorText(e, "Nom saqlanmadi. Qayta urinib ko'ring.") }),
        onSettled: () => {
          saving.current = false;
        },
      },
    );
  };

  if (!editing) {
    return (
      <button
        type="button"
        aria-label={`Shablon ${t.eskiz_id} nomi`}
        className={TEXT_BUTTON}
        onClick={() => {
          setValue(t.alias);
          setEditing(true);
        }}
      >
        {t.alias || "Nom qo'shish"}
      </button>
    );
  }
  return (
    <Input
      aria-label="Shablon nomi"
      autoFocus
      inputSize="sm"
      maxLength={80}
      className="w-40"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") setEditing(false);
      }}
    />
  );
}

export function TemplatesPanel() {
  const templates = useSmsTemplates();
  const sync = useSyncTemplates();
  const { push } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const rows = templates.data?.templates ?? [];
  const syncedAt = templates.data?.synced_at ?? null;

  const refresh = () =>
    sync.mutate(undefined, {
      onSuccess: (r) =>
        push({
          tone: "success",
          message: `Shablonlar yangilandi: ${r.added} ta qo'shildi, ${r.updated} ta yangilandi, ${r.gone} ta o'chirildi — jami ${r.total} ta.`,
        }),
      onError: (e) => push({ tone: "error", message: errorText(e, "eskizga ulanib bo'lmadi. Qayta urinib ko'ring.") }),
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] text-ms-fg-3">
          {syncedAt ? `Oxirgi yangilanish: ${dateTime(syncedAt)}.` : "Hali yangilanmagan."} Faqat xizmat va reklama narxidagi
          shablonlarni yuborish mumkin.
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={refresh} loading={sync.isPending}>
            {sync.isPending ? null : <RefreshCw className="h-4 w-4" aria-hidden />}
            eskizdan yangilash
          </Button>
          <Button size="sm" onClick={() => setSubmitting(true)}>
            <FileText className="h-4 w-4" aria-hidden />
            Yangi shablon
          </Button>
        </div>
      </div>

      {templates.isPending ? (
        <Loading />
      ) : templates.isError ? (
        <LoadError what="shablonlar" onRetry={() => void templates.refetch()} />
      ) : rows.length === 0 ? (
        <div className={`${BOX} px-3 py-10 text-center`}>
          <FileText className="mx-auto mb-2 h-7 w-7 text-ms-fg-3" aria-hidden />
          <p className="text-[13px] font-semibold text-ms-fg">Hali shablon yo&apos;q</p>
          <p className="mt-1 text-[13px] text-ms-fg-3">Akkaunt shablonlarini yuklash uchun eskizdan yangilang.</p>
        </div>
      ) : (
        <div className={`${BOX} overflow-x-auto`}>
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH}>ID</th>
                <th className={TH}>Nomi</th>
                <th className={TH}>Holat</th>
                <th className={TH}>eskiz tasdiqlagan matn</th>
                <th className={TH}>Yozilgan matn</th>
                <th className={TH}>O&apos;zgaruvchilar</th>
                <th className={`${TH} text-right`}>Qismlar</th>
                <th className={`${TH} text-right`} title="Oxirgi 90 kundagi xabarlar">Ishlatilgan</th>
                <th className={TH}>Oxirgi marta</th>
                <th className={TH}>Izohlar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const badge = templateBadge(t.status);
                return (
                  <tr key={t.eskiz_id} className={`${TR} align-top`}>
                    <td className={`${TD} tabular-nums`}>{t.eskiz_id}</td>
                    <td className={`${TD} whitespace-nowrap`}>
                      <NameCell t={t} />
                    </td>
                    <td className={TD}>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </td>
                    <td className={TD}>
                      <span className={WIDE}>{t.pattern}</span>
                    </td>
                    <td className={TD}>
                      <span className={`${WIDE} text-ms-fg-3`}>{t.original || "—"}</span>
                    </td>
                    <td className={`${TD} text-[12px]`}>{slotsSummary(t)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{t.parts}</td>
                    <td className={`${TD} text-right tabular-nums`}>{t.used_count}</td>
                    {/* Wraps after the date, so the table fits 1440 px without a sideways scroll. */}
                    <td className={`${TD} min-w-[7.5rem]`}>{t.last_used_at ? dateTime(t.last_used_at) : "—"}</td>
                    <td className={`${TD} space-y-1 text-[12px]`}>
                      {t.ascii ? null : (
                        <span
                          className="block"
                          title="Oddiy lotindan tashqaridagi bitta belgi har bir SMS qismini 160 o'rniga 70 belgiga tushiradi — narx taxminan ikki baravar."
                        >
                          <Badge variant="warning">Oddiy lotin emas</Badge>
                        </span>
                      )}
                      {t.submitted_by_name ? (
                        <span className="block text-ms-fg-3">
                          Yuborgan: {t.submitted_by_name}
                          {t.submitted_at ? `, ${dateTime(t.submitted_at)}` : ""}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {submitting ? <SubmitTemplateModal onClose={() => setSubmitting(false)} /> : null}
    </div>
  );
}

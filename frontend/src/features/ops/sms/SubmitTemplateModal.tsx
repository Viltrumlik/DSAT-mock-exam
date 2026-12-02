"use client";

/**
 * A new text for eskiz to moderate. Once eskiz approves it, it shows up in the template list on
 * the next refresh as a pattern with %w / %d slots, and can be sent. Submitting costs nothing, so
 * it does not ask first; eskiz decides, and its refusal is shown in its own words.
 *
 * The counter counts as eskiz bills: one character outside plain Latin and every SMS of the
 * template is 70 characters a part instead of 160.
 */

import { useId, useState } from "react";

import { useToast } from "@/components/ToastProvider";
import { Alert, Button, Field, Modal, Textarea } from "./consoleKit";
import { isAscii, plural, smsParts } from "./format";
import { errorText } from "./panelKit";
import { useSubmitTemplate } from "./smsHooks";

/** The server's limit (sms/eskiz_templates.submit). */
export const TEMPLATE_MAX = 1000;

export function SubmitTemplateModal({ onClose }: { onClose: () => void }) {
  const uid = useId();
  const { push } = useToast();
  const submit = useSubmitTemplate();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const trimmed = text.trim();
  const length = Array.from(trimmed).length;
  const parts = smsParts(trimmed);
  const latin = isAscii(trimmed);

  const send = () => {
    setError(null);
    if (!trimmed) return setError("Avval matnni yozing.");
    if (length > TEMPLATE_MAX) return setError(`eskiz ko'pi bilan ${TEMPLATE_MAX} ta belgi qabul qiladi; bu matnda ${length} ta.`);
    if (!/\p{L}/u.test(trimmed)) return setError("Matnda kamida bitta harf bo'lishi kerak.");
    submit.mutate(trimmed, {
      onSuccess: (r) => {
        push({
          tone: "success",
          message: r?.template ? `eskiz moderatsiyasiga #${r.template.eskiz_id} sifatida yuborildi.` : "eskiz moderatsiyasiga yuborildi.",
        });
        onClose();
      },
      onError: (e) => setError(errorText(e, "eskiz qabul qilmadi. Qayta urinib ko'ring.")),
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Yangi shablon"
      description="eskiz har bir yangi matnni yuborishdan oldin moderatsiyadan o'tkazadi."
      footer={
        <>
          <Button size="sm" variant="secondary" onClick={onClose}>
            Bekor qilish
          </Button>
          <Button size="sm" onClick={send} loading={submit.isPending}>
            Moderatsiyaga yuborish
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field
          label="Matn"
          htmlFor={`${uid}-text`}
          hint={`${length}/${TEMPLATE_MAX} ta belgi · ${plural(parts, "SMS qismi")}${latin ? "" : " · oddiy lotin emas: bir qismda 70 ta belgi"}`}
        >
          <Textarea
            id={`${uid}-text`}
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="MASTER SAT'dan yozyabmiz. (STUDENT), …"
          />
        </Field>
        <p className="text-[13px] text-ms-fg-3">
          Talaba ismi turadigan joyga (STUDENT) deb yozing, lc-up matnlaridagi kabi — panel uni har bir talaba uchun
          to&apos;ldiradi. Oddiy lotin harflari (oʻ va gʻ uchun &apos; bilan) SMS qismini 160 belgida saqlaydi.
        </p>
      </div>
    </Modal>
  );
}

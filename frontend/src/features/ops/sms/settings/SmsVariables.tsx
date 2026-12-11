"use client";

import { BOX } from "../panelKit";

/**
 * lc-up's "Tavsif › Mavjud o'zgaruvchilar" beside its SMS templates and auto SMS (s15, s16), for this panel's SMS.
 * eskiz sends only a text that matches an approved template, so a template is written with lc-up's placeholders and
 * each slot is filled with one of these; which ones a slot may take depends on the SMS (`ROLE_LABEL`, `debtRolesFor`,
 * `balanceRolesFor`, `welcomeRolesFor`).
 */
const VARIABLES: { name: string; what: string }[] = [
  { name: "(STUDENT)", what: "talabaning ismi va familiyasi" },
  { name: "Qarz summasi", what: "qarz eslatmasida talabaning qarzi" },
  { name: "Balans", what: "balans SMS'ida talabaning hozirgi balansi" },
  { name: "Login", what: "xush kelibsiz SMS'ida saytga kirish uchun telefon raqami (901234567)" },
  { name: "Parol", what: "xush kelibsiz SMS'ida birinchi parol: shu raqamning oxirgi 4 ta raqami" },
  { name: "Hammaga bir xil matn", what: "kampaniyada bir marta yoziladi va hammaga boradi" },
];

export function SmsVariables() {
  return (
    <aside aria-label="Tavsif" className="flex flex-col gap-3">
      <h2 className="text-[20px] font-semibold text-ms-fg">Tavsif</h2>
      <div className={`${BOX} space-y-3 p-4`}>
        <p className="text-[18px] text-ms-fg">Mavjud o&apos;zgaruvchilar:</p>
        <p className="text-[13px] text-ms-critical-fg">
          Diqqat! SMS faqat eskiz tasdiqlagan shablon bilan, harfma-harf bir xil bo&apos;lsa yuboriladi. Shablon
          yozilganda o&apos;zgaruvchi o&apos;rniga (STUDENT) kabi belgi qo&apos;yiladi.
        </p>
        <ul className="space-y-1 text-[15px] text-ms-fg">
          {VARIABLES.map((v) => (
            <li key={v.name}>
              <span className="font-semibold">{v.name}</span> — {v.what}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

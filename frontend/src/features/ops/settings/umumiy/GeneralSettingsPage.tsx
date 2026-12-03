"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Banknote, Building2, CalendarClock, Info, Link2, UserX, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, EmptyRow, ErrorState, LoadingState, Tabs, uzDate, uzMoney, useTabParam, type BadgeTone } from "@/features/console/ui";
import { BOX, CAPTION, LIST_TABLE, TD, TD_R, TH, TH_R, TR } from "@/features/finance/FinancePanels";
import { useCentreSettings, type CentreSettings, type Cutover } from "./centreApi";
import { UMUMIY_TAB_IDS, UMUMIY_TAB_LABEL, type UmumiyTab } from "./umumiyTabs";

/**
 * Sozlamalar › Umumiy sozlamalar (lc-up s01; part 5, owner 2026-12-03): what the centre has set, laid out as lc-up lays
 * its settings — a card per tab, sections under captions, a row per setting with its state on the right. Honest: every
 * value is read from the server as it stands (`/api/access/centre/`), nothing is invented, and nothing is switched
 * here — the switches are the server's (`.env`); the SMS panel's two are changed on SMS, the branches on Filiallar.
 * lc-up's settings we keep no data for (receipts, leads, teacher salary views) are not shown.
 */

export function GeneralSettingsPage() {
  const query = useCentreSettings();
  const [tab, setTab] = useTabParam<UmumiyTab>(UMUMIY_TAB_IDS, "tizim");
  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Umumiy sozlamalar</h1>
      <Tabs<UmumiyTab>
        label="Umumiy sozlamalar bo'limlari"
        idPrefix="umumiy"
        value={tab}
        onChange={setTab}
        tree
        tabs={UMUMIY_TAB_IDS.map((id) => ({ id, label: UMUMIY_TAB_LABEL[id] }))}
      />
      <div role="tabpanel" id={`umumiy-${tab}-panel`} aria-labelledby={`umumiy-${tab}`} className="min-w-0">
        {query.isPending ? (
          <LoadingState />
        ) : query.isError ? (
          <ErrorState what="sozlamalar" onRetry={() => void query.refetch()} />
        ) : query.data ? (
          tab === "tizim" ? (
            <SystemSettings data={query.data} />
          ) : (
            <CentreDetails data={query.data} />
          )
        ) : null}
      </div>
    </div>
  );
}

// ── the look: lc-up's settings card ─────────────────────────────────────────

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className={BOX} aria-label={title}>
      <header className="flex items-start gap-3 border-b border-ms-border px-4 py-3">
        <span className="flex min-w-0 flex-col">
          <h2 className="text-[16px] font-semibold text-ms-fg">{title}</h2>
          <p className="text-[13px] text-ms-fg-3">{note}</p>
        </span>
      </header>
      {children}
    </section>
  );
}

const HUE: Record<string, string> = {
  green: "bg-ms-positive-soft text-ms-positive-fg",
  red: "bg-ms-critical-soft text-ms-critical-fg",
  blue: "bg-ms-info-soft text-ms-info-fg",
  slate: "bg-ms-surface-2 text-ms-fg-2",
};

function Section({ title, icon: Glyph, hue, action, children }: { title: string; icon: LucideIcon; hue: keyof typeof HUE; action?: ReactNode; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="border-b border-ms-border last:border-b-0">
      <div className="flex items-center gap-3 border-b border-ms-border px-4 py-2.5">
        <span aria-hidden className={cn("flex size-8 items-center justify-center rounded-[6px]", HUE[hue])}>
          <Glyph size={16} strokeWidth={1.8} />
        </span>
        <h3 className="text-[13px] font-semibold uppercase tracking-[.06em] text-ms-fg-2">{title}</h3>
        <span className="flex-1" />
        {action}
      </div>
      <dl>{children}</dl>
    </div>
  );
}

function Row({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div data-setting={label} className="flex min-h-[50px] items-center gap-4 border-b border-ms-border px-4 py-2 last:border-b-0">
      <dt className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] text-ms-fg">{label}</span>
        {help ? <span className="text-[13px] text-ms-fg-3">{help}</span> : null}
      </dt>
      <dd className="flex shrink-0 items-center gap-2">{children}</dd>
    </div>
  );
}

/** A switch's state, read only: lc-up draws a toggle; here it says the state in a word. */
function State({ on, onWord = "Yoqilgan", offWord = "O'chirilgan" }: { on: boolean; onWord?: string; offWord?: string }) {
  return (
    <Badge tone={on ? "positive" : "neutral"} dot>
      {on ? onWord : offWord}
    </Badge>
  );
}

/** A set value in lc-up's box: "6", "13", "Asia/Tashkent". */
function Value({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-9 min-w-[5.5rem] items-center rounded-ms-ctl border border-ms-border bg-ms-surface px-3 text-[14px] tabular-nums text-ms-fg">
      {children}
    </span>
  );
}

function GoTo({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="text-[13px] font-medium text-ms-primary-text hover:underline">
      {children}
    </Link>
  );
}

// ── Tizim sozlamalari ──────────────────────────────────────────────────────

const CUTOVER: Record<Cutover, { word: string; tone: BadgeTone; help: string }> = {
  lcup: { word: "lc-up'da", tone: "neutral", help: "lc-up'dan o'tish hali bo'lmagan: to'lovlar lc-up'da kiritiladi." },
  shadow: {
    word: "lc-up'da · solishtirilmoqda",
    tone: "attention",
    help: "lc-up'dan o'tish hali bo'lmagan: to'lovlar lc-up'da kiritiladi, kassamiz har kuni lc-up bilan solishtiriladi.",
  },
  ours: { word: "MasterSAT kassasida", tone: "positive", help: "lc-up'dan o'tilgan: to'lovlar shu yerda kiritiladi." },
};

/** Why the balance SMS cannot go out, in the order the server checks (`sms.switchboard.balance_off_reason`). */
function balanceOff(data: CentreSettings): string {
  if (!data.debt.balance_env) return "Serverda o'chirilgan.";
  if (!data.debt.balance_panel) return "SMS sahifasida o'chirilgan.";
  if (data.billing.cutover !== "ours") return "Kassa hali bizniki emas.";
  if (data.billing.mode !== "lesson") return "To'lov har dars uchun emas.";
  return "";
}

function hour(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

export function SystemSettings({ data }: { data: CentreSettings }) {
  const { billing, debt, lcup } = data;
  const cutover = CUTOVER[billing.cutover];
  const debtSms = debt.sms_env && debt.sms_panel;
  const balanceReason = balanceOff(data);
  return (
    <Card title="Sozlamalar" note="Tizim xatti-harakati va funksionallik sozlamalari">
      <p className="flex items-start gap-2 border-b border-ms-border bg-ms-surface px-4 py-2.5 text-[13px] text-ms-fg-2">
        <Info aria-hidden size={16} className="mt-px shrink-0 text-ms-info-fg" />
        <span>
          Faqat ko&apos;rish uchun: bu qiymatlar serverda belgilangan va bu yerda o&apos;zgarmaydi. SMS eslatmalari SMS sahifasida,
          filiallar Filiallar sahifasida o&apos;zgartiriladi.
        </span>
      </p>

      <Section title="To'lov sozlamalari" icon={Banknote} hue="green">
        <Row label="Pul hisobi" help={billing.opened_at ? `${cutover.help} Kassa ochilgan: ${uzDate(billing.opened_at)}.` : cutover.help}>
          <Badge tone={cutover.tone} dot>
            {cutover.word}
          </Badge>
        </Row>
        <Row label="Kassani lc-up bilan solishtirish" help="Har kuni kassamiz lc-up'dagi to'lovlar bilan solishtiriladi.">
          <State on={billing.shadow} />
        </Row>
        <Row label="To'lovlarni shu yerda kiritish" help="Yoqilganda to'lov, xarajat va ish haqi shu yerda kiritiladi.">
          <State on={billing.payments_open} onWord="Ochiq" offWord="Yopiq" />
        </Row>
        <Row
          label="To'lov tartibi"
          help={
            billing.mode === "lesson"
              ? "Birinchi oy to'liq, keyin har dars oldindan to'ldirilgan balansdan yechiladi."
              : "Har oyning 1-sanasida guruh narxi yechiladi (lc-up qoidasi)."
          }
        >
          <Value>{billing.mode === "lesson" ? "Har dars uchun" : "Oylik"}</Value>
        </Row>
        <Row label="Bir oydagi darslar soni" help="Har dars uchun to'lovda bitta dars narxi = oylik narx ÷ shu son.">
          <Value>{billing.lessons_per_month}</Value>
        </Row>
        <Row label="Eng kam to'lov" help="Har dars uchun to'lovda bir to'lov bundan kam bo'lmaydi.">
          <Value>{uzMoney(billing.min_topup)}</Value>
        </Row>
      </Section>

      <Section
        title="Qarzdorlar bloklash"
        icon={UserX}
        hue="red"
        action={<GoTo href="/ops/sms?tab=debt">SMS sozlamalari</GoTo>}
      >
        <Row label="Qarzdor talabani muzlatish" help="Oyning shu kunidan balansi manfiy talaba muzlatiladi; to'lasa ochiladi.">
          <State on={debt.freeze} />
          <Value>{debt.freeze_day}</Value>
        </Row>
        <Row
          label="Qarz eslatmasi SMS"
          help={
            !debt.sms_env
              ? "Serverda o'chirilgan."
              : !debt.sms_panel
                ? "SMS sahifasida o'chirilgan."
                : `Muzlatishdan oldingi kunlarda, soat ${hour(debt.sms_hour)} da.`
          }
        >
          <State on={debtSms} />
        </Row>
        <Row
          label="Balans SMS (kam qolganda va muzlatilganda)"
          help={balanceReason || `Ota-onaga, soat ${hour(debt.balance_hour)} da.`}
        >
          <State on={!balanceReason} />
        </Row>
      </Section>

      <Section title="lc-up bog'lanishi" icon={Link2} hue="blue" action={<GoTo href="/ops/lcup">lc-up bog&apos;lanishi</GoTo>}>
        <Row label="lc-up bilan bog'lanish" help="Guruhlar, talabalar va akkauntlar lc-up'dan olinadi.">
          <State on={lcup.enabled} />
        </Row>
        <Row label="Davomatni lc-up'dan olish">
          <State on={lcup.attendance_pull} />
        </Row>
        <Row
          label="Davomatni lc-up'ga yuborish"
          help={lcup.attendance_push_from ? `${uzDate(lcup.attendance_push_from)} dan boshlab.` : "Boshlanish sanasi belgilanmagan."}
        >
          <State on={lcup.attendance_push} />
        </Row>
        <Row label="Dars tugaganda o'qituvchiga eslatma" help="Sababsiz kelmaganlar, bepul dars, ro'yxatda yo'qlar.">
          <State on={lcup.attendance_checks} />
        </Row>
        <Row label="Ism va telefon lc-up'dan" help="Bog'langan talabaning ismi va telefoni lc-up bo'yicha yangilanadi.">
          <State on={lcup.profile_sync} />
        </Row>
        <Row label="Tungi arxiv" help={lcup.archive_since ? `lc-up yozuvlarining nusxasi, ${uzDate(lcup.archive_since)} dan.` : undefined}>
          <State on={lcup.archive} />
        </Row>
        <Row label="Bepul sinov darslari" help="Demo talaba shuncha darsga bepul keladi.">
          <Value>{lcup.free_trial_lessons}</Value>
        </Row>
      </Section>

      <Section title="Dars jadvali va vaqt" icon={CalendarClock} hue="slate">
        <Row label="Vaqt mintaqasi" help="Darslar, to'lovlar va SMS shu vaqt bo'yicha.">
          <Value>{data.centre.time_zone}</Value>
        </Row>
      </Section>
    </Card>
  );
}

// ── Ma'lumotlar ────────────────────────────────────────────────────────────

export function CentreDetails({ data }: { data: CentreSettings }) {
  const { centre, branches } = data;
  return (
    <div className="flex flex-col gap-5">
      <Card title="Markaz ma'lumotlari" note="Markaz nomi, manzillari va hisob birligi">
        <Section title="Markaz" icon={Building2} hue="slate">
          <Row label="Nomi" help="Xatlar shu nom bilan yuboriladi.">
            <Value>{centre.name || "—"}</Value>
          </Row>
          <Row label="Sayt">
            <Value>{centre.site || "—"}</Value>
          </Row>
          <Row label="Admin panel">
            <Value>{centre.admin || "—"}</Value>
          </Row>
          <Row label="Valyuta">
            <Value>{centre.currency}</Value>
          </Row>
          <Row label="Vaqt mintaqasi">
            <Value>{centre.time_zone}</Value>
          </Row>
        </Section>
      </Card>
      <div className={BOX}>
        <div className={cn(CAPTION, "flex items-center gap-3")}>
          <h2>Filiallar</h2>
          <span className="flex-1" />
          <GoTo href="/ops/branches">Filiallarni boshqarish</GoTo>
        </div>
        <div className="overflow-x-auto">
          <table className={LIST_TABLE} aria-label="Filiallar">
            <thead>
              <tr>
                <th scope="col" className={TH}>Filial</th>
                <th scope="col" className={TH}>Hudud</th>
                <th scope="col" className={TH}>Manzil</th>
                <th scope="col" className={TH_R}>Guruhlar</th>
                <th scope="col" className={TH}>Holat</th>
              </tr>
            </thead>
            <tbody>
              {branches.length === 0 ? <EmptyRow colSpan={5} /> : null}
              {branches.map((b) => (
                <tr key={b.id} className={TR}>
                  <td className={cn(TD, "font-medium")}>{b.name}</td>
                  <td className={TD}>{b.region}</td>
                  <td className={TD}>{b.address || <span className="text-ms-fg-3">—</span>}</td>
                  <td className={TD_R}>{b.groups}</td>
                  <td className={TD}>
                    <State on={b.is_active} onWord="Faol" offWord="Yopilgan" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

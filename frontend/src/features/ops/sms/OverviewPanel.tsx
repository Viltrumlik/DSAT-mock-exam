"use client";

/**
 * The SMS Overview (plan 2026-11-01-sms-v2, Task 8). Four figures lead — what the balance holds,
 * today, this month's delivery and its cost — then, over a range kept in the address: delivery by
 * day and by operator, the cost by kind, what the debt warning makes people do, and what did not
 * arrive, with Resend. Below them, as before, the account itself (sender, eskiz's health, the debt
 * warning's next run) and a test SMS, the one way to see the whole chain work end to end.
 *
 * Two states mean nothing at all goes out, and each gets a warning above everything: eskiz has
 * no keys on this server, or the server's master switch holds the debt warning off whatever the
 * panel says.
 */

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { Alert, Badge } from "./consoleKit";
import { LineChart, StackedBarChart } from "@/components/ui/charts";
import { DebtEffect } from "./charts/DebtEffect";
import { DeliveryChart } from "./charts/DeliveryChart";
import { OperatorChart } from "./charts/OperatorChart";
import { costByDayRows, costRows } from "./charts/rows";
import { dayLabel, hourLabel, money, plural, splitCounts, todayInTashkent } from "./format";
import { StatTile } from "./look";
import { LoadError, Loading, Section, TEXT_BUTTON } from "./panelKit";
import { parseRange, rangeDates, RangePicker, serializeRange, type RangeValue } from "./RangePicker";
import type { SmsOverview, SmsStats } from "./smsApi";
import { useSmsOverview, useSmsStats } from "./smsHooks";
import { SMS_PATH, smsTabHref } from "./smsTabs";
import { TestSmsForm } from "./TestSmsForm";
import { UndeliveredList } from "./UndeliveredList";

const COST_SERIES = [
  { key: "debt_warning", label: "Qarz eslatmalari", color: "var(--chart-1)" },
  { key: "campaign", label: "Kampaniyalar", color: "var(--chart-2)" },
  { key: "automation", label: "Avtomatik SMS", color: "var(--chart-6)" },
  { key: "test", label: "Test SMS", color: "var(--text-secondary)" },
];

function Card({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <Section title={title}>
      <div className="space-y-1 px-3 py-2.5 text-[13px]">
        {children}
        {foot ? <div className="text-ms-fg-3">{foot}</div> : null}
      </div>
    </Section>
  );
}

const Figure = ({ children }: { children: ReactNode }) => (
  <p className="text-lg font-semibold tabular-nums text-ms-fg">{children}</p>
);

function debtOffReason(debt: SmsOverview["debt"]): string {
  if (!debt.env_enabled) return "serverdagi asosiy kalit o'chiq";
  if (!debt.db_enabled) return "Qarz eslatmalari bo'limida o'chirilgan";
  if (!debt.freeze_enabled) return "lc-up'ning qarz uchun muzlatishi o'chiq";
  return "";
}

function eskizBadge(eskiz: SmsOverview["eskiz"]) {
  if (eskiz.login_refused) return <Badge variant="danger">Kirish rad etildi</Badge>;
  if (eskiz.token_cached) return <Badge variant="success">Kirilgan</Badge>;
  // No token yet is normal: the account logs in on the next send, and logins are kept rare.
  return <Badge variant="neutral">Keyingi yuborishda kiradi</Badge>;
}

const percent = (rate: number | null) => (rate === null ? null : Math.round(rate * 100));

function Tiles({ o }: { o: SmsOverview }) {
  const today = splitCounts(o.today.total, o.today.by_status);
  const covers = o.balance !== null && o.price_per_part > 0 ? Math.floor(o.balance / o.price_per_part) : null;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatTile
        label="Balans"
        value={o.balance}
        format={money}
        tone={o.forecast.short ? "bad" : "default"}
        hint={o.balance === null ? "Hozir eskizdan so'rab bo'lmadi." : `≈ ${covers} ta SMS · bir qismi ${money(o.price_per_part)}`}
      />
      <StatTile
        label="Bugun"
        value={o.today.total}
        hint={`${today.delivered} ta yetkazildi${o.debt.today_left > 0 ? ` · ${o.debt.today_left} ta qoldi` : ""}`}
      />
      <StatTile
        label="Shu oy yetkazilgan"
        value={percent(o.month.rate)}
        format={(n) => `${n}%`}
        tone={o.month.rate === null ? "default" : o.month.rate >= 0.9 ? "good" : "warn"}
        hint={`${o.month.sent} ta yuborildi`}
      />
      <StatTile label="Shu oy xarajati" value={o.month.cost} format={money} hint="Taxminiy" />
    </div>
  );
}

function Charts({ stats }: { stats: SmsStats }) {
  if (!stats.by_day.length) {
    return <p className="rounded-ms-card bg-ms-card px-5 py-8 text-center text-[14px] text-ms-fg-3 shadow-ms-1">Bu davrda SMS yo&apos;q.</p>;
  }
  const inThousands = (v: number) => money(v * 1000);
  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
      <Section title={`Kunlar bo'yicha yetkazilish · ${percent(stats.totals.rate) ?? "—"}% yetkazildi`} className="xl:col-span-2">
        <div className="px-2 py-3">
          <DeliveryChart data={stats.by_day} />
        </div>
      </Section>
      <Section title="Operatorlar bo'yicha">
        <div className="px-2 py-3">
          <OperatorChart data={stats.by_operator} />
        </div>
      </Section>
      <Section title={`Xarajat · ${money(stats.totals.cost)}`}>
        <div className="space-y-2 px-2 py-3">
          <ul aria-label="Turlar" className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-[12px] text-ms-fg-3">
            {COST_SERIES.map((s) => (
              <li key={s.key} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
            <li className="ml-auto">ming so&apos;m</li>
          </ul>
          <StackedBarChart data={costRows(stats.cost_by_month)} xKey="month" series={COST_SERIES} height={160} valueFormatter={inThousands} />
          <LineChart
            data={costByDayRows(stats.by_day)}
            xKey="day"
            series={[{ key: "cost", label: "Kunlik", color: "var(--sms-accent)" }]}
            height={110}
            valueFormatter={inThousands}
          />
        </div>
      </Section>
    </div>
  );
}

export function OverviewPanel() {
  const overview = useSmsOverview();
  const search = useSearchParams();
  const router = useRouter();
  const range = parseRange(search.get("range"));
  const dates = rangeDates(range, todayInTashkent());
  const stats = useSmsStats(dates);

  const pickRange = (value: RangeValue) => {
    const params = new URLSearchParams(search.toString());
    params.set("range", serializeRange(value));
    router.replace(`${SMS_PATH}?${params.toString()}`, { scroll: false });
  };

  if (overview.isPending) return <Loading />;
  if (overview.isError || !overview.data) {
    return <LoadError what="umumiy ma'lumot" onRetry={() => void overview.refetch()} />;
  }

  const o = overview.data;
  const off = debtOffReason(o.debt);

  return (
    <div className="space-y-4">
      {!o.configured ? (
        <Alert tone="warning">
          Bu serverda eskiz sozlanmagan — hech qanday SMS yuborib bo&apos;lmaydi. Uning login ma&apos;lumotlari server muhitiga
          yoziladi.
        </Alert>
      ) : null}
      {!o.debt.env_enabled ? (
        <Alert tone="warning">
          Bu serverda qarz eslatmasining asosiy kaliti o&apos;chiq (SMS_DEBT_WARNINGS_ENABLED) — Qarz eslatmalari
          bo&apos;limida nima belgilangan bo&apos;lishidan qat&apos;i nazar, hech qanday eslatma ketmaydi.
        </Alert>
      ) : null}

      <Tiles o={o} />

      <RangePicker value={range} onChange={pickRange} />

      {stats.isPending ? (
        <Loading />
      ) : stats.isError || !stats.data ? (
        <LoadError what="statistika" onRetry={() => void stats.refetch()} />
      ) : (
        <>
          <Charts stats={stats.data} />
          <Section title="Qarz eslatmasi: kim to'ladi">
            <DebtEffect months={stats.data.debt_effect} />
          </Section>
        </>
      )}

      <UndeliveredList filter={dates} pricePerPart={o.price_per_part} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Card title="Yuboruvchi" foot="SMS shu nomdan keladi.">
          <Figure>{o.sender || "—"}</Figure>
        </Card>

        <Card title="eskiz" foot={o.eskiz.last_error ? `Oxirgi xato: ${o.eskiz.last_error}` : "Xato yo'q."}>
          <p>{eskizBadge(o.eskiz)}</p>
        </Card>

        <Card
          title="Qarz eslatmasi"
          foot={
            <Link href={smsTabHref("debt")} className={TEXT_BUTTON}>
              Qarz eslatmalari
            </Link>
          }
        >
          <p className="flex flex-wrap items-center gap-2">
            {o.debt.enabled ? <Badge variant="success">Yoqilgan</Badge> : <Badge variant="neutral">{"O'chiq"}</Badge>}
            <span>{o.debt.enabled ? `Soat ${hourLabel(o.debt.hour)} da yuboriladi` : off}</span>
          </p>
          {/* Either count: when every warning so far FAILED, nothing is "sent" yet some are still to go. */}
          {o.debt.today_sent > 0 || o.debt.today_left > 0 ? (
            <p className="text-ms-fg">{`Bugun: ${o.debt.today_sent} ta yuborildi · ${o.debt.today_left} ta qoldi`}</p>
          ) : null}
          <p className="text-ms-fg">
            {o.debt.next_day
              ? `Keyingisi: ${dayLabel(o.debt.next_day)} · ${plural(o.debt.next_count, "talaba")}`
              : o.debt.enabled
                ? "Oldinda eslatma kuni yo'q."
                : "O'chirilgan — yoqilmaguncha eslatma kuni yo'q."}
          </p>
        </Card>
      </div>

      <TestSmsForm pricePerPart={o.price_per_part} />
    </div>
  );
}

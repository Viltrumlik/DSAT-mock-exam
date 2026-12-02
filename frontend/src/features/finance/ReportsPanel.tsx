"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { Segmented, StatTile, signedAmount, uzCount } from "@/features/console/ui";
import { BarChart, ChartFrame, ShareBars } from "@/features/console/graphics";
import { monthBounds } from "./ExpensesPanel";
import { BOX, CAPTION, CONTROL, LoadError, Loading, SOM, TABLE, TD, TD_R, TH, TH_R, TR, day, methodLabel, som } from "./FinancePanels";
import { usePeriodReport, type PeriodReport } from "./reportApi";

/**
 * Reports for a period, lc-up's "Hisobotlar" (owner 22 Nov 2026: reports leave lc-up too; design approved the same
 * day): today, this week, this month or any stretch. What came in and how, what went out and on what, the net, what
 * the lessons earned, the students in a paid seat each day (lc-up's "Aktiv talabalar hisoboti"), who started, left or
 * froze, and what was owed as the period ended.
 */

type Period = "today" | "week" | "month" | "range";

const LABEL = "flex flex-col gap-1 text-[12px] text-ms-fg-3";

function iso(date: Date): string {
  const part = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`;
}

/** The stretch a period covers, on the admin's own calendar: a week runs Monday to Sunday. */
export function periodBounds(period: Exclude<Period, "range">, now: Date = new Date()): { from: string; to: string } {
  if (period === "today") return { from: iso(now), to: iso(now) };
  if (period === "month") return monthBounds(now);
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return { from: iso(monday), to: iso(sunday) };
}

const amount = (n: number) => signedAmount(n);

function MoneyTiles({ r }: { r: PeriodReport }) {
  return (
    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
      <StatTile label="Kirim" value={amount(r.money_in.paid)} unit={SOM} sub={uzCount(r.money_in.payments, "to'lov")} />
      <StatTile label="Qaytarishlar" value={amount(r.money_in.refunded)} unit={SOM} delay={30} />
      <StatTile
        label="Chiqim"
        value={amount(-r.money_out.total)}
        unit={SOM}
        sub={uzCount(r.money_out.count, "xarajat")}
        delay={60}
      />
      <StatTile
        label="Sof"
        value={amount(r.net)}
        unit={SOM}
        tone={r.net < 0 ? "critical" : r.net > 0 ? "positive" : undefined}
        sub="kirimdan qaytarishlar va xarajatlar ayirilgan"
        delay={90}
      />
      <StatTile
        label="Darslardan topilgan"
        value={amount(r.earned.total)}
        unit={SOM}
        sub="talabalardan yechilgan, qaytarilgan darslar ayirilgan"
        delay={120}
      />
      {r.debt.total === null ? (
        <StatTile label={`Qarz (${day(r.debt.as_of)})`} value="—" sub="kassa ochilishidan oldin" delay={150} />
      ) : (
        <StatTile
          label={`Qarz (${day(r.debt.as_of)})`}
          value={amount(r.debt.total)}
          unit={SOM}
          tone={r.debt.total > 0 ? "critical" : "positive"}
          sub={`${uzCount(r.debt.debtors ?? 0, "talaba")} qarzdor`}
          delay={150}
        />
      )}
    </div>
  );
}

function Shares({ r }: { r: PeriodReport }) {
  const methods = r.money_in.by_method.map((m) => ({ label: methodLabel(m.method), value: m.total }));
  const categories = r.money_out.by_category.map((c) => ({ label: c.name, value: c.total }));
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <div className={cn(BOX, "p-5")}>
        <ChartFrame
          title="Kirim to'lov usullari bo'yicha"
          table={{ head: ["To'lov usuli", `Summa, ${SOM}`], rows: methods.map((m) => [m.label, amount(m.value)]) }}
        >
          {methods.length ? (
            <ShareBars rows={methods} format={som} restNoun={["usul", "usul"]} tone="primary" />
          ) : (
            <p className="text-[14px] text-ms-fg-3">Bu davrda to&apos;lovlar yo&apos;q.</p>
          )}
        </ChartFrame>
      </div>
      <div className={cn(BOX, "p-5")}>
        <ChartFrame
          title="Chiqim xarajat turlari bo'yicha"
          table={{ head: ["Xarajat turi", `Summa, ${SOM}`], rows: categories.map((c) => [c.label, amount(c.value)]) }}
        >
          {categories.length ? (
            <ShareBars rows={categories} format={som} restNoun={["tur", "tur"]} tone="critical" />
          ) : (
            <p className="text-[14px] text-ms-fg-3">Bu davrda xarajatlar yo&apos;q.</p>
          )}
        </ChartFrame>
      </div>
    </div>
  );
}

function Earned({ r }: { r: PeriodReport }) {
  const e = r.earned;
  const rows: [string, number][] = [
    ["Darslar", e.lessons],
    ["Birinchi oylar", e.first_months],
    ["Oylik to'lovlar", e.monthly],
    ...(e.other ? ([["Boshqa summalar", e.other]] as [string, number][]) : []),
    ["Qaytarilgan darslar", -e.given_back],
  ];
  return (
    <section aria-label="Topilgan" className={BOX}>
      <h2 className={CAPTION}>Topilgan</h2>
      <table className={TABLE}>
        <caption className="sr-only">Darslardan topilgan pul</caption>
        <thead>
          <tr>
            <th scope="col" className={TH}>Manba</th>
            <th scope="col" className={TH_R}>Summa, {SOM}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className={TR}>
              <td className={TD}>{label}</td>
              <td className={TD_R}>{amount(value)}</td>
            </tr>
          ))}
          <tr className={TR}>
            <td className={cn(TD, "font-semibold")}>Jami</td>
            <td className={cn(TD_R, "font-semibold")}>{amount(e.total)}</td>
          </tr>
        </tbody>
      </table>
      {e.adjustments ? (
        <p className="border-t border-ms-border px-4 py-2 text-[13px] text-ms-fg-3">
          Bu davrdagi tuzatishlar (yuqorida hisoblanmagan): {som(e.adjustments)}.
        </p>
      ) : null}
    </section>
  );
}

function Students({ r }: { r: PeriodReport }) {
  const s = r.students;
  const bars = s.active_per_day.map((d) => ({ label: String(Number(d.day.slice(8))), full: day(d.day), values: [d.count] }));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="To'langan o'rinda" value={s.active_at_end} sub="oxirgi kunda" />
        <StatTile label="Boshladi" value={s.new} sub="birinchi to'langan kuni" delay={30} />
        <StatTile label="Chiqib ketdi" value={s.left} sub="boshqa guruhga o'tmagan" delay={60} />
        <StatTile label="O'rnini muzlatdi" value={s.froze} delay={90} />
        <StatTile
          label="Qarz uchun muzlatilgan"
          value={s.frozen_for_debt_now}
          tone={s.frozen_for_debt_now ? "frozen" : undefined}
          sub="hozir"
          delay={120}
        />
      </div>
      {bars.length > 1 ? (
        <div className={cn(BOX, "p-5")}>
          <BarChart title="To'langan o'rindagi talabalar, har kuni" series={[{ label: "Talabalar", tone: "primary" }]} bars={bars} />
        </div>
      ) : null}
    </div>
  );
}

export function ReportsPanel() {
  const [period, setPeriod] = useState<Period>("month");
  const [range, setRange] = useState(() => monthBounds());
  const bounds = period === "range" ? range : periodBounds(period);
  const q = usePeriodReport(bounds.from, bounds.to);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <Segmented<Period>
          label="Hisobot davri"
          size="sm"
          value={period}
          onChange={setPeriod}
          options={[
            { value: "today", label: "Bugun" },
            { value: "week", label: "Shu hafta" },
            { value: "month", label: "Shu oy" },
            { value: "range", label: "Sanalar…" },
          ]}
        />
        {period === "range" ? (
          <>
            <label className={LABEL}>
              Dan
              <input
                aria-label="Dan"
                type="date"
                className={CONTROL}
                value={range.from}
                onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))}
              />
            </label>
            <label className={LABEL}>
              Gacha
              <input
                aria-label="Gacha"
                type="date"
                className={CONTROL}
                value={range.to}
                onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))}
              />
            </label>
          </>
        ) : null}
        <span className="pb-2 text-[13px] text-ms-fg-3">
          {day(bounds.from)}
          {bounds.to !== bounds.from ? ` – ${day(bounds.to)}` : ""}
        </span>
      </div>
      {q.isLoading ? <Loading /> : null}
      {q.error ? <LoadError error={q.error} onRetry={() => void q.refetch()} what="Xatolik yuz berdi: hisobot yuklanmadi." /> : null}
      {q.data ? (
        <>
          {q.data.ledger_opened && q.data.from < q.data.ledger_opened ? (
            <p className="text-[13px] text-ms-fg-3">
              Bu davr kassa ochilgan kundan ({day(q.data.ledger_opened)}) oldin boshlanadi. To&apos;lovlar to&apos;liq shu
              yerda; o&apos;sha kungacha lc-up yechgan summalar boshlang&apos;ich balanslar ichida, shuning uchun topilgan pul,
              talabalar va qarz faqat shu kundan boshlab hisoblanadi.
            </p>
          ) : null}
          <MoneyTiles r={q.data} />
          <Shares r={q.data} />
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Earned r={q.data} />
            <Students r={q.data} />
          </div>
        </>
      ) : null}
    </div>
  );
}

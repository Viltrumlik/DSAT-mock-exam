"use client";

import { Fragment, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { CourseTag, balanceVerdict, courseLevelOf, signedAmount, uzDate, uzMoney } from "@/features/console/ui";
import { SCHOOL_TIME_ZONE, toSchoolDateKey } from "@/lib/schoolTime";
import { ENTER_LABEL, EntryForm, SeatPriceForm, VoidForm } from "./LedgerEntryForm";
import {
  BOX,
  Btn,
  CAPTION,
  CONTROL,
  Figure,
  LoadError,
  Loading,
  SOM,
  TABLE,
  TD,
  TD_R,
  TEXT_BUTTON,
  TH,
  TH_R,
  TR,
  day,
  methodLabel,
  monthLabel,
} from "./FinancePanels";
import type { EnterableKind, LedgerComparison, LedgerEntry, LedgerProblem, LedgerScope, LedgerSeat } from "./billingApi";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { useLedgerAccount, useLedgerAccounts, useLedgerSummary } from "./billingHooks";

/**
 * The Ledger tab of /ops/finance ("Kassa", in lc-up's words): the centre's own ledger beside lc-up, and how the two compare. Nothing anyone
 * else sees depends on it until the cutover, and until then it is read-only: `LedgerEntryForm` appears only
 * when the server says money is entered here.
 *
 * "Every balance matches" is said only by a comparison that really ran: a failed read, no comparison yet and
 * a comparison the sync could not support each say so in their own words.
 */

type View = "differences" | LedgerScope;

const VIEWS: { value: View; label: string }[] = [
  { value: "differences", label: "Farqlar" },
  { value: "current", label: "Joriy talabalar" },
  { value: "former", label: "Sobiq talabalar" },
];

const SEAT_STATE: Record<string, string> = { active: "Faol", trial: "Demo", frozen: "Muzlatilgan", left: "Chiqib ketgan" };

/** A balance or an amount as a signed number only (owner, 22 Nov 2026): "−153 846", "3 000", "0". */
function money(amount: number) {
  return <span className={amount < 0 ? "text-ms-critical-fg" : undefined}>{signedAmount(amount)}</span>;
}

function moment(iso: string | null): string {
  if (!iso) return "hali yo'q";
  // The server writes these in UTC, so the date is read off the school's clock too, not sliced.
  const time = new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: SCHOOL_TIME_ZONE });
  return `${day(toSchoolDateKey(iso))}, ${time}`;
}

function Problems({ problems }: { problems: LedgerProblem[] }) {
  if (!problems.length) return null;
  return (
    <section aria-label="So'nggi muammolar" className={BOX}>
      <h2 className={CAPTION}>So&apos;nggi muammolar</h2>
      <ul className="divide-y divide-ms-line text-[13px]">
        {problems.map((problem) => (
          <li key={`${problem.at}-${problem.kind}`} className="px-3 py-2">
            <span className="text-ms-fg-3">{moment(problem.at)}</span>
            {[...problem.errors, ...problem.alerts].map((line) => (
              <p key={line} className="text-ms-critical-fg">{line}</p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Differences({ comparison, onOpen }: { comparison: LedgerComparison | null; onOpen: (id: number) => void }) {
  if (!comparison) {
    return <p className="text-[13px] text-ms-fg-3">Hali solishtirilmagan. Birinchisi soat 23:40 da o&apos;tadi.</p>;
  }
  if (!comparison.ok) {
    return (
      <div role="alert" className={cn(BOX, "px-3 py-3 text-[13px] text-ms-critical-fg")}>
        {comparison.alerts.join(" ") || "Bu solishtirish o'tmadi."}
      </div>
    );
  }
  if (!comparison.rows.length) {
    return <p className="text-[13px] text-ms-fg">Barcha balanslar lc-up bilan mos.</p>;
  }
  return (
    <section aria-label="Farqlar" className={BOX}>
      <h2 className={CAPTION}>Farqlar ({day(comparison.day)})</h2>
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <caption className="sr-only">Kassadagi balansi lc-up&apos;dan farq qiladigan talabalar</caption>
          <thead>
            <tr>
              <th scope="col" className={TH}>Talaba</th>
              <th scope="col" className={TH_R}>Kassa, {SOM}</th>
              <th scope="col" className={TH_R}>lc-up, {SOM}</th>
              <th scope="col" className={TH_R}>Farq, {SOM}</th>
            </tr>
          </thead>
          <tbody>
            {comparison.rows.map((row) => (
              <tr key={`${row.account_id ?? "none"}-${row.name}`} className={TR}>
                <td className={TD}>
                  {row.account_id === null ? (
                    <>
                      {row.name} <span className="text-[12px] text-ms-fg-3">Kassada yo&apos;q</span>
                    </>
                  ) : (
                    <button type="button" className={TEXT_BUTTON} onClick={() => onOpen(row.account_id as number)}>
                      {row.name}
                    </button>
                  )}
                </td>
                <td className={TD_R}>{money(row.ours)}</td>
                <td className={TD_R}>{money(row.lcup)}</td>
                <td className={TD_R} data-verdict="attention">{signedAmount(row.diff)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Students({ scope, onOpen }: { scope: LedgerScope; onOpen: (id: number) => void }) {
  const q = useLedgerAccounts(scope);
  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return q.data ?? [];
    return (q.data ?? []).filter((row) => row.name.toLowerCase().includes(needle) || row.phone.includes(needle));
  }, [q.data, search]);
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <LoadError error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data.length) return <p className="text-[13px] text-ms-fg-3">Hech kim yo&apos;q.</p>;
  return (
    <div className="space-y-2">
      <input
        type="search"
        aria-label="Talabani ism yoki telefon bo'yicha topish"
        placeholder="Ism yoki telefon"
        className={cn(CONTROL, "w-64 max-w-full")}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <section aria-label="Talabalar" className={BOX}>
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <caption className="sr-only">Talabalar va kassadagi balansi, eng ko&apos;p qarzdor birinchi</caption>
            <thead>
              <tr>
                <th scope="col" className={TH}>Talaba</th>
                <th scope="col" className={TH}>Telefon</th>
                <th scope="col" className={TH_R}>Balans, {SOM}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id} className={TR}>
                  <td className={TD}>
                    <button type="button" className={TEXT_BUTTON} onClick={() => onOpen(row.id)}>
                      {row.name}
                    </button>
                  </td>
                  <td className={TD}>{row.phone || "—"}</td>
                  <td className={TD_R} data-verdict={balanceVerdict(row.balance)}>{money(row.balance)}</td>
                </tr>
              ))}
              {shown.length ? null : (
                <tr>
                  <td colSpan={3} className={cn(TD, "text-ms-fg-3")}>Ma&apos;lumot topilmadi</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function entryDetails(entry: LedgerEntry): string {
  const parts = [
    entry.month ? monthLabel(entry.month) : "",
    entry.method ? methodLabel(entry.method) : "",
    entry.note,
    entry.by,
  ];
  return parts.filter(Boolean).join(" · ");
}

function priceWord(price: number | null): string {
  if (price === null) return "guruh narxi";
  return price === 0 ? "grant" : uzMoney(price);
}

function seatPrice(seat: LedgerSeat): string {
  if (seat.personal_price === null || seat.personal_price === undefined) return `oyiga ${uzMoney(seat.price)}`;
  const group = `(guruh narxi ${uzMoney(seat.price)})`;
  return seat.personal_price === 0
    ? `Grant, hech narsa olinmaydi ${group}`
    : `oyiga ${uzMoney(seat.personal_price)}, shaxsiy narx ${group}`;
}

function voidedText(entry: LedgerEntry): string {
  return `Bekor qilingan${entry.voided_by ? ` (${entry.voided_by})` : ""}: ${entry.void_reason}`;
}

const ENTERABLE: EnterableKind[] = ["payment", "refund", "adjust"];
/** What each kind of row needs: a payment or a refund is `take_payment`, an adjustment `adjust_balance`. */
const ENTER_NEEDS: Record<EnterableKind, string> = { payment: P.takePayment, refund: P.takePayment, adjust: P.adjustBalance };

function AccountView({ id, onBack }: { id: number; onBack: () => void }) {
  const q = useLedgerAccount(id);
  const [entering, setEntering] = useState<EnterableKind | null>(null);
  const [voiding, setVoiding] = useState<number | null>(null);
  const [pricing, setPricing] = useState<number | null>(null);
  const can = useCan();
  const enterable = ENTERABLE.filter((kind) => can(ENTER_NEEDS[kind]));
  const back = <Btn onClick={onBack}>Kassaga qaytish</Btn>;
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) {
    return (
      <div className="space-y-3">
        {back}
        <LoadError error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  }
  const account = q.data;
  return (
    <div className="space-y-3">
      {back}
      <header>
        <h2 className="text-[15px] font-semibold text-ms-fg">{account.name}</h2>
        <p className="text-[13px] text-ms-fg-3">
          {account.phone || "Telefon yo'q"} · Balans {money(account.balance)} {SOM}
        </p>
        {account.rules?.mode === "lesson" ? (
          <p className="text-[13px] text-ms-fg-3">
            Har dars uchun to&apos;laydi
            {account.rules.lesson_price ? `: bir dars ${signedAmount(account.rules.lesson_price)} ${SOM}` : ""} (oylik narx ÷{" "}
            {account.rules.lessons_per_month}) · hisobni to&apos;ldirish kamida{" "}
            {money(account.rules.least_payment ?? account.rules.min_topup)} {SOM}
            {account.rules.first_month_fee
              ? ` · birinchi oy ${signedAmount(account.rules.first_month_fee)} ${SOM}` +
                (account.rules.first_month_until ? `, ${uzDate(account.rules.first_month_until)} gacha bo'lgan darslar uchun` : "")
              : ""}
            {" · balans noldan tushsa muzlatiladi"}
          </p>
        ) : null}
        {account.seats.map((seat) => (
          <div key={seat.id} className="text-[13px] text-ms-fg-3">
            <p>
              {seat.group_name} · {SEAT_STATE[seat.state] ?? seat.state} · {seatPrice(seat)}{" "}
              {pricing === seat.id || !can(P.setPrices) ? null : (
                <button type="button" className={TEXT_BUTTON} onClick={() => setPricing(seat.id)}>
                  Shaxsiy narx
                </button>
              )}
            </p>
            {pricing === seat.id ? <SeatPriceForm seat={seat} onClose={() => setPricing(null)} /> : null}
            {seat.price_changes?.map((change) => (
              <p key={change.at} className="text-[12px]">
                {moment(change.at)} · {change.by || "—"} · {priceWord(change.old_price)} → {priceWord(change.new_price)} · {change.reason}
              </p>
            ))}
          </div>
        ))}
      </header>
      {account.payments_open && enterable.length > 0 ? (
        entering ? (
          <EntryForm
            accountId={account.id}
            balance={account.balance}
            kind={entering}
            seats={account.seats}
            leastPayment={account.rules?.mode === "lesson" ? account.rules.least_payment : undefined}
            onClose={() => setEntering(null)}
          />
        ) : (
          <div role="group" aria-label="Pul kiritish" className="flex flex-wrap gap-1">
            {enterable.map((kind) => (
              <Btn key={kind} onClick={() => setEntering(kind)}>{ENTER_LABEL[kind]}</Btn>
            ))}
          </div>
        )
      ) : null}
      <section aria-label="Yozuvlar" className={BOX}>
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <caption className="sr-only">Pulning har bir harakati, eng eskisi birinchi</caption>
            <thead>
              <tr>
                <th scope="col" className={TH}>Sana</th>
                <th scope="col" className={TH}>Nima</th>
                <th scope="col" className={TH_R}>Summa, {SOM}</th>
                <th scope="col" className={TH_R}>Qoldiq, {SOM}</th>
                <th scope="col" className={TH}>Guruh</th>
                <th scope="col" className={TH}>Batafsil</th>
              </tr>
            </thead>
            <tbody>
              {account.rows.map((entry) => (
                <Fragment key={entry.id}>
                  <tr className={TR}>
                    <td className={TD}>{day(entry.day)}</td>
                    <td className={TD}>{entry.label}</td>
                    <td className={TD_R}>
                      {entry.voided_at ? (
                        <span className="text-ms-fg-3 line-through">{signedAmount(entry.amount)}</span>
                      ) : (
                        money(entry.amount)
                      )}
                    </td>
                    <td className={TD_R} data-verdict={balanceVerdict(entry.running)}>{money(entry.running)}</td>
                    {/* The group the money is for; a row written before payments carried one says "—". */}
                    <td className={TD} data-entry-group>
                      {entry.group ? (
                        <CourseTag level={courseLevelOf(null, entry.group)} size="sm">
                          {entry.group}
                        </CourseTag>
                      ) : (
                        <span className="text-ms-fg-3">—</span>
                      )}
                    </td>
                    <td className={cn(TD, "text-ms-fg-3")}>
                      {entry.voided_at ? voidedText(entry) : entryDetails(entry) || "—"}
                      {account.payments_open && entry.can_void && can(P.voidPayment) && voiding !== entry.id ? (
                        <>
                          {" "}
                          <button type="button" className={TEXT_BUTTON} onClick={() => setVoiding(entry.id)}>
                            Bekor qilish
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                  {voiding === entry.id ? (
                    <tr>
                      <td colSpan={6} className={TD}>
                        <VoidForm entryId={entry.id} onClose={() => setVoiding(null)} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** The lc-up comparison tiles; `attention` tints the ones that need a look, which only a live comparison does. */
function comparisonFigures(counts: Partial<Record<"matched" | "small" | "big" | "unknown" | "missing", number>>, attention: boolean) {
  return (
    <>
      <Figure label="Mos" value={String(counts.matched ?? 0)} />
      <Figure label="Kichik farqlar" value={String(counts.small ?? 0)} />
      <Figure label="Katta farqlar" value={String(counts.big ?? 0)} debt={attention && (counts.big ?? 0) > 0} />
      <Figure label="lc-up balansi noma'lum" value={String(counts.unknown ?? 0)} />
      <Figure label="Bizda yo'q" value={String(counts.missing ?? 0)} debt={attention && (counts.missing ?? 0) > 0} />
    </>
  );
}

export function LedgerPanel() {
  const q = useLedgerSummary();
  const [accountId, setAccountId] = useState<number | null>(null);
  const [view, setView] = useState<View>("differences");
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <LoadError error={q.error} onRetry={() => void q.refetch()} />;
  const summary = q.data;
  if (!summary.opened_at) {
    return <p className="text-[13px] text-ms-fg-3">Kassa hali ochilmagan.</p>;
  }
  if (accountId !== null) return <AccountView id={accountId} onBack={() => setAccountId(null)} />;
  const counts = summary.comparison?.ok ? summary.comparison.counts : null;
  const ours = Boolean(summary.ledger_is_ours);
  return (
    <div className="space-y-3">
      {summary.ledger_is_ours ? (
        <p className="text-[13px] text-ms-fg-3">
          Bu kassa markazning hisobi: to&apos;lovlar, qaytarishlar va darslar uchun yechilgan summalar shu yerda
          yuritiladi.
        </p>
      ) : (
        <p className="text-[13px] text-ms-fg-3">
          Kassa lc-up bilan yonma-yon yuradi va hozircha hech narsani o&apos;zgartirmaydi: to&apos;lovlar hali lc-up&apos;da
          kiritiladi.{" "}
          {summary.enabled ? `lc-up oxirgi marta kuzatilgan: ${moment(summary.last_tick_at)}.` : "lc-up'ni kuzatish o'chirilgan."}
        </p>
      )}
      {/* Seven figures leave a hole in two or four columns, so the last one takes the rest of its row. */}
      <dl
        className={cn(
          "grid grid-cols-2 gap-px overflow-hidden rounded-ms-card border border-ms-border bg-ms-grid sm:grid-cols-4 xl:grid-cols-7",
          counts && !ours && "[&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1",
        )}
      >
        <Figure label="Hisoblar" value={String(summary.accounts)} />
        <Figure label="Sobiq talabalar" value={String(summary.former)} />
        {counts && !ours ? comparisonFigures(counts, true) : null}
      </dl>
      {counts && ours ? (
        <section aria-label="lc-up bilan solishtirish (tarix)" className="space-y-2">
          <h2 className={CAPTION}>lc-up bilan solishtirish (tarix, oxirgisi {day(summary.comparison?.day)})</h2>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-ms-card border border-ms-border bg-ms-grid sm:grid-cols-5">
            {comparisonFigures(counts, false)}
          </dl>
        </section>
      ) : null}
      {counts && !ours ? (
        <p className="text-[12px] text-ms-fg-3">
          Solishtirilgan sana: {day(summary.comparison?.day)}. Kichik farq — {uzMoney(1000)}gacha, odatda yaxlitlash.
        </p>
      ) : null}
      <Problems problems={summary.problems} />
      <div role="group" aria-label="Kassa ko'rinishi" className="flex flex-wrap gap-1">
        {VIEWS.map((item) => (
          <Btn key={item.value} primary={view === item.value} aria-pressed={view === item.value} onClick={() => setView(item.value)}>
            {item.label}
          </Btn>
        ))}
      </div>
      {view === "differences" ? <Differences comparison={summary.comparison} onOpen={setAccountId} /> : null}
      {view !== "differences" ? <Students key={view} scope={view} onOpen={setAccountId} /> : null}
    </div>
  );
}

"use client";

import { useId, useState } from "react";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { NotKept } from "@/features/ops/detail/NotKept";
import { dayText } from "@/features/ops/detail/groupFacts";
import {
  Badge,
  Button,
  DateField,
  EmptyRow,
  ErrorState,
  Field,
  LoadingState,
  Menu,
  MoneyInput,
  Segmented,
  Select,
  Switch,
  TextArea,
  TextInput,
  signedAmount,
  type BadgeTone,
} from "@/features/console/ui";
import { cn } from "@/lib/cn";
import type { LedgerAccount, LedgerSeat } from "@/features/finance/billingApi";
import { useLedgerAccount } from "@/features/finance/billingHooks";
import { SeatPriceForm } from "@/features/finance/LedgerEntryForm";
import { useAddDiscount, useCancelDiscount, useDiscounts, type DiscountRow, type DiscountState } from "@/features/finance/api/discounts";
import { AddButton, CLOSED_TEXT, FormDialog, ReasonDialog, monthBounds } from "@/features/finance/salaries/moliyaKit";
import { useOfficeOptions } from "@/features/office/officeApi";
import { ReasonChoices } from "@/features/office/ReasonChoices";
import { PartBody } from "../Fieldset";

/**
 * The profile's Chegirma tab, as lc-up's (`04d-talaba-tab-chegirma`, moliya/PLAN.md decision 4): per group, the dated
 * discounts — a sum or a percent off the monthly charge, why, whether it touches the teacher's share, from–to, and
 * whether it is in force — given with "Chegirma berish" and cancelled with a reason (`manage_expenses`, after the
 * cutover; until then lc-up keeps them and the server refuses). They change charges only once our ledger bills.
 *
 * Below them stays what the tab showed before: a price agreed for one student in one group (`billing.Seat
 * .personal_price`, 0 a grant), changed by whoever sets prices (`set_prices`) with the ledger's own form.
 */

const STATE_TONE: Record<DiscountState, BadgeTone> = {
  active: "positive",
  waiting: "info",
  ended: "neutral",
  cancelled: "critical",
};

const STATE_LABEL: Record<DiscountState, string> = {
  active: "Amalda",
  waiting: "Kutilmoqda",
  ended: "Tugagan",
  cancelled: "Bekor qilingan",
};

function priceWord(price: number | null): string {
  if (price === null) return "guruh narxi";
  return price === 0 ? "grant" : `${signedAmount(price)} so'm`;
}

/** "100,000 so'm" or "20 %": a discount's value. */
export function discountValue(d: Pick<DiscountRow, "amount" | "percent">): string {
  if (d.percent !== null && d.percent !== undefined) return `${String(d.percent).replace(".", ",")} %`;
  return `${signedAmount(d.amount ?? 0)} so'm`;
}

/** A typed percent, "12,5" or "12.5" → 12.5; null when it is not a number above 0 and at most 100. */
export function parsePercent(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return n > 0 && n <= 100 ? n : null;
}

export function DiscountsSection({ accountId }: { accountId: number | null }) {
  if (accountId === null) {
    return <NotKept>Chegirma yo&apos;q: bu talabaning markaz kassasida hali hisobi yo&apos;q.</NotKept>;
  }
  return <Discounts accountId={accountId} />;
}

function Discounts({ accountId }: { accountId: number }) {
  const can = useCan();
  const query = useLedgerAccount(accountId);
  const discounts = useDiscounts(accountId);
  const cancel = useCancelDiscount();
  const [giving, setGiving] = useState(false);
  const [cancelling, setCancelling] = useState<DiscountRow | null>(null);
  const account = query.data;
  const manage = can(P.manageExpenses);
  // Before the cutover the server refuses discounts; the ledger account says whether it is open.
  const closed = !manage ? "Chegirmani hisobchi va rahbar beradi." : account && !account.payments_open ? CLOSED_TEXT : null;
  const rows = discounts.data ?? [];
  const columns = 8;

  return (
    <section aria-label="Chegirma" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-ms-h text-ms-fg">Chegirma</h2>
        <span className="flex-1" />
        {account ? <AddButton solid label="Chegirma berish" closed={closed} onClick={() => setGiving(true)} /> : null}
      </div>

      {discounts.error ? (
        <ErrorState what="chegirmalar" onRetry={() => void discounts.refetch()} />
      ) : (
        <div className="overflow-x-auto rounded-ms-ctl border border-ms-grid">
          <table className="ms-strips w-full min-w-[820px] text-[14px]">
            <caption className="sr-only">Chegirmalar</caption>
            <thead>
              <tr>
                <th scope="col" className="px-3 text-left">Guruh</th>
                <th scope="col" className="px-3 text-right">Qiymat</th>
                <th scope="col" className="px-3 text-left">Dan</th>
                <th scope="col" className="px-3 text-left">Gacha</th>
                <th scope="col" className="px-3 text-left">O&apos;qituvchi ulushiga ta&apos;sir qiladimi?</th>
                <th scope="col" className="px-3 text-left">Sabab</th>
                <th scope="col" className="px-3 text-left">Holat</th>
                <th scope="col" className="w-0 px-3">
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {discounts.isLoading ? (
                <tr>
                  <td colSpan={columns}>
                    <LoadingState />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <EmptyRow colSpan={columns} />
              ) : (
                rows.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 font-medium">{d.group}</td>
                    <td className="whitespace-nowrap px-3 text-right font-semibold tabular-nums">{discountValue(d)}</td>
                    <td className="whitespace-nowrap px-3 tabular-nums">{dayText(d.starts)}</td>
                    <td className="whitespace-nowrap px-3 tabular-nums">{dayText(d.ends)}</td>
                    <td className="px-3">{d.teacher_share ? "Ha" : "Yo'q"}</td>
                    <td className="max-w-[18rem] px-3">
                      <span className="line-clamp-2 whitespace-normal">{d.reason}</span>
                      {d.state === "cancelled" && d.cancel_reason ? (
                        <span className="block whitespace-normal text-[13px] text-ms-fg-3">
                          Bekor qilindi{d.cancelled_by ? ` (${d.cancelled_by})` : ""}: {d.cancel_reason}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3">
                      <Badge tone={STATE_TONE[d.state] ?? "neutral"} dot>
                        {d.state_label || STATE_LABEL[d.state] || d.state}
                      </Badge>
                    </td>
                    <td className="w-0 whitespace-nowrap px-3 text-right">
                      {!closed && d.state !== "cancelled" ? (
                        <Menu
                          label={`Amallar: ${d.group}, ${discountValue(d)}`}
                          items={[{ label: "Bekor qilish", icon: "trash", danger: true, onSelect: () => setCancelling(d) }]}
                        />
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <PersonalPrices query={query} canSet={can(P.setPrices)} />

      {giving && account ? <GiveDiscount account={account} onClose={() => setGiving(false)} /> : null}
      <ReasonDialog
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        title={cancelling ? `${cancelling.group}: ${discountValue(cancelling)} chegirma bekor qilinsinmi?` : "Chegirma bekor qilinsinmi?"}
        label="Nega bekor qilinmoqda?"
        confirmLabel="Ha, bekor qilish"
        onConfirm={(reason) => cancel.mutateAsync({ id: cancelling!.id, reason })}
      >
        <p>Chegirma o&apos;chirilmaydi: &quot;Bekor qilingan&quot; bo&apos;lib qoladi. Shu oyning hisobi qayta yoziladi; o&apos;tgan oylar o&apos;zgarmaydi.</p>
      </ReasonDialog>
    </section>
  );
}

type Kind = "amount" | "percent";

function GiveDiscount({ account, onClose }: { account: LedgerAccount; onClose: () => void }) {
  const add = useAddDiscount();
  const [requestId] = useState(() => crypto.randomUUID());
  const [bounds] = useState(() => monthBounds());
  const seats = account.seats.filter((s) => s.state !== "left");
  const [seat, setSeat] = useState<string | null>(seats.length === 1 ? String(seats[0].id) : null);
  const [kind, setKind] = useState<Kind>("amount");
  const [amount, setAmount] = useState<number | null>(null);
  const [percentRaw, setPercentRaw] = useState("");
  const [reason, setReason] = useState("");
  const [teacherShare, setTeacherShare] = useState(false);
  const [starts, setStarts] = useState(bounds.from);
  const [ends, setEnds] = useState(bounds.to);
  const [typeId, setTypeId] = useState<string | null>(null);
  const reasonList = useId();
  const options = useOfficeOptions();
  const types = options.data?.discount_types ?? [];
  const percent = parsePercent(percentRaw);

  // Sozlamalar › Chegirma turlari: a type fills in the value, the teacher's share and (when empty) the reason.
  const pickType = (id: string) => {
    setTypeId(id);
    const type = types.find((t) => String(t.id) === id);
    if (!type) return;
    if (type.percent !== null) {
      setKind("percent");
      setPercentRaw(type.percent.replace(".", ","));
    } else {
      setKind("amount");
      setAmount(type.amount);
    }
    setTeacherShare(type.teacher_share);
    setReason((before) => (before.trim() ? before : type.name));
  };
  const value = kind === "amount" ? Boolean(amount && amount > 0) : percent !== null;
  const canSubmit = Boolean(seat && value && reason.trim() && starts && ends && ends >= starts);

  return (
    <FormDialog
      open
      title="Chegirma berish"
      onClose={onClose}
      canSubmit={canSubmit}
      busy={add.isPending}
      error={add.error}
      submitLabel="Chegirma berish"
      onSubmit={() =>
        add.mutate(
          {
            seat: Number(seat),
            ...(kind === "amount" ? { amount: amount ?? 0 } : { percent: percent ?? 0 }),
            reason: reason.trim(),
            starts,
            ends,
            teacher_share: teacherShare,
            request_id: requestId,
          },
          { onSuccess: onClose },
        )
      }
    >
      {types.length ? (
        <Field label="Chegirma turi" optional help="Tanlangan tur qiymatni to'ldiradi; uni o'zgartirish mumkin.">
          <Select
            value={typeId}
            onChange={pickType}
            placeholder="Turni tanlang"
            options={types.map((t) => ({ value: String(t.id), label: t.name, meta: discountValue({ amount: t.amount, percent: t.percent === null ? null : Number(t.percent) }) }))}
          />
        </Field>
      ) : null}
      <Field label="Guruh">
        <Select
          value={seat}
          onChange={setSeat}
          placeholder="Guruhni tanlang"
          options={seats.map((s: LedgerSeat) => ({ value: String(s.id), label: s.group_name, meta: `${signedAmount(s.price)} so'm` }))}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-[14px] font-medium text-ms-fg">Qiymat</span>
        <Segmented<Kind>
          label="Chegirma qiymati"
          size="sm"
          value={kind}
          onChange={setKind}
          options={[
            { value: "amount", label: "Summa" },
            { value: "percent", label: "Foiz" },
          ]}
        />
        {kind === "amount" ? (
          <MoneyInput value={amount} onChange={setAmount} aria-label="Chegirma summasi" />
        ) : (
          <TextInput
            aria-label="Chegirma foizi"
            inputMode="decimal"
            autoComplete="off"
            suffix="%"
            value={percentRaw}
            onChange={(e) => setPercentRaw(e.target.value)}
          />
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Boshlanish sanasi">
          <DateField value={starts} onChange={setStarts} />
        </Field>
        <Field label="Tugash sanasi" error={ends && starts && ends < starts ? "Tugash sanasi boshlanish sanasidan oldin." : null}>
          <DateField value={ends} onChange={setEnds} min={starts} />
        </Field>
      </div>
      <Field label="Sabab">
        <TextArea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <ReasonChoices kind="chegirma" id={reasonList} value={reason} onPick={setReason} className="mt-2" />
      </Field>
      <Switch
        checked={teacherShare}
        onChange={setTeacherShare}
        label="Chegirma o'qituvchi ulushiga ta'sir qiladi"
      />
    </FormDialog>
  );
}

/** What the tab showed before the dated discounts: a price agreed for one student in one group, and who changed it. */
function PersonalPrices({ query, canSet }: { query: ReturnType<typeof useLedgerAccount>; canSet: boolean }) {
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <section aria-label="Shaxsiy narx" className="flex flex-col gap-2">
      <h3 className="text-[15px] font-semibold text-ms-fg">Shaxsiy narx</h3>
      <p className="text-[13px] text-ms-fg-3">Bu talaba uchun bitta guruhda kelishilgan narx, markaz kassasidan.</p>
      <PartBody
        query={query}
        isEmpty={() => false}
        render={(account) => {
          const seats = account.seats.filter((s: LedgerSeat) => s.state !== "left" || s.personal_price !== null);
          if (!seats.length) return <p className="text-ms-fg-2">Kassada hech qaysi guruhda emas.</p>;
          return (
            <div className="overflow-x-auto rounded-ms-ctl border border-ms-grid">
              <table className="w-full min-w-[560px] text-[14px]">
                <thead>
                  <tr>
                    <th scope="col" className="px-3 text-left">Guruh</th>
                    <th scope="col" className="px-3 text-right">Guruh narxi, so&apos;m</th>
                    <th scope="col" className="px-3 text-right">Shaxsiy narx</th>
                    <th scope="col" className="px-3 text-left">Oxirgi o&apos;zgarish</th>
                    <th scope="col" className="w-0 px-3" />
                  </tr>
                </thead>
                <tbody>
                  {seats.map((seat) => {
                    const change = seat.price_changes[0];
                    return (
                      <tr key={seat.id}>
                        <td className="px-3 font-medium">
                          {seat.group_name}
                          {editing === seat.id ? (
                            <div className="mt-2 whitespace-normal">
                              <SeatPriceForm seat={seat} onClose={() => setEditing(null)} />
                            </div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-3 text-right tabular-nums">{signedAmount(seat.price)}</td>
                        <td className={cn("whitespace-nowrap px-3 text-right font-semibold tabular-nums")} data-verdict={seat.personal_price !== null ? "attention" : undefined}>
                          {seat.personal_price === null ? "Guruh narxi" : priceWord(seat.personal_price)}
                        </td>
                        <td className="px-3 text-ms-fg-2">
                          {change ? `${dayText(change.at)} · ${change.by || "—"} · ${priceWord(change.old_price)} → ${priceWord(change.new_price)} · ${change.reason}` : "—"}
                        </td>
                        <td className="w-0 whitespace-nowrap px-3 text-right">
                          {canSet && editing !== seat.id ? (
                            <Button size="sm" variant="ghost" onClick={() => setEditing(seat.id)}>
                              Shaxsiy narx
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }}
      />
    </section>
  );
}

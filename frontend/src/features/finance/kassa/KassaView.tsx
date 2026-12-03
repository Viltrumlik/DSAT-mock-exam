"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Banknote, CreditCard, Eye, EyeOff, Settings } from "lucide-react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/Icon";
import {
  ConfirmDialog,
  DateField,
  EmptyRow,
  ErrorState,
  Field,
  FilterRow,
  LoadingState,
  Menu,
  Select,
  TextInput,
  TotalLine,
  uzMoney,
} from "@/features/console/ui";
import { IconAction } from "@/features/ops/detail/IconAction";
import { formatApiErrorForToast } from "@/lib/apiError";
import { monthBounds } from "../ExpensesPanel";
import { BOX, LIST_TABLE, TD, TH, TR, day, methodLabel } from "../FinancePanels";
import {
  useKassa,
  useMoliyaMeta,
  useVoidTransfer,
  type ChiqimLine,
  type KassaFilter,
  type KassaReport,
  type KirimLine,
  type MethodKey,
  type MoliyaMeta,
  type TransferKind,
  type TransferRow,
} from "../api/kassa";
import { GatedButton, OpeningDialog, TransferDialog } from "./KassaDialogs";

/**
 * Moliya › Kassa as lc-up draws it (owner capture `f02`): on the left the kassa's three balances, then "Kirimlar" and
 * "Chiqimlar" by method with a thin bar and a share, then "Kassadagi pulni hisobga o'tkazish →"; on the right the
 * account's three balances and "O'tkazmalar ro'yhati" (Dan, Gacha, Tur bo'yicha, Tozalash) as strips. An eye in each
 * balance card hides its numbers, as lc-up's does.
 *
 * Until the owner enters the opening the balances are not known: "—" and a callout say so. Dan and Gacha choose the
 * period of the whole page (Kirim, Chiqim and the list); the balances are always at the period's end (or today).
 */

export const KASSA_CLOSED = "lc-up'dan o'tilgunga qadar moliya lc-up'da yuritiladi: bu yerda hali yozilmaydi.";
const HIDDEN = "••••••";

const PAYMENTS_HREF = "/ops/finance/tolovlar";
const EXPENSES_HREF = "/ops/finance/xarajatlar";

function balanceOf(report: KassaReport, key: MethodKey, pot: "kassa" | "hisob"): number | null {
  return report.balances?.find((b) => b.key === key)?.[pot] ?? null;
}

function Amount({ value, hidden }: { value: number | null; hidden: boolean }) {
  if (value === null) return <span className="text-ms-fg-3">—</span>;
  return (
    <span className={cn("tabular-nums", value < 0 ? "text-ms-critical" : "text-ms-positive")} data-verdict={value < 0 ? "critical" : "positive"}>
      {hidden ? `${HIDDEN} so'm` : uzMoney(value)}
    </span>
  );
}

function BalanceCard({
  items,
  hidden,
  onToggle,
  label,
}: {
  items: { label: string; value: number | null }[];
  hidden: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <section aria-label={label} className={cn(BOX, "relative px-5 py-6")}>
      <div className="absolute right-2 top-2">
        <IconAction label={hidden ? "Raqamlarni ko'rsatish" : "Raqamlarni yashirish"} icon={hidden ? Eye : EyeOff} onClick={onToggle} />
      </div>
      <dl className="grid grid-cols-1 gap-4 pr-8 text-center sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.label} className="flex min-w-0 flex-col gap-1">
            <dd className="order-1 text-[19px] font-semibold leading-6">
              <Amount value={item.value} hidden={hidden} />
            </dd>
            <dt className="order-2 text-[13px] text-ms-fg-3">{item.label}</dt>
          </div>
        ))}
      </dl>
    </section>
  );
}

function FlowCard({
  title,
  tone,
  href,
  lines,
  hidden,
}: {
  title: string;
  tone: "in" | "out";
  href: string;
  lines: (KirimLine | ChiqimLine)[];
  hidden: boolean;
}) {
  const Glyph = tone === "in" ? Banknote : CreditCard;
  const bar = tone === "in" ? "bg-ms-positive" : "bg-ms-critical";
  return (
    <section aria-label={title} className={cn(BOX, "flex flex-col gap-4 px-5 py-5")}>
      <div className="flex flex-col gap-2">
        <h2 className="text-[20px] font-semibold text-ms-fg">{title}</h2>
        <Link
          href={href}
          prefetch={false}
          className={cn(
            "inline-flex items-center gap-1 self-end rounded-[6px] border px-2 py-0.5 text-[14px] font-semibold",
            tone === "in" ? "border-ms-positive-line text-ms-positive-fg" : "border-ms-critical-line text-ms-critical-fg",
          )}
        >
          <ArrowUpRight aria-hidden size={15} />
          batafsil
          <span className="sr-only">: {title}</span>
        </Link>
      </div>
      <ul className="flex flex-col gap-4">
        {lines.map((line) => (
          <li key={line.key} className="flex flex-col gap-1.5" data-method={line.key}>
            <div className="flex items-center justify-between gap-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-ms-surface-2 text-ms-fg-2">
                <Glyph aria-hidden size={18} />
              </span>
              <span className="text-[15px] font-semibold tabular-nums text-ms-fg">{hidden ? `${HIDDEN} so'm` : uzMoney(line.total)}</span>
            </div>
            <span aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-ms-surface-2">
              <span className={cn("block h-full rounded-full", bar)} style={{ width: `${Math.max(0, Math.min(100, line.percent))}%` }} />
            </span>
            <div className="flex items-center justify-between gap-2 text-[15px]">
              <span className="text-ms-fg">{methodLabel(line.method)}</span>
              <span className="tabular-nums text-ms-fg-3">{Math.round(line.percent)}%</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OpeningCallout({ meta, onEnter }: { meta: MoliyaMeta; onEnter: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-ms-ctl border border-ms-attention-line bg-ms-attention-soft px-4 py-3 text-[14px]">
      <Icon name="warn" className="shrink-0 text-ms-attention-fg" />
      <span className="min-w-0 flex-1">
        <b className="font-semibold text-ms-fg">Kassa qoldig&apos;i hali kiritilmagan</b>{" "}
        <span className="text-ms-fg-2">
          Balanslar boshlang&apos;ich qoldiq kiritilgandan keyin hisoblanadi: lc-up&apos;dagi Kassa sahifasidagi oltita raqam bir
          marta kiritiladi.
        </span>
      </span>
      {meta.can_set_opening ? (
        <GatedButton primary reason={meta.open ? null : KASSA_CLOSED} onClick={onEnter}>
          Qoldiqni kiritish
        </GatedButton>
      ) : null}
    </div>
  );
}

function VoidDialog({ row, onClose }: { row: TransferRow | null; onClose: () => void }) {
  const voidIt = useVoidTransfer();
  const [reason, setReason] = useState("");
  const [shownFor, setShownFor] = useState<number | null>(null);
  if ((row?.id ?? null) !== shownFor) {
    setShownFor(row?.id ?? null);
    setReason("");
  }
  return (
    <ConfirmDialog
      open={row !== null}
      onClose={onClose}
      title="O'tkazmani bekor qilish"
      icon="trash"
      tone="critical"
      confirmLabel="O'tkazmani bekor qilish"
      busyLabel="Bekor qilinmoqda…"
      onConfirm={async () => {
        if (!row) return;
        if (!reason.trim()) throw new Error("Yozuv nega bekor qilinayotganini yozing.");
        try {
          await voidIt.mutateAsync({ id: row.id, reason: reason.trim() });
        } catch (e) {
          throw new Error(formatApiErrorForToast(e));
        }
      }}
    >
      {row ? (
        <p>
          {day(row.day)} · {row.kind_label} · {uzMoney(row.amount)}. Yozuv o&apos;chirilmaydi: arxivga o&apos;tadi va balansdan chiqadi.
        </p>
      ) : null}
      <Field label="Sabab">
        <TextInput value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ConfirmDialog>
  );
}

function TransfersTable({
  report,
  manage,
  onVoid,
}: {
  report: KassaReport;
  manage: boolean;
  onVoid: (row: TransferRow) => void;
}) {
  const rows = report.transfers.rows;
  const columns = manage ? 7 : 6;
  return (
    <div className={cn(BOX, "overflow-x-auto")}>
      <table className={LIST_TABLE}>
        <caption className="sr-only">
          O&apos;tkazmalar, {day(report.from)} – {day(report.to)}
        </caption>
        <thead>
          <tr>
            <th scope="col" className={TH}>T/R</th>
            <th scope="col" className={TH}>Sana</th>
            <th scope="col" className={TH}>Narx</th>
            <th scope="col" className={TH}>Xodim</th>
            <th scope="col" className={TH}>Turi</th>
            <th scope="col" className={TH}>Sabab</th>
            {manage ? (
              <th scope="col" className={TH}>
                <span className="sr-only">Amallar</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <EmptyRow colSpan={columns} /> : null}
          {rows.map((row, i) => (
            <tr key={row.id} className={TR}>
              <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{i + 1}.</td>
              <td className={cn(TD, "tabular-nums")}>{day(row.day)}</td>
              <td className={cn(TD, "font-semibold tabular-nums")}>{uzMoney(row.amount)}</td>
              <td className={TD}>{row.staff?.name || row.created_by || "—"}</td>
              <td className={cn(TD, "min-w-[9rem] whitespace-normal")}>
                {row.kind_label}
                <span className="block text-[13px] text-ms-fg-3">{methodLabel(row.method)}</span>
              </td>
              <td className={cn(TD, "max-w-[18rem] truncate")} title={row.reason}>
                {row.reason || "—"}
              </td>
              {manage ? (
                <td className={cn(TD, "w-12 text-right")}>
                  <Menu
                    label={`Amallar: ${day(row.day)}, ${row.kind_label}`}
                    items={[{ label: "Bekor qilish", icon: "trash", danger: true, onSelect: () => onVoid(row) }]}
                  />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function KassaView() {
  const meta = useMoliyaMeta();
  const [bounds] = useState(() => monthBounds());
  const [filter, setFilter] = useState<KassaFilter>({ ...bounds, kind: "" });
  const kassa = useKassa(filter);
  const [hideLeft, setHideLeft] = useState(false);
  const [hideRight, setHideRight] = useState(false);
  const [transferKind, setTransferKind] = useState<TransferKind | null | undefined>(undefined);
  const [openingOpen, setOpeningOpen] = useState(false);
  const [voiding, setVoiding] = useState<TransferRow | null>(null);
  const set = (part: Partial<KassaFilter>) => setFilter((f) => ({ ...f, ...part }));
  const filtered = filter.from !== bounds.from || filter.to !== bounds.to || filter.kind !== "";

  if (meta.isLoading) return <LoadingState />;
  if (meta.error || !meta.data) return <ErrorState what="kassa ma'lumotlari" onRetry={() => void meta.refetch()} />;
  const m = meta.data;
  const writeReason = m.open ? null : KASSA_CLOSED;

  let body: ReactNode;
  if (kassa.isLoading) body = <LoadingState />;
  else if (kassa.error || !kassa.data) body = <ErrorState what="kassa" onRetry={() => void kassa.refetch()} />;
  else {
    const r = kassa.data;
    body = (
      <>
        {r.opening === null ? <OpeningCallout meta={m} onEnter={() => setOpeningOpen(true)} /> : null}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="flex flex-col gap-6 lg:border-r lg:border-ms-border lg:pr-6">
            <BalanceCard
              label="Kassadagi pul"
              hidden={hideLeft}
              onToggle={() => setHideLeft((v) => !v)}
              items={[
                { label: "Kassadagi jami naqd pullar", value: balanceOf(r, "cash", "kassa") },
                { label: "Bank", value: balanceOf(r, "bank", "kassa") },
                { label: "Plastik", value: balanceOf(r, "card", "kassa") },
              ]}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FlowCard title="Kirimlar" tone="in" href={`${PAYMENTS_HREF}?from=${r.from}&to=${r.to}`} lines={r.kirim.by_method} hidden={hideLeft} />
              <FlowCard title="Chiqimlar" tone="out" href={EXPENSES_HREF} lines={r.chiqim.by_method} hidden={hideLeft} />
            </div>
            {m.can_manage ? (
              <GatedButton primary className="h-12 w-full" reason={writeReason} onClick={() => setTransferKind("hisobga")}>
                Kassadagi pulni hisobga o&apos;tkazish
                <ArrowRight aria-hidden size={16} />
              </GatedButton>
            ) : null}
          </div>
          <div className="flex flex-col gap-6">
            <BalanceCard
              label="Hisobdagi pul"
              hidden={hideRight}
              onToggle={() => setHideRight((v) => !v)}
              items={[
                { label: "Hisobdagi naqd pul", value: balanceOf(r, "cash", "hisob") },
                { label: "Hisobdagi bank puli", value: balanceOf(r, "bank", "hisob") },
                { label: "Hisobdagi plastik puli", value: balanceOf(r, "card", "hisob") },
              ]}
            />
            {r.opening && m.can_set_opening ? (
              <p className="-mt-3 text-[13px] text-ms-fg-3">
                Boshlang&apos;ich qoldiq: {day(r.opening.on_day)} · {r.opening.entered_by}{" "}
                <button
                  type="button"
                  className="font-medium text-ms-primary-text hover:underline"
                  onClick={() => setOpeningOpen(true)}
                >
                  Almashtirish
                </button>
              </p>
            ) : null}
            <section aria-label="O'tkazmalar ro'yhati" className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[24px] font-medium text-ms-fg">
                  O&apos;tkazmalar ro&apos;yhati <span className="text-[15px] tabular-nums text-ms-fg-3">{r.transfers.count}</span>
                </h2>
                {m.can_manage ? (
                  <IconAction label="Yangi o'tkazma" icon={Settings} reason={writeReason} onClick={() => setTransferKind(null)} />
                ) : null}
              </div>
              <FilterRow
                label="O'tkazmalarni filtrlash"
                canClear={filtered}
                onClear={() => setFilter({ ...bounds, kind: "" })}
              >
                <DateField aria-label="Dan" placeholder="Dan" value={filter.from} max={filter.to} onChange={(from) => set({ from })} />
                <DateField aria-label="Gacha" placeholder="Gacha" value={filter.to} min={filter.from} onChange={(to) => set({ to })} />
                <Select<TransferKind>
                  aria-label="Tur bo'yicha"
                  placeholder="Tur bo'yicha"
                  value={filter.kind || null}
                  onChange={(kind) => set({ kind })}
                  options={m.transfer_kinds.map((k) => ({ value: k.value, label: k.label }))}
                />
              </FilterRow>
              <TotalLine amount={r.transfers.total} />
              <TransfersTable report={r} manage={m.can_manage && m.open} onVoid={setVoiding} />
            </section>
          </div>
        </div>
        <OpeningDialog open={openingOpen} onClose={() => setOpeningOpen(false)} opening={r.opening} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {body}
      <TransferDialog open={transferKind !== undefined} onClose={() => setTransferKind(undefined)} meta={m} kind={transferKind ?? undefined} />
      <VoidDialog row={voiding} onClose={() => setVoiding(null)} />
    </div>
  );
}

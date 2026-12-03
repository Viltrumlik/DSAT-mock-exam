"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Badge,
  DateField,
  EmptyRow,
  Field,
  FilterRow,
  LoadingState,
  ErrorState,
  Menu,
  MoneyInput,
  Segmented,
  Select,
  TextArea,
  TotalLine,
  uzNumber,
} from "@/features/console/ui";
import { cn } from "@/lib/cn";
import { downloadCsv } from "../csv";
import { BOX, LIST_TABLE, TD, TD_R, TH, TH_R, TR, day, som } from "../FinancePanels";
import {
  useAddAdjustment,
  useAdjustments,
  useMoliyaMeta,
  useVoidAdjustment,
  type AdjustmentFilter,
  type AdjustmentKind,
  type AdjustmentRow,
  type MoliyaMeta,
} from "../api/salaries";
import { AddButton, ExportButton, FormDialog, PageTitle, ReasonDialog, closedReason, isoToday, monthBounds } from "../salaries/moliyaKit";

/**
 * Moliya › Bonus va jarima (lc-up's `f09`, moliya/PLAN.md): one-off bonuses and fines given to staff — who, which, how
 * much, the day, why and who entered it — in a date range, with what the range adds up to. Voiding keeps the row in the
 * archive with its reason. Ish haqi's "Bonuslar" tab is the same list cut to bonuses (`fixedKind`).
 */

type View = "live" | "archived";

const KIND_LABEL: Record<AdjustmentKind, string> = { bonus: "Bonus", jarima: "Jarima" };

function noFilter(kind: "" | AdjustmentKind): AdjustmentFilter {
  return { ...monthBounds(), staff: "", kind, archived: false };
}

function staffHref(id: number | null): string | null {
  return id ? `/ops/staff/${id}` : null;
}

export function StaffName({ staff }: { staff: { id: number | null; name: string } }) {
  const href = staffHref(staff.id);
  if (!href) return <span className="font-medium">{staff.name || "—"}</span>;
  return (
    <Link href={href} prefetch={false} className="font-medium text-ms-primary-text hover:underline">
      {staff.name}
    </Link>
  );
}

export function KindPill({ kind, label }: { kind: AdjustmentKind; label?: string }) {
  return kind === "bonus" ? (
    <Badge tone="positive" icon="plus">
      {label || KIND_LABEL.bonus}
    </Badge>
  ) : (
    <Badge tone="critical" icon="minus">
      {label || KIND_LABEL.jarima}
    </Badge>
  );
}

/** "Bonuslar: +200,000 so'm" — lc-up's three sums beside the filters. */
function Sums({ bonus, jarima }: { bonus: number; jarima: number }) {
  const net = bonus - jarima;
  const pill = "inline-flex h-8 items-center rounded-full px-3 text-[14px] font-semibold tabular-nums";
  return (
    <div aria-label="Yig'indilar" className="flex flex-wrap gap-2">
      <span className={cn(pill, "bg-ms-positive-soft text-ms-positive-fg")}>Bonuslar: +{uzNumber(bonus)} so&apos;m</span>
      <span className={cn(pill, "bg-ms-critical-soft text-ms-critical-fg")}>Jarimalar: −{uzNumber(jarima)} so&apos;m</span>
      <span className={cn(pill, "bg-ms-surface-2 text-ms-fg")}>
        Sof: {net >= 0 ? "+" : ""}
        {uzNumber(net)} so&apos;m
      </span>
    </div>
  );
}

function AdjustmentDialog({ meta, kind, onClose }: { meta: MoliyaMeta; kind?: AdjustmentKind; onClose: () => void }) {
  const add = useAddAdjustment();
  const [requestId] = useState(() => crypto.randomUUID());
  const [today] = useState(isoToday);
  const [staff, setStaff] = useState<string | null>(null);
  const [which, setWhich] = useState<AdjustmentKind>(kind ?? "bonus");
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const canSubmit = Boolean(staff && amount && amount > 0 && date && reason.trim());
  return (
    <FormDialog
      open
      title={kind === "bonus" ? "Bonus qo'shish" : "Bonus yoki jarima qo'shish"}
      onClose={onClose}
      canSubmit={canSubmit}
      busy={add.isPending}
      error={add.error}
      submitLabel="Saqlash"
      onSubmit={() =>
        add.mutate(
          { staff: Number(staff), kind: which, day: date, amount: amount ?? 0, reason: reason.trim(), request_id: requestId },
          { onSuccess: onClose },
        )
      }
    >
      <Field label="Xodim">
        <Select value={staff} onChange={setStaff} placeholder="Xodimni tanlang" options={meta.staff.map((s) => ({ value: String(s.id), label: s.name }))} />
      </Field>
      {kind ? null : (
        <Segmented<AdjustmentKind>
          label="Turi"
          value={which}
          onChange={setWhich}
          options={(meta.adjustment_kinds.length ? meta.adjustment_kinds : Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))).map((k) => ({
            value: k.value as AdjustmentKind,
            label: k.label,
          }))}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Summa">
          <MoneyInput value={amount} onChange={setAmount} aria-label="Summa" />
        </Field>
        <Field label="Sana">
          <DateField value={date} onChange={setDate} max={today} />
        </Field>
      </div>
      <Field label="Sabab">
        <TextArea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** The list with its filters, sums, table and export; `fixedKind` cuts it to one kind (Ish haqi › Bonuslar). */
export function AdjustmentsList({ fixedKind, title }: { fixedKind?: AdjustmentKind; title: string }) {
  const meta = useMoliyaMeta();
  const [filter, setFilter] = useState<AdjustmentFilter>(() => noFilter(fixedKind ?? ""));
  const list = useAdjustments(filter);
  const voidIt = useVoidAdjustment();
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<AdjustmentRow | null>(null);
  const set = (part: Partial<AdjustmentFilter>) => setFilter((f) => ({ ...f, ...part }));
  const fresh = noFilter(fixedKind ?? "");
  const touched = filter.staff !== "" || filter.kind !== fresh.kind || filter.from !== fresh.from || filter.to !== fresh.to || filter.archived;

  if (meta.isLoading) return <LoadingState />;
  if (meta.error || !meta.data) return <ErrorState what="bonus va jarimalar" onRetry={() => void meta.refetch()} />;
  const m = meta.data;
  const closed = closedReason(m);
  const rows = list.data?.rows ?? [];
  const writable = !closed && !filter.archived;
  const columns = 8;

  const exportRows = () =>
    downloadCsv(`${fixedKind === "bonus" ? "bonuslar" : "bonus-jarima"}-${filter.from}-${filter.to}`, rows, [
      { head: "T/R", value: (r) => rows.indexOf(r) + 1 },
      { head: "Xodim", value: (r) => r.staff.name },
      { head: "Turi", value: (r) => r.kind_label || KIND_LABEL[r.kind] },
      { head: "Summa", value: (r) => r.amount },
      { head: "Sana", value: (r) => r.day },
      { head: "Sabab", value: (r) => r.reason },
      { head: "Kiritgan", value: (r) => r.created_by },
    ]);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle title={title} count={list.data?.count ?? null}>
        <AddButton solid={!fixedKind} label={fixedKind ? "Bonus qo'shish" : "Yangi qo'shish"} closed={closed} onClick={() => setAdding(true)} />
      </PageTitle>

      <FilterRow onClear={() => setFilter(noFilter(fixedKind ?? ""))} canClear={touched} label="Bonus va jarimalarni filtrlash" shown={7}>
        <Select
          aria-label="Xodim"
          value={filter.staff || null}
          onChange={(v) => set({ staff: v })}
          placeholder="Barcha xodimlar"
          options={m.staff.map((s) => ({ value: String(s.id), label: s.name }))}
        />
        {fixedKind ? null : (
          <Select<AdjustmentKind>
            aria-label="Turi"
            value={filter.kind || null}
            onChange={(v) => set({ kind: v })}
            placeholder="Barcha turlar"
            options={[
              { value: "bonus", label: KIND_LABEL.bonus },
              { value: "jarima", label: KIND_LABEL.jarima },
            ]}
          />
        )}
        <DateField aria-label="Dan" value={filter.from} onChange={(v) => set({ from: v })} max={filter.to} />
        <DateField aria-label="Gacha" value={filter.to} onChange={(v) => set({ to: v })} min={filter.from} />
        <Select<View>
          aria-label="Holat"
          value={filter.archived ? "archived" : "live"}
          onChange={(v) => set({ archived: v === "archived" })}
          options={[
            { value: "live", label: "Amaldagilar" },
            { value: "archived", label: "Bekor qilinganlar" },
          ]}
        />
      </FilterRow>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <TotalLine amount={list.data ? list.data.total : null} label={filter.archived ? "Bekor qilingan" : "Jami"} />
        {list.data && !fixedKind ? <Sums bonus={list.data.bonus} jarima={list.data.jarima} /> : null}
      </div>

      {list.error ? (
        <ErrorState what="bonus va jarimalar ro'yxati" onRetry={() => void list.refetch()} />
      ) : (
        <div className={cn(BOX, "overflow-x-auto")}>
          <table className={cn(LIST_TABLE, "min-w-[760px]")}>
            <caption className="sr-only">
              {title}, {day(filter.from)} – {day(filter.to)}
            </caption>
            <thead>
              <tr>
                <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                <th scope="col" className={TH}>Xodim</th>
                <th scope="col" className={TH}>Turi</th>
                <th scope="col" className={TH_R}>Summa</th>
                <th scope="col" className={TH}>Sana</th>
                <th scope="col" className={TH}>Sabab</th>
                <th scope="col" className={TH}>{filter.archived ? "Bekor qilgan" : "Kiritgan"}</th>
                <th scope="col" className={cn(TH, "w-0")}>
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.isLoading ? (
                <tr>
                  <td colSpan={columns}>
                    <LoadingState />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <EmptyRow colSpan={columns} />
              ) : (
                rows.map((r, i) => (
                  <tr key={r.id} className={TR}>
                    <td className={cn(TD_R, "text-ms-fg-3")}>{i + 1}</td>
                    <td className={TD}>
                      <StaffName staff={r.staff} />
                    </td>
                    <td className={TD}>
                      <KindPill kind={r.kind} label={r.kind_label} />
                    </td>
                    <td className={cn(TD_R, "font-semibold", r.kind === "bonus" ? "text-ms-positive-fg" : "text-ms-critical-fg")}>
                      {r.kind === "bonus" ? "+" : "−"}
                      {som(r.amount)}
                    </td>
                    <td className={cn(TD, "tabular-nums")}>{day(r.day)}</td>
                    <td className={cn(TD, "max-w-[22rem] truncate")} title={filter.archived ? r.void_reason : r.reason}>
                      {r.reason}
                      {filter.archived && r.void_reason ? <span className="block text-[13px] text-ms-fg-3">Bekor qilindi: {r.void_reason}</span> : null}
                    </td>
                    <td className={cn(TD, "text-ms-fg-2")}>{(filter.archived ? r.voided_by : r.created_by) || "—"}</td>
                    <td className={TD}>
                      {writable ? (
                        <Menu
                          label={`Amallar: ${r.staff.name}, ${day(r.day)}`}
                          items={[{ label: "Bekor qilish", icon: "trash", danger: true, onSelect: () => setVoiding(r) }]}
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
      {list.data?.truncated ? <p className="text-[13px] text-ms-fg-3">Eng yangi 1000 tasi ko&apos;rsatilgan; jami barchasini hisoblaydi.</p> : null}
      <ExportButton onClick={exportRows} disabled={!rows.length} />

      {adding ? <AdjustmentDialog meta={m} kind={fixedKind} onClose={() => setAdding(false)} /> : null}
      <ReasonDialog
        open={voiding !== null}
        onClose={() => setVoiding(null)}
        title={voiding ? `${voiding.staff.name}: ${voiding.kind_label || KIND_LABEL[voiding.kind]} bekor qilinsinmi?` : "Bekor qilinsinmi?"}
        label="Nega bekor qilinmoqda?"
        confirmLabel="Ha, bekor qilish"
        onConfirm={(reason) => voidIt.mutateAsync({ id: voiding!.id, reason })}
      >
        {voiding ? (
          <p>
            {som(voiding.amount)}, {day(voiding.day)}. Yozuv o&apos;chirilmaydi: bekor qilinganlar ro&apos;yxatiga o&apos;tadi.
          </p>
        ) : null}
      </ReasonDialog>
    </div>
  );
}

/** /ops/finance/bonus-jarima. */
export function AdjustmentsPage() {
  return <AdjustmentsList title="Bonus va jarimalar" />;
}

"use client";

import { useState } from "react";
import { Field, MoneyInput, Segmented, Switch, TextInput } from "@/features/console/ui";
import { FormSheet } from "@/features/finance/income/listParts";
import { dayText } from "@/features/ops/detail/groupFacts";
import { discountValue, parsePercent } from "@/features/ops/people/sections/DiscountsSection";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { OfficeList, OfficePage } from "./OfficeList";
import { officeApi, useDiscountTypes, useOfficeWrite, type DiscountTypeBody, type DiscountTypeRow } from "./officeApi";

/**
 * /ops/settings/chegirma-turlari — lc-up's "Chegirma kategoriyalari" (s10): T/R, the name, the sum (or the percent),
 * whether it touches the teacher's share, the date it was added, ✎ and the archive. The student's "Chegirma berish"
 * dialog offers these to fill itself in; the dates and the group are still chosen there.
 */

type Kind = "amount" | "percent";

/**
 * A percent the API keeps: 0 < p ≤ 100 with at most two decimals ("12,5" and "12,340" yes, "12,345" no). Anything else
 * would be refused on save, so Save stays off for it.
 */
export function typePercent(raw: string): number | null {
  const n = parsePercent(raw);
  if (n === null) return null;
  const decimals = (raw.trim().replace(",", ".").split(".")[1] ?? "").replace(/0+$/, "");
  return decimals.length <= 2 ? n : null;
}

/** A discount type's value as the Chegirma tab says it: "100,000 so'm" or "12,5 %". */
export function typeValue(row: Pick<DiscountTypeRow, "amount" | "percent">): string {
  return discountValue({ amount: row.amount, percent: row.percent === null ? null : Number(row.percent) });
}

export function DiscountTypesPage() {
  const query = useDiscountTypes();
  const can = useCan();
  const manage = can(P.manageStaff);
  const [editing, setEditing] = useState<DiscountTypeRow | "new" | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("amount");
  const [amount, setAmount] = useState<number | null>(null);
  const [percentRaw, setPercentRaw] = useState("");
  const [teacherShare, setTeacherShare] = useState(false);
  const add = useOfficeWrite(officeApi.addDiscountType);
  const change = useOfficeWrite(({ id, ...body }: { id: number } & DiscountTypeBody) => officeApi.changeDiscountType(id, body));
  const archive = useOfficeWrite(({ id, archived }: { id: number; archived: boolean }) => officeApi.changeDiscountType(id, { archived }));
  const write = editing === "new" ? add : change;
  const percent = typePercent(percentRaw);
  const valueOk = kind === "amount" ? Boolean(amount && amount > 0) : percent !== null;

  const start = (row: DiscountTypeRow | "new") => {
    add.reset();
    change.reset();
    const fresh = row === "new";
    setName(fresh ? "" : row.name);
    setKind(!fresh && row.percent !== null ? "percent" : "amount");
    setAmount(fresh ? null : row.amount);
    setPercentRaw(!fresh && row.percent !== null ? row.percent.replace(".", ",") : "");
    setTeacherShare(fresh ? false : row.teacher_share);
    setEditing(row);
  };

  return (
    <OfficePage title="Chegirma turlari" note="Talabaga chegirma berilganda shu turlardan birini tanlab, formani tez to'ldirish mumkin." query={query} what="chegirma turlari">
      {() => (
        <OfficeList<DiscountTypeRow>
          label="Chegirma turlari"
          title="Chegirma turlari"
          rows={query.data!.rows}
          nameOf={(r) => r.name}
          manage={manage}
          addLabel="Qo'shish"
          onAdd={() => start("new")}
          onEdit={start}
          archive={{ run: (r) => archive.mutate({ id: r.id, archived: !r.archived }), pending: archive.isPending, error: archive.error }}
          columns={[
            { head: "Nomi", render: (r) => <span className="font-semibold">{r.name}</span> },
            { head: "Summa", numeric: true, render: (r) => typeValue(r) },
            { head: "Chegirma o'qituvchi ulushiga ta'sir qiladimi?", render: (r) => (r.teacher_share ? "Ha" : "Yo'q") },
            { head: "Sana", render: (r) => <span className="tabular-nums">{dayText(r.created_at)}</span> },
          ]}
        >
          {manage ? (
            <FormSheet
              open={editing !== null}
              onClose={() => setEditing(null)}
              title={editing === "new" ? "Chegirma turi qo'shish" : "Chegirma turini tahrirlash"}
              canSave={Boolean(name.trim()) && valueOk}
              busy={write.isPending}
              error={write.error}
              onSubmit={() => {
                const body: DiscountTypeBody = {
                  name: name.trim(),
                  amount: kind === "amount" ? amount : null,
                  percent: kind === "percent" && percent !== null ? String(percent) : null,
                  teacher_share: teacherShare,
                };
                const done = { onSuccess: () => setEditing(null) };
                if (editing === "new") add.mutate(body, done);
                else if (editing) change.mutate({ id: editing.id, ...body }, done);
              }}
            >
              <Field label="Nomi">
                <TextInput aria-label="Nomi" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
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
                  <TextInput aria-label="Chegirma foizi" inputMode="decimal" autoComplete="off" suffix="%" value={percentRaw} onChange={(e) => setPercentRaw(e.target.value)} />
                )}
              </div>
              <Switch checked={teacherShare} onChange={setTeacherShare} label="Chegirma o'qituvchi ulushiga ta'sir qiladi" />
            </FormSheet>
          ) : null}
        </OfficeList>
      )}
    </OfficePage>
  );
}

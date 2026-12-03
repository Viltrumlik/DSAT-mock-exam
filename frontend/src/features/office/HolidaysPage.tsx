"use client";

import { useState } from "react";
import { Undo2 } from "lucide-react";
import { formatApiErrorForToast } from "@/lib/apiError";
import { Badge, ConfirmDialog, DateField, Field, TextInput, addDaysIso, tashkentToday, uzCount } from "@/features/console/ui";
import { FormSheet } from "@/features/finance/income/listParts";
import { dayText } from "@/features/ops/detail/groupFacts";
import { IconAction } from "@/features/ops/detail/IconAction";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { OfficeList, OfficePage, type OfficeColumn } from "./OfficeList";
import { officeApi, useHolidays, useOfficeWrite, type HolidayRow } from "./officeApi";

/**
 * /ops/settings/bayram-kunlari — lc-up's "Bayram kunlari ro'yxati" (s05). A holiday here IS the timetable's centre
 * holiday (`classes.lesson_changes`, "Dam olish kuni"): adding one calls off every group's lesson on each of its days
 * and those days are not charged; removing it undoes them (the rows stay, undone). So it keeps that mechanism's rules:
 * a day from a month back to two months ahead, no day that already has a holiday or a lesson moved onto it — all the
 * days or none. Consecutive days with one name are one row, as lc-up's cards are.
 */

type Row = HolidayRow & { id: string };

function span(row: HolidayRow): string {
  return row.from === row.to ? dayText(row.from) : `${dayText(row.from)} – ${dayText(row.to)}`;
}

export function HolidaysPage() {
  const query = useHolidays();
  const can = useCan();
  const manage = can(P.manageStaff);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [name, setName] = useState("");
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const add = useOfficeWrite(officeApi.addHoliday);
  const remove = useOfficeWrite(officeApi.removeHoliday);
  const limits = query.data?.window ?? { days_back: 31, days_ahead: 60 };
  const today = tashkentToday();
  const first = addDaysIso(today, -limits.days_back);
  const last = addDaysIso(today, limits.days_ahead);
  const end = to && from && to >= from ? to : from;

  const open = () => {
    add.reset();
    setName("");
    setFrom(null);
    setTo(null);
    setAdding(true);
  };

  const columns: OfficeColumn<Row>[] = [
    { head: "Nomi", render: (r) => <span className="font-semibold">{r.name}</span> },
    { head: "Sana", render: (r) => <span className="tabular-nums">{span(r)}</span> },
    { head: "Kunlar", numeric: true, render: (r) => uzCount(r.days, "kun") },
    {
      head: "Balansga ta'sir",
      render: () => <Badge tone="attention">Ha: dars puli olinmaydi</Badge>,
    },
    { head: "Kim qo'shgan", render: (r) => r.created_by || "—" },
  ];
  if (manage) {
    columns.push({
      head: "Harakatlar",
      className: "w-0 text-right",
      render: (r) => (
        <span className="flex justify-end">
          <IconAction
            label={`Bayramni olib tashlash: ${r.name}`}
            icon={Undo2}
            onClick={() => setRemoving(r)}
          />
        </span>
      ),
    });
  }

  return (
    <OfficePage
      title="Bayram kunlari"
      note={
        <>
          <b className="font-semibold text-ms-fg">Eslatma:</b> bayram kuni hamma guruhlarda dars bo&apos;lmaydi va u kun uchun
          dars puli olinmaydi. Bayramni {limits.days_back} kun oldingacha va {limits.days_ahead} kun keyingacha qo&apos;shish
          mumkin.
        </>
      }
      query={query}
      what="bayram kunlari"
    >
      {() => (
        <OfficeList<Row>
          label="Bayram kunlari ro'yxati"
          title="Bayram kunlari ro'yxati"
          rows={query.data!.rows.map((r) => ({ ...r, id: r.ids.join("-") }))}
          nameOf={(r) => r.name}
          manage={manage}
          addLabel="Bayram kuni qo'shish"
          onAdd={open}
          columns={columns}
        >
          {manage ? (
            <FormSheet
              open={adding}
              onClose={() => setAdding(false)}
              title="Bayram kuni qo'shish"
              canSave={Boolean(name.trim() && from)}
              busy={add.isPending}
              error={add.error}
              onSubmit={() => {
                if (!from || !end) return;
                add.mutate({ name: name.trim(), from, to: end }, { onSuccess: () => setAdding(false) });
              }}
            >
              <Field label="Nomi">
                <TextInput aria-label="Nomi" maxLength={120} placeholder="Masalan, Navro'z" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Boshlanish sanasi">
                  <DateField value={from} onChange={setFrom} min={first} max={last} />
                </Field>
                <Field label="Tugash sanasi" optional help="Bir kunlik bayram uchun bo'sh qoldiring.">
                  <DateField value={to} onChange={setTo} min={from ?? first} max={last} />
                </Field>
              </div>
              {from && end ? (
                <p className="text-[14px] text-ms-fg-2">
                  {from === end ? dayText(from) : `${dayText(from)} – ${dayText(end)}`}: hamma guruhlarda dars bo&apos;lmaydi.
                </p>
              ) : null}
            </FormSheet>
          ) : null}
          <ConfirmDialog
            open={removing !== null}
            onClose={() => setRemoving(null)}
            title={removing ? `${removing.name} olib tashlansinmi?` : "Bayram olib tashlansinmi?"}
            icon="undo"
            tone="critical"
            confirmLabel="Ha, olib tashlash"
            busyLabel="Olib tashlanmoqda…"
            onConfirm={async () => {
              if (!removing) return;
              try {
                await remove.mutateAsync(removing.ids);
              } catch (e) {
                throw new Error(formatApiErrorForToast(e));
              }
            }}
          >
            <p>
              {removing ? span(removing) : ""} yana dars kuni bo&apos;ladi: guruhlar jadval bo&apos;yicha o&apos;qiydi va dars puli
              olinadi. Yozuv o&apos;chirilmaydi, tarixda qoladi.
            </p>
          </ConfirmDialog>
        </OfficeList>
      )}
    </OfficePage>
  );
}

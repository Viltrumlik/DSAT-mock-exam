"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Avatar, Badge, DateField, EmptyRow, EmptyState, SearchField, addDaysIso, buttonClass, tashkentToday, uzDateShort } from "@/features/console/ui";
import { BarChart } from "@/features/console/graphics";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { useStaffActivity, useStaffList, type ActivityItem } from "../api/staff";
import { BOX, LIST_TABLE, ReportState, ReportTitle, TD, TH, TR, moment } from "./kit";

/**
 * Hisobotlar › Xodimlar faolligi (lc-up r27, "Xodimlar faoliyati"), the owner's alone: the staff with how many actions
 * each did in the period, and, once one is picked, their actions — counted per day and per part of the system, then
 * listed newest first. An action is what a record names its doer in: the group history, account edits, test access,
 * payments and the other money rows, a register marked (one per register), SMS sent by hand, midterm results released.
 */

type Quick = "bugun" | "7" | "30" | "boshqa";
const QUICK: { value: Quick; label: string }[] = [
  { value: "bugun", label: "Bugun" },
  { value: "7", label: "7 kun" },
  { value: "30", label: "30 kun" },
];

function rangeOf(quick: Exclude<Quick, "boshqa">, today: string): { from: string; to: string } {
  if (quick === "bugun") return { from: today, to: today };
  return { from: addDaysIso(today, -(Number(quick) - 1)), to: today };
}

export function StaffActivity() {
  const today = tashkentToday();
  const [quick, setQuick] = useState<Quick>("7");
  const [range, setRange] = useState(rangeOf("7", today));
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const list = useStaffList(range.from, range.to);
  const detail = useStaffActivity(picked, range.from, range.to);
  const staff = useMemo(() => {
    const words = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return (list.data?.staff ?? []).filter((s) => words.every((w) => `${s.name} ${s.role_label}`.toLocaleLowerCase().includes(w)));
  }, [list.data, q]);
  const pickQuick = (value: Quick) => {
    setQuick(value);
    if (value !== "boshqa") setRange(rangeOf(value, today));
  };
  const setDay = (patch: Partial<typeof range>) => {
    setQuick("boshqa");
    setRange((r) => ({ ...r, ...patch }));
  };
  const d = detail.data;
  const exportRows = () =>
    d &&
    downloadCsv(`xodim-faoliyati-${d.staff.name}-${range.from}-${range.to}`, d.items, [
      { head: "Vaqt", value: (r: ActivityItem) => moment(r.at) },
      { head: "Bo'lim", value: (r) => r.kind_label },
      { head: "Amal", value: (r) => r.title },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Xodimlar faoliyati" note="Xodimlarning tizimdagi barcha amallari — sana va bo'lim bo'yicha" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <section className={cn(BOX, "flex flex-col gap-3 self-start p-4")} aria-label="Xodimlar">
          <span className="flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ms-fg">Xodimlar</h2>
            <span className="text-[13px] text-ms-fg-3">{staff.length} ta</span>
          </span>
          <SearchField value={q} placeholder="Xodimni qidirish..." onSearch={setQ} />
          <ReportState query={list} what="xodimlar ro'yxati">
            {staff.length === 0 ? (
              <EmptyState />
            ) : (
              <ul className="flex flex-col">
                {staff.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      aria-pressed={picked === s.id}
                      onClick={() => setPicked(s.id)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-ms-ctl px-2 py-2 text-left hover:bg-ms-surface",
                        picked === s.id && "bg-ms-primary-soft",
                      )}
                    >
                      <Avatar name={s.name} size="sm" />
                      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                        <span className="truncate font-medium text-ms-fg">{s.name}</span>
                        <Badge tone="info" className="h-5 px-2 text-[12px]">
                          {s.role_label}
                        </Badge>
                      </span>
                      <span data-count className={cn("rounded-full px-2 text-[13px] font-semibold tabular-nums", s.count ? "bg-ms-surface-2 text-ms-fg" : "text-ms-fg-3")}>
                        {s.count}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </ReportState>
        </section>
        <section className={cn(BOX, "flex min-w-0 flex-col gap-4 p-4")} aria-label="Xodim faoliyati">
          <div className="flex flex-wrap items-start gap-3 border-b border-ms-border pb-3">
            <span className="flex min-w-0 flex-1 flex-col">
              <h2 className="text-[17px] font-semibold text-ms-fg">{d ? d.staff.name : "Xodimni tanlang"}</h2>
              <span className="text-[13px] text-ms-fg-3">
                {d ? `${d.staff.role_label} · ${d.total} ta amal` : "Ro'yxatdan xodimni tanlang — uning faoliyat jurnali shu yerda ko'rinadi"}
              </span>
            </span>
            <span role="group" aria-label="Davr" className="flex gap-1.5">
              {QUICK.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={quick === o.value}
                  onClick={() => pickQuick(o.value)}
                  className={buttonClass({ variant: quick === o.value ? "primary" : "secondary", size: "sm", className: "rounded-full" })}
                >
                  {o.label}
                </button>
              ))}
            </span>
            <span className="flex items-center gap-2">
              <DateField aria-label="Sanadan" value={range.from} max={range.to} onChange={(from) => setDay({ from })} />
              <DateField aria-label="Sanagacha" value={range.to} min={range.from} max={today} onChange={(to) => setDay({ to })} />
            </span>
          </div>
          {picked === null ? (
            <EmptyState art="magnifier" title="Xodimni tanlang" detail="Ro'yxatdan xodimni tanlang — uning faoliyat jurnali shu yerda ko'rinadi" />
          ) : (
            <ReportState query={detail} what="xodim faoliyati">
              {d ? (
                <>
                  <div className="flex flex-wrap gap-2" aria-label="Bo'limlar bo'yicha">
                    {d.by_kind.map((k) => (
                      <Badge key={k.kind} tone="line">
                        {k.label}: {k.count}
                      </Badge>
                    ))}
                  </div>
                  <BarChart
                    title="Kunlar bo'yicha amallar"
                    series={[{ label: "Amallar", tone: "primary" }]}
                    bars={d.by_day.map((b) => ({ label: uzDateShort(b.day), full: b.day, values: [b.count] }))}
                  />
                  <div className="overflow-x-auto">
                    <table className={cn(LIST_TABLE, "min-w-[640px]")}>
                      <thead>
                        <tr>
                          <th scope="col" className={TH}>Vaqt</th>
                          <th scope="col" className={TH}>Bo&apos;lim</th>
                          <th scope="col" className={TH}>Amal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.items.length === 0 ? (
                          <EmptyRow colSpan={3} />
                        ) : (
                          d.items.map((it, i) => (
                            <tr key={`${it.at}-${i}`} className={TR}>
                              <td className={cn(TD, "tabular-nums text-ms-fg-2")}>{moment(it.at)}</td>
                              <td className={TD}>{it.kind_label}</td>
                              <td className={cn(TD, "whitespace-normal")}>{it.title}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {d.truncated ? <p className="text-[13px] text-ms-fg-3">Ro&apos;yxat qisqartirildi: davrni toraytiring.</p> : null}
                  <ExportButton onClick={() => exportRows()} disabled={d.items.length === 0} />
                </>
              ) : null}
            </ReportState>
          )}
        </section>
      </div>
    </div>
  );
}

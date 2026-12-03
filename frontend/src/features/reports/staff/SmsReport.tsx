"use client";

import { useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatApiErrorForToast } from "@/lib/apiError";
import { DateField, EmptyRow, FilterRow, Pagination, SearchField, Select, uzMoney } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton, monthBounds } from "@/features/finance/salaries/moliyaKit";
import { formatPhone } from "@/features/ops/people/format";
import { fetchSmsExport, useSmsReport, type SmsFilters, type SmsRow } from "../api/staff";
import { BOX, Card, Cards, LIST_TABLE, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, moment } from "./kit";

/**
 * Hisobotlar › SMS xabarlar (lc-up r23, "Yuborilgan smslar ro'yxati"): every SMS of a period from the SMS journal
 * (`sms.SmsMessage`), with lc-up's filters (the dates, a name, sent or not, by a template or not) and its count — and
 * what the journal also knows: delivered, not delivered, the parts and the cost. Resending stays on /ops/sms.
 */

const PAGE_SIZES = [25, 50, 100] as const;
const STATUS_OPTIONS = [
  { value: "", label: "Barchasi" },
  { value: "sent", label: "Yuborilgan" },
  { value: "failed", label: "Yuborilmagan" },
];
const TEMPLATE_OPTIONS = [
  { value: "", label: "Barchasi" },
  { value: "with", label: "Shablon bo'yicha" },
  { value: "without", label: "Shablonsiz" },
];

export function SmsReport() {
  const initial = monthBounds();
  const blank: SmsFilters = { ...initial, q: "", status: "", template: "", page: 1, page_size: 50 };
  const [f, setF] = useState<SmsFilters>(blank);
  const [exportError, setExportError] = useState<unknown>(null);
  const query = useSmsReport(f);
  const set = (patch: Partial<SmsFilters>) => setF((old) => ({ ...old, page: 1, ...patch }));
  const data = query.data;
  const rows = data?.results ?? [];
  const dirty = f.from !== initial.from || f.to !== initial.to || f.q !== "" || f.status !== "" || f.template !== "";
  const exportRows = async () => {
    setExportError(null);
    try {
      const all = await fetchSmsExport(f);
      downloadCsv(`sms-xabarlar-${f.from}-${f.to}`, all, [
        { head: "Sana", value: (r: SmsRow) => moment(r.at) },
        { head: "Ism", value: (r) => r.name },
        { head: "Telefon", value: (r) => r.phone },
        { head: "Turi", value: (r) => r.kind_label },
        { head: "Holat", value: (r) => r.status_label },
        { head: "Yuboruvchi", value: (r) => r.by || "Avtomatik" },
        { head: "Qismlar", value: (r) => r.parts },
        { head: "Narx", value: (r) => r.cost },
        { head: "Matn", value: (r) => r.text },
      ]);
    } catch (e) {
      setExportError(e);
    }
  };
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Yuborilgan smslar ro'yxati" note="Tanlangan davrda yuborilgan barcha SMS xabarlar va ularning holati" />
      <FilterRow label="Filtrlar" onClear={() => setF(blank)} canClear={dirty}>
        <DateField aria-label="Sanadan" value={f.from} max={f.to} onChange={(from) => set({ from })} />
        <DateField aria-label="Sanagacha" value={f.to} min={f.from} onChange={(to) => set({ to })} />
        <SearchField value={f.q} placeholder="Ism orqali qidirish" onSearch={(q) => set({ q })} />
        <Select aria-label="Holati" value={f.status} options={STATUS_OPTIONS} onChange={(status) => set({ status: status as SmsFilters["status"] })} />
        <Select aria-label="Shablon" value={f.template} options={TEMPLATE_OPTIONS} onChange={(template) => set({ template: template as SmsFilters["template"] })} />
      </FilterRow>
      <ReportState query={query} what="SMS xabarlar ro'yxati">
        {data ? (
          <Cards>
            <Card label="Yuborilgan smslar soni" value={data.totals.sent} sub={`${data.totals.count} ta urinishdan`} />
            <Card label="Yetkazilgan" value={data.totals.delivered} tone="positive" sub={`${data.totals.undelivered} tasi yetkazilmagan`} />
            <Card label="Yuborilmagan" value={data.totals.failed} tone={data.totals.failed ? "critical" : undefined} sub="operatorga yetmagan" />
            <Card label="Narxi" value={uzMoney(data.totals.cost)} sub={`${data.totals.parts} qism · taxminiy`} />
          </Cards>
        ) : null}
        <div className={BOX}>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[1000px]")}>
              <thead>
                <tr>
                  <th scope="col" className={TH}>Ism</th>
                  <th scope="col" className={TH}>Xabar</th>
                  <th scope="col" className={TH}>Holat</th>
                  <th scope="col" className={TH}>Yuboruvchi</th>
                  <th scope="col" className={TH}>Sana</th>
                  <th scope="col" className={TH_R}>Narx</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={6} />
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className={TR}>
                      <td className={TD}>
                        <span className="flex flex-col">
                          <span className="font-medium">{r.name || formatPhone(r.phone)}</span>
                          {r.name ? <span className="text-[13px] tabular-nums text-ms-fg-3">{formatPhone(r.phone)}</span> : null}
                        </span>
                      </td>
                      <td className={cn(TD, "max-w-[28rem] whitespace-normal")}>
                        <span className="line-clamp-2 text-[13.5px]" title={r.text}>
                          {r.text}
                        </span>
                        <span className="text-[12px] text-ms-fg-3">
                          {r.kind_label} · {r.parts} qism{r.template ? " · shablon" : ""}
                        </span>
                      </td>
                      <td className={TD}>
                        <span className={cn("inline-flex items-center gap-1.5", r.sent ? "text-ms-positive-fg" : "text-ms-critical-fg")}>
                          {r.sent ? <CheckCircle2 aria-hidden size={16} /> : <XCircle aria-hidden size={16} />}
                          {r.status_label}
                        </span>
                      </td>
                      <td className={cn(TD, "text-ms-fg-2")}>{r.by || "Avtomatik"}</td>
                      <td className={cn(TD, "tabular-nums text-ms-fg-2")}>{moment(r.at)}</td>
                      <td className={TD_R}>{r.cost ? uzMoney(r.cost) : "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {data ? (
            <Pagination
              page={data.page}
              pages={data.pages}
              count={data.count}
              pageSize={data.page_size}
              pageSizes={PAGE_SIZES}
              noun={{ singular: "SMS", plural: "SMS" }}
              hrefFor={(p) => `?page=${p}`}
              onPage={(page) => setF((old) => ({ ...old, page }))}
              onPageSize={(page_size) => set({ page_size })}
            />
          ) : null}
        </div>
        {exportError ? <p role="alert" className="text-[13px] text-ms-critical-fg">{formatApiErrorForToast(exportError)}</p> : null}
        <ExportButton onClick={() => void exportRows()} disabled={rows.length === 0} />
      </ReportState>
    </div>
  );
}

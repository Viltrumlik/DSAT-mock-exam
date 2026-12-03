"use client";

import { useState } from "react";
import { Coins } from "lucide-react";
import { cn } from "@/lib/cn";
import { EmptyRow, Pagination, Select, StatTile, uzNumber } from "@/features/console/ui";
import { BOX, LIST_TABLE, TD, TH, TR } from "@/features/finance/FinancePanels";
import { ExportButton } from "@/features/finance/salaries/moliyaKit";
import { downloadCsv, type CsvColumn } from "@/features/finance/csv";
import { fetchAllCoins, useCoinsReport, type CoinRow } from "../api/students";
import { Cards, Pending, ReportTitle, ScopeFilters, StudentName, dateTime, requestOf, useScopeFilters } from "./kit";

/**
 * Hisobotlar › Tanga hisoboti (lc-up r13 "Tanga/Kristall hisoboti"): every coin given or taken in the period, from the
 * wallet ledger — who, what kind (+/−), how many, why, who did it (Tizim for the automatic ones) and when, a page at a
 * time with the period's totals. We keep coins only: lc-up's crystals have nothing of ours behind them.
 */

const KIND_OPTIONS = [
  { value: "plus", label: "Berilgan (+)" },
  { value: "minus", label: "Olingan (−)" },
  { value: "EARN", label: "Ballardan" },
  { value: "ADMIN_GRANT", label: "Xodim bergan" },
  { value: "SPEND", label: "Sarflangan" },
  { value: "ADMIN_REVOKE", label: "Olib qo'yilgan" },
];

export function TangalarReport() {
  const scope = useScopeFilters();
  const [kind, setKind] = useState("");
  const [actor, setActor] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const filters = { ...requestOf(scope.state), kind, actor, page };
  const q = useCoinsReport(filters);
  const r = q.data;
  const s = r?.summary;

  const columns: CsvColumn<CoinRow>[] = [
    { head: "Talaba", value: (t) => t.student.name },
    { head: "Guruh", value: (t) => t.student.groups.join(", ") },
    { head: "Turi", value: (t) => t.kind_label },
    { head: "Soni", value: (t) => t.amount },
    { head: "Sabab", value: (t) => t.reason },
    { head: "Kim tomonidan", value: (t) => t.by },
    { head: "Vaqt", value: (t) => dateTime(t.at) },
  ];
  const exportAll = async () => {
    setExporting(true);
    try {
      const all = await fetchAllCoins({ ...requestOf(scope.state), kind, actor });
      downloadCsv(`tangalar-${scope.state.from}-${scope.state.to}`, all.rows, columns);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Tanga hisoboti" note="Berilgan va sarflangan tangalar: kim, qancha, nima uchun" />
      <ScopeFilters
        label="Tanga hisobotini filtrlash"
        scope={{
          ...scope,
          set: (part) => {
            scope.set(part);
            setPage(1);
          },
        }}
        extraActive={Boolean(kind || actor)}
        onClearExtra={() => {
          setKind("");
          setActor("");
          setPage(1);
        }}
      >
        <Select<string>
          aria-label="Turi"
          placeholder="Turi: barchasi"
          value={kind || null}
          onChange={(v) => {
            setKind(v);
            setPage(1);
          }}
          options={KIND_OPTIONS}
        />
        <Select<string>
          aria-label="Xodim"
          placeholder="Barcha xodimlar"
          value={actor || null}
          onChange={(v) => {
            setActor(v);
            setPage(1);
          }}
          options={[{ value: "system", label: "Tizim (avtomatik)" }, ...(r?.actors ?? []).map((a) => ({ value: String(a.id), label: a.name }))]}
        />
      </ScopeFilters>

      {s ? (
        <Cards label="Tangalar qisqacha">
          <StatTile label="Berilgan tangalar" value={`+${uzNumber(s.given)}`} tone="positive" />
          <StatTile label="Sarflangan tangalar" value={`−${uzNumber(s.spent)}`} tone="critical" />
          <StatTile label="Faol o'quvchilar" value={s.students} />
          <StatTile label="Yozuvlar" value={s.count} unit="ta" />
        </Cards>
      ) : null}

      <Pending q={q} what="tanga hisoboti" />
      {r ? (
        <>
          <div className={BOX}>
            <div className="flex flex-wrap items-center gap-3 border-b border-ms-border px-4 py-3">
              <h2 className="text-[15px] font-semibold text-ms-fg">Tanga hisoboti</h2>
              <span className="flex-1" />
              <span className="text-[14px] text-ms-fg-2">
                <b className="text-ms-fg">{uzNumber(r.count)}</b> ta yozuv
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className={cn(LIST_TABLE, "min-w-[1000px]")}>
                <caption className="sr-only">Tanga yozuvlari</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>T/R</th>
                    <th scope="col" className={TH}>Talaba</th>
                    <th scope="col" className={TH}>Turi</th>
                    <th scope="col" className={TH}>Soni</th>
                    <th scope="col" className={TH}>Sabab</th>
                    <th scope="col" className={TH}>Kim tomonidan</th>
                    <th scope="col" className={TH}>Vaqt</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rows.length === 0 ? <EmptyRow colSpan={7} /> : null}
                  {r.rows.map((t, i) => (
                    <tr key={t.id} className={TR}>
                      <td className={cn(TD, "tabular-nums text-ms-fg-3")}>{(r.page - 1) * 50 + i + 1}</td>
                      <td className={TD}>
                        <StudentName id={t.student.id} name={t.student.name} />
                        {t.student.groups.length ? <span className="block max-w-[16rem] truncate text-[13px] text-ms-fg-3">{t.student.groups.join(", ")}</span> : null}
                      </td>
                      <td className={TD}>
                        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-ms-attention-soft px-2.5 text-[12.5px] font-semibold text-ms-attention-fg">
                          <Coins aria-hidden size={13} />
                          Tangalar
                        </span>
                        <span className="ml-2 text-[13px] text-ms-fg-3">{t.kind_label}</span>
                      </td>
                      <td className={cn(TD, "font-semibold tabular-nums", t.amount < 0 ? "text-ms-critical-fg" : "text-ms-attention-fg")}>
                        {t.amount > 0 ? `+${t.amount}` : `−${Math.abs(t.amount)}`}
                      </td>
                      <td className={cn(TD, "max-w-[16rem] truncate")} title={t.reason}>
                        {t.reason}
                      </td>
                      <td className={TD}>
                        <span className="flex flex-col">
                          <span className="font-medium">{t.by}</span>
                          <span className="text-[12px] text-ms-fg-3">{t.automatic ? "Avtomatik" : "Xodim"}</span>
                        </span>
                      </td>
                      <td className={cn(TD, "tabular-nums")}>{dateTime(t.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {r.pages > 1 ? (
              <Pagination
                page={r.page}
                pages={r.pages}
                count={r.count}
                pageSize={50}
                pageSizes={[50]}
                noun={{ singular: "yozuv", plural: "yozuv" }}
                hrefFor={(p) => `?page=${p}`}
                onPage={setPage}
                onPageSize={() => undefined}
              />
            ) : null}
          </div>
          <ExportButton disabled={r.count === 0 || exporting} onClick={() => void exportAll()} />
        </>
      ) : null}
    </div>
  );
}

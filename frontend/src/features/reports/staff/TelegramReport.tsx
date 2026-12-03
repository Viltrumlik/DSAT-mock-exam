"use client";

import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Badge, DateField, EmptyRow, FilterRow, LoadingState, SearchField, buttonClass, type BadgeTone } from "@/features/console/ui";
import { downloadCsv } from "@/features/finance/csv";
import { ExportButton, monthBounds } from "@/features/finance/salaries/moliyaKit";
import { useTelegramHealth, useTelegramReport, type TelegramRow } from "../api/staff";
import { BOX, Card, Cards, CellBar, LIST_TABLE, ReportState, ReportTitle, TD, TD_R, TH, TH_R, TR, moment, pct, toneOf } from "./kit";

/**
 * Hisobotlar › Telegram guruhlar (lc-up r24 "Telegram bot"): lc-up reports its parents' bot, which we do not have; ours
 * is the class bot. Each active group's Telegram group — linked or not, its students against the members the bot saw
 * join, the bot's posts there in the period, the last problem the nightly sweep logged — and a live check of one group
 * at a time ("Tekshirish": it asks Telegram, so never for the whole list).
 */

const STATE: Record<TelegramRow["state"], { tone: BadgeTone; word: string }> = {
  yaxshi: { tone: "positive", word: "Yaxshi" },
  muammo: { tone: "critical", word: "Muammo" },
  ulanmagan: { tone: "neutral", word: "Ulanmagan" },
};

export function TelegramReport() {
  const initial = monthBounds();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [q, setQ] = useState("");
  const [checking, setChecking] = useState<number | null>(null);
  const query = useTelegramReport(from, to, q);
  const rows = query.data?.groups ?? [];
  const s = query.data?.summary;
  const dirty = from !== initial.from || to !== initial.to || q !== "";
  const exportRows = () =>
    downloadCsv(`telegram-guruhlar-${from}-${to}`, rows, [
      { head: "Guruh", value: (r: TelegramRow) => r.group.name },
      { head: "O'qituvchi", value: (r) => r.teacher },
      { head: "Telegram", value: (r) => (r.linked ? "Ulangan" : "Ulanmagan") },
      { head: "O'quvchilar", value: (r) => r.students },
      { head: "A'zolar", value: (r) => r.members },
      { head: "Qamrov (%)", value: (r) => r.coverage },
      { head: "Postlar", value: (r) => r.posts },
      { head: "Yuborilmagan postlar", value: (r) => r.failed_posts },
      { head: "Oxirgi post", value: (r) => moment(r.last_post) },
      { head: "Muammo", value: (r) => r.problem?.detail ?? "" },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <ReportTitle title="Telegram guruhlar" note="Guruhlarning Telegram guruhlari: ulanganmi, kim a'zo, bot nima yubordi" />
      {query.data && !query.data.bot ? (
        <p role="status" className="rounded-ms-card border border-ms-attention-line bg-ms-attention-soft px-4 py-3 text-[14px]">
          Serverda Telegram bot tokeni yo&apos;q: guruhlarni bot boshqarmaydi.
        </p>
      ) : null}
      <FilterRow
        label="Filtrlar"
        onClear={() => {
          setFrom(initial.from);
          setTo(initial.to);
          setQ("");
        }}
        canClear={dirty}
      >
        <DateField aria-label="Sanadan" value={from} max={to} onChange={setFrom} />
        <DateField aria-label="Sanagacha" value={to} min={from} onChange={setTo} />
        <SearchField value={q} placeholder="Guruh yoki o'qituvchi" onSearch={setQ} />
      </FilterRow>
      <ReportState query={query} what="Telegram guruhlar">
        {s ? (
          <Cards>
            <Card label="Ulangan guruhlar" value={`${s.linked} / ${s.groups}`} sub="Telegram guruhi bor faol guruhlar" />
            <Card label="Qamrov" value={pct(s.coverage)} sub="o'quvchilardan Telegram guruhida" />
            <Card label="Postlar" value={s.posts} sub="bot yuborgan, shu davrda" />
            <Card label="Muammoli guruhlar" value={s.problems} tone={s.problems ? "critical" : "positive"} sub="xato yoki yuborilmagan post" />
          </Cards>
        ) : null}
        <div className={BOX}>
          <div className="overflow-x-auto">
            <table className={cn(LIST_TABLE, "min-w-[1100px]")}>
              <thead>
                <tr>
                  <th scope="col" className={TH}>Guruh</th>
                  <th scope="col" className={TH}>O&apos;qituvchi</th>
                  <th scope="col" className={TH}>Telegram</th>
                  <th scope="col" className={TH_R}>A&apos;zolar</th>
                  <th scope="col" className={TH}>Qamrov</th>
                  <th scope="col" className={TH_R}>Postlar</th>
                  <th scope="col" className={TH}>Oxirgi post</th>
                  <th scope="col" className={TH}>Holat</th>
                  <th scope="col" className={cn(TH, "w-0")}>
                    <span className="sr-only">Tekshirish</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <EmptyRow colSpan={9} />
                ) : (
                  rows.map((r) => (
                    <tr key={r.group.id} className={TR}>
                      <td className={TD}>
                        <Link href={`/ops/classrooms/${r.group.id}`} className="font-medium text-ms-primary-text hover:underline">
                          {r.group.name}
                        </Link>
                      </td>
                      <td className={cn(TD, "text-ms-fg-2")}>{r.teacher || "—"}</td>
                      <td className={TD}>{r.linked ? <Badge tone="info">Ulangan</Badge> : <Badge tone="line">{r.link ? "Faqat havola" : "Ulanmagan"}</Badge>}</td>
                      <td className={TD_R}>
                        <b>{r.members}</b>
                        <span className="text-ms-fg-3">/{r.students}</span>
                      </td>
                      <td className={TD}>{r.linked ? <CellBar value={r.coverage} tone={toneOf(r.coverage, 90, 60)} /> : <span className="text-ms-fg-3">—</span>}</td>
                      <td className={TD_R}>
                        {r.posts}
                        {r.failed_posts ? <span className="ml-1 text-[12px] text-ms-critical-fg">+{r.failed_posts} xato</span> : null}
                      </td>
                      <td className={cn(TD, "tabular-nums text-ms-fg-2")}>{moment(r.last_post)}</td>
                      <td className={cn(TD, "max-w-[18rem] whitespace-normal")}>
                        <span className="flex flex-col items-start gap-0.5">
                          <Badge tone={STATE[r.state].tone} dot>
                            {STATE[r.state].word}
                          </Badge>
                          {r.problem ? <span className="text-[12px] text-ms-critical-fg">{r.problem.detail}</span> : null}
                        </span>
                      </td>
                      <td className={TD}>
                        {r.linked ? (
                          <button
                            type="button"
                            onClick={() => setChecking(r.group.id)}
                            aria-expanded={checking === r.group.id}
                            className={buttonClass({ variant: "secondary", size: "sm" })}
                          >
                            Tekshirish
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {checking !== null ? <HealthCheck id={checking} name={rows.find((r) => r.group.id === checking)?.group.name ?? ""} onClose={() => setChecking(null)} /> : null}
        </div>
        <ExportButton onClick={exportRows} disabled={rows.length === 0} />
      </ReportState>
    </div>
  );
}

function HealthCheck({ id, name, onClose }: { id: number; name: string; onClose: () => void }) {
  const health = useTelegramHealth(id);
  return (
    <section aria-label={`${name}: Telegram tekshiruvi`} className="flex flex-wrap items-center gap-3 border-t border-ms-border px-4 py-3 text-[14px]">
      <b>{name}</b>
      {health.isPending ? (
        <LoadingState label="Telegram tekshirilmoqda…" className="flex items-center gap-2 text-ms-fg-3" />
      ) : health.isError ? (
        <span className="text-ms-critical-fg">Tekshirib bo&apos;lmadi: qayta urinib ko&apos;ring.</span>
      ) : health.data?.ok ? (
        <span className="text-ms-positive-fg">
          Bot administrator, a&apos;zolarni qo&apos;sha va chiqara oladi{health.data.member_count !== null ? ` · ${health.data.member_count} a'zo` : ""}.
        </span>
      ) : (
        <span className="text-ms-critical-fg">{health.data?.problem}</span>
      )}
      <span className="flex-1" />
      <button type="button" onClick={onClose} className={buttonClass({ variant: "ghost", size: "sm" })}>
        Yopish
      </button>
    </section>
  );
}

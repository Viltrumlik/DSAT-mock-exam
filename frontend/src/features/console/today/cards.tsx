"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Icon, type IconName } from "@/components/ui/Icon";
import { eventsApi, type LearningEvent } from "@/features/events/eventsApi";
import { financeApi, type FinanceGroupRow } from "@/features/finance/financeApi";
import { financeKeys } from "@/features/finance/financeHooks";
import { lcupApi } from "@/features/lcup/lcupApi";
import { lcupKeys } from "@/features/lcup/lcupHooks";
import { mobileApi } from "@/features/mobile/mobileApi";
import { mockSessionsApi, type MockSession } from "@/features/mockSessions/api";
import { P, holds, type MeLike } from "@/features/ops/permissions";
import { opsPathAllowed } from "@/features/ops/shell/opsNav";
import { smsApi, type SmsStatsDay } from "@/features/ops/sms/smsApi";
import { smsKeys } from "@/features/ops/sms/smsHooks";
import api, { examsAdminApi } from "@/lib/api";
import { usersAdminApi } from "@/lib/usersAdminApi";
import { tashkentMonth } from "../attention";
import { formatSom } from "../entitySearch";
import { fetchLessonsToday, isNotMarked, lessonsTodayKey, type LessonsToday } from "../lessonsToday";
import { useRecent, type RecentItem } from "../recent";
import { RollNumber } from "../RollNumber";
import { toast } from "../toast";
import { BalanceRunway, ShareBars } from "../graphics";
import { AVATAR_TONE, Avatar, Badge, Button, buttonClass, toneOf, uzDate, uzDateShort, uzMonth, uzWeekday, type ButtonState } from "../ui";
import { Card, Failed, Skeleton } from "./parts";

const TZ = "Asia/Tashkent";
const fmt = (n: number) => Math.round(n).toLocaleString("en-US").replace(/,/g, " ");

/** "2026-11-11", by the learning center's clock. */
export function tashkentDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
}
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** "2026-11" → "Noyabr": a month on its own, at the start of a line. */
function monthTitle(month: string): string {
  const name = uzMonth(Number(month.slice(5, 7)));
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : month;
}

// ─── pure helpers (tested) ───────────────────────────────────────────────────

/** Today's registers so far: who came (present + late) of those marked, and how many absent or late. */
export function cameToday(d: LessonsToday | undefined): { came: number; of: number; absent: number; late: number } | null {
  if (!d) return null;
  let came = 0, of = 0, absent = 0, late = 0;
  for (const l of d.lessons) {
    if (!l.register.marked) continue;
    came += l.register.present + l.register.late;
    of += l.register.marked;
    absent += l.register.absent;
    late += l.register.late;
  }
  return of ? { came, of, absent, late } : null;
}

/** Where the "Mark attendance" button goes: the first register still to fix, else the lesson on now. */
export function markAttendanceHref(d: LessonsToday | undefined): string {
  const lesson = d?.lessons.find(isNotMarked) ?? d?.lessons.find((l) => l.phase === "now");
  return lesson ? `/ops/classrooms/${lesson.classroom.id}?tab=attendance` : "/ops/classrooms";
}

/** The classroom list's answer: every class, and how many are active (its Status facet; null when it has none). */
export type ClassCounts = { total: number; active: number | null };
export function classCounts(page: { count: number; filters?: { key: string; options: { value: string; count: number }[] }[] }): ClassCounts {
  const status = page.filters?.find((f) => f.key === "status");
  const active = status?.options.find((o) => o.value === "active")?.count;
  return { total: page.count, active: typeof active === "number" ? active : null };
}

/** One request for Today's Groups tile and the Classrooms shortcut. */
export const classCountsKey = ["console", "today", "class-counts"] as const;
export async function fetchClassCounts(): Promise<ClassCounts> {
  return classCounts((await api.get<{ count: number; filters?: { key: string; options: { value: string; count: number }[] }[] }>("/classes/admin/classrooms/", { params: { page_size: 1 } })).data);
}

/** What the debt bars say that the numbers alone do not: how concentrated the debt is. */
export function debtFinding(groups: readonly Pick<FinanceGroupRow, "group" | "debt">[]): string | null {
  const owing = groups.filter((g) => g.debt > 0).sort((a, b) => b.debt - a.debt);
  const total = owing.reduce((s, g) => s + g.debt, 0);
  if (!total || owing.length < 2) return null;
  const share = (n: number) => Math.round((n / total) * 100);
  const top = share(owing[0].debt);
  if (top >= 35) return `Qarzning ${top} % ${owing[0].group} guruhida.`;
  const two = share(owing[0].debt + owing[1].debt);
  if (owing.length >= 4 && two >= 40) return `Qarzning ${two} % ikki guruhda.`;
  return `Qarz ${owing.length} ta guruhga taqsimlangan; eng kattasida ${top} %.`;
}

/** How many days the SMS card averages the spend over (the stats query asks for exactly these days). */
export const SMS_SPEND_WINDOW = 14;

/**
 * When the SMS balance runs out at the last {@link SMS_SPEND_WINDOW} days' spend; null when nothing was
 * spent or nothing is known. `by_day` lists only the days that HAD messages (sms/stats.py groups existing
 * rows), so the average divides by the whole window: a quiet day is a zero-spend day, not a missing one.
 */
export function runsOut(
  balance: number | null,
  days: readonly Pick<SmsStatsDay, "day" | "cost">[],
  today: string,
  windowDays: number = SMS_SPEND_WINDOW,
): { perDay: number; days: number; date: string } | null {
  if (balance === null || !days.length || windowDays <= 0) return null;
  const perDay = days.reduce((s, d) => s + d.cost, 0) / windowDays;
  if (perDay <= 0) return null;
  const left = Math.max(0, Math.floor(balance / perDay));
  return { perDay, days: left, date: addDays(today, left) };
}

/** The next active SAT date on or after today. */
export function nextExamDate(dates: readonly { exam_date: string; label?: string; is_active?: boolean }[], today: string) {
  return [...dates].filter((d) => d.is_active !== false && d.exam_date >= today).sort((a, b) => a.exam_date.localeCompare(b.exam_date))[0] ?? null;
}

/** The next mock sitting that has not happened yet. */
export function nextSitting(sessions: readonly MockSession[], today: string): MockSession | null {
  return [...sessions].filter((s) => s.session_date.slice(0, 10) >= today && s.status !== "ENDED" && s.status !== "CANCELLED").sort((a, b) => a.session_date.localeCompare(b.session_date))[0] ?? null;
}

/** Events starting in the coming seven days. */
export function eventsThisWeek(events: readonly Pick<LearningEvent, "starts_at">[], now: Date = new Date()): number {
  const from = now.getTime();
  const to = from + 7 * 86_400_000;
  return events.filter((e) => {
    const t = new Date(e.starts_at).getTime();
    return t >= from && t < to;
  }).length;
}

// ─── Learners: 2 × 2 tiles ───────────────────────────────────────────────────

function Tile({ href, label, value, sub, tone, icon, delay }: { href: string; label: string; value: string | number; sub: string; tone?: "frozen"; icon?: IconName; delay: number }) {
  const frozen = tone === "frozen";
  return (
    <Link
      href={href}
      style={{ animationDelay: `${delay}ms` }}
      className={`animate-ms-fade-in ms-transition flex min-w-0 flex-col items-start gap-1 rounded-ms-card border p-3.5 ${
        frozen ? "border-ms-frozen-line bg-ms-frozen-soft hover:border-ms-frozen" : "border-ms-border bg-ms-card hover:border-ms-border-strong hover:bg-ms-row-hover"
      }`}
    >
      <span className={`flex items-center gap-1.5 text-[13px] ${frozen ? "text-ms-frozen-fg" : "text-ms-fg-2"}`}>
        {icon ? <Icon name={icon} size="sm" /> : null}
        {label}
      </span>
      <RollNumber value={value} className={`text-[24px] font-semibold leading-[30px] tabular-nums ${frozen ? "text-ms-frozen-fg" : "text-ms-fg"}`} />
      {/* items-start sizes children to their text, so truncate never clipped on a phone: wrap to 2 lines instead. */}
      <span className="line-clamp-2 w-full text-[13px] text-ms-fg-3">{sub}</span>
    </Link>
  );
}

export function LearnersCard({ enabled, withLessons, delay }: { enabled: boolean; withLessons: boolean; delay: number }) {
  const q = useQuery({ queryKey: ["users", "population"], queryFn: usersAdminApi.population, enabled });
  const lessons = useQuery({ queryKey: lessonsTodayKey, queryFn: fetchLessonsToday, enabled: enabled && withLessons, staleTime: 60_000 });
  if (!enabled) return null;
  const p = q.data;
  const came = cameToday(lessons.data);
  return (
    <Card title="Talabalar" delay={delay}>
      {q.isPending ? <Skeleton /> : q.isError ? <Failed what="talabalar soni" retry={() => void q.refetch()} /> : (
        <div className="grid grid-cols-2 gap-2.5">
          <Tile href="/ops/students" label="O'quv markazi" value={p!.centre} sub="faol guruhlardagi talabalar" delay={delay + 60} />
          {withLessons ? (
            came ? (
              <Tile href="/ops/classrooms" label="Bugun keldi" value={`${came.came} / ${came.of}`} sub={`Kelmadi: ${came.absent} · Kechikdi: ${came.late}`} delay={delay + 100} />
            ) : (
              <Tile href="/ops/classrooms" label="Bugun keldi" value="—" sub={lessons.isError ? "davomat yuklanmadi" : "hali davomat qilinmagan"} delay={delay + 100} />
            )
          ) : (
            <Tile href="/ops/public" label="Ro'yxatdan o'tganlar" value={p!.signups_30d} sub="oxirgi 30 kunda" delay={delay + 100} />
          )}
          <Tile href="/ops/public" label="Ommaviy foydalanuvchilar" value={p!.public} sub={`shu hafta +${p!.signups_7d}`} delay={delay + 140} />
          <Tile href="/ops/students?status=frozen_debt" label="Muzlatilgan — qarz" value={p!.frozen_debt} sub="kirish to'xtatilgan, joyi saqlangan" tone="frozen" icon="ms-freeze" delay={delay + 180} />
        </div>
      )}
    </Card>
  );
}

// ─── Recently opened ─────────────────────────────────────────────────────────

function shortName(r: RecentItem): string {
  if (r.kind === "class") return r.name.split(/\s*[|·]\s*/)[0];
  const [first, second] = r.name.trim().split(/\s+/);
  return second ? `${first} ${second[0]}.` : first;
}

export function RecentlyOpened({ delay }: { delay: number }) {
  const items = useRecent().slice(0, 5);
  return (
    <Card title="Oxirgi ochilganlar" delay={delay}>
      {items.length === 0 ? (
        <p className="text-[14px] text-ms-fg-2">Siz ochgan talaba va guruhlar shu yerda chiqadi — tez qaytish uchun.</p>
      ) : (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {items.map((r, i) => (
            <Link
              key={`${r.kind}-${r.id}`}
              href={r.href}
              title={r.name}
              style={{ animationDelay: `${delay + 60 + i * 40}ms` }}
              className="animate-ms-fade-in ms-transition flex w-[76px] shrink-0 flex-col items-center gap-1.5 rounded-[10px] p-1 text-center text-[12.5px] font-medium leading-4 text-ms-fg hover:bg-ms-row-hover"
            >
              {r.kind === "class" ? (
                <span className={`grid size-14 place-items-center rounded-[12px] ${AVATAR_TONE[toneOf(r.name)]}`}>
                  <Icon name="cap" size="lg" />
                </span>
              ) : (
                <Avatar name={r.name} className="size-14 text-[18px]" />
              )}
              <span className="line-clamp-2">{shortName(r)}</span>
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}

// ─── Where debt sits ─────────────────────────────────────────────────────────

export function DebtCard({ enabled, delay }: { enabled: boolean; delay: number }) {
  const month = tashkentMonth();
  const q = useQuery({ queryKey: financeKeys.summary(month), queryFn: () => financeApi.summary(month), enabled, staleTime: 60_000 });
  if (!enabled) return null;
  const groups = (q.data?.by_group ?? []).filter((g) => g.debt > 0).sort((a, b) => b.debt - a.debt);
  const finding = debtFinding(groups);
  const monthName = monthTitle(month);
  return (
    <Card
      title="Qarzlar qayerda"
      delay={delay}
      action={q.data && groups.length ? <span className="text-[13px] tabular-nums text-ms-fg-3">{monthName} · {formatSom(q.data.total_debt)}</span> : undefined}
    >
      {q.isPending ? <Skeleton rows={4} /> : q.isError ? <Failed what="lc-up qarzlari" retry={() => void q.refetch()} /> : groups.length === 0 ? (
        <p className="flex items-center gap-2.5 text-[15px] text-ms-fg-2">
          <Icon name="ok" className="text-ms-positive-fg" />
          Bu oy hech kim qarzdor emas.
        </p>
      ) : (
        <div className="animate-ms-fade-in flex flex-col gap-2.5">
          {finding ? <p className="text-[14px] font-medium text-ms-fg-2">{finding}</p> : null}
          <ShareBars rows={groups.map((g) => ({ label: g.group, value: g.debt }))} format={fmt} delay={delay} />
          <div className="mt-1 flex flex-wrap gap-2">
            <Link href="/ops/sms?tab=debt" className={buttonClass({ size: "sm" })}>
              <Icon name="send" size="sm" />
              Qarz eslatmalari
            </Link>
            <Link href="/ops/finance" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Moliyani ochish
            </Link>
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── SMS ─────────────────────────────────────────────────────────────────────

/** The balance falling at the recent spend, to the day it runs out (no invented history: top-ups are unknown). */
export function SmsCard({ enabled, delay }: { enabled: boolean; delay: number }) {
  const today = tashkentDay();
  const overview = useQuery({ queryKey: smsKeys.overview, queryFn: () => smsApi.overview(), enabled, staleTime: 60_000 });
  const stats = useQuery({
    queryKey: ["sms", "stats", "today-card", today],
    queryFn: () => smsApi.stats({ from: addDays(today, -(SMS_SPEND_WINDOW - 1)), to: today }),
    enabled,
    staleTime: 5 * 60_000,
  });
  if (!enabled) return null;
  const o = overview.data;
  const by = o?.today.by_status ?? {};
  const notDelivered = (by.UNDELIVERED ?? 0) + (by.REJECTED ?? 0) + (by.FAILED ?? 0);
  const outlook = o ? runsOut(o.balance, stats.data?.by_day ?? [], today) : null;
  return (
    <Card
      title="SMS"
      delay={delay}
      action={notDelivered ? <Badge tone="critical" icon="ms-undelivered">{notDelivered} ta yetkazilmadi</Badge> : undefined}
    >
      {overview.isPending ? <Skeleton rows={3} /> : overview.isError ? <Failed what="SMS balansi" retry={() => void overview.refetch()} /> : (
        <div className="animate-ms-fade-in flex flex-col gap-2">
          {o!.balance === null ? (
            <p className="text-[15px] text-ms-fg-2">{o!.configured ? "Eskiz balansni aytmadi." : "Eskiz hali ulanmagan."}</p>
          ) : (
            <p className="flex flex-wrap items-baseline gap-1.5">
              <RollNumber value={fmt(o!.balance)} className="text-[28px] font-bold leading-[34px] tabular-nums text-ms-fg" />
              <span className="text-ms-fg-2">
                so'm qoldi{o!.price_per_part ? ` · ≈ ${fmt(o!.balance / o!.price_per_part)} ta SMS` : ""}
              </span>
            </p>
          )}
          {o!.balance !== null && outlook ? (
            <>
              <BalanceRunway framed={false} balance={o!.balance} perDay={outlook.perDay} today={today} format={fmt} />
              <span className="text-[13px] text-ms-fg-3">Kuniga ≈ {fmt(outlook.perDay)} so&apos;m sarflanadi (oxirgi 14 kun).</span>
            </>
          ) : stats.isError ? (
            <span className="text-[13px] text-ms-fg-3">Oxirgi 14 kunlik sarf yuklanmadi, shuning uchun prognoz yo&apos;q.</span>
          ) : o!.balance !== null && !stats.isPending ? (
            <span className="text-[13px] text-ms-fg-3">Oxirgi 14 kunda sarf bo&apos;lmagan.</span>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <Link href="/ops/sms?tab=campaigns" className={buttonClass({ size: "sm" })}>
              <Icon name="plus" size="sm" />
              Yangi kampaniya
            </Link>
            <Link href="/ops/sms?tab=journal" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Jurnal
            </Link>
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── Income ──────────────────────────────────────────────────────────────────

const METHOD: Record<string, string> = { cash: "Naqd", click: "Click", payme: "Payme", card: "Karta", transfer: "O'tkazma", uzum: "Uzum" };

export function IncomeCard({ enabled, delay }: { enabled: boolean; delay: number }) {
  const month = tashkentMonth();
  const q = useQuery({ queryKey: financeKeys.summary(month), queryFn: () => financeApi.summary(month), enabled, staleTime: 60_000 });
  if (!enabled) return null;
  const monthName = monthTitle(month);
  const methods = Object.entries(q.data?.by_method ?? {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return (
    <Card title={`Daromad · ${monthName}`} delay={delay}>
      {q.isPending ? <Skeleton rows={3} /> : q.isError ? (
        <Failed what="lc-up ma'lumotlari" why="Bu nol degani emas — lc-up javob bermadi. Boshqa raqamlar yangi." retry={() => void q.refetch()} />
      ) : (
        <div className="animate-ms-fade-in flex flex-col gap-2.5">
          <p className="flex flex-wrap items-baseline gap-1.5">
            <RollNumber value={fmt(q.data!.paid)} className="text-[28px] font-bold leading-[34px] tabular-nums text-ms-fg" />
            <span className="text-ms-fg-2">so&apos;m to&apos;langan</span>
          </p>
          {methods.length ? (
            <div className="flex flex-col gap-1.5 text-[14px]">
              {methods.map(([m, v]) => (
                <span key={m} className="flex justify-between gap-3">
                  <span className="text-ms-fg-2">{METHOD[m.toLowerCase()] ?? m}</span>
                  <span className="tabular-nums text-ms-fg">{fmt(v)}</span>
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[14px] text-ms-fg-3">Bu oy hali to&apos;lov yozilmagan.</span>
          )}
          {q.data!.refunded ? <span className="text-[13px] text-ms-fg-3">Qaytarilgan: {formatSom(q.data!.refunded)}</span> : null}
        </div>
      )}
    </Card>
  );
}

// ─── Platform (super admin) ──────────────────────────────────────────────────

function Row({ icon, label, children, href }: { icon: IconName; label: string; children: React.ReactNode; href?: string }) {
  const body = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-ms-surface-2 text-ms-fg-2">
        <Icon name={icon} size="sm" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-[14px] font-semibold text-ms-fg">{label}</b>
        <span className="truncate text-[13px] text-ms-fg-3">{children}</span>
      </span>
    </>
  );
  return href ? (
    <Link href={href} className="ms-transition -mx-2 flex items-center gap-3 rounded-[8px] px-2 py-2 hover:bg-ms-row-hover">
      {body}
    </Link>
  ) : (
    <div className="flex items-center gap-3 py-2">{body}</div>
  );
}

function when(iso: string): string {
  const d = new Date(iso);
  const day = tashkentDay(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d);
  const today = tashkentDay();
  return day === today ? time : day === addDays(today, -1) ? `kecha ${time}` : `${time} · ${uzDateShort(day)}`;
}

export function PlatformCard({ delay }: { delay: number }) {
  const today = tashkentDay();
  const queryClient = useQueryClient();
  const lcup = useQuery({ queryKey: lcupKeys.status, queryFn: () => lcupApi.status(), staleTime: 60_000 });
  const policy = useQuery({ queryKey: ["mobile", "policy", "ios"], queryFn: () => mobileApi.policy(), staleTime: 5 * 60_000 });
  const dates = useQuery({ queryKey: ["exam-dates", "admin"], queryFn: () => examsAdminApi.listExamDatesAdmin() as Promise<{ exam_date: string; label?: string; is_active?: boolean }[]>, staleTime: 5 * 60_000 });
  const sittings = useQuery({ queryKey: ["mock-sessions", "admin"], queryFn: () => mockSessionsApi.list(), staleTime: 60_000 });
  const [sync, setSync] = useState<ButtonState>("idle");

  const run = lcup.data?.last_run;
  const exam = nextExamDate(Array.isArray(dates.data) ? dates.data : [], today);
  const sitting = nextSitting(sittings.data ?? [], today);
  const syncNow = async () => {
    setSync("busy");
    try {
      await lcupApi.sync();
      setSync("done");
      toast.show({ icon: "ms-sync", message: "lc-up sinxronizatsiyasi boshlandi · taxminan 1 daqiqa", action: { label: "Ko'rish", run: () => window.location.assign("/ops/lcup") } });
      void queryClient.invalidateQueries({ queryKey: lcupKeys.status });
      window.setTimeout(() => setSync("idle"), 1600);
    } catch {
      setSync("idle");
      toast.show({ tone: "error", message: "lc-up sinxronizatsiyasi boshlanmadi. Bir daqiqadan keyin qayta urinib ko'ring." });
    }
  };

  return (
    <Card title="Platforma" aside={<Badge tone="line">Super admin</Badge>} delay={delay}>
      <div className="flex flex-col">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <Row icon="ms-sync" label="lc-up sinxronizatsiyasi" href="/ops/lcup">
              {lcup.isPending ? "Tekshirilmoqda…" : lcup.isError ? "Tekshirib bo'lmadi" : !run ? "Hali ishlamagan" : `${run.ok ? "Bajarildi" : "Xatolik"} · ${when(run.finished_at ?? run.started_at)}`}
            </Row>
          </div>
          <Button size="sm" state={sync} busyLabel="Boshlanmoqda…" doneLabel="Boshlandi" onClick={() => void syncNow()}>
            Hozir sinxronlash
          </Button>
        </div>
        <Row icon="ms-appversion" label="iOS ilova" href="/ops/mobile">
          {policy.isPending ? "Tekshirilmoqda…" : policy.isError ? "Tekshirib bo'lmadi" : `Eng past: ${policy.data!.minimum_version || "—"} · oxirgi: ${policy.data!.latest_version || "—"}`}
        </Row>
        <Row icon="ms-examdate" label="Keyingi SAT" href="/ops/exam-dates">
          {dates.isPending ? "Tekshirilmoqda…" : dates.isError ? "Tekshirib bo'lmadi" : exam ? `${uzDate(exam.exam_date)}${exam.label ? ` · ${exam.label}` : ""}` : "Sana belgilanmagan"}
        </Row>
        <Row icon="ms-room" label="Keyingi Mock imtihon" href="/ops/mock-sessions">
          {sittings.isPending ? "Tekshirilmoqda…" : sittings.isError ? "Tekshirib bo'lmadi" : sitting ? `${uzWeekday(sitting.session_date.slice(0, 10))}, ${uzDateShort(sitting.session_date.slice(0, 10))} · ${sitting.title || sitting.mock_title}` : "Rejalashtirilmagan"}
        </Row>
      </div>
    </Card>
  );
}

// ─── Shortcuts, with their counts ────────────────────────────────────────────

type Shortcut = { href: string; icon: IconName; title: string; cta: string; count?: (c: Counts) => string | null };
type Counts = { centre?: number; public?: number; classes?: number; events?: number };

const SHORTCUTS: Shortcut[] = [
  { href: "/ops/students", icon: "users", title: "Talabalar", cta: "boshqarish", count: (c) => (c.centre !== undefined ? fmt(c.centre) : null) },
  { href: "/ops/public", icon: "user", title: "Ommaviy foydalanuvchilar", cta: "boshqarish", count: (c) => (c.public !== undefined ? fmt(c.public) : null) },
  { href: "/ops/staff", icon: "shield", title: "Xodimlar", cta: "boshqarish" },
  { href: "/ops/classrooms", icon: "layers", title: "Guruhlar", cta: "ko'rish", count: (c) => (c.classes !== undefined ? `${fmt(c.classes)} ta guruh` : null) },
  { href: "/ops/access", icon: "key", title: "Ruxsatlar", cta: "boshqarish" },
  { href: "/ops/events", icon: "ticket", title: "Tadbirlar", cta: "kelganlarni belgilash", count: (c) => (c.events !== undefined ? `shu hafta ${c.events} ta` : null) },
  { href: "/ops/midterms", icon: "ms-midterm", title: "Midterm natijalari", cta: "hisobot" },
  { href: "/ops/journals", icon: "ms-journal", title: "Jurnallar", cta: "ochish" },
];

/** The shortcuts this viewer may open (the sidebar's rules), each count asked only of whoever its API admits. */
export function ShortcutsCard({ me, delay }: { me: MeLike; delay: number }) {
  const links = SHORTCUTS.filter((l) => opsPathAllowed(l.href, me));
  const shown = (href: string) => links.some((l) => l.href === href);
  const pop = useQuery({
    queryKey: ["users", "population"],
    queryFn: usersAdminApi.population,
    enabled: Boolean(me) && holds(me, P.viewPeople) && (shown("/ops/students") || shown("/ops/public")),
  });
  const classes = useQuery({ queryKey: classCountsKey, queryFn: fetchClassCounts, enabled: shown("/ops/classrooms"), staleTime: 5 * 60_000 });
  const events = useQuery({ queryKey: ["events", "admin"], queryFn: () => eventsApi.adminList(), enabled: shown("/ops/events"), staleTime: 5 * 60_000 });
  const counts: Counts = {
    centre: pop.data?.centre,
    public: pop.data?.public,
    classes: classes.data?.total,
    events: events.data ? eventsThisWeek(events.data) : undefined,
  };
  return (
    <Card title="Tezkor havolalar" delay={delay} action={<span className="text-[13px] text-ms-fg-3">⌘K bularning hammasini topadi</span>}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {links.map((l, i) => {
          const n = l.count?.(counts);
          return (
            <Link
              key={l.href}
              href={l.href}
              className="animate-ms-fade-in ms-transition flex min-h-[76px] flex-col justify-between gap-2 rounded-ms-card border border-ms-border bg-ms-card p-3 text-ms-fg hover:border-ms-border-strong hover:bg-ms-row-hover"
              style={{ animationDelay: `${delay + 60 + i * 35}ms` }}
            >
              <Icon name={l.icon} className="text-ms-fg-2" />
              <span className="flex flex-col leading-tight">
                <span className="text-[14px] font-semibold">{l.title}</span>
                <span className="text-[12px] tabular-nums text-ms-fg-3">{n ? `${n} · ${l.cta}` : l.cta}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}

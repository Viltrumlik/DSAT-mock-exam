"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Icon, type IconName } from "@/components/ui/Icon";
import { eventsApi, type LearningEvent } from "@/features/events/eventsApi";
import { lcupApi } from "@/features/lcup/lcupApi";
import { lcupKeys } from "@/features/lcup/lcupHooks";
import { mobileApi } from "@/features/mobile/mobileApi";
import { mockSessionsApi, type MockSession } from "@/features/mockSessions/api";
import { P, holds, type MeLike } from "@/features/ops/permissions";
import { opsPathAllowed } from "@/features/ops/shell/opsNav";
import api, { examsAdminApi } from "@/lib/api";
import { usersAdminApi } from "@/lib/usersAdminApi";
import { isNotMarked, type LessonsToday } from "../lessonsToday";
import { toast } from "../toast";
import { Badge, Button, uzDate, uzDateShort, uzWeekday, type ButtonState } from "../ui";
import { Card } from "./parts";

const TZ = "Asia/Tashkent";
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** "2026-11-11", by the learning center's clock. */
export function tashkentDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
}
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ─── pure helpers (tested) ───────────────────────────────────────────────────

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

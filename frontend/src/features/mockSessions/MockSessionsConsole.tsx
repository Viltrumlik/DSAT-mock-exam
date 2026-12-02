"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronLeft,
  CirclePlay,
  Loader2,
  Plus,
  RefreshCw,
  Square,
  XCircle,
} from "lucide-react";
import { mockSessionsApi, type MockSessionParticipant } from "./api";
import { mocksAdminApi } from "@/features/mocksAdmin/api";
import { useToast } from "@/components/ToastProvider";
import { useMe } from "@/hooks/useMe";

/**
 * The invigilated-sitting console — one component for both audiences.
 *
 * An ADMIN creates the sitting and owns its code; a TEACHER runs the room on the day. The
 * server enforces that split; this hides what a teacher would be refused so they are never
 * offered a button that 403s.
 *
 * The participant list polls while a room is live. There is no push transport available on
 * this deployment (the SSE endpoint holds a synchronous worker per client, of which there
 * are three), so a small poll is the honest way to keep a queue current.
 *
 * Every word on it comes from `words`: the teacher portal passes nothing and reads the English
 * below, the admin console (`/ops`, Uzbek only) passes its own — dates included.
 */

/** Everything the console says, so each audience can say it in its own language. */
export type MockSessionsWords = {
  somethingWentWrong: string;
  created: (code: string) => string;
  title: string;
  intro: string;
  newSitting: string;
  mockLabel: string;
  chooseMock: string;
  publishFirst: string;
  dateLabel: string;
  labelOptional: string;
  labelPlaceholder: string;
  createAndGetCode: string;
  codeNote: string;
  loading: string;
  noSittings: string;
  /** A sitting's status as shown on its pill. */
  status: (status: string) => string;
  /** A calendar day ("2026-12-02") as shown in the list and the room. */
  formatDate: (day: string) => string;
  listCounts: (counts: { pending: number; approved: number; seated: number }) => string;
  startedToast: (seated: number) => string;
  closedToast: (drained: number) => string;
  newCodeToast: string;
  allSittings: string;
  code: string;
  newCode: string;
  approveFirst: string;
  openForApproved: string;
  seatNewlyApproved: string;
  startForEveryone: string;
  endAndCollect: string;
  startedNote: string;
  waitingTitle: (n: number) => string;
  letIn: string;
  refuse: string;
  letAllIn: (n: number) => string;
  inRoomTitle: (n: number) => string;
  nobodyLetIn: string;
  nobodyYet: string;
  /** A participant's paper, live: "" before the room starts. */
  attemptState: (state: string) => string;
};

/** The words the console has always had — the teacher portal's. */
export const MOCK_SESSIONS_EN: MockSessionsWords = {
  somethingWentWrong: "Something went wrong.",
  created: (code) => `Sitting created. Code ${code}`,
  title: "Mock sittings",
  intro:
    "An invigilated full mock: students enter the code, you let them in, and the paper opens for everyone at once. Fullscreen is enforced and leaving the screen is policed.",
  newSitting: "New sitting",
  mockLabel: "Mock",
  chooseMock: "Choose a published mock…",
  publishFirst: "Publish a mock first — an unpublished one cannot be sat.",
  dateLabel: "Date",
  labelOptional: "Label (optional)",
  labelPlaceholder: "Saturday morning",
  createAndGetCode: "Create & get code",
  codeNote: "The code works on that date only, so yesterday's slip of paper can't open today's room.",
  loading: "Loading…",
  noSittings: "No sittings yet.",
  status: (status) => status,
  formatDate: (day) => day,
  listCounts: ({ pending, approved, seated }) =>
    `${pending} waiting · ${approved} approved${seated > 0 ? ` · ${seated} sitting` : ""}`,
  startedToast: (seated) => `Started. ${seated} student(s) are now sitting.`,
  closedToast: (drained) => `Closed. ${drained} paper(s) taken in and scored.`,
  newCodeToast: "New code issued. The old one no longer works.",
  allSittings: "All sittings",
  code: "Code",
  newCode: "New code",
  approveFirst: "Approve at least one student first",
  openForApproved: "Open the paper for everyone approved",
  seatNewlyApproved: "Seat newly approved",
  startForEveryone: "Start for everyone",
  endAndCollect: "End & collect papers",
  startedNote:
    "Everyone started at the same instant, so every student has the identical deadline. Ending the sitting takes in and scores every unfinished paper.",
  waitingTitle: (n) => `Waiting to be let in (${n})`,
  letIn: "Let in",
  refuse: "Refuse",
  letAllIn: (n) => `Let all ${n} in`,
  inRoomTitle: (n) => `In the room (${n})`,
  nobodyLetIn: "Nobody has been let in yet.",
  nobodyYet: "Nobody yet.",
  attemptState: (state) => (state ? state.replace(/_/g, " ") : "not seated"),
};

function parseError(e: unknown, fallback: string): string {
  const data = (e as { response?: { data?: unknown } })?.response?.data;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.detail === "string") return d.detail;
  }
  return (e as { message?: string })?.message || fallback;
}

const STATUS_TONE: Record<string, string> = {
  OPEN: "bg-blue-50 text-blue-700 border-blue-200",
  STARTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ENDED: "bg-slate-100 text-slate-600 border-slate-200",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
};

function Pill({ children, tone }: { children: React.ReactNode; tone?: string }) {
  return (
    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${tone ?? "border-border text-muted-foreground"}`}>
      {children}
    </span>
  );
}

export default function MockSessionsConsole({ words = MOCK_SESSIONS_EN }: { words?: MockSessionsWords } = {}) {
  const [openId, setOpenId] = useState<number | null>(null);
  return openId == null ? (
    <SessionList onOpen={setOpenId} words={words} />
  ) : (
    <SessionRoom sessionId={openId} onBack={() => setOpenId(null)} words={words} />
  );
}

// ── list + create ────────────────────────────────────────────────────────────

function SessionList({ onOpen, words: w }: { onOpen: (id: number) => void; words: MockSessionsWords }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useMe();
  const role = String((me as { role?: string } | undefined)?.role ?? "").toLowerCase();
  const canCreate = role !== "teacher";

  const { data: sessions, isLoading } = useQuery({
    queryKey: ["mock-sessions", "list"],
    queryFn: mockSessionsApi.list,
  });
  const { data: mocks } = useQuery({
    queryKey: ["mocks", "admin", "list"],
    queryFn: mocksAdminApi.listMocks,
    enabled: canCreate,
  });

  const publishedMocks = useMemo(() => (mocks ?? []).filter((m) => m.is_published), [mocks]);
  const [mockId, setMockId] = useState<number | "">("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState("");

  const create = useMutation({
    mutationFn: () =>
      mockSessionsApi.create({ mock: Number(mockId), session_date: date, title: title.trim() }),
    onSuccess: (s) => {
      toast.push({ message: w.created(s.access_code), tone: "success" });
      setTitle("");
      void qc.invalidateQueries({ queryKey: ["mock-sessions", "list"] });
    },
    onError: (e) => toast.push({ message: parseError(e, w.somethingWentWrong), tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-foreground">{w.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{w.intro}</p>
      </div>

      {canCreate && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-bold text-foreground">{w.newSitting}</p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{w.mockLabel}</label>
              <select
                value={mockId}
                onChange={(e) => setMockId(e.target.value ? Number(e.target.value) : "")}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="">{w.chooseMock}</option>
                {publishedMocks.map((m) => (
                  <option key={m.id} value={m.id}>{m.title}</option>
                ))}
              </select>
              {publishedMocks.length === 0 && (
                <p className="mt-1 text-[11px] text-amber-700">{w.publishFirst}</p>
              )}
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{w.dateLabel}</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="min-w-[180px] flex-1">
              <label className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{w.labelOptional}</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={w.labelPlaceholder}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => create.mutate()}
              disabled={!mockId || !date || create.isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {w.createAndGetCode}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">{w.codeNote}</p>
        </div>
      )}

      <div className="space-y-2">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">{w.loading}</p>
        ) : (sessions ?? []).length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            {w.noSittings}
          </p>
        ) : (
          (sessions ?? []).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onOpen(s.id)}
              className="flex w-full items-center gap-4 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-extrabold text-foreground">{s.title || s.mock_title}</p>
                  <Pill tone={STATUS_TONE[s.status]}>{w.status(s.status)}</Pill>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {w.formatDate(s.session_date)} · {s.mock_title} · {w.listCounts(s.counts)}
                </p>
              </div>
              <span className="shrink-0 font-mono text-lg font-extrabold tracking-[0.2em] text-foreground">
                {s.access_code}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

// ── one room ─────────────────────────────────────────────────────────────────

function SessionRoom({
  sessionId,
  onBack,
  words: w,
}: {
  sessionId: number;
  onBack: () => void;
  words: MockSessionsWords;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useMe();
  const role = String((me as { role?: string } | undefined)?.role ?? "").toLowerCase();
  const isAdmin = role !== "teacher";

  const { data: session } = useQuery({
    queryKey: ["mock-sessions", sessionId],
    queryFn: () => mockSessionsApi.get(sessionId),
  });
  const { data: people, refetch } = useQuery({
    queryKey: ["mock-sessions", sessionId, "participants"],
    queryFn: () => mockSessionsApi.participants(sessionId),
  });

  // Keep the queue current while the room is live — students are typing the code right now,
  // and a teacher watching a stale list would leave someone standing outside.
  const live = session?.status === "OPEN" || session?.status === "STARTED";
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      void refetch();
      void qc.invalidateQueries({ queryKey: ["mock-sessions", sessionId] });
    }, 5000);
    return () => clearInterval(t);
  }, [live, refetch, qc, sessionId]);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["mock-sessions", sessionId] });
    void qc.invalidateQueries({ queryKey: ["mock-sessions", sessionId, "participants"] });
    void qc.invalidateQueries({ queryKey: ["mock-sessions", "list"] });
  };

  const decide = useMutation({
    mutationFn: ({ ids, approve }: { ids: number[]; approve: boolean }) =>
      mockSessionsApi.decide(sessionId, ids, approve),
    onSuccess: invalidate,
    onError: (e) => toast.push({ message: parseError(e, w.somethingWentWrong), tone: "error" }),
  });
  const start = useMutation({
    mutationFn: () => mockSessionsApi.start(sessionId),
    onSuccess: (r) => {
      toast.push({ message: w.startedToast(r.seated), tone: "success" });
      invalidate();
    },
    onError: (e) => toast.push({ message: parseError(e, w.somethingWentWrong), tone: "error" }),
  });
  const end = useMutation({
    mutationFn: () => mockSessionsApi.end(sessionId),
    onSuccess: (r) => {
      toast.push({ message: w.closedToast(r.drained), tone: "success" });
      invalidate();
    },
    onError: (e) => toast.push({ message: parseError(e, w.somethingWentWrong), tone: "error" }),
  });
  const rotate = useMutation({
    mutationFn: () => mockSessionsApi.rotateCode(sessionId),
    onSuccess: () => {
      toast.push({ message: w.newCodeToast, tone: "success" });
      invalidate();
    },
    onError: (e) => toast.push({ message: parseError(e, w.somethingWentWrong), tone: "error" }),
  });

  const rows = people ?? [];
  const pending = rows.filter((p) => p.status === "PENDING");
  const approved = rows.filter((p) => p.status === "APPROVED");

  if (!session) return <p className="text-sm text-muted-foreground">{w.loading}</p>;

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-bold text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> {w.allSittings}
      </button>

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold text-foreground">{session.title || session.mock_title}</h2>
              <Pill tone={STATUS_TONE[session.status]}>{w.status(session.status)}</Pill>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {session.mock_title} · {w.formatDate(session.session_date)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{w.code}</p>
            <p className="font-mono text-3xl font-extrabold tracking-[0.25em] text-foreground">{session.access_code}</p>
            {isAdmin && session.status === "OPEN" && (
              <button
                onClick={() => rotate.mutate()}
                disabled={rotate.isPending}
                className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground hover:text-foreground"
              >
                <RefreshCw className="h-3 w-3" /> {w.newCode}
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {session.status !== "ENDED" && session.status !== "CANCELLED" && (
            <button
              onClick={() => start.mutate()}
              disabled={start.isPending || approved.length === 0}
              title={approved.length === 0 ? w.approveFirst : w.openForApproved}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {start.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CirclePlay className="h-4 w-4" />}
              {session.status === "STARTED" ? w.seatNewlyApproved : w.startForEveryone}
            </button>
          )}
          {session.status === "STARTED" && (
            <button
              onClick={() => end.mutate()}
              disabled={end.isPending}
              className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              {end.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-4 w-4" />}
              {w.endAndCollect}
            </button>
          )}
        </div>
        {session.status === "STARTED" && (
          <p className="mt-2 text-[11px] text-muted-foreground">{w.startedNote}</p>
        )}
      </div>

      {pending.length > 0 && (
        <Queue
          title={w.waitingTitle(pending.length)}
          rows={pending}
          nobodyYet={w.nobodyYet}
          actions={(p) => (
            <div className="flex shrink-0 gap-1.5">
              <button
                onClick={() => decide.mutate({ ids: [p.id], approve: true })}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> {w.letIn}
              </button>
              <button
                onClick={() => decide.mutate({ ids: [p.id], approve: false })}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-bold text-muted-foreground hover:bg-muted"
              >
                <XCircle className="h-3.5 w-3.5" /> {w.refuse}
              </button>
            </div>
          )}
          bulk={
            <button
              onClick={() => decide.mutate({ ids: pending.map((p) => p.id), approve: true })}
              disabled={decide.isPending}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {w.letAllIn(pending.length)}
            </button>
          }
        />
      )}

      <Queue
        title={w.inRoomTitle(approved.length)}
        rows={approved}
        empty={w.nobodyLetIn}
        nobodyYet={w.nobodyYet}
        actions={(p) => (
          <span className="shrink-0 text-[11px] font-bold text-muted-foreground">
            {w.attemptState(p.attempt_state)}
          </span>
        )}
      />
    </div>
  );
}

function Queue({
  title,
  rows,
  actions,
  bulk,
  empty,
  nobodyYet,
}: {
  title: string;
  rows: MockSessionParticipant[];
  actions: (p: MockSessionParticipant) => React.ReactNode;
  bulk?: React.ReactNode;
  empty?: string;
  nobodyYet: string;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-foreground">{title}</p>
        {bulk}
      </div>
      {rows.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">{empty ?? nobodyYet}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                {p.student_details?.name || p.student_details?.username || `#${p.student}`}
              </span>
              {actions(p)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

"use client";

import { Fragment, type ReactNode } from "react";
import {
  AlarmClock,
  BookCheck,
  CalendarHeart,
  ClipboardCheck,
  Coins,
  FileCheck2,
  GraduationCap,
  NotebookPen,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { PeopleSection } from "@/features/ops/changelist/peopleApi";
import { uzNumber } from "@/features/console/ui";
import { formatDate } from "@/features/ops/users/peopleColumns";
import { cn } from "@/lib/cn";
import { Fieldset, IconSquare, PartBody, Pill, StatTile, Table, Td, TONE_TEXT, WIDE_ONLY, type Column, type Tone } from "../Fieldset";
import { rateTone } from "../PersonHeader";
import { usePersonPart, type PersonResults } from "../personApi";
import { MockScores } from "../graphics";

/**
 * Everything a learner has been graded on, one card per kind that has any, newest first, with
 * their XP and coins on top. A verdict is coloured — a score by how good it is, a pass or a fail, an attended
 * or a missed event — and work that is overdue stands out. A public user has no classes, so they
 * see only what is open to them: mock exams, practice tests and events.
 */

const num = (n: number | null | undefined) => (n == null ? "—" : uzNumber(n));
const percent = (p: number | null | undefined) => (p == null ? "—" : `${Math.round(p * 10) / 10}%`);
/** A midterm's points out of its scale: "74 / 100", "650 / 800". */
const outOf = (score: number | null, scale: string) => (score == null ? "—" : `${score} / ${scale.includes("800") ? 800 : 100}`);
/** A mock's total out of 1600: green from 1300, amber from 1000, red below. */
const satTone = (total: number | null): Tone =>
  total == null ? "neutral" : total >= 1300 ? "success" : total >= 1000 ? "warning" : "danger";

/** A column a phone does not show (see `WIDE_ONLY`). */
const wide = (label: string): Column => ({ label, className: WIDE_ONLY });

/** One kind of result that has rows: a card with its heading and table. */
function Part<T>({
  title,
  icon,
  tone = "primary",
  rows,
  head,
  row,
  highlight = false,
}: {
  title: string;
  icon: LucideIcon;
  tone?: Tone;
  rows: T[];
  head: Column[];
  row: (r: T, i: number) => ReactNode;
  highlight?: boolean;
}) {
  return (
    <section
      className={cn("min-w-0 rounded-[16px] border px-[22px] py-5", highlight ? "border-ms-attention-line bg-ms-attention-soft" : "border-ms-border")}
    >
      <h3 className="mb-3 flex items-center gap-2.5 text-sm font-semibold text-ms-fg">
        <IconSquare icon={icon} tone={tone} size="sm" />
        {title}
      </h3>
      <Table head={head}>{rows.map(row)}</Table>
    </section>
  );
}

/** The two homework kinds' names: the Exercises tab keeps them, the Exams tab leaves them out. */
const HOMEWORK = "Uy vazifasi";
const OVERDUE = "Muddati o'tgan uy vazifalari";

/** A kind of result: its card when it has rows; otherwise only its name, in the "Hali yo'q" line. */
type Kind = { title: string; icon: LucideIcon; count: number; card: () => ReactNode };

/** A date cell; `wide` hides it on a phone, with its `wide(...)` header. */
const Day = ({ iso, wide: hide = false }: { iso: string | null; wide?: boolean }) => (
  <Td className={cn("tabular-nums text-ms-fg-3", hide && WIDE_ONLY)}>{formatDate(iso)}</Td>
);
const Title = ({ children }: { children: ReactNode }) => (
  <Td className="max-w-[10rem] truncate font-medium sm:max-w-[16rem]">{children}</Td>
);
const Score = ({ children, tone }: { children: ReactNode; tone: Tone }) => (
  <Td className={cn("font-semibold tabular-nums", TONE_TEXT[tone])}>{children}</Td>
);

/**
 * The kinds of result in the page's order. A public user has no classes, so only what is open to
 * them: mock exams, practice tests and events.
 */
function kinds(d: PersonResults, centre: boolean): Kind[] {
  const all: (Kind | false)[] = [
    centre && {
      title: HOMEWORK,
      icon: BookCheck,
      count: d.homework.length,
      card: () => (
        <Part
          title={HOMEWORK}
          icon={BookCheck}
          rows={d.homework}
          head={["Guruh", wide("Bajarilgan"), "Foiz"]}
          row={(h) => (
            <tr key={h.class_id}>
              <Title>{h.class_name}</Title>
              <Td className={`${WIDE_ONLY} tabular-nums`}>
                {h.completed}/{h.total}
              </Td>
              <Score tone={rateTone(h.rate)}>{percent(h.rate)}</Score>
            </tr>
          )}
        />
      ),
    },
    centre && {
      title: OVERDUE,
      icon: AlarmClock,
      count: d.overdue.length,
      card: () => (
        <Part
          title={OVERDUE}
          icon={AlarmClock}
          tone="warning"
          highlight
          rows={d.overdue}
          head={["Nomi", wide("Guruh"), "Muddat"]}
          row={(o) => (
            <tr key={o.id}>
              <Title>{o.title}</Title>
              <Td className={`${WIDE_ONLY} max-w-[14rem] truncate text-ms-fg-3`}>{o.class_name}</Td>
              <Td className="tabular-nums font-medium text-ms-attention-fg">{formatDate(o.due_at)}</Td>
            </tr>
          )}
        />
      ),
    },
    centre && {
      title: "Baholash testlari",
      icon: ClipboardCheck,
      count: d.assessments.length,
      card: () => (
        <Part
          title="Baholash testlari"
          icon={ClipboardCheck}
          rows={d.assessments}
          head={["Nomi", "Ball", wide("Sana")]}
          row={(a, i) => (
            <tr key={i}>
              <Title>{a.title}</Title>
              <Score tone={rateTone(a.percent)}>{percent(a.percent)}</Score>
              <Day iso={a.at} wide />
            </tr>
          )}
        />
      ),
    },
    {
      title: "Mock imtihonlar",
      icon: GraduationCap,
      count: d.mocks.length,
      card: () => (
        <Part
          title="Mock imtihonlar"
          icon={GraduationCap}
          rows={d.mocks}
          head={["Nomi", wide("EN"), wide("Math"), "Jami", wide("Sana")]}
          row={(m, i) => (
            <tr key={i}>
              <Title>{m.title}</Title>
              <Td className={`${WIDE_ONLY} tabular-nums`}>{num(m.english)}</Td>
              <Td className={`${WIDE_ONLY} tabular-nums`}>{num(m.math)}</Td>
              <Score tone={satTone(m.total)}>{num(m.total)}</Score>
              <Day iso={m.at} wide />
            </tr>
          )}
        />
      ),
    },
    {
      title: "Amaliy testlar",
      icon: FileCheck2,
      count: d.practice.length,
      card: () => (
        <Part
          title="Amaliy testlar"
          icon={FileCheck2}
          rows={d.practice}
          head={["Nomi", "Ball", wide("Sana")]}
          row={(p, i) => (
            <tr key={i}>
              <Title>{p.title}</Title>
              <Td className="font-semibold tabular-nums">{num(p.score)}</Td>
              <Day iso={p.at} wide />
            </tr>
          )}
        />
      ),
    },
    centre && {
      title: "Midtermlar",
      icon: NotebookPen,
      count: d.midterms.length,
      card: () => (
        <Part
          title="Midtermlar"
          icon={NotebookPen}
          rows={d.midterms}
          head={["Nomi", "Ball", wide("O'tdi"), wide("Sana")]}
          row={(m, i) => (
            <tr key={i}>
              <Title>{m.title}</Title>
              <Td className="font-semibold tabular-nums">{outOf(m.score, m.scale)}</Td>
              <Td className={WIDE_ONLY}>
                {m.passed == null ? (
                  <span className="text-ms-fg-3">—</span>
                ) : m.passed ? (
                  <Pill tone="positive">Ha</Pill>
                ) : (
                  <Pill tone="critical">Yo&apos;q</Pill>
                )}
              </Td>
              <Day iso={m.at} wide />
            </tr>
          )}
        />
      ),
    },
    {
      title: "Tadbirlar",
      icon: CalendarHeart,
      count: d.events.length,
      card: () => (
        <Part
          title="Tadbirlar"
          icon={CalendarHeart}
          tone="info"
          rows={d.events}
          head={["Tadbir", "Sana", wide("Holat"), wide("Qatnashdi")]}
          row={(e, i) => (
            <tr key={i}>
              <Title>{e.title}</Title>
              <Day iso={e.starts_at} />
              <Td className={WIDE_ONLY}>
                {e.status === "CANCELLED" ? (
                  <Pill>Bekor qilingan</Pill>
                ) : (
                  <Pill tone="info">Ro&apos;yxatdan o&apos;tgan</Pill>
                )}
              </Td>
              <Td className={WIDE_ONLY}>
                {e.attendance === "ATTENDED" ? (
                  <Pill tone="positive">Ha</Pill>
                ) : e.attendance === "MISSED" ? (
                  <Pill tone="critical">Yo&apos;q</Pill>
                ) : (
                  <span className="text-ms-fg-3">—</span>
                )}
              </Td>
            </tr>
          )}
        />
      ),
    },
  ];
  return all.filter((k): k is Kind => k !== false);
}

/**
 * The kinds with rows as cards, top-aligned so a short card is not stretched to its neighbour's
 * height; the empty ones named once on a single line underneath instead of a card each saying
 * "Hali yo'q". No overdue homework is not a missing result, so it is not named there.
 */
function ResultCards({ kinds: list }: { kinds: Kind[] }) {
  const full = list.filter((k) => k.count > 0);
  const empty = list.filter((k) => k.count === 0 && k.title !== OVERDUE);
  return (
    <>
      {full.length > 0 ? (
        // One card takes the full width; two columns only when there is a second to sit beside it.
        <div className={cn("grid items-start gap-4", full.length > 1 && "lg:grid-cols-2")}>
          {full.map((k) => (
            <Fragment key={k.title}>{k.card()}</Fragment>
          ))}
        </div>
      ) : null}
      {empty.length > 0 ? (
        <div data-testid="results-empty" className="rounded-[16px] border border-dashed border-ms-border-strong px-5 py-4">
          <p className="text-xs font-medium text-ms-fg-3">Hali yo&apos;q</p>
          {/* Plain words, not chips: a filled pill reads as a button to press. */}
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
            {empty.map(({ title, icon: Icon }) => (
              <li key={title} className="inline-flex items-center gap-1.5 text-sm text-ms-fg-3">
                <Icon aria-hidden className="h-3.5 w-3.5" />
                {title}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/**
 * The student profile splits the results into lc-up's tabs (22 Nov 2026): "exams" (Imtihonlar — mocks, practice
 * tests, midterms, assessments, events), "exercises" (Mashqlar — homework and what is overdue) and "rewards"
 * (Tanga/Kristal — XP and coins). Without `only` every part shows, as a public user's page has it.
 */
export type ResultsPart = "exams" | "exercises" | "rewards";

const EXERCISES = new Set([HOMEWORK, OVERDUE]);

const PART_HEAD: Record<ResultsPart, { title: string; description: string }> = {
  exams: { title: "Imtihonlar", description: "Mock imtihonlar, amaliy testlar, midtermlar, baholash testlari va tadbirlar, eng yangisi birinchi" },
  exercises: { title: "Mashqlar", description: "Har bir guruhdagi uy vazifalari va muddati o'tganlari" },
  rewards: { title: "Tanga/Kristal", description: "Talaba to'plagan va marketda sarflay oladigan narsalar" },
};

/** `target`: the SAT total the student set for themself (the mock scores' target line). */
export function ResultsSection({
  id,
  section,
  target = null,
  only,
}: {
  id: number;
  section: PeopleSection;
  target?: number | null;
  only?: ResultsPart;
}) {
  const query = usePersonPart<PersonResults>(id, "results");
  const centre = section !== "public";
  const head = only ? PART_HEAD[only] : { title: "Natijalar", description: "Baholangan hamma ishlar, eng yangisi birinchi" };
  const pick = (all: Kind[]) =>
    only === "exams" ? all.filter((k) => !EXERCISES.has(k.title)) : only === "exercises" ? all.filter((k) => EXERCISES.has(k.title)) : all;

  return (
    <Fieldset title={head.title} icon={Trophy} tone="accent" description={head.description}>
      <PartBody
        query={query}
        isEmpty={() => false}
        render={(d) => (
          <div className="space-y-5">
            {only === undefined || only === "rewards" ? (
              <div className="grid gap-3 sm:grid-cols-2" data-testid="rewards">
                <StatTile label="XP" value={num(d.rewards.xp)} icon={Zap} tone="accent" sub="jami to'plangan" />
                <StatTile label="Tangalar" value={num(d.rewards.coins)} icon={Coins} tone="warning" sub="marketda sarflash uchun" />
              </div>
            ) : null}
            {only === undefined || only === "exams" ? <MockScores mocks={d.mocks} target={target} /> : null}
            {only === "rewards" ? null : <ResultCards kinds={pick(kinds(d, centre))} />}
          </div>
        )}
      />
    </Fieldset>
  );
}

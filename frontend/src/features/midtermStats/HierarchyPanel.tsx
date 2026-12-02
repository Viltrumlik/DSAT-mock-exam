"use client";

import { Icon } from "@/components/ui/Icon";
import {
  UNASSIGNED_BRANCH_NOTE,
  UNASSIGNED_TEACHER_NOTE,
  formatShare,
  monthLabel,
  plural,
  rateReason,
  shownName,
} from "./format";
import { DenominatorNote, anyPending, tallyColumns } from "./RankTables";
import {
  EmptyPanel,
  GapMarker,
  Num,
  RankedTable,
  Rank,
  RateFigure,
  SectionCard,
} from "./StatsUI";
import type { RankedColumn } from "./StatsUI";
import {
  LEVEL_NOUN,
  childCountLabel,
  children,
  isGapNode,
  levelColumnHeading,
  levelHeading,
  nodeSubline,
  scopeHeading,
  viewAt,
} from "./tree";
import type { MonthKey, TreeLevel, TreeNode } from "./types";

/**
 * The drill-down: one table at a time, showing what is inside the node you are standing in.
 *
 * The owner's request, in full: *"regionlar birinchi ko'rinsin ularni ichida branchlar
 * ko'rinsin ularni ustiga bossa ichida departmentlar ko'rinsin, ularni ichida teacherlar,
 * ularni ichida classroomlar"* — regions first, branches inside them, departments inside a
 * branch you click, teachers inside those, classrooms inside those. What it replaces is four
 * flat sibling tables printed one under another, none of which said whether the teacher in
 * the third table taught in the branch in the first.
 *
 * Three things hold the reading together:
 *
 * 1. **The breadcrumb is always complete**, including a level the collapsing rule passed
 *    through. Today the page opens on Departments with `Fergana › Fergana city` already in
 *    it: the school has one region and one branch, and two clicks that reveal nothing would
 *    be worse than none. The crumb is what keeps the structure visible anyway — and what
 *    starts working on its own the day a second branch is created.
 * 2. **Going up is literal, going down collapses.** Clicking a crumb lands exactly there,
 *    even when that is a one-row table, because the reader asked for that level. Descending
 *    skips a level with a single child, because nobody asks for a click that reveals nothing.
 *    Both are decided by the data (`tree.ts`), never by a hard-coded list of levels.
 * 3. **The card states whose numbers these are.** The tiles at the top of the page are the
 *    whole school's wherever the reader has drilled to; a table of a department's classes
 *    sitting under them would otherwise be read as the school's own figures one scroll down.
 */

/** The path across the top. Every crumb goes back to that level; the last one is where you are. */
export function HierarchyBreadcrumb({
  path,
  rootLabel,
  onGo,
}: {
  path: readonly TreeNode[];
  /** What the top level is called — "All regions", or "All branches" for a school with none. */
  rootLabel: string;
  /** `depth` is how many crumbs to keep: 0 is the top level. */
  onGo: (depth: number) => void;
}) {
  const crumb = (
    key: string,
    label: string,
    depth: number,
    current: boolean,
    icon?: boolean,
  ) => (
    <li key={key} className="flex min-w-0 items-center gap-1">
      {depth > 0 ? <Icon name="right" size="sm" className="size-3.5 text-ms-fg-3" /> : null}
      {current ? (
        <span
          aria-current="page"
          className="inline-flex min-w-0 items-center gap-1.5 px-2 py-1 font-semibold text-ms-fg"
        >
          {icon ? <Icon name="home" size="sm" className="size-3.5" /> : null}
          <span className="truncate">{label}</span>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onGo(depth)}
          className="ms-transition inline-flex min-w-0 items-center gap-1.5 rounded-[8px] px-2 py-1 font-medium text-ms-fg-2 hover:bg-ms-surface-2 hover:text-ms-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ms-ring"
        >
          {icon ? <Icon name="home" size="sm" className="size-3.5" /> : null}
          <span className="truncate">{label}</span>
        </button>
      )}
    </li>
  );

  return (
    <nav aria-label="Joylashuv">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[14px]">
        {crumb("__root", rootLabel, 0, path.length === 0, true)}
        {path.map((node, i) =>
          crumb(node.key, shownName(node.name), i + 1, i === path.length - 1, false),
        )}
      </ol>
    </nav>
  );
}

/**
 * The current node's OWN pooled figure, in the card header beside the table's title.
 *
 * The five tiles above the page never change scope — they are the whole school, on purpose,
 * so a reader always has the total to compare against. That is exactly why this has to exist:
 * without it, "72.4%" in 30px type sits directly above a table of one department's classes,
 * and the two are read as the same claim.
 */
function ScopeFigure({ node }: { node: TreeNode }) {
  return (
    <div className="text-right">
      <p className="text-[13px] text-ms-fg-3">
        {LEVEL_NOUN[node.level].one} bo&apos;yicha jami
      </p>
      <p className="mt-0.5 text-[22px] font-bold leading-7 tabular-nums text-ms-fg">
        <RateFigure rate={node.pass_rate} reason={rateReason("pass", node.roster)} />
      </p>
      <p className="text-[12px] tabular-nums text-ms-fg-3">
        {formatShare(node.passed, node.roster)} talaba
      </p>
    </div>
  );
}

/** What "Unassigned" means at this level. A real gap in the record, never a zero. */
function gapNote(level: TreeLevel): string {
  if (level === "teacher") return UNASSIGNED_TEACHER_NOTE;
  if (level === "region") {
    return `Filiali belgilanmagan guruhlar, shuning uchun ular hech qaysi hududga ham kirmaydi. ${UNASSIGNED_BRANCH_NOTE}`;
  }
  return UNASSIGNED_BRANCH_NOTE;
}

/** The row's name, as the button that descends into it (or opens a class's month). */
function NodeNameButton({ node, onOpen }: { node: TreeNode; onOpen: (node: TreeNode) => void }) {
  const leaf = node.level === "classroom";
  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => onOpen(node)}
        className="group -mx-1 flex w-full min-w-0 items-center gap-2 rounded-[8px] px-1 py-0.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ms-ring"
      >
        <span className="ms-transition flex min-w-0 items-center gap-1.5 truncate font-semibold text-ms-fg group-hover:text-ms-primary-text">
          {shownName(node.name)}
          <Icon name="right" size="sm" className="size-3.5 text-ms-fg-3 group-hover:text-ms-primary-text" />
        </span>
        <span className="sr-only">
          {leaf
            ? "Bu guruhning oyini batafsil ochish"
            : childCountLabel(node)
              ? `${shownName(node.name)} ichidagi ${childCountLabel(node)}ni ko'rsatish`
              : `${shownName(node.name)} ichidagilarni ko'rsatish`}
        </span>
      </button>
      <p className="mt-0.5 flex items-center gap-2 truncate text-[12px] text-ms-fg-3">
        <span className="truncate">{nodeSubline(node)}</span>
        {isGapNode(node) ? <GapMarker note={gapNote(node.level)} /> : null}
      </p>
    </div>
  );
}

/** One level of the tree, ranked, with the counts every rate is made of. */
function HierarchyTable({
  rows,
  level,
  kidLevel,
  onOpen,
}: {
  rows: TreeNode[];
  /** The level of these rows — read from the parent, so an empty table still knows its noun. */
  level: TreeLevel;
  /** The level one further down, for the "what is inside" column. Null at the leaves. */
  kidLevel: TreeLevel | null;
  onOpen: (node: TreeNode) => void;
}) {
  const leaf = level === "classroom";

  const columns: RankedColumn<TreeNode>[] = [
    { key: "rank", header: "#", className: "w-10", cell: (_r, i) => <Rank index={i} /> },
    {
      key: "name",
      header: levelColumnHeading(level),
      cell: (row) => <NodeNameButton node={row} onOpen={onOpen} />,
    },
    ...tallyColumns<TreeNode>(anyPending(rows)),
    leaf
      ? {
          key: "papers",
          header: "Imtihonlar",
          align: "right" as const,
          cell: (row) => (
            <span title="Bu guruh shu oyda topshirgan, hisobga olinadigan midtermlar. Pre-midterm va qayta topshirish imtihonlari alohida hisoblanmaydi.">
              <Num value={row.midterms ?? 0} />
            </span>
          ),
        }
      : {
          key: "children",
          header: kidLevel ? levelHeading(kidLevel) : "Ichida",
          align: "right" as const,
          cell: (row) => (
            <span title={`Bu qatordagi ${childCountLabel(row)}ni ko'rish uchun uni oching.`}>
              <Num value={children(row).length} />
            </span>
          ),
        },
  ];

  return (
    <RankedTable
      columns={columns}
      rows={rows}
      rowKey={(row) => row.key}
      minWidthClass="min-w-[900px]"
      empty={
        <EmptyPanel
          title={`Bu yerda ko'rsatiladigan ${LEVEL_NOUN[level].many} yo'q`}
          body="Bu qator ostida hech kim bu oy hisobga olinadigan imtihon topshirmagan. Yuqoridagi yo'l orqali orqaga qayting yoki boshqa oyni tanlang."
        />
      }
    />
  );
}

/**
 * The whole drill-down: breadcrumb, the current level's table, and the notes that belong to it.
 *
 * Presentational — the path lives on the page, because switching month has to reset it and
 * opening a class has to leave it standing.
 */
export function HierarchyPanel({
  roots,
  path,
  derived,
  month,
  onGo,
  onOpen,
}: {
  roots: TreeNode[];
  path: TreeNode[];
  /** The payload carried no hierarchy and this one was rebuilt in the browser. Say so. */
  derived: boolean;
  month: MonthKey | null;
  onGo: (depth: number) => void;
  onOpen: (node: TreeNode) => void;
}) {
  const { parent, rows, level, kidLevel } = viewAt(roots, path);
  const rootLabel = `Barcha ${LEVEL_NOUN[roots[0]?.level ?? "region"].many}`;

  return (
    <div className="flex flex-col gap-3">
      <HierarchyBreadcrumb path={path} rootLabel={rootLabel} onGo={onGo} />

      <SectionCard
        index={6}
        title={scopeHeading(level, parent)}
        description={
          <>
            {parent
              ? `Faqat ${shownName(parent.name)} ichida — ${plural(parent.classrooms, "guruh")} birga hisoblangan.`
              : `Barcha ${LEVEL_NOUN[level].many}, ${monthLabel(month) || "bu oy"}, birga hisoblangan.`}{" "}
            {level === "classroom"
              ? "Imtihonlari va ularning ortidagi talabalarni ko'rish uchun guruhni oching."
              : kidLevel
                ? `Ichidagi ${LEVEL_NOUN[kidLevel].many}ni ko'rish uchun qatorni oching.`
                : ""}
          </>
        }
        actions={parent ? <ScopeFigure node={parent} /> : null}
      >
        <HierarchyTable rows={rows} level={level} kidLevel={kidLevel} onOpen={onOpen} />
        <DenominatorNote rows={rows} />
        {derived ? (
          <div className="border-t border-ms-line px-5 py-3">
            <p
              role="status"
              className="flex items-start gap-2 rounded-ms-ctl border border-ms-attention-line bg-ms-attention-soft px-3 py-2 text-[13px] leading-[19px] text-ms-attention-fg"
            >
              <Icon name="warn" size="sm" className="mt-0.5 size-3.5" />
              <span>
                <strong className="font-semibold">Bu tuzilma brauzerda qayta tuzildi.</strong>{" "}
                Server bu oy bilan daraxt yubormadi, shuning uchun yuqoridagi darajalar shu yerdagi
                guruhlar ro&apos;yxatidan guruhlandi. Talabalar sonidan boshqa har bir son aniq: uni
                bilib bo&apos;lmaydigan qatorlarda u ko&apos;rsatilmaydi — ikki guruhdagi talaba ikki
                marta hisoblanib qolardi.
              </span>
            </p>
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}

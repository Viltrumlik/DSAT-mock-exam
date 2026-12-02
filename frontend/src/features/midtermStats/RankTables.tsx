"use client";

import { Icon } from "@/components/ui/Icon";
import { formatShare, rateReason, rosterNote } from "./format";
import { OUTCOME_TEXT } from "./look";
import { SplitBar } from "./SplitBar";
import { EmptyPanel, Note, Num, RankedTable, RateCell } from "./StatsUI";
import type { RankedColumn } from "./StatsUI";
import type { ClassroomRow, GroupTally } from "./types";

/**
 * The column kit every ranked row on this page shares, and the one table that is not ranked.
 *
 * This file used to hold four flat sibling tables — Branches, Departments, Teachers, Classes
 * — drawn one under another with no relationship between them. That was the complexity the
 * owner asked us to remove; the drill-down in `HierarchyPanel` replaces all four, and takes
 * these columns with it so a row reads the same at every altitude.
 *
 * The counts are never optional: a reader must always be able to see the 9 of 10 behind the
 * 90%, since 100% of two students and 90% of thirty are not comparable facts however similar
 * the percentages look.
 */

/** The columns every ranked row shares: the rate, then the counts it was computed from. */
export function tallyColumns<T extends GroupTally>(showPending: boolean): RankedColumn<T>[] {
  const columns: RankedColumn<T>[] = [
    {
      key: "split",
      header: "Oy qanday o'tdi",
      // Wide enough for a bar that can be read. The ops tables were leaving ~240px of dead
      // space between the name block and this column; the bar spends it.
      className: "w-[220px]",
      // Not a second copy of the pass rate: the same width, divided by what actually
      // happened to the people who did not pass. The delay matches the row's own entry,
      // so a bar draws itself just after the row it belongs to has arrived.
      cell: (row, i) => <SplitBar tally={row} height="h-2.5" delay={Math.min(i, 12) * 35 + 180} />,
    },
    {
      key: "rate",
      header: "O'tish foizi",
      align: "right",
      className: "w-[120px]",
      cell: (row) => (
        <RateCell
          rate={row.pass_rate}
          reason={rateReason("pass", row.roster)}
          detail={formatShare(row.passed, row.roster)}
          // The bar for this row is the split one, two columns to the left.
          bar={false}
          // "150 of 210" beside "180 students" is two denominators on one row. Say why.
          title={rosterNote(row.roster, row.distinct_students) ?? undefined}
        />
      ),
    },
    {
      key: "passed",
      header: "O'tdi",
      align: "right",
      cell: (row) => (
        <span title={`${row.passed_first} ta birinchi urinishda, ${row.passed_retake} ta qayta topshirishda o'tdi`}>
          <Num value={row.passed} className={`font-semibold ${OUTCOME_TEXT.passed}`} />
        </span>
      ),
    },
    {
      key: "failed",
      header: "Yiqildi",
      align: "right",
      cell: (row) => <Num value={row.failed} className={row.failed > 0 ? OUTCOME_TEXT.failed : undefined} />,
    },
    {
      key: "absent",
      header: "Kelmadi",
      align: "right",
      cell: (row) => (
        <span title="Kelmaslik o'tmaslik bilan teng hisoblanadi.">
          <Num value={row.absent} className={row.absent > 0 ? OUTCOME_TEXT.absent : undefined} />
        </span>
      ),
    },
  ];
  if (showPending) {
    columns.push({
      key: "pending",
      header: "Kutilmoqda",
      align: "right",
      cell: (row) => (
        <span title="Hali imtihon topshirmoqda yoki topshirgan, lekin baholanmagan. Bular kelgach, foiz faqat oshishi mumkin.">
          <Num value={row.pending} />
        </span>
      ),
    });
  }
  return columns;
}

export const anyPending = (rows: readonly GroupTally[]) => rows.some((r) => r.pending > 0);

/**
 * The note under a table whose rows show two different denominators.
 *
 * Not a caveat about accuracy — both numbers are right — but about which one the rate is
 * over. `ClassroomMonthPanel` already explains exactly this on the drill-down; the ranked
 * table above it said nothing, so a reader who noticed "12 classes · 180 students" beside
 * "150 of 210" had no way to tell which figure to distrust. Rendered only when at least one
 * row actually disagrees with itself.
 */
export function DenominatorNote({ rows }: { rows: readonly GroupTally[] }) {
  const split = rows.some((r) => r.roster !== r.distinct_students);
  if (!split) return null;
  return (
    <div className="border-t border-ms-line px-5 py-3">
      <Note>
        Bu talabalarning ba&apos;zilari bu oy bittadan ko&apos;p imtihon topshirgan va har bir imtihon
        hisoblanadi. Shuning uchun bu yerdagi foiz odamlar soniga emas,{" "}
        <strong className="font-semibold text-ms-fg">kutilgan imtihonlar</strong> soniga nisbatan — u
        qator nomi yonida ko&apos;rsatilgan.
      </Note>
    </div>
  );
}

/** The class's name and where it sits, as the button that opens its month. */
function ClassroomNameButton({
  row,
  onSelect,
}: {
  row: ClassroomRow;
  onSelect: (row: ClassroomRow) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(row)}
      className="group -mx-1 flex w-full min-w-0 items-center gap-2 rounded-[8px] px-1 py-0.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ms-ring"
    >
      <span className="min-w-0">
        <span className="ms-transition flex items-center gap-1.5 truncate font-semibold text-ms-fg group-hover:text-ms-primary-text">
          {row.name}
          <Icon name="right" size="sm" className="size-3.5 text-ms-fg-3 group-hover:text-ms-primary-text" />
        </span>
        <span className="mt-0.5 block truncate text-[12px] text-ms-fg-3">
          {[
            row.level_label,
            row.subject_label,
            row.teacher?.name ?? "O'qituvchi biriktirilmagan",
            row.branch?.name ?? "Filial belgilanmagan",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      <span className="sr-only">Bu guruhning oyini batafsil ochish</span>
    </button>
  );
}

/**
 * What a scheduled month has instead of a drill-down: who is booked, and for how many papers.
 *
 * Flat and unranked on purpose. Rank, pass rate, passed, failed and absent are all answers to
 * a question nobody has asked yet — a table ordered "best first" over a month nobody has sat
 * is a league table of a plan, and the order alone would be read as a finding. The hierarchy
 * is not drawn here for the same reason: there is nothing yet to compare a branch to a branch
 * on, so the one useful fact is simply which classes are booked.
 */
export function ScheduledClassroomTable({
  rows,
  onSelect,
}: {
  rows: ClassroomRow[];
  onSelect: (row: ClassroomRow) => void;
}) {
  const columns: RankedColumn<ClassroomRow>[] = [
    {
      key: "name",
      header: "Guruh",
      cell: (row) => <ClassroomNameButton row={row} onSelect={onSelect} />,
    },
    {
      key: "students",
      header: "Talabalar",
      align: "right",
      cell: (row) => <Num value={row.distinct_students} />,
    },
    {
      key: "papers",
      header: "Rejalashtirilgan imtihonlar",
      align: "right",
      cell: (row) => (
        <span title="Bu guruh uchun shu oyga rejalashtirilgan, hisobga olinadigan midtermlar. Hech biri hali topshirilmagan.">
          <Num value={row.midterms} />
        </span>
      ),
    },
  ];
  return (
    <RankedTable
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      minWidthClass="min-w-[520px]"
      empty={
        <EmptyPanel
          title="Bu oyda hech narsa rejalashtirilmagan"
          body="Hech bir guruhda bu oyga hisobga olinadigan imtihon rejalashtirilmagan. Imtihon qaysi oyga rejalashtirilgan bo'lsa, o'sha oyda ko'rinadi."
        />
      }
    />
  );
}

"use client";

import type { ReactNode } from "react";

import {
  STATUS_LABEL,
  UNSETTLED_LABEL,
  attendanceReason,
  formatRate,
  formatShare,
  monthLabel,
  personName,
  plural,
  attendedCount,
  settledCount,
  teacherSubline,
} from "./format";
import {
  Column,
  DataTable,
  EmptyPanel,
  Note,
  Num,
  RateCell,
  RateFigure,
  SectionCard,
  StatTile,
} from "./ReportUI";
import type { MonthKey, MonthlyTeacherRow, SupportMonthlyReport, SupportStatus } from "./types";

/**
 * The monthly report: how many hours the desk ran, how many students came, and what state the
 * rest are in — the owner's second question, answered per support teacher and then for the
 * school.
 *
 * One row per teacher rather than one per session, because the question is about people's
 * months. **Pooled, never averaged**: the school row is the sum of the numerators over the sum
 * of the denominators, so a teacher who ran two sessions cannot move it as far as one who ran
 * forty. The one figure that is *not* summed is the headcount — a student who saw two support
 * teachers is one student helped, not two, and the backend counts distinct heads school-wide
 * for exactly that reason.
 */

/** The label for a status, preferring the backend's own vocabulary over ours. */
function label(report: SupportMonthlyReport, status: SupportStatus): string {
  return report.status_labels?.[status] || STATUS_LABEL[status];
}

/** The month in six numbers, before anyone reads a table. */
function Headline({ report }: { report: SupportMonthlyReport }) {
  const t = report.total;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <StatTile
        label="Davomat"
        value={<RateFigure rate={t.attendance_rate} reason={attendanceReason(t)} />}
        detail={`${formatShare(attendedCount(t), settledCount(t))} — belgilanganlar ichida`}
      />
      {/* Late rides in this tile's detail rather than as a seventh tile: the grid is laid
          out for six, and a seventh would strand the amber "Not settled yet" call to action
          on a row of its own. The table below has its own "Came late" column. */}
      <StatTile
        delay={30}
        label="O'tkazilgan mashg'ulotlar"
        value={t.held}
        detail={
          t.late
            ? `${plural(t.bookings, "bron")} dan · yana ${t.late} tasi kechikib keldi`
            : `${plural(t.bookings, "bron")} dan`
        }
      />
      <StatTile
        delay={60}
        label="Kelgan talabalar"
        value={t.students_helped}
        detail={
          t.students_booked !== t.students_helped
            ? `${plural(t.students_booked, "talaba")} band qilgan`
            : "Har biri bir marta sanalgan"
        }
      />
      <StatTile
        delay={90}
        label={label(report, "NO_SHOW")}
        value={t.no_show}
        detail="Joy band qilib, kelmagan"
      />
      <StatTile
        delay={120}
        label={label(report, "CANCELLED")}
        value={t.cancelled}
        detail="Soatdan oldin bekor qilingan"
      />
      {/* Amber whenever it is not zero — the one tile here that is a call to action. */}
      <StatTile
        delay={150}
        label={UNSETTLED_LABEL}
        value={t.unsettled}
        tone={t.unsettled > 0 ? "warning" : "default"}
        detail={
          t.unsettled > 0
            ? "Bu oyning hech kimga ball bermagan soatlari"
            : "O'tgan barcha soatlar belgilangan"
        }
      />
    </div>
  );
}

/** The columns, shared by the teacher rows and by the school-wide total under them. */
function columns(report: SupportMonthlyReport): Column<MonthlyTeacherRow>[] {
  return [
    {
      key: "teacher",
      header: "Yordamchi o'qituvchi",
      cell: (row) => (
        <div className="min-w-0">
          {/* Wraps rather than truncates: Uzbek names run long, and a list of support
              teachers whose surnames are cut off is useless precisely when two of them
              share a first name. */}
          <span className="block font-semibold leading-snug text-ms-fg">
            {personName(row.support_teacher)}
          </span>
          <span className="block text-[12px] text-ms-fg-3">{teacherSubline(row)}</span>
        </div>
      ),
    },
    {
      key: "rate",
      header: "Davomat",
      align: "right",
      className: "w-[220px]",
      cell: (row) => (
        <RateCell
          rate={row.attendance_rate}
          reason={attendanceReason(row)}
          detail={formatShare(attendedCount(row), settledCount(row))}
        />
      ),
    },
    {
      key: "held",
      header: "O'tkazildi",
      align: "right",
      cell: (row) => (
        <Num
          value={row.held}
          className="font-semibold"
          title="O'qituvchi talaba kelganini tasdiqlagan mashg'ulotlar. Ball beradigan yagona natija."
        />
      ),
    },
    {
      key: "late",
      header: "Kechikib keldi",
      align: "right",
      cell: (row) => (
        <Num
          value={row.late ?? 0}
          title="Keldi, lekin kechikdi (2026-10-11): kelgan deb hisoblanadi, ball berilmaydi."
        />
      ),
    },
    {
      key: "students",
      header: "Talabalar",
      align: "right",
      cell: (row) => (
        <Num
          value={row.students_helped}
          title={
            // Against everyone who ATTENDED — held or late — since `students_helped` counts
            // both; comparing with `held` alone would claim a repeat visit that never was.
            row.students_helped === attendedCount(row)
              ? "Kelgan alohida talabalar."
              : `Kelgan alohida talabalar — ular orasida ${plural(attendedCount(row), "mashg'ulot")}, demak kimdir bir necha marta kelgan.`
          }
        />
      ),
    },
    {
      key: "no_show",
      header: label(report, "NO_SHOW"),
      align: "right",
      cell: (row) => (
        <Num
          value={row.no_show}
          title="Kelmadi deb belgilangan: joy band qilingan, hech kim kelmagan. Ball berilmaydi."
        />
      ),
    },
    {
      key: "cancelled",
      header: label(report, "CANCELLED"),
      align: "right",
      cell: (row) => (
        <Num
          value={row.cancelled}
          title="Soatdan oldin bekor qilingan, joy kalendarga qaytgan. Davomat foiziga kirmaydi."
        />
      ),
    },
    {
      key: "unsettled",
      header: UNSETTLED_LABEL,
      align: "right",
      cell: (row) => (
        <Num
          value={row.unsettled}
          tone="warning"
          title={
            row.backlog_unsettled > row.unsettled
              ? `Bu oyning belgilanmagan soatlari. Umuman olganda bu o'qituvchida ${row.backlog_unsettled} ta.`
              : "Hech kim belgilamagan o'tgan soatlar. Hech kimga ball bermagan va bu qatordagi boshqa ko'rsatkichlarning hech biriga kirmaydi."
          }
        />
      ),
    },
  ];
}

export function MonthlySummary({
  report,
  monthPicker,
}: {
  report: SupportMonthlyReport;
  /** The month `<select>`, rendered in the card header where a reader looks for it. */
  monthPicker?: ReactNode;
}) {
  const rows = report.teachers;
  const total = report.total;
  const shown = monthLabel(report.month);

  /**
   * A month the desk genuinely held nothing in. Distinct from a failed request, which never
   * reaches this component — the page keeps those two apart on purpose.
   *
   * Note this is not `rows.length === 0`: every support teacher gets a row whether or not they
   * ran anything, so an honest row of zeros is the normal state of a quiet month and the
   * table is still worth showing. It is bookings that make a month a month.
   */
  const empty = total.bookings === 0 && total.slots_published === 0;

  const cols = columns(report);

  return (
    <div className="flex flex-col gap-4">
      {empty ? null : <Headline report={report} />}

      <SectionCard
        title={shown ? `${shown}: support soatlari` : "Bu oy: support soatlari"}
        description="Har bir yordamchi o'qituvchining oyi va pastda butun o'quv markaz jami. Davomat — kelgan talabalarning ikkala holatda belgilanganlarga nisbati; hech kim belgilamagan soat ikkalasiga ham kirmaydi."
        actions={monthPicker}
      >
        {empty ? (
          <div className="px-5">
            <EmptyPanel
              icon="cal"
              title={`Support soatlari yo'q (${shown || "bu oy"})`}
              body="Bu oyda hech kim soat e'lon qilmagan va band qilmagan. Yuqorida boshqa oyni tanlang — ro'yxatda kalendarda soatlari bo'lgan har bir oy bor."
            />
          </div>
        ) : (
          <>
            <DataTable
              columns={cols}
              rows={rows}
              rowKey={(row) => row.support_teacher_id}
              minWidthClass="min-w-[900px]"
              footer={
                <tr className="bg-ms-surface align-middle">
                  <td className="px-3 py-3 pl-5 text-left">
                    <span className="font-semibold text-ms-fg">Butun o&apos;quv markaz</span>
                    <span className="block text-[12px] text-ms-fg-3">
                      {teacherSubline(total)}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <RateCell
                      rate={total.attendance_rate}
                      reason={attendanceReason(total)}
                      detail={formatShare(attendedCount(total), settledCount(total))}
                    />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Num value={total.held} className="font-semibold" />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Num value={total.late ?? 0} />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Num
                      value={total.students_helped}
                      title="Butun o'quv markaz bo'yicha alohida talabalar. Ikki yordamchi o'qituvchiga borgan talaba bitta talaba, ikkita emas — bu yuqoridagi ustun yig'indisi emas."
                    />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Num value={total.no_show} />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Num value={total.cancelled} />
                  </td>
                  <td className="px-3 py-3 pr-5 text-right">
                    <Num value={total.unsettled} tone="warning" />
                  </td>
                </tr>
              }
            />

            <div className="flex flex-col gap-2 border-t border-ms-line px-5 py-4">
              <Note>
                O&apos;quv markaz bo&apos;yicha davomat {formatRate(total.attendance_rate)}:{" "}
                {formatShare(attendedCount(total), settledCount(total))} — belgilanganlar ichida, har bir
                o&apos;qituvchi bo&apos;yicha o&apos;rtacha emas, birga hisoblangan. Bekor qilingan soatlar
                ikkalasiga ham kirmaydi — joy kalendarga qaytgan — belgilanmaganlar ham kirmaydi,
                shuning uchun qoldiqni tozalash bu sonni ikki tomonga ham o&apos;zgartirishi mumkin.
              </Note>
              <Note>
                Talabalar ustuni mashg&apos;ulotlarni emas, odamlarni sanaydi: butun markaz bo&apos;yicha bu
                alohida talabalar, shuning uchun u ataylab yuqoridagi qatorlar yig&apos;indisi emas.
              </Note>
              {total.upcoming > 0 ? (
                <Note>
                  Bu oyda {plural(total.upcoming, "bron")} hali oldinda. Ular bo&apos;yicha hozircha hech
                  narsa berilmaydi va ular yuqoridagi ko&apos;rsatkichlarning hech biriga kirmaydi.
                </Note>
              ) : null}
            </div>
          </>
        )}
      </SectionCard>
    </div>
  );
}

/** The month `<select>`'s options. Newest first, exactly as the backend ordered them. */
export function monthOptions(months: MonthKey[]) {
  return months.map((m) => (
    <option key={m} value={m}>
      {monthLabel(m)}
    </option>
  ));
}

export default MonthlySummary;

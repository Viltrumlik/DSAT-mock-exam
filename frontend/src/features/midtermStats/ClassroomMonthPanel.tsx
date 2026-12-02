"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { Badge, Button } from "@/features/console/ui";
import { CONTROL } from "@/features/questionsAdmin/questionLook";
import { MidtermEvidence } from "@/features/midtermReports/MidtermEvidence";
import { DefinitionNote } from "./DefinitionNote";
import { errText, midtermStatsApi } from "./api";
import {
  MONTH_BASIS_LABEL,
  MONTH_BASIS_NOTE,
  formatPassMark,
  formatShare,
  hasMixedScales,
  isInferredMonth,
  latestSatMonth,
  midtermSubjectLabel,
  midtermTypeLabel,
  monthLabel,
  monthOptionLabel,
  plural,
  rateReason,
  titleList,
} from "./format";
import {
  EmptyPanel,
  ErrorPanel,
  Note,
  OrphanRetakeNote,
  RateBar,
  RateFigure,
  ScheduledBanner,
  ScheduledFigure,
  SectionCard,
  TableSkeleton,
} from "./StatsUI";
import type { ClassroomMidtermRow, ClassroomMonth, MonthKey } from "./types";

/**
 * One classroom's month: the papers it sat, the pooled summary over them, and — on demand —
 * the students behind each one.
 *
 * This is the drill-down half of "statistics first, detail on request". It replaces the
 * ranked tables in place rather than opening a dialog: the classroom dialog elsewhere in this
 * console locks body scroll with no max-height, so a class with several papers and a full
 * roster becomes literally unreachable inside one.
 */
export function ClassroomMonthPanel({
  classroomId,
  initialMonth,
  fallbackName,
  onBack,
  backLabel,
}: {
  classroomId: number;
  initialMonth: MonthKey | null;
  /** Shown in the header while the first request is in flight, so the view has an identity. */
  fallbackName?: string;
  onBack: () => void;
  backLabel: string;
}) {
  const [month, setMonth] = useState<MonthKey | null>(initialMonth);
  const [data, setData] = useState<ClassroomMonth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openPaper, setOpenPaper] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await midtermStatsApi.classroom(classroomId, month);
      setData(payload);
      setOpenPaper(null);
    } catch (e) {
      setData(null);
      setError(errText(e, "Xatolik yuz berdi: guruhning oylik natijalari yuklanmadi."));
    } finally {
      setLoading(false);
    }
  }, [classroomId, month]);

  useEffect(() => {
    void load();
  }, [load]);

  const classroom = data?.classroom;
  const summary = data?.summary;
  const rows = data?.rows ?? [];
  /** The month asked for, so a switch in flight leaves the picker where the reader put it. */
  const shownMonth = month ?? data?.month ?? "";
  /** A month this class sat nothing in is a legitimate (empty) answer, so it stays an option
   *  rather than leaving the control blank with nothing selected. */
  const monthOptions =
    data == null
      ? []
      : shownMonth && !data.months.includes(shownMonth)
        ? [shownMonth, ...data.months]
        : data.months;
  const futureMonths = data?.future_months ?? [];
  /** This class's selected month is booked, not sat: no rate here is a result. */
  const scheduled = data?.is_future === true;
  const orphans = data?.orphan_retakes ?? [];
  /**
   * No month to open on, but months still to come. "Never sat a midterm" is true; "no paper
   * has been timetabled for it" is exactly the opposite of true, and it is the sentence a
   * teacher would be judged by.
   */
  const nothingSatYet = data != null && data.month == null && futureMonths.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button variant="ghost" size="sm" icon="left" onClick={onBack} className="-ml-2">
          {backLabel}
        </Button>
      </div>

      <SectionCard>
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
          <div className="min-w-0 flex-1 basis-[18rem]">
            <h2 className="text-[20px] font-bold leading-7 text-ms-fg">
              {classroom?.name ?? fallbackName ?? "Guruh"}
            </h2>
            <p className="mt-0.5 text-[14px] text-ms-fg-2">
              {classroom
                ? [
                    classroom.level_label,
                    classroom.subject_label,
                    classroom.teacher?.name ?? "O'qituvchi biriktirilmagan",
                    classroom.branch
                      ? [classroom.branch.name, classroom.branch.region].filter(Boolean).join(", ")
                      : "Filial belgilanmagan",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Guruh yuklanmoqda…"}
            </p>
          </div>

          {monthOptions.length > 0 && (
            <label className="flex min-w-0 items-center gap-2 text-[14px] font-medium text-ms-fg-2">
              <Icon name="cal" size="sm" className="text-ms-fg-3" />
              <span className="sr-only sm:not-sr-only">Oy</span>
              {/* Room for the "(scheduled)" marker while the control is closed. */}
              <span className="block w-[min(15rem,60vw)] sm:w-60">
                <select
                  className={CONTROL}
                  value={shownMonth}
                  onChange={(e) => setMonth(e.target.value || null)}
                  aria-label="Bu guruh uchun oy"
                >
                  {shownMonth ? null : <option value="">Natijali oy yo&apos;q</option>}
                  {monthOptions.map((m) => (
                    <option key={m} value={m}>
                      {monthOptionLabel(m, futureMonths)}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          )}
        </div>
      </SectionCard>

      {error ? (
        <ErrorPanel message={error} onRetry={() => void load()} />
      ) : loading || !data || !summary ? (
        <SectionCard>
          <TableSkeleton rows={5} />
        </SectionCard>
      ) : data.month == null ? (
        <SectionCard>
          <div className="px-5 pb-5">
            {nothingSatYet ? (
              /* Its papers are booked, not missing. The old copy — "no paper has been
                 timetabled for it" — was the exact opposite of the truth for this class, and
                 it is the sentence its teacher would be judged by. */
              <EmptyPanel
                title="Bu guruhda hali natija yo'q"
                body={`Bu guruh hali midterm topshirmagan. Uning imtihonlari ${titleList(futureMonths.map(monthLabel))} uchun rejalashtirilgan — nima kutayotganini ko'rish uchun yuqorida "rejalashtirilgan" deb belgilangan oyni tanlang.`}
              />
            ) : (
              <EmptyPanel
                title="Bu guruh hech qachon midterm topshirmagan"
                body="Unga hech qanday imtihon rejalashtirilmagan va berilmagan, shuning uchun ko'rsatiladigan oy yo'q."
              />
            )}
            <div className="mt-4">
              <OrphanRetakeNote month={null} papers={orphans} />
            </div>
          </div>
        </SectionCard>
      ) : (
        <>
          {scheduled ? (
            <ScheduledBanner
              month={data.month}
              thisMonth={data.this_month}
              latestMonth={latestSatMonth(data.months, futureMonths)}
              onOpenLatest={() => setMonth(latestSatMonth(data.months, futureMonths))}
              detail={`Bu guruhdagi ${plural(summary.distinct_students, "talaba")} uchun ${plural(summary.midterms, "imtihon")} rejalashtirilgan.`}
            />
          ) : null}

          <SectionCard
            title={
              scheduled
                ? `${monthLabel(data.month)}: rejalashtirilgan`
                : `${monthLabel(data.month)}: umumiy natija`
            }
            description={`${plural(summary.midterms, "imtihon")} · ${plural(summary.distinct_students, "talaba")}`}
          >
            {scheduled ? (
              <div className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
                <Figure
                  label="O'tish foizi"
                  value={<ScheduledFigure />}
                  detail="Bu imtihonlarni hech kim topshirmagan, shuning uchun foiz yo'q — bu nol foiz emas."
                />
                <Figure
                  label="Rejalashtirilgan imtihonlar"
                  value={String(summary.midterms)}
                  detail={`${monthLabel(data.month)} uchun rejalashtirilgan, hali topshirilmagan.`}
                />
                <Figure
                  label="Talabalar"
                  value={String(summary.distinct_students)}
                  detail={`Bu imtihonlardan ${plural(summary.roster, "natija")} kutilmoqda.`}
                />
              </div>
            ) : (
            <div className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
              <Figure
                label="O'tish foizi"
                value={
                  <span className="flex items-center gap-2">
                    <RateFigure
                      rate={summary.pass_rate}
                      reason={rateReason("pass", summary.roster)}
                    />
                    <RateBar rate={summary.pass_rate} />
                  </span>
                }
                detail={`${formatShare(summary.passed, summary.roster)} talaba`}
              />
              <Figure
                label="O'tganlar"
                value={String(summary.passed)}
                detail={`${summary.passed_first} ta birinchi urinishda · ${summary.passed_retake} ta qayta topshirishda`}
              />
              <Figure
                label="O'tmaganlar"
                value={String(summary.failed + summary.absent)}
                detail={
                  <>
                    {summary.failed} ta yiqildi · {summary.absent} ta kelmadi
                    {summary.pending > 0 ? ` · ${summary.pending} ta natija kutilmoqda` : ""}
                  </>
                }
              />
              {/* "SAT THE PAPER" in caps, in an SAT-prep product, reads as "SAT the paper".
                  The figure is an attendance rate; call it that. */}
              <Figure
                label="Davomat"
                value={
                  <span className="flex items-center gap-2">
                    <RateFigure
                      rate={summary.attendance_rate}
                      reason={rateReason("attendance", summary.roster)}
                    />
                  </span>
                }
                detail={`${formatShare(summary.attended, summary.roster)} · ${summary.retake_taken} ta qayta topshirdi, ${summary.retake_passed} tasi o'tdi`}
              />
            </div>
            )}

            {!scheduled && summary.roster !== summary.distinct_students && summary.midterms > 1 && (
              <div className="border-t border-ms-line px-5 py-3">
                <Note>
                  Bu guruh bu oy {plural(summary.midterms, "imtihon")} topshirdi, shuning uchun uning{" "}
                  {summary.distinct_students} ta talabasi {summary.roster} marta hisoblangan —
                  topshirishi kerak bo&apos;lgan har bir imtihon uchun bir marta.
                </Note>
              </div>
            )}

            {!scheduled && hasMixedScales(rows) && (
              <div className="border-t border-ms-line px-5 py-3">
                <Note>
                  Quyidagi imtihonlar bir xil umumiy balldan baholanmagan. Ularning o&apos;tish
                  foizlarini solishtirish mumkin, ballarini esa yo&apos;q.
                </Note>
              </div>
            )}
          </SectionCard>

          {/* Papers this class has in this month that no figure above counts. */}
          <OrphanRetakeNote month={data.month} papers={orphans} />

          <DefinitionNote definition={data.definition} />

          <SectionCard
            title={scheduled ? "Bu oyga rejalashtirilgan imtihonlar" : "Bu oy topshirilgan imtihonlar"}
            description={
              scheduled
                ? "Bu yerdagilarning hech biri hali topshirilmagan. Kim topshirishi kerakligini ko'rish uchun imtihonni oching."
                : "Natijalar ortidagi talabalarni ko'rish uchun imtihonni oching."
            }
          >
            {rows.length === 0 ? (
              <div className="px-5">
                {orphans.length > 0 ? (
                  <EmptyPanel
                    title="Bu oyda hisobga olinadigan imtihon yo'q"
                    body={`Bu guruh uchun shu oyga tushadigan ${orphans.length === 1 ? "yagona imtihon — asosiy midtermi yo'q qayta topshirish" : `${plural(orphans.length, "imtihon")} — asosiy midtermi yo'q qayta topshirishlar`}: ${titleList(orphans.map((p) => p.title))}. Asosiy imtihoni yo'q qayta topshirish hech qachon alohida qator bo'lmaydi.`}
                  />
                ) : (
                  <EmptyPanel
                    title="Bu oyda hisobga olinadigan imtihon yo'q"
                    body="Pre-midterm va qayta topshirish imtihonlari alohida hisoblanmaydi, shuning uchun faqat shulardan iborat oyda bu yer bo'sh."
                  />
                )}
              </div>
            ) : (
              <ul className="divide-y divide-ms-line">
                {rows.map((row) => (
                  <PaperRow
                    key={row.id}
                    row={row}
                    classroomId={classroomId}
                    scheduled={scheduled}
                    open={openPaper === row.id}
                    onToggle={() => setOpenPaper((prev) => (prev === row.id ? null : row.id))}
                  />
                ))}
              </ul>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-ms-fg-3">{label}</p>
      <div className="mt-0.5 text-[22px] font-bold leading-7 tabular-nums text-ms-fg">
        {value}
      </div>
      <p className="mt-0.5 text-[13px] leading-[18px] text-ms-fg-3">{detail}</p>
    </div>
  );
}

function PaperRow({
  row,
  classroomId,
  scheduled,
  open,
  onToggle,
}: {
  row: ClassroomMidtermRow;
  classroomId: number;
  /** The month this paper sits in is still ahead: it has a roster, not results. */
  scheduled?: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const panelId = `paper-${row.id}`;
  const inferred = isInferredMonth(row.month_basis);
  const basis = row.month_basis;

  return (
    <li>
      <div className="flex flex-wrap items-start gap-3 px-5 py-3.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="ms-transition -mx-2 min-w-0 flex-1 basis-[18rem] rounded-ms-ctl px-2 py-1 text-left hover:bg-ms-surface focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ms-ring"
        >
          <span className="flex items-center gap-2">
            <Icon name={open ? "down" : "right"} size="sm" className="text-ms-fg-3" />
            <span className="truncate font-semibold text-ms-fg">{row.title}</span>
            <Badge tone="line" className="shrink-0">
              {midtermTypeLabel(row.midterm_type)}
            </Badge>
          </span>
          <span className="ml-6 mt-0.5 block truncate text-[13px] text-ms-fg-3">
            {[
              midtermSubjectLabel(row.subject),
              `O'tish bali ${formatPassMark(row.pass_mark, row.score_ceiling)}`,
              row.retakes.length > 0
                ? plural(row.retakes.length, "qayta topshirish imtihoni")
                : "Qayta topshirish imtihoni yo'q",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="ml-6 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ms-fg-3">
            {/* In a scheduled month every one of these counts is the same fact — nobody has
                sat it — dressed as five findings, and "N absent" is the worst of them: it
                reads as a class that failed to turn up for a paper that has not happened. */}
            {scheduled ? (
              <span>
                {plural(row.roster, "talaba")} topshirishi kerak · hali topshirilmagan
              </span>
            ) : (
              <>
                <span className="font-semibold text-ms-fg">
                  {row.passed} ta o&apos;tdi
                  <span className="font-normal text-ms-fg-3">
                    {" "}
                    ({row.passed_first} ta birinchi · {row.passed_retake} ta qayta)
                  </span>
                </span>
                <span>{row.failed} ta yiqildi</span>
                <span>{row.absent} ta kelmadi</span>
                {row.pending > 0 && <span>{row.pending} ta natija kutilmoqda</span>}
                {row.retake_taken > 0 && (
                  <span>
                    {row.retake_taken} ta qayta topshirdi, {row.retake_passed} tasi o&apos;tdi
                  </span>
                )}
              </>
            )}
          </span>
        </button>

        <div className="text-right">
          {scheduled ? (
            <p className="text-[18px] font-bold leading-6">
              <ScheduledFigure />
            </p>
          ) : (
            <>
              <p className="text-[18px] font-bold leading-6 text-ms-fg">
                <RateFigure rate={row.pass_rate} reason={rateReason("pass", row.roster)} />
              </p>
              <p className="text-[12px] tabular-nums text-ms-fg-3">
                {formatShare(row.passed, row.roster)}
              </p>
              <RateBar rate={row.pass_rate} />
            </>
          )}
        </div>
      </div>

      {/* The label, then the note — and nothing between them. There used to be a hardcoded
          "this paper was never timetabled for this class, so its month was inferred" here,
          immediately ahead of MONTH_BASIS_NOTE, which opens with the same clause. The
          sentence printed twice in a row and read as a rendering bug. */}
      {inferred && basis && (
        <p className="flex items-start gap-1.5 px-5 pb-3 text-[13px] leading-[18px] text-ms-fg-3">
          <Icon name="info" size="sm" className="mt-0.5 size-3.5" />
          <span>
            <span className="font-semibold text-ms-fg-2">{MONTH_BASIS_LABEL[basis]}</span> · {MONTH_BASIS_NOTE[basis]}
          </span>
        </p>
      )}

      {open && (
        <div
          id={panelId}
          className="border-t border-ms-line bg-ms-surface px-5 py-4"
        >
          <MidtermEvidence
            classroomId={classroomId}
            midtermId={row.id}
            retakeCount={row.retakes.length}
          />
        </div>
      )}
    </li>
  );
}

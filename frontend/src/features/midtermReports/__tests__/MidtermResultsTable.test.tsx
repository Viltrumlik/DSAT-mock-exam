/**
 * The evidence table's job is to be readable at a glance and to never libel a student.
 *
 * What is asserted here is what a type-check cannot catch: a pre-midterm (no pass mark) reads
 * "Not graded" rather than "Failed"; there is exactly ONE verdict column; the retake column
 * does not exist at all when there is no retake (so no cell can hold an unexplained dash);
 * every label on screen is explained by the legend; and the "only failed" filter is a control
 * on this table rather than something several screens away that rewrites it.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { MidtermResultsTable } from "../MidtermResultsTable";
import type { MidtermBrief, MidtermReport, ReportRow } from "../types";

const midterm = (over: Partial<MidtermBrief> = {}): MidtermBrief => ({
  id: 7,
  title: "Midterm 12",
  subject: "MATH",
  subject_label: "Math",
  midterm_type: "MIDTERM",
  pass_mark: 500,
  score_ceiling: 800,
  scoring_scale: "SCALE_800",
  ...over,
});

const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  student_id: 1,
  student_name: "Aziz X",
  midterm_score: 800,
  midterm_state: "COMPLETED",
  midterm_passed: true,
  retake_score: null,
  retake_state: null,
  retake_passed: null,
  retake_eligible: false,
  final_status: "PASSED",
  ...over,
});

function report(over: Partial<MidtermReport> = {}): MidtermReport {
  const rows = over.rows ?? [row()];
  return {
    classroom: {
      id: 1,
      name: "Math Senior A",
      subject: "MATH",
      level: "senior",
      teacher_name: "Nodir T",
    },
    midterm: midterm(),
    retake: null,
    retakes: [],
    summary: {
      students: rows.length,
      passed: 0,
      failed: 0,
      absent: 0,
      pending: 0,
      pass_mark: 500,
      average_score: 400,
    },
    rows,
    ...over,
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(node: React.ReactElement): string {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container as HTMLDivElement);
    root.render(node);
  });
  return (container as HTMLDivElement).textContent ?? "";
}

function text(): string {
  return container?.textContent ?? "";
}

function click(selector: string) {
  const el = container?.querySelector(selector) as HTMLElement | null;
  if (!el) throw new Error(`no element for ${selector}`);
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("MidtermResultsTable", () => {
  it("shows the student, the score and ONE verdict — and names the scale the score is on", () => {
    const out = render(
      <MidtermResultsTable
        report={report({ rows: [row(), row({ student_id: 2, student_name: "Bek X" })] })}
      />,
    );
    for (const header of ["Talaba", "Midterm bali", "Natija"]) {
      expect(out).toContain(header);
    }
    expect(out).toContain("800 balldan");
    expect(out).toContain("Aziz X");
    expect(out).toContain("Bek X");
    expect(out).toContain("800 / 800");
    // The three verdict columns of the old table are gone.
    expect(out).not.toContain("Retake result");
    expect(out).not.toContain("Final");
  });

  it("omits the retake column entirely when there is no retake", () => {
    const out = render(<MidtermResultsTable report={report()} />);
    expect(out).not.toContain("Qayta topshirish bali");
    expect(out).not.toContain("Berilmagan");
  });

  it("explains every label it uses, under the table", () => {
    const out = render(
      <MidtermResultsTable
        report={report({
          rows: [
            row(),
            row({ student_id: 2, midterm_passed: false, final_status: "FAILED", midterm_score: 200 }),
          ],
        })}
      />,
    );
    expect(out).toContain("Birinchi topshirishda o'tish baliga yetdi yoki undan oshdi.");
    expect(out).toContain("o'tish baliga yetmadi");
  });

  it("says 'not graded' — never 'Failed' — for a pre-midterm", () => {
    const out = render(
      <MidtermResultsTable
        report={report({
          midterm: midterm({ midterm_type: "PRE_MIDTERM", pass_mark: null }),
          summary: { ...report().summary, pass_mark: null },
          rows: [row({ midterm_passed: null, final_status: "NOT_GRADED", midterm_score: 430 })],
        })}
      />,
    );
    expect(out).toContain("Baholanmaydi");
    expect(out).not.toContain("Yiqildi");
    expect(out).toContain("pre-midterm");
  });

  it("calls out a midterm nobody has sat", () => {
    const rows = [
      row({
        midterm_score: null,
        midterm_passed: null,
        midterm_state: "ABSENT",
        final_status: "ABSENT",
      }),
    ];
    const out = render(
      <MidtermResultsTable report={report({ rows, summary: { ...report().summary, students: 1, absent: 1 } })} />,
    );
    expect(out).toContain("Bu midtermni hali hech kim topshirmagan");
    expect(out).toContain("Kelmadi");
    // A blank score cell says what it means rather than showing a bare dash.
    expect(out).toContain("Topshirmagan");
  });

  it("explains the empty roster rather than showing a bare table", () => {
    const out = render(
      <MidtermResultsTable report={report({ rows: [], summary: { ...report().summary, students: 0 } })} />,
    );
    expect(out).toContain("Bu ro'yxatda talaba yo'q");
  });

  it("filters to outright failures from a control on the table itself", () => {
    const rows = [
      row(),
      row({
        student_id: 2,
        student_name: "Dilnoza X",
        midterm_passed: false,
        final_status: "FAILED",
        midterm_score: 200,
      }),
    ];
    render(<MidtermResultsTable report={report({ rows })} />);
    expect(text()).toContain("Faqat yiqilgan talabalar (1)");
    expect(text()).toContain("Aziz X");

    click("button[aria-pressed]");
    expect(text()).toContain("Dilnoza X");
    expect(text()).not.toContain("Aziz X");
    expect(text()).toContain("Jadvalda 2 tadan 1 ta talaba");
  });

  it("offers no filter at all when nobody failed", () => {
    render(<MidtermResultsTable report={report({ rows: [row()] })} />);
    expect(container?.querySelector("button[aria-pressed]")).toBeNull();
  });

  it("shows a retake score only for the students who were eligible, and names the reason", () => {
    const rows = [
      row({
        student_name: "Aziz X",
        midterm_score: 200,
        midterm_passed: false,
        retake_eligible: true,
        retake_score: 800,
        retake_state: "COMPLETED",
        retake_passed: true,
        final_status: "PASSED_ON_RETAKE",
      }),
      row({ student_id: 2, student_name: "Bek X" }),
    ];
    const out = render(
      <MidtermResultsTable
        report={report({
          rows,
          retake: midterm({ id: 8, title: "Midterm 12 Retake", midterm_type: "RETAKE" }),
        })}
      />,
    );
    expect(out).toContain("Qayta topshirish bali");
    expect(out).toContain("Qayta topshirishda o'tdi");
    expect(out).toContain("Midterm 12 Retake");
    // Bek passed first time, so his retake cell says so in words.
    expect(out).toContain("Berilmagan");
  });

  it("does not print a retake score under a total it may not be out of", () => {
    // Two retakes, different ceilings. A row's score is resolved across both and the wire
    // does not say which one produced it, so "84 / 800" would be a denominator this page
    // invented — the 84 was out of 100.
    const out = render(
      <MidtermResultsTable
        report={report({
          rows: [
            row({
              midterm_score: 420,
              midterm_passed: false,
              retake_eligible: true,
              retake_score: 84,
              retake_state: "COMPLETED",
              retake_passed: true,
              final_status: "PASSED_ON_RETAKE",
            }),
          ],
          retake: midterm({ id: 8, title: "Retake A", midterm_type: "RETAKE" }),
          retakes: [
            midterm({ id: 8, title: "Retake A", midterm_type: "RETAKE" }),
            midterm({ id: 9, title: "Retake B", midterm_type: "RETAKE", score_ceiling: 100 }),
          ],
        })}
      />,
    );
    expect(out).toContain("800 yoki 100 balldan");
    expect(out).not.toContain("84 / 800");
    expect(out).toContain("84");
  });

  it("still prints the total when every retake is on one scale", () => {
    const out = render(
      <MidtermResultsTable
        report={report({
          rows: [
            row({
              midterm_score: 420,
              midterm_passed: false,
              retake_eligible: true,
              retake_score: 620,
              retake_state: "COMPLETED",
              retake_passed: true,
              final_status: "PASSED_ON_RETAKE",
            }),
          ],
          retake: midterm({ id: 8, title: "Retake A", midterm_type: "RETAKE" }),
          retakes: [midterm({ id: 8, title: "Retake A", midterm_type: "RETAKE" })],
        })}
      />,
    );
    expect(out).toContain("620 / 800");
  });

  it("warns when the retake is scored on a different scale from the midterm", () => {
    const out = render(
      <MidtermResultsTable
        report={report({
          retake: midterm({ id: 9, title: "Retake", midterm_type: "RETAKE", score_ceiling: 100 }),
        })}
      />,
    );
    expect(out).toContain("turli shkalada");
  });
});

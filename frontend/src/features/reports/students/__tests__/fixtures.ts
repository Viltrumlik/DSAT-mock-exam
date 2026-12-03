/** What the student report tests answer with: the server's shapes (`backend/reports/students.py`), small. */
import type {
  AppReport,
  AttendanceReport,
  CoinsReport,
  ExamsReport,
  FollowUp,
  LeftReport,
  ReportOptions,
  RetentionReport,
  RiskReport,
  ScoresReport,
} from "../../api/students";

export const GROUP = { id: 7, name: "Junior G1 | Math | Nodir", teacher: "Nodir Ustoz", teacher_id: 3, course: "Junior Math" };

export const OPTIONS: ReportOptions = {
  groups: [{ id: 7, name: GROUP.name, teacher_id: 3, course: "junior-MATH" }],
  teachers: [{ id: 3, name: "Nodir Ustoz" }],
  courses: [{ key: "junior-MATH", label: "Junior Math" }],
};

const grade = (mark: number, percent: number) => ({ kind: "Uy vazifasi", title: "HW 1", percent, mark, at: "2026-12-03T10:00:00+05:00" });

export const SCORES: ScoresReport = {
  from: "2026-12-01",
  to: "2026-12-31",
  rows: [
    { id: 11, name: "Aziz Weak", phone: "998901112233", groups: [GROUP], last: grade(2, 40), average: 45, average_mark: 2, recent: [grade(2, 40), grade(2, 50)], marks: { "2": 2 }, graded: 2 },
    { id: 12, name: "Bek Good", phone: "", groups: [GROUP], last: grade(5, 90), average: 90, average_mark: 5, recent: [grade(5, 90)], marks: { "5": 1 }, graded: 1 },
    { id: 13, name: "Dilshod None", phone: "", groups: [GROUP], last: null, average: null, average_mark: null, recent: [], marks: {}, graded: 0 },
  ],
  summary: { excellent: 1, good: 0, fair: 0, poor: 1, average: 67.5, graded: 2, students: 3 },
};

export const ATTENDANCE: AttendanceReport = {
  from: "2026-12-01",
  to: "2026-12-31",
  rows: [
    { id: 21, name: "Malika Kelmadi", phone: "998901234567", group: GROUP, last: { date: "2026-12-09", status: "EXCUSED" }, missed: 4, late: 0, came: 0, reason: "Kasal", streak: 4 },
    { id: 22, name: "Sardor Bir", phone: "", group: GROUP, last: { date: "2026-12-04", status: "PRESENT" }, missed: 1, late: 1, came: 2, reason: "Sabab yo'q", streak: 1 },
  ],
  summary: { missed: 2, came: 1, unmarked: 5, at_risk: 1, students: 8 },
  days: [{ date: "2026-12-02", missed: 2, late: 0, present: 3 }],
};

export const RISK: RiskReport = {
  on: "2026-12-20",
  rule: { absences: 3, window_days: 30, attendance: 75 },
  rows: [
    {
      id: 31, name: "Ozod Xavfli", phone: "", groups: [GROUP], attendance: 0, missed_30: 4, midterm: { title: "Month 3", score: 300, scale: 800, passed: false },
      reasons: [
        { code: "absences", label: "4 ta dars qoldirgan" },
        { code: "midterm", label: "Imtihondan o'tmagan" },
      ],
    },
    { id: 32, name: "Qarz Bor", phone: "", groups: [GROUP], attendance: 90, missed_30: 0, midterm: null, reasons: [{ code: "debt", label: "Bir oydan ortiq qarz" }] },
  ],
  summary: { total: 2, absences: 1, attendance: 0, midterm: 1, debt: 1, students: 10 },
};

export const LEFT: LeftReport = {
  from: "2026-12-01",
  to: "2026-12-31",
  rows: [
    { event: 1, id: 41, name: "Jo'rayeva Shahzoda", phone: "998992487313", group: GROUP, at: "2026-12-01T17:16:00+05:00", month: "2026-12", state: "active", reason: "Bitiruvchi", reason_written: true, by: "Qodirov Temur" },
    { event: 2, id: 42, name: "Toshmatov Laylo", phone: "", group: GROUP, at: "2026-12-01T17:04:00+05:00", month: "2026-12", state: "frozen", reason: "Sabab belgilanmagan", reason_written: false, by: "Tizim" },
  ],
  summary: { total: 2, active: 1, trial: 0, frozen: 1, returned: 0, students: 2, top_reason: { label: "Bitiruvchi", count: 1 } },
  by_reason: [
    { label: "Bitiruvchi", count: 1 },
    { label: "Sabab belgilanmagan", count: 1 },
  ],
};

export const RETENTION: RetentionReport = {
  from: "2026-07-01",
  to: "2026-12-20",
  months: [
    { month: "2026-11", start: 2, new: 1, left: 1, end: 2, retention: 50, cohort_kept: 100 },
    { month: "2026-12", start: 2, new: 0, left: 0, end: 2, retention: 100, cohort_kept: null },
  ],
  summary: { retention: 82.8, churn: 17.2, left: 95, new: 12, start: 100, end: 90, tenure_months: 3.6 },
  by_course: [{ key: "senior-MATH", label: "Senior Math", count: 29 }],
  by_teacher: [
    { id: 1, name: "Fayzullayeva Madina", students: 24, left: 0, kept: 100 },
    { id: 2, name: "Jo'rayeva Islom", students: 16, left: 10, kept: 38 },
  ],
  tenure: [
    { label: "1 oydan kam", count: 21 },
    { label: "1–3 oy", count: 22 },
  ],
  by_reason: [{ label: "Bitiruvchi", count: 31 }],
};

export const EXAMS: ExamsReport = {
  from: "2026-12-01",
  to: "2026-12-31",
  rows: [
    { kind: "midterm", group: GROUP, title: "Month 3", date: "2026-12-10", month: "2026-12", average: 500, scale: 800, percent: 62.5, roster: 3, sat: 2, passed: 1, failed: 1, absent: 1, pass_rate: 33.3 },
    { kind: "mock", group: GROUP, title: "Mock 5", date: "2026-12-12", month: "2026-12", average: 1100, scale: 1600, percent: 68.8, roster: null, sat: 2, passed: null, failed: null, absent: null, pass_rate: null },
  ],
  teachers: [{ id: 3, name: "Nodir Ustoz", exams: 1, groups: 1, roster: 3, passed: 1, failed: 1, pass_rate: 33.3, percent: 62.5 }],
  failed: [{ id: 51, name: "Bobur Yiqildi", group: GROUP, title: "Month 3", score: 300, scale: 800 }],
  summary: { groups: 1, students: 3, percent: 62.5, passed: 1, failed: 1, pass_rate: 33.3 },
};

export const COINS: CoinsReport = {
  from: "2026-12-01",
  to: "2026-12-31",
  page: 1,
  pages: 1,
  count: 2,
  rows: [
    { id: 1, student: { id: 61, name: "Fayzullayeva Laylo", groups: [GROUP.name] }, kind: "EARN", kind_label: "Ballardan", amount: 2, reason: "Attendance", by: "Tizim", automatic: true, at: "2026-12-01T19:55:00+05:00" },
    { id: 2, student: { id: 62, name: "Qodirov Otabek", groups: [] }, kind: "SPEND", kind_label: "Sarflangan", amount: -2, reason: "Shop: pen", by: "Ali Admin", automatic: false, at: "2026-12-01T19:55:00+05:00" },
  ],
  summary: { given: 285, spent: 36, students: 139, count: 2 },
  actors: [{ id: 1, name: "Ali Admin" }],
};

export const APP: AppReport = {
  rows: [
    { id: 71, name: "Never Kirgan", phone: "998901110000", groups: [GROUP], last_online: null, days_ago: null },
    { id: 72, name: "Today Kirgan", phone: "", groups: [], last_online: "2026-12-20T09:00:00+05:00", days_ago: 0 },
  ],
  summary: { today: 1, days3: 1, days7: 1, ever: 1, never: 1, students: 2 },
};

export const followUp = (student: number, report: FollowUp["report"], talked: boolean, note = ""): FollowUp => ({
  student,
  report,
  month: "2026-12",
  talked,
  note,
  by: "Ali Admin",
  at: "2026-12-03T10:00:00+05:00",
});

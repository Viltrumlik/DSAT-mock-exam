import { P } from "@/features/ops/permissions";

/**
 * lc-up's Hisobotlar in the admin console (leaving lc-up, part 4; user 2026-12-03 "Ma'lumoti bor 21 tasi"), in lc-up's
 * groups and order. The seven lc-up reports we keep no data for (leads ×4, ish haqi ulushi, xodimlar davomati,
 * takliflar) are left out until their part lands. Each report is its own page at `/ops/reports/<slug>`.
 */
export type ReportGroup = "moliya" | "oquvchilar" | "oqituvchilar" | "kommunikatsiya" | "tizim";

export type ReportDef = {
  slug: string;
  label: string;
  group: ReportGroup;
  /** Any of these opens it; `null` = the owner only (superAdminOnly). */
  needs: readonly string[] | null;
};

export const REPORT_GROUP_LABEL: Record<ReportGroup, string> = {
  moliya: "Moliyaviy",
  oquvchilar: "O'quvchilar",
  oqituvchilar: "O'qituvchilar",
  kommunikatsiya: "Kommunikatsiya",
  tizim: "Tizim",
};

const MONEY = [P.viewReports] as const;
const PEOPLE = [P.viewPeople] as const;
/** The SMS report shows the messages and the phones: the SMS journal's people (`send_sms` or `send_debt_sms`). */
const SMS = [P.sendSms, P.sendDebtSms] as const;

export const REPORTS: readonly ReportDef[] = [
  { slug: "pul-oqimi", label: "Pul oqimi", group: "moliya", needs: MONEY },
  { slug: "xarajatlar-tahlili", label: "Xarajatlar tahlili", group: "moliya", needs: MONEY },
  { slug: "qoshimcha-daromad-tahlili", label: "Qo'shimcha daromadlar tahlili", group: "moliya", needs: MONEY },
  { slug: "chegirmalar", label: "Chegirmalar hisoboti", group: "moliya", needs: MONEY },
  { slug: "kurs-daromad", label: "Kurs bo'yicha daromad", group: "moliya", needs: MONEY },

  { slug: "ballar", label: "Ballar hisoboti", group: "oquvchilar", needs: PEOPLE },
  { slug: "davomat", label: "Davomat (umumiy)", group: "oquvchilar", needs: PEOPLE },
  { slug: "xavfli-oquvchilar", label: "Xavfli o'quvchilar", group: "oquvchilar", needs: PEOPLE },
  { slug: "chiqish-sabablari", label: "Guruhdan chiqish sabablari", group: "oquvchilar", needs: PEOPLE },
  { slug: "retention", label: "Retention", group: "oquvchilar", needs: PEOPLE },
  { slug: "imtihonlar", label: "Imtihon hisoboti", group: "oquvchilar", needs: PEOPLE },
  { slug: "tangalar", label: "Tanga hisoboti", group: "oquvchilar", needs: PEOPLE },

  { slug: "oqituvchi-reytingi", label: "O'qituvchilar reytingi", group: "oqituvchilar", needs: PEOPLE },
  { slug: "oqituvchi-ushlab-turish", label: "Ushlab turish", group: "oqituvchilar", needs: PEOPLE },
  { slug: "guruh-dolzarbligi", label: "Guruh dolzarbligi", group: "oqituvchilar", needs: PEOPLE },
  // The teachers' LTV, as Moliya › Ish haqi shows it (owner 2026-12-11): pay is reckoned by it, so money or reports.
  { slug: "oqituvchi-ltv", label: "O'qituvchi LTV", group: "oqituvchilar", needs: [P.viewReports, P.viewMoney] },

  { slug: "sms", label: "SMS xabarlar", group: "kommunikatsiya", needs: SMS },
  { slug: "telegram", label: "Telegram guruhlar", group: "kommunikatsiya", needs: PEOPLE },
  { slug: "student-app", label: "Student app", group: "kommunikatsiya", needs: PEOPLE },

  { slug: "xodimlar-faolligi", label: "Xodimlar faolligi", group: "tizim", needs: null },
];

export const reportHref = (slug: string) => `/ops/reports/${slug}`;
export const reportBySlug = (slug: string) => REPORTS.find((r) => r.slug === slug) ?? null;

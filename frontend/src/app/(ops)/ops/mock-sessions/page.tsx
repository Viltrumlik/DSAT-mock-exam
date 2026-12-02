"use client";

import { uzCount, uzDate } from "@/features/console/ui";
import MockSessionsConsole, { type MockSessionsWords } from "@/features/mockSessions/MockSessionsConsole";

/** A sitting's status, as the desk reads it. */
const STATUS: Record<string, string> = {
  OPEN: "Ochiq",
  STARTED: "Boshlangan",
  ENDED: "Tugagan",
  CANCELLED: "Bekor qilingan",
};

/** Where a participant's paper is, live (the server's `attempt_state`). */
const ATTEMPT_STATE: Record<string, string> = {
  NOT_STARTED: "Boshlanmagan",
  ENGLISH_M1_ACTIVE: "English, 1-modul",
  ENGLISH_M2_ACTIVE: "English, 2-modul",
  BREAK: "Tanaffus",
  MATH_M1_ACTIVE: "Math, 1-modul",
  MATH_M2_ACTIVE: "Math, 2-modul",
  SCORING: "Baholanmoqda",
  COMPLETED: "Yakunlangan",
  ABANDONED: "Tashlab ketilgan",
  "TERMINATED:OFFSCREEN": "To'xtatildi: ekrandan chiqdi",
};

/**
 * The admin console's words for the invigilated mock sitting. The console is Uzbek only (PLAN console-uz,
 * 2026-12-02); the teacher portal renders the same component with its English default. A client module, because
 * the words carry functions and a server page cannot hand those to a client component.
 */
const WORDS: MockSessionsWords = {
  somethingWentWrong: "Xatolik yuz berdi.",
  created: (code) => `Mock imtihon yaratildi. Kod: ${code}`,
  title: "Mock imtihonlar",
  intro:
    "Nazorat ostidagi to'liq mock: talabalar kodni kiritadi, siz ularni xonaga kiritasiz va imtihon hammaga bir vaqtda ochiladi. To'liq ekran majburiy, ekrandan chiqish kuzatiladi.",
  newSitting: "Yangi mock imtihon",
  mockLabel: "Mock",
  chooseMock: "Nashr qilingan mockni tanlang…",
  publishFirst: "Avval mockni nashr qiling — nashr qilinmagan mockni topshirib bo'lmaydi.",
  dateLabel: "Sana",
  labelOptional: "Nomi (ixtiyoriy)",
  labelPlaceholder: "Shanba ertalab",
  createAndGetCode: "Yaratish va kod olish",
  codeNote: "Kod faqat o'sha sanada ishlaydi, shuning uchun kechagi qog'oz bugungi xonani ocha olmaydi.",
  loading: "Yuklanmoqda…",
  noSittings: "Hali mock imtihon yo'q.",
  status: (status) => STATUS[status] ?? status,
  formatDate: (day) => uzDate(day) || day,
  listCounts: ({ pending, approved, seated }) =>
    `${pending} ta kutmoqda · ${approved} ta kiritilgan${seated > 0 ? ` · ${seated} ta topshirmoqda` : ""}`,
  startedToast: (seated) => `Boshlandi. ${uzCount(seated, "talaba")} imtihon topshirmoqda.`,
  closedToast: (drained) => `Yopildi. ${uzCount(drained, "ish")} yig'ib olindi va baholandi.`,
  newCodeToast: "Yangi kod berildi. Eskisi endi ishlamaydi.",
  allSittings: "Barcha mock imtihonlar",
  code: "Kod",
  newCode: "Yangi kod",
  approveFirst: "Avval kamida bitta talabani kiriting",
  openForApproved: "Kiritilganlarning hammasiga imtihonni ochish",
  seatNewlyApproved: "Yangi kiritilganlarni o'tqazish",
  startForEveryone: "Hamma uchun boshlash",
  endAndCollect: "Tugatish va ishlarni yig'ish",
  startedNote:
    "Hamma bir vaqtda boshladi, shuning uchun har bir talabaning muddati bir xil. Imtihonni tugatish barcha tugallanmagan ishlarni yig'ib, baholaydi.",
  waitingTitle: (n) => `Kirishni kutayotganlar (${n})`,
  letIn: "Kiritish",
  refuse: "Rad etish",
  letAllIn: (n) => `Hammasini kiritish (${n})`,
  inRoomTitle: (n) => `Xonada (${n})`,
  nobodyLetIn: "Hali hech kim kiritilmagan.",
  nobodyYet: "Hali hech kim yo'q.",
  attemptState: (state) => {
    if (!state) return "o'tqazilmagan";
    if (ATTEMPT_STATE[state]) return ATTEMPT_STATE[state];
    if (state.startsWith("TERMINATED:")) return `To'xtatildi: ${state.slice("TERMINATED:".length)}`;
    return state.replace(/_/g, " ");
  },
};

export default function OpsMockSessionsPage() {
  return <MockSessionsConsole words={WORDS} />;
}

/**
 * The invigilated-sitting console is one component with two audiences. The teacher portal passes no words and
 * must read exactly as it always has, in English; the admin console (`/ops`, Uzbek only) passes its own, dates
 * included.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  create: vi.fn(),
  rotateCode: vi.fn(),
  remove: vi.fn(),
  participants: vi.fn(),
  decide: vi.fn(),
  start: vi.fn(),
  end: vi.fn(),
  cancel: vi.fn(),
}));
const listMocks = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ role: "teacher" }));
const push = vi.hoisted(() => vi.fn());

vi.mock("@/features/mockSessions/api", () => ({ mockSessionsApi: api }));
vi.mock("@/features/mocksAdmin/api", () => ({ mocksAdminApi: { listMocks } }));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ me: { role: session.role } }) }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => ({ push }) }));

const { default: TeacherPage } = await import("@/app/(teacher)/teacher/mock-sessions/page");
const { default: OpsPage } = await import("@/app/(ops)/ops/mock-sessions/page");

const SITTING = {
  id: 4,
  mock: 2,
  mock_title: "Full Mock 3",
  title: "",
  session_date: "2026-12-05",
  status: "STARTED",
  access_code: "482913",
  access_code_set_at: null,
  classroom: null,
  started_at: null,
  ended_at: null,
  created_at: "2026-12-01T10:00:00+05:00",
  created_by: 1,
  created_by_details: {},
  counts: { pending: 1, approved: 2, rejected: 0, seated: 2 },
  accepts_requests: true,
};
const PEOPLE = [
  { id: 1, status: "PENDING", requested_at: "", decided_at: null, student: 11, student_details: { name: "Aziza K" }, attempt: null, attempt_state: "" },
  { id: 2, status: "APPROVED", requested_at: "", decided_at: null, student: 12, student_details: { name: "Nodir T" }, attempt: 7, attempt_state: "MATH_M1_ACTIVE" },
  { id: 3, status: "APPROVED", requested_at: "", decided_at: null, student: 13, student_details: { name: "Kamola R" }, attempt: null, attempt_state: "" },
];

let host: HTMLElement;
let root: Root;

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}
async function render(Page: () => React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <Page />
      </QueryClientProvider>,
    );
  });
  await settle();
}
async function openSitting() {
  const row = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("482913"))!;
  await act(async () => row.click());
  await settle();
}
const text = () => host.textContent ?? "";

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  for (const f of [...Object.values(api), listMocks, push]) f.mockReset();
  api.list.mockResolvedValue([SITTING]);
  api.get.mockResolvedValue({ ...SITTING, status: "ENDED" });
  api.participants.mockResolvedValue(PEOPLE);
  listMocks.mockResolvedValue([{ id: 2, title: "Full Mock 3", is_published: true }]);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the teacher portal", () => {
  it("keeps the console's English, raw date and status code as they were", async () => {
    session.role = "teacher";
    await render(TeacherPage);
    expect(host.querySelector("h1")!.textContent).toBe("Mock sittings");
    expect(text()).toContain(
      "An invigilated full mock: students enter the code, you let them in, and the paper opens for everyone at once. Fullscreen is enforced and leaving the screen is policed.",
    );
    expect(text()).not.toContain("New sitting");
    expect(text()).toContain("STARTED");
    expect(text()).toContain("2026-12-05 · Full Mock 3 · 1 waiting · 2 approved · 2 sitting");

    await openSitting();
    expect(text()).toContain("All sittings");
    expect(text()).toContain("Full Mock 3 · 2026-12-05");
    expect(text()).toContain("ENDED");
    expect(text()).toContain("Code");
    expect(text()).toContain("Waiting to be let in (1)");
    expect(text()).toContain("Let in");
    expect(text()).toContain("Refuse");
    expect(text()).toContain("Let all 1 in");
    expect(text()).toContain("In the room (2)");
    expect(text()).toContain("MATH M1 ACTIVE");
    expect(text()).toContain("not seated");
  });
});

describe("the admin console", () => {
  it("speaks Uzbek, with the date and statuses in the desk's words", async () => {
    session.role = "admin";
    await render(OpsPage);
    expect(host.querySelector("h1")!.textContent).toBe("Mock imtihonlar");
    expect(text()).toContain("Yangi mock imtihon");
    expect(text()).toContain("Nashr qilingan mockni tanlang…");
    expect(text()).toContain("Nomi (ixtiyoriy)");
    expect(text()).toContain("Yaratish va kod olish");
    expect(text()).toContain("Kod faqat o'sha sanada ishlaydi");
    expect(text()).toContain("Boshlangan");
    expect(text()).toContain("5-dekabr, 2026 · Full Mock 3 · 1 ta kutmoqda · 2 ta kiritilgan · 2 ta topshirmoqda");
    expect(text()).not.toContain("STARTED");

    await openSitting();
    expect(text()).toContain("Barcha mock imtihonlar");
    expect(text()).toContain("Full Mock 3 · 5-dekabr, 2026");
    expect(text()).toContain("Tugagan");
    expect(text()).toContain("Kirishni kutayotganlar (1)");
    expect(text()).toContain("Kiritish");
    expect(text()).toContain("Rad etish");
    expect(text()).toContain("Hammasini kiritish (1)");
    expect(text()).toContain("Xonada (2)");
    expect(text()).toContain("Math, 1-modul");
    expect(text()).toContain("o'tqazilmagan");
    expect(text()).not.toContain("Waiting to be let in");
  });

  it("says a new sitting's code in Uzbek", async () => {
    session.role = "admin";
    api.create.mockResolvedValue({ ...SITTING, id: 9, access_code: "551177" });
    await render(OpsPage);
    const select = host.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "2");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const create = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("Yaratish va kod olish"))!;
    await act(async () => create.click());
    await settle();
    expect(push).toHaveBeenCalledWith({ message: "Mock imtihon yaratildi. Kod: 551177", tone: "success" });
  });
});

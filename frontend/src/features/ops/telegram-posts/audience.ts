import type { BadgeVariant } from "@/components/ui";
import { UZ_WEEKDAYS_SHORT, uzDate } from "@/features/console/ui";
import { SCHOOL_TIME_ZONE } from "@/lib/schoolTime";
import type { Audience, GroupPost, PostState, TelegramGroup } from "./telegramPostsApi";

export const SUBJECTS = [
  { value: "MATH", label: "Math" },
  { value: "ENGLISH", label: "English" },
] as const;

export const LEVELS = [
  { value: "foundation", label: "Foundation" },
  { value: "junior", label: "Junior" },
  { value: "middle", label: "Middle" },
  { value: "senior", label: "Senior" },
] as const;

/** `date.weekday()` order: 0 = Monday — "Du" … "Ya", as lc-up heads its week. */
export const WEEKDAYS = UZ_WEEKDAYS_SHORT;

/** A moment as the bot keeps it, by the school's clock: "9-noyabr, 2026, 16:00". */
export function tashkentDateTime(iso: string): string {
  const date = uzDate(iso);
  if (!date) return "";
  const time = new Date(iso).toLocaleTimeString("en-GB", { timeZone: SCHOOL_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  return `${date}, ${time}`;
}

/**
 * The distinct chats an audience reaches — the server's rule (telegram_posts/audience.py),
 * repeated only so a confirm can name the number before anything is sent.
 */
export function targetChats(groups: TelegramGroup[], audience: Audience): string[] {
  const ids = audience.classroom_ids ?? [];
  const chosen = ids.length
    ? groups.filter((g) => ids.includes(g.id))
    : groups.filter(
        (g) =>
          (audience.subjects.length === 0 || audience.subjects.includes(g.subject)) &&
          (audience.levels.length === 0 || audience.levels.includes(g.level)),
      );
  return Array.from(new Set(chosen.map((g) => g.chat_id).filter(Boolean)));
}

export const STATE_BADGE: Record<PostState, { variant: BadgeVariant; label: string }> = {
  scheduled: { variant: "info", label: "Rejalashtirilgan" },
  sending: { variant: "warning", label: "Yuborilmoqda" },
  sent: { variant: "success", label: "Yuborildi" },
  failed: { variant: "danger", label: "Ba'zilari yuborilmadi" },
  missed: { variant: "warning", label: "O'tkazib yuborildi" },
  paused: { variant: "neutral", label: "To'xtatilgan" },
  deleted: { variant: "neutral", label: "O'chirilgan" },
  done: { variant: "neutral", label: "Yuboriladigan narsa yo'q" },
  event_cancelled: { variant: "neutral", label: "Tadbir bekor qilingan" },
};

export function kindLabel(post: Pick<GroupPost, "kind" | "when">): string {
  if (post.kind === "EVENT_ANNOUNCE") return "Tadbir e'loni";
  if (post.kind === "EVENT_REMINDER") return "Tadbir eslatmasi";
  if (post.when === "WEEKLY") return "Har hafta";
  return post.when === "ONCE" ? "Bir marta" : "Hozir";
}

export function scheduleLabel(post: Pick<GroupPost, "when" | "weekdays" | "time_of_day" | "send_at">): string {
  if (post.when === "WEEKLY") {
    const days = post.weekdays.map((d) => WEEKDAYS[d]).join(", ");
    return `Har hafta: ${days}, ${(post.time_of_day ?? "").slice(0, 5)}`;
  }
  if (post.when === "EVENT") return "Bir kun oldin kechqurun, 18:00";
  return post.send_at ? tashkentDateTime(post.send_at) : "";
}

/** The message as plain text: tags dropped, the entities the server's `esc` writes decoded. */
export function plainText(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function firstLine(markup: string): string {
  const line = plainText(markup).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

export function sentLabel(post: Pick<GroupPost, "last_run">): string {
  const run = post.last_run;
  if (!run) return "";
  const parts = [`Yuborildi ${run.sent}/${run.total}`];
  if (run.failed) parts.push(`${run.failed} ta yuborilmadi`);
  if (run.missed) parts.push(`${run.missed} ta o'tkazib yuborildi`);
  return parts.join(" · ");
}

/** The picker's state: an audience plus which half of it is in use. */
export interface AudienceDraft extends Audience {
  mode: "filter" | "groups";
}

export function draftFrom(saved: Partial<Audience> | undefined): AudienceDraft {
  const ids = saved?.classroom_ids ?? [];
  return { mode: ids.length ? "groups" : "filter", subjects: saved?.subjects ?? [], levels: saved?.levels ?? [], classroom_ids: ids };
}

export function draftChats(groups: TelegramGroup[], draft: AudienceDraft): string[] {
  if (draft.mode === "groups") {
    return (draft.classroom_ids ?? []).length ? targetChats(groups, draft) : [];
  }
  return targetChats(groups, { subjects: draft.subjects, levels: draft.levels });
}

export function draftToFields(draft: AudienceDraft): Required<Audience> {
  return draft.mode === "groups"
    ? { subjects: [], levels: [], classroom_ids: draft.classroom_ids ?? [] }
    : { subjects: draft.subjects, levels: draft.levels, classroom_ids: [] };
}

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/Icon";
import {
  Badge,
  ChipCount,
  ConfirmDialog,
  EmptyRow,
  EmptyState,
  Field,
  TextArea,
  Menu,
  Pagination,
  StatTile,
  buttonClass,
  chipClass,
  signedAmount,
  uzCount,
  type MenuItem,
} from "@/features/console/ui";
import { formatPhone } from "@/features/ops/people/format";
import { NEW_CAMPAIGN_PATH } from "@/features/ops/sms/smsTabs";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import type { Debtor, DebtorGroup } from "./financeApi";
import { useDebtors, useSetDebtorNote, useSetExempt } from "./financeHooks";
import { FormDialog } from "./salaries/moliyaKit";
import { BOX, CONTROL, GroupTag, LIST_TABLE, LoadError, Loading, SOM, TD, TD_R, TH, TH_R, TR, day, som } from "./FinancePanels";

/**
 * Finance › Debtors (lc-up structure canvas, Debtors and PhoneDebtors boards, owner 22 Nov 2026): every lc-up
 * student who owes, one row per STUDENT (never per family), the biggest debt first — students in no group too.
 *
 * What the board draws and we keep: who, their phone and a parent's (the parent's only for `view_people`), the
 * group as a course tag, the balance as a signed number, lc-up's IZOH (a note on the ledger account, part 3), the last
 * payment, the freeze. What the board draws and we do not keep — a call's outcome, a promised date, tags, a lesson day, a payment day, a room, the day a debt
 * began — is left out rather than made up. The list arrives whole, so it is filtered and paged in the browser.
 */

type Status = "" | "in_group" | "no_group" | "frozen" | "exempt" | "no_account";

const STATUS_LABEL: Record<Exclude<Status, "">, string> = {
  in_group: "Guruhda",
  no_group: "Guruhsiz",
  frozen: "Qarz uchun muzlatilgan",
  exempt: "Muzlatishdan ozod",
  no_account: "Akkaunti yo'q",
};

/** The chips over the table: every status a debtor can be in, each with how many are. */
const CHIPS: Exclude<Status, "">[] = ["no_group", "frozen", "exempt", "no_account"];

const PAGE_SIZES = [50, 100, 150] as const;

type Filters = { name: string; phone: string; group: string; teacher: string; status: Status };
const NO_FILTERS: Filters = { name: "", phone: "", group: "", teacher: "", status: "" };

const digits = (s: string) => s.replace(/\D/g, "");

function hasStatus(d: Debtor, status: Status): boolean {
  switch (status) {
    case "":
      return true;
    case "in_group":
      return d.in_group;
    case "no_group":
      return !d.in_group;
    case "frozen":
      return d.frozen;
    case "exempt":
      return d.exempt;
    case "no_account":
      return !d.user;
  }
}

/** Whether a debtor passes the filters; `skipStatus` is how a status chip counts its choice against the rest. */
export function passes(d: Debtor, f: Filters, skipStatus = false): boolean {
  if (!skipStatus && !hasStatus(d, f.status)) return false;
  if (f.group && !d.groups.includes(f.group)) return false;
  if (f.teacher && !d.teachers.includes(f.teacher)) return false;
  const name = f.name.trim().toLowerCase();
  if (name) {
    const haystack = [d.name, d.user?.name ?? "", d.user?.username ?? ""].join(" ").toLowerCase();
    if (!haystack.includes(name)) return false;
  }
  const phone = digits(f.phone);
  if (phone && !digits(`${d.phone ?? ""} ${d.parent_phone ?? ""}`).includes(phone)) return false;
  return true;
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** The groups as the table shows them: the server's rows when it sends them, else the names alone. */
function groupsOf(d: Debtor): DebtorGroup[] {
  return d.group_rows?.length ? d.group_rows : d.groups.map((name) => ({ name, level: "", classroom_id: null }));
}

function personHref(d: Debtor): string | null {
  return d.user ? `/ops/${d.user.section || "students"}/${d.user.id}` : null;
}

/** The number to call: the student's own, else a parent's. */
function callNumber(d: Debtor): string {
  return (d.phone || d.parent_phone || "").trim();
}

/** "Ro'yxatga SMS yuborish": the composer's Debtors audience — every student who owes — reviewed there before anything goes. */
export function SmsDebtorsLink() {
  const can = useCan();
  // The composer is `send_sms`'s; offering it to someone the server would refuse helps nobody.
  if (!can(P.sendSms)) return null;
  return (
    <Link
      href={`${NEW_CAMPAIGN_PATH}?audience=debtors`}
      title="Barcha qarzdor talabalar. Yuborishdan oldin kimga borishi, matni va narxi ko'rsatiladi."
      className={buttonClass({ variant: "secondary", size: "sm" })}
    >
      <Icon name="msg" size="sm" />
      Ro&apos;yxatga SMS yuborish
    </Link>
  );
}

function StatusBadges({ d, dash = true }: { d: Debtor; dash?: boolean }) {
  const badges = [
    d.frozen ? (
      <Badge key="frozen" tone="frozen" icon="snow">
        Muzlatilgan
      </Badge>
    ) : null,
    d.exempt ? (
      <Badge key="exempt" tone="info">
        Ozod
      </Badge>
    ) : null,
    d.user ? null : (
      <Badge key="account" tone="line">
        Akkaunti yo&apos;q
      </Badge>
    ),
  ].filter(Boolean);
  if (!badges.length) return dash ? <span className="text-ms-fg-3">—</span> : null;
  return <span className="inline-flex flex-wrap gap-1">{badges}</span>;
}

function Groups({ d }: { d: Debtor }) {
  const rows = groupsOf(d);
  if (!rows.length) return <Badge tone="line">Guruhsiz</Badge>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {rows.map((g) =>
        g.classroom_id ? (
          <Link key={g.name} href={`/ops/classrooms/${g.classroom_id}`} prefetch={false} className="rounded-ms-badge focus-visible:outline-2 focus-visible:outline-ms-ring">
            <GroupTag name={g.name} level={g.level} width="max-w-[10.5rem]!" />
          </Link>
        ) : (
          <GroupTag key={g.name} name={g.name} level={g.level} width="max-w-[10.5rem]!" />
        ),
      )}
    </span>
  );
}

/** A row's key: lc-up's link, else (someone lc-up never knew) their account. */
function debtorKey(d: Debtor): string {
  return d.link_id != null ? `l${d.link_id}` : `u${d.user?.id ?? d.name}`;
}

/** What a row's ⋮ offers: the student's page, an SMS to them, the freeze exemption — each only to who may. */
function rowMenu(d: Debtor, can: (...codes: string[]) => boolean, onExempt: () => void, onUnexempt: () => void): MenuItem[] {
  const items: MenuItem[] = [];
  const href = personHref(d);
  if (href) items.push({ label: "Talaba sahifasini ochish", icon: "users", href });
  if (d.user && can(P.sendSms)) items.push({ label: "SMS yuborish…", icon: "msg", href: `${NEW_CAMPAIGN_PATH}?student=${d.user.id}` });
  if (can(P.debtFreeze) && d.link_id != null) {
    if (items.length) items.push("separator");
    items.push(
      d.exempt
        ? { label: "Ozodlikni bekor qilish", icon: "snow", onSelect: onUnexempt }
        : { label: "Muzlatishdan ozod qilish", icon: "snow", onSelect: onExempt },
    );
  }
  return items;
}

const NOTE_MAX = 500;

/**
 * lc-up's IZOH: the note as written; a click opens it to edit (`manage_expenses`, and only for a student with a ledger
 * account — the note lives there). Without either, the note is just shown.
 */
function NoteCell({ d, canEdit, onEdit }: { d: Debtor; canEdit: boolean; onEdit: () => void }) {
  const note = (d.note ?? "").trim();
  if (!canEdit || d.account_id == null) {
    return note ? (
      <span title={note} className="line-clamp-2 min-w-[8rem] max-w-[16rem] whitespace-normal">
        {note}
      </span>
    ) : (
      <span className="text-ms-fg-3">—</span>
    );
  }
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={note ? `Izohni tahrirlash: ${d.name}` : `Izoh yozish: ${d.name}`}
      title={note || undefined}
      className="line-clamp-2 min-w-[8rem] max-w-[16rem] whitespace-normal rounded-[4px] text-left hover:text-ms-primary-text focus-visible:outline-2 focus-visible:outline-ms-ring"
    >
      {note || <span className="text-ms-fg-3">Izoh yozish…</span>}
    </button>
  );
}

function NoteDialog({ d, onClose }: { d: Debtor; onClose: () => void }) {
  const save = useSetDebtorNote();
  const [note, setNote] = useState(d.note ?? "");
  const changed = note.trim() !== (d.note ?? "").trim();
  return (
    <FormDialog
      open
      title={`Izoh: ${d.name}`}
      onClose={onClose}
      width={460}
      canSubmit={changed}
      busy={save.isPending}
      error={save.error}
      submitLabel="Saqlash"
      onSubmit={() => {
        if (d.account_id != null) save.mutate({ accountId: d.account_id, note: note.trim() }, { onSuccess: onClose });
      }}
    >
      <Field label="Izoh" help="Bo'sh qoldirilsa izoh o'chadi." counter={`${note.length} / ${NOTE_MAX}`}>
        <TextArea data-autofocus rows={3} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** The call button; `compact` (the table's row) is the phone icon alone, its words on hover and for a screen reader. */
function CallLink({ d, wide = false, compact = false }: { d: Debtor; wide?: boolean; compact?: boolean }) {
  const number = callNumber(d);
  if (!number) return null;
  return (
    <a
      href={`tel:${digits(number) ? `+${digits(number)}` : number}`}
      aria-label={`Qo'ng'iroq qilish: ${d.name}`}
      title={compact ? "Qo'ng'iroq qilish" : undefined}
      className={buttonClass({ variant: "secondary", size: "sm", square: compact, className: wide ? "min-w-[84px]" : undefined })}
    >
      <Icon name="phone" size="sm" />
      {compact ? null : <>Qo&apos;ng&apos;iroq</>}
    </a>
  );
}

export function DebtorsPanel() {
  const q = useDebtors();
  const can = useCan();
  const setExempt = useSetExempt();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(150);
  const [exempting, setExempting] = useState<Debtor | null>(null);
  const [noting, setNoting] = useState<Debtor | null>(null);
  const canNote = can(P.manageExpenses);

  const all = useMemo(() => [...(q.data ?? [])].sort((a, b) => b.debt - a.debt), [q.data]);
  const groups = useMemo(() => uniqueSorted(all.flatMap((d) => d.groups)), [all]);
  const teachers = useMemo(() => uniqueSorted(all.flatMap((d) => d.teachers)), [all]);
  const rows = useMemo(() => all.filter((d) => passes(d, filters)), [all, filters]);
  const beforeStatus = useMemo(() => all.filter((d) => passes(d, filters, true)), [all, filters]);

  const set = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <LoadError what="Xatolik yuz berdi: qarzdorlar ro'yxati yuklanmadi." error={q.error} onRetry={() => void q.refetch()} />;
  if (!all.length) {
    return (
      <div className={BOX}>
        <EmptyState
          icon="ok"
          title="Qarzdorlar yo'q"
          detail="Barcha talabalarning lc-up balansi noldan kam emas. Balansi noldan tushgan talaba shu yerda ko'rinadi."
        />
      </div>
    );
  }

  const owed = all.reduce((sum, d) => sum + d.debt, 0);
  const noGroup = all.filter((d) => !d.in_group).length;
  const frozen = all.filter((d) => d.frozen).length;
  const exempt = all.filter((d) => d.exempt).length;
  const shownTotal = rows.reduce((sum, d) => sum + d.debt, 0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const at = Math.min(page, pages);
  const shown = rows.slice((at - 1) * pageSize, at * pageSize);
  const anyFilter = Object.values(filters).some(Boolean);

  const unexempt = (d: Debtor) => {
    if (d.link_id != null) setExempt.mutate({ linkId: d.link_id, exempt: false });
  };

  return (
    <div className="flex flex-col gap-7">
      {/* A phone says it in one line (PhoneDebtors board); the tiles need the width. */}
      <p className="text-[15px] font-semibold tabular-nums text-ms-fg md:hidden">
        {uzCount(all.length, "talaba")} · {som(owed)}
      </p>
      <section aria-label="Qarz qisqacha" className="hidden grid-cols-2 gap-3 md:grid lg:grid-cols-3">
        <StatTile
          label="Qarzdor talabalar"
          value={all.length}
          tone="critical"
          sub={noGroup ? `${noGroup} tasi guruhsiz` : "hammasi guruhda"}
        />
        <StatTile label="Jami qarz" value={signedAmount(owed)} unit={SOM} delay={30} />
        <StatTile
          label="Qarz uchun muzlatilgan"
          value={frozen}
          tone={frozen ? "frozen" : undefined}
          sub={exempt ? `${exempt} tasi muzlatishdan ozod` : undefined}
          delay={60}
        />
      </section>

      <div className="flex flex-col gap-3">
        <form
          role="search"
          aria-label="Qarzdorlarni filtrlash"
          onSubmit={(e) => e.preventDefault()}
          className={cn(BOX, "hidden gap-2 p-4 md:grid md:grid-cols-3 xl:grid-cols-6")}
        >
          <input
            type="search"
            aria-label="Ism"
            placeholder="Ism"
            value={filters.name}
            onChange={(e) => set({ name: e.target.value })}
            className={CONTROL}
          />
          <input
            type="search"
            inputMode="tel"
            aria-label="Telefon"
            placeholder="Telefon"
            value={filters.phone}
            onChange={(e) => set({ phone: e.target.value })}
            className={CONTROL}
          />
          <select aria-label="Guruh" value={filters.group} onChange={(e) => set({ group: e.target.value })} className={CONTROL}>
            <option value="">Barcha guruhlar</option>
            {groups.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <select aria-label="O'qituvchi" value={filters.teacher} onChange={(e) => set({ teacher: e.target.value })} className={CONTROL}>
            <option value="">Barcha o&apos;qituvchilar</option>
            {teachers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <select aria-label="Holat" value={filters.status} onChange={(e) => set({ status: e.target.value as Status })} className={CONTROL}>
            <option value="">Barcha holatlar</option>
            {(Object.keys(STATUS_LABEL) as Exclude<Status, "">[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <button type="button" disabled={!anyFilter} onClick={() => set(NO_FILTERS)} className={buttonClass({ variant: "ghost", size: "sm", className: "h-9" })}>
            Tozalash
          </button>
        </form>

        {/* On a phone the search alone; the other filters are the chips (PhoneDebtors board). */}
        <input
          type="search"
          aria-label="Qarzdorlarni ism bo'yicha qidirish"
          placeholder="Ism bo'yicha qidirish"
          value={filters.name}
          onChange={(e) => set({ name: e.target.value })}
          className={cn(CONTROL, "h-10 w-full md:hidden")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Holat" className="flex min-w-0 gap-2 overflow-x-auto [scrollbar-width:none]">
            <button type="button" aria-pressed={filters.status === ""} onClick={() => set({ status: "" })} className={chipClass(filters.status === "")}>
              Barchasi <ChipCount n={beforeStatus.length} on={filters.status === ""} />
            </button>
            {CHIPS.map((s) => {
              const n = beforeStatus.filter((d) => hasStatus(d, s)).length;
              const on = filters.status === s;
              return (
                <button key={s} type="button" aria-pressed={on} onClick={() => set({ status: on ? "" : s })} className={chipClass(on, n === 0)}>
                  {STATUS_LABEL[s]} <ChipCount n={n} on={on} />
                </button>
              );
            })}
          </div>
          <p className="ml-auto text-[14px] font-semibold tabular-nums text-ms-fg" aria-live="polite">
            Jami: {som(shownTotal)} · {uzCount(rows.length, "talaba")}
          </p>
        </div>
      </div>

      <>
          {/* Phone (PhoneDebtors board): a card per student; the table needs the width. */}
          {rows.length === 0 ? <p className="py-6 text-center text-[14px] text-ms-critical md:hidden">Ma&apos;lumot topilmadi</p> : null}
          <ul aria-label="Qarzdor talabalar" className="flex flex-col gap-2 md:hidden">
            {shown.map((d) => (
              <DebtorCard key={debtorKey(d)} d={d} menu={rowMenu(d, can, () => setExempting(d), () => unexempt(d))} busy={setExempt.isPending} />
            ))}
          </ul>

          <div className={cn(BOX, "hidden md:block")}>
            <div className="overflow-x-auto">
              {/* lc-up's strips; fits 1440 px (owner 2026-12-02): the teachers and the status wrap, the call is an icon. */}
              <table className={cn(LIST_TABLE, "min-w-[1000px]")}>
                <caption className="sr-only">Qarzdor talabalar, eng katta qarz birinchi</caption>
                <thead>
                  <tr>
                    <th scope="col" className={cn(TH_R, "w-0")}>T/R</th>
                    <th scope="col" className={TH}>Talaba</th>
                    <th scope="col" className={TH}>Telefon</th>
                    <th scope="col" className={TH}>Guruh</th>
                    <th scope="col" className={TH}>O&apos;qituvchi</th>
                    <th scope="col" className={TH_R}>Balans</th>
                    <th scope="col" className={TH}>Izoh</th>
                    <th scope="col" className={TH}>Oxirgi to&apos;lov</th>
                    <th scope="col" className={TH}>Holat</th>
                    <th scope="col" className={cn(TH, "w-0")}>
                      <span className="sr-only">Amallar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <EmptyRow
                      colSpan={10}
                      detail="Ko'proq talabani ko'rish uchun filtrni tozalang."
                      action={
                        <button type="button" onClick={() => set(NO_FILTERS)} className={buttonClass({ variant: "secondary", size: "sm" })}>
                          Tozalash
                        </button>
                      }
                    />
                  ) : null}
                  {shown.map((d, i) => {
                    const href = personHref(d);
                    const menu = rowMenu(d, can, () => setExempting(d), () => unexempt(d));
                    return (
                      <tr key={debtorKey(d)} className={TR}>
                        <td className={cn(TD_R, "text-ms-fg-3")}>{(at - 1) * pageSize + i + 1}</td>
                        <td className={TD}>
                          {href ? (
                            <Link href={href} prefetch={false} data-name-link className="font-semibold text-ms-fg hover:text-ms-primary-text hover:underline">
                              {d.name}
                            </Link>
                          ) : (
                            <span className="font-semibold">{d.name}</span>
                          )}
                          {d.parent_phone ? <div className="text-[13px] tabular-nums text-ms-fg-3">Ota-ona {formatPhone(d.parent_phone)}</div> : null}
                        </td>
                        <td className={cn(TD, "tabular-nums")}>{d.phone ? formatPhone(d.phone) : <span className="text-ms-fg-3">—</span>}</td>
                        <td className={TD}>
                          <Groups d={d} />
                        </td>
                        <td className={cn(TD, "text-ms-fg-2")}>
                          {d.teachers.length ? (
                            <span title={d.teachers.join(", ")} className="line-clamp-2 min-w-[7rem] max-w-[11rem] whitespace-normal">
                              {d.teachers.join(", ")}
                            </span>
                          ) : (
                            <span className="text-ms-fg-3">—</span>
                          )}
                        </td>
                        <td className={cn(TD_R, "font-semibold text-ms-critical-fg")} data-verdict="critical">
                          {som(-d.debt)}
                        </td>
                        <td className={cn(TD, "text-ms-fg-2")}>
                          <NoteCell d={d} canEdit={canNote} onEdit={() => setNoting(d)} />
                        </td>
                        <td className={cn(TD, "tabular-nums")}>{day(d.last_payment_on)}</td>
                        <td className={cn(TD, "whitespace-normal")}>
                          <StatusBadges d={d} />
                        </td>
                        <td className={TD}>
                          <span className="flex items-center justify-end gap-1">
                            <CallLink d={d} compact />
                            {menu.length ? <Menu label={`Amallar: ${d.name}`} items={menu} disabled={setExempt.isPending} /> : null}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={at}
              pages={pages}
              count={rows.length}
              pageSize={pageSize}
              pageSizes={PAGE_SIZES}
              noun={{ singular: "talaba · eng katta qarz birinchi", plural: "talabalar · eng katta qarz birinchi" }}
              hrefFor={(p) => `?page=${p}`}
              onPage={setPage}
              onPageSize={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>

          {/* The phone list pages too, by the same numbers. */}
          {pages > 1 ? (
            <div className="flex items-center justify-between gap-2 md:hidden">
              <button type="button" disabled={at <= 1} onClick={() => setPage(at - 1)} className={buttonClass({ variant: "secondary", size: "sm" })}>
                Oldingi
              </button>
              <span className="text-[14px] tabular-nums text-ms-fg-2">
                {at} / {pages}
              </span>
              <button type="button" disabled={at >= pages} onClick={() => setPage(at + 1)} className={buttonClass({ variant: "secondary", size: "sm" })}>
                Keyingi
              </button>
            </div>
          ) : null}
      </>

      {setExempt.error && !exempting ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-ms-ctl border border-ms-critical-line bg-ms-critical-soft px-4 py-3 text-[14px]">
          <Icon name="alert" className="shrink-0 text-ms-critical-fg" />
          <span className="min-w-0 flex-1">
            <span className="font-semibold text-ms-critical-fg">Ozodlik o&apos;zgarmadi.</span>{" "}
            <span className="text-ms-fg-2">{formatApiErrorForToast(setExempt.error)}</span>
          </span>
          <button type="button" onClick={() => setExempt.reset()} className={buttonClass({ variant: "ghost", size: "sm" })}>
            Yopish
          </button>
        </div>
      ) : null}

      {noting ? <NoteDialog d={noting} onClose={() => setNoting(null)} /> : null}

      <ConfirmDialog
        open={exempting !== null}
        onClose={() => {
          setExempting(null);
          // The dialog said what went wrong; it is not said again under the list.
          setExempt.reset();
        }}
        title={exempting ? `${exempting.name} qarz uchun muzlatishdan ozod qilinsinmi?` : "Qarz uchun muzlatishdan ozod qilinsinmi?"}
        icon="snow"
        tone="frozen"
        confirmLabel="Ha, ozod qilish"
        onConfirm={async () => {
          if (!exempting || exempting.link_id == null) return;
          try {
            await setExempt.mutateAsync({ linkId: exempting.link_id, exempt: true });
          } catch (e) {
            throw new Error(formatApiErrorForToast(e));
          }
        }}
      >
        <p>
          Ozodlik turganda to&apos;lanmagan oy uchun akkaunti muzlatilmaydi — masalan, grant asosida o&apos;qiydigan
          talaba.{exempting?.frozen ? " Hozir muzlatilgan — darhol muzdan chiqariladi." : ""} Qarzning o&apos;zi lc-up&apos;da qoladi.
        </p>
      </ConfirmDialog>
    </div>
  );
}

/** One debtor on a phone (PhoneDebtors board): who and the group, the balance, Call and the row's ⋮. */
function DebtorCard({ d, menu, busy }: { d: Debtor; menu: MenuItem[]; busy: boolean }) {
  const href = personHref(d);
  const group = groupsOf(d);
  return (
    <li className={cn(BOX, "flex flex-col gap-2 px-3.5 py-3")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {href ? (
            <Link href={href} prefetch={false} className="block truncate font-semibold text-ms-fg hover:underline">
              {d.name}
            </Link>
          ) : (
            <span className="block truncate font-semibold">{d.name}</span>
          )}
          <span className="block truncate text-[13px] text-ms-fg-3">
            {group.length ? group.map((g) => g.name).join(", ") : "Guruhsiz"}
          </span>
          {d.note ? <span className="mt-0.5 block line-clamp-2 text-[13px] text-ms-fg-2">{d.note}</span> : null}
        </div>
        <div className="shrink-0 text-right">
          <span className="block text-[16px] font-bold tabular-nums text-ms-critical-fg">{signedAmount(-d.debt)}</span>
          <span className="block text-[12px] text-ms-fg-3">{SOM}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadges d={d} dash={false} />
        <span className="flex-1" />
        <CallLink d={d} wide />
        {menu.length ? <Menu label={`Amallar: ${d.name}`} items={menu} disabled={busy} /> : null}
      </div>
    </li>
  );
}

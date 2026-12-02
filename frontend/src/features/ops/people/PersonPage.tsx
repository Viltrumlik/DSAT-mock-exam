"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { recordRecent } from "@/features/console/recent";
import { useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/ui/Icon";
import api from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { useMe } from "@/hooks/useMe";
import { P, holds, isOwner, isStaffRole, mayChangeAccount, rolesYouMayGive } from "@/features/ops/permissions";
import { StaffAccessCard } from "@/features/ops/staff/StaffAccessCard";
import { peopleKeys, type PeopleSection } from "@/features/ops/changelist/peopleApi";
import { listHrefFrom } from "@/features/ops/changelist/backLink";
import { formatDate, formatLastSeen } from "@/features/ops/users/peopleColumns";
import { ConfirmBulkModal, type BulkResult } from "@/features/ops/users/ConfirmBulkModal";
import { ConfirmDialog } from "./ConfirmDialog";
import { LINK_CLASS } from "./Fieldset";
import { formatPhone, LIST_LABEL } from "./format";
import { isNotFound, personActions, personKeys, usePerson, type PersonCore } from "./personApi";
import { ParentCard } from "./ParentCard";
import { PersonForm } from "./PersonForm";
import { PersonHeader } from "./PersonHeader";
import { activeTab, panelId, TabBar, tabHref, tabId, tabsFor, type TabKey } from "./PersonTabs";
import { StudentProfile } from "./StudentProfile";
import { SummaryCard } from "./SummaryCard";
import { GroupsSection } from "./sections/GroupsSection";
import { LcupSection } from "./sections/LcupSection";
import { StaffClassesSection } from "./sections/StaffClassesSection";
import { AttendanceSection } from "./sections/AttendanceSection";
import { ResultsSection } from "./sections/ResultsSection";
import { SecuritySection } from "./sections/SecuritySection";
import { HistorySection } from "./sections/HistorySection";
import { SmsSection } from "./sections/SmsSection";

/**
 * One person's page. Close to Django admin's change form, made to be read: a header with their
 * photo, how to reach them and the account's state in colour, the figures that matter at a glance,
 * then tabs — the Overview (the form beside a Summary) and one subject per tab. A tab's part is
 * fetched when the tab opens. Back returns to the list it was opened from (`?_changelist_filters=`).
 */

type Dialog = "delete" | "revoke" | "otp" | null;

/** The other accounts with this name: the duplicates the owner keeps untangling, said before anything else. */
function SameNameNotice({ person }: { person: PersonCore }) {
  const n = person.duplicates.length;
  if (n === 0) return null;
  return (
    <div
      data-testid="same-name"
      className="flex gap-3 rounded-ms-ctl border border-ms-attention-line bg-ms-attention-soft px-4 py-3.5 text-[14px] text-ms-attention-fg"
    >
      <Icon name="warn" size="sm" className="mt-0.5 size-4" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">
          Yana {n} ta akkaunt shu ismda — qaysi biri unikini tekshiring
        </p>
        <ul className="space-y-0.5">
          {person.duplicates.map((d) => (
            <li key={d.id} className="min-w-0 truncate">
              <Link href={`/ops/${d.section}/${d.id}`} prefetch={false} className={LINK_CLASS}>
                {d.name || d.username || `Foydalanuvchi ${d.id}`}
              </Link>
              <span>
                {" "}
                · {LIST_LABEL[d.section] ?? d.section}
                {d.groups.length > 0 ? ` · ${d.groups.join(", ")}` : ""} · oxirgi faollik: {formatLastSeen(d.last_seen)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function PersonPage({ section, id }: { section: PeopleSection; id: number }) {
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const { push } = useToast();
  const query = usePerson(id);
  const person = query.data;
  const { me } = useMe();
  const backHref = listHrefFrom(search, `/ops/${section}`);
  // Today's "Recently opened" (this browser only): the person moves to the front.
  useEffect(() => {
    if (person) recordRecent({ kind: "person", id: person.id, name: person.name || person.username || `Foydalanuvchi ${person.id}`, href: `/ops/${section}/${person.id}` });
  }, [person, section]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [otpGiven, setOtpGiven] = useState<{ login: string; code: string; expires_at: string | null } | null>(null);

  // The sync can move a person between sections (a student who left lc-up is public now);
  // their page follows them there.
  useEffect(() => {
    if (person && person.section !== section) router.replace(`/ops/${person.section}/${id}`);
  }, [person, section, id, router]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: personKeys.all });
    void queryClient.invalidateQueries({ queryKey: peopleKeys.all });
    // The dashboard's learner counts move with a freeze, a delete or a seat.
    void queryClient.invalidateQueries({ queryKey: ["users", "population"] });
  };

  if (query.isPending) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6" aria-busy>
        <span className="sr-only">Yuklanmoqda…</span>
        <div className="h-44 animate-ms-shimmer rounded-ms-card bg-ms-surface-2" />
        <div className="h-64 animate-ms-shimmer rounded-ms-card bg-ms-surface-2" />
      </div>
    );
  }
  if (query.isError) {
    const missing = isNotFound(query.error);
    return (
      <div className="mx-auto w-full max-w-6xl space-y-2 p-4 text-sm md:p-6">
        <p className="text-ms-fg-3">
          {missing ? "Bu akkaunt yo'q yoki sizga ruxsat berilmagan." : "Xatolik yuz berdi: akkaunt yuklanmadi."}
        </p>
        <p className="flex gap-3">
          {missing ? null : (
            <button type="button" className={LINK_CLASS} onClick={() => void query.refetch()}>
              Qayta urinish
            </button>
          )}
          <Link href={backHref} className={LINK_CLASS}>
            Orqaga: {LIST_LABEL[section]}
          </Link>
        </p>
      </div>
    );
  }
  if (!person || person.section !== section) return null;

  // What the viewer may do here (features/ops/permissions): change this account, edit the parent, read the money
  // and the SMS. The server refuses the rest; this keeps the page from offering it.
  const mayChange = mayChangeAccount(me, person.role);
  // A staff person's permissions and access are the owner's (`manage_staff`); never the owner's own account.
  const mayManageStaff =
    holds(me, P.manageStaff) && isStaffRole(person.role) && !isOwner(person) && String(me?.id) !== String(person.id);
  const tabs = tabsFor(person).filter(
    (t) => (t.key !== "payments" || holds(me, P.viewMoney)) && (t.key !== "sms" || holds(me, P.sendSms, P.sendDebtSms)),
  );
  const tab = activeTab(search, tabs);
  const openTab = (key: TabKey) =>
    router.replace(tabHref(`/ops/${section}/${id}`, new URLSearchParams(search.toString()), key), { scroll: false });

  const bulk = async (action: "freeze" | "unfreeze" | "delete") => {
    setBusy(true);
    try {
      const r = await api.post("/users/admin/bulk/", { action, ids: [id] });
      const row: BulkResult | undefined = r.data?.results?.[0];
      if (!row?.ok) {
        // The server says why ("cannot delete: this account owns classrooms…").
        push({ tone: "error", message: row?.error ? `Bajarilmadi: ${row.error}` : "Bajarilmadi. Qayta urinib ko'ring." });
        return;
      }
      if (action === "delete") {
        push({ tone: "success", message: "Akkaunt o'chirildi." });
        void queryClient.invalidateQueries({ queryKey: peopleKeys.all });
        void queryClient.invalidateQueries({ queryKey: ["users", "population"] });
        router.push(backHref);
        return;
      }
      push({ tone: "success", message: action === "freeze" ? "Akkaunt muzlatildi." : "Akkaunt muzdan chiqarildi." });
      refresh();
    } catch {
      push({ tone: "error", message: "Bajarilmadi. Qayta urinib ko'ring." });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      const n = await personActions.revokeSessions(id);
      push({ tone: "success", message: `${n} ta qurilmadan chiqarildi.` });
      refresh();
    } catch {
      push({ tone: "error", message: "Qurilmalardan chiqarib bo'lmadi. Qayta urinib ko'ring." });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const giveOneTimePassword = async () => {
    setBusy(true);
    try {
      setOtpGiven(await personActions.oneTimePassword(id));
      refresh();
    } catch (e: unknown) {
      const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      push({ tone: "error", message: typeof detail === "string" ? detail : "Bir martalik parol berib bo'lmadi." });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const lastFour = person.phone.replace(/\D/g, "").slice(-4);
  // A centre student's page is lc-up's shape (StudentProfile board, 22 Nov 2026); public users and staff keep theirs.
  const student = section === "students";

  return (
    <div className={student ? "mx-auto w-full max-w-[1360px] space-y-5 p-4 md:px-7 md:py-6" : "mx-auto w-full max-w-6xl space-y-5 p-4 md:p-6"}>
      <Link
        href={backHref}
        className="inline-flex items-center gap-1 text-sm font-medium text-ms-fg-3 hover:text-ms-fg"
      >
        <Icon name="left" size="sm" className="size-4" />
        {LIST_LABEL[section]}
      </Link>

      {student ? (
        <StudentProfile
          person={person}
          me={me}
          busy={busy}
          mayChange={mayChange}
          roles={rolesYouMayGive(me)}
          notice={<SameNameNotice person={person} />}
          onChanged={refresh}
          onToggleFreeze={() => void bulk(person.is_frozen ? "unfreeze" : "freeze")}
          onOneTimePassword={() => setDialog("otp")}
          onRevoke={() => setDialog("revoke")}
          onDelete={() => setDialog("delete")}
        />
      ) : (
        <>
      <PersonHeader
        person={person}
        busy={busy}
        mayChange={mayChange}
        onToggleFreeze={() => void bulk(person.is_frozen ? "unfreeze" : "freeze")}
        onOneTimePassword={() => setDialog("otp")}
        onRevoke={() => setDialog("revoke")}
        onDelete={() => setDialog("delete")}
      >
        <TabBar tabs={tabs} active={tab} onSelect={openTab} person={person} />
      </PersonHeader>

      {/* Only the open tab is rendered, so only its part is fetched. */}
      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className="min-w-0 space-y-5">
        {tab === "overview" ? (
          <>
            <SameNameNotice person={person} />
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div className="min-w-0 space-y-5">
                <PersonForm key={person.id} person={person} onSaved={refresh} readOnly={!mayChange} roles={rolesYouMayGive(me)} />
                {mayManageStaff ? (
                  <StaffAccessCard
                    key={`staff-${person.id}`}
                    id={person.id}
                    name={person.name || person.username}
                    active={person.is_active !== false}
                    onChanged={refresh}
                  />
                ) : null}
                {person.parent ? (
                  <ParentCard
                    key={`parent-${person.id}`}
                    id={person.id}
                    parent={person.parent}
                    onSaved={refresh}
                    readOnly={!holds(me, P.editPeople)}
                  />
                ) : null}
              </div>
              <SummaryCard person={person} />
            </div>
          </>
        ) : null}
        {tab === "groups" ? <GroupsSection person={person} onChanged={refresh} /> : null}
        {tab === "payments" && person.lcup ? <LcupSection lcup={person.lcup} /> : null}
        {tab === "attendance" ? <AttendanceSection id={id} /> : null}
        {tab === "results" ? <ResultsSection id={id} section={section} target={person.sat.target_score} /> : null}
        {tab === "security" ? (
          <SecuritySection id={id} person={person} onOneTimePassword={mayChange ? () => setDialog("otp") : undefined} />
        ) : null}
        {tab === "sms" ? <SmsSection id={id} /> : null}
        {tab === "history" ? <HistorySection id={id} /> : null}
        {tab === "classes" && person.staff ? <StaffClassesSection staff={person.staff} /> : null}
      </div>
        </>
      )}

      {dialog === "delete" ? (
        <ConfirmBulkModal
          action="delete"
          count={1}
          attemptTotal={person.attempt_count}
          busy={busy}
          onCancel={() => (busy ? undefined : setDialog(null))}
          onConfirm={() => void bulk("delete")}
        />
      ) : null}
      {dialog === "revoke" ? (
        <ConfirmDialog
          title="Hamma qurilmalardan chiqarilsinmi?"
          body="Har bir qurilmadan chiqariladi. Hozir ochiq turgan oyna 3 soatgacha ishlashda davom etadi."
          confirmLabel="Hamma qurilmalardan chiqarish"
          busy={busy}
          onCancel={() => (busy ? undefined : setDialog(null))}
          onConfirm={() => void revoke()}
        />
      ) : null}
      {dialog === "otp" ? (
        <ConfirmDialog
          title="Bir martalik parol berilsinmi?"
          body={
            <>
              <p>
                Hozirgi parol ishlamay qoladi va hamma qurilmalardan chiqariladi. U bir marta telefon raqami va
                uning oxirgi to&apos;rt raqami bilan kiradi, so&apos;ng darhol yangi parol tanlaydi.
              </p>
              <p className="rounded-ms-ctl bg-ms-surface-2 px-3 py-2 font-medium text-ms-fg tabular-nums">
                {formatPhone(person.phone)} · parol {lastFour}
              </p>
              <p>14 kun amal qiladi.</p>
            </>
          }
          confirmLabel="Bir martalik parol berish"
          busy={busy}
          onCancel={() => (busy ? undefined : setDialog(null))}
          onConfirm={() => void giveOneTimePassword()}
        />
      ) : null}
      {otpGiven ? (
        <ConfirmDialog
          title="Bir martalik parol tayyor"
          body={
            <>
              <p>{person.first_name || person.name}ga shu bilan kirishini ayting:</p>
              <dl className="grid grid-cols-[6rem_1fr] gap-y-1.5 rounded-ms-ctl bg-ms-positive-soft px-4 py-3 text-ms-positive-fg">
                <dt>Login</dt>
                <dd className="font-semibold tabular-nums">{formatPhone(otpGiven.login)}</dd>
                <dt>Parol</dt>
                <dd className="font-semibold tabular-nums">{otpGiven.code}</dd>
              </dl>
              <p>Shundan keyin o&apos;z parolini tanlaydi. Amal qilish muddati: <span className="whitespace-nowrap">{formatDate(otpGiven.expires_at)}</span> gacha.</p>
            </>
          }
          confirmLabel="Tayyor"
          cancelLabel={null}
          busy={false}
          onCancel={() => setOtpGiven(null)}
          onConfirm={() => setOtpGiven(null)}
        />
      ) : null}
    </div>
  );
}

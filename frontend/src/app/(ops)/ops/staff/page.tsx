"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, Tabs } from "@/features/console/ui";
import { useMe } from "@/hooks/useMe";
import { P, holds } from "@/features/ops/permissions";
import { NewStaffModal } from "@/features/ops/staff/NewStaffModal";
import type { ChangeListColumn } from "@/features/ops/changelist/ChangeList";
import type { StaffRow } from "@/features/ops/changelist/peopleApi";
import { ROLE_LABELS, type CanonicalRole } from "@/lib/roles";
import { PeopleList } from "@/features/ops/users/PeopleList";
import { joinedColumn, lastSeenColumn, nameColumn, statusColumn } from "@/features/ops/users/peopleColumns";

const SUBJECT_LABELS: Record<string, string> = { math: "Math", english: "English", both: "Ikkalasi" };

/**
 * Everyone who is not a learner, in two tabs (owner 2026-12-09: "ischilarni alohida qilish kerak o'qituvchilarni
 * alohida"): O'qituvchilar (teachers and support teachers) and Xodimlar (admins, the accountant, test staff). The tab
 * is the list's `kind` filter, in the address; a bare /ops/staff opens on the teachers.
 */
type Kind = "teachers" | "staff";
const KIND_TITLE: Record<Kind, string> = { teachers: "O'qituvchilar", staff: "Xodimlar" };

const COLUMNS: ChangeListColumn<StaffRow>[] = [
  nameColumn<StaffRow>(),
  {
    key: "role",
    label: "Lavozim",
    render: (r) => ROLE_LABELS[r.role as CanonicalRole] ?? r.role,
  },
  {
    key: "subject",
    label: "Fan",
    render: (r) =>
      r.subject ? SUBJECT_LABELS[r.subject] ?? r.subject : <span className="text-ms-fg-3">—</span>,
  },
  {
    key: "email",
    label: "Email",
    render: (r) => r.email || <span className="text-ms-fg-3">—</span>,
  },
  statusColumn<StaffRow>(),
  joinedColumn<StaffRow>(),
  lastSeenColumn<StaffRow>(),
];

export default function OpsStaffPage() {
  const { me } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const raw = search?.get("kind");
  const kind: Kind = raw === "staff" ? "staff" : "teachers";
  const [adding, setAdding] = useState(false);
  const pickKind = (next: Kind) => {
    const qs = new URLSearchParams(search?.toString() ?? "");
    qs.set("kind", next);
    qs.delete("page");
    router.replace(`${pathname}?${qs.toString()}`, { scroll: false });
  };
  // The list reads its filters from the address: a bare /ops/staff gets the teachers' tab written in.
  useEffect(() => {
    if (raw !== "teachers" && raw !== "staff") pickKind("teachers");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw]);
  // Staff accounts are the owner's to make (`manage_staff`).
  const mayAdd = Boolean(me) && holds(me, P.manageStaff);
  return (
    <>
      <Tabs<Kind>
        label="Xodimlar bo'limlari"
        idPrefix="staff-kind"
        value={kind}
        onChange={pickKind}
        tabs={[
          { id: "teachers", label: KIND_TITLE.teachers },
          { id: "staff", label: KIND_TITLE.staff },
        ]}
        className="mb-4"
      />
      <PeopleList
        section="staff"
        title={KIND_TITLE[kind]}
        noun={kind === "teachers" ? { singular: "o'qituvchi", plural: "o'qituvchilar" } : { singular: "xodim", plural: "xodimlar" }}
        columns={COLUMNS}
        // No delete here: a staff account usually owns classrooms or question banks.
        bulk={["freeze", "unfreeze"]}
        searchPlaceholder="Ism, login, email yoki telefon bo'yicha qidirish"
        headerAction={mayAdd ? <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>{"Yangi xodim qo'shish"}</Button> : undefined}
      />
      {adding ? (
        <NewStaffModal me={me} onClose={() => setAdding(false)} onCreated={(id) => router.push(`/ops/staff/${id}`)} />
      ) : null}
    </>
  );
}

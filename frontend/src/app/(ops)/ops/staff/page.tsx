"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/features/console/ui";
import { useMe } from "@/hooks/useMe";
import { P, holds } from "@/features/ops/permissions";
import { NewStaffModal } from "@/features/ops/staff/NewStaffModal";
import type { ChangeListColumn } from "@/features/ops/changelist/ChangeList";
import type { StaffRow } from "@/features/ops/changelist/peopleApi";
import { ROLE_LABELS, type CanonicalRole } from "@/lib/roles";
import { PeopleList } from "@/features/ops/users/PeopleList";
import { joinedColumn, lastSeenColumn, nameColumn, statusColumn } from "@/features/ops/users/peopleColumns";

const SUBJECT_LABELS: Record<string, string> = { math: "Math", english: "English", both: "Ikkalasi" };

/** Everyone who is not a learner: teachers, support teachers, test staff and admins. */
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
  const [adding, setAdding] = useState(false);
  // Staff accounts are the owner's to make (`manage_staff`).
  const mayAdd = Boolean(me) && holds(me, P.manageStaff);
  return (
    <>
      <PeopleList
        section="staff"
        title="Xodimlar"
        noun={{ singular: "xodim", plural: "xodimlar" }}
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

"use client";

import type { ChangeListColumn } from "@/features/ops/changelist/ChangeList";
import type { PublicRow } from "@/features/ops/changelist/peopleApi";
import { PeopleList } from "@/features/ops/users/PeopleList";
import { joinedColumn, lastSeenColumn, nameColumn, statusColumn } from "@/features/ops/users/peopleColumns";

/** Learners who signed up on the site and are not at the centre (role `public_student`). */
const COLUMNS: ChangeListColumn<PublicRow>[] = [
  nameColumn<PublicRow>(),
  {
    key: "email",
    label: "Email",
    render: (r) =>
      r.email ? (
        <>
          {r.email}
          {r.email_verified ? (
            <span className="ml-1 text-ms-positive-fg" title="Email tasdiqlangan" aria-label="tasdiqlangan">
              ✓
            </span>
          ) : null}
        </>
      ) : (
        <span className="text-ms-fg-3">—</span>
      ),
  },
  {
    key: "phone",
    label: "Telefon",
    render: (r) => (r.phone ? <span className="tabular-nums">{r.phone}</span> : <span className="text-ms-fg-3">—</span>),
  },
  statusColumn<PublicRow>(),
  joinedColumn<PublicRow>(),
  lastSeenColumn<PublicRow>(),
];

export default function OpsPublicUsersPage() {
  return (
    <PeopleList
      section="public"
      title="Ommaviy foydalanuvchilar"
      noun={{ singular: "ommaviy foydalanuvchi", plural: "ommaviy foydalanuvchilar" }}
      columns={COLUMNS}
      bulk={["freeze", "unfreeze", "delete"]}
      searchPlaceholder="Ism, login, email yoki telefon bo'yicha qidirish"
    />
  );
}

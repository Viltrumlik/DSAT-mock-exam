"use client";

import { useState } from "react";
import { Field, Select, TextInput } from "@/features/console/ui";
import { FormSheet } from "@/features/finance/income/listParts";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { OfficeList, OfficePage } from "./OfficeList";
import { officeApi, useOfficeWrite, useRooms, type RoomGroup, type RoomRow } from "./officeApi";

/**
 * /ops/settings/xonalar — lc-up's "Xonalar ro'yhati" (s04): T/R, the room's name with its capacity in brackets, the
 * groups that meet there and their times, ✎ and the archive. A room's name is what a group's "Xona" field holds
 * ("301", read "301-xona"), so the group form offers these names and this list finds the groups by it.
 */

const DAYS: Record<string, string> = { ODD: "Toq kunlar", EVEN: "Juft kunlar" };

function groupLine(g: RoomGroup): string {
  return [g.name, g.teacher].filter(Boolean).join(" | ");
}

function timeLine(g: RoomGroup): string {
  return [g.time || "—", DAYS[g.days] ?? g.days].filter(Boolean).join(" · ");
}

export function RoomsPage() {
  const query = useRooms();
  const can = useCan();
  const manage = can(P.manageStaff);
  const [editing, setEditing] = useState<RoomRow | "new" | null>(null);
  const [name, setName] = useState("");
  const [capacity, setCapacity] = useState("");
  const [branch, setBranch] = useState<string | null>(null);
  const add = useOfficeWrite(officeApi.addRoom);
  const change = useOfficeWrite(({ id, ...body }: { id: number } & Parameters<typeof officeApi.changeRoom>[1]) => officeApi.changeRoom(id, body));
  const archive = useOfficeWrite(({ id, archived }: { id: number; archived: boolean }) => officeApi.changeRoom(id, { archived }));
  const write = editing === "new" ? add : change;

  const start = (row: RoomRow | "new") => {
    add.reset();
    change.reset();
    setName(row === "new" ? "" : row.name);
    setCapacity(row === "new" || row.capacity === null ? "" : String(row.capacity));
    setBranch(row === "new" || !row.branch ? null : String(row.branch.id));
    setEditing(row);
  };

  const capacityOk = capacity.trim() === "" || /^\d{1,3}$/.test(capacity.trim());

  return (
    <OfficePage title="Xonalar" note={`Guruhlar dars o'tadigan xonalar. Guruh formasidagi "Xona" maydoni shu nomlarni taklif qiladi.`} query={query} what="xonalar">
      {() => {
        const data = query.data!;
        return (
          <OfficeList<RoomRow>
            label="Xonalar ro'yxati"
            title="Xonalar ro'yxati"
            rows={data.rows}
            nameOf={(r) => r.name}
            manage={manage}
            addLabel="Xona qo'shish"
            onAdd={() => start("new")}
            onEdit={start}
            archive={{ run: (r) => archive.mutate({ id: r.id, archived: !r.archived }), pending: archive.isPending, error: archive.error }}
            columns={[
              {
                head: "Nomi",
                render: (r) => (
                  <span className="font-semibold">
                    {r.name}
                    {r.capacity !== null ? <span className="ml-1.5 font-normal text-ms-info-fg tabular-nums">[{r.capacity}]</span> : null}
                    {r.branch ? <span className="ml-2 text-[13px] font-normal text-ms-fg-3">{r.branch.name}</span> : null}
                  </span>
                ),
              },
              {
                head: "Guruhlar",
                render: (r) =>
                  r.groups.length ? (
                    <ol className="flex flex-col gap-0.5 py-1 text-[14px]">
                      {r.groups.map((g, i) => (
                        <li key={g.id}>
                          {i + 1}) {groupLine(g)}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <span className="text-ms-fg-3">—</span>
                  ),
              },
              {
                head: "Vaqt",
                render: (r) =>
                  r.groups.length ? (
                    <ol className="flex flex-col gap-0.5 py-1 text-[14px] tabular-nums">
                      {r.groups.map((g, i) => (
                        <li key={g.id}>
                          {i + 1}) {timeLine(g)}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <span className="text-ms-fg-3">—</span>
                  ),
              },
            ]}
          >
            {manage ? (
              <FormSheet
                open={editing !== null}
                onClose={() => setEditing(null)}
                title={editing === "new" ? "Xona qo'shish" : "Xonani tahrirlash"}
                canSave={Boolean(name.trim()) && capacityOk}
                busy={write.isPending}
                error={write.error}
                onSubmit={() => {
                  const body = { name: name.trim(), capacity: capacity.trim() ? Number(capacity.trim()) : null, branch: branch ? Number(branch) : null };
                  const done = { onSuccess: () => setEditing(null) };
                  if (editing === "new") add.mutate(body, done);
                  else if (editing) change.mutate({ id: editing.id, ...body }, done);
                }}
              >
                <Field label="Nomi" help="Guruh formasidagi Xona shu so'z bilan yoziladi, masalan 301.">
                  <TextInput aria-label="Nomi" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Sig'imi" optional error={capacityOk ? null : "Sig'im butun son bo'lsin."}>
                  <TextInput aria-label="Sig'imi" inputMode="numeric" suffix="o'rin" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
                </Field>
                {data.branches.length ? (
                  <Field label="Filial" optional>
                    <Select<string>
                      value={branch}
                      onChange={setBranch}
                      placeholder="Filialsiz"
                      options={[{ value: "", label: "Filialsiz" }, ...data.branches.map((b) => ({ value: String(b.id), label: b.name }))]}
                    />
                  </Field>
                ) : null}
              </FormSheet>
            ) : null}
          </OfficeList>
        );
      }}
    </OfficePage>
  );
}

"use client";

import { Suspense, useState } from "react";
import { BadgePercent, LogOut, Undo2, UserX } from "lucide-react";
import { Checkbox, Field, TabPanel, Tabs, TextInput, useTabParam } from "@/features/console/ui";
import { FormSheet } from "@/features/finance/income/listParts";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { OfficeList, OfficePage } from "./OfficeList";
import { officeApi, useOfficeWrite, useReasons, type ReasonKind, type ReasonRow } from "./officeApi";

/**
 * /ops/settings/sabablar — lc-up's "Sabab sozlamalari" (s08): ready reasons, one tab per step that asks for one — leaving
 * a group, missing a lesson, giving money back, a discount. The leave-group dialog and the discount dialog offer the
 * tab's reasons; typing another one is still allowed. lc-up's switches ("ask for a reason when …") are left out: our
 * dialogs always ask, and never insist.
 */

const KINDS: readonly ReasonKind[] = ["chiqish", "kelmaslik", "qaytarish", "chegirma"];

const TAB_LABEL: Record<ReasonKind, string> = {
  chiqish: "Guruhdan chiqishda",
  kelmaslik: "Darsga kelmaganda",
  qaytarish: "Pul qaytarilganda",
  chegirma: "Chegirma berilganda",
};

const TAB_ICON = { chiqish: LogOut, kelmaslik: UserX, qaytarish: Undo2, chegirma: BadgePercent } as const;

/** Where each kind is offered, said under the tab's title. */
const WHERE: Record<ReasonKind, string> = {
  chiqish:
    "Talabani guruhdan chiqarish va boshqa guruhga ko'chirish oynalarida taklif qilinadi. \"Ustozga oid\" sabab o'qituvchi LTV'sini tushiradi; oid bo'lmagani ko'rinadi, lekin hisobga kirmaydi.",
  kelmaslik: "Darsga kelmaslik sabablari. Admin panelida davomat sababini so'raydigan oyna hali yo'q: ro'yxat shu yerda saqlanadi.",
  qaytarish: "Talabaga pul qaytarish formasida taklif qilinadi.",
  chegirma: "Talabaga chegirma berish oynasida taklif qilinadi.",
};

function ReasonsInner() {
  const query = useReasons();
  const can = useCan();
  const manage = can(P.manageStaff);
  const [kind, setKind] = useTabParam<ReasonKind>(KINDS, "chiqish");
  const [editing, setEditing] = useState<ReasonRow | "new" | null>(null);
  const [text, setText] = useState("");
  const [fault, setFault] = useState(true);
  const add = useOfficeWrite(officeApi.addReason);
  const change = useOfficeWrite(({ id, ...body }: { id: number; text: string; teacher_fault?: boolean }) =>
    officeApi.changeReason(id, body),
  );
  const archive = useOfficeWrite(({ id, archived }: { id: number; archived: boolean }) => officeApi.changeReason(id, { archived }));
  const write = editing === "new" ? add : change;

  const start = (row: ReasonRow | "new") => {
    add.reset();
    change.reset();
    setText(row === "new" ? "" : row.text);
    setFault(row === "new" ? true : row.teacher_fault);
    setEditing(row);
  };

  return (
    <OfficePage title="Sabablar" note="Tayyor sabablar formalarda taklif qilinadi; boshqa sababni yozish ham mumkin." query={query} what="sabablar">
      {() => (
        <>
          <Tabs<ReasonKind>
            label="Sabab turlari"
            idPrefix="reasons"
            value={kind}
            onChange={setKind}
            tree
            tabs={KINDS.map((k) => ({ id: k, label: TAB_LABEL[k], icon: TAB_ICON[k] }))}
          />
          <TabPanel idPrefix="reasons" id={kind} className="flex min-w-0 flex-col gap-2">
            <p className="text-[14px] text-ms-fg-2">{WHERE[kind]}</p>
            <OfficeList<ReasonRow>
              label={`${TAB_LABEL[kind]}: sabablar`}
              title="Sabablar ro'yxati"
              rows={query.data!.rows.filter((r) => r.kind === kind)}
              nameOf={(r) => r.text}
              manage={manage}
              addLabel="Sabab qo'shish"
              onAdd={() => start("new")}
              onEdit={start}
              archive={{ run: (r) => archive.mutate({ id: r.id, archived: !r.archived }), pending: archive.isPending, error: archive.error }}
              columns={[
                { head: "Sabab", render: (r) => <span className="whitespace-normal font-semibold">{r.text}</span> },
                ...(kind === "chiqish"
                  ? [{ head: "Ustozga oid", render: (r: ReasonRow) => <span data-testid="teacher-fault">{r.teacher_fault ? "Ha" : "Yo'q"}</span> }]
                  : []),
              ]}
            >
              {manage ? (
                <FormSheet
                  open={editing !== null}
                  onClose={() => setEditing(null)}
                  title={editing === "new" ? `Sabab qo'shish: ${TAB_LABEL[kind].toLowerCase()}` : "Sababni tahrirlash"}
                  canSave={Boolean(text.trim())}
                  busy={write.isPending}
                  error={write.error}
                  onSubmit={() => {
                    const done = { onSuccess: () => setEditing(null) };
                    const tick = kind === "chiqish" ? { teacher_fault: fault } : {};
                    if (editing === "new") add.mutate({ kind, text: text.trim(), ...tick }, done);
                    else if (editing) change.mutate({ id: editing.id, text: text.trim(), ...tick }, done);
                  }}
                >
                  <Field label="Sabab">
                    <TextInput aria-label="Sabab" maxLength={120} value={text} onChange={(e) => setText(e.target.value)} />
                  </Field>
                  {kind === "chiqish" ? (
                    <label className="flex items-start gap-3 text-[14px] text-ms-fg">
                      <Checkbox label="Ustozga oid" checked={fault} onChange={() => setFault((v) => !v)} />
                      <span>
                        <b className="font-semibold">Ustozga oid</b>
                        <span className="block text-ms-fg-2">Shu sabab bilan chiqqan o&apos;quvchi o&apos;qituvchi LTV&apos;sini tushiradi.</span>
                      </span>
                    </label>
                  ) : null}
                </FormSheet>
              ) : null}
            </OfficeList>
          </TabPanel>
        </>
      )}
    </OfficePage>
  );
}

export function ReasonsPage() {
  // useSearchParams (the open tab) needs a Suspense boundary above it, or the production build's prerender fails.
  return (
    <Suspense fallback={null}>
      <ReasonsInner />
    </Suspense>
  );
}

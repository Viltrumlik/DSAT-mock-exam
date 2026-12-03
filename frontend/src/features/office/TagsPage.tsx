"use client";

import { useState } from "react";
import { Field, TextInput, uzCount } from "@/features/console/ui";
import { FormSheet } from "@/features/finance/income/listParts";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { OfficeList, OfficePage } from "./OfficeList";
import { TagChip } from "./TagChip";
import { officeApi, useOfficeWrite, useTags, type TagRow } from "./officeApi";

/**
 * /ops/settings/teglar — lc-up's "Mavjud Teglar" (s09): T/R, the tag ("#Telefonni olmadi"), its colour as lc-up shows
 * it (a swatch with its code), how many students carry it, ✎ and the archive. Tags go on a student from the student's
 * card; the Talabalar list filters by them. lc-up's "Turi" (leads, groups, courses…) is left out: here tags are
 * students' only — there are no leads yet.
 */

/** A colour as the server keeps it: "#rrggbb". */
const COLOR_RE = /^#[0-9a-f]{6}$/i;

export function TagsPage() {
  const query = useTags();
  const can = useCan();
  const manage = can(P.manageStaff);
  const [editing, setEditing] = useState<TagRow | "new" | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#2f6fed");
  const add = useOfficeWrite(officeApi.addTag);
  const change = useOfficeWrite(({ id, ...body }: { id: number; name: string; color: string }) => officeApi.changeTag(id, body));
  const archive = useOfficeWrite(({ id, archived }: { id: number; archived: boolean }) => officeApi.changeTag(id, { archived }));
  const write = editing === "new" ? add : change;
  const cleanName = name.trim().replace(/^#+/, "").trim();
  const colorOk = COLOR_RE.test(color);

  const start = (row: TagRow | "new") => {
    add.reset();
    change.reset();
    setName(row === "new" ? "" : row.name);
    setColor(row === "new" ? "#2f6fed" : row.color);
    setEditing(row);
  };

  return (
    <OfficePage title="Teglar" note="Talabalarga qo'yiladigan rangli belgilar. Teg talaba kartasida qo'yiladi, Talabalar ro'yxati teg bo'yicha saralanadi." query={query} what="teglar">
      {() => (
        <OfficeList<TagRow>
          label="Mavjud teglar"
          title="Mavjud teglar"
          rows={query.data!.rows}
          nameOf={(r) => `#${r.name}`}
          manage={manage}
          addLabel="Teg qo'shish"
          onAdd={() => start("new")}
          onEdit={start}
          archive={{ run: (r) => archive.mutate({ id: r.id, archived: !r.archived }), pending: archive.isPending, error: archive.error }}
          columns={[
            { head: "Nomi", render: (r) => <span className="font-semibold">#{r.name}</span> },
            {
              head: "Rang",
              render: (r) => (
                <span
                  className="inline-flex h-6 items-center rounded-[4px] border border-black/20 px-1.5 font-mono text-[12px] text-white [text-shadow:0_0_2px_rgba(0,0,0,0.6)]"
                  style={{ background: r.color }}
                >
                  {r.color}
                </span>
              ),
            },
            { head: "Talabalar", numeric: true, render: (r) => uzCount(r.students, "talaba") },
          ]}
        >
          {manage ? (
            <FormSheet
              open={editing !== null}
              onClose={() => setEditing(null)}
              title={editing === "new" ? "Teg qo'shish" : "Tegni tahrirlash"}
              canSave={Boolean(cleanName) && colorOk}
              busy={write.isPending}
              error={write.error}
              onSubmit={() => {
                const body = { name: cleanName, color: color.toLowerCase() };
                const done = { onSuccess: () => setEditing(null) };
                if (editing === "new") add.mutate(body, done);
                else if (editing) change.mutate({ id: editing.id, ...body }, done);
              }}
            >
              <Field label="Nomi">
                <TextInput aria-label="Nomi" maxLength={41} prefix="#" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Rang" error={colorOk ? null : "Rangni #RRGGBB ko'rinishida yozing."}>
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Rangni tanlash"
                    value={colorOk ? color : "#000000"}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-11 w-14 shrink-0 cursor-pointer rounded-ms-ctl border border-ms-border-input bg-ms-card p-1"
                  />
                  <TextInput aria-label="Rang kodi" maxLength={7} value={color} onChange={(e) => setColor(e.target.value.trim())} />
                </span>
              </Field>
              <div className="flex items-center gap-2 text-[14px] text-ms-fg-2">
                Ko&apos;rinishi: <TagChip tag={{ name: cleanName || "Teg", color: colorOk ? color : "#2f6fed" }} />
              </div>
            </FormSheet>
          ) : null}
        </OfficeList>
      )}
    </OfficePage>
  );
}

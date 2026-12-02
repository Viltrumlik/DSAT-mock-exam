"use client";

import Link from "next/link";
import { Briefcase, Link2, School } from "lucide-react";
import { Fieldset, LINK_CLASS, Pill, Row, Table, Td, WIDE_ONLY } from "../Fieldset";
import type { PersonStaff } from "../personApi";
import { uzCount, uzNumber } from "@/features/console/ui";

/** A staff member's classes — taught, or helped in as a TA — and what is waiting on them. */

const count = (n: number, noun: string) => uzCount(n, noun);

function lcupTeacherText(link: PersonStaff["lcup_teacher"]): string {
  if (!link) return "Bog'lanmagan";
  const status = link.status === "confirmed" || link.status === "auto" ? "bog'langan" : link.status.replace(/_/g, " ");
  return [link.name, status].filter(Boolean).join(" · ");
}

export function StaffClassesSection({ staff }: { staff: PersonStaff }) {
  const w = staff.workload;
  return (
    <Fieldset title="Guruhlar" icon={School} description="Dars beradigan yoki yordamchi o'qituvchi sifatida yordam beradigan guruhlari">
      <div>
        <Row label="lc-up o'qituvchisi" icon={Link2}>
          {lcupTeacherText(staff.lcup_teacher)}
        </Row>
        <Row label="Ish hajmi" icon={Briefcase}>
          {[count(w.classes, "guruh"), count(w.students, "talaba"), `tekshirish kerak: ${uzNumber(w.to_review)}`].join(" · ")}
        </Row>
      </div>
      <div className="mt-5">
        {staff.classes.length === 0 ? (
          <p className="rounded-ms-ctl bg-ms-surface px-4 py-3 text-ms-fg-2">Guruh yo&apos;q.</p>
        ) : (
          <Table head={["Guruh", "Kim sifatida", "Talabalar", { label: "lc-up", className: WIDE_ONLY }]}>
            {staff.classes.map((c) => (
              <tr key={`${c.id}-${c.as}`}>
                <Td className="max-w-[9rem] truncate sm:max-w-[14rem]">
                  <Link href={`/ops/classrooms/${c.id}`} prefetch={false} className={LINK_CLASS}>
                    {c.name}
                  </Link>
                </Td>
                <Td>{c.as === "ta" ? <Pill>Yordamchi</Pill> : <Pill tone="info">O&apos;qituvchi</Pill>}</Td>
                <Td className="font-semibold tabular-nums">{c.students}</Td>
                <Td className={WIDE_ONLY}>
                  {c.lcup_managed ? <Pill>Sinxronlangan</Pill> : <span className="text-ms-fg-3">—</span>}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </Fieldset>
  );
}

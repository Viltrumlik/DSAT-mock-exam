"use client";

import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/cn";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type CanonicalRole } from "@/lib/roles";
import { Badge, EmptyRow, ErrorState, LoadingState, buttonClass, useTabParam } from "@/features/console/ui";
import { BOX, CAPTION, LIST_TABLE, TD, TD_R, TH, TH_R, TR } from "@/features/finance/FinancePanels";
import { PageTitle } from "@/features/finance/salaries/moliyaKit";
import { ALL_PERMISSION_LABELS, useRoles, type RoleRow, type RolesPayload } from "./rolesApi";

/**
 * Sozlamalar › Ofis › Lavozimlar (lc-up s02, "Lavozimlar ro'yhati"; part 5, owner 2026-12-03): the roles as lc-up lists
 * its positions — each with how many staff hold it — and, for the one chosen (`?role=`), what it gives. Read only:
 * a role's preset is the platform's (`role_permissions_matrix`), so lc-up's "Lavozim qo'shish" has no place here. One
 * person's exceptions are ticked on their staff page; test access is Ruxsatlar (`/ops/access`).
 */

const DEFAULT_ROLE = "admin";

export function roleLabel(role: string): string {
  return ROLE_LABELS[role as CanonicalRole] ?? role;
}

/** "Ega" → "E": lc-up's letter before each position's name. */
function initial(label: string): string {
  return label.trim().charAt(0).toUpperCase();
}

export function staffHref(role: string): string {
  return `/ops/staff?role=${encodeURIComponent(role)}`;
}

export function RolesPage() {
  const query = useRoles();
  const data = query.data;
  const ids = data?.roles.map((r) => r.role) ?? [DEFAULT_ROLE];
  const [chosen, choose] = useTabParam<string>(ids, ids.includes(DEFAULT_ROLE) ? DEFAULT_ROLE : ids[0], "role");
  const role = data?.roles.find((r) => r.role === chosen) ?? null;

  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Lavozimlar ro'yxati" count={data ? data.roles.filter((r) => r.known).length : null}>
        <Link href="/ops/staff" className={buttonClass({ variant: "secondary", size: "sm" })}>
          Xodimlar
        </Link>
        <Link href="/ops/access" className={buttonClass({ variant: "secondary", size: "sm" })}>
          Ruxsatlar
        </Link>
      </PageTitle>
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState what="lavozimlar" onRetry={() => void query.refetch()} />
      ) : data ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
          <RoleList roles={data.roles} chosen={chosen} onChoose={choose} />
          {role ? <RolePermissions payload={data} role={role} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function RoleList({ roles, chosen, onChoose }: { roles: RoleRow[]; chosen: string; onChoose: (role: string) => void }) {
  return (
    <div className={BOX}>
      <div className="overflow-x-auto">
        <table className={LIST_TABLE} aria-label="Lavozimlar">
          <thead>
            <tr>
              <th scope="col" className={TH}>Lavozim</th>
              <th scope="col" className={TH_R}>Xodimlar</th>
              <th scope="col" className={TH_R}>Ruxsatlar</th>
              <th scope="col" className={TH_R}>Istisnoli</th>
            </tr>
          </thead>
          <tbody>
            {roles.length === 0 ? <EmptyRow colSpan={4} /> : null}
            {roles.map((r) => {
              const label = roleLabel(r.role);
              const on = r.role === chosen;
              return (
                <tr key={r.role} data-role={r.role} className={cn(TR, on && "bg-ms-primary-soft")}>
                  <td className={TD}>
                    <button
                      type="button"
                      onClick={() => onChoose(r.role)}
                      aria-current={on ? "true" : undefined}
                      className="flex items-center gap-3 text-left text-[15px] font-medium text-ms-primary-text outline-none hover:underline focus-visible:underline"
                    >
                      <span aria-hidden className="w-3 text-[14px] font-normal text-ms-fg-3">{initial(label)}</span>
                      {label}
                    </button>
                    {!r.known ? <span className="ml-6 text-[12px] text-ms-fg-3">eski yozuv</span> : null}
                  </td>
                  <td className={TD_R}>
                    {r.count > 0 ? (
                      <Link href={staffHref(r.role)} className="text-ms-primary-text hover:underline">
                        {r.count}
                      </Link>
                    ) : (
                      <span className="text-ms-fg-3">0</span>
                    )}
                  </td>
                  <td className={TD_R}>{r.all ? "Hammasi" : r.preset.length}</td>
                  <td className={TD_R}>{r.customized > 0 ? r.customized : <span className="text-ms-fg-3">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One permission line: a tick when the role gives it, a dash when it does not. */
function PermissionLine({ code, held }: { code: string; held: boolean }) {
  return (
    <li data-permission={code} data-held={held} className="flex items-center gap-2 py-1 text-[14px]">
      {held ? (
        <Check aria-hidden size={16} strokeWidth={2.2} className="shrink-0 text-ms-positive-fg" />
      ) : (
        <Minus aria-hidden size={16} strokeWidth={2} className="shrink-0 text-ms-fg-disabled" />
      )}
      <span className={held ? "text-ms-fg" : "text-ms-fg-3"}>
        {ALL_PERMISSION_LABELS[code] ?? code}
        <span className="sr-only">{held ? ": bor" : ": yo'q"}</span>
      </span>
    </li>
  );
}

function RolePermissions({ payload, role }: { payload: RolesPayload; role: RoleRow }) {
  const label = roleLabel(role.role);
  const held = new Set(role.preset);
  const description = ROLE_DESCRIPTIONS[role.role as CanonicalRole];
  const crmHeld = payload.crm.filter((c) => held.has(c)).length;
  return (
    <section className={BOX} aria-label={`${label}: ruxsatlar`}>
      <h2 className={CAPTION}>{label}</h2>
      <div className="flex flex-col gap-4 px-4 py-3">
        {description ? <p className="text-[14px] text-ms-fg-2">{description}</p> : null}
        <div className="flex flex-wrap items-center gap-2 text-[14px] text-ms-fg-2">
          <span>
            Xodimlar: <b className="font-semibold text-ms-fg">{role.count}</b>
          </span>
          {role.frozen > 0 ? <Badge tone="frozen">{`${role.frozen} muzlatilgan`}</Badge> : null}
          {role.customized > 0 ? <Badge tone="info">{`${role.customized} xodimda istisno bor`}</Badge> : null}
          {role.count > 0 ? (
            <Link href={staffHref(role.role)} className="text-ms-primary-text hover:underline">
              Ro&apos;yxatini ko&apos;rish
            </Link>
          ) : null}
        </div>
        <div>
          <h3 className="pb-1 text-[12px] font-semibold uppercase tracking-[.04em] text-ms-fg-3">
            {`Markaz ishi · ${role.all ? payload.crm.length : crmHeld} / ${payload.crm.length}`}
          </h3>
          <ul aria-label="Markaz ishi ruxsatlari" className="grid gap-x-6 sm:grid-cols-2">
            {payload.crm.map((code) => (
              <PermissionLine key={code} code={code} held={role.all || held.has(code)} />
            ))}
          </ul>
        </div>
        <div>
          <h3 className="pb-1 text-[12px] font-semibold uppercase tracking-[.04em] text-ms-fg-3">Platforma</h3>
          <ul aria-label="Platforma ruxsatlari" className="grid gap-x-6 sm:grid-cols-2">
            {payload.platform.map((code) => (
              <PermissionLine key={code} code={code} held={role.all || held.has(code)} />
            ))}
          </ul>
        </div>
        <p className="border-t border-ms-border pt-3 text-[13px] text-ms-fg-3">
          {role.all
            ? "Ega hamma narsani qila oladi; uning ruxsatlari o'zgarmaydi."
            : "Bu lavozimning standart ruxsatlari. Bitta xodimga ruxsat qo'shish yoki olib qo'yish uning sahifasida: Xodimlar › xodim › Ruxsatlar. Xodimlar va lavozimlarni boshqarish faqat egada."}
        </p>
      </div>
    </section>
  );
}

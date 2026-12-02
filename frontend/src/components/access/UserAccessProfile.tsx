"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { LibraryError } from "@/features/builderLibrary/sectionParts";
import { Badge, Button, EmptyState } from "@/features/console/ui";
import api from "@/lib/api";
import { accessApi, type ResourceAccessGrant } from "@/lib/accessApi";
import { cn } from "@/lib/cn";
import { ROLE_LABELS, type CanonicalRole } from "@/lib/roles";
import { GrantPanel } from "./GrantPanel";
import {
  AccessAvatar,
  CARD,
  GrantStatus,
  LoadingRows,
  ROW,
  ROW_OFF,
  RowAction,
  SearchInput,
  TABLE,
  TABLE_CARD,
  TD,
  TH,
  TH_R,
  TR,
  expiryLabel,
  grantSourceLabel,
} from "./accessConsole";

type UserRow = {
  id: number;
  email?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
  role?: string;
  /** Absolute URL of the profile photo; null when the account has not uploaded one. */
  profile_image_url?: string | null;
};

function userLabel(u: UserRow): string {
  const name = `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim();
  return name || u.email || u.username || `Foydalanuvchi #${u.id}`;
}

function grantTarget(g: ResourceAccessGrant): string {
  if (g.scope === "SUBJECT") return `Fan · ${g.subject}`;
  return g.resource_label || `${g.resource_type} #${g.resource_id}`;
}

/** By user: pick one user, see and edit everything they can access. */
export function UserAccessProfile({ onChanged }: { onChanged?: () => void }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<UserRow | null>(null);

  const [grants, setGrants] = useState<ResourceAccessGrant[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [granting, setGranting] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get("/users/");
        const raw: UserRow[] = Array.isArray(r.data) ? r.data : (r.data?.results ?? []);
        setUsers(raw);
      } catch {
        /* non-fatal */
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users.slice(0, 30);
    return users
      .filter(
        (u) =>
          userLabel(u).toLowerCase().includes(q) ||
          (u.email ?? "").toLowerCase().includes(q) ||
          (u.username ?? "").toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [users, search]);

  const loadGrants = useCallback(async () => {
    if (!active) return;
    setLoading(true);
    setError(null);
    try {
      const res = await accessApi.listGrants({ user: active.id, page_size: 200 });
      setGrants(res.results);
    } catch (e: unknown) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Xatolik yuz berdi: foydalanuvchi ruxsatlari yuklanmadi.");
    } finally {
      setLoading(false);
    }
  }, [active]);

  useEffect(() => {
    void loadGrants();
  }, [loadGrants]);

  const revoke = async (g: ResourceAccessGrant) => {
    if (!confirm(`${g.user_email} uchun "${grantTarget(g)}" ruxsati bekor qilinsinmi?`)) return;
    setBusyId(g.id);
    try {
      await accessApi.revoke(g.id);
      await loadGrants();
      onChanged?.();
    } finally {
      setBusyId(null);
    }
  };

  const extend = async (g: ResourceAccessGrant) => {
    const input = prompt("Yangi muddat (YYYY-MM-DD; olib tashlash uchun bo'sh qoldiring):", "");
    if (input === null) return;
    const iso = input.trim() ? new Date(input.trim()).toISOString() : null;
    setBusyId(g.id);
    try {
      await accessApi.extend(g.id, iso);
      await loadGrants();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* User picker */}
      <div className={cn(CARD, "p-3")}>
        <SearchInput value={search} onChange={setSearch} placeholder="Foydalanuvchini ism, login yoki email bo'yicha qidirish…" />
        {!active && (
          <div className="mt-2 flex max-h-[360px] flex-col gap-2 overflow-y-auto">
            {filtered.length === 0 ? (
              <EmptyState icon="users" title="Mos foydalanuvchi topilmadi." />
            ) : (
              filtered.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setActive(u)}
                  className={cn(ROW, ROW_OFF)}
                >
                  <AccessAvatar name={userLabel(u)} seed={u.id} size="md" src={u.profile_image_url} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-ms-fg">{userLabel(u)}</span>
                    {u.email && <span className="block truncate text-[13px] text-ms-fg-3">{u.email}</span>}
                  </span>
                  {u.role && <Badge tone="neutral">{ROLE_LABELS[u.role as CanonicalRole] ?? u.role}</Badge>}
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {active && (
        <div className="flex flex-col gap-4">
          {/* Active user header */}
          <div className={cn(CARD, "flex flex-wrap items-center justify-between gap-3 p-4")}>
            <div className="flex min-w-0 flex-1 basis-[18rem] items-center gap-3">
              <AccessAvatar name={userLabel(active)} seed={active.id} size="lg" src={active.profile_image_url} />
              <div className="min-w-0">
                <div className="truncate text-[16px] font-bold text-ms-fg">{userLabel(active)}</div>
                <div className="truncate text-[13px] text-ms-fg-3">{active.email}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" icon="plus" onClick={() => setGranting((v) => !v)}>
                Ruxsat berish
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setActive(null);
                  setGranting(false);
                  setGrants([]);
                }}
              >
                Foydalanuvchini almashtirish
              </Button>
            </div>
          </div>

          {granting && (
            <GrantPanel
              key={active.id}
              lockUserIds={[active.id]}
              onSuccess={() => {
                void loadGrants();
                onChanged?.();
              }}
            />
          )}

          {error && <LibraryError>{error}</LibraryError>}

          {/* Grants table */}
          <div className={TABLE_CARD}>
            <div className="overflow-x-auto">
              <table className={TABLE}>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Nimaga ruxsat</th>
                    <th scope="col" className={TH}>Manba</th>
                    <th scope="col" className={TH}>Holat</th>
                    <th scope="col" className={TH}>Muddati</th>
                    <th scope="col" className={TH_R}>Amallar</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <LoadingRows cols={5} />
                  ) : grants.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        <EmptyState icon="key" title="Hali ruxsat berilmagan. Qo'shish uchun «Ruxsat berish» tugmasidan foydalaning." />
                      </td>
                    </tr>
                  ) : (
                    grants.map((g) => (
                      <tr key={g.id} className={TR}>
                        <td className={TD}>
                          {grantTarget(g)}
                          {g.classroom_name && <div className="text-[13px] text-ms-fg-3">{g.classroom_name} orqali</div>}
                        </td>
                        <td className={cn(TD, "text-[13px] font-medium text-ms-fg-3")}>{grantSourceLabel(g.source)}</td>
                        <td className={TD}>
                          <GrantStatus status={g.status} />
                        </td>
                        <td className={cn(TD, "whitespace-nowrap text-[13px] text-ms-fg-3")}>
                          {expiryLabel(g.expires_at)}
                        </td>
                        <td className={TD}>
                          <div className="flex items-center justify-end gap-1">
                            <RowAction title="Muddatni uzaytirish / belgilash" onClick={() => void extend(g)} icon="clock" busy={busyId === g.id} />
                            {g.status === "ACTIVE" && (
                              <RowAction title="Bekor qilish" danger onClick={() => void revoke(g)} icon="shield" busy={busyId === g.id} />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

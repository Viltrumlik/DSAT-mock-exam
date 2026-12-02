"use client";

import { useCallback, useEffect, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { LibraryError } from "@/features/builderLibrary/sectionParts";
import { EmptyState, Sheet, buttonClass, uzCount, uzDate } from "@/features/console/ui";
import { CONTROL } from "@/features/questionsAdmin/questionLook";
import {
  accessApi,
  type GrantEvent,
  type GrantFilters,
  type ResourceAccessGrant,
} from "@/lib/accessApi";
import { cn } from "@/lib/cn";
import {
  AccessAvatar,
  CARD,
  GrantStatus,
  accessTypeLabel,
  expiryLabel,
  grantActionLabel,
  grantSourceLabel,
  LoadingRows,
  RowAction,
  SearchInput,
  TABLE,
  TABLE_CARD,
  TD,
  TH,
  TH_R,
  TR,
} from "./accessConsole";

function targetLabel(g: ResourceAccessGrant): string {
  if (g.scope === "SUBJECT") return `Fan · ${g.subject}`;
  return g.resource_label || `${accessTypeLabel(g.resource_type ?? "")} #${g.resource_id}`;
}

export function GrantsManager({ refreshKey = 0 }: { refreshKey?: number }) {
  const [grants, setGrants] = useState<ResourceAccessGrant[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<GrantFilters>({ status: "ACTIVE" });
  const [auditFor, setAuditFor] = useState<ResourceAccessGrant | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await accessApi.listGrants(filters);
      setGrants(res.results);
      setCount(res.count);
    } catch (e: unknown) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Xatolik yuz berdi: ruxsatlar yuklanmadi.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const revoke = async (g: ResourceAccessGrant) => {
    if (!confirm(`${g.user_email} uchun ruxsat bekor qilinsinmi?`)) return;
    setBusyId(g.id);
    try {
      await accessApi.revoke(g.id);
      await load();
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
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const setFilter = (patch: Partial<GrantFilters>) => setFilters((f) => ({ ...f, ...patch }));

  return (
    <div className="flex flex-col gap-4">
      {/* Filters */}
      <div className={cn(CARD, "flex flex-wrap items-center gap-2 p-3")}>
        <div className="min-w-0 flex-1 basis-[18rem]">
          <SearchInput
            value={filters.q ?? ""}
            onChange={(q) => setFilter({ q })}
            placeholder="Talaba ismi yoki email bo'yicha qidirish…"
          />
        </div>
        <FilterSelect value={filters.scope ?? ""} onChange={(v) => setFilter({ scope: v as GrantFilters["scope"] })} options={[["", "Barcha turlar"], ["SUBJECT", "Fan"], ["RESOURCE", "Test"]]} />
        <FilterSelect value={filters.status ?? ""} onChange={(v) => setFilter({ status: v as GrantFilters["status"] })} options={[["", "Barcha holatlar"], ["ACTIVE", "Faol"], ["REVOKED", "Bekor qilingan"], ["EXPIRED", "Muddati o'tgan"]]} />
        <FilterSelect value={filters.source ?? ""} onChange={(v) => setFilter({ source: v as GrantFilters["source"] })} options={[["", "Barcha manbalar"], ["MANUAL", "Qo'lda"], ["BULK", "Ommaviy"], ["CLASSROOM", "Guruh"], ["PURCHASE", "Xarid"], ["SYSTEM", "Tizim"]]} />
        <button type="button" onClick={() => void load()} className={buttonClass({ variant: "secondary" })}>
          <Icon name="refresh" className={loading ? "animate-ms-spin" : undefined} /> Yangilash
        </button>
      </div>

      {error && <LibraryError>{error}</LibraryError>}

      {/* Table */}
      <div className={TABLE_CARD}>
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <thead>
              <tr>
                <th scope="col" className={TH}>Talaba</th>
                <th scope="col" className={TH}>Nimaga</th>
                <th scope="col" className={TH}>Manba</th>
                <th scope="col" className={TH}>Holat</th>
                <th scope="col" className={TH}>Muddati</th>
                <th scope="col" className={TH_R}>Amallar</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <LoadingRows cols={6} />
              ) : grants.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState icon="search" title="Bu filtrlarga mos ruxsat topilmadi." />
                  </td>
                </tr>
              ) : (
                grants.map((g) => (
                  <tr key={g.id} className={TR}>
                    <td className={TD}>
                      <div className="flex items-center gap-2.5">
                        <AccessAvatar name={g.user_name || g.user_email || `#${g.id}`} seed={g.user_email || g.id} size="sm" src={g.user_profile_image_url} />
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-ms-fg">{g.user_name}</div>
                          <div className="truncate text-[13px] text-ms-fg-3">{g.user_email}</div>
                        </div>
                      </div>
                    </td>
                    <td className={TD}>
                      {targetLabel(g)}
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
                        <RowAction title="Tarix" onClick={() => setAuditFor(g)} icon="history" />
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
      <p className="text-[13px] text-ms-fg-3">
        Jami: {uzCount(count, "ruxsat")}
        {count > grants.length ? ` · ${grants.length} tasi ko'rsatilgan` : ""}
      </p>

      {auditFor && <AuditDrawer grant={auditFor} onClose={() => setAuditFor(null)} />}
    </div>
  );
}

function FilterSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  // CONTROL is full width: the wrapper sets the width (a whole row on a phone).
  return (
    <div className="w-full sm:w-44">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={CONTROL}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </div>
  );
}

/** A history step's moment by Tashkent's clock: "1-dekabr, 2026, 14:05". */
function eventMoment(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tashkent" });
  return `${uzDate(at)}, ${time}`;
}

function AuditDrawer({ grant, onClose }: { grant: ResourceAccessGrant; onClose: () => void }) {
  const [events, setEvents] = useState<GrantEvent[] | null>(null);
  useEffect(() => {
    (async () => setEvents(await accessApi.events(grant.id)))();
  }, [grant.id]);
  return (
    <Sheet
      open
      onClose={onClose}
      title={
        <>
          <span className="text-ms-over mb-0.5 block text-ms-primary-text">Amallar tarixi</span>
          Ruxsat #{grant.id}
        </>
      }
    >
      <p className="mb-4 text-[14px] text-ms-fg-2">{grant.user_email} · {targetLabel(grant)}</p>
      {events === null ? (
        <div role="status" className="flex items-center gap-2 text-[14px] text-ms-fg-3">
          <Icon name="loader" size="sm" className="animate-ms-spin" /> Yuklanmoqda…
        </div>
      ) : events.length === 0 ? (
        <p className="text-[14px] text-ms-fg-3">Hech qanday amal qayd etilmagan.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {events.map((ev) => (
            <li key={ev.id} className="rounded-ms-ctl border border-ms-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                <span className="text-[14px] font-semibold text-ms-fg">{grantActionLabel(ev.action)}</span>
                <span className="text-[13px] text-ms-fg-3">{eventMoment(ev.created_at)}</span>
              </div>
              {ev.actor_email && <p className="text-[13px] text-ms-fg-3">Kim: {ev.actor_email}</p>}
              {ev.note && <p className="mt-1 text-[13px] italic text-ms-fg-3">{ev.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

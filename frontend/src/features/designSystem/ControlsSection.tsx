"use client";

import { useState, type ReactNode } from "react";

import {
  Badge,
  BulkBar,
  Button,
  Checkbox,
  ChipCount,
  EmptyState,
  ErrorState,
  FilterChip,
  Pagination,
  SearchField,
  bulkButtonClass,
  chipClass,
} from "@/features/console/ui";
import { Icon } from "@/components/ui/Icon";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-ms-over text-ms-fg-3">{label}</span>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

/**
 * The console's controls in their states (design handoff v0.3, Controls and DataDisplay boards):
 * what `features/console/ui` exports, as the list pages use it. Samples only; nothing here acts.
 */
export function ControlsSection() {
  const [ticks, setTicks] = useState({ a: true, b: false });
  return (
    <div className="flex flex-col gap-7 rounded-ms-card bg-ms-card p-6 shadow-ms-1">
      <Row label="Tugmalar · 44 px">
        <Button variant="primary" icon="plus">{"Talaba qo'shish"}</Button>
        <Button icon="download">Eksport qilish</Button>
        <Button variant="ghost">Bekor qilish</Button>
        <Button variant="subtle">Demo darslarni ochish</Button>
        <Button variant="danger" icon="trash">{"3 ta talabani o'chirish"}</Button>
        <Button variant="primary" disabled>Saqlanmoqda…</Button>
        <Button icon="columns" aria-label="Ustunlarni tanlash" />
      </Row>
      <Row label="Tugmalar · 36 px">
        <Button variant="primary" size="sm">Hozir belgilash</Button>
        <Button size="sm">Qayta urinish</Button>
        <Button variant="ghost" size="sm">Tozalash</Button>
        <Button variant="ghost" size="sm" icon="more" aria-label="Bekzod Jo'rayev uchun amallar" />
      </Row>
      <Row label={"Belgilar · ikonka + so'z"}>
        <Badge tone="positive" dot>Faol</Badge>
        <Badge tone="attention" icon="clock">Kechikdi 15:20</Badge>
        <Badge tone="critical" icon="x">Kelmadi</Badge>
        <Badge tone="info" icon="userplus">Demo</Badge>
        <Badge tone="frozen" icon="snow">Qarz uchun muzlatilgan</Badge>
        <Badge tone="neutral" icon="logout">Chiqib ketgan</Badge>
        <Badge tone="line" icon="link">{"lc-up bilan bog'langan"}</Badge>
        <Badge tone="info" size="lg">Talaba</Badge>
      </Row>
      <Row label="Belgilash katakchalari">
        <Checkbox label="Namuna: belgilangan" checked={ticks.a} onChange={() => setTicks((t) => ({ ...t, a: !t.a }))} />
        <Checkbox label="Namuna: bo'sh" checked={ticks.b} onChange={() => setTicks((t) => ({ ...t, b: !t.b }))} />
        <Checkbox label="Namuna: qisman" checked={false} indeterminate onChange={() => undefined} />
        <Checkbox label="Namuna: o'chirilgan" checked={false} disabled onChange={() => undefined} />
      </Row>
      <Row label="Chiplar qatori">
        <span className={chipClass(true)}>
          Barchasi <ChipCount n={29} on />
        </span>
        <span className={chipClass(false)}>
          <Icon name="wallet" size="sm" className="text-ms-critical-fg" />
          Qarzi bor <ChipCount n={9} />
        </span>
        <span className={chipClass(false, true)}>
          Sergeli <ChipCount n={0} />
        </span>
        <FilterChip label="Filial: Chilonzor" onRemove={() => undefined} />
      </Row>
      <Row label="Qidirish">
        <SearchField value="" placeholder="Ism, telefon yoki login" onSearch={() => undefined} className="max-w-[340px]" />
      </Row>
      <div className="flex flex-col gap-2.5">
        <span className="text-ms-over text-ms-fg-3">Sahifalar</span>
        <div className="rounded-ms-ctl border border-ms-border">
          <Pagination
            page={2}
            pages={9}
            count={219}
            pageSize={25}
            pageSizes={[25, 50, 100]}
            noun={{ singular: "talaba", plural: "talabalar" }}
            hrefFor={(p) => `#page-${p}`}
            onPage={() => undefined}
            onPageSize={() => undefined}
          />
        </div>
      </div>
      <Row label="Ommaviy amallar paneli">
        <BulkBar count={2} onClear={() => undefined}>
          <button type="button" className={bulkButtonClass}>
            <Icon name="msg" size="sm" />
            SMS yuborish
          </button>
          <button type="button" className={bulkButtonClass}>
            <Icon name="snow" size="sm" />
            Muzlatish
          </button>
          <button type="button" className={bulkButtonClass}>
            <Icon name="trash" size="sm" />
            {"O'chirish…"}
          </button>
        </BulkBar>
      </Row>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-ms-ctl border border-ms-border">
          <EmptyState title="Mos talaba topilmadi" detail="Boshqacha qidirib ko'ring yoki filtrlarni tozalang." action={<Button size="sm">Filtrlarni tozalash</Button>} />
        </div>
        <div className="self-start">
          <ErrorState what="talabalar ro'yxati" onRetry={() => undefined} />
        </div>
      </div>
    </div>
  );
}

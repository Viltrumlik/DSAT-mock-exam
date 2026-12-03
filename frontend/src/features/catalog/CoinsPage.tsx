"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Badge, Button, ErrorState, Field, LoadingState, TextInput, uzNumber } from "@/features/console/ui";
import { BOX, LIST_TABLE, TD, TD_R, TH, TH_R, TR } from "@/features/finance/FinancePanels";
import { Refusal } from "@/features/finance/income/listParts";
import { useCoinSettings, useSaveCoins, type CoinPatch, type CoinRule, type CoinSettings } from "./catalogApi";

/**
 * Sozlamalar › Ball va tangalar (lc-up's "Ballar va tangalar", s13). A student here earns points (ball) and turns
 * them into coins (tanga) at the season's rate, so lc-up's cards become: what a lesson attended pays (lc-up's
 * "Darsda ishtiroki uchun tangalar soni"), what every other earning pays (its "Tanga va Kristal uchun sabablar" table,
 * XP standing for the crystal), and the coin settings — points per coin and the support hour's group bonus. lc-up's
 * grade scale, teacher-given coins and debt rules have no counterpart here and are left out. Reading is the desk's;
 * changing is the owner's (`can_manage`). A number never saved shows the code's value, and that is what is paid.
 */

type Save = ReturnType<typeof useSaveCoins>;

const digits = (raw: string) => raw.replace(/\D/g, "").slice(0, 4);

function Card({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn(BOX, "flex flex-col gap-4 p-4", className)}>
      <h2 className="text-[17px] font-semibold text-ms-fg">{title}</h2>
      {children}
    </section>
  );
}

/** One card's Saqlash: busy while saving, "Saqlandi" once done, the refusal under it. */
function SaveRow({ save, patch, disabled }: { save: Save; patch: () => CoinPatch | null; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <Refusal error={save.error} />
      <div>
        <Button
          variant="primary"
          size="sm"
          disabled={disabled}
          state={save.isPending ? "busy" : save.isSuccess ? "done" : "idle"}
          busyLabel="Saqlanmoqda…"
          doneLabel="Saqlandi"
          onClick={() => {
            const body = patch();
            if (body) save.mutate(body);
          }}
        >
          Saqlash
        </Button>
      </div>
    </div>
  );
}

/** The points each earning pays, as typed; only the changed ones are sent. */
function changedPoints(rules: CoinRule[], typed: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rules) {
    const raw = typed[r.event];
    if (raw === undefined || raw === "") continue;
    const n = Number(raw);
    if (n !== r.points) out[r.event] = n;
  }
  return out;
}

function Attendance({ data, save }: { data: CoinSettings; save: Save }) {
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(data.attendance.map((r) => [r.event, String(r.points)])));
  const manage = data.can_manage;
  const blank = data.attendance.some((r) => !typed[r.event]);
  return (
    <Card title="Darsda ishtiroki uchun ballar soni">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {data.attendance.map((r) => (
          <Field key={r.event} label={r.label}>
            <TextInput
              inputMode="numeric"
              readOnly={!manage}
              suffix="ball"
              value={typed[r.event] ?? ""}
              onChange={(e) => { save.reset(); setTyped({ ...typed, [r.event]: digits(e.target.value) }); }}
            />
          </Field>
        ))}
        <Field label="Kelmagan" help="Kelmagan talabaga ball berilmaydi.">
          <TextInput readOnly suffix="ball" value="0" />
        </Field>
      </div>
      {manage ? (
        <SaveRow
          save={save}
          disabled={blank}
          patch={() => {
            const points = changedPoints(data.attendance, typed);
            return Object.keys(points).length ? { points } : null;
          }}
        />
      ) : null}
    </Card>
  );
}

function Reasons({ data, save }: { data: CoinSettings; save: Save }) {
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(data.reasons.map((r) => [r.event, String(r.points)])));
  const manage = data.can_manage;
  const blank = data.reasons.some((r) => !typed[r.event]);
  return (
    <Card title="Ball uchun sabablar">
      <div className="overflow-x-auto">
        <table className={LIST_TABLE}>
          <caption className="sr-only">Ball uchun sabablar</caption>
          <thead>
            <tr>
              <th scope="col" className={TH}>Sabab</th>
              <th scope="col" className={TH_R}>Ball</th>
              <th scope="col" className={TH}>XP</th>
            </tr>
          </thead>
          <tbody>
            {data.reasons.map((r) => (
              <tr key={r.event} className={TR}>
                <td className={TD}>{r.label}</td>
                <td className={cn(TD_R, "w-36")}>
                  {manage ? (
                    <TextInput
                      aria-label={`${r.label}: ball`}
                      inputMode="numeric"
                      className="text-right"
                      value={typed[r.event] ?? ""}
                      onChange={(e) => { save.reset(); setTyped({ ...typed, [r.event]: digits(e.target.value) }); }}
                    />
                  ) : (
                    uzNumber(r.points)
                  )}
                </td>
                <td className={TD}>
                  {r.grants_xp ? <Badge tone="positive">Beriladi</Badge> : <Badge tone="line">Berilmaydi</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {manage ? (
        <SaveRow
          save={save}
          disabled={blank}
          patch={() => {
            const points = changedPoints(data.reasons, typed);
            return Object.keys(points).length ? { points } : null;
          }}
        />
      ) : null}
    </Card>
  );
}

function Coins({ data, save }: { data: CoinSettings; save: Save }) {
  const [perCoin, setPerCoin] = useState(String(data.points_per_coin));
  const [step, setStep] = useState(String(data.support_group_step));
  const manage = data.can_manage;
  const alone = data.support_ladder[0] ?? 0;
  const ladder = data.support_ladder.map((n, i) => `${i + 1} ta talaba — ${n} ball`).join(", ");
  return (
    <Card title="Tanga sozlamalari">
      <Field label="1 tanga uchun necha ball" help={`Joriy mavsum: ${data.season}.`}>
        <TextInput inputMode="numeric" readOnly={!manage} suffix="ball" value={perCoin} onChange={(e) => { save.reset(); setPerCoin(digits(e.target.value)); }} />
      </Field>
      <Field
        label="Support: har bir qo'shimcha talaba uchun"
        help={`Yolg'iz ${alone} ball; ${data.support_group_max} tagacha talaba. Hozir: ${ladder}.`}
      >
        <TextInput inputMode="numeric" readOnly={!manage} suffix="ball" value={step} onChange={(e) => { save.reset(); setStep(digits(e.target.value)); }} />
      </Field>
      {manage ? (
        <SaveRow
          save={save}
          disabled={!perCoin || !step}
          patch={() => {
            const body: CoinPatch = {};
            if (Number(perCoin) !== data.points_per_coin) body.points_per_coin = Number(perCoin);
            if (Number(step) !== data.support_group_step) body.support_group_step = Number(step);
            return Object.keys(body).length ? body : null;
          }}
        />
      ) : null}
    </Card>
  );
}

export function CoinsPage() {
  const settings = useCoinSettings();
  // Held here, not in the cards: a card starts again when the saved numbers come back, and "Saqlandi" must outlive that.
  const saveAttendance = useSaveCoins();
  const saveReasons = useSaveCoins();
  const saveCoins = useSaveCoins();
  const header = (
    <header className="animate-ms-fade-in">
      <h1 className="text-ms-title text-ms-fg">Ball va tangalar</h1>
    </header>
  );
  if (settings.isLoading) return <div className="flex flex-col gap-5">{header}<LoadingState /></div>;
  if (settings.error || !settings.data)
    return (
      <div className="flex flex-col gap-5">
        {header}
        <ErrorState what="ball va tanga sozlamalari" onRetry={() => void settings.refetch()} />
      </div>
    );
  const data = settings.data;
  // Each card starts from the server's numbers and starts again when they change (after a save the screen is re-read).
  const key = (part: unknown) => JSON.stringify(part);
  return (
    <div className="flex flex-col gap-5">
      {header}
      <Attendance key={key(data.attendance)} data={data} save={saveAttendance} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Reasons key={key(data.reasons)} data={data} save={saveReasons} />
        <Coins key={key([data.points_per_coin, data.support_group_step, data.support_ladder])} data={data} save={saveCoins} />
      </div>
    </div>
  );
}

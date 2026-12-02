"use client";

import { Alert } from "./consoleKit";
import { money } from "./format";
import type { Forecast } from "./smsApi";

/**
 * Red, above every SMS tab, while the balance will not cover the next 24 hours (owner, 2026-11-01:
 * the panel only, no SMS or Telegram). 1 November's run met an empty balance with no warning; now
 * it is said the day before, with what the money is for.
 */
export function BalanceBanner({ forecast }: { forecast: Forecast }) {
  if (!forecast.short) return null;
  return (
    <Alert tone="danger">
      {`Balans ${money(forecast.balance)} keyingi 24 soatga yetmaydi (~${money(forecast.total)}): ` +
        `qarz eslatmalari ${money(forecast.debt)}, kampaniyalar ${money(forecast.campaigns)}, avtomatik SMS ${money(forecast.automations)}.`}
    </Alert>
  );
}

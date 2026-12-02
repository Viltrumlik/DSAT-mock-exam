"use client";

import { useState } from "react";

import { SearchField, buttonClass, signedAmount, uzMoney } from "@/features/console/ui";
import { formatApiErrorForToast } from "@/lib/apiError";
import { cn } from "@/lib/cn";

import { stampText } from "./format";
import type { SeatStatus, ToolboxPerson } from "./toolboxApi";
import { useMakeStudents, useSetBalance, useSignInLink, useToolboxGroups, useToolboxPeople } from "./toolboxHooks";
import { CARD, CONTROL, DoneLine, ErrorLine, LABEL, TD, TH } from "./ui";

/** The balances the toolbox offers with one click: none, one lesson, one so'm in debt. */
const BALANCE_PRESETS = [0, 38_500, -1] as const;

function TestStudentForm() {
  const groups = useToolboxGroups();
  const make = useMakeStudents();
  const [groupId, setGroupId] = useState("");
  const [status, setStatus] = useState<SeatStatus>("trial");
  const [firstPayment, setFirstPayment] = useState(false);
  const button = buttonClass({ variant: "secondary", size: "sm" });

  function submit(count: number) {
    if (!groupId) return;
    make.mutate({ classroom_id: Number(groupId), status, count, first_payment: status === "active" && firstPayment });
  }

  return (
    <section className={cn(CARD, "flex flex-col gap-3 p-4")} aria-labelledby="tb-student">
      <h2 id="tb-student" className="text-[15px] font-semibold text-ms-fg">Test talaba</h2>
      <p className="text-[14px] text-ms-fg-2">
        &laquo;Yangi talaba&raquo; bilan bir xil kod yaratadi: TEST ismi, to&apos;qima telefon raqami va ota-ona telefoni.
      </p>
      <label className={LABEL}>
        Guruh
        <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={CONTROL}>
          <option value="">Guruhni tanlang</option>
          {(groups.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-wrap gap-4 text-[14px] text-ms-fg">
        <legend className="mb-1 text-[13px] text-ms-fg-2">Holat</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="tb-status" checked={status === "trial"} onChange={() => setStatus("trial")} /> Demo
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="tb-status" checked={status === "active"} onChange={() => setStatus("active")} /> To&apos;lovchi
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" disabled={status !== "active"} checked={firstPayment} onChange={(e) => setFirstPayment(e.target.checked)} />
          Birinchi to&apos;lov
        </label>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!groupId || make.isPending} onClick={() => submit(1)} className={button}>{"Bittasini qo'shish"}</button>
        <button type="button" disabled={!groupId || make.isPending} onClick={() => submit(5)} className={button}>{"5 tasini qo'shish"}</button>
      </div>
      {make.error ? <ErrorLine>{formatApiErrorForToast(make.error)}</ErrorLine> : null}
      {make.data ? (
        <DoneLine>
          Yaratildi: {make.data.students.length} ta
          <ul className="mt-1">
            {make.data.students.map((s) => (
              <li key={s.id}>
                {s.name} — {s.phone}, ota-ona {s.parent_phone || "—"}
                {s.balance !== null ? `, balans ${signedAmount(s.balance)}` : ""}
              </li>
            ))}
          </ul>
        </DoneLine>
      ) : null}
    </section>
  );
}

function BalanceForm({ person }: { person: ToolboxPerson }) {
  const save = useSetBalance();
  const [target, setTarget] = useState("");
  const button = buttonClass({ variant: "secondary", size: "sm" });
  const send = (value: number) => save.mutate({ user_id: person.id, target: value });
  const typed = Number(target.replace(/[\s,]/g, "").replace("−", "-"));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        {BALANCE_PRESETS.map((value) => (
          <button key={value} type="button" disabled={save.isPending} onClick={() => send(value)} className={button}>
            {signedAmount(value)}
          </button>
        ))}
        <label className={LABEL}>
          Aniq balans
          <input inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} className={cn(CONTROL, "w-36")} />
        </label>
        <button
          type="button"
          disabled={save.isPending || !target.trim() || !Number.isInteger(typed)}
          onClick={() => send(typed)}
          className={button}
        >
          {"O'rnatish"}
        </button>
      </div>
      {save.error ? <ErrorLine>{formatApiErrorForToast(save.error)}</ErrorLine> : null}
      {save.data ? <DoneLine>Balans endi: {uzMoney(save.data.balance)}.</DoneLine> : null}
    </div>
  );
}

function SignInAs({ person }: { person: ToolboxPerson }) {
  const link = useSignInLink();
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={link.isPending}
        onClick={() => link.mutate(person.id)}
        className={buttonClass({ variant: "secondary", size: "sm" })}
      >
        Kirish havolasini yaratish
      </button>
      {link.error ? <ErrorLine>{formatApiErrorForToast(link.error)}</ErrorLine> : null}
      {link.data ? (
        <DoneLine>
          <a href={link.data.url} target="_blank" rel="noreferrer" className="font-semibold underline">
            {person.name} sifatida ochish
          </a>{" "}
          — bir marta ishlaydi, {stampText(link.data.expires_at)} gacha.
        </DoneLine>
      ) : null}
    </div>
  );
}

function PersonTools() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ id: number; tool: "balance" | "sign-in" } | null>(null);
  const people = useToolboxPeople(q);
  const button = buttonClass({ variant: "ghost", size: "sm" });
  const rows = q.trim().length >= 2 ? people.data ?? [] : [];

  return (
    <section className={cn(CARD, "flex flex-col gap-3 p-4")} aria-labelledby="tb-person">
      <h2 id="tb-person" className="text-[15px] font-semibold text-ms-fg">{"Balansni o'rnatish yoki boshqa odam sifatida kirish"}</h2>
      <SearchField value={q} placeholder="Ism yoki telefon" onSearch={setQ} />
      {people.error ? <ErrorLine>{formatApiErrorForToast(people.error)}</ErrorLine> : null}
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-ms-fg">
            <caption className="sr-only">Topilgan odamlar</caption>
            <thead>
              <tr>
                <th scope="col" className={TH}>Odam</th>
                <th scope="col" className={TH}>Lavozim</th>
                <th scope="col" className={cn(TH, "text-right")}>Balans</th>
                <th scope="col" className={cn(TH, "w-0")}><span className="sr-only">Amallar</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className={TD}>
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[13px] tabular-nums text-ms-fg-3">{p.phone || "—"}{p.frozen ? " · muzlatilgan" : ""}</div>
                    {open?.id === p.id ? (
                      <div className="mt-2">{open.tool === "balance" ? <BalanceForm person={p} /> : <SignInAs person={p} />}</div>
                    ) : null}
                  </td>
                  <td className={TD}>{p.role}</td>
                  <td className={cn(TD, "text-right tabular-nums")}>{p.balance === null ? "—" : signedAmount(p.balance)}</td>
                  <td className={cn(TD, "whitespace-nowrap")}>
                    <button type="button" disabled={p.balance === null} onClick={() => setOpen({ id: p.id, tool: "balance" })} className={button}>
                      {"Balansni o'rnatish"}
                    </button>
                    <button type="button" onClick={() => setOpen({ id: p.id, tool: "sign-in" })} className={button}>
                      Sifatida kirish
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[14px] text-ms-fg-2">{q.trim().length >= 2 ? "Hech kim topilmadi." : "Ismning ikki harfini yoki telefon raqamini yozing."}</p>
      )}
    </section>
  );
}

/** Test students, a balance set exactly, and a one-time "Sign in as" link. */
export function PeoplePanel() {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <TestStudentForm />
      <PersonTools />
    </div>
  );
}

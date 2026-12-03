"use client";

import { Switch } from "@/features/console/ui";
import { Refusal } from "@/features/finance/income/listParts";
import { P } from "@/features/ops/permissions";
import { useCan } from "@/features/ops/useCan";
import { OfficeList, OfficePage } from "./OfficeList";
import { officeApi, useOfficeWrite, usePaymentTypes, type PaymentTypeRow } from "./officeApi";

/**
 * /ops/settings/tolov-turlari — lc-up's "To'lov turlari" (s07): the three methods the centre's money is recorded with
 * (Bank hisobi, Plastik karta, Naqd pul), each "Tizim", and lc-up's switch: whether the take-payment, expense, salary
 * and income forms offer it. At least one stays on. lc-up's "To'lov turi qo'shish" is left out: the ledger, the Kassa
 * and the reports know exactly these three, so a fourth would be money nowhere could add up.
 */

type Row = PaymentTypeRow & { id: string };

export function PaymentTypesPage() {
  const query = usePaymentTypes();
  const can = useCan();
  const manage = can(P.manageStaff);
  const change = useOfficeWrite(({ key, active }: { key: string; active: boolean }) => officeApi.switchPaymentType(key, active));

  return (
    <OfficePage
      title="To'lov turlari"
      note="O'chirilgan to'lov turi to'lov, xarajat, ish haqi va daromad formalarida ko'rinmaydi. Avval yozilgan to'lovlar o'zgarmaydi."
      query={query}
      what="to'lov turlari"
    >
      {() => {
        const rows: Row[] = query.data!.rows.map((r) => ({ ...r, id: r.key }));
        const onCount = rows.filter((r) => r.active).length;
        return (
          <OfficeList<Row>
            label="Mavjud to'lov turlari"
            title="Mavjud to'lov turlari"
            rows={rows}
            nameOf={(r) => r.label}
            manage={manage}
            columns={[
              { head: "Nomi", render: (r) => <span className="font-semibold">{r.label}</span> },
              { head: "Turi", render: (r) => (r.system ? "Tizim" : "Qo'shilgan") },
              {
                head: "Holati",
                className: "w-48",
                render: (r) => (
                  <Switch
                    checked={r.active}
                    onChange={(next) => change.mutate({ key: r.key, active: next })}
                    busy={change.isPending && change.variables?.key === r.key}
                    label={<span className="sr-only">{r.active ? `${r.label}: yoqilgan` : `${r.label}: o'chirilgan`}</span>}
                    disabledReason={
                      !manage
                        ? "Faqat rahbar o'zgartiradi"
                        : r.active && onCount <= 1
                          ? "Kamida bitta to'lov turi yoqilgan bo'lishi kerak"
                          : undefined
                    }
                  />
                ),
              },
            ]}
          >
            <Refusal error={change.error} />
          </OfficeList>
        );
      }}
    </OfficePage>
  );
}

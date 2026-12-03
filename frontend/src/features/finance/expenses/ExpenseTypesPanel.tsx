"use client";

import { LoadError, Loading } from "../FinancePanels";
import { useAddCategory, useChangeCategory, useExpenseMeta } from "../expensesApi";
import { NamedList } from "../income/NamedList";

/**
 * Xarajatlar › Xarajat turlari (lc-up's third tab): the expense categories as lc-up's two-column list, with the
 * existing category management — add, rename, archive (never delete). Kept here before the cutover too.
 */
export function ExpenseTypesPanel() {
  const meta = useExpenseMeta();
  const add = useAddCategory();
  const rename = useChangeCategory();
  const retire = useChangeCategory();

  if (meta.isLoading) return <Loading />;
  if (meta.error || !meta.data) return <LoadError what="Xatolik yuz berdi: xarajat turlari yuklanmadi." error={meta.error} onRetry={() => void meta.refetch()} />;

  return (
    <NamedList
      label="Xarajat turlari"
      title="Xarajat turlari"
      addLabel="Xarajat turi qo'shish"
      usedNoun="xarajat"
      manage={meta.data.can_manage}
      rows={meta.data.categories}
      add={{ ...add, run: (name, done) => add.mutate(name, { onSuccess: done }) }}
      rename={{ ...rename, run: (id, name, done) => rename.mutate({ id, name }, { onSuccess: done }) }}
      retire={{ ...retire, run: (id, retired) => retire.mutate({ id, retired }) }}
    />
  );
}

"use client";

import { LoadError, Loading } from "../FinancePanels";
import { useAddProductType, useChangeProductType, useMoliyaMeta, useProductTypes } from "../api/income";
import { NamedList } from "./NamedList";

/**
 * Qo'shimcha daromadlar › Mahsulot turi (lc-up's two-column "Mahsulot turlari ro'yhati": Junior english, Middle
 * english, Foundation math, Junior math, Middle math). Kept here before the cutover too.
 */
export function ProductTypesPanel() {
  const meta = useMoliyaMeta();
  const types = useProductTypes();
  const add = useAddProductType();
  const change = useChangeProductType();
  // Renaming and archiving are one PATCH, but each keeps its own refusal where it was asked.
  const retire = useChangeProductType();

  if (meta.isLoading || types.isLoading) return <Loading />;
  if (meta.error || !meta.data) return <LoadError error={meta.error} onRetry={() => void meta.refetch()} />;
  if (types.error || !types.data) {
    return <LoadError what="Xatolik yuz berdi: mahsulot turlari yuklanmadi." error={types.error} onRetry={() => void types.refetch()} />;
  }

  return (
    <NamedList
      label="Mahsulot turlari"
      title="Mahsulot turlari ro'yhati"
      addLabel="Mahsulot turi qo'shish"
      usedNoun="mahsulot"
      manage={meta.data.can_manage}
      rows={types.data.map((t) => ({ id: t.id, name: t.name, retired: t.retired, used: t.products }))}
      add={{ ...add, run: (name, done) => add.mutate(name, { onSuccess: done }) }}
      rename={{ ...change, run: (id, name, done) => change.mutate({ id, name }, { onSuccess: done }) }}
      retire={{ ...retire, run: (id, retired) => retire.mutate({ id, retired }) }}
    />
  );
}

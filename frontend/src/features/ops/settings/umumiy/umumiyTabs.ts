/**
 * Sozlamalar › Umumiy sozlamalar's tabs (lc-up's "Tizim sozlamalari" and "Ma'lumotlar"; lc-up's third, "Logotip", is
 * not kept: the centre has no logo setting here). Apart from the page, so the console's map can list them.
 */

export type UmumiyTab = "tizim" | "malumotlar";

export const UMUMIY_TAB_IDS: readonly UmumiyTab[] = ["tizim", "malumotlar"];

export const UMUMIY_TAB_LABEL: Record<UmumiyTab, string> = {
  tizim: "Tizim sozlamalari",
  malumotlar: "Ma'lumotlar",
};

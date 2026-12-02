/**
 * "Excelga eksport qilish" (lc-up's button at a list's bottom right): the rows on screen as a CSV file Excel opens
 * directly. A UTF-8 BOM makes Excel read the Uzbek letters right, and ";" is the separator Excel expects where the
 * decimal mark is a comma.
 */
export type CsvColumn<Row> = { head: string; value: (row: Row) => string | number | null | undefined };

function cell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv<Row>(rows: readonly Row[], columns: readonly CsvColumn<Row>[]): string {
  const lines = [columns.map((c) => cell(c.head)).join(";")];
  for (const row of rows) lines.push(columns.map((c) => cell(c.value(row))).join(";"));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** Saves the rows as `<name>.csv`. */
export function downloadCsv<Row>(name: string, rows: readonly Row[], columns: readonly CsvColumn<Row>[]): void {
  const blob = new Blob([toCsv(rows, columns)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

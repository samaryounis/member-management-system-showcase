/**
 * CSV helpers (SPEC §12). Pure: unit-tested.
 * - parseCsv: RFC 4180 (quoted fields, "" escapes, CRLF/LF, leading BOM), comma or semicolon (Excel in some locales).
 * - toCsv: UTF-8 with BOM (so Excel shows Arabic correctly) and formula-injection protection.
 */

export const CSV_BOM = "﻿";

/** Cells starting with these make spreadsheet apps evaluate a formula (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** One cell: neutralize formulas with a leading `'`, then quote when needed. */
export function escapeCsvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return CSV_BOM + rows.map((r) => r.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}

export class CsvParseError extends Error {}

export interface CsvRow {
  /** row number as Excel shows it (blank rows count, a cell with line breaks is one row) */
  row: number;
  cells: string[];
}

/** Parse CSV text into rows of trimmed cells. Blank rows are dropped. Throws CsvParseError on an unclosed quote. */
export function parseCsv(input: string): string[][] {
  return parseCsvRows(input).map((r) => r.cells);
}

/** Same, with the real row numbers, for messages about one row. */
export function parseCsvRows(input: string): CsvRow[] {
  const text = input.startsWith(CSV_BOM) ? input.slice(1) : input;
  // The first line with a separator decides it (a formation sheet may start with a title line that has none).
  const firstLine = text.split(/\r?\n/).find((l) => l.includes(",") || l.includes(";")) ?? "";
  const sep = !firstLine.includes(",") && firstLine.includes(";") ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (quoted) throw new CsvParseError("علامة تنصيص غير مغلقة في الملف");
  if (cell !== "" || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.map((cells, i) => ({ row: i + 1, cells })).filter((r) => r.cells.some((c) => c !== ""));
}

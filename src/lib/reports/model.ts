/**
 * Format-neutral report model. Every export (CSV, XLSX, PDF) renders this same structure, so the
 * three formats can never disagree. Money cells are exact decimal strings ("1234.50"), never floats.
 */
export type Cell = string;

export interface Column {
  header: string;
  /** Right-aligned, written as a number in spreadsheets. */
  money?: boolean;
}

export interface Section {
  name: string;
  columns: Column[];
  rows: Cell[][];
}

export interface Report {
  title: string;
  subtitle: string;
  currency: string;
  generatedAt: string;
  sections: Section[];
}

/** Spreadsheet apps execute cells starting with = + - @ (CSV/formula injection). Neutralise text cells. */
export function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/** One CSV per section is the honest shape; this joins them with a blank line and a section title. */
export function toCsv(report: Report): string {
  const lines: string[] = [csvCell(safeText(report.title)), csvCell(report.subtitle), ""];
  for (const s of report.sections) {
    lines.push(csvCell(s.name));
    lines.push(s.columns.map((c) => csvCell(c.header)).join(","));
    for (const row of s.rows) lines.push(row.map((v, i) => csvCell(s.columns[i]?.money ? v : safeText(v))).join(","));
    lines.push("");
  }
  return "﻿" + lines.join("\r\n");
}

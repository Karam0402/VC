import { saveBlob } from "./download";

type Cell = string | number | boolean | null | undefined;

/** RFC 4180 CSV. Cells that start with = + - @ are prefixed with ' so spreadsheet apps don't run them as formulas. */
export function toCsv(header: string[], rows: Cell[][]): string {
  const esc = (v: Cell) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

/** Fetches every page (100 rows at a time, up to `limit` rows) and saves a CSV with a BOM so Excel reads ₹ and Hindi names correctly. */
export async function exportPages<T>(
  fetchPage: (page: number) => Promise<{ data: T[]; meta: { totalPages: number } }>,
  header: string[],
  row: (item: T) => Cell[],
  filename: string,
  limit = 10_000,
) {
  const items: T[] = [];
  for (let page = 1; items.length < limit; page++) {
    const r = await fetchPage(page);
    items.push(...r.data);
    if (page >= r.meta.totalPages) break;
  }
  saveBlob(new Blob(["﻿", toCsv(header, items.slice(0, limit).map(row))], { type: "text/csv;charset=utf-8" }), filename);
  return items.length;
}

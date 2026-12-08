import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type CellType = "text" | "number" | "money" | "percent" | "date";
export type Cell = string | number | null | undefined;

export interface ReportColumn {
  key: string;
  label: string;
  type: CellType;
}

export interface ReportSection {
  title: string;
  columns: ReportColumn[];
  rows: Array<Record<string, Cell>>;
  totals?: Record<string, Cell>;
}

/** One shape for every report, so the screen, CSV, Excel and PDF all show the same numbers. */
export interface Report {
  key: string;
  title: string;
  from: string;
  to: string;
  groupBy: string;
  generatedAt: string;
  branch: string | null;
  summary: Array<{ label: string; value: Cell; type: CellType; hint?: string }>;
  sections: ReportSection[];
  notes: string[];
}

const fmtMoney = (v: Cell) => (v === null || v === "" ? "" : Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
function cellText(v: Cell, type: CellType): string {
  if (v === null || v === undefined) return "";
  if (type === "money") return fmtMoney(v);
  if (type === "percent") return `${Number(v).toFixed(1)}%`;
  if (type === "number") return Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 });
  return String(v);
}

// ---------------------------------------------------------------------- CSV

/** Quote when needed, and stop text that looks like a formula from running in a spreadsheet. */
function csvCell(v: Cell, type: CellType | "label" = "text"): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if ((type === "text" || type === "label" || type === "date") && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Spreadsheet-safe CSV: raw numbers (no thousands separators), sections one after another. */
export function toCsv(r: Report): string {
  const lines: string[] = [csvCell(r.title), csvCell(`${r.from} to ${r.to}${r.branch ? ` · ${r.branch}` : ""}`), ""];
  for (const s of r.summary) lines.push([csvCell(s.label), csvCell(s.value, s.type)].join(","));
  for (const sec of r.sections) {
    lines.push("", csvCell(sec.title), sec.columns.map((c) => csvCell(c.label)).join(","));
    for (const row of [...sec.rows, ...(sec.totals ? [sec.totals] : [])]) lines.push(sec.columns.map((c) => csvCell(row[c.key] ?? null, c.type)).join(","));
  }
  for (const n of r.notes) lines.push("", csvCell(n));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// --------------------------------------------------------------------- Excel

export async function toXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Food & Bakery ERP";
  wb.created = new Date(r.generatedAt);
  const ws = wb.addWorksheet(r.title.slice(0, 31));
  ws.addRow([r.title]).font = { bold: true, size: 14 };
  ws.addRow([`${r.from} to ${r.to}${r.branch ? ` · ${r.branch}` : ""}`]).font = { color: { argb: "FF6B6B6B" } };
  ws.addRow([]);
  for (const s of r.summary) {
    const row = ws.addRow([s.label, s.value == null ? null : s.type === "text" ? s.value : Number(s.value)]);
    if (s.type === "money") row.getCell(2).numFmt = "#,##,##0.00";
    row.getCell(1).font = { color: { argb: "FF6B6B6B" } };
  }
  const widths: number[] = [];
  for (const sec of r.sections) {
    ws.addRow([]);
    ws.addRow([sec.title]).font = { bold: true, size: 12 };
    const head = ws.addRow(sec.columns.map((c) => c.label));
    head.font = { bold: true };
    head.eachCell((c) => (c.border = { bottom: { style: "thin" } }));
    const put = (data: Record<string, Cell>, bold = false) => {
      const row = ws.addRow(sec.columns.map((c) => (data[c.key] === null || data[c.key] === undefined ? null : c.type === "text" || c.type === "date" ? String(data[c.key]) : Number(data[c.key]))));
      sec.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        if (c.type === "money") cell.numFmt = "#,##,##0.00";
        if (c.type === "percent") cell.numFmt = '0.0"%"';
        widths[i] = Math.max(widths[i] ?? 10, Math.min(40, String(data[c.key] ?? "").length + 2), c.label.length + 2);
      });
      if (bold) row.font = { bold: true };
    };
    sec.rows.forEach((row) => put(row));
    if (sec.totals) put(sec.totals, true);
  }
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  if (r.notes.length) {
    ws.addRow([]);
    for (const n of r.notes) ws.addRow([n]).font = { italic: true, color: { argb: "FF6B6B6B" } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ----------------------------------------------------------------------- PDF

/** Helvetica can't draw ₹ or non-Latin text: keep PDFs to plain characters. */
const plain = (s: string) => s.replace(/₹/g, "Rs.").replace(/[–—·]/g, "-").replace(/[^\x20-\x7E]/g, "?");

export async function toPdf(r: Report, business: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(plain(r.title));
  doc.setProducer("Food & Bakery ERP");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 842; // A4 landscape
  const H = 595;
  const M = 36;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const grey = rgb(0.42, 0.42, 0.42);
  const text = (s: string, x: number, size = 9, f: PDFFont = font, color = rgb(0.1, 0.1, 0.1)) => page.drawText(plain(s), { x, y, size, font: f, color });
  const newPage = () => {
    page = doc.addPage([W, H]);
    y = H - M;
  };
  const need = (h: number) => {
    if (y - h < M + 14) newPage();
  };

  text(business, M, 10, bold, grey);
  y -= 20;
  text(r.title, M, 16, bold);
  y -= 16;
  text(`${r.from} to ${r.to}${r.branch ? ` · ${r.branch}` : ""} · generated ${r.generatedAt.slice(0, 16).replace("T", " ")} UTC`, M, 9, font, grey);
  y -= 22;
  if (r.summary.length) {
    const colW = (W - 2 * M) / Math.min(4, r.summary.length);
    r.summary.forEach((s, i) => {
      if (i > 0 && i % 4 === 0) y -= 34;
      const x = M + (i % 4) * colW;
      page.drawText(plain(s.label), { x, y, size: 8, font, color: grey });
      page.drawText(plain(s.type === "money" ? `Rs. ${cellText(s.value, s.type)}` : cellText(s.value, s.type)), { x, y: y - 14, size: 12, font: bold });
    });
    y -= 42;
  }
  for (const sec of r.sections) {
    need(48);
    text(sec.title, M, 11, bold);
    y -= 16;
    // Text columns take what is left after fixed-width number columns.
    const numW = 78;
    const nums = sec.columns.filter((c) => c.type !== "text").length;
    const texts = sec.columns.length - nums;
    const textW = texts ? Math.max(80, (W - 2 * M - nums * numW) / texts) : 0;
    const xs: number[] = [];
    let x = M;
    for (const c of sec.columns) {
      xs.push(x);
      x += c.type === "text" ? textW : numW;
    }
    const fit = (s: string, w: number, f: PDFFont, size: number) => {
      let out = plain(s);
      while (out.length > 1 && f.widthOfTextAtSize(out, size) > w - 6) out = `${out.slice(0, -2)}.`;
      return out;
    };
    const drawRow = (row: Record<string, Cell>, f: PDFFont, header = false) => {
      need(14);
      sec.columns.forEach((c, i) => {
        const w = c.type === "text" ? textW : numW;
        const s = header ? c.label : cellText(row[c.key] ?? null, c.type);
        const t = fit(s, w, f, 8);
        const right = c.type !== "text" && c.type !== "date";
        page.drawText(t, { x: right ? xs[i]! + w - 6 - f.widthOfTextAtSize(t, 8) : xs[i]!, y, size: 8, font: f, color: header ? grey : rgb(0.1, 0.1, 0.1) });
      });
      y -= 12;
    };
    drawRow({}, bold, true);
    page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.5, color: grey });
    for (const row of sec.rows) drawRow(row, font);
    if (!sec.rows.length) {
      text("Nothing in this period.", M, 8, font, grey);
      y -= 12;
    }
    if (sec.totals) {
      page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.5, color: grey });
      drawRow(sec.totals, bold);
    }
    y -= 12;
  }
  for (const n of r.notes) {
    need(12);
    text(n, M, 8, font, grey);
    y -= 11;
  }
  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(`Page ${i + 1} of ${pages.length}`, { x: W - M - 60, y: 20, size: 8, font, color: grey }));
  return doc.save();
}

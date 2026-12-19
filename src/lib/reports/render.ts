import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { safeText, type Report } from "./model";

export async function toXlsx(report: Report): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TripFund";
  for (const s of report.sections) {
    // Sheet names: max 31 chars, no []:*?/\
    const ws = wb.addWorksheet(s.name.replace(/[[\]:*?/\\]/g, "").slice(0, 31) || "Sheet");
    ws.addRow([safeText(report.title)]).font = { bold: true, size: 14 };
    ws.addRow([`${report.subtitle} · ${report.currency} · generated ${report.generatedAt}`]);
    ws.addRow([]);
    const head = ws.addRow(s.columns.map((c) => c.header));
    head.font = { bold: true };
    s.rows.forEach((r) => {
      // Money cells are 2dp decimals (max 14 digits), exactly representable well inside double precision for display.
      ws.addRow(r.map((v, i) => (s.columns[i]?.money && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : safeText(v))));
    });
    s.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = Math.max(14, c.header.length + 4);
      if (c.money) col.numFmt = "#,##0.00";
    });
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// pdf-lib's standard fonts only encode WinAnsi; replace anything else rather than crash on e.g. Sinhala names.
const winAnsi = (s: string) => s.replace(/[^\x20-\x7E -ÿ]/g, "?");

export async function toPdf(report: Report): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 40, LH = 14;
  let page = pdf.addPage([W, H]);
  let y = H - M;

  const ensure = (h: number) => {
    if (y - h < M) { page = pdf.addPage([W, H]); y = H - M; }
  };
  const text = (t: string, x: number, f: PDFFont, size: number, maxW?: number, right = false) => {
    let s = winAnsi(t);
    if (maxW) while (s.length > 1 && f.widthOfTextAtSize(s, size) > maxW) s = s.slice(0, -1);
    const dx = right ? x - f.widthOfTextAtSize(s, size) : x;
    page.drawText(s, { x: dx, y, size, font: f, color: rgb(0.1, 0.1, 0.12) });
  };

  text(report.title, M, bold, 16); y -= 20;
  text(`${report.subtitle}  |  ${report.currency}  |  generated ${report.generatedAt}`, M, font, 9); y -= 24;

  for (const s of report.sections) {
    ensure(LH * 3);
    text(s.name, M, bold, 12); y -= LH + 4;
    const n = s.columns.length;
    const colW = (W - 2 * M) / n;
    const header = () => { s.columns.forEach((c, i) => text(c.header, c.money ? M + colW * (i + 1) - 4 : M + colW * i, bold, 8, colW - 6, !!c.money)); y -= LH; };
    header();
    for (const r of s.rows) {
      if (y - LH < M) { page = pdf.addPage([W, H]); y = H - M; header(); }
      r.forEach((v, i) => text(v, s.columns[i]?.money ? M + colW * (i + 1) - 4 : M + colW * i, font, 8, colW - 6, !!s.columns[i]?.money));
      y -= LH;
    }
    y -= LH;
  }
  return pdf.save();
}

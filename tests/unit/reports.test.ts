import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { safeText, toCsv, type Report } from "@/lib/reports/model";
import { toPdf, toXlsx } from "@/lib/reports/render";

const report: Report = {
  title: "=Evil trip", subtitle: "Kandy", currency: "LKR", generatedAt: "2026-12-19 08:00 UTC",
  sections: [{
    name: "Participants",
    columns: [{ header: "Name" }, { header: "Net", money: true }],
    rows: [["Asanka, \"A\"", "15000.00"], ["+cmd|calc", "-0.01"], ["සුනිල්", "0.10"]],
  }],
};

describe("reports", () => {
  it("neutralises spreadsheet formula injection in text but never in money", () => {
    expect(safeText("=1+1")).toBe("'=1+1");
    expect(safeText("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(safeText("Normal")).toBe("Normal");
    const csv = toCsv(report);
    expect(csv).toContain("'=Evil trip");
    expect(csv).toContain("'+cmd|calc"); // text cell is prefixed
    expect(csv).toContain("-0.01"); // negative money untouched
  });
  it("quotes commas and quotes in CSV", () => {
    expect(toCsv(report)).toContain('"Asanka, ""A"""');
  });
  it("writes a readable xlsx with numeric money cells", async () => {
    const buf = await toXlsx(report);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Participants")!;
    expect(ws.getRow(5).getCell(2).value).toBe(15000);
    expect(ws.getRow(6).getCell(2).value).toBe(-0.01);
    expect(ws.getRow(1).getCell(1).value).toBe("'=Evil trip");
  });
  it("writes a pdf even for non-Latin text, and paginates long tables", async () => {
    const long: Report = { ...report, sections: [{ ...report.sections[0], rows: Array.from({ length: 200 }, (_, i) => [`P${i}`, "1.00"]) }] };
    const bytes = await toPdf(long);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(2);
    expect((await toPdf(report)).length).toBeGreaterThan(500);
  });
});

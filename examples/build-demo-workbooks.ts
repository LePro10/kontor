/**
 * Builds demo workbooks into ./out from JSON operations only:
 * budget, financial model, KPI dashboard (charts), project tracker, invoice, a data table and a feature tour.
 * Run: npx tsc -b && node examples/dist/build-demo-workbooks.js
 */
import { Workbook, execute, lintWorkbook } from "@kontor/xlsx";
import { mkdirSync, writeFileSync } from "node:fs";


const out = new URL("../../out/", import.meta.url);
mkdirSync(out, { recursive: true });

const regions = ["North", "South", "East", "West"];
const products = ["Basic", "Plus", "Pro"];
const orders = Array.from({ length: 60 }, (_, i) => {
  const units = 5 + ((i * 7) % 23);
  const price = [49, 89, 149][i % 3]!;
  const month = 1 + (i % 12);
  return [`2026-${String(month).padStart(2, "0")}-${String(1 + ((i * 5) % 27)).padStart(2, "0")}`, `C-${1000 + i}`, regions[i % 4]!, products[i % 3]!, units, price, units * price];
});

const books: { file: string; ops: unknown[] }[] = [
  {
    file: "demo-budget.xlsx",
    ops: [
      { op: "workbook.create", theme: "swiss", lang: "en-US", title: "Department budget 2026", seed: 3 },
      { op: "archetype.apply", name: "budget", content: { title: "Department budget 2026", subtitle: "Marketing & Operations · in USD · blue cells are inputs" } },
    ],
  },
  {
    file: "demo-financial-model.xlsx",
    ops: [
      { op: "workbook.create", theme: "editorial", lang: "de-DE", currency: "EUR", title: "Finanzmodell", seed: 2 },
      { op: "archetype.apply", name: "financial-model", content: { title: "Three-year plan · Kontor GmbH", revenue: 2400000, growth: 0.22 } },
    ],
  },
  {
    file: "demo-kpi-dashboard.xlsx",
    ops: [
      { op: "workbook.create", theme: "terra", lang: "en-GB", title: "Sales dashboard", seed: 5 },
      { op: "archetype.apply", name: "kpi-dashboard", content: { title: "Sales dashboard 2026" } },
    ],
  },
  {
    file: "demo-project-tracker.xlsx",
    ops: [
      { op: "workbook.create", theme: "midnight", title: "Project plan", seed: 4 },
      { op: "archetype.apply", name: "project-tracker", content: { title: "Website relaunch" } },
    ],
  },
  {
    file: "demo-invoice.xlsx",
    ops: [
      { op: "workbook.create", theme: "editorial", lang: "de-DE", currency: "EUR", title: "Rechnung", seed: 1 },
      { op: "archetype.apply", name: "invoice" },
    ],
  },
  {
    file: "demo-data-table.xlsx",
    ops: [
      { op: "workbook.create", theme: "swiss", title: "Orders", seed: 6 },
      { op: "archetype.apply", name: "data-table", content: { title: "Orders 2026", name: "Orders", columns: ["Date", "Customer", "Region", "Product", "Units", "Price", "Revenue"], rows: orders, formats: { Price: "currency0", Revenue: "currency0" } } },
      { op: "conditionalFormat.add", range: "G4:G63", rule: { type: "dataBar" } },
    ],
  },
  {
    // Every feature once, for checking in Excel and Google Sheets (notes, threaded comment, all chart types, rules).
    file: "demo-features.xlsx",
    ops: [
      { op: "workbook.create", theme: "terra", lang: "de-DE", currency: "EUR", sheets: ["Inputs", "Sales"], seed: 8 },
      { op: "cells.set", sheet: "Inputs", at: "A1", values: [["Assumption", "Value"], ["Tax rate", 0.19], ["Growth", 0.05], ["Start", "2026-01-01"]] },
      { op: "cells.format", sheet: "Inputs", range: "A1:B1", style: "Header" },
      { op: "cells.format", sheet: "Inputs", range: "B2:B4", style: "Input" },
      { op: "cells.format", sheet: "Inputs", range: "B2:B3", numberFormat: "percent1" },
      { op: "name.define", name: "TaxRate", ref: "Inputs!B2" },
      { op: "validation.add", sheet: "Inputs", range: "B3", type: "decimal", min: 0, max: 1, prompt: "0 to 100 %" },
      { op: "validation.add", sheet: "Inputs", range: "B4", type: "date", min: "2026-01-01", max: "2030-12-31" },
      { op: "cells.set", sheet: "Inputs", at: "D1", values: [["Status"], ["Open"]] },
      { op: "cells.format", sheet: "Inputs", range: "D1", style: "Header" },
      { op: "cells.format", sheet: "Inputs", range: "D2", style: "Input" },
      { op: "validation.add", sheet: "Inputs", range: "D2", type: "list", values: ["Open", "Done", "Blocked"] },
      { op: "comment.add", sheet: "Inputs", cell: "B2", text: "Check the rate with finance.", threaded: true, author: "Anna", date: "2026-11-20T10:00:00.00" },
      { op: "columns.autofit", sheet: "Inputs" },
      { op: "cells.set", sheet: "Sales", at: "A1", values: [["Month", "Units", "Price", "Net", "Gross"], ...["Jan", "Feb", "Mar", "Apr", "May", "Jun"].map((m, i) => [m, 100 + i * 7, 9.5 + (i % 3), "=[@Units]*[@Price]", "=[@Net]*(1+TaxRate)"])] },
      { op: "table.add", sheet: "Sales", range: "A1:E7", name: "Sales", totals: { Units: "sum", Net: "sum", Gross: "sum" } },
      { op: "cells.format", sheet: "Sales", range: "C2:E8", numberFormat: "currency" },
      { op: "freeze", sheet: "Sales", rows: 1 },
      { op: "conditionalFormat.add", sheet: "Sales", range: "B2:B7", rule: { type: "dataBar" } },
      { op: "conditionalFormat.add", sheet: "Sales", range: "D2:D7", rule: { type: "colorScale" } },
      { op: "conditionalFormat.add", sheet: "Sales", range: "E2:E7", rule: { type: "iconSet", icons: "3Arrows" } },
      { op: "conditionalFormat.add", sheet: "Sales", range: "C2:C7", rule: { type: "cellIs", operator: "greaterThan", value: 10, format: { bold: true } } },
      { op: "columns.autofit", sheet: "Sales", min: 10 },
      { op: "comment.add", sheet: "Sales", cell: "B1", text: "Units from the ERP export." },
      { op: "chart.add", sheet: "Sales", type: "column", data: "A1:B7", at: "G2", width: 320, height: 200, title: "Units" },
      { op: "chart.add", sheet: "Sales", type: "combo", categories: "A2:A7", series: [{ values: "B2:B7", name: "B1" }, { values: "D2:D7", name: "D1", type: "line", secondary: true }], at: "M2", width: 320, height: 200, title: "Units and net (2nd axis)" },
      { op: "chart.add", sheet: "Sales", type: "donut", data: "A1:B7", at: "G17", width: 320, height: 200, title: "Units by month" },
      { op: "chart.add", sheet: "Sales", type: "scatter", series: [{ x: "B2:B7", values: "D2:D7", name: "Units vs. net" }], at: "M17", width: 320, height: 200, title: "Scatter", xTitle: "Units", yTitle: "Net" },
      { op: "chart.add", sheet: "Sales", type: "area", data: "A1:C7", at: "G32", width: 320, height: 200, stacked: true, title: "Stacked area" },
      { op: "chart.add", sheet: "Sales", type: "pie", data: "A1:B7", at: "M32", width: 320, height: 200, title: "Pie", labels: true },
      { op: "print.setup", sheet: "Sales", orientation: "landscape", fitToWidth: 1, titleRows: "1:1", footer: { center: "Page {page} of {pages}" } },
      { op: "sheet.add", name: "Summary", position: 1, tabColor: "accent2" },
      { op: "cells.set", at: "A1", values: [["Net total", "=SUM(Sales[Net])"], ["Gross total", "=Sales[[#Totals],[Gross]]"]] },
      { op: "cells.set", at: "D1", values: [["Months", "=ROWS(Sales[Month])"]] },
      { op: "cells.format", range: "B1:B2", style: "Output", numberFormat: "currency" },
      { op: "cells.format", range: "E1", style: "Output" },
      { op: "columns.autofit", min: 12 },
      { op: "sheet.setView", gridlines: false },
    ],
  },
];

let failed = false;
for (const { file, ops } of books) {
  const book = Workbook.empty();
  const result = execute(book, ops);
  if (!result.ok) {
    console.error(`${file}: ${result.error?.message} ${result.error?.hint ?? ""}`);
    failed = true;
    continue;
  }
  const findings = lintWorkbook(book);
  const errors = findings.filter((f) => f.severity === "error");
  writeFileSync(new URL(file, out), book.save());
  console.log(`${file}: ${book.sheets().map((s) => s.name).join(", ")} · lint ${errors.length} error(s), ${findings.length - errors.length} other finding(s)`);
  for (const f of findings) console.log(`  ${f.severity} ${f.rule}: ${f.message}`);
  if (errors.length) failed = true;
}
process.exit(failed ? 1 : 0);

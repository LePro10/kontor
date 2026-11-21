/**
 * Workbook archetypes: complete, analyst-style workbooks built only from operations. Each has
 * input cells (style Input), calculations (live formulas) and outputs, frozen headers and clean
 * number formats. A seed varies table style, title treatment and accents.
 */
import { KontorError, hashSeed, seededRandom } from "@kontor/core";
import { z } from "zod";
import { colName } from "./addr.js";
import { op } from "./opdef.js";

type Op = Record<string, unknown> & { op: string };

interface Look {
  table: string;
  accent: "accent1" | "accent2";
  title: "rule" | "band" | "plain";
}

function look(seed: number, name: string, variant?: number): { look: Look; variant: number } {
  const looks: Look[] = [
    { table: "TableStyleMedium2", accent: "accent1", title: "rule" },
    { table: "TableStyleLight9", accent: "accent1", title: "plain" },
    { table: "TableStyleMedium3", accent: "accent2", title: "band" },
    { table: "TableStyleLight10", accent: "accent2", title: "rule" },
  ];
  const v = variant ?? Math.floor(seededRandom(hashSeed(seed, name))() * looks.length);
  return { look: looks[v % looks.length]!, variant: v % looks.length };
}

/** Title (row 1) and subtitle (row 2) across `width` columns. */
function title(sheet: string, text: string, subtitle: string | undefined, width: number, l: Look): Op[] {
  const last = colName(width - 1);
  const ops: Op[] = [
    { op: "cells.set", sheet, at: "A1", value: text, format: { style: "Title" } },
    { op: "rows.setHeight", sheet, rows: 1, height: 30 },
  ];
  if (subtitle) ops.push({ op: "cells.set", sheet, at: "A2", value: subtitle, format: { style: "Note" } });
  if (l.title === "rule") ops.push({ op: "cells.format", sheet, range: `A1:${last}1`, border: { bottom: "medium", color: l.accent }, valign: "center" });
  if (l.title === "band") ops.push({ op: "cells.format", sheet, range: `A1:${last}1`, fill: { color: l.accent, tint: 0.85 }, valign: "center" });
  if (l.title === "plain") ops.push({ op: "cells.format", sheet, range: `A1:${last}1`, valign: "center" });
  return ops;
}

// ── budget ──────────────────────────────────────────────────────────────────

const Budget = z.strictObject({
  title: z.string().default("Budget"),
  subtitle: z.string().optional(),
  sheet: z.string().default("Budget"),
  lines: z
    .array(z.strictObject({ category: z.string(), budget: z.number(), actual: z.number().nullable().optional() }))
    .min(1)
    .default([
      { category: "Salaries", budget: 420000, actual: 431500 },
      { category: "Rent", budget: 96000, actual: 96000 },
      { category: "Marketing", budget: 60000, actual: 48250 },
      { category: "Software", budget: 24000, actual: 27900 },
      { category: "Travel", budget: 18000, actual: 11400 },
      { category: "Training", budget: 12000, actual: 9800 },
      { category: "Office supplies", budget: 6000, actual: 6350 },
    ]),
  chart: z.boolean().default(true),
});

function budget(c: z.output<typeof Budget>, l: Look): Op[] {
  const s = c.sheet;
  const n = c.lines.length;
  const first = 5;
  const last = first + n - 1;
  const total = last + 1;
  const sum = total + 2;
  const ops: Op[] = [
    { op: "sheet.add", name: s, position: 1 },
    ...title(s, c.title, c.subtitle ?? "Blue cells are inputs; everything else is calculated.", 5, l),
    { op: "cells.set", sheet: s, at: `A${first - 1}`, values: [["Category", "Budget", "Actual", "Variance", "Variance %"], ...c.lines.map((x) => [x.category, x.budget, x.actual ?? null, "=[@Actual]-[@Budget]", "=IF([@Budget]=0,0,[@Variance]/[@Budget])"])] },
    {
      op: "table.add",
      sheet: s,
      range: `A${first - 1}:E${last}`,
      name: "BudgetLines",
      style: l.table,
      totals: { Budget: "sum", Actual: "sum", Variance: "sum", "Variance %": "=IF(BudgetLines[[#Totals],[Budget]]=0,0,BudgetLines[[#Totals],[Variance]]/BudgetLines[[#Totals],[Budget]])" },
    },
    { op: "cells.format", sheet: s, range: `B${first}:C${last}`, style: "Input" },
    { op: "cells.format", sheet: s, range: `B${first}:D${total}`, numberFormat: "currency0" },
    { op: "cells.format", sheet: s, range: `E${first}:E${total}`, numberFormat: "percent1" },
    { op: "conditionalFormat.add", sheet: s, range: `D${first}:E${last}`, rule: { type: "cellIs", operator: "greaterThan", value: 0, format: { fontColor: "#B42318" } } },
    { op: "conditionalFormat.add", sheet: s, range: `C${first}:C${last}`, rule: { type: "dataBar", color: l.accent } },
    { op: "cells.set", sheet: s, at: `A${sum}`, values: [["Remaining budget", "=BudgetLines[[#Totals],[Budget]]-BudgetLines[[#Totals],[Actual]]"], ["Share spent", "=IF(BudgetLines[[#Totals],[Budget]]=0,0,BudgetLines[[#Totals],[Actual]]/BudgetLines[[#Totals],[Budget]])"]] },
    { op: "cells.format", sheet: s, range: `B${sum}:B${sum + 1}`, style: "Output" },
    { op: "cells.format", sheet: s, range: `B${sum}`, numberFormat: "currency0" },
    { op: "cells.format", sheet: s, range: `B${sum + 1}`, numberFormat: "percent1" },
    { op: "name.define", name: "RemainingBudget", ref: `${s}!B${sum}` },
    { op: "freeze", sheet: s, rows: first - 1 },
    { op: "columns.autofit", sheet: s, columns: "A:E", min: 11 },
    { op: "print.setup", sheet: s, orientation: "portrait", fitToWidth: 1, footer: { left: c.title, right: "Page {page} of {pages}" } },
  ];
  if (c.chart) ops.push({ op: "chart.add", sheet: s, type: "bar", data: `A${first - 1}:C${last}`, at: "G4", width: 420, height: Math.max(220, n * 34), title: "Budget vs. actual", id: "budget-chart" });
  return ops;
}

// ── comparison matrix ───────────────────────────────────────────────────────

const Matrix = z.strictObject({
  title: z.string().default("Decision matrix"),
  subtitle: z.string().optional(),
  sheet: z.string().default("Matrix"),
  options: z.array(z.string()).min(2).max(12).default(["Vendor Alpha", "Vendor Beta", "Vendor Gamma"]),
  criteria: z
    .array(z.strictObject({ criterion: z.string(), weight: z.number().min(0).max(1), scores: z.array(z.number().int().min(1).max(5)) }))
    .min(1)
    .default([
      { criterion: "Price", weight: 0.3, scores: [4, 3, 5] },
      { criterion: "Features", weight: 0.25, scores: [3, 5, 3] },
      { criterion: "Support", weight: 0.2, scores: [5, 3, 2] },
      { criterion: "Integration", weight: 0.15, scores: [3, 4, 3] },
      { criterion: "Security", weight: 0.1, scores: [4, 4, 3] },
    ]),
});

function matrix(c: z.output<typeof Matrix>, l: Look): Op[] {
  const s = c.sheet;
  const k = c.options.length;
  const n = c.criteria.length;
  const head = 4;
  const first = head + 1;
  const last = head + n;
  const score = last + 1;
  const rank = last + 2;
  const check = last + 4;
  const o0 = colName(2);
  const oN = colName(1 + k);
  const opts = (fn: (col: string) => string) => Array.from({ length: k }, (_, i) => fn(colName(2 + i)));
  const ops: Op[] = [
    { op: "sheet.add", name: s, position: 1 },
    ...title(s, c.title, c.subtitle ?? "Blue cells are inputs: weights and scores from 1 (poor) to 5 (excellent).", 2 + k, l),
    { op: "cells.set", sheet: s, at: `A${head}`, values: [["Criterion", "Weight", ...c.options], ...c.criteria.map((x) => [x.criterion, x.weight, ...c.options.map((_, i) => x.scores[i] ?? null)])] },
    { op: "cells.format", sheet: s, range: `A${head}:${oN}${head}`, style: "Header" },
    { op: "cells.format", sheet: s, range: `B${first}:${oN}${last}`, style: "Input" },
    { op: "cells.format", sheet: s, range: `B${first}:B${score}`, numberFormat: "0%" },
    { op: "cells.format", sheet: s, range: `${o0}${first}:${oN}${last}`, align: "center" },
    { op: "validation.add", sheet: s, range: `${o0}${first}:${oN}${last}`, type: "whole", operator: "between", min: 1, max: 5, error: "Enter a whole score from 1 to 5.", errorTitle: "Score 1-5" },
    { op: "validation.add", sheet: s, range: `B${first}:B${last}`, type: "decimal", operator: "between", min: 0, max: 1, error: "Enter a weight between 0% and 100%." },
    { op: "cells.set", sheet: s, at: `A${score}`, values: [
      ["Weighted score", `=SUM(B${first}:B${last})`, ...opts((col) => `=ROUND(SUMPRODUCT($B$${first}:$B$${last},${col}${first}:${col}${last}),4)`)],
      ["Rank", null, ...opts((col) => `=1+COUNTIF($${o0}$${score}:$${oN}$${score},">"&${col}${score})`)],
    ] },
    { op: "cells.format", sheet: s, range: `A${score}:${oN}${score}`, style: "Total" },
    { op: "cells.format", sheet: s, range: `${o0}${score}:${oN}${score}`, style: "Calculation", align: "center" },
    { op: "cells.format", sheet: s, range: `${o0}${rank}:${oN}${rank}`, style: "Calculation", align: "center" },
    { op: "conditionalFormat.add", sheet: s, range: `${o0}${head}:${oN}${rank}`, rule: { type: "formula", formula: `=${o0}$${score}=MAX($${o0}$${score}:$${oN}$${score})`, format: { fill: { color: "#DCEFE3" }, bold: true } } },
    { op: "cells.set", sheet: s, at: `A${check}`, values: [
      ["Best option", `=INDEX($${o0}$${head}:$${oN}$${head},MATCH(MAX($${o0}$${score}:$${oN}$${score}),$${o0}$${score}:$${oN}$${score},0))`],
      ["Weight check", `=IF(ROUND(B${score},6)=1,"OK","Weights must sum to 100%")`],
    ] },
    { op: "cells.format", sheet: s, range: `B${check}:B${check + 1}`, style: "Output" },
    { op: "conditionalFormat.add", sheet: s, range: `B${score}`, rule: { type: "formula", formula: `=ROUND($B$${score},6)<>1`, format: { fontColor: "#B42318", bold: true } } },
    { op: "name.define", name: "BestOption", ref: `${s}!B${check}` },
    { op: "freeze", sheet: s, at: `B${first}` },
    { op: "columns.autofit", sheet: s, columns: `A:${oN}`, min: 14 },
    { op: "print.setup", sheet: s, orientation: k > 5 ? "landscape" : "portrait", fitToWidth: 1, footer: { left: c.title, right: "Page {page} of {pages}" } },
  ];
  return ops;
}

// ── cashflow ────────────────────────────────────────────────────────────────

const Monthly = z.union([z.number(), z.array(z.number()).length(12)]).describe("One amount for every month or twelve amounts");
const Cashflow = z.strictObject({
  title: z.string().default("Cash flow plan"),
  subtitle: z.string().optional(),
  sheet: z.string().default("Cashflow"),
  start: z.string().regex(/^\d{4}-\d{2}$/).default("2026-01").describe("First month, YYYY-MM"),
  opening: z.number().default(25000).describe("Opening balance of the first month"),
  receipts: z
    .array(z.strictObject({ category: z.string(), amounts: Monthly }))
    .min(1)
    .default([
      { category: "Customer payments", amounts: [18000, 16500, 21000, 19500, 22000, 24500, 17000, 15500, 23000, 26000, 28500, 31000] },
      { category: "Service contracts", amounts: 4200 },
      { category: "Other income", amounts: [0, 0, 1500, 0, 0, 1500, 0, 0, 1500, 0, 0, 1500] },
    ]),
  payments: z
    .array(z.strictObject({ category: z.string(), amounts: Monthly }))
    .min(1)
    .default([
      { category: "Salaries", amounts: 11500 },
      { category: "Rent", amounts: 3200 },
      { category: "Suppliers", amounts: [6000, 5800, 7200, 6900, 7600, 8100, 6400, 6000, 7900, 8600, 9200, 9900] },
      { category: "Marketing", amounts: [1500, 1500, 4000, 1500, 1500, 6000, 1500, 1500, 4000, 1500, 2500, 5000] },
      { category: "Taxes", amounts: [0, 0, 5500, 0, 0, 5500, 0, 0, 5500, 0, 0, 5500] },
    ]),
  chart: z.boolean().default(true),
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function cashflow(c: z.output<typeof Cashflow>, l: Look): Op[] {
  const s = c.sheet;
  const [y0, m0] = c.start.split("-").map(Number) as [number, number];
  const labels = Array.from({ length: 12 }, (_, i) => {
    const m = (m0 - 1 + i) % 12;
    const y = y0 + Math.floor((m0 - 1 + i) / 12);
    return `${MONTHS[m]} ${String(y).slice(2)}`;
  });
  const M = (i: number) => colName(1 + i); // month i (0..11) -> B..M
  const Y = "N";
  const head = 4;
  const open = 5;
  const rHead = 6;
  const r0 = rHead + 1;
  const rN = r0 + c.receipts.length - 1;
  const rTot = rN + 1;
  const pHead = rTot + 2;
  const p0 = pHead + 1;
  const pN = p0 + c.payments.length - 1;
  const pTot = pN + 1;
  const net = pTot + 2;
  const close = net + 1;
  const amounts = (a: number | number[]) => (typeof a === "number" ? Array(12).fill(a) : a);
  const yearSum = (row: number) => `=SUM(B${row}:M${row})`;
  const ops: Op[] = [
    { op: "sheet.add", name: s, position: 1 },
    ...title(s, c.title, c.subtitle ?? "Blue cells are inputs; balances carry over from month to month.", 14, l),
    { op: "cells.set", sheet: s, at: `A${head}`, values: [["", ...labels, "Year"]] },
    { op: "cells.format", sheet: s, range: `A${head}:${Y}${head}`, style: "Header" },
    { op: "cells.format", sheet: s, range: `B${head}:${Y}${head}`, align: "right" },
    { op: "cells.set", sheet: s, at: `A${open}`, values: [["Opening balance", c.opening, ...Array.from({ length: 11 }, (_, i) => `=${M(i)}${close}`), `=B${open}`]] },
    { op: "cells.format", sheet: s, range: `B${open}`, style: "Input" },
    { op: "cells.format", sheet: s, range: `C${open}:${Y}${open}`, style: "Calculation" },
    { op: "cells.set", sheet: s, at: `A${rHead}`, value: "Receipts", format: { bold: true } },
    { op: "cells.set", sheet: s, at: `A${r0}`, values: c.receipts.map((x, i) => [x.category, ...amounts(x.amounts), yearSum(r0 + i)]) },
    { op: "cells.set", sheet: s, at: `A${rTot}`, values: [["Total receipts", ...Array.from({ length: 13 }, (_, i) => `=SUM(${colName(1 + i)}${r0}:${colName(1 + i)}${rN})`)]] },
    { op: "cells.set", sheet: s, at: `A${pHead}`, value: "Payments", format: { bold: true } },
    { op: "cells.set", sheet: s, at: `A${p0}`, values: c.payments.map((x, i) => [x.category, ...amounts(x.amounts), yearSum(p0 + i)]) },
    { op: "cells.set", sheet: s, at: `A${pTot}`, values: [["Total payments", ...Array.from({ length: 13 }, (_, i) => `=SUM(${colName(1 + i)}${p0}:${colName(1 + i)}${pN})`)]] },
    { op: "cells.set", sheet: s, at: `A${net}`, values: [
      ["Net cash flow", ...Array.from({ length: 13 }, (_, i) => `=${colName(1 + i)}${rTot}-${colName(1 + i)}${pTot}`)],
      ["Closing balance", ...Array.from({ length: 12 }, (_, i) => `=${M(i)}${open}+${M(i)}${net}`), `=M${close}`],
    ] },
    { op: "cells.format", sheet: s, range: `B${r0}:M${rN}`, style: "Input" },
    { op: "cells.format", sheet: s, range: `B${p0}:M${pN}`, style: "Input" },
    { op: "cells.format", sheet: s, range: `A${rTot}:${Y}${rTot}`, style: "Total" },
    { op: "cells.format", sheet: s, range: `A${pTot}:${Y}${pTot}`, style: "Total" },
    { op: "cells.format", sheet: s, range: `B${net}:${Y}${net}`, style: "Calculation" },
    { op: "cells.format", sheet: s, range: `A${close}:${Y}${close}`, style: "Output" },
    { op: "cells.format", sheet: s, range: `B${open}:${Y}${close}`, numberFormat: "#,##0;[Red]-#,##0" },
    { op: "cells.format", sheet: s, range: `${Y}${head}:${Y}${close}`, bold: true },
    { op: "conditionalFormat.add", sheet: s, range: `B${close}:${Y}${close}`, rule: { type: "cellIs", operator: "lessThan", value: 0, format: { fill: { color: "#FDE2E1" }, fontColor: "#B42318", bold: true } } },
    { op: "name.define", name: "ClosingBalance", ref: `${s}!$${Y}$${close}` },
    { op: "freeze", sheet: s, at: `B${head + 1}` },
    { op: "columns.autofit", sheet: s, columns: "A", min: 18 },
    { op: "columns.setWidth", sheet: s, columns: "B:N", width: 10 },
    { op: "print.setup", sheet: s, orientation: "landscape", fitToWidth: 1, footer: { left: c.title, right: "Page {page} of {pages}" } },
  ];
  if (c.chart) ops.push({ op: "chart.add", sheet: s, type: "line", categories: `B${head}:M${head}`, series: [{ values: `B${close}:M${close}`, name: `A${close}` }], at: `A${close + 3}`, width: 720, height: 240, title: "Closing balance", legend: false, id: "cashflow-chart" });
  return ops;
}

// ── financial model ─────────────────────────────────────────────────────────

const Financial = z.strictObject({
  title: z.string().default("Three-year financial model"),
  firstYear: z.number().int().default(2026),
  revenue: z.number().default(1200000).describe("Revenue in the first year"),
  growth: z.number().default(0.18),
  cogs: z.number().default(0.42).describe("Cost of goods sold as share of revenue"),
  opex: z.number().default(380000).describe("Operating expenses in the first year"),
  opexGrowth: z.number().default(0.08),
  taxRate: z.number().default(0.27),
});

function financial(c: z.output<typeof Financial>, l: Look): Op[] {
  const A = "Assumptions";
  const M = "Model";
  const years = [c.firstYear, c.firstYear + 1, c.firstYear + 2];
  const assumptions: [string, number, string, string][] = [
    ["Revenue, first year", c.revenue, "currency0", "Revenue0"],
    ["Revenue growth per year", c.growth, "percent1", "Growth"],
    ["Cost of goods sold (share of revenue)", c.cogs, "percent1", "CogsRate"],
    ["Operating expenses, first year", c.opex, "currency0", "Opex0"],
    ["Opex growth per year", c.opexGrowth, "percent1", "OpexGrowth"],
    ["Tax rate", c.taxRate, "percent1", "TaxRate"],
  ];
  const ops: Op[] = [
    { op: "sheet.add", name: A, position: 1, tabColor: l.accent },
    ...title(A, "Assumptions", "Change the blue cells; the model recalculates.", 3, l),
    { op: "cells.set", sheet: A, at: "A4", values: [["Driver", "Value", "Name"], ...assumptions.map(([label, v, , name]) => [label, v, name])] },
    { op: "cells.format", sheet: A, range: "A4:C4", style: "Header" },
    { op: "cells.format", sheet: A, range: "C5:C10", style: "Note" },
  ];
  assumptions.forEach(([, , fmt, name], i) => {
    ops.push({ op: "cells.format", sheet: A, range: `B${5 + i}`, style: "Input", numberFormat: fmt });
    ops.push({ op: "name.define", name, ref: `${A}!B${5 + i}` });
  });
  ops.push({ op: "validation.add", sheet: A, range: "B6:B10", type: "decimal", min: 0, max: 1, error: "Enter a share between 0 % and 100 %." });
  ops.push({ op: "columns.setWidth", sheet: A, columns: "A", width: 38 }, { op: "columns.setWidth", sheet: A, columns: "B:C", width: 16 });

  const rows: [string, string[], "line" | "sub" | "total" | "pct"][] = [
    ["Revenue", ["=Revenue0", "=B5*(1+Growth)", "=C5*(1+Growth)"], "line"],
    ["Cost of goods sold", ["=-B5*CogsRate", "=-C5*CogsRate", "=-D5*CogsRate"], "line"],
    ["Gross profit", ["=B5+B6", "=C5+C6", "=D5+D6"], "sub"],
    ["Gross margin", ["=IF(B5=0,0,B7/B5)", "=IF(C5=0,0,C7/C5)", "=IF(D5=0,0,D7/D5)"], "pct"],
    ["Operating expenses", ["=-Opex0", "=B9*(1+OpexGrowth)", "=C9*(1+OpexGrowth)"], "line"],
    ["Operating profit (EBIT)", ["=B7+B9", "=C7+C9", "=D7+D9"], "sub"],
    ["Taxes", ["=-MAX(0,B10)*TaxRate", "=-MAX(0,C10)*TaxRate", "=-MAX(0,D10)*TaxRate"], "line"],
    ["Net income", ["=B10+B11", "=C10+C11", "=D10+D11"], "total"],
    ["Net margin", ["=IF(B5=0,0,B12/B5)", "=IF(C5=0,0,C12/C5)", "=IF(D5=0,0,D12/D5)"], "pct"],
  ];
  ops.push(
    { op: "sheet.add", name: M, position: 2 },
    ...title(M, c.title, `Fiscal years ${years[0]}–${years[2]}, all figures from the assumptions sheet.`, 5, l),
    { op: "cells.set", sheet: M, at: "A4", values: [["", ...years.map((y) => `FY ${y}`), "Total"], ...rows.map(([label, f, kind]) => [label, ...f, kind === "pct" ? `=IF(E5=0,0,E${kind === "pct" && label === "Gross margin" ? 7 : 12}/E5)` : `=SUM(B${5 + rows.findIndex((r) => r[0] === label)}:D${5 + rows.findIndex((r) => r[0] === label)})`])] },
    { op: "cells.format", sheet: M, range: "A4:E4", style: "Header", align: "right" },
    { op: "cells.format", sheet: M, range: "A4", align: "left" },
    { op: "cells.format", sheet: M, range: "B5:E13", numberFormat: "accounting0" },
  );
  rows.forEach(([, , kind], i) => {
    const r = 5 + i;
    if (kind === "sub") ops.push({ op: "cells.format", sheet: M, range: `A${r}:E${r}`, bold: true, border: { top: "thin" } });
    if (kind === "total") ops.push({ op: "cells.format", sheet: M, range: `A${r}:E${r}`, style: "Total", numberFormat: "accounting0" });
    if (kind === "pct") ops.push({ op: "cells.format", sheet: M, range: `A${r}:E${r}`, style: "Note", numberFormat: "percent1", align: "right" }, { op: "cells.format", sheet: M, range: `A${r}`, align: "left" });
  });
  ops.push(
    { op: "cells.format", sheet: M, range: "E5:E13", fill: "surface" },
    { op: "columns.setWidth", sheet: M, columns: "A", width: 28 },
    { op: "columns.setWidth", sheet: M, columns: "B:E", width: 15 },
    { op: "freeze", sheet: M, at: "B5" },
    { op: "chart.add", sheet: M, type: "combo", categories: "B4:D4", series: [{ values: "B5:D5", name: "A5" }, { values: "B12:D12", name: "A12" }, { values: "B13:D13", name: "A13", type: "line", secondary: true }], at: "G4", width: 420, height: 250, title: "Revenue, net income and net margin", secondaryNumberFormat: "percent", id: "model-chart" },
    { op: "print.setup", sheet: M, orientation: "landscape", fitToWidth: 1, footer: { left: c.title, right: "{date}" } },
    { op: "sheet.activate", sheet: M },
  );
  return ops;
}

// ── project tracker ─────────────────────────────────────────────────────────

const Tracker = z.strictObject({
  title: z.string().default("Project plan"),
  start: z.string().default("2026-01-05").describe("Monday of the first week (ISO date)"),
  weeks: z.number().int().min(4).max(52).default(16),
  tasks: z
    .array(z.strictObject({ task: z.string(), owner: z.string().optional(), start: z.string(), end: z.string(), status: z.enum(["Not started", "In progress", "Done", "Blocked"]).default("Not started") }))
    .min(1)
    .default([
      { task: "Kick-off and scope", owner: "Anna", start: "2026-01-05", end: "2026-01-16", status: "Done" },
      { task: "Requirements", owner: "Ben", start: "2026-01-12", end: "2026-02-06", status: "Done" },
      { task: "Design", owner: "Carla", start: "2026-02-02", end: "2026-02-27", status: "In progress" },
      { task: "Build", owner: "Dev team", start: "2026-02-23", end: "2026-04-03", status: "Not started" },
      { task: "Testing", owner: "QA", start: "2026-03-23", end: "2026-04-17", status: "Not started" },
      { task: "Launch", owner: "Anna", start: "2026-04-20", end: "2026-04-24", status: "Not started" },
    ]),
});

function tracker(c: z.output<typeof Tracker>, l: Look): Op[] {
  const s = "Plan";
  const n = c.tasks.length;
  const head = 4;
  const last = head + n;
  const g0 = 7; // first Gantt column (H)
  const gLast = colName(g0 + c.weeks - 1);
  const weekCells = Array.from({ length: c.weeks }, (_, i) => (i === 0 ? { date: c.start } : `=${colName(g0 + i - 1)}${head}+7`));
  const ops: Op[] = [
    { op: "sheet.add", name: s, position: 1 },
    ...title(s, c.title, "Bars follow the start and end dates; change them in the table.", 6, l),
    { op: "cells.set", sheet: s, at: `A${head}`, values: [["Task", "Owner", "Start", "End", "Days", "Status"], ...c.tasks.map((t) => [t.task, t.owner ?? "", { date: t.start }, { date: t.end }, "=[@End]-[@Start]+1", t.status])] },
    { op: "table.add", sheet: s, range: `A${head}:F${last}`, name: "Tasks", style: l.table },
    { op: "cells.format", sheet: s, range: `C${head + 1}:D${last}`, style: "Input", numberFormat: "date" },
    { op: "cells.format", sheet: s, range: `E${head + 1}:E${last}`, numberFormat: "integer", align: "center" },
    { op: "validation.add", sheet: s, range: `F${head + 1}:F${last}`, type: "list", values: ["Not started", "In progress", "Done", "Blocked"] },
    { op: "conditionalFormat.add", sheet: s, range: `F${head + 1}:F${last}`, rule: { type: "cellIs", operator: "equal", value: "Blocked", format: { fontColor: "#B42318", bold: true } } },
    { op: "cells.set", sheet: s, at: `${colName(g0)}${head}`, values: [weekCells] },
    { op: "cells.format", sheet: s, range: `${colName(g0)}${head}:${gLast}${head}`, style: "Header", numberFormat: "dd mmm", rotation: 90, align: "center" },
    { op: "columns.setWidth", sheet: s, columns: `${colName(g0)}:${gLast}`, width: 3.6 },
    { op: "columns.setWidth", sheet: s, columns: "G", width: 2 },
    { op: "rows.setHeight", sheet: s, rows: head, height: 48 },
    // A week is filled when it overlaps the task; done tasks are drawn in a quieter tone.
    { op: "conditionalFormat.add", sheet: s, range: `${colName(g0)}${head + 1}:${gLast}${last}`, rule: { type: "formula", formula: `=AND(${colName(g0)}$${head}<=$D${head + 1},${colName(g0)}$${head}+6>=$C${head + 1},$F${head + 1}="Done")`, format: { fill: { color: l.accent, tint: 0.6 } }, stopIfTrue: true } },
    { op: "conditionalFormat.add", sheet: s, range: `${colName(g0)}${head + 1}:${gLast}${last}`, rule: { type: "formula", formula: `=AND(${colName(g0)}$${head}<=$D${head + 1},${colName(g0)}$${head}+6>=$C${head + 1})`, format: { fill: l.accent } } },
    { op: "cells.format", sheet: s, range: `${colName(g0)}${head + 1}:${gLast}${last}`, border: { inner: "hair", outline: "hair", color: "#D9D9D9" } },
    { op: "freeze", sheet: s, at: `B${head + 1}` },
    { op: "columns.autofit", sheet: s, columns: "A:F", min: 9 },
    { op: "print.setup", sheet: s, orientation: "landscape", fitToWidth: 1, footer: { left: c.title, right: "Page {page} of {pages}" } },
  ];
  return ops;
}

// ── invoice ─────────────────────────────────────────────────────────────────

const Invoice = z.strictObject({
  number: z.string().default("2026-0042"),
  date: z.string().default("2026-11-20"),
  dueDays: z.number().int().default(30),
  seller: z.array(z.string()).default(["Kontor Studio GmbH", "Hafenstraße 12", "20457 Hamburg"]),
  client: z.array(z.string()).default(["Acme Retail AG", "Attn. Accounts Payable", "Marktplatz 3", "80331 München"]),
  taxRate: z.number().default(0.19),
  items: z
    .array(z.strictObject({ description: z.string(), qty: z.number(), price: z.number() }))
    .min(1)
    .default([
      { description: "Workshop: data strategy (day rate)", qty: 2, price: 1450 },
      { description: "Dashboard design and build", qty: 1, price: 3800 },
      { description: "Data cleaning (hours)", qty: 14, price: 95 },
      { description: "Training session (remote)", qty: 1, price: 650 },
    ]),
  note: z.string().default("Please transfer the total within the payment term, quoting the invoice number."),
});

function invoice(c: z.output<typeof Invoice>, l: Look): Op[] {
  const s = "Invoice";
  const n = c.items.length;
  const head = 12;
  const last = head + n;
  const sub = last + 2;
  const ops: Op[] = [
    { op: "sheet.add", name: s, position: 1 },
    { op: "cells.set", sheet: s, at: "A1", value: "Invoice", format: { style: "Title" } },
    { op: "rows.setHeight", sheet: s, rows: 1, height: 32 },
    { op: "cells.set", sheet: s, at: "A3", values: c.seller.map((x) => [x]) },
    { op: "cells.format", sheet: s, range: `A3:A${2 + c.seller.length}`, style: "Note" },
    { op: "cells.set", sheet: s, at: "A7", values: c.client.map((x) => [x]) },
    { op: "cells.set", sheet: s, at: "C3", values: [["Invoice no.", c.number], ["Date", { date: c.date }], ["Payment term (days)", c.dueDays], ["Due", "=D4+D5"], ["Tax rate", c.taxRate]] },
    { op: "cells.format", sheet: s, range: "C3:C7", style: "Note", align: "right" },
    { op: "cells.format", sheet: s, range: "D3:D7", style: "Input", align: "right" },
    { op: "cells.format", sheet: s, range: "D6", style: "Calculation", numberFormat: "date", align: "right" },
    { op: "cells.format", sheet: s, range: "D4", numberFormat: "date" },
    { op: "cells.format", sheet: s, range: "D7", numberFormat: "percent" },
    { op: "name.define", name: "VatRate", ref: `${s}!D7` },
    { op: "cells.set", sheet: s, at: `A${head}`, values: [["Description", "Qty", "Unit price", "Amount"], ...c.items.map((x) => [x.description, x.qty, x.price, "=[@Qty]*[@[Unit price]]"])] },
    { op: "table.add", sheet: s, range: `A${head}:D${last}`, name: "Items", style: l.table.replace("Medium", "Light").replace(/Light[23]$/, "Light9"), filter: false },
    { op: "cells.format", sheet: s, range: `C${head + 1}:D${last}`, numberFormat: "currency" },
    { op: "cells.format", sheet: s, range: `B${head + 1}:C${last}`, style: "Input" },
    { op: "cells.set", sheet: s, at: `C${sub}`, values: [["Subtotal", "=SUM(Items[Amount])"], ["Tax", "=ROUND(D" + sub + "*VatRate,2)"], ["Total due", `=D${sub}+D${sub + 1}`]] },
    { op: "cells.format", sheet: s, range: `C${sub}:C${sub + 2}`, align: "right" },
    { op: "cells.format", sheet: s, range: `D${sub}:D${sub + 2}`, numberFormat: "currency" },
    { op: "cells.format", sheet: s, range: `C${sub + 2}:D${sub + 2}`, style: "Total", numberFormat: "currency" },
    { op: "cells.format", sheet: s, range: `C${sub + 2}`, align: "right" },
    { op: "cells.set", sheet: s, at: `A${sub + 5}`, value: c.note, format: { style: "Note", wrap: true } },
    { op: "cells.merge", sheet: s, range: `A${sub + 5}:D${sub + 6}` },
    { op: "columns.setWidth", sheet: s, columns: "A", width: 42 },
    { op: "columns.setWidth", sheet: s, columns: "B", width: 8 },
    { op: "columns.setWidth", sheet: s, columns: "C:D", width: 18 },
    { op: "sheet.setView", sheet: s, gridlines: false },
    { op: "print.setup", sheet: s, orientation: "portrait", paper: "A4", fitToWidth: 1, area: `A1:D${sub + 6}`, footer: { center: `${c.seller[0] ?? ""}` } },
  ];
  return ops;
}

// ── KPI dashboard ───────────────────────────────────────────────────────────

const Dashboard = z.strictObject({
  title: z.string().default("Sales dashboard"),
  months: z.array(z.string()).default(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]),
  revenue: z.array(z.number()).optional(),
  costs: z.array(z.number()).optional(),
  customers: z.array(z.number()).optional(),
});

function dashboard(c: z.output<typeof Dashboard>, l: Look, seed: number): Op[] {
  const rnd = seededRandom(hashSeed(seed, "kpi"));
  const n = c.months.length;
  const revenue = c.revenue ?? c.months.map((_, i) => Math.round((180000 + i * 9000 + rnd() * 25000) / 100) * 100);
  const costs = c.costs ?? revenue.map((r) => Math.round((r * (0.58 + rnd() * 0.12)) / 100) * 100);
  const customers = c.customers ?? c.months.map((_, i) => Math.round(820 + i * 35 + rnd() * 60));
  for (const [k, v] of [["revenue", revenue], ["costs", costs], ["customers", customers]] as const) {
    if (v.length !== n) throw new KontorError("invalid_args", `${k} has ${v.length} values but there are ${n} months`);
  }
  const D = "Data";
  const S = "Dashboard";
  const last = 1 + n;
  const ops: Op[] = [
    { op: "sheet.add", name: D, position: 1 },
    { op: "cells.set", sheet: D, at: "A1", values: [["Month", "Revenue", "Costs", "Profit", "Margin", "Customers"], ...c.months.map((m, i) => [m, revenue[i]!, costs[i]!, "=[@Revenue]-[@Costs]", "=IF([@Revenue]=0,0,[@Profit]/[@Revenue])", customers[i]!])] },
    { op: "table.add", sheet: D, range: `A1:F${last}`, name: "Monthly", style: l.table },
    { op: "cells.format", sheet: D, range: `B2:C${last}`, style: "Input" },
    { op: "cells.format", sheet: D, range: `B2:D${last}`, numberFormat: "currency0" },
    { op: "cells.format", sheet: D, range: `E2:E${last}`, numberFormat: "percent1" },
    { op: "cells.format", sheet: D, range: `F2:F${last}`, numberFormat: "integer" },
    { op: "freeze", sheet: D, rows: 1 },
    { op: "columns.autofit", sheet: D, min: 10 },
    { op: "sheet.add", name: S, position: 1, tabColor: l.accent },
    ...title(S, c.title, `${c.months[0]}–${c.months[n - 1]} · figures update from the Data sheet`, 11, l),
    { op: "sheet.setView", sheet: S, gridlines: false },
    { op: "columns.setWidth", sheet: S, columns: "A:K", width: 10.5 },
  ];
  // KPI tiles: label row, big number, small note.
  const tiles: [string, string, string, string][] = [
    ["Revenue", "=SUM(Monthly[Revenue])", "currency0", `="Best month: "&INDEX(Monthly[Month],MATCH(MAX(Monthly[Revenue]),Monthly[Revenue],0))`],
    ["Profit", "=SUM(Monthly[Profit])", "currency0", `="Margin "&TEXT(IF(SUM(Monthly[Revenue])=0,0,SUM(Monthly[Profit])/SUM(Monthly[Revenue])),"0.0%")`],
    ["Avg. margin", "=AVERAGE(Monthly[Margin])", "percent1", `="Lowest "&TEXT(MIN(Monthly[Margin]),"0.0%")`],
    ["Customers", `=INDEX(Monthly[Customers],ROWS(Monthly[Customers]))`, "integer", `="Start: "&INDEX(Monthly[Customers],1)`],
  ];
  const cols = ["A", "D", "G", "J"];
  tiles.forEach(([label, f, fmt, note], i) => {
    const c0 = cols[i]!;
    const c1 = colName(Math.min(10, (i * 3) + 1));
    ops.push(
      { op: "cells.set", sheet: S, at: `${c0}4`, values: [[label], [f], [note]] },
      { op: "cells.format", sheet: S, range: `${c0}4:${c1}4`, style: "Note", align: "centerContinuous" },
      { op: "cells.format", sheet: S, range: `${c0}5:${c1}5`, bold: true, fontSize: 20, fontColor: l.accent, numberFormat: fmt, align: "centerContinuous" },
      { op: "cells.format", sheet: S, range: `${c0}6:${c1}6`, style: "Note", align: "centerContinuous" },
      { op: "cells.format", sheet: S, range: `${c0}4:${c1}6`, fill: "surface", border: { top: "thin", color: l.accent } },
    );
  });
  ops.push(
    { op: "rows.setHeight", sheet: S, rows: 5, height: 34 },
    { op: "chart.add", sheet: D === "Data" ? S : S, type: "line", categories: `${D}!A2:A${last}`, series: [{ values: `${D}!B2:B${last}`, name: `${D}!B1` }, { values: `${D}!C2:C${last}`, name: `${D}!C1` }], at: "A8", width: 400, height: 230, title: "Revenue and costs", id: "revenue" },
    { op: "chart.add", sheet: S, type: "column", categories: `${D}!A2:A${last}`, series: [{ values: `${D}!D2:D${last}`, name: `${D}!D1` }], at: "G8", width: 330, height: 230, title: "Monthly profit", id: "profit" },
    { op: "chart.add", sheet: S, type: "combo", categories: `${D}!A2:A${last}`, series: [{ values: `${D}!F2:F${last}`, name: `${D}!F1` }, { values: `${D}!E2:E${last}`, name: `${D}!E1`, type: "line", secondary: true }], at: "A25", width: 740, height: 220, title: "Customers and margin", secondaryNumberFormat: "percent", id: "customers" },
    { op: "print.setup", sheet: S, orientation: "landscape", fitToWidth: 1, fitToHeight: 1 },
    { op: "sheet.activate", sheet: S },
  );
  return ops;
}

// ── data table ──────────────────────────────────────────────────────────────

const DataTable = z.strictObject({
  sheet: z.string().default("Data"),
  name: z.string().default("Data"),
  title: z.string().optional(),
  columns: z.array(z.string()).min(1),
  rows: z.array(z.array(z.union([z.number(), z.string(), z.boolean(), z.null()]))).min(1),
  formats: z.record(z.string(), z.string()).optional().describe("Number format per column name; otherwise inferred"),
});

function inferFormat(values: unknown[]): string | null {
  const present = values.filter((v) => v !== null && v !== "");
  if (!present.length) return null;
  if (present.every((v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))) return "date";
  if (present.every((v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v))) return "datetime";
  if (!present.every((v) => typeof v === "number")) return null;
  const nums = present as number[];
  if (nums.every((v) => Number.isInteger(v))) return nums.some((v) => Math.abs(v) >= 10000) ? "integer" : "0";
  return "decimal";
}

function dataTable(c: z.output<typeof DataTable>, l: Look): Op[] {
  const s = c.sheet;
  const top = c.title ? 3 : 1;
  const last = top + c.rows.length;
  const width = c.columns.length;
  const ops: Op[] = [{ op: "sheet.add", name: s, position: 1 }];
  if (c.title) ops.push(...title(s, c.title, undefined, width, l));
  ops.push(
    { op: "cells.set", sheet: s, at: `A${top}`, values: [c.columns, ...c.rows] },
    { op: "table.add", sheet: s, range: `A${top}:${colName(width - 1)}${last}`, name: c.name, style: l.table },
  );
  c.columns.forEach((col, i) => {
    const fmt = c.formats?.[col] ?? inferFormat(c.rows.map((r) => r[i] ?? null));
    if (fmt && fmt !== "0") ops.push({ op: "cells.format", sheet: s, range: `${colName(i)}${top + 1}:${colName(i)}${last}`, numberFormat: fmt });
  });
  ops.push({ op: "freeze", sheet: s, rows: top }, { op: "columns.autofit", sheet: s, min: 8, max: 50 });
  return ops;
}

// ── registry ────────────────────────────────────────────────────────────────

const ARCHETYPES = {
  budget: { schema: Budget, build: (c: unknown, l: Look) => budget(c as z.output<typeof Budget>, l), summary: "Budget vs. actual table with variance, totals, data bars and a chart" },
  "financial-model": { schema: Financial, build: (c: unknown, l: Look) => financial(c as z.output<typeof Financial>, l), summary: "Assumptions sheet (named inputs) and a three-year P&L model with margins and a chart" },
  "project-tracker": { schema: Tracker, build: (c: unknown, l: Look) => tracker(c as z.output<typeof Tracker>, l), summary: "Task table with status dropdown and a weekly Gantt drawn by conditional formatting" },
  invoice: { schema: Invoice, build: (c: unknown, l: Look) => invoice(c as z.output<typeof Invoice>, l), summary: "Invoice with line-item table, tax rate input, totals and print setup" },
  "kpi-dashboard": { schema: Dashboard, build: (c: unknown, l: Look, seed: number) => dashboard(c as z.output<typeof Dashboard>, l, seed), summary: "Data table plus a dashboard sheet with KPI tiles and three live charts" },
  "comparison-matrix": { schema: Matrix, build: (c: unknown, l: Look) => matrix(c as z.output<typeof Matrix>, l), summary: "Weighted decision matrix: options as columns, 1-5 scores, SUMPRODUCT scores, rank and the best option highlighted" },
  cashflow: { schema: Cashflow, build: (c: unknown, l: Look) => cashflow(c as z.output<typeof Cashflow>, l), summary: "12-month cash flow plan: receipts and payments by category, carried-over balances, year column and a balance chart" },
  "data-table": { schema: DataTable, build: (c: unknown, l: Look) => dataTable(c as z.output<typeof DataTable>, l), summary: "Raw rows as a clean table: inferred formats, frozen header, autofit" },
} as const;

export const ARCHETYPE_NAMES = Object.keys(ARCHETYPES) as (keyof typeof ARCHETYPES)[];

export function describeArchetypes(): { name: string; summary: string; content: unknown }[] {
  return ARCHETYPE_NAMES.map((name) => ({ name, summary: ARCHETYPES[name].summary, content: z.toJSONSchema(ARCHETYPES[name].schema, { io: "input", unrepresentable: "any" }) }));
}

/** The operations an archetype consists of (useful to inspect or adapt before running). */
export function archetypeOps(name: string, content: unknown, seed: number, variant?: number): { ops: Op[]; variant: number } {
  const a = ARCHETYPES[name as keyof typeof ARCHETYPES];
  if (!a) throw new KontorError("unknown_archetype", `unknown archetype "${name}"`, `Archetypes: ${ARCHETYPE_NAMES.join(", ")}`);
  const parsed = a.schema.safeParse(content ?? {});
  if (!parsed.success) throw new KontorError("invalid_args", `content: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(content)"}: ${i.message}`).join("; ")}`);
  const { look: l, variant: v } = look(seed, name, variant);
  return { ops: a.build(parsed.data, l, seed), variant: v };
}

export const archetypeOpsList = [
  op({
    name: "archetype.apply",
    description: `Add a complete, analyst-style workbook part from a template: ${ARCHETYPE_NAMES.join(", ")}. Inputs are styled as Input, results are live formulas. "content" overrides the sample data (see describeArchetypes()).`,
    schema: z.strictObject({
      name: z.enum(ARCHETYPE_NAMES as [string, ...string[]]),
      content: z.record(z.string(), z.unknown()).optional(),
      seed: z.number().int().optional().describe("Varies table style, title treatment and accent; default: the workbook seed"),
      variant: z.number().int().min(0).optional(),
      removeDefaultSheet: z.boolean().default(true).describe("Drop an empty default Sheet1"),
    }),
    apply(ctx, a) {
      const book = ctx.doc;
      const { ops, variant } = archetypeOps(a.name, a.content, a.seed ?? book.seed, a.variant);
      // Import here: the registry module imports this one.
      const registry = archetypeRegistry.get();
      // Formulas are written before their table exists; that is the plan here, not a problem to report.
      const inner = { ...ctx, warn: (m: string) => (/without a table/.test(m) ? undefined : ctx.warn(m)) };
      for (const raw of ops) {
        const { op: name, ...args } = raw;
        const def = registry(name);
        const parsed = def.schema.safeParse(args);
        if (!parsed.success) throw new KontorError("internal", `archetype ${a.name}: ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
        def.apply(inner as never, parsed.data);
      }
      if (a.removeDefaultSheet) {
        const empty = book.sheets().find((s) => /^Sheet1$/i.test(s.name) && !book.sheet(s.index).usedRect(true));
        if (empty && book.sheets().length > 1) book.removeSheet(empty);
      }
      return { archetype: a.name, variant, sheets: book.sheets().map((s) => s.name), ops: ops.length };
    },
  }),
];

/** Late-bound op lookup (set by index.ts after all ops are registered). */
export const archetypeRegistry: { get: () => (name: string) => { schema: z.ZodType; apply: (ctx: never, args: unknown) => unknown } } = {
  get: () => {
    throw new Error("archetype registry not initialised");
  },
};


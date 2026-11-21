/** Lint rules, archetypes, inspection and chart details. */
import { describe, expect, it } from "vitest";
import { OpcPackage } from "@kontor/opc";
import { ARCHETYPE_NAMES, Workbook, archetypeOps, inspectWorkbook, lintWorkbook } from "../src/index.js";
import { bookWith, partText, reopen, run, valueAt } from "./helpers.js";

const rules = (book: Workbook) => lintWorkbook(book).map((f) => f.rule);

describe("lint", () => {
  it("flags a typed number in a column of formulas", () => {
    const book = bookWith([{ op: "cells.set", at: "A1", values: [["x", "y"], [1, "=A2*2"], [2, "=A3*2"], [3, 99], [4, "=A5*2"], [5, "=A6*2"]] }]);
    const f = lintWorkbook(book).find((x) => x.rule === "hardcoded-in-formula-column");
    expect(f?.target).toBe("Sheet1!B4");
  });

  it("flags #REF!, missing names, empty inputs and error results", () => {
    const book = bookWith([{ op: "cells.set", at: "A1", values: [[1, "=#REF!+1", "=Missing*2", "=Z9*2", "=A1/0"]] }]);
    const r = rules(book);
    expect(r.filter((x) => x === "broken-reference").length).toBe(3);
    expect(r).toContain("formula-error");
  });

  it("flags numbers stored as text, mixed formats, fills, merges in data and unfrozen long tables", () => {
    const rows = Array.from({ length: 40 }, (_, i) => [`Item ${i}`, i, i * 2]);
    const book = bookWith([
      { op: "cells.set", at: "A1", values: [["Name", "A", "B"], ...rows] },
      { op: "cells.set", at: "E1", values: [["1,234"], ["12.5"], ["007"]] },
      { op: "cells.format", range: "B2:B20", numberFormat: "#,##0" },
      { op: "cells.format", range: "B21:B41", numberFormat: "#,##0.00" },
      ...["#FF0000", "#00FF00", "#0000FF", "#FFFF00", "#00FFFF", "#FF00FF", "#888888"].map((fill, i) => ({ op: "cells.format", range: `G${i + 1}`, fill })),
      { op: "cells.merge", range: "B5:C5" },
    ]);
    const r = rules(book);
    for (const rule of ["number-as-text", "mixed-number-formats", "too-many-fills", "merged-in-data", "header-and-freeze"]) expect(r, rule).toContain(rule);
    const text = lintWorkbook(book).find((f) => f.rule === "number-as-text")!;
    expect(text.message).toContain("2 number(s)");
  });

  it("a well-built table with frozen header is clean", () => {
    const rows = Array.from({ length: 40 }, (_, i) => [`Item ${i}`, i + 1, (i + 1) * 3]);
    const book = bookWith([
      { op: "cells.set", at: "A1", values: [["Name", "Qty", "Amount"], ...rows] },
      { op: "table.add", range: "A1:C41", name: "Items" },
      { op: "freeze", rows: 1 },
    ]);
    expect(lintWorkbook(book)).toEqual([]);
  });
});

describe("archetypes", () => {
  for (const name of ARCHETYPE_NAMES) {
    it(`${name} builds, is lint-clean and round-trips`, () => {
      const content = name === "data-table" ? { columns: ["Date", "Units"], rows: [["2026-01-02", 3], ["2026-01-03", 5]] } : undefined;
      const book = bookWith([{ op: "archetype.apply", name, content }], { seed: 7 });
      expect(lintWorkbook(book).filter((f) => f.severity === "error")).toEqual([]);
      expect(lintWorkbook(book).map((f) => `${f.rule}: ${f.message}`)).toEqual([]);
      const back = reopen(book);
      expect(back.sheets().some((s) => s.name === "Sheet1")).toBe(false);
    });
  }

  it("seeds vary the look, the same seed gives the same file", () => {
    const variants = new Set([1, 2, 3, 4, 5, 6].map((seed) => archetypeOps("budget", {}, seed).variant));
    expect(variants.size).toBeGreaterThan(1);
    const a = bookWith([{ op: "archetype.apply", name: "budget" }], { seed: 3 }).save();
    expect(a.length).toBeGreaterThan(0);
    expect(archetypeOps("budget", {}, 3).ops).toEqual(archetypeOps("budget", {}, 3).ops);
  });

  it("budget totals and variances are live formulas", () => {
    const book = bookWith([{ op: "archetype.apply", name: "budget", content: { lines: [{ category: "A", budget: 100, actual: 120 }, { category: "B", budget: 50, actual: 40 }] } }]);
    const back = reopen(book);
    expect(valueAt(back, "D5", "Budget")).toBe(20);
    expect(valueAt(back, "B7", "Budget")).toBe(150);
    expect(valueAt(back, "B9", "Budget")).toBe(-10);
    run(back, [{ op: "cells.set", sheet: "Budget", at: "C5", value: 100 }]);
    expect(valueAt(reopen(back), "B9", "Budget")).toBe(10);
  });

  it("financial model reads its assumptions by name", () => {
    const book = bookWith([{ op: "archetype.apply", name: "financial-model", content: { revenue: 1000, growth: 0.1, cogs: 0.5, opex: 100, opexGrowth: 0, taxRate: 0.2 } }]);
    const back = reopen(book);
    expect(valueAt(back, "C5", "Model")).toBeCloseTo(1100);
    expect(valueAt(back, "B12", "Model")).toBeCloseTo((1000 - 500 - 100) * 0.8);
  });

  it("comparison matrix scores, ranks and picks the best option by formula", () => {
    const content = { options: ["A", "B"], criteria: [{ criterion: "Price", weight: 0.6, scores: [2, 5] }, { criterion: "Quality", weight: 0.4, scores: [5, 1] }] };
    const book = bookWith([{ op: "archetype.apply", name: "comparison-matrix", content }]);
    expect(lintWorkbook(book).map((f) => `${f.rule}: ${f.message}`)).toEqual([]);
    const back = reopen(book);
    expect(valueAt(back, "B7", "Matrix")).toBeCloseTo(1); // weight sum
    expect(valueAt(back, "C7", "Matrix")).toBeCloseTo(0.6 * 2 + 0.4 * 5); // 3.2
    expect(valueAt(back, "D7", "Matrix")).toBeCloseTo(0.6 * 5 + 0.4 * 1); // 3.4
    expect(valueAt(back, "C8", "Matrix")).toBe(2);
    expect(valueAt(back, "D8", "Matrix")).toBe(1);
    expect(valueAt(back, "B10", "Matrix")).toBe("B");
    expect(valueAt(back, "B11", "Matrix")).toBe("OK");
  });

  it("cashflow carries balances over and sums the year", () => {
    const content = { opening: 1000, receipts: [{ category: "Sales", amounts: 500 }], payments: [{ category: "Rent", amounts: [800, 800, 800, 800, 800, 800, 800, 800, 800, 800, 800, 2000] }] };
    const book = bookWith([{ op: "archetype.apply", name: "cashflow", content }]);
    expect(lintWorkbook(book).map((f) => `${f.rule}: ${f.message}`)).toEqual([]);
    const back = reopen(book);
    // rows: opening 5, receipts 7, total 8, payments 11, total 12, net 14, closing 15
    expect(valueAt(back, "B15", "Cashflow")).toBe(700);
    expect(valueAt(back, "C5", "Cashflow")).toBe(700);
    expect(valueAt(back, "M15", "Cashflow")).toBe(1000 + 11 * -300 - 1500); // -3800
    expect(valueAt(back, "N8", "Cashflow")).toBe(6000);
    expect(valueAt(back, "N15", "Cashflow")).toBe(-3800);
  });

  it("rejects unknown archetypes and bad content", () => {
    const book = bookWith();
    expect(() => archetypeOps("nope", {}, 1)).toThrow(/unknown archetype/);
    expect(() => archetypeOps("budget", { lines: "x" }, 1)).toThrow(/lines/);
  });
});

describe("inspect and charts", () => {
  it("inspect shows sheets, tables, names and values", () => {
    const book = bookWith([{ op: "archetype.apply", name: "kpi-dashboard" }]);
    const text = inspectWorkbook(book, { rows: 3 });
    expect(text).toContain("table Monthly");
    expect(text).toContain("Dashboard");
    expect(text).toMatch(/3 chart\(s\)/);
  });

  it("charts reference live ranges with cached values and are anchored with kt: ids", () => {
    const book = bookWith([
      { op: "sheet.rename", sheet: "Sheet1", name: "My Data" },
      { op: "cells.set", at: "A1", values: [["Month", "Sales"], ["Jan", 10], ["Feb", "=B2*2"]] },
      { op: "chart.add", type: "line", data: "A1:B3", at: "D2", id: "sales" },
    ]);
    const pkg = OpcPackage.open(book.save());
    const chart = new TextDecoder().decode(pkg.getBytes("/xl/charts/chart1.xml"));
    expect(chart).toContain("<c:f>'My Data'!$B$2:$B$3</c:f>");
    expect(chart).toContain('<c:pt idx="1"><c:v>20</c:v></c:pt>');
    expect(new TextDecoder().decode(pkg.getBytes("/xl/drawings/drawing1.xml"))).toContain('name="kt:sales"');
    run(book, [{ op: "sheet.rename", sheet: "My Data", name: "Data" }]);
    expect(partText(book, "/xl/charts/chart1.xml")).toContain("<c:f>Data!$B$2:$B$3</c:f>");
    run(book, [{ op: "rows.insert", sheet: "Data", at: 2 }]);
    expect(partText(book, "/xl/charts/chart1.xml")).toContain("<c:f>Data!$B$3:$B$4</c:f>");
  });

  it("combo charts put the line series on a secondary axis", () => {
    const book = bookWith([
      { op: "cells.set", at: "A1", values: [["M", "Units", "Margin"], ["Jan", 10, 0.2], ["Feb", 12, 0.25]] },
      { op: "chart.add", type: "combo", data: "A1:C3", at: "E2" },
    ]);
    const chart = partText(book, "/xl/charts/chart1.xml");
    expect(chart).toContain("<c:barChart>");
    expect(chart).toContain("<c:lineChart>");
    expect(chart).toContain('<c:axId val="444444444"/>');
  });
});

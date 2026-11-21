import { describe, expect, it } from "vitest";
import { Workbook, execute } from "../src/index.js";
import { bookWith, fails, partText, reopen, run, sheetXml, valueAt } from "./helpers.js";

const wbXml = (b: Workbook) => partText(b, "/xl/workbook.xml");
const parts = (b: Workbook, re: RegExp) => b.package.partNames().filter((p) => re.test(p));
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const cellXfs = (b: Workbook) => {
  const s = partText(b, "/xl/styles.xml");
  return count(s.match(/<cellXfs[\s\S]*?<\/cellXfs>/)![0], /<xf /g);
};
const data = { op: "cells.set", at: "A1", values: [["k", "v"], ["a", 1], ["b", 2], ["c", 3], ["d", 4]] };

describe("workbook and sheets", () => {
  it("workbook.create sets sheets and rejects a second create", () => {
    const b = bookWith([], { sheets: ["One", "Two"] });
    expect(b.sheets().map((s) => s.name)).toEqual(["One", "Two"]);
    expect(fails(b, [{ op: "workbook.create" }]).code).toBe("workbook_exists");
  });
  it("sheet.add inserts at a position and activates it", () => {
    const b = bookWith([{ op: "sheet.add", name: "New", position: 1 }]);
    const back = reopen(b);
    expect(back.sheets().map((s) => s.name)).toEqual(["New", "Sheet1"]);
    expect(wbXml(back)).toMatch(/activeTab="0"/);
  });
  it("sheet.add rejects duplicate names (case-insensitive)", () => {
    expect(fails(bookWith(), [{ op: "sheet.add", name: "sheet1" }]).code).toBe("duplicate_sheet");
  });
  it("sheet.rename updates formulas on other sheets", () => {
    const b = bookWith([
      { op: "sheet.add", name: "Calc" },
      { op: "cells.set", sheet: "Sheet1", at: "A1", value: 5 },
      { op: "cells.set", sheet: "Calc", at: "A1", value: "=Sheet1!A1*2" },
      { op: "sheet.rename", sheet: "Sheet1", name: "My Inputs" },
    ]);
    const back = reopen(b);
    expect(sheetXml(back, "Calc")).toContain("<f>'My Inputs'!A1*2</f>");
    expect(valueAt(back, "A1", "Calc")).toBe(10);
  });
  it("sheet.rename rejects an existing name", () => {
    const b = bookWith([{ op: "sheet.add", name: "B" }]);
    expect(fails(b, [{ op: "sheet.rename", sheet: "B", name: "Sheet1" }]).code).toBe("duplicate_sheet");
  });
  it("sheet.move reorders and remaps localSheetId of a print area", () => {
    const b = bookWith([
      { op: "sheet.add", name: "B" },
      { op: "print.setup", sheet: "Sheet1", area: "A1:C5" },
      { op: "sheet.move", sheet: "B", position: 1 },
    ]);
    const back = reopen(b);
    expect(back.sheets().map((s) => s.name)).toEqual(["B", "Sheet1"]);
    expect(wbXml(back)).toMatch(/<definedName[^>]*localSheetId="1"[^>]*>Sheet1!\$A\$1:\$C\$5/);
  });
  it("sheet.remove drops the sheet and turns references into #REF!", () => {
    const b = bookWith([
      { op: "sheet.add", name: "Gone" },
      { op: "cells.set", sheet: "Sheet1", at: "A1", value: "=Gone!A1" },
      { op: "sheet.remove", sheet: "Gone" },
    ]);
    const back = reopen(b);
    expect(back.sheets().map((s) => s.name)).toEqual(["Sheet1"]);
    expect(sheetXml(back, "Sheet1")).toContain("#REF!");
  });
  it("sheet.setTabColor sets and clears the color", () => {
    const b = bookWith([{ op: "sheet.setTabColor", color: "FF0000" }]);
    expect(sheetXml(reopen(b))).toMatch(/<tabColor /);
    run(b, [{ op: "sheet.setTabColor", color: null }]);
    expect(sheetXml(reopen(b))).not.toMatch(/<tabColor/);
  });
  it("sheet.setVisibility hides a sheet but never the last visible one", () => {
    const b = bookWith([{ op: "sheet.add", name: "H" }, { op: "sheet.setVisibility", sheet: "H", state: "hidden" }]);
    expect(wbXml(reopen(b))).toMatch(/name="H"[^>]*state="hidden"/);
    expect(fails(b, [{ op: "sheet.setVisibility", sheet: "Sheet1", state: "hidden" }]).code).toBe("last_sheet");
  });
  it("sheet.activate sets activeTab", () => {
    const b = bookWith([{ op: "sheet.add", name: "B" }, { op: "sheet.activate", sheet: "Sheet1" }]);
    expect(wbXml(reopen(b))).toMatch(/activeTab="0"|<workbookView(?![^>]*activeTab)/);
    run(b, [{ op: "sheet.activate", sheet: "B" }]);
    expect(wbXml(reopen(b))).toMatch(/activeTab="1"/);
  });
  it("sheet.setView hides gridlines and sets zoom", () => {
    const b = bookWith([{ op: "sheet.setView", gridlines: false, zoom: 80, headings: false }]);
    expect(sheetXml(reopen(b))).toMatch(/<sheetView[^>]*showGridLines="0"[^>]*zoomScale="80"|<sheetView[^>]*zoomScale="80"[^>]*showGridLines="0"/);
  });
  it("unknown sheet gives sheet_not_found", () => {
    expect(fails(bookWith(), [{ op: "cells.set", sheet: "Nope", at: "A1", value: 1 }]).code).toBe("sheet_not_found");
  });
});

describe("cells", () => {
  it("cells.set writes values, formulas and cached results", () => {
    const back = reopen(bookWith([data, { op: "cells.set", at: "D1", value: "=SUM(B2:B5)" }]));
    expect(valueAt(back, "A2")).toBe("a");
    expect(valueAt(back, "D1")).toBe(10);
  });
  it("cells.set rejects ';' formulas and bad args", () => {
    expect(fails(bookWith(), [{ op: "cells.set", at: "A1", value: "=SUM(1;2)" }]).code).toBe("invalid_formula");
    expect(fails(bookWith(), [{ op: "cells.set", at: "A1" }]).code).toBe("invalid_args");
  });
  it("cells.set turns ISO date strings into date serials", () => {
    expect(valueAt(reopen(bookWith([{ op: "cells.set", at: "A1", value: "2026-01-01" }])), "A1")).not.toBe("2026-01-01");
  });
  it("cells.fill moves relative references", () => {
    const back = reopen(bookWith([data, { op: "cells.fill", range: "C2:C5", formula: "=B2*10" }]));
    expect(sheetXml(back)).toContain("<f>B5*10</f>");
    expect(valueAt(back, "C5")).toBe(40);
  });
  it("cells.format de-duplicates styles: 100 cells add one xf", () => {
    const b = bookWith([{ op: "cells.set", at: "A1", values: Array.from({ length: 10 }, (_, i) => Array.from({ length: 10 }, (_, j) => i * 10 + j)) }]);
    const before = cellXfs(reopen(b));
    run(b, [{ op: "cells.format", range: "A1:J10", bold: true, fill: { color: "FFFF00" } }]);
    expect(cellXfs(reopen(b)) - before).toBe(1);
  });
  it("cells.format applies a number format", () => {
    const b = bookWith([{ op: "cells.set", at: "A1", value: 0.5 }, { op: "cells.format", range: "A1", numberFormat: "percent1" }]);
    expect(partText(reopen(b), "/xl/styles.xml")).toMatch(/<numFmt [^>]*formatCode="0\.0%"/);
  });
  it("cells.clear removes values, formats keep style", () => {
    const b = bookWith([data, { op: "cells.format", range: "B2", bold: true }, { op: "cells.clear", range: "A2:B3" }]);
    const back = reopen(b);
    expect(valueAt(back, "A2")).toBeNull();
    expect(valueAt(back, "A4")).toBe("c");
    expect(sheetXml(back)).toMatch(/<c r="B2" s="\d+"\/>/);
  });
  it("cells.clear all drops values and styles", () => {
    const b = bookWith([data, { op: "cells.format", range: "B2", bold: true }, { op: "cells.clear", range: "B2", what: "all" }]);
    expect(sheetXml(reopen(b))).not.toMatch(/<c r="B2"/);
  });
});

describe("layout", () => {
  it("cells.merge writes mergeCell and rejects overlap", () => {
    const b = bookWith([{ op: "cells.merge", range: "A1:C1", center: true }]);
    expect(sheetXml(reopen(b))).toContain('<mergeCell ref="A1:C1"/>');
    expect(fails(b, [{ op: "cells.merge", range: "B1:D2" }]).code).toMatch(/merge/);
  });
  it("cells.unmerge removes the merge", () => {
    const b = bookWith([{ op: "cells.merge", range: "A1:C1" }, { op: "cells.unmerge", range: "B1" }]);
    expect(sheetXml(reopen(b))).not.toContain("<mergeCell");
  });
  it("rows.setHeight sets ht/customHeight", () => {
    const b = bookWith([data, { op: "rows.setHeight", rows: "2:3", height: 30 }]);
    expect(sheetXml(reopen(b))).toMatch(/<row r="2"[^>]*ht="30"[^>]*customHeight="1"/);
  });
  it("columns.setWidth sets a <col> width", () => {
    const b = bookWith([data, { op: "columns.setWidth", columns: "B", width: 25 }]);
    expect(sheetXml(reopen(b))).toMatch(/<col [^>]*min="2"[^>]*max="2"[^>]*width="25"/);
  });
  it("columns.autofit widens a column with long text", () => {
    const b = bookWith([{ op: "cells.set", at: "A1", values: [["short"], ["a considerably longer text value"]] }, { op: "columns.autofit" }]);
    const m = sheetXml(reopen(b)).match(/<col [^>]*min="1"[^>]*width="([\d.]+)"/);
    expect(Number(m![1])).toBeGreaterThan(20);
  });
  it("columns.autofit sizes wrapped cells to their longest word", () => {
    const b = bookWith([
      { op: "cells.set", at: "A1", values: [["Extraordinarily long words wrap"]] },
      { op: "cells.format", range: "A1", wrap: true },
      { op: "columns.autofit" },
    ]);
    const w = Number(sheetXml(reopen(b)).match(/<col [^>]*min="1"[^>]*width="([\d.]+)"/)![1]);
    expect(w).toBeGreaterThan(12);
    expect(w).toBeLessThan(25);
    const money = bookWith([
      { op: "cells.set", at: "A1", value: 1234567.5 },
      { op: "cells.format", range: "A1", wrap: true, numberFormat: "#,##0.00 \"€\"" },
      { op: "columns.autofit", min: 1 },
    ]);
    const mw = Number(sheetXml(reopen(money)).match(/<col [^>]*min="1"[^>]*width="([\d.]+)"/)![1]);
    expect(mw).toBeGreaterThan(12);
  });
  it("rows.insert shifts formulas, values and merges", () => {
    const b = bookWith([data, { op: "cells.set", at: "D1", value: "=SUM(B2:B5)" }, { op: "cells.merge", range: "F4:G4" }, { op: "rows.insert", at: 3, count: 2 }]);
    const back = reopen(b);
    expect(sheetXml(back)).toContain("<f>SUM(B2:B7)</f>");
    expect(sheetXml(back)).toContain('<mergeCell ref="F6:G6"/>');
    expect(valueAt(back, "A5")).toBe("b");
    expect(valueAt(back, "D1")).toBe(10);
  });
  it("rows.delete shrinks ranges and yields #REF! for deleted cells", () => {
    const b = bookWith([data, { op: "cells.set", at: "D1", values: [["=SUM(B2:B5)", "=B3"]] }, { op: "rows.delete", at: 3 }]);
    const x = sheetXml(reopen(b));
    expect(x).toContain("<f>SUM(B2:B4)</f>");
    expect(x).toContain("<f>#REF!</f>");
  });
  it("columns.insert / columns.delete shift references", () => {
    const b = bookWith([data, { op: "cells.set", at: "D1", value: "=B2+C2" }, { op: "columns.insert", at: "B" }]);
    expect(sheetXml(reopen(b))).toContain("<f>C2+D2</f>");
    run(b, [{ op: "columns.delete", at: "C" }]);
    expect(sheetXml(reopen(b))).toContain("#REF!");
  });
});

describe("structure", () => {
  it("table.add creates a table part with unique column names", () => {
    const b = bookWith([data, { op: "table.add", range: "A1:B5", name: "Sales", totals: { v: "sum" } }]);
    const back = reopen(b);
    const [t] = parts(back, /^\/xl\/tables\/table\d+\.xml$/);
    const xml = partText(back, t!);
    expect(xml).toContain('name="Sales"');
    expect(xml).toContain('totalsRowCount="1"');
    expect(sheetXml(back)).toContain("<tablePart ");
    expect(valueAt(back, "B6")).toBe(10);
  });
  it("table.add makes duplicate headers unique and warns; duplicate table names fail", () => {
    const b = bookWith([{ op: "cells.set", at: "A1", values: [["x", "x"], [1, 2]] }]);
    const r = run(b, [{ op: "table.add", range: "A1:B2", name: "Sales" }]);
    expect(r.warnings.some((w) => /duplicate header/.test(w.message))).toBe(true);
    expect(valueAt(reopen(b), "B1")).toBe("x2");
    expect(fails(b, [{ op: "table.add", range: "D1:E2", name: "sales" }]).code).toBe("duplicate_name");
  });
  it("table.remove drops the part but keeps data", () => {
    const b = bookWith([data, { op: "table.add", range: "A1:B5", name: "Sales" }, { op: "table.remove", name: "Sales" }]);
    const back = reopen(b);
    expect(parts(back, /\/tables\//)).toEqual([]);
    expect(valueAt(back, "A2")).toBe("a");
    expect(fails(b, [{ op: "table.remove", name: "Sales" }]).code).toBe("table_not_found");
  });
  it("name.define / name.remove", () => {
    const b = bookWith([{ op: "cells.set", at: "A1", value: 0.19 }, { op: "name.define", name: "Tax", ref: "Sheet1!A1" }, { op: "cells.set", at: "A2", value: "=Tax*100" }]);
    const back = reopen(b);
    expect(wbXml(back)).toMatch(/<definedName name="Tax"[^>]*>Sheet1!\$A\$1</);
    expect(valueAt(back, "A2")).toBe(19);
    run(b, [{ op: "name.remove", name: "Tax" }]);
    expect(wbXml(reopen(b))).not.toContain('name="Tax"');
    expect(fails(b, [{ op: "name.remove", name: "Tax" }]).code).toBe("name_not_found");
  });
  it("name.define rejects cell-like names", () => {
    expect(fails(bookWith(), [{ op: "name.define", name: "A1", ref: "B2" }]).code).toBe("invalid_name");
  });
  it("freeze writes a frozen pane", () => {
    const b = bookWith([{ op: "freeze", rows: 1, columns: 1 }]);
    expect(sheetXml(reopen(b))).toMatch(/<pane [^>]*xSplit="1"[^>]*ySplit="1"[^>]*state="frozen"|<pane [^>]*state="frozen"/);
    run(b, [{ op: "freeze", rows: 0, columns: 0 }]);
    expect(sheetXml(reopen(b))).not.toContain("<pane");
  });
  it("filter.set adds autoFilter and a _FilterDatabase name; remove clears both", () => {
    const b = bookWith([data, { op: "filter.set", range: "A1:B5" }]);
    expect(sheetXml(reopen(b))).toContain('<autoFilter ref="A1:B5"');
    expect(wbXml(reopen(b))).toContain("_xlnm._FilterDatabase");
    run(b, [{ op: "filter.set", remove: true }]);
    expect(sheetXml(reopen(b))).not.toContain("<autoFilter");
  });
  it("filter.set refuses ranges overlapping a table", () => {
    const b = bookWith([data, { op: "table.add", range: "A1:B5" }]);
    expect(fails(b, [{ op: "filter.set", range: "A1:B5" }]).code).toBe("table_filter");
  });
});

describe("rules, charts, comments, print", () => {
  it("conditionalFormat.add / clear", () => {
    const b = bookWith([data, { op: "conditionalFormat.add", range: "B2:B5", rule: { type: "cellIs", operator: "greaterThan", value: 2, format: { bold: true } } }]);
    expect(sheetXml(reopen(b))).toMatch(/<conditionalFormatting sqref="B2:B5"/);
    expect(sheetXml(reopen(b))).toContain('operator="greaterThan"');
    run(b, [{ op: "conditionalFormat.clear" }]);
    expect(sheetXml(reopen(b))).not.toContain("<conditionalFormatting");
  });
  it("conditionalFormat colorScale and formula rules", () => {
    const b = bookWith([data, { op: "conditionalFormat.add", range: "B2:B5", rule: { type: "colorScale" } }, { op: "conditionalFormat.add", range: "A2:A5", rule: { type: "formula", formula: "=$B2>1", format: { bold: true } } }]);
    const x = sheetXml(reopen(b));
    expect(x).toContain("<colorScale>");
    expect(x).toContain("<formula>$B2&gt;1</formula>");
  });
  it("validation.add writes a list and a decimal rule", () => {
    const b = bookWith([data, { op: "validation.add", range: "A2:A5", type: "list", values: ["x", "y"] }, { op: "validation.add", range: "B2", type: "decimal", min: 0, max: 1 }]);
    const x = sheetXml(reopen(b));
    expect(x).toMatch(/<dataValidation [^>]*type="list"/);
    expect(x).toMatch(/<dataValidation [^>]*type="decimal"/);
    expect(x).toContain('"x,y"');
  });
  it("chart.add creates chart and drawing parts; pie with 2 series fails", () => {
    const b = bookWith([data, { op: "chart.add", type: "column", data: "A1:B5", at: "D2", title: "T" }]);
    const back = reopen(b);
    expect(parts(back, /^\/xl\/charts\/chart\d+\.xml$/).length).toBe(1);
    expect(parts(back, /^\/xl\/drawings\/drawing\d+\.xml$/).length).toBe(1);
    expect(partText(back, parts(back, /charts\/chart\d+\.xml$/)[0]!)).toContain("Sheet1!$B$2:$B$5");
    const e = fails(b, [{ op: "chart.add", type: "pie", series: [{ values: "B2:B5" }, { values: "A2:A5" }], at: "H2" }]);
    expect(e.code).toBeTruthy();
    expect(e.message).toMatch(/pie|series/i);
  });
  it("comment.add writes a legacy note and a threaded comment", () => {
    const b = bookWith([{ op: "comment.add", cell: "A1", text: "hello" }, { op: "comment.add", cell: "B2", text: "thread", threaded: true, author: "Anna" }]);
    const back = reopen(b);
    expect(parts(back, /\/comments\d*\.xml$/).length).toBe(1);
    expect(partText(back, parts(back, /\/comments\d*\.xml$/)[0]!)).toContain("hello");
    expect(parts(back, /threadedComment/).length).toBeGreaterThan(0);
  });
  it("print.setup sets orientation, fit, area and title rows", () => {
    const b = bookWith([data, { op: "print.setup", orientation: "landscape", fitToWidth: 1, area: "A1:B5", titleRows: "1:1", footer: { center: "Page {page}" } }]);
    const back = reopen(b);
    expect(sheetXml(back)).toMatch(/<pageSetup [^>]*orientation="landscape"/);
    expect(sheetXml(back)).toContain("<headerFooter");
    expect(wbXml(back)).toMatch(/_xlnm\.Print_Area[^>]*>Sheet1!\$A\$1:\$B\$5/);
    expect(wbXml(back)).toMatch(/_xlnm\.Print_Titles[^>]*>Sheet1!\$1:\$1/);
  });
});

describe("atomicity", () => {
  it("a failed batch leaves the workbook unchanged", () => {
    const b = bookWith([data]);
    const before = Buffer.from(b.save());
    const r = execute(b, [{ op: "cells.set", at: "H1", value: "x" }, { op: "sheet.add", name: "Temp" }, { op: "cells.set", sheet: "Nope", at: "A1", value: 1 }]);
    expect(r.ok).toBe(false);
    expect(b.sheets().map((s) => s.name)).toEqual(["Sheet1"]);
    expect(valueAt(b, "H1")).toBeNull();
    expect(Buffer.from(b.save()).equals(before)).toBe(true);
  });
  it("unknown operations are rejected", () => {
    expect(fails(bookWith(), [{ op: "cells.explode" }]).code).toBeTruthy();
  });
});

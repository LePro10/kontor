import { describe, expect, it } from "vitest";
import { tokenize, untokenize, translateFormula, shiftFormula, renameSheetInFormula, normalizeFormula } from "../src/formula.js";
import { parseRange, quoteSheet, colName, colIndex, rectName } from "../src/addr.js";
import { formatValue } from "../src/numfmt.js";
import { bookWith, reopen, valueAt } from "./helpers.js";

describe("tokenizer", () => {
  it.each(["SUM(A1:B2)*2", "IF( A1 > 0 , \"a;b\" , 'x'!B$2 )", "Sales[[#Totals],[Gross]]+Tbl[@Col]", "{1,2;3,4}+#DIV/0!", "'My Sheet'!$A$1:$B$3&\"q\"\"q\"", "-A1^2%"])("is lossless for %s", (f) => {
    expect(untokenize(tokenize(f))).toBe(f);
  });
});

describe("addresses", () => {
  it("converts column names and indexes", () => {
    expect(colName(1)).toBe("B");
    expect(colName(26)).toBe("AA");
    expect(colIndex("AA")).toBe(26);
    expect(colIndex("A")).toBe(0);
  });
  it("parses ranges", () => {
    expect(parseRange("B2:D5")).toMatchObject({ r1: 1, c1: 1, r2: 4, c2: 3 });
    expect(parseRange("Data!A1")).toMatchObject({ sheet: "Data", r1: 0, c1: 0, r2: 0, c2: 0 });
    expect(rectName(parseRange("D5:B2"))).toBe("B2:D5");
    expect(() => parseRange("nonsense!!")).toThrow(/not a cell or range/);
  });
  it("quotes sheet names only when needed", () => {
    expect(quoteSheet("Sales")).toBe("Sales");
    expect(quoteSheet("My Sheet")).toBe("'My Sheet'");
    expect(quoteSheet("It's")).toBe("'It''s'");
    expect(quoteSheet("A1")).toBe("'A1'");
  });
});

describe("formula rewriting", () => {
  it("translates relative references but not absolute ones", () => {
    expect(translateFormula("B2*$C$1+D$3", 2, 1)).toBe("C4*$C$1+E$3");
  });
  it("shifts ranges on row insert", () => {
    const spec = { sheet: "S", formulaSheet: "S", axis: "row" as const, at: 3, count: 2 };
    expect(shiftFormula("SUM(B2:B5)", spec)).toBe("SUM(B2:B7)");
    expect(shiftFormula("B5", spec)).toBe("B7");
    expect(shiftFormula("B2", spec)).toBe("B2");
  });
  it("does not shift references to other sheets, but shifts qualified ones", () => {
    const spec = { sheet: "S", formulaSheet: "T", axis: "row" as const, at: 0, count: 1 };
    expect(shiftFormula("A1", spec)).toBe("A1");
    expect(shiftFormula("S!A1", spec)).toBe("S!A2");
  });
  it("produces #REF! when deleted", () => {
    const spec = { sheet: "S", formulaSheet: "S", axis: "row" as const, at: 0, count: -1 };
    expect(shiftFormula("A1+B3", spec)).toBe("#REF!+B2");
  });
  it("renames sheets with quoting", () => {
    expect(renameSheetInFormula("Inputs!B2*3+Other!A1", "Inputs", "My Inputs")).toBe("'My Inputs'!B2*3+Other!A1");
  });
  it("normalizes: strips =, uppercases, adds _xlfn.", () => {
    expect(normalizeFormula("=sum(a1:a3)").text).toBe("SUM(a1:a3)");
    expect(normalizeFormula("=xlookup(1,A:A,B:B)").text).toBe("_xlfn.XLOOKUP(1,A:A,B:B)");
    expect(normalizeFormula("=SUM(A1:A2)").functions).toEqual(["SUM"]);
  });
  it("rejects ';' separators and empty formulas", () => {
    expect(() => normalizeFormula("=SUM(A1;A2)")).toThrow(/separator/);
    expect(() => normalizeFormula("=")).toThrow(/empty/);
    expect(() => normalizeFormula("={1;2}")).not.toThrow();
  });
});

describe("number formats", () => {
  it("formats numbers, percents, dates", () => {
    expect(formatValue(1234.5, "#,##0.00")).toBe("1,234.50");
    expect(formatValue(0.256, "0.0%")).toBe("25.6%");
    expect(formatValue(1.5, "General")).toBe("1.5");
    expect(formatValue(46023, "yyyy-mm-dd")).toBe("2026-01-01");
    expect(formatValue(-5, "0;(0)")).toBe("(5)");
  });
});

describe("calculation engine (cached values)", () => {
  const book = bookWith([
    { op: "cells.set", at: "A1", values: [
      ["k", "v", "w"], ["a", 1, 10], ["b", 2, 20], ["a", 3, 30], ["c", 4, 40],
    ] },
    { op: "cells.set", at: "E1", values: [[
      "=SUM(B2:B5)", "=IF(B2>1,\"big\",\"small\")", "=SUMIFS(C2:C5,A2:A5,\"a\")", "=VLOOKUP(\"b\",A2:C5,3,FALSE)",
      "=INDEX(C2:C5,MATCH(\"c\",A2:A5,0))", "=ROUND(2.567,1)", "=EOMONTH(DATE(2026,1,15),1)", "=ROUND(-PMT(0.01,12,1000),2)",
      "=UPPER(LEFT(\"hello\",2))&LEN(\"abc\")", "=1/0", "=IFERROR(1/0,\"x\")", "=AVERAGE(B2:B5)", "=COUNTIF(A2:A5,\"a\")",
    ]] },
  ]);
  const back = reopen(book);
  it.each([
    ["E1", 10], ["F1", "small"], ["G1", 40], ["H1", 20], ["I1", 40], ["J1", 2.6], ["K1", 46081], ["L1", 88.85],
    ["M1", "HE3"], ["O1", "x"], ["P1", 2.5], ["Q1", 2],
  ])("%s", (ref, expected) => {
    expect(valueAt(back, ref as string)).toEqual(expected);
  });
  it("yields #DIV/0!", () => {
    expect(JSON.stringify(valueAt(back, "N1"))).toContain("DIV/0");
  });
});

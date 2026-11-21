import { describe, expect, it } from "vitest";
import { execute } from "@kontor/core";
import { applySheets, inspectSpreadsheet, SheetsSession, sheetsOps } from "../src/sheets.js";
import { spreadsheetFixture } from "./fixtures.js";
import { MockFetch, mockClient } from "./mock.js";

function mockSheets() {
  return new MockFetch()
    .on("GET", /spreadsheets\/s1\?fields=/, () => spreadsheetFixture())
    .on("GET", /spreadsheets\/s1\?includeGridData=true/, () => ({
      sheets: [
        {
          properties: { title: "Data" },
          data: [{ rowData: [{ values: [{ formattedValue: "Month" }, { formattedValue: "Revenue" }] }, { values: [{ formattedValue: "Jan" }, { formattedValue: "1.000" }] }, { values: [{ formattedValue: "Sum" }, { formattedValue: "1.000", userEnteredValue: { formulaValue: "=SUM(B2:B2)" } }] }] }],
        },
        { properties: { title: "My Sheet" }, data: [{}] },
      ],
    }))
    .on("POST", /spreadsheets\/s1:batchUpdate/, () => ({ replies: [] }));
}

describe("sheets (route B)", () => {
  it("parses A1 ranges, quoted sheet names and named ranges", async () => {
    const s = await SheetsSession.open(mockClient(mockSheets()), "s1");
    expect(s.range("B2")).toEqual({ sheetId: 0, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 1, endColumnIndex: 2 });
    expect(s.range("'My Sheet'!A1:C10")).toEqual({ sheetId: 42, startRowIndex: 0, endRowIndex: 10, startColumnIndex: 0, endColumnIndex: 3 });
    expect(s.range("Data!$AA$3")).toMatchObject({ startColumnIndex: 26, startRowIndex: 2 });
    expect(s.range("Data!A:B")).toEqual({ sheetId: 0, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: 2 });
    expect(s.range("Revenue")).toMatchObject({ sheetId: 0, startRowIndex: 1, endRowIndex: 4 });
    expect(() => s.range("Nope!A1")).toThrow(/Sheet "Nope" not found/);
    // Unknown IDs and typos must not turn into column ranges like KT:ABC or REVENU.
    expect(() => s.range("kt:abc")).toThrow(expect.objectContaining({ code: "id_not_found" }));
    expect(() => s.range("Revenu")).toThrow(expect.objectContaining({ code: "invalid_range" }));
    expect(() => s.range("Rev")).toThrow(expect.objectContaining({ code: "invalid_range" }));
    expect(() => s.range("A1:")).toThrow(expect.objectContaining({ code: "invalid_range" }));
  });

  it("maps values, formulas, formats and names to one batchUpdate (snapshot)", async () => {
    const mock = mockSheets();
    const s = await SheetsSession.open(mockClient(mock), "s1");
    const r = await applySheets(s, [
      { op: "cells.set", at: "Data!A5", values: [["Total", "=SUM(Revenue)", 3.5, true, null, { text: "=not a formula" }]] },
      { op: "cells.format", range: "Data!A1:B1", bold: true, background: "#FFEECC", align: "center", numberFormat: { type: "CURRENCY", pattern: "#,##0 €" } },
      { op: "name.add", id: "kt:sales.total", range: "Data!B5" },
      { op: "cells.set", at: "kt:sales.total", values: [[42]] },
    ]);
    expect(r.ok).toBe(true);
    expect(r.results[0]!.result).toEqual({ range: "Data!A5:F5" });
    expect(r.results[2]!.result).toEqual({ name: "kt_sales_total" });
    expect(mock.batches()).toMatchSnapshot();
  });

  it("rejects empty formats and invalid names", async () => {
    const s = await SheetsSession.open(mockClient(mockSheets()), "s1");
    expect(execute(s, [{ op: "cells.format", range: "A1" }], sheetsOps).error?.code).toBe("invalid_args");
    expect(execute(s, [{ op: "name.add", id: "bad name", range: "A1" }], sheetsOps).error?.code).toBe("invalid_name");
    expect(execute(s, [{ op: "name.add", id: "Revenue", range: "A1" }], sheetsOps).error?.code).toBe("duplicate_id");
  });

  it("inspects with the inspectWorkbook text layout", async () => {
    const mock = mockSheets();
    const s = await SheetsSession.open(mockClient(mock), "s1");
    expect(await inspectSpreadsheet(s)).toBe(
      ["workbook: 2 sheet(s), theme (google), locale de_DE", "names: Revenue=Data!B2:B4", "", "[1] Data: A1:B3 (frozen A2, 1 chart(s))", "  1: Month | Revenue", "  2: Jan | 1.000", "  3: Sum | 1.000 {=SUM(B2:B2)}", "", "[2] My Sheet: empty"].join("\n"),
    );
    const url = new URL(mock.calls.at(-1)!.url);
    expect(url.searchParams.getAll("ranges")).toEqual(["Data!A1:K13", "'My Sheet'!A1:K13"]);
  });
});

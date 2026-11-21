import { describe, expect, it } from "vitest";
import { bookWith, reopen, sheetXml, valueAt } from "./helpers.js";

describe("smoke", () => {
  it("writes values and formulas with cached results", () => {
    const book = bookWith([
      { op: "cells.set", at: "A1", values: [["Item", "Qty", "Price", "Total"], ["Pen", 3, 1.5, "=B2*C2"], ["Ink", 2, 4, "=B3*C3"], ["Sum", null, null, "=SUM(D2:D3)"]] },
      { op: "cells.format", range: "A1:D1", style: "Header" },
      { op: "cells.format", range: "C2:D4", numberFormat: "currency" },
    ]);
    const back = reopen(book);
    expect(valueAt(back, "D2")).toBe(4.5);
    expect(valueAt(back, "D4")).toBe(12.5);
    expect(valueAt(back, "A1")).toBe("Item");
    expect(sheetXml(back)).toContain("<f>SUM(D2:D3)</f><v>12.5</v>");
  });
});

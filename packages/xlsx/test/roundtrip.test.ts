/**
 * Acceptance test of "the file is the truth": a real Excel file (plus parts a person or Excel
 * added that Kontor knows nothing about: pivot table, VBA project, slicer, a foreign cell style)
 * is opened, patched with operations, and everything Kontor did not touch stays byte for byte.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OpcPackage } from "@kontor/opc";
import { Workbook, execute } from "../src/index.js";
import { bookWith, run } from "./helpers.js";

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../tools/validate/test/fixtures/${name}`, import.meta.url))));
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
const text = (pkg: OpcPackage, part: string) => new TextDecoder().decode(pkg.getBytes(part));

const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PIVOT_CACHE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<pivotCacheDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}" r:id="rId1" refreshedBy="Anna" refreshedDate="45000.5" createdVersion="6" refreshedVersion="6" minRefreshableVersion="3" recordCount="2"><cacheSource type="worksheet"><worksheetSource ref="A1:B3" sheet="xl_log"/></cacheSource><cacheFields count="2"><cacheField name="Date" numFmtId="0"><sharedItems/></cacheField><cacheField name="Name" numFmtId="0"><sharedItems/></cacheField></cacheFields></pivotCacheDefinition>`;
const PIVOT_RECORDS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<pivotCacheRecords xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0"/>`;
const PIVOT_TABLE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<pivotTableDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" name="PivotTable1" cacheId="7" dataCaption="Values" updatedVersion="6" createdVersion="6"><location ref="H1:I3" firstHeaderRow="1" firstDataRow="1" firstDataCol="0"/><pivotFields count="2"><pivotField showAll="0"/><pivotField showAll="0"/></pivotFields></pivotTableDefinition>`;
const VBA = Uint8Array.from({ length: 512 }, (_, i) => (i * 131 + 7) % 256);
const SLICER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<slicers xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="x"><slicer name="Name" cache="Slicer_Name" caption="Name" rowHeight="241300"/></slicers>`;
const SLICER_CACHE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<slicerCacheDefinition xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" name="Slicer_Name" sourceName="Name"><pivotTables><pivotTable tabId="1" name="PivotTable1"/></pivotTables><data><tabular pivotCacheId="7"><items count="0"/></tabular></data></slicerCacheDefinition>`;
const WB_EXT = `<extLst><ext uri="{BBE1A952-AA13-448e-AADC-164F8A28A991}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:slicerCaches><x14:slicerCache r:id="rIdSlicerCache"/></x14:slicerCaches></ext></extLst>`;

/** What Excel and a person add to the file between two agent calls. */
function humanEdit(bytes: Uint8Array): Uint8Array {
  const pkg = OpcPackage.open(bytes);
  const wb = "/xl/workbook.xml";
  pkg.addPart("/xl/pivotCache/pivotCacheDefinition1.xml", PIVOT_CACHE, "application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml");
  pkg.addPart("/xl/pivotCache/pivotCacheRecords1.xml", PIVOT_RECORDS, "application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheRecords+xml");
  pkg.addRel("/xl/pivotCache/pivotCacheDefinition1.xml", `${R}/pivotCacheRecords`, "/xl/pivotCache/pivotCacheRecords1.xml", { id: "rId1" });
  const cacheRel = pkg.addRel(wb, `${R}/pivotCacheDefinition`, "/xl/pivotCache/pivotCacheDefinition1.xml");
  pkg.addPart("/xl/pivotTables/pivotTable1.xml", PIVOT_TABLE, "application/vnd.openxmlformats-officedocument.spreadsheetml.pivotTable+xml");
  pkg.addRel("/xl/pivotTables/pivotTable1.xml", `${R}/pivotCacheDefinition`, "/xl/pivotCache/pivotCacheDefinition1.xml");
  pkg.addRel("/xl/worksheets/sheet1.xml", `${R}/pivotTable`, "/xl/pivotTables/pivotTable1.xml");
  pkg.addPart("/xl/vbaProject.bin", VBA, "application/vnd.ms-office.vbaProject");
  pkg.addRel(wb, "http://schemas.microsoft.com/office/2006/relationships/vbaProject", "/xl/vbaProject.bin");
  pkg.setContentType(wb, "application/vnd.ms-excel.sheet.macroEnabled.main+xml");
  pkg.addPart("/xl/slicers/slicer1.xml", SLICER, "application/vnd.ms-excel.slicer+xml");
  pkg.addRel("/xl/worksheets/sheet1.xml", "http://schemas.microsoft.com/office/2007/relationships/slicer", "/xl/slicers/slicer1.xml");
  pkg.addPart("/xl/slicerCaches/slicerCache1.xml", SLICER_CACHE, "application/vnd.ms-excel.slicerCache+xml");
  pkg.addRel(wb, "http://schemas.microsoft.com/office/2007/relationships/slicerCache", "/xl/slicerCaches/slicerCache1.xml", { id: "rIdSlicerCache" });
  let xml = text(pkg, wb);
  xml = xml.replace("</workbook>", `<pivotCaches><pivotCache cacheId="7" r:id="${cacheRel}"/></pivotCaches>${WB_EXT}</workbook>`);
  pkg.setBytes(wb, new TextEncoder().encode(xml));
  let styles = text(pkg, "/xl/styles.xml");
  styles = styles.replace(/<cellStyles count="(\d+)">/, (_, n) => `<cellStyles count="${Number(n) + 1}"><cellStyle name="Fancy Human Style" xfId="0" customBuiltin="1"/>`);
  pkg.setBytes("/xl/styles.xml", new TextEncoder().encode(styles));
  return pkg.save();
}

describe("round trip with a real Excel file", () => {
  const original = fixture("office-worksheets.xlsx");
  const edited = humanEdit(original);
  const before = OpcPackage.open(edited);

  it("opening and saving without operations changes no part", () => {
    const book = Workbook.open(edited);
    book.sheet("xl_log").read(1, 1);
    const after = OpcPackage.open(book.save());
    for (const part of before.partNames()) expect(same(after.getBytes(part), before.getBytes(part)), part).toBe(true);
    expect(after.partNames().sort()).toEqual(before.partNames().sort());
  });

  it("patching cells leaves pivot, VBA, slicer, other sheets and foreign styles intact", () => {
    const book = Workbook.open(edited);
    expect(book.isMacroEnabled).toBe(true);
    run(book, [
      { op: "cells.set", sheet: "xl_log", at: "F2", values: [[42, "=F2*2", "Kontor"]] },
      { op: "cells.format", sheet: "xl_log", range: "F2:H2", bold: true, numberFormat: "#,##0.0" },
    ]);
    const after = OpcPackage.open(book.save());
    const changed = new Set(["/xl/worksheets/sheet1.xml", "/xl/styles.xml", "/xl/sharedStrings.xml", "/xl/workbook.xml"]);
    for (const part of before.partNames()) {
      if (changed.has(part)) continue;
      expect(same(after.getBytes(part), before.getBytes(part)), part).toBe(true);
    }
    expect(after.contentTypeOf("/xl/workbook.xml")).toBe("application/vnd.ms-excel.sheet.macroEnabled.main+xml");
    const wb = text(after, "/xl/workbook.xml");
    expect(wb).toContain('<pivotCache cacheId="7"');
    expect(wb).toContain("x14:slicerCache");
    expect(wb).toContain('fullCalcOnLoad="1"');
    const styles = text(after, "/xl/styles.xml");
    expect(styles).toContain("Fancy Human Style");
    // Existing xfs keep their positions: the original cellXfs are a prefix of the new ones.
    const oldXfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(text(before, "/xl/styles.xml"))![1]!;
    expect(/<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(styles)![1]!.startsWith(oldXfs)).toBe(true);
    const sheet = text(after, "/xl/worksheets/sheet1.xml");
    expect(sheet).toContain("<f>F2*2</f><v>84</v>");
    // The untouched rows of the patched sheet are unchanged text.
    const firstRows = /<row r="1".*?<\/row>/s.exec(text(before, "/xl/worksheets/sheet1.xml"))![0];
    expect(sheet).toContain(firstRows);
    const reopened = Workbook.open(after.save());
    expect(reopened.sheet("xl_log").read(1, 7).value).toBe("Kontor");
  });

  it("a failing batch leaves the workbook as it was and the next batch works", () => {
    const book = Workbook.open(edited);
    const r = execute(book, [
      { op: "cells.set", sheet: "xl_log", at: "F2", value: "first" },
      { op: "cells.format", sheet: "xl_log", range: "F2", style: "No Such Style" },
    ]);
    expect(r.ok).toBe(false);
    run(book, [{ op: "cells.set", sheet: "xl_log", at: "F3", value: "second" }]);
    const reopened = Workbook.open(book.save());
    expect(reopened.sheet("xl_log").read(1, 5).value).toBe(null);
    expect(reopened.sheet("xl_log").read(2, 5).value).toBe("second");
  });

  it("keeps web extensions of another real file", () => {
    const bing = fixture("office-ext-bing.xlsx");
    const book = Workbook.open(bing);
    run(book, [{ op: "cells.set", at: "A1", value: 1 }]);
    const after = OpcPackage.open(book.save());
    const pre = OpcPackage.open(bing);
    for (const part of ["/xl/webextensions/webextension1.xml", "/xl/drawings/drawing1.xml", "/xl/media/image1.png"]) expect(same(after.getBytes(part), pre.getBytes(part)), part).toBe(true);
  });

  it("round-trips a Kontor workbook edited by hand", () => {
    const made = bookWith([{ op: "cells.set", at: "A1", values: [["a", 1], ["b", 2]] }]).save();
    const pkg = OpcPackage.open(made);
    const part = "/xl/worksheets/sheet1.xml";
    pkg.setBytes(part, new TextEncoder().encode(text(pkg, part).replace("</worksheet>", `<extLst><ext uri="{DEADBEEF-0000-4000-8000-000000000001}"><v:state xmlns:v="urn:example:vendor">keep</v:state></ext></extLst></worksheet>`)));
    const book = Workbook.open(pkg.save());
    run(book, [{ op: "cells.set", at: "C1", value: "=B1+B2" }]);
    const xml = new TextDecoder().decode(OpcPackage.open(book.save()).getBytes(part));
    expect(xml).toContain('<v:state xmlns:v="urn:example:vendor">keep</v:state>');
    expect(xml).toContain("<f>B1+B2</f><v>3</v>");
  });

  it("expands shared formulas before patching and drops a stale calcChain", () => {
    const made = bookWith([{ op: "cells.set", at: "A1", values: [[1], [2], [3], [4]] }]).save();
    const pkg = OpcPackage.open(made);
    const part = "/xl/worksheets/sheet1.xml";
    let xml = text(pkg, part);
    // What Excel writes after filling B1 down to B3: one master formula, two dependents.
    xml = xml
      .replace(/(<c r="A1"[^>]*>.*?<\/c>)/, '$1<c r="B1"><f t="shared" ref="B1:B3" si="0">A1*2</f><v>2</v></c>')
      .replace(/(<c r="A2"[^>]*>.*?<\/c>)/, '$1<c r="B2"><f t="shared" si="0"/><v>4</v></c>')
      .replace(/(<c r="A3"[^>]*>.*?<\/c>)/, '$1<c r="B3"><f t="shared" si="0"/><v>6</v></c>');
    pkg.setBytes(part, new TextEncoder().encode(xml));
    pkg.addPart("/xl/calcChain.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><c r="B1" i="1"/><c r="B2"/><c r="B3"/></calcChain>`, "application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml");
    pkg.addRel("/xl/workbook.xml", `${R}/calcChain`, "/xl/calcChain.xml");
    const book = Workbook.open(pkg.save());
    expect(book.sheet().read(2, 1).formula).toBe("A3*2");
    run(book, [{ op: "cells.set", at: "B1", value: 100 }]);
    const sheet = book.sheet();
    expect(sheet.read(1, 1).formula).toBe("A2*2");
    expect(sheet.read(2, 1).formula).toBe("A3*2");
    run(book, [{ op: "rows.insert", at: 1, count: 2 }]);
    const out = OpcPackage.open(book.save());
    const after = text(out, part);
    expect(after).not.toContain('t="shared"');
    expect(after).toContain('<c r="B4"><f>A4*2</f><v>4</v></c>');
    expect(after).toContain('<c r="B5"><f>A5*2</f><v>6</v></c>');
    expect(out.hasPart("/xl/calcChain.xml")).toBe(false);
    expect(text(out, "/xl/_rels/workbook.xml.rels")).not.toContain("calcChain");
    expect(text(out, "/[Content_Types].xml")).not.toContain("calcChain");
  });
});

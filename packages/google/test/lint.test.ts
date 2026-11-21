import { describe, expect, it } from "vitest";
import { OpcPackage } from "@kontor/opc";
import { GOOGLE_RULES, lintDeckForGoogle, lintDocumentForGoogle, lintForGoogle, lintWorkbookForGoogle, scanOoxmlFeatures } from "../src/lint.js";

function zip(parts: Record<string, string>): Uint8Array {
  const pkg = OpcPackage.create();
  for (const [name, xml] of Object.entries(parts)) pkg.addPart(name, xml, "application/xml");
  return pkg.save();
}

const rules = (f: { rule: string }[]) => f.map((x) => x.rule);

describe("lint target google", () => {
  it("flags Morph, lossy animations, charts, kt names and unknown fonts on decks", () => {
    const findings = lintDeckForGoogle({
      theme: { fonts: { heading: "Calibri", body: "Inter" } },
      slides: [
        { index: 1, transition: { type: "morph" }, animations: [{ class: "entrance", effect: "fade" }, { class: "emphasis", effect: "pulse" }], shapes: [{ id: "kt:c", type: "chart" }] },
        { index: 2, transition: { type: "push" }, animations: [{ class: "entrance", effect: "fly" }], shapes: [] },
      ],
    });
    expect(rules(findings)).toEqual(["google/morph", "google/animation", "google/chart", "google/transition", "google/animation", "google/kt-names", "google/font"]);
    expect(findings[1]!.message).toContain("emphasis:pulse");
    expect(findings[4]!.severity).toBe("info");
    expect(findings[6]!.message).toContain("Calibri");
    expect(findings.every((f) => /\[(documented|assumed)\]$/.test(f.message))).toBe(true);
  });

  it("flags content controls, tracked changes and the TOC on documents", () => {
    const f = lintDocumentForGoogle({ theme: { fonts: { heading: "Georgia", body: "Arial" } }, blocks: [{ id: "kt:a", type: "paragraph" }, { type: "toc" }], revisions: [{}, {}] });
    expect(rules(f)).toEqual(["google/content-control", "google/tracked-changes", "google/toc"]);
  });

  it("flags tables, structured references and macros on workbooks", () => {
    const text = "workbook: 1 sheet(s), theme x, locale en-US, macro-enabled\n\n[1] Data: A1:C4\n  table Sales A1:C4: A | B | C\n  2: 1 | 2 | 3 {=Sales[@A]*2}";
    expect(rules(lintWorkbookForGoogle(text))).toEqual(["google/table-object", "google/macro"]);
    expect(lintForGoogle(text)[0]!.message).toContain("1 formula(s) with structured references");
  });

  it("scans OOXML for features inspect cannot see", () => {
    const pptx = zip({
      "/ppt/presentation.xml": "<p:presentation/>",
      "/ppt/slides/slide1.xml": '<p:sld><a:blip><a:duotone/></a:blip><p:timing><p:par><p:cTn id="3" presetClass="entr"/></p:par></p:timing><p159:morph/></p:sld>',
      "/ppt/theme/theme1.xml": '<a:theme><a:majorFont><a:latin typeface="Fraunces"/></a:majorFont><a:minorFont><a:latin typeface="Inter"/></a:minorFont></a:theme>',
      "/ppt/charts/chart1.xml": "<c:chartSpace/>",
    });
    const f = scanOoxmlFeatures(pptx);
    expect(f).toMatchObject({ kind: "pptx", morph: 1, imageEffects: 1, charts: 1, animations: 1, themeFonts: ["Fraunces", "Inter"] });
    expect(rules(lintDeckForGoogle({ slides: [] }, f))).toEqual(["google/morph", "google/image-effect", "google/font"]);

    const xlsx = zip({
      "/xl/workbook.xml": "<workbook/>",
      "/xl/worksheets/sheet1.xml": '<worksheet><c><f>SUM(Sales[Revenue])</f></c><conditionalFormatting><cfRule><dataBar/></cfRule><cfRule><iconSet/></cfRule></conditionalFormatting><extLst><x14:conditionalFormatting><x14:cfRule><x14:dataBar/></x14:cfRule></x14:conditionalFormatting></extLst></worksheet>',
      "/xl/tables/table1.xml": "<table/>",
      "/xl/vbaProject.bin": "binary",
    });
    const x = scanOoxmlFeatures(xlsx);
    expect(x).toMatchObject({ kind: "xlsx", tables: 1, structuredRefs: 1, dataBars: 1, iconSets: 1, macros: true });
    expect(rules(lintWorkbookForGoogle("", x))).toEqual(["google/table-object", "google/data-bar", "google/macro"]);

    const docx = zip({ "/word/document.xml": '<w:document><w:sdt></w:sdt><w:sdt></w:sdt><w:ins w:id="1"/><w:fldSimple w:instr="SEQ"/></w:document>' });
    expect(scanOoxmlFeatures(docx)).toMatchObject({ kind: "docx", contentControls: 2, trackedChanges: 1, fields: 1 });
  });

  it("documents every rule with an evidence level", () => {
    expect(GOOGLE_RULES.every((r) => r.evidence === "documented" || r.evidence === "assumed")).toBe(true);
    expect(new Set(GOOGLE_RULES.map((r) => r.rule)).size).toBe(GOOGLE_RULES.length);
  });
});

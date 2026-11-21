/** Every operation once, checked against the XML Word expects - plus the traps that make Word "repair" a file. */
import { describe, expect, it } from "vitest";
import { attr, child, children, descendants, is, type XmlElement } from "@kontor/opc";
import { Document, WNS, WREL, docxOps, execute, inspectDocument, listBlocks, listComments, listRevisions, listSections, visibleText } from "../src/index.js";
import { bodyXml, docWith, fails, partText, png, reopen, result, run } from "./helpers.js";
import { FIXED, sinkOps } from "./sink.js";

const STYLES = "/word/styles.xml";
const all = (doc: Document, name: string): XmlElement[] => descendants(doc.root(), name);
const block = (doc: Document, id: string) => listBlocks(doc).find((b) => b.id === id)!;
const text = (doc: Document, id: string) => visibleText(block(doc, id).content[0]!);

describe("doc.create and doc.setTheme", () => {
  it("writes a complete style sheet, settings, theme and properties", () => {
    const doc = docWith();
    const styles = partText(doc, STYLES);
    for (const name of ["Normal", "Title", "Subtitle", "heading 1", "heading 2", "heading 3", "heading 4", "Quote", "caption", "List Paragraph", "toc 1", "toc 2", "toc 3", "Kontor Table", "Hyperlink", "footnote text"]) {
      expect(styles, name).toContain(`<w:name w:val="${name}"/>`);
    }
    // Body text settings live in the defaults: widow control and line spacing between 1.15 and 1.4.
    const line = Number(/<w:pPrDefault>.*?w:line="(\d+)"/s.exec(styles)![1]) / 240;
    expect(line).toBeGreaterThanOrEqual(1.15);
    expect(line).toBeLessThanOrEqual(1.4);
    expect(styles).toContain("<w:widowControl/>");
    expect(/<w:style [^>]*w:styleId="Heading1">.*?<\/w:style>/s.exec(styles)![0]).toContain("<w:keepNext/>");
    expect(partText(doc, "/word/settings.xml")).toContain('w:name="compatibilityMode"');
    expect(doc.lang).toBe("en-GB");
    expect(listSections(doc)[0]!.page.w).toBeCloseTo(595.3, 0); // A4 outside the US
    expect(listSections(docWith([], { lang: "en-US" }))[0]!.page.w).toBe(612);
  });

  it("refuses a second doc.create and unknown themes, with a hint", () => {
    const doc = docWith();
    expect(fails(doc, [{ op: "doc.create" }]).code).toBe("document_exists");
    const err = fails(Document.empty(), [{ op: "doc.create", theme: "neon" }]);
    expect(err.message + err.hint).toMatch(/editorial/);
  });

  it("hyphenation and heading numbers are document settings", () => {
    const doc = docWith([{ op: "heading.add", text: "One" }], { hyphenation: true, headingNumbers: true });
    expect(partText(doc, "/word/settings.xml")).toContain("<w:autoHyphenation/>");
    expect(/w:styleId="Heading1">.*?<\/w:style>/s.exec(partText(doc, STYLES))![0]).toContain("<w:numPr>");
    run(doc, [{ op: "heading.setNumbering", on: false }]);
    expect(/w:styleId="Heading1">.*?<\/w:style>/s.exec(partText(doc, STYLES))![0]).not.toContain("<w:numPr>");
  });

  it("doc.setTheme swaps fonts and colors but keeps the style ids in use", () => {
    const doc = docWith([{ op: "heading.add", text: "Stays a heading", id: "h" }]);
    const before = partText(doc, "/word/theme/theme1.xml");
    const r = run(doc, [{ op: "doc.setTheme", theme: "swiss" }]);
    expect(result<{ stylesReplaced: number }>(r).stylesReplaced).toBeGreaterThan(10);
    expect(partText(doc, "/word/theme/theme1.xml")).not.toBe(before);
    expect(block(reopen(doc), "kt:h").level).toBe(1);
    expect(inspectDocument(doc).theme).toMatchObject({ name: "swiss" });
  });
});

describe("sections", () => {
  it("section.update sets margins, columns and header/footer with real page fields", () => {
    const doc = docWith([{ op: "section.update", margins: { left: "30mm" }, columns: { count: 2, gap: 18 }, header: { left: "{title}", right: "Draft" }, footer: { center: "{page} / {pages}" } }]);
    const sectPr = children(doc.body(), "w:sectPr")[0]!;
    expect(attr(child(sectPr, "w:pgMar")!, "w:left")).toBe("1701");
    expect(attr(child(sectPr, "w:cols")!, "w:num")).toBe("2");
    const footerRel = doc.package.relsByType(doc.mainPart, WREL.footer)[0]!;
    const footer = partText(doc, footerRel.partName!);
    expect(footer).toMatch(/w:instr="\s*PAGE\s*"/);
    expect(footer).toMatch(/w:instr="\s*NUMPAGES\s*"/);
    expect(doc.package.relsByType(doc.mainPart, WREL.header)).toHaveLength(1);
  });

  it("first-page and even-page headers switch on titlePg and evenAndOddHeaders", () => {
    const doc = docWith([{ op: "section.update", header: "Odd", headerFirst: "", headerEven: "Even", footerFirst: { center: "First" } }]);
    const sectPr = children(doc.body(), "w:sectPr")[0]!;
    expect(child(sectPr, "w:titlePg")).not.toBeNull();
    expect(children(sectPr, "w:headerReference").map((r) => attr(r, "w:type")).sort()).toEqual(["default", "even", "first"]);
    expect(partText(doc, "/word/settings.xml")).toContain("<w:evenAndOddHeaders/>");
    // Child order of sectPr is fixed by the schema: references first, then pgSz.
    const names = Array.from(sectPr.childNodes).filter((n) => n.nodeType === 1).map((n) => (n as XmlElement).localName);
    expect(names.indexOf("pgSz")).toBeGreaterThan(names.lastIndexOf("footerReference"));
  });

  it("section.add splits the document: the break lives in the last paragraph before it", () => {
    const doc = docWith([
      { op: "paragraph.add", text: "Portrait page." },
      { op: "section.add", orientation: "landscape", pageNumberStart: 1, pageNumberFormat: "lowerRoman", footer: { right: "{page}" } },
      { op: "paragraph.add", text: "Landscape page." },
    ]);
    const sections = listSections(doc);
    expect(sections).toHaveLength(2);
    expect(sections[0]!.landscape).toBe(false);
    expect(sections[1]!.landscape).toBe(true);
    expect(sections[1]!.page.w).toBeGreaterThan(sections[1]!.page.h);
    const inner = all(doc, "w:sectPr").find((s) => is(s.parentNode!, "w:pPr"))!;
    expect(child(inner, "w:footerReference")).toBeNull();
    const last = children(doc.body(), "w:sectPr")[0]!;
    expect(attr(child(last, "w:pgNumType")!, "w:fmt")).toBe("lowerRoman");
    expect(attr(child(last, "w:pgSz")!, "w:orient")).toBe("landscape");
    expect(fails(doc, [{ op: "section.update", section: 5, columns: 2 }]).code).toBe("section_not_found");
    // The break never lands inside a content control: after a tagged block it gets its own paragraph.
    const tagged = docWith([{ op: "paragraph.add", id: "cover", text: "Cover" }, { op: "list.add", id: "l", items: ["x"] }, { op: "section.add" }, { op: "content.add", id: "g", blocks: [{ type: "paragraph", text: "in group" }] }]);
    for (const s of all(tagged, "w:sectPr")) expect(is(s.parentNode!, "w:body") || is(s.parentNode!.parentNode!.parentNode!, "w:body")).toBe(true);
    expect(fails(tagged, [{ op: "section.add", endOf: "kt:g" }]).code).toBe("invalid_position");
    // sectionBreak.add: a continuous break keeps the page setup of the section it splits.
    const r = run(doc, [{ op: "sectionBreak.add", type: "continuous" }, { op: "section.update", columns: 2 }]);
    expect(result<{ section: number; landscape: boolean }>(r, 0)).toMatchObject({ section: 3, landscape: true });
    expect(listSections(doc).map((s) => s.columns)).toEqual([1, 1, 2]);
    expect(attr(child(children(doc.body(), "w:sectPr")[0]!, "w:type")!, "w:val")).toBe("continuous");
  });
});

describe("text", () => {
  it("headings use heading styles; deeper levels than the document defines are refused", () => {
    const doc = docWith([{ op: "heading.add", text: "Top", id: "a" }, { op: "heading.add", text: "Sub", level: 2, id: "b", pageBreakBefore: true }]);
    expect(block(doc, "kt:a").styleId).toBe("Heading1");
    expect(block(doc, "kt:b").level).toBe(2);
    expect(bodyXml(doc)).toContain("<w:pageBreakBefore/>");
    expect(fails(doc, [{ op: "heading.add", text: "Too deep", level: 7 }]).code).toBe("unknown_style");
  });

  it("rich runs: bold, italic, code, color, superscript, links, line breaks", () => {
    const doc = docWith([
      { op: "paragraph.add", id: "p", text: "**bold** *italic* `code` [site](https://example.org/?a=1&b=2) plain\nnext" },
      { op: "paragraph.add", id: "q", text: [{ text: "x", baseline: "super" }, { text: "red", color: "#B00020" }, { text: "accent", color: "accent1" }, { text: "u", underline: true, strike: true }] },
    ]);
    const xml = bodyXml(doc);
    expect(xml).toMatch(/<w:rPr><w:b\/><w:bCs\/><\/w:rPr><w:t>bold<\/w:t>/);
    expect(xml).toMatch(/<w:i\/><w:iCs\/><\/w:rPr><w:t>italic<\/w:t>/);
    expect(xml).toMatch(/<w:rStyle w:val="Code"\/><\/w:rPr><w:t>code<\/w:t>/);
    expect(xml).toContain('<w:vertAlign w:val="superscript"/>');
    expect(xml).toContain('<w:color w:val="B00020"/>');
    expect(xml).toMatch(/<w:color w:val="[0-9A-F]{6}" w:themeColor="accent1"\/>/);
    expect(xml).toContain("<w:br/>");
    const link = all(doc, "w:hyperlink")[0]!;
    const rel = doc.package.getRel(doc.mainPart, attr(link, "r:id")!)!;
    expect(rel.target).toBe("https://example.org/?a=1&b=2");
    expect(rel.external).toBe(true);
    expect(text(doc, "kt:p")).toContain("bold italic code site plain");
  });

  it("paragraph.setText keeps style and id; paragraph.update changes the style", () => {
    const doc = docWith([{ op: "paragraph.add", id: "p", text: "Old", style: "Quote", align: "center" }]);
    run(doc, [{ op: "paragraph.setText", id: "p", text: "New *text*" }]);
    expect(text(doc, "kt:p")).toBe("New text");
    expect(block(doc, "kt:p").styleId).toBe("Quote");
    expect(bodyXml(doc)).toContain('<w:jc w:val="center"/>');
    run(doc, [{ op: "paragraph.update", id: "p", level: 2 }]);
    expect(block(doc, "kt:p").level).toBe(2);
    expect(fails(doc, [{ op: "paragraph.update", id: "p", style: "No Such Style" }]).code).toBe("unknown_style");
  });

  it("paragraph.remove and paragraph.move work on any block", () => {
    const doc = docWith([
      { op: "paragraph.add", id: "a", text: "A" },
      { op: "paragraph.add", id: "b", text: "B" },
      { op: "list.add", id: "l", items: ["one", "two"] },
    ]);
    run(doc, [{ op: "paragraph.move", id: "l", before: "kt:a" }]);
    expect(listBlocks(doc).map((b) => b.id)).toEqual(["kt:l", "kt:a", "kt:b"]);
    run(doc, [{ op: "paragraph.remove", id: "a" }]);
    expect(listBlocks(doc).map((b) => b.id)).toEqual(["kt:l", "kt:b"]);
    run(doc, [{ op: "paragraph.remove", id: "l", keepContent: true }]);
    expect(listBlocks(doc)).toHaveLength(3);
    expect(fails(doc, [{ op: "paragraph.move", id: "b" }]).code).toBe("invalid_position");
  });

  it("removing the paragraph that carries a section break keeps the break", () => {
    const doc = docWith([{ op: "paragraph.add", id: "a", text: "A" }, { op: "section.add" }, { op: "paragraph.add", text: "B" }]);
    expect(listSections(doc)).toHaveLength(2);
    run(doc, [{ op: "paragraph.remove", id: "a" }]);
    expect(listSections(doc)).toHaveLength(2);
  });

  it("pageBreak.add inserts a page break paragraph", () => {
    const doc = docWith([{ op: "paragraph.add", text: "A" }, { op: "pageBreak.add" }]);
    expect(bodyXml(doc)).toContain('<w:br w:type="page"/>');
  });
});

describe("lists", () => {
  it("are real numbering definitions; numbered lists restart unless continued", () => {
    const doc = docWith([
      { op: "list.add", id: "b", items: ["x", { text: "y", items: ["y1"] }] },
      { op: "list.add", id: "n1", kind: "number", items: ["1", "2"] },
      { op: "list.add", id: "n2", kind: "number", items: ["1 again"] },
      { op: "list.add", id: "n3", kind: "number", continue: true, items: ["2 again"] },
      { op: "list.add", id: "n4", kind: "number", start: 5, format: "upperRoman", items: ["V"] },
    ]);
    const numbering = partText(doc, "/word/numbering.xml");
    expect(numbering).toContain('<w:numFmt w:val="bullet"/>');
    expect(numbering).toContain('<w:numFmt w:val="upperRoman"/>');
    expect(numbering).toContain('<w:startOverride w:val="5"/>');
    // All abstractNum elements come before the first num (schema order).
    expect(numbering.lastIndexOf("<w:abstractNum ")).toBeLessThan(numbering.indexOf("<w:num "));
    const numId = (id: string) => attr(descendants(block(doc, id).content[0]!, "w:numId")[0]!, "w:val");
    expect(numId("kt:n1")).not.toBe(numId("kt:n2"));
    expect(numId("kt:n3")).toBe(numId("kt:n2"));
    const nested = block(doc, "kt:b").content[2]!;
    expect(attr(descendants(nested, "w:ilvl")[0]!, "w:val")).toBe("1");
    expect(inspectDocument(doc).blocks).toMatchObject([{ type: "list", kind: "bullet", items: ["x", "y", "  y1"] }, { type: "list", kind: "number" }, {}, {}, {}]);
  });
});

describe("tables", () => {
  const rows = [["Name", "Qty", "Price"], ["Bolt", "12", "0.40"], ["Nut", "9", "0.15"]];

  /** What Word checks first: every cell ends in a paragraph, every row fills the grid. */
  function assertSound(tbl: XmlElement): void {
    const grid = children(child(tbl, "w:tblGrid")!, "w:gridCol").length;
    for (const tr of children(tbl, "w:tr")) {
      let span = 0;
      for (const tc of children(tr, "w:tc")) {
        const tcPr = child(tc, "w:tcPr");
        const gridSpan = tcPr ? child(tcPr, "w:gridSpan") : null;
        span += gridSpan ? Number(attr(gridSpan, "w:val")) : 1;
        const last = Array.from(tc.childNodes).filter((n) => n.nodeType === 1).at(-1) as XmlElement;
        expect(is(last, "w:p"), "a cell must end in a paragraph").toBe(true);
      }
      expect(span).toBe(grid);
    }
  }

  it("table.add builds a styled table with a repeating header and right-aligned numbers", () => {
    const doc = docWith([{ op: "table.add", id: "t", rows, caption: "Parts" }]);
    const tbl = all(doc, "w:tbl")[0]!;
    assertSound(tbl);
    expect(attr(child(child(tbl, "w:tblPr")!, "w:tblStyle")!, "w:val")).toBe("KontorTable");
    expect(descendants(children(tbl, "w:tr")[0]!, "w:tblHeader")).toHaveLength(1);
    expect(descendants(children(tbl, "w:tr")[1]!, "w:jc").map((j) => attr(j, "w:val"))).toEqual(["right", "right"]);
    const widths = children(child(tbl, "w:tblGrid")!, "w:gridCol").map((c) => Number(attr(c, "w:w")));
    expect(widths.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(Math.round(listSections(doc)[0]!.textWidth * 20) + 3);
    expect(bodyXml(doc)).toMatch(/SEQ Table/);
    expect(inspectDocument(doc).blocks).toMatchObject([{ type: "table", id: "kt:t", columns: 3, header: true, caption: "Table 1: Parts" }]);
  });

  it("setCell, addRow, removeRow and mergeCells keep the table sound", () => {
    const doc = docWith([{ op: "table.add", id: "t", rows, style: "grid" }]);
    run(doc, [
      { op: "table.setCell", id: "t", row: 2, col: 1, text: "**Bolt M6**", fill: "surface", align: "center" },
      { op: "table.addRow", id: "t", cells: ["Washer", "40", "0.05"] },
      { op: "table.addRow", id: "t", cells: ["Total", "", "5.95"] },
      { op: "table.mergeCells", id: "t", row: 5, col: 1, colSpan: 2 },
      { op: "table.mergeCells", id: "t", row: 2, col: 3, rowSpan: 2 },
      { op: "table.removeRow", id: "t", row: 4 },
    ]);
    const tbl = all(doc, "w:tbl")[0]!;
    assertSound(tbl);
    expect(children(tbl, "w:tr")).toHaveLength(4);
    const xml = bodyXml(doc);
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toContain('<w:vMerge w:val="restart"/>');
    expect(xml).toMatch(/<w:vMerge\/>/);
    expect(xml).toContain("Bolt M6");
    expect(fails(doc, [{ op: "table.setCell", id: "t", row: 9, col: 1, text: "x" }]).code).toBe("cell_not_found");
    expect(fails(doc, [{ op: "table.mergeCells", id: "t", row: 1, col: 3, colSpan: 4 }]).code).toBe("invalid_merge");
    expect(fails(docWith([{ op: "paragraph.add", id: "p", text: "x" }]), [{ op: "table.setCell", id: "p", row: 1, col: 1, text: "x" }]).code).toBe("wrong_block_type");
  });
});

describe("images", () => {
  it("are never distorted, carry alt text and unique drawing ids", () => {
    const doc = docWith([
      { op: "paragraph.add", id: "p", text: "Text beside the picture." },
      { op: "image.add", src: png(80, 40), alt: "Wide", width: 200, height: 50, caption: "A wide one", id: "fig" },
      { op: "image.add", src: png(80, 40), alt: "Floating", float: "right", anchor: "kt:p", width: "30%" },
    ]);
    const inline = all(doc, "wp:inline")[0]!;
    const extent = child(inline, "wp:extent")!;
    // 200 pt wide would be 100 pt high; the height limit of 50 pt wins and the width follows.
    expect(Number(extent.getAttribute("cx")) / Number(extent.getAttribute("cy"))).toBeCloseTo(2, 2);
    expect(Number(extent.getAttribute("cy"))).toBe(50 * 12700);
    expect(all(doc, "wp:anchor")).toHaveLength(1);
    const ids = all(doc, "wp:docPr").map((d) => d.getAttribute("id"));
    expect(new Set(ids).size).toBe(ids.length);
    expect(all(doc, "wp:docPr").map((d) => d.getAttribute("descr"))).toEqual(expect.arrayContaining(["Wide", "Floating"]));
    // The same picture is stored once.
    expect(doc.package.relsByType(doc.mainPart, WREL.image)).toHaveLength(1);
    expect(bodyXml(doc)).toMatch(/SEQ Figure/);
    expect(visibleText(block(doc, "kt:fig").content[1]!)).toBe("Figure 1: A wide one");
    expect(fails(doc, [{ op: "image.add", src: "data:image/png;base64,AAAA", alt: "broken" }]).code).toMatch(/image/);
  });
});

describe("table of contents, notes, fields, references", () => {
  it("toc.add writes a TOC field marked dirty with linked entries; toc.update follows the headings", () => {
    const doc = docWith([{ op: "toc.add", id: "toc" }, { op: "heading.add", text: "Alpha" }, { op: "heading.add", text: "Beta", level: 2 }, { op: "toc.update" }]);
    const toc = block(doc, "kt:toc");
    expect(toc.kind).toBe("toc");
    const xml = bodyXml(doc);
    expect(xml).toMatch(/<w:instrText[^>]*> TOC \\o "1-3" \\h \\z \\u <\/w:instrText>/);
    expect(xml).toContain('<w:fldChar w:fldCharType="begin" w:dirty="true"/>');
    expect(xml).toContain('<w:docPartGallery w:val="Table of Contents"/>');
    const links = descendants(toc.el, "w:hyperlink");
    expect(links.map((l) => visibleText(l))).toEqual(["Alpha", "Beta"]);
    // Every entry points at a bookmark that exists on its heading.
    const names = all(doc, "w:bookmarkStart").map((b) => attr(b, "w:name"));
    for (const l of links) expect(names).toContain(attr(l, "w:anchor"));
    const r = run(doc, [{ op: "heading.add", text: "Gamma" }, { op: "toc.update" }]);
    expect(result(r)).toMatchObject({ tocs: 1, entries: 3 });
    expect(fails(docWith(), [{ op: "toc.update" }]).code).toBe("block_not_found");
  });

  it("footnotes and endnotes get their own parts with separators", () => {
    const doc = docWith([
      { op: "paragraph.add", id: "p", text: "A claim.[^Inline note.] And more." },
      { op: "footnote.add", id: "p", text: "Added note with *emphasis*.", afterText: "more" },
      { op: "endnote.add", id: "p", text: "An endnote." },
    ]);
    const notes = partText(doc, "/word/footnotes.xml");
    expect(notes).toContain('w:type="separator" w:id="-1"');
    expect(notes).toContain('w:type="continuationSeparator" w:id="0"');
    expect(notes).toContain("<w:footnoteRef/>");
    expect(all(doc, "w:footnoteReference").map((r) => attr(r, "w:id"))).toEqual(["1", "2"]);
    expect(partText(doc, "/word/endnotes.xml")).toContain("An endnote.");
    expect(inspectDocument(doc).footnotes).toHaveLength(2);
    // Replacing the text drops the references; the orphaned notes go with them.
    run(doc, [{ op: "paragraph.setText", id: "p", text: "No notes any more." }]);
    expect(inspectDocument(doc).footnotes).toBeUndefined();
    expect(partText(doc, "/word/footnotes.xml")).not.toContain("Inline note.");
  });

  it("field.add, bookmark.add and crossRef.add write fields Word can update", () => {
    const doc = docWith([
      { op: "heading.add", text: "Results", id: "h" },
      { op: "paragraph.add", id: "p", text: "The budget is fixed. See page " },
      { op: "field.add", id: "p", type: "page" },
      { op: "bookmark.add", id: "p", name: "budget", text: "budget" },
      { op: "paragraph.add", id: "q", text: "As said in " },
      { op: "crossRef.add", id: "q", bookmark: "budget" },
      { op: "crossRef.add", id: "q", to: "kt:h", show: "page" },
      { op: "paragraph.add", id: "l", text: "Jump to the [budget](#budget)." },
    ]);
    const xml = bodyXml(doc);
    expect(xml).toMatch(/w:instr="\s*PAGE\s*"/);
    expect(xml).toMatch(/REF budget \\h/);
    expect(xml).toMatch(/PAGEREF _Ref\d+ \\h/);
    expect(xml).toContain('<w:hyperlink w:anchor="budget"');
    const start = all(doc, "w:bookmarkStart").find((b) => attr(b, "w:name") === "budget")!;
    expect(all(doc, "w:bookmarkEnd").some((e) => attr(e, "w:id") === attr(start, "w:id"))).toBe(true);
    expect(inspectDocument(doc).bookmarks).toEqual(["budget"]);
    expect(fails(doc, [{ op: "bookmark.add", id: "q", name: "budget" }]).code).toBe("duplicate_bookmark");
    expect(fails(doc, [{ op: "bookmark.add", id: "q", name: "has space" }]).code).toBe("invalid_bookmark");
    expect(fails(doc, [{ op: "crossRef.add", id: "q", bookmark: "nope" }]).code).toBe("bookmark_not_found");
  });
});

describe("comments and tracked changes", () => {
  const base = [{ op: "paragraph.add", id: "p", text: "The committee approved the budget in March." }];

  it("comment.add anchors a comment on a piece of text; comment.remove takes it out again", () => {
    const doc = docWith([...base, { op: "comment.add", id: "p", text: "the budget", comment: "Which one?", ...FIXED }]);
    const xml = bodyXml(doc);
    expect(xml).toMatch(/<w:commentRangeStart w:id="\d+"\/><w:r><w:t[^>]*>the budget<\/w:t><\/w:r><w:commentRangeEnd/);
    expect(partText(doc, "/word/comments.xml")).toContain('w:author="Ada Reviewer"');
    expect(listComments(doc)).toMatchObject([{ author: "Ada Reviewer", text: "Which one?", anchor: "the budget" }]);
    expect(text(doc, "kt:p")).toBe("The committee approved the budget in March.");
    run(doc, [{ op: "comment.remove", ids: [listComments(doc)[0]!.id] }]);
    expect(listComments(doc)).toHaveLength(0);
    expect(bodyXml(doc)).not.toContain("commentRange");
    expect(fails(doc, [{ op: "comment.add", id: "p", text: "not in there", comment: "x" }]).code).toBe("text_not_found");
  });

  it("revision.insert / delete / replace write w:ins and w:del with w:delText", () => {
    const doc = docWith([
      ...base,
      { op: "revision.insert", id: "p", text: " unanimously", afterText: "approved", ...FIXED },
      { op: "revision.delete", id: "p", text: " in March", ...FIXED },
      { op: "revision.replace", id: "p", find: "committee", with: "board", ...FIXED },
    ]);
    const xml = bodyXml(doc);
    expect(xml).toMatch(/<w:ins w:id="\d+" w:author="Ada Reviewer" w:date="2026-11-20T09:00:00Z"><w:r><w:t[^>]*> unanimously<\/w:t>/);
    // Deleted text must be w:delText: a w:t inside w:del is the classic "unreadable content" bug.
    for (const del of all(doc, "w:del")) {
      expect(descendants(del, "w:t")).toHaveLength(0);
      expect(descendants(del, "w:delText").length).toBeGreaterThan(0);
    }
    for (const t of all(doc, "w:delText")) if (/^\s|\s$/.test(t.textContent!)) expect(t.getAttribute("xml:space")).toBe("preserve");
    expect(listRevisions(doc).map((r) => r.type).sort()).toEqual(["delete", "delete", "insert", "insert"]);
    // The visible text is the text with all changes accepted.
    expect(text(doc, "kt:p")).toBe("The board approved unanimously the budget.");
  });

  it("accept and reject settle the changes", () => {
    const ops = [...base, { op: "revision.replace", id: "p", find: "March", with: "April", ...FIXED }, { op: "revision.insert", text: "New paragraph.", newParagraph: { after: "kt:p" }, ...FIXED }];
    const accepted = docWith([...ops, { op: "revision.accept", all: true }]);
    expect(text(accepted, "kt:p")).toBe("The committee approved the budget in April.");
    expect(all(accepted, "w:ins").length + all(accepted, "w:del").length).toBe(0);
    expect(listBlocks(accepted)).toHaveLength(2);
    const rejected = docWith([...ops, { op: "revision.reject", all: true }]);
    expect(text(rejected, "kt:p")).toBe("The committee approved the budget in March.");
    expect(listBlocks(rejected)).toHaveLength(1);
    expect(all(rejected, "w:delText")).toHaveLength(0);
  });

  it("splitting a run keeps significant spaces", () => {
    const doc = docWith([{ op: "paragraph.add", id: "p", text: "one two three" }, { op: "comment.add", id: "p", text: "two", comment: "c" }]);
    const parts = descendants(block(doc, "kt:p").content[0]!, "w:t");
    expect(parts.map((t) => t.textContent)).toEqual(["one ", "two", " three"]);
    expect(parts[0]!.getAttribute("xml:space")).toBe("preserve");
    expect(parts[2]!.getAttribute("xml:space")).toBe("preserve");
  });
});

describe("the whole set", () => {
  it("covers every registered operation in one valid batch", () => {
    const ops = sinkOps() as { op: string }[];
    const used = new Set(ops.map((o) => o.op));
    const extra = ["doc.setTheme", "template.apply", "sectionBreak.add", "paragraph.remove", "table.removeRow", "comment.remove", "revision.accept", "revision.reject", "endnote.add", "heading.setNumbering"];
    for (const name of docxOps.names()) expect(used.has(name) || extra.includes(name), `${name} is not exercised`).toBe(true);
    const doc = Document.empty();
    run(doc, ops);
    const again = reopen(doc);
    expect(listBlocks(again).length).toBe(listBlocks(doc).length);
    expect(inspectDocument(again)).toEqual(inspectDocument(doc));
  });

  it("ids of comments, changes and bookmarks never collide; neither do content control ids", () => {
    const doc = Document.empty();
    run(doc, sinkOps());
    const annotation = [...all(doc, "w:ins"), ...all(doc, "w:del"), ...all(doc, "w:bookmarkStart")].map((e) => attr(e, "w:id"));
    expect(new Set(annotation).size).toBe(annotation.length);
    const sdt = all(doc, "w:sdtPr").map((pr) => attr(child(pr, "w:id")!, "w:val"));
    expect(new Set(sdt).size).toBe(sdt.length);
    for (const el of all(doc, "w:tc")) expect(is(Array.from(el.childNodes).filter((n) => n.nodeType === 1).at(-1) as XmlElement, "w:p")).toBe(true);
  });

  it("a failing operation rolls the whole batch back and names the way out", () => {
    const doc = docWith([{ op: "paragraph.add", id: "p", text: "Stays." }]);
    const before = bodyXml(doc);
    const r = execute(doc, [{ op: "paragraph.add", id: "new", text: "Would be added." }, { op: "paragraph.setText", id: "nope", text: "x" }]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatchObject({ index: 1, code: "block_not_found" });
    expect(r.error!.message).toContain("kt:p");
    expect(bodyXml(doc)).toBe(before);
    expect(fails(doc, [{ op: "paragraph.add", id: "p", text: "again" }]).code).toBe("duplicate_id");
    expect(fails(doc, [{ op: "paragraph.add", text: "x", colour: "red" }]).code).toBe("invalid_args");
  });

  it("content.add places blocks in order and can wrap them in a group", () => {
    const doc = docWith([
      { op: "heading.add", text: "A" },
      { op: "heading.add", text: "B" },
      { op: "content.add", after: { heading: "A" }, blocks: [{ type: "paragraph", text: "first" }, { type: "list", items: ["x"] }, { type: "paragraph", text: "last" }] },
      { op: "content.add", id: "g", blocks: [{ type: "paragraph", text: "g1" }, { type: "paragraph", text: "g2" }] },
      { op: "paragraph.add", text: "g3", endOf: "kt:g" },
    ]);
    expect(listBlocks(doc).map((b) => visibleText(b.el).trim())).toEqual(["A", "first", "x", "last", "B", "g1\ng2\ng3"]);
    expect(block(doc, "kt:g").kind).toBe("group");
    expect(WNS.w).toMatch(/wordprocessingml/);
  });
});

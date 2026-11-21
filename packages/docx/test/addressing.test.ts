/** Stable ids and the ways to address blocks that have none. */
import { describe, expect, it } from "vitest";
import { descendants } from "@kontor/opc";
import { inspectDocument, listBlocks, resolveBlock, visibleText } from "../src/index.js";
import { bodyXml, docWith, fails, reopen, result, run } from "./helpers.js";

const outline = [
  { op: "paragraph.add", text: "Preface paragraph." },
  { op: "heading.add", text: "Introduction", id: "intro" },
  { op: "paragraph.add", text: "Intro one." },
  { op: "paragraph.add", text: "Intro two." },
  { op: "heading.add", text: "Methods" },
  { op: "heading.add", text: "Sampling", level: 2 },
  { op: "paragraph.add", text: "Sampling one." },
  { op: "table.add", rows: [["a", "b"], ["1", "2"]] },
  { op: "heading.add", text: "Analysis", level: 2 },
  { op: "paragraph.add", text: "Analysis one." },
  { op: "paragraph.add", text: "Analysis two." },
  { op: "heading.add", text: "Results" },
  { op: "paragraph.add", text: "Results one." },
];

describe("ids", () => {
  it("are content control tags with the kt: prefix and survive save and reopen", () => {
    const doc = docWith([{ op: "paragraph.add", id: "lead", text: "Lead." }, { op: "table.add", id: "kt:data", rows: [["a"], ["b"]] }]);
    const xml = bodyXml(doc);
    expect(xml).toContain('<w:tag w:val="kt:lead"/>');
    expect(xml).toContain('<w:alias w:val="lead"/>');
    // Hidden appearance needs the w15 namespace declared and ignorable, or older Word versions choke.
    expect(xml).toContain("<w15:appearance");
    const again = reopen(doc);
    expect(listBlocks(again).map((b) => b.id)).toEqual(["kt:lead", "kt:data"]);
    run(again, [{ op: "paragraph.setText", id: "kt:lead", text: "Changed." }, { op: "table.setCell", id: "data", row: 2, col: 1, text: "c" }]);
    expect(visibleText(listBlocks(again)[0]!.el).trim()).toBe("Changed.");
  });

  it("are unique, and the error lists the ids that exist", () => {
    const doc = docWith([{ op: "paragraph.add", id: "a", text: "A" }]);
    expect(fails(doc, [{ op: "heading.add", id: "a", text: "B" }]).code).toBe("duplicate_id");
    const err = fails(doc, [{ op: "paragraph.setText", id: "b", text: "x" }]);
    expect(err.code).toBe("block_not_found");
    expect(err.message).toContain("kt:a");
  });

  it("a tagged paragraph that a person retyped is still found: the tag is on the control, not on the text", () => {
    const doc = docWith([{ op: "paragraph.add", id: "lead", text: "Original." }]);
    const pkg = doc.package;
    const text = new TextDecoder().decode(pkg.getBytes(doc.mainPart)).replace("<w:t>Original.</w:t>", '<w:t>Retyped</w:t></w:r><w:r w:rsidR="00AB12CD"><w:rPr><w:b/></w:rPr><w:t xml:space="preserve"> by hand.</w:t>');
    pkg.setBytes(doc.mainPart, new TextEncoder().encode(text));
    const again = reopen(doc);
    expect(visibleText(resolveBlock(again, "kt:lead").el).trim()).toBe("Retyped by hand.");
  });
});

describe("blocks without id", () => {
  it("inspect gives every block an index and a path", () => {
    const doc = docWith(outline);
    const view = inspectDocument(doc) as { outline: { path: string; text: string }[]; blocks: { index: number; path: string; type: string }[] };
    expect(view.outline.map((h) => `${h.path} ${h.text}`)).toEqual(["1 Introduction", "2 Methods", "2.1 Sampling", "2.2 Analysis", "3 Results"]);
    expect(view.blocks.map((b) => b.path)).toEqual(["p1", "1", "1/p1", "1/p2", "2", "2.1", "2.1/p1", "2.1/t1", "2.2", "2.2/p1", "2.2/p2", "3", "3/p1"]);
    expect(view.blocks.map((b) => b.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  it("are addressed by index, heading text, outline number, path and table number", () => {
    const doc = docWith(outline);
    const at = (ref: unknown) => visibleText(resolveBlock(doc, ref as never).el).trim();
    expect(at({ index: 3 })).toBe("Intro one.");
    expect(at({ index: -1 })).toBe("Results one.");
    expect(at({ heading: "Methods" })).toBe("Methods");
    expect(at({ heading: "analysis" })).toBe("Analysis");
    expect(at({ heading: "2.2", paragraph: 2 })).toBe("Analysis two.");
    expect(at({ heading: "Sampling", table: 1 })).toContain("a");
    expect(at({ table: 1 })).toContain("a");
    expect(at("2.2/p2")).toBe("Analysis two.");
    expect(at({ path: "p1" })).toBe("Preface paragraph.");
    expect(at("kt:intro")).toBe("Introduction");
  });

  it('"section 2.2, paragraph 2" works in operations, and positions understand headings', () => {
    const doc = docWith(outline);
    run(doc, [{ op: "paragraph.setText", heading: "2.2", paragraph: 2, text: "Rewritten." }]);
    expect(visibleText(resolveBlock(doc, "2.2/p2").el).trim()).toBe("Rewritten.");
    // endOf a heading = the end of its whole section, including sub-sections.
    const r = run(doc, [{ op: "paragraph.add", text: "End of methods.", endOf: { heading: "Methods" } }]);
    expect(result<{ path: string }>(r).path).toBe("2.2/p3");
    const r2 = run(doc, [{ op: "paragraph.add", text: "Right under the heading.", after: { heading: "Results" } }]);
    expect(result<{ path: string }>(r2).path).toBe("3/p1");
  });

  it("errors say what exists", () => {
    const doc = docWith([...outline, { op: "heading.add", text: "Results", level: 2 }]);
    expect(fails(doc, [{ op: "paragraph.setText", heading: "Result", text: "x" }]).code).toMatch(/ambiguous_target|block_not_found/);
    const ambiguous = fails(doc, [{ op: "paragraph.setText", heading: "Results", text: "x" }]);
    expect(ambiguous.code).toBe("ambiguous_target");
    const missing = fails(doc, [{ op: "paragraph.setText", heading: "Discussion", text: "x" }]);
    expect(missing.message).toContain("Methods");
    expect(fails(doc, [{ op: "paragraph.setText", index: 99, text: "x" }]).message).toMatch(/14 block/);
    expect(fails(doc, [{ op: "paragraph.setText", heading: "2.1", paragraph: 4, text: "x" }]).code).toBe("block_not_found");
    expect(fails(doc, [{ op: "paragraph.setText", table: 1, text: "x" }]).code).toBe("wrong_block_type");
  });
});

describe("groups", () => {
  it("a tagged group is one block; its parts are addressed through it", () => {
    const doc = docWith([{ op: "content.add", id: "body", blocks: [{ type: "paragraph", text: "One." }, { type: "paragraph", text: "Two." }, { type: "table", rows: [["k", "v"], ["a", "1"]] }] }]);
    expect(listBlocks(doc)).toHaveLength(1);
    run(doc, [
      { op: "paragraph.setText", id: "kt:body/p2", text: "Second." },
      { op: "paragraph.setText", id: "body", paragraph: 1, text: "First." },
      { op: "table.setCell", id: "body", table: 1, row: 2, col: 2, text: "9" },
      { op: "footnote.add", id: "kt:body/p1", text: "A note." },
    ]);
    const group = listBlocks(doc)[0]!;
    expect(group.content.slice(0, 2).map((p) => visibleText(p))).toEqual(["First.", "Second."]);
    expect(descendants(group.el, "w:footnoteReference")).toHaveLength(1);
    expect(visibleText(group.content[2]!)).toContain("9");
    expect(fails(doc, [{ op: "paragraph.setText", id: "kt:body/p7", text: "x" }]).code).toBe("block_not_found");
    // A group with several paragraphs is not "a paragraph".
    expect(fails(doc, [{ op: "paragraph.setText", id: "body", text: "x" }]).code).toBe("wrong_block_type");
  });
});

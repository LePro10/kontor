/** Each lint rule fires on the habit it is meant to catch and stays quiet on a clean document. */
import { describe, expect, it } from "vitest";
import { DOCX_LINT_RULES, lintDocument, type Document } from "../src/index.js";
import { descendants } from "@kontor/opc";
import { docWith, png } from "./helpers.js";

const rules = (doc: Document, only?: string) => lintDocument(doc, only ? { only: [only] } : undefined);
const LONG = "The council met on Tuesday and went through the agenda point by point without a break. ".repeat(12);

describe("lint", () => {
  it("is quiet on a document built the intended way", () => {
    const doc = docWith([
      { op: "paragraph.add", style: "Title", text: "Quarterly figures" },
      { op: "heading.add", text: "Revenue", level: 1 },
      { op: "paragraph.add", text: "Revenue rose by 4 percent to 2.9 million euros." },
      { op: "heading.add", text: "By region", level: 2 },
      { op: "list.add", items: ["North: 1.35 million", "South: 1.01 million"] },
      { op: "table.add", rows: [["Region", "Q1", "Q2"], ["North", "1,200", "1,350"], ["South", "980", "1,010"]] },
      { op: "image.add", src: png(40, 20), alt: "Bar chart of revenue by region", caption: "Revenue by region" },
      { op: "paragraph.add", text: "**Note:** figures are unaudited." },
    ]);
    expect(rules(doc)).toEqual([]);
  });

  it("direct-formatting: text made big and bold by hand instead of a heading", () => {
    const doc = docWith([
      { op: "paragraph.add", text: [{ text: "Results", bold: true, size: 16 }] },
      { op: "paragraph.add", text: "Body text that follows the fake heading and is clearly longer than it." },
    ]);
    const f = rules(doc, "direct-formatting");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ severity: "warning", target: "p1" });
    expect(f[0]!.fix).toMatch(/heading/);
  });

  it("direct-formatting: several bold one-liners used as headings (one alone is a lead-in)", () => {
    const body = "Body text that follows the bold line and is clearly longer than it is.";
    const one = docWith([{ op: "paragraph.add", text: "**Subject of the letter**" }, { op: "paragraph.add", text: body }]);
    expect(rules(one, "direct-formatting")).toEqual([]);
    const two = docWith([{ op: "paragraph.add", text: "**Background**" }, { op: "paragraph.add", text: body }, { op: "paragraph.add", text: "**Next steps**" }, { op: "paragraph.add", text: body }]);
    expect(rules(two, "direct-formatting").map((f) => f.target)).toEqual(["p1", "p3"]);
  });

  it("heading-order: skipped levels and empty headings", () => {
    const doc = docWith([{ op: "heading.add", text: "One", level: 1 }, { op: "heading.add", text: "Three", level: 3, id: "deep" }, { op: "heading.add", text: " ", level: 1 }]);
    const f = rules(doc, "heading-order");
    expect(f.map((x) => x.target)).toEqual(["kt:deep", "2"]);
    expect(f[0]!.message).toMatch(/Heading 3 directly after Heading 1/);
    // With a title, starting at Heading 2 is fine; without one it is not.
    expect(rules(docWith([{ op: "paragraph.add", style: "Title", text: "T" }, { op: "heading.add", text: "Two", level: 2 }]), "heading-order")).toEqual([]);
    expect(rules(docWith([{ op: "heading.add", text: "Two", level: 2 }]), "heading-order")).toHaveLength(1);
  });

  it("empty-paragraph: blank lines as spacing, counted as one finding per run", () => {
    const doc = docWith([{ op: "paragraph.add", text: "A" }, { op: "paragraph.add", text: "" }, { op: "paragraph.add", text: " " }, { op: "paragraph.add", text: "B" }, { op: "pageBreak.add" }, { op: "paragraph.add", text: "C" }]);
    const f = rules(doc, "empty-paragraph");
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toMatch(/2 empty paragraphs/);
  });

  it("manual-numbering: typed list markers and typed heading numbers", () => {
    const doc = docWith([
      { op: "heading.add", text: "1. Introduction" },
      { op: "paragraph.add", text: "1. First typed item" },
      { op: "paragraph.add", text: "2. Second typed item" },
      { op: "paragraph.add", text: "- A typed bullet" },
      { op: "paragraph.add", text: "2024 was a good year." },
      { op: "paragraph.add", text: "A. Muster" },
      { op: "paragraph.add", text: "1. Mai 2026" },
      { op: "list.add", kind: "number", items: ["A real list item"] },
    ]);
    const f = rules(doc, "manual-numbering");
    // The typed heading number, then one finding for the run of three typed list lines.
    expect(f.map((x) => x.target)).toEqual(["1", "1/p1"]);
    expect(f[1]!.message).toMatch(/3 paragraphs/);
  });

  it("table-header: data tables without header row (layout tables are exempt)", () => {
    const rowsOf = [["a", "b"], ["c", "d"], ["e", "f"]];
    const doc = docWith([{ op: "table.add", id: "data", header: false, rows: rowsOf }, { op: "paragraph.add", text: "x" }, { op: "table.add", id: "layout", header: false, style: "plain", rows: rowsOf }]);
    expect(rules(doc, "table-header").map((f) => f.target)).toEqual(["kt:data"]);
  });

  it("image-alt, long-paragraph, placeholder", () => {
    const doc = docWith([{ op: "image.add", src: png(10, 10), id: "pic" }, { op: "paragraph.add", id: "long", text: LONG }, { op: "paragraph.add", id: "ph", text: "[Betreff]" }, { op: "paragraph.add", text: "See [1], [12–14], [Smith 2020], the quote \"teh [sic] plan\", an omission [...] and the link [here](https://example.org)." }]);
    expect(rules(doc, "image-alt").map((f) => f.target)).toEqual(["kt:pic"]);
    expect(rules(doc, "long-paragraph").map((f) => f.target)).toEqual(["kt:long"]);
    expect(rules(doc, "placeholder").map((f) => f.target)).toEqual(["kt:ph"]);
  });

  it("stock-phrases: machine-sounding phrases (from core) and emoji bullets", () => {
    const doc = docWith([
      { op: "paragraph.add", id: "a", text: "In today's fast-paced world, it is important to note that synergies unlock value." },
      { op: "paragraph.add", text: "🚀 Launch faster" },
      { op: "paragraph.add", text: "✅ Ship safely" },
    ]);
    const f = rules(doc, "stock-phrases");
    expect(f.some((x) => x.target === "kt:a")).toBe(true);
    expect(f.some((x) => /emoji/.test(x.message))).toBe(true);
  });

  it("contrast: light text on white is an error, text on its own cell shading is judged against the shading", () => {
    const doc = docWith([
      { op: "paragraph.add", id: "faint", text: [{ text: "Hard to read", color: "#DDDDDD" }] },
      { op: "paragraph.add", id: "weak", text: [{ text: "A bit weak", color: "#8A8A8A" }] },
      { op: "table.add", id: "t", rows: [[{ text: [{ text: "White on dark", color: "#FFFFFF" }], fill: "#1F2A30" }, "x"], ["a", "b"]] },
    ]);
    const f = rules(doc, "contrast");
    expect(f.map((x) => [x.target, x.severity])).toEqual([["kt:faint", "error"], ["kt:weak", "warning"]]);
  });

  it("toc-stale: entries that no longer match the headings", () => {
    const doc = docWith([{ op: "toc.add" }, { op: "heading.add", text: "Alpha" }, { op: "toc.update" }]);
    expect(rules(doc, "toc-stale")).toEqual([]);
    const stale = docWith([{ op: "toc.add" }, { op: "heading.add", text: "Alpha" }, { op: "toc.update" }, { op: "heading.add", text: "Beta" }]);
    expect(rules(stale, "toc-stale")[0]!.fix).toMatch(/toc\.update/);
  });

  it("rules can be switched off, and every rule has a name and a description", () => {
    const doc = docWith([{ op: "paragraph.add", text: "" }, { op: "paragraph.add", text: "" }]);
    expect(lintDocument(doc, { disable: ["empty-paragraph"] })).toEqual([]);
    for (const r of DOCX_LINT_RULES) expect(r.name.length > 3 && r.description.length > 10).toBe(true);
    expect(DOCX_LINT_RULES.map((r) => r.name)).toEqual(expect.arrayContaining(["direct-formatting", "heading-order", "empty-paragraph", "manual-numbering", "table-header", "image-alt", "long-paragraph", "stock-phrases", "contrast", "kicker-overuse", "decor-lines", "bullet-ratio", "heading-levels", "line-length", "table-borders"]));
  });
});

describe("document anti-slop rules", () => {
  const PARA = "The pumps ran for 212 days and stopped twice, both times in January when the grid was weak. ";
  it("kicker-overuse: all-caps labels above headings", () => {
    const doc = docWith([
      { op: "paragraph.add", text: "OVERVIEW" },
      { op: "heading.add", text: "Where the money went", level: 1 },
      { op: "paragraph.add", text: PARA },
      { op: "paragraph.add", text: "KEY INSIGHT" },
      { op: "heading.add", text: "Prices rose in winter", level: 1 },
      { op: "paragraph.add", text: PARA },
    ]);
    const found = rules(doc, "kicker-overuse");
    expect(found.some((f) => /2 headings/.test(f.message))).toBe(true);
    expect(found.some((f) => /only names the kind/.test(f.message))).toBe(true);
  });

  it("bullet-ratio: mostly lists, and bold lead-ins on every item", () => {
    const doc = docWith([
      { op: "paragraph.add", text: PARA },
      { op: "list.add", items: ["**Speed:** pages load faster", "**Cost:** fewer servers", "**Safety:** fewer outages", "**Reach:** more regions", "**Scale:** more users"] },
    ]);
    const found = rules(doc, "bullet-ratio");
    expect(found.some((f) => /5 of 6 text paragraphs/.test(f.message))).toBe(true);
    expect(found.some((f) => /bold lead-in/.test(f.message))).toBe(true);
    expect(rules(docWith([{ op: "paragraph.add", text: PARA }, { op: "list.add", items: ["one plain item", "another plain item"] }]), "bullet-ratio")).toEqual([]);
  });

  it("heading-levels: a fourth level", () => {
    const doc = docWith([1, 2, 3, 4].map((level) => ({ op: "heading.add", text: `Level ${level}`, level })));
    expect(rules(doc, "heading-levels")).toHaveLength(1);
  });

  it("line-length: small type across a wide measure", () => {
    const wide = docWith([{ op: "section.update", margins: { left: "12mm", right: "12mm" } }, ...Array.from({ length: 4 }, () => ({ op: "paragraph.add", text: PARA.repeat(2) }))]);
    expect(rules(wide, "line-length")[0]?.message).toMatch(/characters/);
    const normal = docWith(Array.from({ length: 4 }, () => ({ op: "paragraph.add", text: PARA.repeat(2) })));
    expect(rules(normal, "line-length")).toEqual([]);
  });

  it("table-borders: vertical rules, quiet on the default ruled table", () => {
    const rows = [["Region", "Q1"], ["North", "1,200"], ["South", "980"]];
    expect(rules(docWith([{ op: "table.add", rows, style: "grid" }]), "table-borders")).toHaveLength(1);
    expect(rules(docWith([{ op: "table.add", rows }]), "table-borders")).toEqual([]);
  });

  it("decor-lines: rules drawn under paragraphs", () => {
    const doc = docWith([{ op: "paragraph.add", text: "Plain text." }, { op: "paragraph.add", id: "a", text: "First." }, { op: "paragraph.add", id: "b", text: "Second." }]);
    expect(rules(doc, "decor-lines")).toEqual([]);
    for (const id of ["kt:a", "kt:b"]) {
      const p = descendants(doc.root(), "w:sdt").find((s) => descendants(s, "w:tag").some((t) => t.getAttribute("w:val") === id))!;
      const pPr = descendants(p, "w:pPr")[0] ?? null;
      const xml = p.ownerDocument!;
      const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
      const bdr = xml.createElementNS(W, "w:pBdr");
      const bottom = xml.createElementNS(W, "w:bottom");
      bottom.setAttributeNS(W, "w:val", "single");
      bdr.appendChild(bottom);
      if (pPr) pPr.appendChild(bdr);
      else { const np = xml.createElementNS(W, "w:pPr"); np.appendChild(bdr); const para = descendants(p, "w:p")[0]!; para.insertBefore(np, para.firstChild); }
    }
    doc.cache.clear();
    expect(rules(doc, "decor-lines")[0]?.message).toMatch(/2 paragraphs draw a rule/);
  });

  it("table-borders: zebra fill as a hint", () => {
    const rows = [["Region", "Q1"], ["North", "1"], ["South", "2"], ["East", "3"], ["West", "4"]];
    const fill = (r: number) => rows[r]!.map((t) => ({ text: t, fill: r % 2 ? "#EEEEEE" : undefined }));
    const doc = docWith([{ op: "table.add", rows: rows.map((_, r) => (r === 0 ? rows[0]! : fill(r))) }]);
    expect(rules(doc, "table-borders")[0]?.severity).toBe("info");
  });
});

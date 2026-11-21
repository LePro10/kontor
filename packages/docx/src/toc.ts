/**
 * Table of contents: a real TOC field inside the content control Word itself uses, pre-filled
 * with one linked entry per heading. The field is flagged dirty, so Word recalculates entries
 * and page numbers when it opens the file; viewers that never update fields still show a
 * complete, clickable list.
 */
import { KontorError } from "@kontor/core";
import { attr, child, children, descendants, h, is, type XmlDocument, type XmlElement } from "@kontor/opc";
import { listBlocks, visibleText, type Block, type PositionInput } from "./blocks.js";
import { ensureHiddenBookmark } from "./bookmarks.js";
import { place, placed, type Placed } from "./content.js";
import type { Document } from "./document.js";
import { complexField, complexFieldEnd, complexFieldStart } from "./fields.js";
import { resolveInsertion } from "./blocks.js";
import { sectionAt } from "./sections.js";
import { findStyle } from "./styles.js";
import { applyParaProps, envFor, makeRun, textNodes } from "./text.js";

export interface TocArgs extends PositionInput {
  /** Heading above the list; null for none. Default by language ("Contents" / "Inhalt"). */
  title?: string | null | undefined;
  /** Deepest heading level listed (default 3). */
  levels?: number | undefined;
  id?: string | undefined;
}

const TITLES: Record<string, string> = { de: "Inhalt", en: "Contents", fr: "Sommaire", es: "Índice", it: "Indice", nl: "Inhoud" };

function tocStyle(doc: Document, level: number): string {
  return findStyle(doc, `toc ${level}`, "paragraph") ? `toc ${level}` : `toc ${Math.min(level, 3)}`;
}

/** Entry paragraphs wrapped in the TOC field. `inside` is the TOC block itself (its headings are skipped). */
function buildEntries(doc: Document, xml: XmlDocument, levels: number, tabPos: number, inside: XmlElement | null): XmlElement[] {
  const headings = listBlocks(doc).filter((b) => b.level > 0 && b.level <= levels && b.el !== inside);
  const instr = `TOC \\o "1-${levels}" \\h \\z \\u`;
  const out: XmlElement[] = [];
  for (const b of headings) {
    const hp = b.content[0]!;
    const text = visibleText(hp).replace(/\s+/g, " ").trim();
    if (!text) continue;
    const bookmark = ensureHiddenBookmark(doc, hp, "_Toc");
    const p = h(xml, "w:p");
    applyParaProps(doc, p, { style: tocStyle(doc, b.level), tabs: [{ pos: tabPos, align: "right", leader: "dot" }] });
    // No page number yet: it is only known after layout. Word adds leader and number when it
    // refreshes the field; until then the entry is a clean link instead of dots leading nowhere.
    const link = h(xml, "w:hyperlink", { "w:anchor": bookmark, "w:history": "1" }, makeRun(xml, null, textNodes(xml, text)));
    p.appendChild(link);
    out.push(p);
  }
  if (out.length === 0) {
    const p = h(xml, "w:p");
    applyParaProps(doc, p, { style: tocStyle(doc, 1) });
    for (const n of complexField(xml, instr, [makeRun(xml, null, textNodes(xml, doc.lang.toLowerCase().startsWith("de") ? "Noch keine Überschriften." : "No headings yet."))], true)) p.appendChild(n);
    return [p];
  }
  // The TOC field opens in the first entry and closes in the last one.
  const first = out[0]!;
  const anchor = children(first).find((c) => !is(c, "w:pPr")) ?? null;
  for (const n of complexFieldStart(xml, instr, true)) first.insertBefore(n, anchor);
  out.at(-1)!.appendChild(complexFieldEnd(xml));
  return out;
}

export function addToc(doc: Document, a: TocArgs): Placed & { entries: number } {
  const levels = a.levels ?? 3;
  const at = resolveInsertion(doc, a);
  const width = sectionAt(doc, at).columnWidth;
  const xml = envFor(doc).xml;
  const nodes: XmlElement[] = [];
  const title = a.title === undefined ? (TITLES[doc.lang.slice(0, 2).toLowerCase()] ?? TITLES.en!) : a.title;
  if (title) {
    const p = h(xml, "w:p", null, makeRun(xml, null, textNodes(xml, title)));
    applyParaProps(doc, p, { style: "TOCHeading" });
    nodes.push(p);
  }
  const entries = buildEntries(doc, xml, levels, width, null);
  nodes.push(...entries);
  const part = h(xml, "w:docPartObj", null, h(xml, "w:docPartGallery", { "w:val": "Table of Contents" }), h(xml, "w:docPartUnique"));
  const el = place(doc, nodes, a, [part]);
  return { ...placed(doc, el), entries: descendants(el, "w:hyperlink").length };
}

function instrOf(el: XmlElement): string {
  return descendants(el, "w:instrText").map((t) => t.textContent ?? "").join("");
}

/** Rebuild the entries of one table of contents from the current headings. Returns the number of entries. */
export function updateToc(doc: Document, block: Block): number {
  if (block.kind !== "toc") throw new KontorError("wrong_block_type", `${block.id ?? "block " + block.index} is not a table of contents`);
  doc.root(true);
  const content = child(block.el, "w:sdtContent")!;
  const xml = content.ownerDocument!;
  const m = /\\o\s+"1-(\d)"/.exec(instrOf(content));
  const levels = m ? Number(m[1]) : 3;
  const paragraphs = children(content);
  const firstField = paragraphs.findIndex((p) => descendants(p, "w:fldChar").length > 0);
  const titles = firstField < 0 ? [] : paragraphs.slice(0, firstField);
  let tabPos = sectionAt(doc, block.el).columnWidth;
  const oldTab = descendants(content, "w:tab").find((t) => attr(t, "w:val") === "right" && attr(t, "w:pos"));
  if (oldTab) tabPos = Number(attr(oldTab, "w:pos")) / 20;
  for (const p of paragraphs) if (!titles.includes(p)) content.removeChild(p);
  const entries = buildEntries(doc, xml, levels, tabPos, block.el);
  for (const p of entries) content.appendChild(p);
  return descendants(content, "w:hyperlink").length;
}

/** All tables of contents in the document. */
export function tocBlocks(doc: Document): Block[] {
  return listBlocks(doc).filter((b) => b.kind === "toc");
}

/**
 * Content builders behind the block operations: headings, paragraphs, lists, tables, breaks.
 * Each one builds the XML, places it (wrapped in a tagged content control when an id is given)
 * and returns how the new block can be addressed.
 */
import { KontorError } from "@kontor/core";
import { child, children, h, is, type XmlElement, type XmlNode } from "@kontor/opc";
import { captionParagraph, renumberCaptions } from "./captions.js";
import { blockContent, buildSdt, claimId, headingLevel, insertAt, listBlocks, resolveInsertion, type Block, type Insertion, type PositionInput } from "./blocks.js";
import type { Document } from "./document.js";
import { listNumId, type ListOptions } from "./lists.js";
import { pruneNotes } from "./notes.js";
import type { TextInput } from "./schema.js";
import { sectionAt } from "./sections.js";
import { findStyle } from "./styles.js";
import { buildTable, type TableOptions } from "./table.js";
import { applyParaProps, buildParagraph, envFor, toSpecs, type ParaOptions, type TabStop } from "./text.js";

export interface Placed {
  /** 1-based block index after the insertion. */
  index: number;
  id: string | null;
  path: string;
}

export interface PlaceOptions extends PositionInput {
  id?: string | undefined;
}

/** Insert block-level nodes at the position; with an id they become one tagged block. */
export function place(doc: Document, nodes: XmlNode[], o: PlaceOptions, extraSdtPr: XmlElement[] = []): XmlElement {
  const id = o.id !== undefined ? claimId(doc, o.id) : null;
  const at = resolveInsertion(doc, o);
  const xml = at.parent.ownerDocument!;
  const outer = id || extraSdtPr.length ? buildSdt(doc, xml, id ?? "", nodes, extraSdtPr) : null;
  if (outer && !id) {
    // A structural control without Kontor id (e.g. a table of contents): no alias/tag.
    const pr = child(outer, "w:sdtPr")!;
    for (const name of ["w:alias", "w:tag"]) pr.removeChild(child(pr, name)!);
  }
  insertAt(at, outer ? [outer] : nodes);
  const first = outer ?? (nodes[0] as XmlElement);
  const last = outer ?? (nodes.at(-1) as XmlElement);
  if (nodes.length > 0) {
    // Inside a group the neighbour may be the block before the group itself.
    spaceAfterTable(doc, elementBefore(first) ?? (is(at.parent, "w:sdtContent") ? elementBefore(at.parent.parentNode!) : null), first);
    spaceAfterTable(doc, last, elementAfter(last));
  }
  return first;
}

const elementBefore = (el: XmlNode): XmlElement | null => {
  let n = el.previousSibling;
  while (n && n.nodeType !== 1) n = n.previousSibling;
  return n as XmlElement | null;
};
const elementAfter = (el: XmlNode): XmlElement | null => {
  let n = el.nextSibling;
  while (n && n.nodeType !== 1) n = n.nextSibling;
  return n as XmlElement | null;
};

/**
 * A table has no "space after" in Word, so body text that follows one sits right under its last
 * rule. The paragraph after a table therefore gets space before (token table.gapAfter) - unless
 * it is a heading or already has its own spacing.
 */
function spaceAfterTable(doc: Document, before: XmlElement | null, after: XmlElement | null): void {
  if (!before || !after) return;
  const lastOf = (el: XmlElement): XmlElement | undefined => (is(el, "w:sdt") ? blockContent(child(el, "w:sdtContent")).at(-1) : el);
  const firstOf = (el: XmlElement): XmlElement | undefined => (is(el, "w:sdt") ? blockContent(child(el, "w:sdtContent"))[0] : el);
  const table = lastOf(before);
  const p = firstOf(after);
  if (!table || !p || !is(table, "w:tbl") || !is(p, "w:p")) return;
  const pPr = child(p, "w:pPr");
  const spacing = pPr ? child(pPr, "w:spacing") : null;
  if ((spacing && spacing.hasAttributeNS(spacing.namespaceURI, "before")) || headingLevel(doc, p) > 0 || (pPr && child(pPr, "w:sectPr"))) return;
  applyParaProps(doc, p, { spaceBefore: doc.tokens().table.gapAfter });
}

export function placed(doc: Document, el: XmlElement): Placed {
  const b = listBlocks(doc).find((x) => x.el === el || x.content.includes(el));
  if (!b) return { index: 0, id: null, path: "" };
  if (b.el !== el && b.id && b.content.length > 1) {
    // A paragraph or table inside a tagged group: addressable as "<group id>/p<n>".
    const table = is(el, "w:tbl");
    const n = b.content.filter((c) => is(c, "w:tbl") === table).indexOf(el) + 1;
    return { index: b.index, id: null, path: `${b.id}/${table ? "t" : "p"}${n}` };
  }
  return { index: b.index, id: b.id, path: b.path };
}

export function blockRef(b: Block): Placed {
  return { index: b.index, id: b.id, path: b.path };
}

export interface HeadingArgs extends PlaceOptions {
  text: TextInput;
  level: number;
  pageBreakBefore?: boolean | undefined;
}

export function addHeading(doc: Document, a: HeadingArgs): Placed {
  const name = `heading ${a.level}`;
  if (a.level > 4 && !findStyle(doc, name, "paragraph")) {
    throw new KontorError("unknown_style", `this document has no style "Heading ${a.level}"`, "Kontor documents define Heading 1 to Heading 4; deeper levels are rarely a good idea.");
  }
  const p = buildParagraph(envFor(doc), toSpecs(a.text), { style: name, pageBreakBefore: a.pageBreakBefore });
  return placed(doc, place(doc, [p], a));
}

export interface TabInput {
  pos: number | "right";
  align?: "left" | "center" | "right" | "decimal" | undefined;
  leader?: "none" | "dot" | undefined;
}

/** Resolve tab stops; "right" is the right edge of the text column at that place. */
export function resolveTabs(doc: Document, tabs: readonly TabInput[] | undefined, where: Insertion | XmlNode): TabStop[] | undefined {
  if (!tabs) return undefined;
  const width = sectionAt(doc, where).columnWidth;
  return tabs.map((t) => {
    const stop: TabStop = { pos: t.pos === "right" ? width : t.pos, align: t.pos === "right" ? "right" : (t.align ?? "left") };
    if (t.leader) stop.leader = t.leader;
    return stop;
  });
}

export interface ParagraphArgs extends PlaceOptions, Omit<ParaOptions, "tabs"> {
  text: TextInput;
  tabs?: TabInput[] | undefined;
}

export function addParagraph(doc: Document, a: ParagraphArgs): Placed {
  const { text, id, after, before, endOf, tabs, ...para } = a;
  const pos = { id, after, before, endOf };
  const p = buildParagraph(envFor(doc), toSpecs(text), { ...para, tabs: resolveTabs(doc, tabs, resolveInsertion(doc, pos)) });
  return placed(doc, place(doc, [p], pos));
}

export type ListItemInput = string | { text: TextInput; level?: number | undefined; items?: ListItemInput[] | undefined };

export interface ListArgs extends PlaceOptions, ListOptions {
  items: ListItemInput[];
}

export function addList(doc: Document, a: ListArgs): Placed & { items: number } {
  const flat: { text: TextInput; level: number }[] = [];
  const walk = (items: ListItemInput[], level: number) => {
    for (const item of items) {
      if (typeof item === "string") flat.push({ text: item, level });
      else {
        flat.push({ text: item.text, level: Math.min(8, item.level ?? level) });
        if (item.items) walk(item.items, Math.min(8, (item.level ?? level) + 1));
      }
    }
  };
  walk(a.items, 0);
  if (flat.length === 0) throw new KontorError("invalid_args", "a list needs at least one item");
  const numId = listNumId(doc, a);
  const env = envFor(doc);
  const nodes = flat.map((item) => buildParagraph(env, toSpecs(item.text), { style: "ListParagraph", num: { numId, level: item.level } }));
  const el = place(doc, nodes, a);
  return { ...placed(doc, el), items: flat.length };
}

export interface TableArgs extends PlaceOptions, TableOptions {
  /** Caption above the table ("Table 1: …"). */
  caption?: string | undefined;
  /** Source line below the table. */
  source?: string | undefined;
}

export function addTable(doc: Document, a: TableArgs, warn?: (message: string) => void): Placed & { rows: number; columns: number } {
  const at = resolveInsertion(doc, a);
  const width = sectionAt(doc, at).columnWidth;
  const tbl = buildTable(doc, { ...a, keepLast: a.source !== undefined }, width);
  const prev = at.before ? at.before.previousSibling : at.parent.lastChild;
  if (prev && is(prev, "w:tbl") && a.caption === undefined) warn?.("the table directly follows another table; Word joins adjacent tables - put a paragraph between them");
  const nodes: XmlElement[] = a.caption !== undefined ? [captionParagraph(doc, "table", a.caption), tbl] : [tbl];
  if (a.source !== undefined) {
    // Below the table, close to it; the Caption style's own spacing separates it from what follows.
    const env = envFor(doc);
    nodes.push(buildParagraph(env, toSpecs(a.source), { style: "Caption", spaceBefore: 4 }));
  }
  const el = place(doc, nodes, a);
  if (a.caption !== undefined) renumberCaptions(doc);
  return { ...placed(doc, is(el, "w:sdt") ? el : tbl), rows: a.rows.length, columns: Math.max(...a.rows.map((r) => r.length)) };
}

/** An empty tagged group (filled through `endOf`). */
export function addGroup(doc: Document, a: PlaceOptions & { id: string }): Placed {
  return placed(doc, place(doc, [], a));
}

export function addPageBreak(doc: Document, a: PositionInput): Placed {
  const xml = envFor(doc).xml;
  const p = h(xml, "w:p", null, h(xml, "w:r", null, h(xml, "w:br", { "w:type": "page" })));
  return placed(doc, place(doc, [p], a));
}

/** Remove a block. A section break it carries moves to an empty paragraph so the sections stay as they are. */
export function removeBlock(doc: Document, block: Block): void {
  doc.root(true);
  const parent = block.el.parentNode!;
  for (const c of block.content) {
    if (!is(c, "w:p")) continue;
    const pPr = child(c, "w:pPr");
    const sectPr = pPr ? child(pPr, "w:sectPr") : null;
    if (sectPr) {
      const xml = c.ownerDocument!;
      parent.insertBefore(h(xml, "w:p", null, h(xml, "w:pPr", null, sectPr)), block.el);
    }
  }
  parent.removeChild(block.el);
  // A table cell must not end up without a paragraph.
  if (is(parent, "w:tc") && !children(parent as XmlElement, "w:p").length) parent.appendChild(h(parent.ownerDocument!, "w:p"));
  pruneNotes(doc);
}

export function moveBlock(doc: Document, block: Block, pos: PositionInput): void {
  const at = resolveInsertion(doc, pos);
  for (let n: XmlNode | null = at.parent; n; n = n.parentNode) {
    if (n === block.el) throw new KontorError("invalid_position", "a block cannot be moved into itself");
  }
  if (at.before === block.el) return;
  at.parent.insertBefore(block.el, at.before);
}

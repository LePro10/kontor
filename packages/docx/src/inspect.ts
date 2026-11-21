/** Compact JSON description of a document so an agent can "see" a file before editing it. */
import { attr, child, children, descendants, is, type XmlElement } from "@kontor/opc";
import { blockText, listBlocks, visibleText, type Block } from "./blocks.js";
import { listComments } from "./comments.js";
import type { Document } from "./document.js";
import { listFacts } from "./lists.js";
import { listNotes } from "./notes.js";
import { WREL } from "./ns.js";
import { listRevisions } from "./revisions.js";
import { listSections } from "./sections.js";
import { styleLabel } from "./styles.js";
import { readTable } from "./table.js";

export interface InspectOptions {
  /** Limit the block list to this index range (1-based, inclusive). */
  from?: number;
  to?: number;
  /** Cut long texts after this many characters (default 200). */
  maxText?: number;
  /** Only the outline (headings), no other blocks. */
  outlineOnly?: boolean;
}

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) + "…" : text);

function hasBreak(p: XmlElement, type: string): boolean {
  return descendants(p, "w:br").some((b) => attr(b, "w:type") === type);
}

/** Refined type of a block for reading: what a person would call it. */
export function blockType(doc: Document, b: Block): string {
  if (b.kind === "toc") return "toc";
  if (b.kind === "table") return "table";
  const paragraphs = b.content.filter((c) => is(c, "w:p"));
  const tables = b.content.filter((c) => is(c, "w:tbl"));
  if (b.kind === "group") {
    if (tables.length === 1 && paragraphs.length <= 1) return "table";
    if (paragraphs.length > 0 && tables.length === 0 && paragraphs.every((p) => listFacts(doc, p))) return "list";
    if (paragraphs.some((p) => descendants(p, "w:drawing").length)) return "figure";
    return "group";
  }
  const p = paragraphs[0]!;
  if (b.level > 0) return "heading";
  if (descendants(p, "w:drawing").length && visibleText(p).trim() === "") return "image";
  if (listFacts(doc, p)) return "listItem";
  if (visibleText(p).trim() === "" && hasBreak(p, "page")) return "pageBreak";
  const pPr = child(p, "w:pPr");
  if (pPr && child(pPr, "w:sectPr") && visibleText(p).trim() === "") return "sectionBreak";
  return "paragraph";
}

function blockJson(doc: Document, b: Block, maxText: number): Record<string, unknown> {
  const out: Record<string, unknown> = { index: b.index };
  if (b.id) out.id = b.id;
  out.path = b.path;
  const type = blockType(doc, b);
  out.type = type;
  if (b.level > 0) out.level = b.level;
  const first = b.content[0];
  if (first && is(first, "w:p")) {
    const style = styleLabel(doc, b.styleId);
    if (b.kind === "paragraph" && style !== "Normal" && b.level === 0) out.style = style;
    const list = listFacts(doc, first);
    if (list && b.kind === "paragraph") out.list = list.level > 0 ? { kind: list.kind, level: list.level } : { kind: list.kind };
  }
  const table = b.content.find((c) => is(c, "w:tbl"));
  if (type === "table" && table) {
    const view = readTable(table);
    out.columns = view.columns;
    out.header = view.header;
    out.rows = view.rows.slice(0, 30).map((r) => r.map((c) => cut(c, 60)));
    if (view.rows.length > 30) out.moreRows = view.rows.length - 30;
    const caption = b.content.find((c) => is(c, "w:p"));
    if (caption) out.caption = cut(visibleText(caption).trim(), maxText);
  } else if (type === "list") {
    out.items = b.content.map((p) => {
      const facts = listFacts(doc, p);
      return `${"  ".repeat(facts?.level ?? 0)}${cut(visibleText(p).trim(), maxText)}`;
    });
    const kind = listFacts(doc, b.content[0]!)?.kind;
    if (kind) out.kind = kind;
  } else if (type === "toc") {
    out.entries = descendants(b.el, "w:hyperlink").length;
  } else {
    const text = blockText(b).trim();
    if (text) out.text = cut(text, maxText);
  }
  const drawings = b.content.flatMap((c) => descendants(c, "wp:docPr"));
  if (drawings.length) out.images = drawings.map((d) => ({ alt: d.getAttribute("descr") ?? "" }));
  const notes = b.content.reduce((n, c) => n + descendants(c, "w:footnoteReference").length + descendants(c, "w:endnoteReference").length, 0);
  if (notes) out.notes = notes;
  if (b.content.some((c) => descendants(c, "w:commentReference").length)) out.commented = true;
  if (b.content.some((c) => descendants(c, "w:ins").length || descendants(c, "w:del").length)) out.trackedChanges = true;
  return out;
}

function headerFooterText(doc: Document, sectPr: XmlElement | null, name: string): Record<string, string> | undefined {
  if (!sectPr) return undefined;
  const out: Record<string, string> = {};
  for (const ref of children(sectPr, name)) {
    const rel = doc.package.getRel(doc.mainPart, attr(ref, "r:id") ?? "");
    if (!rel?.partName || !doc.package.hasPart(rel.partName)) continue;
    const root = doc.package.getXml(rel.partName).documentElement!;
    out[attr(ref, "w:type") ?? "default"] = children(root, "w:p").map((p) => visibleText(p)).join("\n");
  }
  return Object.keys(out).length ? out : undefined;
}

export function inspectDocument(doc: Document, options: InspectOptions = {}): Record<string, unknown> {
  const maxText = options.maxText ?? 200;
  const blocks = listBlocks(doc);
  const { theme } = doc.theme();
  const from = options.from ?? 1;
  const to = options.to ?? blocks.length;
  const out: Record<string, unknown> = {
    title: doc.title,
    lang: doc.lang,
    theme: { name: doc.meta("kontor.theme") ?? null, fonts: theme.fonts },
    sections: listSections(doc).map((s) => {
      const sec: Record<string, unknown> = { index: s.index, page: { width: Math.round(s.page.w), height: Math.round(s.page.h) }, textWidth: Math.round(s.textWidth) };
      if (s.landscape) sec.landscape = true;
      if (s.columns > 1) sec.columns = s.columns;
      const header = headerFooterText(doc, s.sectPr, "w:headerReference");
      const footer = headerFooterText(doc, s.sectPr, "w:footerReference");
      if (header) sec.header = header;
      if (footer) sec.footer = footer;
      return sec;
    }),
    blockCount: blocks.length,
    outline: blocks.filter((b) => b.level > 0).map((b) => ({ path: b.path, level: b.level, index: b.index, ...(b.id ? { id: b.id } : {}), text: cut(blockText(b).trim(), maxText) })),
  };
  if (!options.outlineOnly) out.blocks = blocks.filter((b) => b.index >= from && b.index <= to).map((b) => blockJson(doc, b, maxText));
  const comments = listComments(doc);
  if (comments.length) out.comments = comments.map((c) => ({ ...c, text: cut(c.text, maxText), anchor: cut(c.anchor, 80) }));
  const revisions = listRevisions(doc);
  if (revisions.length) out.revisions = revisions.map((r) => ({ ...r, text: cut(r.text, 80) }));
  for (const kind of ["footnote", "endnote"] as const) {
    const notes = listNotes(doc, kind);
    if (notes.length) out[`${kind}s`] = notes.map((n) => ({ id: n.id, text: cut(n.text, maxText) }));
  }
  const bookmarks = [...doc.bookmarkNames()].filter((n) => !n.startsWith("_"));
  if (bookmarks.length) out.bookmarks = bookmarks;
  const images = doc.package.relsByType(doc.mainPart, WREL.image).length;
  if (images) out.imageParts = images;
  return out;
}

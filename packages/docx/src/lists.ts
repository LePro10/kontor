/**
 * Real lists: numbering.xml with abstract definitions (the look, from tokens) and list instances
 * (w:num). Every numbered list gets its own instance with a start override - that is how Word
 * restarts numbering - while `continue` reuses the previous instance.
 */
import { KontorError } from "@kontor/core";
import { attr, child, children, fragmentOne, h, insertInOrder, type XmlElement } from "@kontor/opc";
import type { Document } from "./document.js";
import { ORDER } from "./order.js";
import { findStyle, twips } from "./styles.js";
import type { DocTokens } from "./tokens.js";

export type NumberFormat = "decimal" | "lowerLetter" | "upperLetter" | "lowerRoman" | "upperRoman";

export interface ListOptions {
  kind: "bullet" | "number";
  format?: NumberFormat | undefined;
  start?: number | undefined;
  /** Continue the numbering of the previous numbered list instead of restarting. */
  continue?: boolean | undefined;
}

const LEVELS = 9;

function levelIndent(tokens: DocTokens, level: number): string {
  const l = tokens.list;
  return `<w:pPr><w:ind w:left="${twips(l.inset + (level + 1) * l.step)}" w:hanging="${twips(l.step)}"/></w:pPr>`;
}

function bulletAbstract(tokens: DocTokens, id: number, name: string): string {
  const b = tokens.list.bullets;
  let levels = "";
  for (let i = 0; i < LEVELS; i++) {
    levels += `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${b[i % b.length]}"/><w:lvlJc w:val="left"/>${levelIndent(tokens, i)}</w:lvl>`;
  }
  return `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/><w:name w:val="${name}"/>${levels}</w:abstractNum>`;
}

function numberAbstract(tokens: DocTokens, id: number, name: string, first: NumberFormat): string {
  const cycle = tokens.list.numberFormats;
  let levels = "";
  for (let i = 0; i < LEVELS; i++) {
    const fmt = i === 0 ? first : cycle[i % cycle.length]!;
    levels += `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="%${i + 1}."/><w:lvlJc w:val="left"/>${levelIndent(tokens, i)}</w:lvl>`;
  }
  return `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/><w:name w:val="${name}"/>${levels}</w:abstractNum>`;
}

/** Outline numbering bound to the heading styles: 1, 1.1, 1.1.1 … */
function headingAbstract(doc: Document, id: number, name: string): string {
  let levels = "";
  for (let i = 0; i < LEVELS; i++) {
    const style = findStyle(doc, `heading ${i + 1}`, "paragraph");
    const text = Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join(".");
    levels +=
      `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="decimal"/>${style ? `<w:pStyle w:val="${style.id}"/>` : ""}<w:suff w:val="space"/>` +
      `<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="0" w:firstLine="0"/></w:pPr></w:lvl>`;
  }
  return `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="multilevel"/><w:name w:val="${name}"/>${levels}</w:abstractNum>`;
}

function numberingRoot(doc: Document): XmlElement {
  return doc.package.editXml(doc.related("numbering", true)!).documentElement!;
}

const nameOf = (abs: XmlElement): string | null => {
  const n = child(abs, "w:name");
  return n ? attr(n, "w:val") : null;
};

/** Abstract numbering definition with the given Kontor name, created on first use. */
function abstractNum(doc: Document, name: string, build: (id: number) => string): number {
  const root = numberingRoot(doc);
  let max = -1;
  for (const a of children(root, "w:abstractNum")) {
    const id = Number(attr(a, "w:abstractNumId"));
    if (nameOf(a) === name) return id;
    max = Math.max(max, id);
  }
  const id = max + 1;
  insertInOrder(root, fragmentOne(root.ownerDocument!, build(id)), ORDER.numbering);
  return id;
}

function newNum(doc: Document, abstractId: number, start?: number): number {
  const root = numberingRoot(doc);
  const xml = root.ownerDocument!;
  let max = 0;
  for (const n of children(root, "w:num")) max = Math.max(max, Number(attr(n, "w:numId")) || 0);
  const num = h(
    xml, "w:num", { "w:numId": max + 1 },
    h(xml, "w:abstractNumId", { "w:val": abstractId }),
    start !== undefined ? h(xml, "w:lvlOverride", { "w:ilvl": 0 }, h(xml, "w:startOverride", { "w:val": start })) : null,
  );
  insertInOrder(root, num, ORDER.numbering);
  return max + 1;
}

function numsOf(doc: Document, abstractId: number): XmlElement[] {
  return children(numberingRoot(doc), "w:num").filter((n) => {
    const a = child(n, "w:abstractNumId");
    return a && Number(attr(a, "w:val")) === abstractId;
  });
}

/** The w:numId list paragraphs should reference for these options. */
export function listNumId(doc: Document, o: ListOptions): number {
  const tokens = doc.tokens();
  if (o.kind === "bullet") {
    const abs = abstractNum(doc, "kt:bullet", (id) => bulletAbstract(tokens, id, "kt:bullet"));
    const existing = numsOf(doc, abs).find((n) => !child(n, "w:lvlOverride"));
    return existing ? Number(attr(existing, "w:numId")) : newNum(doc, abs);
  }
  const format = o.format ?? "decimal";
  const name = `kt:number:${format}`;
  const abs = abstractNum(doc, name, (id) => numberAbstract(tokens, id, name, format));
  if (o.continue) {
    const last = numsOf(doc, abs).at(-1);
    if (!last) throw new KontorError("nothing_to_continue", "there is no earlier numbered list of this format to continue", "Drop continue to start a new list.");
    return Number(attr(last, "w:numId"));
  }
  return newNum(doc, abs, o.start ?? 1);
}

/** Turn outline numbering of the heading styles on or off (1, 1.1, 1.1.1). */
export function setHeadingNumbering(doc: Document, on: boolean): void {
  const stylesPart = doc.stylesPart(true)!;
  let numId = 0;
  if (on) {
    const abs = abstractNum(doc, "kt:headings", (id) => headingAbstract(doc, id, "kt:headings"));
    const existing = numsOf(doc, abs)[0];
    numId = existing ? Number(attr(existing, "w:numId")) : newNum(doc, abs);
  }
  doc.package.editXml(stylesPart);
  for (let i = 0; i < LEVELS; i++) {
    const style = findStyle(doc, `heading ${i + 1}`, "paragraph");
    if (!style) continue;
    const xml = style.el.ownerDocument!;
    let pPr = child(style.el, "w:pPr");
    if (!pPr) {
      if (!on) continue;
      pPr = insertInOrder(style.el, h(xml, "w:pPr"), ["w:name", "w:aliases", "w:basedOn", "w:next", "w:link", "w:autoRedefine", "w:hidden", "w:uiPriority", "w:semiHidden", "w:unhideWhenUsed", "w:qFormat", "w:locked", "w:personal", "w:personalCompose", "w:personalReply", "w:rsid", "w:pPr", "w:rPr", "w:tblPr", "w:trPr", "w:tcPr", "w:tblStylePr"]);
    }
    const old = child(pPr, "w:numPr");
    if (old) pPr.removeChild(old);
    if (on) insertInOrder(pPr, h(xml, "w:numPr", null, h(xml, "w:ilvl", { "w:val": i }), h(xml, "w:numId", { "w:val": numId })), ORDER.pPr);
  }
  doc.cache.delete("styles");
}

export interface ListFacts {
  numId: number;
  level: number;
  kind: "bullet" | "number";
}

/** List membership of a paragraph (direct numPr only), with the kind read from numbering.xml. */
export function listFacts(doc: Document, p: XmlElement): ListFacts | null {
  const pPr = child(p, "w:pPr");
  const numPr = pPr ? child(pPr, "w:numPr") : null;
  if (!numPr) return null;
  const idEl = child(numPr, "w:numId");
  const lvlEl = child(numPr, "w:ilvl");
  const numId = idEl ? Number(attr(idEl, "w:val")) : 0;
  if (!numId) return null;
  const level = lvlEl ? Number(attr(lvlEl, "w:val")) || 0 : 0;
  let kind: "bullet" | "number" = "number";
  const part = doc.related("numbering");
  if (part) {
    const root = doc.package.getXml(part).documentElement!;
    const num = children(root, "w:num").find((n) => Number(attr(n, "w:numId")) === numId);
    const absId = num && child(num, "w:abstractNumId") ? attr(child(num, "w:abstractNumId")!, "w:val") : null;
    const abs = children(root, "w:abstractNum").find((a) => attr(a, "w:abstractNumId") === absId);
    const lvl = abs ? children(abs, "w:lvl").find((l) => Number(attr(l, "w:ilvl")) === level) : null;
    const fmt = lvl ? child(lvl, "w:numFmt") : null;
    if (fmt && attr(fmt, "w:val") === "bullet") kind = "bullet";
  }
  return { numId, level, kind };
}

/**
 * Rich text: normalize agent input, write runs and paragraphs, replace text in place.
 *
 * New paragraphs carry a paragraph style and as little direct formatting as possible. When text
 * is replaced in an existing paragraph the formatting that all its runs share is inherited, so
 * an edit stays local and a hand-formatted paragraph keeps its look.
 */
import { KontorError, listSome, normalizeHex } from "@kontor/core";
import {
  REL, attr, child, children, descendants, ensureChild, fragmentOne, h, insertInOrder, is, isElement, replaceChoice, serializeXml, setAttrs,
  type XmlDocument, type XmlElement, type XmlNode,
} from "@kontor/opc";
import type { Document } from "./document.js";
import { fieldCode, simpleField, type FieldType } from "./fields.js";
import { addNote, noteReferenceRun } from "./notes.js";
import { ORDER } from "./order.js";
import { isRole, type RunInput, type TextInput } from "./schema.js";
import { colorAttrs, ensureStyle, fontsXml, halfPt, styleTable, twips } from "./styles.js";

export interface RunProps {
  bold?: boolean | undefined;
  italic?: boolean | undefined;
  underline?: boolean | undefined;
  strike?: boolean | undefined;
  code?: boolean | undefined;
  color?: string | undefined;
  size?: number | undefined;
  font?: string | undefined;
  baseline?: "super" | "sub" | undefined;
  /** Character style by name or id. */
  style?: string | undefined;
}

export interface RunSpec {
  text: string;
  props: RunProps;
  link?: string | undefined;
  footnote?: string | undefined;
  endnote?: string | undefined;
  field?: FieldType | undefined;
  break?: "line" | "page" | "column" | undefined;
}

export interface TextEnv {
  doc: Document;
  /** Part the runs go into; hyperlink relationships are created on it. */
  part: string;
  xml: XmlDocument;
  /** Run properties every new run starts from (cloned). */
  base?: XmlElement | null;
  /** Notes cannot be nested in notes, headers or comments. */
  noNotes?: boolean;
  /** Date for cached DATE field results. */
  now?: Date;
}

export function envFor(doc: Document, part = doc.mainPart): TextEnv {
  return { doc, part, xml: doc.package.editXml(part) };
}

const INLINE = /\\([*\[\]\\`{}])|\*\*(\S(?:[\s\S]*?\S)?)\*\*|\*(\S(?:[\s\S]*?\S)?)\*|`([^`\n]+)`|\[\^((?:[^\[\]]|\[[^\[\]]*\](?:\([^()\s]*\))?)+)\]|\[([^\]\n]+)\]\(([^)\s]+)\)|\{(page|pages|sectionPages|date|title|author|filename)\}/g;

export interface InlineOptions {
  /** Turn {page}, {pages}, {date}, {title}, {author} into fields (headers and footers). */
  fields?: boolean;
}

/** Inline markup: **bold**, *italic*, `code`, [label](url), [^footnote]; backslash escapes the markers. */
export function parseInline(text: string, options: InlineOptions = {}): RunSpec[] {
  const runs: RunSpec[] = [];
  const plain = (t: string) => {
    if (!t) return;
    const last = runs[runs.length - 1];
    if (last && Object.keys(last.props).length === 0 && !last.link && !last.footnote && !last.endnote && !last.field) last.text += t;
    else runs.push({ text: t, props: {} });
  };
  let pos = 0;
  for (const m of text.matchAll(INLINE)) {
    plain(text.slice(pos, m.index));
    pos = m.index + m[0].length;
    if (m[1] !== undefined) plain(m[1]);
    else if (m[2] !== undefined) runs.push({ text: m[2], props: { bold: true } });
    else if (m[3] !== undefined) runs.push({ text: m[3], props: { italic: true } });
    else if (m[4] !== undefined) runs.push({ text: m[4], props: { code: true } });
    else if (m[5] !== undefined) runs.push({ text: "", props: {}, footnote: m[5] });
    else if (m[6] !== undefined) runs.push({ text: m[6], props: {}, link: m[7]! });
    else if (options.fields) runs.push({ text: "", props: {}, field: m[8] as FieldType });
    else plain(m[0]);
  }
  plain(text.slice(pos));
  return runs;
}

/** Turn agent input (string with markup, or run array) into run specs. */
export function toSpecs(input: TextInput, options: InlineOptions = {}): RunSpec[] {
  if (typeof input === "string") return parseInline(input, options);
  return input.map((r: RunInput): RunSpec => {
    if (typeof r === "string") return { text: r, props: {} };
    const { text, link, footnote, endnote, field, break: brk, ...props } = r;
    return { text: text ?? "", props, link, footnote, endnote, field, break: brk };
  });
}

export const specsText = (specs: readonly RunSpec[]): string => specs.map((s) => s.text).join("");

// ── run properties ─────────────────────────────────────────────────────────

const toggle = (xml: XmlDocument, name: string, on: boolean) => h(xml, name, on ? null : { "w:val": "0" });

function charStyle(doc: Document, name: string): string {
  const id = ensureStyle(doc, name, "character");
  if (!id) {
    const known = [...styleTable(doc).values()].filter((s) => s.type === "character").map((s) => s.name);
    throw new KontorError("unknown_style", `unknown character style "${name}"; available: ${listSome(known)}`);
  }
  return id;
}

/** w:color attributes for a role or hex value. */
export function colorAttrMap(doc: Document, color: string): Record<string, string> {
  if (isRole(color)) {
    const m = /w:val="([^"]+)" w:themeColor="([^"]+)"/.exec(colorAttrs(doc.tokens(), color))!;
    return { "w:val": m[1]!, "w:themeColor": m[2]! };
  }
  return { "w:val": normalizeHex(color)! };
}

/** Build w:rPr from the env's base properties plus `props`; null when nothing is set. */
export function buildRPr(env: TextEnv, props: RunProps, forcedStyle?: string): XmlElement | null {
  const { xml, doc } = env;
  const rPr = env.base ? (env.base.cloneNode(true) as XmlElement) : h(xml, "w:rPr");
  const set = (name: string, node: XmlElement | null) => replaceChoice(rPr, [name], node, ORDER.rPr);
  const style = forcedStyle ?? props.style ?? (props.code ? "Code" : undefined);
  if (style) set("w:rStyle", h(xml, "w:rStyle", { "w:val": charStyle(doc, style) }));
  if (props.font !== undefined) {
    const f = props.font;
    set("w:rFonts", f === "heading" || f === "body" ? fragmentOne(xml, fontsXml(doc.tokens(), f)) : h(xml, "w:rFonts", { "w:ascii": f, "w:hAnsi": f, "w:cs": f }));
  }
  if (props.bold !== undefined) {
    set("w:b", toggle(xml, "w:b", props.bold));
    set("w:bCs", toggle(xml, "w:bCs", props.bold));
  }
  if (props.italic !== undefined) {
    set("w:i", toggle(xml, "w:i", props.italic));
    set("w:iCs", toggle(xml, "w:iCs", props.italic));
  }
  if (props.strike !== undefined) set("w:strike", toggle(xml, "w:strike", props.strike));
  if (props.color !== undefined) set("w:color", h(xml, "w:color", colorAttrMap(doc, props.color)));
  if (props.size !== undefined) {
    set("w:sz", h(xml, "w:sz", { "w:val": halfPt(props.size) }));
    set("w:szCs", h(xml, "w:szCs", { "w:val": halfPt(props.size) }));
  }
  if (props.underline !== undefined) set("w:u", h(xml, "w:u", { "w:val": props.underline ? "single" : "none" }));
  if (props.baseline !== undefined) set("w:vertAlign", h(xml, "w:vertAlign", { "w:val": props.baseline === "super" ? "superscript" : "subscript" }));
  return rPr.firstChild ? rPr : null;
}

const needsPreserve = (text: string) => /^\s|\s$|\s{2}/.test(text);

/** w:t / w:tab / w:br children for a text with tabs and line breaks. `tag` is w:t or w:delText. */
export function textNodes(xml: XmlDocument, text: string, tag = "w:t"): XmlElement[] {
  const out: XmlElement[] = [];
  for (const piece of text.split(/(\n|\t)/)) {
    if (piece === "\n") out.push(h(xml, "w:br"));
    else if (piece === "\t") out.push(h(xml, "w:tab"));
    else if (piece) out.push(h(xml, tag, needsPreserve(piece) ? { "xml:space": "preserve" } : null, piece));
  }
  return out;
}

export function makeRun(xml: XmlDocument, rPr: XmlElement | null, kids: XmlNode[]): XmlElement {
  return h(xml, "w:r", null, rPr ? rPr.cloneNode(true) : null, kids);
}

/** Relationship id for an external hyperlink target, reusing an existing one. */
function hyperlinkRel(env: TextEnv, url: string): string {
  const pkg = env.doc.package;
  const existing = pkg.relsByType(env.part, REL.hyperlink).find((r) => r.external && r.target === url);
  return existing ? existing.id : pkg.addRel(env.part, REL.hyperlink, url, { external: true });
}

function fieldContext(env: TextEnv) {
  const doc = env.doc;
  return { lang: doc.lang, title: doc.title, author: "", now: env.now ?? new Date() };
}

/** Write run specs as w:r / w:hyperlink / w:fldSimple nodes. */
export function buildRuns(env: TextEnv, specs: readonly RunSpec[]): XmlNode[] {
  const { xml } = env;
  const out: XmlNode[] = [];
  let openLink: { url: string; el: XmlElement } | null = null;
  for (const spec of specs) {
    const nodes: XmlNode[] = [];
    const rPr = buildRPr(env, spec.props, spec.link ? "Hyperlink" : undefined);
    if (spec.field) {
      const { instr, cached } = fieldCode(spec.field, fieldContext(env));
      nodes.push(simpleField(xml, instr, cached, rPr));
    } else if (spec.text) {
      nodes.push(makeRun(xml, rPr, textNodes(xml, spec.text)));
    }
    if (spec.break) nodes.push(makeRun(xml, null, [spec.break === "line" ? h(xml, "w:br") : h(xml, "w:br", { "w:type": spec.break })]));
    for (const kind of ["footnote", "endnote"] as const) {
      const note = spec[kind];
      if (note === undefined) continue;
      if (env.noNotes) throw new KontorError("unsupported", `${kind}s are only possible in the document body`, "Put the note on a body paragraph.");
      nodes.push(noteReferenceRun(env.doc, xml, kind, addNote(env.doc, kind, note)));
    }
    if (spec.link) {
      if (!openLink || openLink.url !== spec.link) {
        const internal = spec.link.startsWith("#");
        const el = h(xml, "w:hyperlink", internal ? { "w:anchor": spec.link.slice(1), "w:history": "1" } : { "r:id": hyperlinkRel(env, spec.link), "w:history": "1" });
        openLink = { url: spec.link, el };
        out.push(el);
      }
      for (const n of nodes) openLink.el.appendChild(n);
    } else {
      openLink = null;
      out.push(...nodes);
    }
  }
  return out;
}

// ── paragraph properties ───────────────────────────────────────────────────

export interface TabStop {
  pos: number;
  align: "left" | "center" | "right" | "decimal";
  leader?: "dot" | "none";
}

export interface ParaOptions {
  style?: string | undefined;
  align?: "left" | "center" | "right" | "justify" | undefined;
  keepNext?: boolean | undefined;
  keepLines?: boolean | undefined;
  pageBreakBefore?: boolean | undefined;
  spaceBefore?: number | undefined;
  spaceAfter?: number | undefined;
  indent?: number | undefined;
  /** Hanging indent: the first line starts this far left of the indent (label on the left, text aligned). */
  hanging?: number | undefined;
  tabs?: readonly TabStop[] | undefined;
  /** List membership; null removes it. */
  num?: { numId: number; level: number } | null | undefined;
  /**
   * A frame at a fixed place on the sheet (points from its top-left corner); consecutive paragraphs
   * with the same frame form one block. Text of the page flows around it. null removes it.
   */
  frame?: { x: number; y: number; width: number; height?: number | undefined } | null | undefined;
}

/** w:framePr for a frame fixed to the page. */
export function framePr(xml: XmlDocument, f: { x: number; y: number; width: number; height?: number | undefined }): XmlElement {
  return h(xml, "w:framePr", {
    "w:w": twips(f.width),
    "w:h": f.height !== undefined ? twips(f.height) : undefined,
    "w:hRule": f.height !== undefined ? "exact" : undefined,
    "w:hSpace": 0,
    "w:wrap": "around",
    "w:vAnchor": "page",
    "w:hAnchor": "page",
    "w:x": twips(f.x),
    "w:y": twips(f.y),
  });
}

export function paraStyle(doc: Document, name: string): string {
  const id = ensureStyle(doc, name, "paragraph");
  if (!id) {
    const known = [...styleTable(doc).values()].filter((s) => s.type === "paragraph").map((s) => s.name);
    throw new KontorError("unknown_style", `unknown paragraph style "${name}"; available: ${listSome(known, 40)}`, 'Built-in names such as "Heading 1", "Quote" or "Caption" always work.');
  }
  return id;
}

/** Apply paragraph options to w:pPr (created at the schema position when missing). */
export function applyParaProps(doc: Document, p: XmlElement, o: ParaOptions): void {
  const xml = p.ownerDocument!;
  const wanted = Object.values(o).some((v) => v !== undefined);
  if (!wanted) return;
  let pPr = child(p, "w:pPr");
  if (!pPr) {
    pPr = h(xml, "w:pPr");
    p.insertBefore(pPr, p.firstChild);
  }
  const set = (name: string, node: XmlElement | null) => replaceChoice(pPr, [name], node, ORDER.pPr);
  if (o.style !== undefined) set("w:pStyle", h(xml, "w:pStyle", { "w:val": paraStyle(doc, o.style) }));
  if (o.keepNext !== undefined) set("w:keepNext", toggle(xml, "w:keepNext", o.keepNext));
  if (o.keepLines !== undefined) set("w:keepLines", toggle(xml, "w:keepLines", o.keepLines));
  if (o.pageBreakBefore !== undefined) set("w:pageBreakBefore", toggle(xml, "w:pageBreakBefore", o.pageBreakBefore));
  if (o.frame !== undefined) set("w:framePr", o.frame ? framePr(xml, o.frame) : null);
  if (o.num !== undefined) {
    set("w:numPr", o.num ? h(xml, "w:numPr", null, h(xml, "w:ilvl", { "w:val": o.num.level }), h(xml, "w:numId", { "w:val": o.num.numId })) : null);
  }
  if (o.tabs !== undefined) {
    set(
      "w:tabs",
      o.tabs.length ? h(xml, "w:tabs", null, o.tabs.map((t) => h(xml, "w:tab", { "w:val": t.align, "w:leader": t.leader && t.leader !== "none" ? t.leader : undefined, "w:pos": twips(t.pos) }))) : null,
    );
  }
  if (o.spaceBefore !== undefined || o.spaceAfter !== undefined) {
    const spacing = ensureChild(pPr, "w:spacing", ORDER.pPr);
    setAttrs(spacing, { "w:before": o.spaceBefore !== undefined ? twips(o.spaceBefore) : undefined, "w:after": o.spaceAfter !== undefined ? twips(o.spaceAfter) : undefined });
  }
  if (o.indent !== undefined) setAttrs(ensureChild(pPr, "w:ind", ORDER.pPr), { "w:left": twips(o.indent) });
  if (o.hanging !== undefined) {
    const ind = ensureChild(pPr, "w:ind", ORDER.pPr);
    ind.removeAttributeNS(ind.namespaceURI, "firstLine");
    setAttrs(ind, { "w:hanging": twips(o.hanging) });
  }
  if (o.align !== undefined) set("w:jc", h(xml, "w:jc", { "w:val": o.align === "justify" ? "both" : o.align }));
}

export function buildParagraph(env: TextEnv, specs: readonly RunSpec[], options: ParaOptions = {}): XmlElement {
  const p = h(env.xml, "w:p");
  applyParaProps(env.doc, p, options);
  for (const n of buildRuns(env, specs)) p.appendChild(n);
  return p;
}

// ── replacing text ─────────────────────────────────────────────────────────

const RUN_CONTAINERS = ["w:hyperlink", "w:ins", "w:smartTag", "w:fldSimple", "w:moveTo"];

/** Text-bearing runs of a paragraph in reading order (deleted text excluded). */
export function textRuns(p: XmlElement): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (el: XmlElement) => {
    for (const c of children(el)) {
      if (is(c, "w:r")) out.push(c);
      else if (RUN_CONTAINERS.some((n) => is(c, n))) walk(c);
      else if (is(c, "w:sdt")) {
        const content = child(c, "w:sdtContent");
        if (content) walk(content);
      }
    }
  };
  walk(p);
  return out;
}

const SPECIAL_RUN = ["w:commentReference", "w:footnoteReference", "w:endnoteReference", "w:drawing", "w:fldChar", "w:instrText", "w:annotationRef", "w:footnoteRef", "w:endnoteRef"];

/** Run properties shared by every text run of the paragraph (formatting that survives a text replacement). */
export function commonRunProps(p: XmlElement): XmlElement | null {
  const runs = textRuns(p).filter((r) => children(r, "w:t").some((t) => (t.textContent ?? "") !== "") && !SPECIAL_RUN.some((n) => child(r, n)));
  if (runs.length === 0) return null;
  const first = child(runs[0]!, "w:rPr");
  if (!first) return null;
  const sets = runs.slice(1).map((r) => {
    const rPr = child(r, "w:rPr");
    return new Set(rPr ? children(rPr).map((c) => serializeXml(c)) : []);
  });
  const out = first.cloneNode(false) as XmlElement;
  for (const c of children(first)) {
    // Character styles of links and note marks describe one run, not the paragraph.
    if (is(c, "w:rStyle") && /hyperlink|reference/i.test(attr(c, "w:val") ?? "")) continue;
    if (is(c, "w:rPrChange")) continue;
    const key = serializeXml(c);
    if (sets.every((s) => s.has(key))) out.appendChild(c.cloneNode(true));
  }
  return out.firstChild ? out : null;
}

const KEEP_IN_PARAGRAPH = ["w:pPr", "w:bookmarkStart", "w:bookmarkEnd", "w:commentRangeStart", "w:commentRangeEnd", "w:permStart", "w:permEnd"];

/**
 * Replace the text of a paragraph. Paragraph properties, bookmarks and comment anchors stay;
 * comments end up spanning the new text. Returns true when a note reference was dropped.
 */
export function replaceParagraphText(env: TextEnv, p: XmlElement, specs: readonly RunSpec[], inherit = true): boolean {
  const base = inherit ? commonRunProps(p) : null;
  let droppedNote = false;
  const commentRefs: XmlElement[] = [];
  for (const c of children(p)) {
    if (KEEP_IN_PARAGRAPH.some((n) => is(c, n))) continue;
    if (is(c, "w:r") && child(c, "w:commentReference")) {
      commentRefs.push(c);
      p.removeChild(c);
      continue;
    }
    if (descendants(c, "w:footnoteReference").length || descendants(c, "w:endnoteReference").length || child(c, "w:footnoteReference") || child(c, "w:endnoteReference")) droppedNote = true;
    p.removeChild(c);
  }
  const runs = buildRuns({ ...env, base }, specs);
  // New text goes right after pPr and any range starts, before range ends.
  const ends = children(p).filter((c) => is(c, "w:commentRangeEnd") || is(c, "w:bookmarkEnd") || is(c, "w:permEnd"));
  const starts = children(p).filter((c) => is(c, "w:commentRangeStart") || is(c, "w:bookmarkStart") || is(c, "w:permStart"));
  for (const s of starts) p.insertBefore(s, ends[0] ?? null);
  for (const n of runs) p.insertBefore(n, ends[0] ?? null);
  for (const r of commentRefs) p.appendChild(r);
  for (const n of Array.from(p.childNodes)) if (!isElement(n) && !(n.nodeValue ?? "").trim()) p.removeChild(n);
  return droppedNote;
}

/** Insert a node into w:pPr at its schema position (creating w:pPr when missing). */
export function ensurePPr(p: XmlElement): XmlElement {
  let pPr = child(p, "w:pPr");
  if (!pPr) {
    pPr = h(p.ownerDocument!, "w:pPr");
    p.insertBefore(pPr, p.firstChild);
  }
  return pPr;
}

export function setInPPr(p: XmlElement, node: XmlElement): XmlElement {
  return insertInOrder(ensurePPr(p), node, ORDER.pPr);
}

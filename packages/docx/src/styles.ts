/**
 * styles.xml from design tokens, plus the style lookups every operation needs.
 *
 * Kontor documents carry a complete style sheet (Normal, Title, Subtitle, Heading 1-4, Quote,
 * Caption, List Paragraph, TOC 1-3, header/footer, notes, table styles). Body font, size, color
 * and paragraph spacing live in w:docDefaults and "Normal" stays empty - the way Word's own
 * templates are built, and the only setup in which table styles can override paragraph spacing.
 *
 * Foreign documents use arbitrary style ids ("a4", "berschrift1"). Styles are therefore found by
 * their w:name (built-in names are language independent in the file) and Kontor's definition is
 * only added when a document has no style of that name.
 */
import { normalizeHex, type ColorRole } from "@kontor/core";
import { attr, child, children, escAttr, fragmentOne, insertInOrder, xmlPart, type XmlElement } from "@kontor/opc";
import type { Document } from "./document.js";
import { WNS } from "./ns.js";
import { ORDER } from "./order.js";
import { PARA_STYLE_KEYS, type DocTokens, type ParaStyleKey, type ParaToken } from "./tokens.js";

export const twips = (pt: number): number => Math.round(pt * 20);
export const halfPt = (pt: number): number => Math.round(pt * 2);
/** Border widths are eighths of a point. */
export const eighths = (pt: number): number => Math.max(2, Math.round(pt * 8));

const THEME_COLOR: Record<ColorRole, string> = {
  text: "text1", bg: "background1", muted: "text2", surface: "background2", accent1: "accent1", accent2: "accent2", accent3: "accent3",
};

export const hexOf = (tokens: DocTokens, role: ColorRole): string => normalizeHex(tokens.palette[role])!;

/** Attributes of w:color for a role: the literal value plus the theme reference, so "Design > Colors" in Word restyles the document. */
export function colorAttrs(tokens: DocTokens, role: ColorRole): string {
  return `w:val="${hexOf(tokens, role)}" w:themeColor="${THEME_COLOR[role]}"`;
}

export function fontsXml(tokens: DocTokens, font: "heading" | "body" | "mono"): string {
  const family = escAttr(tokens.fonts[font]);
  const base = `w:ascii="${family}" w:hAnsi="${family}" w:cs="${family}"`;
  if (font === "mono") return `<w:rFonts ${base}/>`;
  const slot = font === "heading" ? "major" : "minor";
  return `<w:rFonts ${base} w:asciiTheme="${slot}HAnsi" w:hAnsiTheme="${slot}HAnsi"/>`;
}

/** Built-in style names as Word stores them (independent of the UI language). */
const STYLE_NAMES: Record<string, string> = {
  Normal: "Normal", Title: "Title", Subtitle: "Subtitle", Lead: "Lead", Heading1: "heading 1", Heading2: "heading 2", Heading3: "heading 3", Heading4: "heading 4",
  Quote: "Quote", Caption: "caption", ListParagraph: "List Paragraph", TOCHeading: "TOC Heading", TOC1: "toc 1", TOC2: "toc 2", TOC3: "toc 3",
  Header: "header", Footer: "footer", FootnoteText: "footnote text", EndnoteText: "endnote text", TableText: "Table Text", CodeBlock: "Code Block",
  CommentText: "annotation text", EnvelopeReturn: "envelope return", FootnoteReference: "footnote reference", EndnoteReference: "endnote reference", CommentReference: "annotation reference",
  Hyperlink: "Hyperlink", Strong: "Strong", Emphasis: "Emphasis", Code: "Code", DefaultParagraphFont: "Default Paragraph Font",
  TableNormal: "Normal Table", NoList: "No List", KontorTable: "Kontor Table", KontorGrid: "Kontor Grid", KontorPlain: "Kontor Plain",
};

/** [uiPriority, qFormat] per style; mirrors Word's built-in values so the style gallery looks familiar. */
const STYLE_META: Record<string, [number, boolean]> = {
  Title: [10, true], Subtitle: [11, true], Lead: [12, true], Heading1: [9, true], Heading2: [9, true], Heading3: [9, true], Heading4: [9, true], Quote: [29, true],
  Caption: [35, true], ListParagraph: [34, true], TOCHeading: [39, true], TOC1: [39, false], TOC2: [39, false], TOC3: [39, false], Header: [99, false],
  Footer: [99, false], FootnoteText: [99, false], EndnoteText: [99, false], TableText: [20, true], CodeBlock: [21, true], CommentText: [99, false],
};

const OUTLINE: Partial<Record<ParaStyleKey, number>> = { Heading1: 0, Heading2: 1, Heading3: 2, Heading4: 3 };
const NEXT_NORMAL: readonly ParaStyleKey[] = ["Title", "Subtitle", "Lead", "Heading1", "Heading2", "Heading3", "Heading4", "Quote", "Caption", "TOCHeading"];

function paraStyleXml(tokens: DocTokens, key: ParaStyleKey, t: ParaToken): string {
  const [priority, quick] = STYLE_META[key] ?? [99, false];
  const pPr =
    (t.keepNext ? "<w:keepNext/>" : "") +
    (t.keepLines ? "<w:keepLines/>" : "") +
    (t.ruleLeft ? `<w:pBdr><w:left w:val="single" w:sz="${eighths(t.ruleLeft.width)}" w:space="${Math.round(t.ruleLeft.gap)}" w:color="${hexOf(tokens, t.ruleLeft.color)}"/></w:pBdr>` : "") +
    (t.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${hexOf(tokens, t.shade)}"/>` : "") +
    `<w:spacing w:before="${twips(t.before)}" w:after="${twips(t.after)}" w:line="${Math.round(t.lineHeight * 240)}" w:lineRule="auto"/>` +
    (t.indentLeft || t.indentRight ? `<w:ind w:left="${twips(t.indentLeft ?? 0)}" w:right="${twips(t.indentRight ?? 0)}"/>` : "") +
    (t.contextual ? "<w:contextualSpacing/>" : "") +
    (t.align ? `<w:jc w:val="${t.align === "justify" ? "both" : t.align}"/>` : "") +
    (OUTLINE[key] !== undefined ? `<w:outlineLvl w:val="${OUTLINE[key]}"/>` : "");
  const rPr =
    (t.font !== "body" ? fontsXml(tokens, t.font) : "") +
    (t.bold ? "<w:b/><w:bCs/>" : "") +
    (t.italic ? "<w:i/><w:iCs/>" : "") +
    (t.color !== "text" ? `<w:color ${colorAttrs(tokens, t.color)}/>` : "") +
    (t.size !== tokens.body.size ? `<w:sz w:val="${halfPt(t.size)}"/><w:szCs w:val="${halfPt(t.size)}"/>` : "");
  return (
    `<w:style w:type="paragraph" w:styleId="${key}"><w:name w:val="${STYLE_NAMES[key]}"/><w:basedOn w:val="Normal"/>` +
    (NEXT_NORMAL.includes(key) ? '<w:next w:val="Normal"/>' : "") +
    `<w:uiPriority w:val="${priority}"/>${quick ? "<w:qFormat/>" : ""}<w:pPr>${pPr}</w:pPr>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}</w:style>`
  );
}

function charStyleXml(id: string, priority: number, rPr: string, quick = false): string {
  return `<w:style w:type="character" w:styleId="${id}"><w:name w:val="${STYLE_NAMES[id]}"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="${priority}"/>${quick ? "<w:qFormat/>" : ""}<w:rPr>${rPr}</w:rPr></w:style>`;
}

function tableStyleXml(tokens: DocTokens, id: "KontorTable" | "KontorGrid" | "KontorPlain"): string {
  const t = tokens.table;
  const border = (side: string, width: number, role: ColorRole) => `<w:${side} w:val="single" w:sz="${eighths(width)}" w:space="0" w:color="${hexOf(tokens, role)}"/>`;
  const margins = (x: number, y: number) =>
    `<w:tblCellMar><w:top w:w="${twips(y)}" w:type="dxa"/><w:left w:w="${twips(x)}" w:type="dxa"/><w:bottom w:w="${twips(y)}" w:type="dxa"/><w:right w:w="${twips(x)}" w:type="dxa"/></w:tblCellMar>`;
  const head = `<w:style w:type="table" w:styleId="${id}"><w:name w:val="${STYLE_NAMES[id]}"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="59"/><w:qFormat/>`;
  if (id === "KontorPlain") {
    // Layout tables (letter head, label/value blocks): no rules, text flush with the margin.
    return `${head}<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="${twips(t.padX * 2)}" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>`;
  }
  if (id === "KontorGrid") {
    const grid = ["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => border(s, t.ruleLight, t.gridColor)).join("");
    const headerCell = `<w:tcBorders>${border("bottom", t.ruleHeavy, t.ruleColor)}</w:tcBorders>` + (t.headerFill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hexOf(tokens, t.headerFill)}"/>` : "");
    return (
      `${head}<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblBorders>${grid}</w:tblBorders>${margins(t.padX, t.padY)}</w:tblPr>` +
      `<w:tblStylePr w:type="firstRow">${t.headerBold ? "<w:rPr><w:b/><w:bCs/></w:rPr>" : ""}<w:tcPr>${headerCell}</w:tcPr></w:tblStylePr></w:style>`
    );
  }
  // Rules only (spec-documents.md, section 5): heavy rules above and below, a middle rule under the
  // header, hairlines between rows in a pale tone, no vertical rules, no fills.
  const rowRule = t.ruleLight > 0 ? `<w:insideH w:val="single" w:sz="${eighths(t.ruleLight)}" w:space="0" w:color="${normalizeHex(t.rowRuleColor)}"/>` : "";
  const borders = border("top", t.ruleHeavy, t.ruleColor) + border("bottom", t.ruleHeavy, t.ruleColor) + rowRule;
  const headerCell = `<w:tcBorders>${border("bottom", t.ruleMid, t.ruleColor)}</w:tcBorders>` + (t.headerFill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hexOf(tokens, t.headerFill)}"/>` : "");
  // The total row (tblLook lastRow): bold, with a rule above it.
  const totalCell = `<w:tcBorders>${border("top", t.ruleMid, t.ruleColor)}</w:tcBorders>`;
  return (
    `${head}<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders>${margins(t.padX, t.padY)}</w:tblPr>` +
    `<w:tblStylePr w:type="firstRow">${t.headerBold ? "<w:rPr><w:b/><w:bCs/></w:rPr>" : ""}<w:tcPr>${headerCell}</w:tcPr></w:tblStylePr>` +
    `<w:tblStylePr w:type="lastRow"><w:rPr><w:b/><w:bCs/></w:rPr><w:tcPr>${totalCell}</w:tcPr></w:tblStylePr></w:style>`
  );
}

/** Every style Kontor owns, keyed by style id, as XML. Order is the order in styles.xml. */
export function kontorStyles(tokens: DocTokens): Map<string, string> {
  const out = new Map<string, string>();
  out.set("Normal", '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>');
  out.set(
    "DefaultParagraphFont",
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>',
  );
  out.set(
    "TableNormal",
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/>' +
      '<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>',
  );
  out.set("NoList", '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/></w:style>');
  for (const key of PARA_STYLE_KEYS) out.set(key, paraStyleXml(tokens, key, tokens.para[key]));
  const codeSize = halfPt(tokens.body.size * tokens.code.sizeRatio);
  out.set("Hyperlink", charStyleXml("Hyperlink", 99, `<w:color ${colorAttrs(tokens, tokens.link.color)}/>${tokens.link.underline ? '<w:u w:val="single"/>' : ""}`));
  out.set("Strong", charStyleXml("Strong", 22, "<w:b/><w:bCs/>", true));
  out.set("Emphasis", charStyleXml("Emphasis", 20, "<w:i/><w:iCs/>", true));
  out.set("Code", charStyleXml("Code", 23, `${fontsXml(tokens, "mono")}<w:sz w:val="${codeSize}"/><w:szCs w:val="${codeSize}"/>`, true));
  out.set("FootnoteReference", charStyleXml("FootnoteReference", 99, '<w:vertAlign w:val="superscript"/>'));
  out.set("EndnoteReference", charStyleXml("EndnoteReference", 99, '<w:vertAlign w:val="superscript"/>'));
  out.set("CommentReference", charStyleXml("CommentReference", 99, '<w:sz w:val="16"/><w:szCs w:val="16"/>'));
  for (const id of ["KontorTable", "KontorGrid", "KontorPlain"] as const) out.set(id, tableStyleXml(tokens, id));
  return out;
}

export function docDefaultsXml(tokens: DocTokens, lang: string): string {
  const b = tokens.body;
  return (
    `<w:docDefaults><w:rPrDefault><w:rPr>${fontsXml(tokens, "body")}<w:color ${colorAttrs(tokens, "text")}/><w:sz w:val="${halfPt(b.size)}"/><w:szCs w:val="${halfPt(b.size)}"/>` +
    `<w:lang w:val="${escAttr(lang)}" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:widowControl/><w:spacing w:after="${twips(b.after)}" w:line="${Math.round(b.lineHeight * 240)}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  );
}

export function stylesXml(tokens: DocTokens, lang: string): string {
  return xmlPart(`<w:styles xmlns:w="${WNS.w}">${docDefaultsXml(tokens, lang)}${[...kontorStyles(tokens).values()].join("")}</w:styles>`);
}

// ── lookups ────────────────────────────────────────────────────────────────

export interface StyleInfo {
  id: string;
  name: string;
  type: string;
  basedOn: string | null;
  el: XmlElement;
}

const norm = (name: string) => name.toLowerCase().replace(/\s+/g, "");

/** All styles of the document, keyed by style id. */
export function styleTable(doc: Document): Map<string, StyleInfo> {
  const cached = doc.cache.get("styles") as Map<string, StyleInfo> | undefined;
  if (cached) return cached;
  const out = new Map<string, StyleInfo>();
  const part = doc.stylesPart(false);
  if (part) {
    for (const el of children(doc.package.getXml(part).documentElement!, "w:style")) {
      const id = attr(el, "w:styleId") ?? "";
      const nameEl = child(el, "w:name");
      const basedOn = child(el, "w:basedOn");
      out.set(id, { id, name: (nameEl && attr(nameEl, "w:val")) || id, type: attr(el, "w:type") ?? "paragraph", basedOn: basedOn ? attr(basedOn, "w:val") : null, el });
    }
  }
  doc.cache.set("styles", out);
  return out;
}

/** Find a style by id or by name ("Heading 1", "heading1", "Kontor Table"); names win over ids so foreign ids never shadow built-ins. */
export function findStyle(doc: Document, ref: string, type?: string): StyleInfo | undefined {
  const table = styleTable(doc);
  const wanted = norm(STYLE_NAMES[ref] ?? ref);
  let byId: StyleInfo | undefined;
  for (const s of table.values()) {
    if (type && s.type !== type) continue;
    if (norm(s.name) === wanted) return s;
    if (s.id === ref || norm(s.id) === norm(ref)) byId ??= s;
  }
  return byId;
}

/**
 * Style id to write for a Kontor style key or a style name. Adds Kontor's definition to
 * styles.xml when the document has no such style; unknown names return undefined.
 */
export function ensureStyle(doc: Document, ref: string, type?: string): string | undefined {
  const found = findStyle(doc, ref, type);
  if (found) return found.id;
  const defs = kontorStyles(doc.tokens());
  const key = [...defs.keys()].find((k) => norm(k) === norm(ref) || norm(STYLE_NAMES[k] ?? k) === norm(ref));
  if (!key) return undefined;
  const part = doc.stylesPart(true)!;
  const root = doc.package.editXml(part).documentElement!;
  // Dependencies first: a style without its basedOn target makes Word fall back silently.
  const based = /<w:basedOn w:val="([^"]+)"/.exec(defs.get(key)!)?.[1];
  doc.cache.delete("styles");
  if (based && based !== key && !findStyle(doc, based)) ensureStyle(doc, based);
  insertInOrder(root, fragmentOne(root.ownerDocument!, defs.get(key)!), ORDER.styles);
  doc.cache.delete("styles");
  return key;
}

/** Heading level (1-9) of a style, following basedOn; 0 when it is not a heading. */
export function headingLevelOfStyle(doc: Document, styleId: string | null): number {
  const table = styleTable(doc);
  const seen = new Set<string>();
  for (let s = styleId ? table.get(styleId) : undefined; s && !seen.has(s.id); s = s.basedOn ? table.get(s.basedOn) : undefined) {
    seen.add(s.id);
    const m = /^heading\s*([1-9])$/i.exec(s.name);
    if (m) return Number(m[1]);
    const pPr = child(s.el, "w:pPr");
    const lvl = pPr ? child(pPr, "w:outlineLvl") : null;
    if (lvl) {
      const v = Number(attr(lvl, "w:val"));
      return v >= 0 && v <= 8 ? v + 1 : 0;
    }
  }
  return 0;
}

/** Human-readable name of a style id ("heading 1" -> "Heading 1"). */
export function styleLabel(doc: Document, styleId: string | null): string {
  if (!styleId) return "Normal";
  const s = styleTable(doc).get(styleId);
  if (!s) return styleId;
  return s.name.replace(/^(heading|toc|caption|header|footer)\b/i, (m) => m[0]!.toUpperCase() + m.slice(1).toLowerCase());
}

export { STYLE_NAMES };

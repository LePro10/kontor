/**
 * Sections: page size, margins, columns, headers and footers. A section's properties sit in the
 * w:sectPr at its END (in the last paragraph of the section, or at the end of the body for the
 * last section) - every helper here hides that inversion.
 */
import { KontorError } from "@kontor/core";
import {
  attr, child, children, descendants, ensureChild, h, insertInOrder, is, relsPartName, replaceChoice, setAttrs, xmlPart,
  type XmlElement, type XmlNode,
} from "@kontor/opc";
import type { Insertion } from "./blocks.js";
import type { Document } from "./document.js";
import { WCT, WREL } from "./ns.js";
import { ORDER } from "./order.js";
import { twips } from "./styles.js";
import { PAPER, PART_NSDECL, type PaperName } from "./template.js";
import { applyParaProps, buildRuns, framePr, toSpecs, type RunSpec, type TabStop } from "./text.js";
import type { Margins } from "./tokens.js";

export interface SectionInfo {
  /** 1-based position. */
  index: number;
  sectPr: XmlElement | null;
  /** Page size in points. */
  page: { w: number; h: number };
  landscape: boolean;
  margins: Margins;
  columns: number;
  columnGap: number;
  /** Width of the text area in points. */
  textWidth: number;
  /** Width of one column in points. */
  columnWidth: number;
}

const num = (el: XmlElement | null, name: string, fallback: number): number => {
  const v = el ? attr(el, name) : null;
  return v !== null && Number.isFinite(Number(v)) ? Number(v) : fallback;
};

function info(sectPr: XmlElement | null, index: number): SectionInfo {
  const pgSz = sectPr ? child(sectPr, "w:pgSz") : null;
  const pgMar = sectPr ? child(sectPr, "w:pgMar") : null;
  const cols = sectPr ? child(sectPr, "w:cols") : null;
  const page = { w: num(pgSz, "w:w", 12240) / 20, h: num(pgSz, "w:h", 15840) / 20 };
  const margins = { top: num(pgMar, "w:top", 1440) / 20, right: num(pgMar, "w:right", 1440) / 20, bottom: num(pgMar, "w:bottom", 1440) / 20, left: num(pgMar, "w:left", 1440) / 20 };
  const columns = Math.max(1, num(cols, "w:num", 1));
  const columnGap = num(cols, "w:space", 720) / 20;
  const textWidth = page.w - margins.left - margins.right;
  return {
    index, sectPr, page, landscape: page.w > page.h, margins, columns, columnGap, textWidth,
    columnWidth: (textWidth - (columns - 1) * columnGap) / columns,
  };
}

/** Section property elements in document order (paragraph-level ones first, the body-level one last). */
function sectPrs(doc: Document): XmlElement[] {
  const body = doc.body();
  const out = descendants(body, "w:sectPr").filter((s) => is(s.parentNode, "w:pPr"));
  const last = children(body, "w:sectPr").at(-1);
  if (last) out.push(last);
  return out;
}

export function listSections(doc: Document): SectionInfo[] {
  const list = sectPrs(doc);
  if (list.length === 0) return [info(null, 1)];
  return list.map((s, i) => info(s, i + 1));
}

export function sectionByIndex(doc: Document, index: number): SectionInfo {
  const all = listSections(doc);
  const s = all[index < 0 ? all.length + index : index - 1];
  if (!s) throw new KontorError("section_not_found", `section ${index} does not exist; the document has ${all.length} section(s) (1-based, -1 = last)`);
  return s;
}

/** Body-level ancestor (or self) of a node. */
function bodyLevel(doc: Document, node: XmlNode): XmlNode | null {
  const body = doc.body();
  let n: XmlNode | null = node;
  while (n && n.parentNode !== body) n = n.parentNode;
  return n;
}

/** The section that content inserted at `at` (or the given node) belongs to. */
export function sectionAt(doc: Document, at: Insertion | XmlNode): SectionInfo {
  const all = listSections(doc);
  const node = "parent" in at ? (at.before ?? (at.parent === doc.body() ? null : at.parent)) : at;
  const start = node ? bodyLevel(doc, node) : null;
  if (!start) return all.at(-1)!;
  const order = children(doc.body());
  const pos = order.indexOf(start as XmlElement);
  for (const s of all) {
    if (!s.sectPr || s.sectPr.parentNode === doc.body()) return s;
    const holder = bodyLevel(doc, s.sectPr);
    if (holder && order.indexOf(holder as XmlElement) >= pos) return s;
  }
  return all.at(-1)!;
}

// ── headers and footers ────────────────────────────────────────────────────

export type HeaderFooterKind = "header" | "footer";
export type HeaderFooterVariant = "default" | "first" | "even";
export type HeaderFooterInput = string | { left?: string | undefined; center?: string | undefined; right?: string | undefined };

/** Runs for a header/footer line: "left\tcenter\tright" on a centre and a right tab stop. */
function headerFooterSpecs(input: HeaderFooterInput): RunSpec[] {
  if (typeof input === "string") return toSpecs(input, { fields: true });
  const tab: RunSpec = { text: "\t", props: {} };
  const part = (s: string | undefined) => (s ? toSpecs(s, { fields: true }) : []);
  const out = [...part(input.left)];
  if (input.center || input.right) out.push(tab, ...part(input.center));
  if (input.right) out.push(tab, ...part(input.right));
  return out;
}

function createHeaderFooterPart(doc: Document, kind: HeaderFooterKind, input: HeaderFooterInput, textWidth: number): string {
  const pkg = doc.package;
  const dir = doc.mainPart.slice(0, doc.mainPart.lastIndexOf("/") + 1);
  const part = pkg.nextPartName(`${dir}${kind}%d.xml`);
  const rootName = kind === "header" ? "w:hdr" : "w:ftr";
  pkg.addPart(part, xmlPart(`<${rootName} ${PART_NSDECL}/>`), WCT[kind]);
  const xml = pkg.editXml(part);
  const p = h(xml, "w:p");
  const tabs: TabStop[] = [{ pos: textWidth / 2, align: "center" }, { pos: textWidth, align: "right" }];
  // A line with only a centre or only a right part is aligned as a paragraph: it then wraps
  // properly when it is longer than the line, which a tab stop cannot do.
  const only = typeof input !== "string" && !input.left && !!input.center !== !!input.right ? (input.center ? "center" : "right") : undefined;
  applyParaProps(doc, p, { style: kind === "header" ? "Header" : "Footer", tabs, align: only });
  const specs = only ? toSpecs((input as { center?: string; right?: string })[only]!, { fields: true }) : headerFooterSpecs(input);
  for (const n of buildRuns({ doc, part, xml, noNotes: true }, specs)) p.appendChild(n);
  xml.documentElement!.appendChild(p);
  return part;
}

function dropUnreferencedPart(doc: Document, relId: string): void {
  const pkg = doc.package;
  const stillUsed = descendants(doc.root(), "*").some((el) => (is(el, "w:headerReference") || is(el, "w:footerReference")) && attr(el, "r:id") === relId);
  if (stillUsed) return;
  const rel = pkg.getRel(doc.mainPart, relId);
  pkg.removeRel(doc.mainPart, relId);
  if (rel?.partName && pkg.hasPart(rel.partName) && pkg.inboundRels(rel.partName).length === 0) {
    if (pkg.hasPart(relsPartName(rel.partName))) pkg.removePart(relsPartName(rel.partName));
    pkg.removePart(rel.partName);
  }
}

/**
 * Set, clear or blank one header/footer of a section. `null` removes the reference (the section
 * then inherits from the previous one); "" writes an empty header, which stops the inheritance.
 */
export function setHeaderFooter(doc: Document, section: SectionInfo, kind: HeaderFooterKind, variant: HeaderFooterVariant, input: HeaderFooterInput | null): void {
  const sectPr = section.sectPr!;
  const xml = sectPr.ownerDocument!;
  const refName = kind === "header" ? "w:headerReference" : "w:footerReference";
  for (const ref of children(sectPr, refName)) {
    if (attr(ref, "w:type") !== variant) continue;
    const relId = attr(ref, "r:id") ?? "";
    sectPr.removeChild(ref);
    dropUnreferencedPart(doc, relId);
  }
  if (input === null) return;
  const part = createHeaderFooterPart(doc, kind, input, section.textWidth);
  const relId = doc.package.addRel(doc.mainPart, WREL[kind], part);
  insertInOrder(sectPr, h(xml, refName, { "w:type": variant, "r:id": relId }), ORDER.sectPr);
  if (variant === "first") ensureChild(sectPr, "w:titlePg", ORDER.sectPr);
  if (variant === "even") {
    const settings = doc.settings(true)!;
    ensureChild(settings, "w:evenAndOddHeaders", ORDER.settings);
  }
}

/** The header/footer part in effect for a section: its own reference, or the nearest earlier section's. */
function effectivePart(doc: Document, section: SectionInfo, kind: HeaderFooterKind, variant: HeaderFooterVariant): { part: string; own: boolean } | null {
  const refName = kind === "header" ? "w:headerReference" : "w:footerReference";
  const all = listSections(doc);
  for (let i = section.index - 1; i >= 0; i--) {
    const sectPr = all[i]?.sectPr;
    const ref = sectPr ? children(sectPr, refName).find((r) => attr(r, "w:type") === variant) : undefined;
    if (!ref) continue;
    const rel = doc.package.getRel(doc.mainPart, attr(ref, "r:id") ?? "");
    return rel?.partName && doc.package.hasPart(rel.partName) ? { part: rel.partName, own: i === section.index - 1 } : null;
  }
  return null;
}

/**
 * After the text width of a section changed, headers and footers it shares with (or inherits
 * from) other sections would keep centre and right tab stops of the old width. Give the section
 * its own copies with the stops moved - what a careful person does by hand in Word.
 */
function refitHeaderFooters(doc: Document, section: SectionInfo, explicit: SectionOptions): void {
  const pkg = doc.package;
  const sectPr = section.sectPr!;
  const xml = sectPr.ownerDocument!;
  const given: Record<string, unknown> = {
    "header.default": explicit.header, "header.first": explicit.headerFirst, "header.even": explicit.headerEven,
    "footer.default": explicit.footer, "footer.first": explicit.footerFirst, "footer.even": explicit.footerEven,
  };
  for (const kind of ["header", "footer"] as const) {
    for (const variant of ["default", "first", "even"] as const) {
      if (given[`${kind}.${variant}`] !== undefined) continue;
      const current = effectivePart(doc, section, kind, variant);
      if (!current) continue;
      const stops = descendants(pkg.getXml(current.part).documentElement!, "w:tab").filter((t) => is(t.parentNode, "w:tabs") && ["center", "right"].includes(attr(t, "w:val") ?? ""));
      if (stops.length === 0) continue;
      const dir = doc.mainPart.slice(0, doc.mainPart.lastIndexOf("/") + 1);
      const copy = pkg.nextPartName(`${dir}${kind}%d.xml`);
      pkg.addPart(copy, pkg.getBytes(current.part), WCT[kind]);
      if (pkg.hasPart(relsPartName(current.part))) pkg.addPart(relsPartName(copy), pkg.getBytes(relsPartName(current.part)));
      for (const t of descendants(pkg.editXml(copy).documentElement!, "w:tab")) {
        if (!is(t.parentNode, "w:tabs")) continue;
        const val = attr(t, "w:val");
        if (val === "center") setAttrs(t, { "w:pos": twips(section.textWidth / 2) });
        else if (val === "right") setAttrs(t, { "w:pos": twips(section.textWidth) });
      }
      const refName = kind === "header" ? "w:headerReference" : "w:footerReference";
      for (const ref of children(sectPr, refName)) {
        if (attr(ref, "w:type") !== variant) continue;
        const relId = attr(ref, "r:id") ?? "";
        sectPr.removeChild(ref);
        dropUnreferencedPart(doc, relId);
      }
      insertInOrder(sectPr, h(xml, refName, { "w:type": variant, "r:id": pkg.addRel(doc.mainPart, WREL[kind], copy) }), ORDER.sectPr);
    }
  }
}

// ── section properties ─────────────────────────────────────────────────────

export interface SectionOptions {
  paper?: PaperName | undefined;
  orientation?: "portrait" | "landscape" | undefined;
  margins?: (Partial<Margins> & { header?: number | undefined; footer?: number | undefined }) | undefined;
  columns?: number | { count: number; gap?: number | undefined; separator?: boolean | undefined } | undefined;
  header?: HeaderFooterInput | null | undefined;
  headerFirst?: HeaderFooterInput | null | undefined;
  headerEven?: HeaderFooterInput | null | undefined;
  footer?: HeaderFooterInput | null | undefined;
  footerFirst?: HeaderFooterInput | null | undefined;
  footerEven?: HeaderFooterInput | null | undefined;
  differentFirstPage?: boolean | undefined;
  pageNumberStart?: number | undefined;
  pageNumberFormat?: "decimal" | "lowerRoman" | "upperRoman" | "lowerLetter" | "upperLetter" | undefined;
  type?: "nextPage" | "continuous" | "evenPage" | "oddPage" | undefined;
  verticalAlign?: "top" | "center" | "bottom" | undefined;
  /** Fold and punch marks on the first page: a DIN 5008 form, or positions (points from the top edge). */
  marks?: "din-a" | "din-b" | readonly number[] | null | undefined;
}

const MM_PT = 72 / 25.4;
/** DIN 5008 fold marks (form A 87 / 192 mm, form B 105 / 210 mm) and the punch mark at 148.5 mm. */
export const MARKS: Record<"din-a" | "din-b", readonly number[]> = {
  "din-a": [87 * MM_PT, 148.5 * MM_PT, 192 * MM_PT],
  "din-b": [105 * MM_PT, 148.5 * MM_PT, 210 * MM_PT],
};

/**
 * Fold and punch marks as framed empty paragraphs with a top border (0.25 pt, 5 mm long, 5 mm from
 * the left sheet edge) in the first-page header: plain WordprocessingML that Word, LibreOffice and
 * Google Docs all draw, and that stays out of the text flow. Each is tagged so it can be replaced.
 */
function setMarks(doc: Document, section: SectionInfo, marks: "din-a" | "din-b" | readonly number[] | null): void {
  const ref = children(section.sectPr!, "w:headerReference").find((r) => attr(r, "w:type") === "first");
  const part = ref ? doc.package.getRel(doc.mainPart, attr(ref, "r:id") ?? "")?.partName : undefined;
  if (!part) {
    if (marks === null) return;
    throw new KontorError("invalid_args", "fold marks sit in the first-page header, and this section has none", 'Pass differentFirstPage: true and headerFirst (it may be "") together with marks.');
  }
  const xml = doc.package.editXml(part);
  const root = xml.documentElement!;
  // Earlier marks: framed, bordered paragraphs without text.
  for (const p of children(root, "w:p")) if (descendants(p, "w:framePr").length && descendants(p, "w:pBdr").length && !descendants(p, "w:r").length) root.removeChild(p);
  if (marks === null) return;
  const at = typeof marks === "string" ? MARKS[marks] : marks;
  const len = 5 * MM_PT;
  // Before the header's own paragraphs: a header has to end with an ordinary paragraph, or the last frame is dropped.
  const first = children(root, "w:p")[0] ?? null;
  for (const y of at) {
    const p = h(xml, "w:p", null, h(xml, "w:pPr", null,
      h(xml, "w:pStyle", { "w:val": "Header" }),
      framePr(xml, { x: 5 * MM_PT, y, width: len, height: 1 }),
      h(xml, "w:pBdr", null, h(xml, "w:top", { "w:val": "single", "w:sz": 2, "w:space": 0, "w:color": "000000" })),
      h(xml, "w:spacing", { "w:before": 0, "w:after": 0, "w:line": 20, "w:lineRule": "exact" }),
      h(xml, "w:rPr", null, h(xml, "w:sz", { "w:val": 2 })),
    ));
    root.insertBefore(p, first);
  }
}

/** The final section properties of the body, created with default geometry when a foreign file has none. */
function ensureFinalSectPr(doc: Document): XmlElement {
  const body = doc.body(true);
  const existing = children(body, "w:sectPr").at(-1);
  if (existing) return existing;
  const xml = body.ownerDocument!;
  const sectPr = h(xml, "w:sectPr", null, h(xml, "w:pgSz", { "w:w": 12240, "w:h": 15840 }), h(xml, "w:pgMar", { "w:top": 1440, "w:right": 1440, "w:bottom": 1440, "w:left": 1440, "w:header": 708, "w:footer": 708, "w:gutter": 0 }));
  body.appendChild(sectPr);
  return sectPr;
}

export function updateSection(doc: Document, section: SectionInfo, o: SectionOptions): SectionInfo {
  doc.root(true);
  const sectPr = section.sectPr ?? ensureFinalSectPr(doc);
  const xml = sectPr.ownerDocument!;
  const set = (name: string, node: XmlElement | null) => replaceChoice(sectPr, [name], node, ORDER.sectPr);

  if (o.paper !== undefined || o.orientation !== undefined) {
    const pgSz = ensureChild(sectPr, "w:pgSz", ORDER.sectPr);
    let w = num(pgSz, "w:w", 12240);
    let hgt = num(pgSz, "w:h", 15840);
    const landscape = o.orientation !== undefined ? o.orientation === "landscape" : w > hgt;
    if (o.paper !== undefined) [w, hgt] = PAPER[o.paper].twips;
    const [short, long] = w < hgt ? [w, hgt] : [hgt, w];
    setAttrs(pgSz, { "w:w": landscape ? long : short, "w:h": landscape ? short : long, "w:orient": landscape ? "landscape" : null });
  }
  if (o.margins !== undefined) {
    const pgMar = ensureChild(sectPr, "w:pgMar", ORDER.sectPr);
    const m = o.margins;
    setAttrs(pgMar, {
      "w:top": m.top !== undefined ? twips(m.top) : undefined,
      "w:right": m.right !== undefined ? twips(m.right) : undefined,
      "w:bottom": m.bottom !== undefined ? twips(m.bottom) : undefined,
      "w:left": m.left !== undefined ? twips(m.left) : undefined,
      "w:header": m.header !== undefined ? twips(m.header) : undefined,
      "w:footer": m.footer !== undefined ? twips(m.footer) : undefined,
    });
    for (const [name, fallback] of [["w:header", 708], ["w:footer", 708], ["w:gutter", 0]] as const) if (attr(pgMar, name) === null) setAttrs(pgMar, { [name]: fallback });
  }
  if (o.columns !== undefined) {
    const c = typeof o.columns === "number" ? { count: o.columns } : o.columns;
    const gap = c.gap ?? doc.tokens().body.size * 2;
    set("w:cols", h(xml, "w:cols", { "w:num": c.count > 1 ? c.count : undefined, "w:sep": c.separator ? "1" : undefined, "w:space": twips(gap) }));
  }
  if (o.type !== undefined) set("w:type", h(xml, "w:type", { "w:val": o.type }));
  if (o.verticalAlign !== undefined) set("w:vAlign", h(xml, "w:vAlign", { "w:val": o.verticalAlign }));
  if (o.pageNumberStart !== undefined || o.pageNumberFormat !== undefined) {
    const pg = ensureChild(sectPr, "w:pgNumType", ORDER.sectPr);
    setAttrs(pg, { "w:fmt": o.pageNumberFormat, "w:start": o.pageNumberStart });
  }
  if (o.differentFirstPage !== undefined) set("w:titlePg", o.differentFirstPage ? h(xml, "w:titlePg") : null);

  // Headers last: their tab stops depend on the final text width.
  const fresh = info(sectPr, section.index);
  if (Math.abs(fresh.textWidth - section.textWidth) > 0.5) refitHeaderFooters(doc, fresh, o);
  const slots = [
    ["header", "default", o.header], ["header", "first", o.headerFirst], ["header", "even", o.headerEven],
    ["footer", "default", o.footer], ["footer", "first", o.footerFirst], ["footer", "even", o.footerEven],
  ] as const;
  for (const [kind, variant, value] of slots) if (value !== undefined) setHeaderFooter(doc, fresh, kind, variant, value);
  if (o.marks !== undefined) setMarks(doc, fresh, o.marks);
  return info(sectPr, section.index);
}

/**
 * Start a new section at `at`: what follows gets `options`, what precedes keeps the properties
 * it had. Returns the new section.
 */
export function addSection(doc: Document, at: Insertion, options: SectionOptions): SectionInfo {
  doc.root(true);
  ensureFinalSectPr(doc);
  // Word keeps section breaks at body level; inside a content control or a table cell it has none.
  if (at.parent !== doc.body(true)) {
    throw new KontorError("invalid_position", "a section break cannot be placed inside a tagged group or a table cell", "Give a position between top-level blocks: after or before a block, or endOf a heading.");
  }
  const current = sectionAt(doc, at);
  const sectPr = current.sectPr!;
  const xml = sectPr.ownerDocument!;
  const clone = sectPr.cloneNode(true) as XmlElement;

  // The break lives in the paragraph mark before it; reuse the preceding paragraph when there is one.
  const prev = at.before ? at.before.previousSibling : at.parent.lastChild;
  let holder: XmlElement | null = null;
  for (let n: XmlNode | null = prev; n; n = n.previousSibling) {
    if (n.nodeType !== 1) continue;
    if (is(n, "w:p") && !descendants(n, "w:sectPr").length) holder = n;
    break;
  }
  if (!holder) {
    holder = h(xml, "w:p");
    at.parent.insertBefore(holder, at.before);
  }
  let pPr = child(holder, "w:pPr");
  if (!pPr) {
    pPr = h(xml, "w:pPr");
    holder.insertBefore(pPr, holder.firstChild);
  }
  insertInOrder(pPr, clone, ORDER.pPr);

  // The new section starts fresh: no inherited title page, page-number restart or break type.
  for (const name of ["w:titlePg", "w:pgNumType", "w:type"]) {
    const el = child(sectPr, name);
    if (el) sectPr.removeChild(el);
  }
  const all = listSections(doc);
  const fresh = all.find((s) => s.sectPr === sectPr)!;
  return updateSection(doc, fresh, options);
}

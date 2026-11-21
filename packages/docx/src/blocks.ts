/**
 * Blocks: the one enumeration of document content that operations, inspect and lint share.
 *
 * A block is a top-level paragraph or table, or a content control (w:sdt) that Kontor tagged
 * with `kt:<id>` - then the control counts as ONE block, whatever it holds (a paragraph, a
 * whole list, a figure with its caption). Content controls without a kt: tag are transparent.
 *
 * Why content controls carry the stable ids (and not bookmarks):
 *  - w:tag is the documented developer identifier of a content control; Word keeps it across
 *    save, copy and co-authoring, and exposes it to add-ins (contentControls.getByTag).
 *  - A bookmark name may not contain ":" in Word, a bookmark collapses when its text is retyped,
 *    and it cannot own a table or several paragraphs as one unit.
 *  - A control is deleted together with its content, so an id never points at leftovers.
 * Applications that drop content controls (Google Docs) keep the content; blocks then stay
 * addressable by index, heading text or path ("2.3/p4"), which is why that addressing is
 * first-class here and not an afterthought.
 */
import { KontorError, listSome } from "@kontor/core";
import { attr, child, children, descendants, h, is, isElement, type XmlDocument, type XmlElement, type XmlNode } from "@kontor/opc";
import { normalizeId, type Document } from "./document.js";
import { WNS } from "./ns.js";
import { headingLevelOfStyle } from "./styles.js";

export type BlockKind = "paragraph" | "table" | "toc" | "group";

export interface Block {
  /** 1-based index among the top-level blocks; 0 for blocks found inside tables or groups. */
  index: number;
  /** Outermost element: the w:sdt wrapper when the block has an id, otherwise the w:p / w:tbl itself. */
  el: XmlElement;
  kind: BlockKind;
  /** Stable id ("kt:…") or null. */
  id: string | null;
  /** The paragraphs and tables inside; for a plain block just [el]. */
  content: XmlElement[];
  /** Heading level 1-9, 0 for everything else. */
  level: number;
  /** Outline number of a heading ("2.3"), or of the heading the block sits under ("" before the first heading). */
  outline: string;
  /** Address without id: "2.3" for a heading, "2.3/p4", "2.3/t1" or "2.3/g1" below it. */
  path: string;
  styleId: string | null;
}

// ── content controls ───────────────────────────────────────────────────────

export function sdtTag(sdt: XmlElement): string | null {
  const pr = child(sdt, "w:sdtPr");
  const tag = pr ? child(pr, "w:tag") : null;
  return tag ? attr(tag, "w:val") : null;
}

export function isTocSdt(sdt: XmlElement): boolean {
  const pr = child(sdt, "w:sdtPr");
  const part = pr ? child(pr, "w:docPartObj") : null;
  const gallery = part ? child(part, "w:docPartGallery") : null;
  return !!gallery && /table of contents/i.test(attr(gallery, "w:val") ?? "");
}

/** Paragraphs and tables below a container, looking through nested content controls and custom XML. */
export function blockContent(container: XmlElement | null): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (el: XmlElement) => {
    for (const c of children(el)) {
      if (is(c, "w:p") || is(c, "w:tbl")) out.push(c);
      else if (is(c, "w:sdt")) {
        const content = child(c, "w:sdtContent");
        if (content) walk(content);
      } else if (is(c, "w:customXml") || is(c, "w:smartTag") || is(c, "w:ins") || is(c, "w:moveTo")) walk(c);
    }
  };
  if (container) walk(container);
  return out;
}

/** True when w15:appearance can be written: the root must bind w15 to the 2012 namespace and list it as ignorable. */
function canHideControl(root: XmlElement): boolean {
  return root.getAttribute("xmlns:w15") === WNS.w15 && /\bw15\b/.test(attr(root, "mc:Ignorable") ?? "");
}

/**
 * Build a content control that carries `id` around `content`. `extra` is appended to w:sdtPr
 * (already in schema order after w:id). The control is invisible in Word when the document allows it.
 */
export function buildSdt(doc: Document, xml: XmlDocument, id: string, content: XmlNode[], extra: XmlElement[] = []): XmlElement {
  const hidden = canHideControl(xml.documentElement!);
  return h(
    xml, "w:sdt", null,
    h(
      xml, "w:sdtPr", null,
      h(xml, "w:alias", { "w:val": id.slice(3) }),
      h(xml, "w:tag", { "w:val": id }),
      h(xml, "w:id", { "w:val": doc.nextSdtId() }),
      hidden ? h(xml, "w15:appearance", { "w15:val": "hidden" }) : null,
      extra,
    ),
    h(xml, "w:sdtContent", null, content),
  );
}

/** Replace a content control by its content (the id disappears, the content stays). */
export function unwrapSdt(sdt: XmlElement): void {
  const parent = sdt.parentNode;
  const content = child(sdt, "w:sdtContent");
  if (!parent) return;
  if (content) while (content.firstChild) parent.insertBefore(content.firstChild, sdt);
  parent.removeChild(sdt);
}

/** Every kt: id in the main document with the control that carries it. */
export function allIds(doc: Document): Map<string, XmlElement[]> {
  const out = new Map<string, XmlElement[]>();
  for (const sdt of descendants(doc.root(), "w:sdt")) {
    const tag = sdtTag(sdt);
    if (!tag?.startsWith("kt:")) continue;
    const list = out.get(tag);
    if (list) list.push(sdt);
    else out.set(tag, [sdt]);
  }
  return out;
}

/** Normalize a new id and make sure it is not taken. */
export function claimId(doc: Document, input: string): string {
  const id = normalizeId(input);
  if (allIds(doc).has(id)) throw new KontorError("duplicate_id", `id "${id}" is already used in this document`, "Pick another id or address the existing block.");
  return id;
}

// ── paragraph facts ────────────────────────────────────────────────────────

export function paragraphStyleId(p: XmlElement): string | null {
  const pPr = child(p, "w:pPr");
  const style = pPr ? child(pPr, "w:pStyle") : null;
  return style ? attr(style, "w:val") : null;
}

export function headingLevel(doc: Document, p: XmlElement): number {
  const pPr = child(p, "w:pPr");
  const lvl = pPr ? child(pPr, "w:outlineLvl") : null;
  if (lvl) {
    const v = Number(attr(lvl, "w:val"));
    if (v >= 0 && v <= 8) return v + 1;
  }
  return headingLevelOfStyle(doc, paragraphStyleId(p));
}

/** Visible text of a paragraph or table: deleted text and field codes are skipped, tabs and breaks kept. */
export function visibleText(el: XmlElement): string {
  let out = "";
  const walk = (node: XmlElement) => {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (!isElement(n)) continue;
      if (n.namespaceURI === WNS.w) {
        switch (n.localName) {
          case "t":
            out += n.textContent ?? "";
            continue;
          case "tab":
            if (node.localName === "r") out += "\t";
            continue;
          case "br":
          case "cr":
            out += "\n";
            continue;
          case "noBreakHyphen":
            out += "‑";
            continue;
          case "del":
          case "moveFrom":
          case "instrText":
          case "delText":
          case "delInstrText":
          case "pPr":
          case "rPr":
          case "tblPr":
          case "tcPr":
          case "trPr":
          case "tblGrid":
            continue;
          case "tc":
            if (out && !/[\t\n]$/.test(out)) out += "\t";
            break;
          case "tr":
            if (out && !out.endsWith("\n")) out += "\n";
            break;
          case "p":
            if (out && node.localName !== "tc" && !out.endsWith("\n")) out += "\n";
            else if (out && node.localName === "tc" && !/[\t\n]$/.test(out)) out += " ";
            break;
        }
      }
      walk(n);
    }
  };
  walk(el);
  return out;
}

export function blockText(block: Block): string {
  return block.content.map((c) => visibleText(c)).join("\n");
}

// ── enumeration ────────────────────────────────────────────────────────────

interface Raw {
  el: XmlElement;
  id: string | null;
  toc: boolean;
  content: XmlElement[];
}

function collect(container: XmlElement, out: Raw[]): void {
  for (const el of children(container)) {
    if (is(el, "w:p") || is(el, "w:tbl")) out.push({ el, id: null, toc: false, content: [el] });
    else if (is(el, "w:sdt")) {
      const tag = sdtTag(el);
      const toc = isTocSdt(el);
      const content = child(el, "w:sdtContent");
      if (tag?.startsWith("kt:") || toc) out.push({ el, id: tag?.startsWith("kt:") ? tag : null, toc, content: blockContent(content) });
      else if (content) collect(content, out);
    } else if (is(el, "w:customXml") || is(el, "w:smartTag")) collect(el, out);
  }
}

function toBlock(doc: Document, raw: Raw, index: number): Block {
  const first = raw.content[0];
  const single = raw.content.length === 1 ? first! : null;
  const kind: BlockKind = raw.toc ? "toc" : single ? (is(single, "w:tbl") ? "table" : "paragraph") : "group";
  const level = kind === "paragraph" ? headingLevel(doc, single!) : 0;
  return { index, el: raw.el, kind, id: raw.id, content: raw.content, level, outline: "", path: "", styleId: single && kind === "paragraph" ? paragraphStyleId(single) : null };
}

/** All top-level blocks in document order, with outline numbers and paths filled in. */
export function listBlocks(doc: Document): Block[] {
  const raws: Raw[] = [];
  collect(doc.body(), raws);
  const counters: number[] = [];
  let section = "";
  const count = { p: 0, t: 0, g: 0 };
  return raws.map((raw, i) => {
    const b = toBlock(doc, raw, i + 1);
    if (b.level > 0) {
      counters.length = b.level;
      for (let k = 0; k < b.level; k++) counters[k] ??= 0;
      counters[b.level - 1]!++;
      section = counters.join(".");
      count.p = count.t = count.g = 0;
      b.outline = section;
      b.path = section;
    } else {
      const letter = b.kind === "paragraph" ? "p" : b.kind === "table" ? "t" : "g";
      b.outline = section;
      b.path = `${section ? section + "/" : ""}${letter}${++count[letter]}`;
    }
    return b;
  });
}

// ── addressing ─────────────────────────────────────────────────────────────

export interface TargetInput {
  id?: string | undefined;
  index?: number | undefined;
  heading?: string | undefined;
  paragraph?: number | undefined;
  table?: number | undefined;
  path?: string | undefined;
}

export type Ref = string | TargetInput;

const PATH_RE = /^(?:(\d+(?:\.\d+)*)\/?)?(?:([ptgb])(\d+))?$/;

/** "kt:intro", "intro", "kt:body/p2" (inside a group) or a path such as "2.3/p4". */
function parseRef(ref: string): TargetInput {
  const sub = /^(.+)\/([pt])(\d+)$/.exec(ref);
  if (sub && !/^\d+(\.\d+)*$/.test(sub[1]!)) return sub[2] === "t" ? { id: sub[1]!, table: Number(sub[3]) } : { id: sub[1]!, paragraph: Number(sub[3]) };
  if (!ref.startsWith("kt:") && PATH_RE.test(ref) && /\d/.test(ref)) return { path: ref };
  return { id: ref };
}

const describeBlock = (b: Block): string => {
  const text = blockText(b).replace(/\s+/g, " ").trim();
  return `#${b.index} ${b.id ?? b.path}${text ? ` "${text.length > 40 ? text.slice(0, 40) + "…" : text}"` : ""}`;
};

function headingBlock(blocks: Block[], ref: string): Block {
  const headings = blocks.filter((b) => b.level > 0);
  if (/^\d+(\.\d+)*$/.test(ref)) {
    const found = headings.find((b) => b.outline === ref);
    if (found) return found;
  }
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const wanted = norm(ref);
  const texts = headings.map((b) => ({ b, text: norm(blockText(b)) }));
  let hits = texts.filter((t) => t.text === wanted);
  if (hits.length === 0) hits = texts.filter((t) => t.text.includes(wanted));
  if (hits.length === 1) return hits[0]!.b;
  const list = listSome(headings.map((b) => `${b.outline} "${blockText(b).trim()}"`), 25);
  if (hits.length === 0) throw new KontorError("block_not_found", `no heading matches "${ref}"; headings: ${list}`, "Use the exact heading text or its outline number.");
  throw new KontorError("ambiguous_target", `"${ref}" matches ${hits.length} headings: ${listSome(hits.map((t) => `${t.b.outline} "${blockText(t.b).trim()}"`))}`, "Use the outline number instead.");
}

/** Blocks directly below a heading: everything up to the next heading of any level. */
function directSection(blocks: Block[], heading: Block | null): Block[] {
  const out: Block[] = [];
  for (let i = heading ? heading.index : 0; i < blocks.length; i++) {
    if (blocks[i]!.level > 0) break;
    out.push(blocks[i]!);
  }
  return out;
}

/** Blocks of a whole section: up to the next heading of the same or a higher level. */
export function fullSection(blocks: Block[], heading: Block): Block[] {
  const out: Block[] = [];
  for (let i = heading.index; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.level > 0 && b.level <= heading.level) break;
    out.push(b);
  }
  return out;
}

function nth(list: Block[], n: number, what: string, where: string): Block {
  const b = list[n - 1];
  if (!b) throw new KontorError("block_not_found", `${where} has ${list.length} ${what}(s); ${what} ${n} does not exist`);
  return b;
}

function byId(doc: Document, blocks: Block[], input: string): Block {
  const id = normalizeId(input);
  const top = blocks.filter((b) => b.id === id);
  const all = allIds(doc).get(id) ?? [];
  if (all.length > 1) {
    throw new KontorError("ambiguous_target", `id "${id}" exists ${all.length} times (a tagged block was probably copied)`, "Address the block by index or path, or remove the duplicate.");
  }
  if (top.length === 1) return top[0]!;
  const sdt = all[0];
  if (!sdt) {
    throw new KontorError("block_not_found", `no block with id "${id}"; existing ids: ${listSome([...allIds(doc).keys()])}`, "Blocks without id are addressed by index, heading or path (see inspect).");
  }
  if (is(sdt.parentNode, "w:p")) throw new KontorError("unsupported", `id "${id}" belongs to an inline content control; only block-level controls are supported`);
  // Nested: inside a table cell or inside another tagged block.
  return toBlock(doc, { el: sdt, id, toc: isTocSdt(sdt), content: blockContent(child(sdt, "w:sdtContent")) }, 0);
}

/** Resolve a block reference. Strings are an id ("kt:intro", "intro") or a path ("2.3/p4"). */
export function resolveBlock(doc: Document, ref: Ref, blocks: Block[] = listBlocks(doc)): Block {
  let t: TargetInput = typeof ref === "string" ? parseRef(ref) : ref;
  // { id: "kt:body/p2" } is the same as the string form.
  if (t.id !== undefined && t.id.includes("/") && t.paragraph === undefined && t.table === undefined) t = { ...t, ...parseRef(t.id) };
  const given = (["id", "index", "heading", "path"] as const).filter((k) => t[k] !== undefined);
  if (given.length > 1) throw new KontorError("invalid_target", `give only one of id, index, heading or path (got ${given.join(" and ")})`);
  if (t.id !== undefined) {
    const block = byId(doc, blocks, t.id);
    if (t.paragraph === undefined && t.table === undefined) return block;
    // A paragraph or table inside a tagged group: { id: "kt:body", paragraph: 2 } or "kt:body/p2".
    const wantTable = t.table !== undefined;
    const n = (wantTable ? t.table : t.paragraph)!;
    const list = block.content.filter((c) => is(c, wantTable ? "w:tbl" : "w:p"));
    const el = list[n - 1];
    if (!el) throw new KontorError("block_not_found", `${block.id} has ${list.length} ${wantTable ? "table" : "paragraph"}(s); number ${n} does not exist`);
    const inner = toBlock(doc, { el, id: null, toc: false, content: [el] }, 0);
    inner.outline = block.outline;
    inner.path = `${block.id}/${wantTable ? "t" : "p"}${n}`;
    return inner;
  }
  if (t.index !== undefined) {
    const b = blocks[t.index < 0 ? blocks.length + t.index : t.index - 1];
    if (!b) throw new KontorError("block_not_found", `block ${t.index} does not exist; the document has ${blocks.length} block(s) (1-based index)`);
    return b;
  }
  if (t.path !== undefined) {
    const m = PATH_RE.exec(t.path.trim());
    if (!m || (!m[1] && !m[2])) throw new KontorError("invalid_target", `invalid path "${t.path}"`, 'Paths look like "2.3" (a heading), "2.3/p4", "2/t1" or "p2".');
    const heading = m[1] ? headingBlock(blocks, m[1]) : null;
    if (!m[2]) return heading!;
    const scope = directSection(blocks, heading);
    const kind = { p: "paragraph", t: "table", g: "group", b: "block" }[m[2] as "p" | "t" | "g" | "b"];
    const list = m[2] === "b" ? scope : scope.filter((b) => (m[2] === "g" ? b.kind === "group" || b.kind === "toc" : b.kind === kind));
    return nth(list, Number(m[3]), kind, heading ? `section ${heading.outline}` : "the part before the first heading");
  }
  if (t.heading !== undefined) {
    const heading = headingBlock(blocks, t.heading);
    if (t.paragraph !== undefined) return nth(directSection(blocks, heading).filter((b) => b.kind === "paragraph"), t.paragraph, "paragraph", `section ${heading.outline}`);
    if (t.table !== undefined) return nth(fullSection(blocks, heading).filter((b) => b.kind === "table"), t.table, "table", `section ${heading.outline}`);
    return heading;
  }
  if (t.table !== undefined) return nth(blocks.filter((b) => b.kind === "table"), t.table, "table", "the document");
  if (t.paragraph !== undefined) throw new KontorError("invalid_target", '"paragraph" needs "heading" (the n-th paragraph below that heading)', "Or address the block by index or path.");
  throw new KontorError("invalid_target", "no target given", `Address a block by id, index, heading or path. Blocks: ${listSome(blocks.slice(0, 12).map(describeBlock), 12)}`);
}

export function hasTarget(t: TargetInput): boolean {
  return t.id !== undefined || t.index !== undefined || t.heading !== undefined || t.path !== undefined || t.table !== undefined || t.paragraph !== undefined;
}

/** The single paragraph of a block; errors with a useful message for tables and groups. */
export function paragraphOf(block: Block, action: string): XmlElement {
  const paragraphs = block.content.filter((c) => is(c, "w:p"));
  if (block.kind === "table" || paragraphs.length === 0) throw new KontorError("wrong_block_type", `${action} needs a paragraph, but ${block.id ?? "block " + block.index} is a ${block.kind}`);
  return paragraphs[0]!;
}

export function tableOf(block: Block, action: string): XmlElement {
  const tbl = block.content.find((c) => is(c, "w:tbl"));
  if (!tbl) throw new KontorError("wrong_block_type", `${action} needs a table, but ${block.id ?? "block " + block.index} is a ${block.kind}`, "Address the table by id, by { table: n } or by a path like \"2/t1\".");
  return tbl;
}

// ── insertion points ───────────────────────────────────────────────────────

export interface PositionInput {
  after?: Ref | undefined;
  before?: Ref | undefined;
  endOf?: Ref | undefined;
}

export interface Insertion {
  parent: XmlElement;
  /** Insert before this node; null appends. */
  before: XmlNode | null;
}

/** Where new blocks go. Default: the end of the document (before the final section properties). */
export function resolveInsertion(doc: Document, pos: PositionInput): Insertion {
  const given = (["after", "before", "endOf"] as const).filter((k) => pos[k] !== undefined);
  if (given.length > 1) throw new KontorError("invalid_position", `give only one of after, before or endOf (got ${given.join(" and ")})`);
  doc.root(true);
  if (pos.after !== undefined) {
    const b = resolveBlock(doc, pos.after);
    return { parent: b.el.parentNode as XmlElement, before: b.el.nextSibling };
  }
  if (pos.before !== undefined) {
    const b = resolveBlock(doc, pos.before);
    return { parent: b.el.parentNode as XmlElement, before: b.el };
  }
  if (pos.endOf !== undefined) {
    const blocks = listBlocks(doc);
    const b = resolveBlock(doc, pos.endOf, blocks);
    if (b.level > 0 && b.index > 0) {
      const last = fullSection(blocks, b).at(-1) ?? b;
      return { parent: last.el.parentNode as XmlElement, before: last.el.nextSibling };
    }
    if (b.id && is(b.el, "w:sdt")) return { parent: child(b.el, "w:sdtContent")!, before: null };
    throw new KontorError("invalid_position", "endOf needs a heading (end of that section) or a tagged group", 'Use "after" for other blocks.');
  }
  const body = doc.body(true);
  const last = children(body).at(-1);
  return { parent: body, before: last && is(last, "w:sectPr") ? last : null };
}

export function insertAt(at: Insertion, nodes: XmlNode[]): void {
  for (const n of nodes) at.parent.insertBefore(n, at.before);
}

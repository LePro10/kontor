/**
 * Tables: a table style (rules, grid or plain), fixed column widths that add up to the text
 * width, a repeating header row, and cell edits that keep Word's structural rules intact
 * (every row covers the whole grid, every cell ends with a paragraph).
 */
import { KontorError, textWidthPt } from "@kontor/core";
import { attr, child, children, ensureChild, h, insertInOrder, is, replaceChoice, setAttrs, type XmlDocument, type XmlElement } from "@kontor/opc";
import { visibleText } from "./blocks.js";
import type { Document } from "./document.js";
import { ORDER } from "./order.js";
import { ensureStyle, findStyle, twips } from "./styles.js";
import { applyParaProps, buildParagraph, envFor, replaceParagraphText, toSpecs, specsText, colorAttrMap, type RunSpec, type TextEnv } from "./text.js";
import type { TextInput } from "./schema.js";

export type CellAlign = "left" | "center" | "right";

export interface CellInput {
  text: TextInput;
  align?: CellAlign | undefined;
  valign?: "top" | "center" | "bottom" | undefined;
  fill?: string | undefined;
  bold?: boolean | undefined;
}

export interface TableOptions {
  rows: (TextInput | CellInput)[][];
  /** First row is a header: styled by the table style and repeated on every page. Default true. */
  header?: boolean | undefined;
  /** Column widths: points, or fractions that sum to 1. Default: fitted to the content. */
  widths?: number[] | undefined;
  /** Column alignment; "auto" (default) right-aligns columns of numbers. */
  align?: (CellAlign | "auto")[] | undefined;
  /** "rules" (default), "grid", "plain", or the name of a table style in the document. */
  style?: string | undefined;
  /** Total width in points; default: the full text width. "content" keeps the natural width. */
  width?: number | "content" | undefined;
  /** The last row is a total: bold with a rule above it (table style, tblLook lastRow). */
  total?: boolean | undefined;
  /** Keep the last row on the page of the paragraph that follows (a source line). */
  keepLast?: boolean | undefined;
}

/** Tables up to this many rows are kept on one page (keep-with-next on every row but the last). */
const KEEP_TOGETHER_ROWS = 15;

const TABLE_STYLES: Record<string, string> = { rules: "KontorTable", grid: "KontorGrid", plain: "KontorPlain" };

const NUMERIC = /^[\s(+\-−–]*(?:[$€£¥]|CHF|EUR|USD|GBP)?\s*\d[\d.,'’   ]*\s*(?:%|[$€£¥]|CHF|EUR|USD|GBP|[a-zA-Zµ°]{1,3})?\)?\s*$/;

const cellOf = (c: TextInput | CellInput): CellInput => (typeof c === "string" || Array.isArray(c) ? { text: c } : (c as CellInput));

function tableStyleId(doc: Document, style: string | undefined): string {
  const name = TABLE_STYLES[style ?? "rules"] ?? style!;
  const id = ensureStyle(doc, name, "table");
  if (!id) throw new KontorError("unknown_style", `unknown table style "${style}"`, 'Use "rules", "grid", "plain" or the name of a table style that exists in the document.');
  return id;
}

/** Column widths in points that add up to `total`. */
function columnWidths(doc: Document, cells: RunSpec[][][], header: boolean, o: TableOptions, total: number): number[] {
  const cols = Math.max(...cells.map((r) => r.length));
  if (o.widths) {
    if (o.widths.length !== cols) throw new KontorError("invalid_args", `widths has ${o.widths.length} entries but the table has ${cols} columns`);
    const sum = o.widths.reduce((a, b) => a + b, 0);
    const fractions = sum <= 1.0001;
    const scale = fractions ? total / sum : sum > total ? total / sum : 1;
    return o.widths.map((w) => w * scale);
  }
  const tokens = doc.tokens();
  const size = tokens.para.TableText.size;
  const pad = 2 * tokens.table.padX + 2;
  const natural = Array.from({ length: cols }, (_, c) => {
    let max = 0;
    cells.forEach((row, r) => {
      const text = specsText(row[c] ?? []);
      for (const line of text.split("\n")) max = Math.max(max, textWidthPt(line, { family: tokens.fonts.body, bold: header && r === 0 && tokens.table.headerBold }, size));
    });
    return Math.max(28, max + pad);
  });
  const sum = natural.reduce((a, b) => a + b, 0);
  if (o.width === "content" && sum <= total) return natural;
  if (sum <= total) {
    // Spread the spare room in proportion, so text columns grow more than number columns.
    return natural.map((w) => w + ((total - sum) * w) / sum);
  }
  // Too wide: narrow columns keep their width, wide ones share what is left and wrap.
  const fair = total / cols;
  const fixed = natural.filter((w) => w <= fair).reduce((a, b) => a + b, 0);
  const flexible = natural.filter((w) => w > fair).reduce((a, b) => a + b, 0);
  return natural.map((w) => (w <= fair ? w : ((total - fixed) * w) / flexible));
}

function buildCell(env: TextEnv, specs: RunSpec[], cell: CellInput, width: number, align: CellAlign, flush?: "left" | "right" | "both", keepNext?: boolean): XmlElement {
  const { xml, doc } = env;
  const tcPr = h(xml, "w:tcPr", null, h(xml, "w:tcW", { "w:w": twips(width), "w:type": "dxa" }));
  // Ruled tables: the outer columns sit flush with the text margin, so the rules span exactly the
  // text width and the first word and the last figure line up with the body text.
  if (flush) {
    const side = (name: string) => h(xml, name, { "w:w": 0, "w:type": "dxa" });
    insertInOrder(tcPr, h(xml, "w:tcMar", null, flush !== "right" ? side("w:left") : null, flush !== "left" ? side("w:right") : null), ORDER.tcPr);
  }
  if (cell.fill) insertInOrder(tcPr, h(xml, "w:shd", { "w:val": "clear", "w:color": "auto", "w:fill": colorAttrMap(doc, cell.fill)["w:val"] }), ORDER.tcPr);
  if (cell.valign) insertInOrder(tcPr, h(xml, "w:vAlign", { "w:val": cell.valign }), ORDER.tcPr);
  const runs = cell.bold ? specs.map((s) => ({ ...s, props: { ...s.props, bold: true } })) : specs;
  const p = buildParagraph(env, runs, { style: "TableText", align: align === "left" ? undefined : align, keepNext: keepNext || undefined });
  return h(xml, "w:tc", null, tcPr, p);
}

export function buildTable(doc: Document, o: TableOptions, textWidth: number): XmlElement {
  if (o.rows.length === 0 || o.rows.every((r) => r.length === 0)) throw new KontorError("invalid_args", "a table needs at least one row with one cell");
  const env = envFor(doc);
  const { xml } = env;
  const header = o.header ?? true;
  const input = o.rows.map((r) => r.map(cellOf));
  const cols = Math.max(...input.map((r) => r.length));
  const specs = input.map((r) => Array.from({ length: cols }, (_, c) => (r[c] ? toSpecs(r[c]!.text) : [])));
  const total = typeof o.width === "number" ? Math.min(o.width, textWidth) : textWidth;
  const widths = columnWidths(doc, specs, header, o, total);

  const aligns: CellAlign[] = Array.from({ length: cols }, (_, c) => {
    const a = o.align?.[c] ?? "auto";
    if (a !== "auto") return a;
    const body = specs.slice(header ? 1 : 0).map((r) => specsText(r[c] ?? []).trim()).filter(Boolean);
    return body.length > 0 && body.every((t) => NUMERIC.test(t)) ? "right" : "left";
  });

  const styleId = tableStyleId(doc, o.style);
  const ruled = (o.style ?? "rules") === "rules";
  const flushOf = (c: number): "left" | "right" | "both" | undefined => (!ruled ? undefined : cols === 1 ? "both" : c === 0 ? "left" : c === cols - 1 ? "right" : undefined);
  const sum = widths.reduce((a, b) => a + twips(b), 0);
  const tbl = h(
    xml, "w:tbl", null,
    h(
      xml, "w:tblPr", null,
      h(xml, "w:tblStyle", { "w:val": styleId }),
      h(xml, "w:tblW", { "w:w": sum, "w:type": "dxa" }),
      h(xml, "w:tblLayout", { "w:type": "fixed" }),
      h(xml, "w:tblLook", { "w:val": ((header ? 0x0620 : 0x0600) | (o.total ? 0x0040 : 0)).toString(16).padStart(4, "0"), "w:firstRow": header ? "1" : "0", "w:lastRow": o.total ? "1" : "0", "w:firstColumn": "0", "w:lastColumn": "0", "w:noHBand": "1", "w:noVBand": "1" }),
    ),
    h(xml, "w:tblGrid", null, widths.map((w) => h(xml, "w:gridCol", { "w:w": twips(w) }))),
  );
  input.forEach((row, r) => {
    const trPr = h(xml, "w:trPr", null, h(xml, "w:cantSplit"), header && r === 0 ? h(xml, "w:tblHeader") : null);
    const cells = Array.from({ length: cols }, (_, c) => {
      const cell = row[c] ?? { text: "" };
      const keep = input.length <= KEEP_TOGETHER_ROWS && (r < input.length - 1 || !!o.keepLast);
      return buildCell(env, specs[r]![c]!, cell, widths[c]!, cell.align ?? aligns[c]!, flushOf(c), keep);
    });
    tbl.appendChild(h(xml, "w:tr", null, trPr, cells));
  });
  return tbl;
}

// ── grid access ────────────────────────────────────────────────────────────

interface GridCell {
  tc: XmlElement;
  /** 1-based first grid column. */
  col: number;
  span: number;
}

const propOf = (el: XmlElement, pr: string, name: string): XmlElement | null => {
  const p = child(el, pr);
  return p ? child(p, name) : null;
};

function gridCells(tr: XmlElement): GridCell[] {
  const out: GridCell[] = [];
  const before = propOf(tr, "w:trPr", "w:gridBefore");
  let col = 1 + (before ? Number(attr(before, "w:val")) || 0 : 0);
  const walk = (el: XmlElement) => {
    for (const c of children(el)) {
      if (is(c, "w:tc")) {
        const gs = propOf(c, "w:tcPr", "w:gridSpan");
        const span = gs ? Math.max(1, Number(attr(gs, "w:val")) || 1) : 1;
        out.push({ tc: c, col, span });
        col += span;
      } else if (is(c, "w:sdt")) {
        const content = child(c, "w:sdtContent");
        if (content) walk(content);
      } else if (is(c, "w:customXml") || is(c, "w:ins")) walk(c);
    }
  };
  walk(tr);
  return out;
}

export function tableRows(tbl: XmlElement): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (el: XmlElement) => {
    for (const c of children(el)) {
      if (is(c, "w:tr")) out.push(c);
      else if (is(c, "w:sdt")) {
        const content = child(c, "w:sdtContent");
        if (content) walk(content);
      } else if (is(c, "w:customXml") || is(c, "w:ins")) walk(c);
    }
  };
  walk(tbl);
  return out;
}

export function gridColumnCount(tbl: XmlElement): number {
  const grid = child(tbl, "w:tblGrid");
  const n = grid ? children(grid, "w:gridCol").length : 0;
  return n || Math.max(0, ...tableRows(tbl).map((tr) => gridCells(tr).reduce((a, c) => a + c.span, 0)));
}

function rowAt(tbl: XmlElement, row: number): XmlElement {
  const rows = tableRows(tbl);
  const tr = rows[row < 0 ? rows.length + row : row - 1];
  if (!tr) throw new KontorError("cell_not_found", `row ${row} does not exist; the table has ${rows.length} row(s) (1-based)`);
  return tr;
}

export function cellAt(tbl: XmlElement, row: number, col: number): GridCell {
  const cells = gridCells(rowAt(tbl, row));
  const hit = cells.find((c) => col >= c.col && col < c.col + c.span);
  if (!hit) throw new KontorError("cell_not_found", `column ${col} does not exist in row ${row}; the table has ${gridColumnCount(tbl)} column(s) (1-based)`);
  return hit;
}

function ensureTcPr(tc: XmlElement): XmlElement {
  let tcPr = child(tc, "w:tcPr");
  if (!tcPr) {
    tcPr = h(tc.ownerDocument!, "w:tcPr");
    tc.insertBefore(tcPr, tc.firstChild);
  }
  return tcPr;
}

const cellIsEmpty = (tc: XmlElement) => visibleText(tc).trim() === "" && !children(tc, "w:tbl").length;

export interface CellPatch {
  text?: TextInput | undefined;
  align?: CellAlign | undefined;
  valign?: "top" | "center" | "bottom" | undefined;
  fill?: string | null | undefined;
  bold?: boolean | undefined;
}

export function setCell(doc: Document, tbl: XmlElement, row: number, col: number, patch: CellPatch): void {
  const { tc } = cellAt(tbl, row, col);
  const xml = tc.ownerDocument!;
  const env = { ...envFor(doc), xml };
  if (patch.text !== undefined) {
    const paragraphs = children(tc, "w:p");
    let p = paragraphs[0];
    if (!p) {
      p = h(xml, "w:p");
      applyParaProps(doc, p, { style: "TableText" });
      tc.appendChild(p);
    }
    for (const c of children(tc)) if (c !== p && !is(c, "w:tcPr")) tc.removeChild(c);
    let specs = toSpecs(patch.text);
    if (patch.bold !== undefined) specs = specs.map((s) => ({ ...s, props: { ...s.props, bold: patch.bold } }));
    replaceParagraphText(env, p, specs);
  } else if (patch.bold !== undefined) {
    throw new KontorError("invalid_args", "bold needs text: pass the cell text together with bold");
  }
  if (patch.align !== undefined) for (const p of children(tc, "w:p")) applyParaProps(doc, p, { align: patch.align });
  const tcPr = ensureTcPr(tc);
  if (patch.valign !== undefined) replaceChoice(tcPr, ["w:vAlign"], h(xml, "w:vAlign", { "w:val": patch.valign }), ORDER.tcPr);
  if (patch.fill !== undefined) {
    replaceChoice(tcPr, ["w:shd"], patch.fill === null ? null : h(xml, "w:shd", { "w:val": "clear", "w:color": "auto", "w:fill": colorAttrMap(doc, patch.fill)["w:val"] }), ORDER.tcPr);
  }
}

/** Merge a rectangle of cells. Text of the absorbed cells moves into the first cell. */
export function mergeCells(doc: Document, tbl: XmlElement, row: number, col: number, rowSpan: number, colSpan: number): void {
  const rows = tableRows(tbl);
  if (row < 1 || row + rowSpan - 1 > rows.length) throw new KontorError("cell_not_found", `rows ${row}-${row + rowSpan - 1} are outside the table (${rows.length} rows)`);
  const xml = tbl.ownerDocument!;
  let anchor: XmlElement | null = null;
  for (let r = row; r < row + rowSpan; r++) {
    const cells = gridCells(rows[r - 1]!);
    const covered = cells.filter((c) => c.col < col + colSpan && c.col + c.span > col);
    const first = covered[0];
    const last = covered.at(-1);
    if (!first || first.col !== col || last!.col + last!.span !== col + colSpan) {
      throw new KontorError("invalid_merge", `the range row ${r}, columns ${col}-${col + colSpan - 1} cuts through an existing merged cell or leaves the table`, "Choose a range that starts and ends on cell borders.");
    }
    const keep = first.tc;
    anchor ??= keep;
    let width = 0;
    for (const c of covered) {
      const w = propOf(c.tc, "w:tcPr", "w:tcW");
      width += w ? Number(attr(w, "w:w")) || 0 : 0;
      if (c.tc === keep) continue;
      if (!cellIsEmpty(c.tc)) for (const n of children(c.tc)) if (!is(n, "w:tcPr")) anchor.appendChild(n);
      c.tc.parentNode!.removeChild(c.tc);
    }
    const tcPr = ensureTcPr(keep);
    if (width) setAttrs(ensureChild(tcPr, "w:tcW", ORDER.tcPr), { "w:w": width, "w:type": "dxa" });
    replaceChoice(tcPr, ["w:gridSpan"], colSpan > 1 ? h(xml, "w:gridSpan", { "w:val": colSpan }) : null, ORDER.tcPr);
    if (rowSpan > 1) {
      replaceChoice(tcPr, ["w:vMerge"], h(xml, "w:vMerge", r === row ? { "w:val": "restart" } : null), ORDER.tcPr);
      if (r > row) {
        if (!cellIsEmpty(keep)) for (const n of children(keep)) if (!is(n, "w:tcPr")) anchor.appendChild(n);
        for (const n of children(keep)) if (!is(n, "w:tcPr")) keep.removeChild(n);
      }
    }
    // A cell must end with a paragraph, also a continuation cell.
    if (!children(keep).some((n) => is(n, "w:p"))) {
      const p = h(xml, "w:p");
      applyParaProps(doc, p, { style: "TableText" });
      keep.appendChild(p);
    }
  }
  // Drop empty paragraphs that the moves left in the anchor cell, but keep at least one.
  if (anchor) {
    const paragraphs = children(anchor, "w:p");
    const filled = paragraphs.filter((p) => visibleText(p).trim() !== "");
    if (filled.length > 0) for (const p of paragraphs) if (!filled.includes(p)) anchor.removeChild(p);
    const last = children(anchor).at(-1);
    if (!last || !is(last, "w:p")) anchor.appendChild(h(xml, "w:p"));
  }
}

/** Add a row; cell properties and paragraph formatting are copied from the row it is modelled on. */
export function addRow(doc: Document, tbl: XmlElement, cells: (TextInput | CellInput)[], position?: number): number {
  const rows = tableRows(tbl);
  const xml = tbl.ownerDocument as XmlDocument;
  const env = { ...envFor(doc), xml };
  const at = position === undefined ? rows.length + 1 : position < 0 ? rows.length + position + 2 : position;
  if (at < 1 || at > rows.length + 1) throw new KontorError("cell_not_found", `position ${position} is outside the table (${rows.length} rows; use 1..${rows.length + 1})`);
  // Model: the row above, unless that is the header row and a body row exists below.
  const above = rows[at - 2];
  const isHeader = (tr: XmlElement | undefined) => !!tr && !!propOf(tr, "w:trPr", "w:tblHeader");
  const model = above && !(isHeader(above) && rows[at - 1]) ? above : (rows[at - 1] ?? above);
  if (!model) throw new KontorError("unsupported", "cannot add a row to a table without rows");
  const modelCells = gridCells(model);
  if (cells.length > modelCells.length) throw new KontorError("invalid_args", `the row has ${cells.length} cells but the table has ${modelCells.length} columns`);
  const tr = h(xml, "w:tr");
  const trPr = child(model, "w:trPr");
  if (trPr) {
    const copy = trPr.cloneNode(true) as XmlElement;
    for (const name of ["w:tblHeader", "w:ins", "w:del", "w:trPrChange"]) {
      const el = child(copy, name);
      if (el) copy.removeChild(el);
    }
    if (copy.firstChild) tr.appendChild(copy);
  }
  modelCells.forEach((m, i) => {
    const input = cellOf(cells[i] ?? "");
    const tc = h(xml, "w:tc");
    const tcPr = child(m.tc, "w:tcPr")?.cloneNode(true) as XmlElement | undefined;
    if (tcPr) {
      for (const name of ["w:vMerge", "w:cellIns", "w:cellDel", "w:tcPrChange"]) {
        const el = child(tcPr, name);
        if (el) tcPr.removeChild(el);
      }
      tc.appendChild(tcPr);
    }
    const p = h(xml, "w:p");
    const modelP = child(m.tc, "w:p");
    const pPr = modelP ? child(modelP, "w:pPr") : null;
    if (pPr) p.appendChild(pPr.cloneNode(true));
    else if (findStyle(doc, "TableText", "paragraph")) applyParaProps(doc, p, { style: "TableText" });
    if (input.align) applyParaProps(doc, p, { align: input.align });
    let specs = toSpecs(input.text);
    if (input.bold) specs = specs.map((s) => ({ ...s, props: { ...s.props, bold: true } }));
    replaceParagraphText(env, p, specs, false);
    tc.appendChild(p);
    if (input.fill) insertInOrder(ensureTcPr(tc), h(xml, "w:shd", { "w:val": "clear", "w:color": "auto", "w:fill": colorAttrMap(doc, input.fill)["w:val"] }), ORDER.tcPr);
    tr.appendChild(tc);
  });
  const ref = rows[at - 1] ?? null;
  if (ref) ref.parentNode!.insertBefore(tr, ref);
  else rows.at(-1)!.parentNode!.insertBefore(tr, rows.at(-1)!.nextSibling);
  return at;
}

export function removeRow(tbl: XmlElement, row: number): void {
  const rows = tableRows(tbl);
  if (rows.length <= 1) throw new KontorError("unsupported", "the last row of a table cannot be removed", "Remove the table with block.remove instead.");
  const tr = rowAt(tbl, row);
  const index = rows.indexOf(tr);
  const next = rows[index + 1];
  // A vertical merge that starts in this row continues from the next one.
  if (next) {
    const nextCells = gridCells(next);
    for (const c of gridCells(tr)) {
      const vm = propOf(c.tc, "w:tcPr", "w:vMerge");
      if (!vm || attr(vm, "w:val") !== "restart") continue;
      const below = nextCells.find((n) => n.col === c.col);
      const belowMerge = below ? propOf(below.tc, "w:tcPr", "w:vMerge") : null;
      if (below && belowMerge && attr(belowMerge, "w:val") !== "restart") {
        setAttrs(belowMerge, { "w:val": "restart" });
        for (const n of children(below.tc)) if (!is(n, "w:tcPr")) below.tc.removeChild(n);
        for (const n of children(c.tc)) if (!is(n, "w:tcPr")) below.tc.appendChild(n);
      }
    }
  }
  tr.parentNode!.removeChild(tr);
}

export interface TableView {
  rows: string[][];
  header: boolean;
  columns: number;
}

export function readTable(tbl: XmlElement): TableView {
  const rows = tableRows(tbl);
  return {
    rows: rows.map((tr) => gridCells(tr).map((c) => visibleText(c.tc).trim())),
    header: rows.length > 0 && !!propOf(rows[0]!, "w:trPr", "w:tblHeader"),
    columns: gridColumnCount(tbl),
  };
}

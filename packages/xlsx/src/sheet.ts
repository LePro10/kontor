/**
 * One worksheet part. Rows and cells are found through a lazy index and inserted in order;
 * nothing else in the sheet is touched. Values are written the way Excel writes them
 * (shared strings, `t` attributes, `<f>` for formulas, cached `<v>` added on save).
 */
import { KontorError } from "@kontor/core";
import { NS, textOf, type XmlDocument, type XmlElement } from "@kontor/opc";
import { cellName, colIndex, parseCell, rectName, type Rect } from "./addr.js";
import { translateFormula } from "./formula.js";
import { WORKSHEET_ORDER, ensureKid, insertOrdered, kid, kids, mk, num } from "./sml.js";
import { decodeSpreadsheetText, encodeSpreadsheetText, richText } from "./sst.js";
import type { Workbook } from "./workbook.js";

export type CellKind = "empty" | "number" | "string" | "bool" | "error";

export interface CellData {
  kind: CellKind;
  value: number | string | boolean | null;
  /** Formula text without "=" (shared formulas are expanded). */
  formula?: string;
  /** Array formula range when the cell holds one. */
  arrayRef?: string;
  style: number;
}

export type WriteValue =
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "bool"; value: boolean }
  | { kind: "error"; value: string }
  | { kind: "formula"; text: string; array?: string | undefined }
  | { kind: "empty" };

interface RowIndex {
  rows: Map<number, XmlElement>;
  sorted: number[] | null;
}

const ROW_RE = /^\d+$/;

export class Sheet {
  private index: RowIndex | null = null;

  constructor(
    readonly book: Workbook,
    readonly part: string,
    public name: string,
  ) {}

  get doc(): XmlDocument {
    return this.book.package.getXml(this.part);
  }

  get root(): XmlElement {
    return this.doc.documentElement!;
  }

  /** Root for editing (marks the part as modified). */
  edit(): XmlElement {
    return this.book.package.editXml(this.part).documentElement!;
  }

  get isDirty(): boolean {
    return this.book.package.isDirty(this.part);
  }

  /** Get or create a direct child of <worksheet> at its schema position. */
  section(local: (typeof WORKSHEET_ORDER)[number], create = false): XmlElement | null {
    const existing = kid(this.root, local);
    if (existing || !create) return existing;
    return ensureKid(this.edit(), local, WORKSHEET_ORDER);
  }

  sheetData(): XmlElement {
    return this.section("sheetData") ?? this.section("sheetData", true)!;
  }

  invalidate(): void {
    this.index = null;
    this.sharedMasters = null;
  }

  private rowIndex(): RowIndex {
    if (this.index) return this.index;
    const rows = new Map<number, XmlElement>();
    let implied = 0;
    for (const row of kids(this.sheetData(), "row")) {
      const r = row.getAttribute("r");
      // Rows without r follow the previous one (allowed by the schema, rare in practice).
      const n = r && ROW_RE.test(r) ? Number(r) : implied + 1;
      if (!r) row.setAttribute("r", String(n));
      implied = n;
      rows.set(n - 1, row);
    }
    this.index = { rows, sorted: null };
    return this.index;
  }

  /** 0-based row numbers that have a <row> element, ascending. */
  rowNumbers(): number[] {
    const idx = this.rowIndex();
    idx.sorted ??= [...idx.rows.keys()].sort((a, b) => a - b);
    return idx.sorted;
  }

  row(r: number, create: boolean): XmlElement | null {
    const idx = this.rowIndex();
    const hit = idx.rows.get(r);
    if (hit || !create) return hit ?? null;
    this.edit();
    const data = this.sheetData();
    const el = mk(this.doc, "row", { r: r + 1 });
    const after = this.rowNumbers().find((n) => n > r);
    data.insertBefore(el, after !== undefined ? idx.rows.get(after)! : null);
    idx.rows.set(r, el);
    idx.sorted = null;
    return el;
  }

  /** Cells of a row with their 0-based column (cells without r get one). */
  rowCells(row: XmlElement): { col: number; el: XmlElement }[] {
    const out: { col: number; el: XmlElement }[] = [];
    let implied = -1;
    for (const c of kids(row, "c")) {
      const ref = c.getAttribute("r");
      let col: number;
      if (ref) {
        const m = /^\$?([A-Za-z]+)/.exec(ref);
        col = m ? colIndex(m[1]!) : implied + 1;
      } else {
        col = implied + 1;
        c.setAttribute("r", cellName(Number(row.getAttribute("r")) - 1, col));
      }
      implied = col;
      out.push({ col, el: c });
    }
    return out;
  }

  cell(r: number, c: number, create: boolean): XmlElement | null {
    const row = this.row(r, create);
    if (!row) return null;
    const cells = this.rowCells(row);
    for (const x of cells) if (x.col === c) return x.el;
    if (!create) return null;
    this.edit();
    const el = mk(this.doc, "c", { r: cellName(r, c) });
    const style = this.defaultStyle(r, c, row);
    if (style) el.setAttribute("s", String(style));
    const next = cells.find((x) => x.col > c);
    row.insertBefore(el, next ? next.el : kid(row, "extLst"));
    return el;
  }

  /** Style a new cell inherits: row style (customFormat) first, then column style. */
  private defaultStyle(r: number, c: number, row: XmlElement): number {
    if (row.getAttribute("customFormat") === "1" && row.getAttribute("s")) return Number(row.getAttribute("s"));
    const cols = this.section("cols");
    if (cols) {
      for (const col of kids(cols, "col")) {
        const min = Number(col.getAttribute("min")) - 1;
        const max = Number(col.getAttribute("max")) - 1;
        if (c >= min && c <= max && col.getAttribute("style")) return Number(col.getAttribute("style"));
      }
    }
    void r;
    return 0;
  }

  /** Every cell element with its position, in sheet order. */
  *cells(): Generator<{ row: number; col: number; el: XmlElement }> {
    const idx = this.rowIndex();
    for (const r of this.rowNumbers()) {
      const row = idx.rows.get(r)!;
      for (const { col, el } of this.rowCells(row)) yield { row: r, col, el };
    }
  }

  // ── reading ──────────────────────────────────────────────────────────────

  read(r: number, c: number): CellData {
    const el = this.cell(r, c, false);
    return el ? this.readEl(el, r, c) : { kind: "empty", value: null, style: 0 };
  }

  readEl(el: XmlElement, r: number, c: number): CellData {
    const style = Number(el.getAttribute("s") ?? 0);
    const t = el.getAttribute("t") ?? "n";
    const f = kid(el, "f");
    const v = kid(el, "v");
    const out: CellData = { kind: "empty", value: null, style };
    if (f) {
      const formula = this.formulaOf(el, r, c);
      if (formula !== null) out.formula = formula;
      if (f.getAttribute("t") === "array" && f.getAttribute("ref")) out.arrayRef = f.getAttribute("ref")!;
    }
    if (t === "inlineStr") {
      const is = kid(el, "is");
      return { ...out, kind: "string", value: is ? richText(is) : "" };
    }
    if (!v) return out;
    const text = textOf(v);
    switch (t) {
      case "s":
        return { ...out, kind: "string", value: this.book.strings.get(Number(text)) };
      case "str":
        return { ...out, kind: "string", value: decodeSpreadsheetText(text) };
      case "b":
        return { ...out, kind: "bool", value: text === "1" || text.toLowerCase() === "true" };
      case "e":
        return { ...out, kind: "error", value: text };
      case "d":
        return { ...out, kind: "string", value: text };
      default: {
        const n = Number(text);
        return Number.isFinite(n) && text.trim() !== "" ? { ...out, kind: "number", value: n } : out;
      }
    }
  }

  /** Formula text of a cell; shared formulas are translated from their master cell. */
  formulaOf(el: XmlElement, r: number, c: number): string | null {
    const f = kid(el, "f");
    if (!f) return null;
    const text = textOf(f);
    if (f.getAttribute("t") !== "shared" || text) return text || null;
    const master = this.sharedMaster(f.getAttribute("si") ?? "");
    if (!master) return null;
    return translateFormula(master.text, r - master.row, c - master.col);
  }

  private sharedMasters: Map<string, { row: number; col: number; text: string }> | null = null;

  private sharedMaster(si: string): { row: number; col: number; text: string } | null {
    if (!this.sharedMasters) {
      this.sharedMasters = new Map();
      for (const { row, col, el } of this.cells()) {
        const f = kid(el, "f");
        if (f && f.getAttribute("t") === "shared" && f.getAttribute("ref") && textOf(f)) this.sharedMasters.set(f.getAttribute("si") ?? "", { row, col, text: textOf(f) });
      }
    }
    return this.sharedMasters.get(si) ?? null;
  }

  /** Turn shared formulas into plain ones (before cells of a group are overwritten or moved). */
  unshare(si?: string): number {
    let count = 0;
    const targets: { row: number; col: number; el: XmlElement; f: XmlElement }[] = [];
    for (const x of this.cells()) {
      const f = kid(x.el, "f");
      if (f && f.getAttribute("t") === "shared" && (si === undefined || f.getAttribute("si") === si)) targets.push({ ...x, f });
    }
    if (!targets.length) return 0;
    this.edit();
    // Read all texts first: the master stays readable while the dependents are rewritten.
    const texts = targets.map((t) => this.formulaOf(t.el, t.row, t.col));
    targets.forEach((t, i) => {
      const text = texts[i];
      for (const a of ["t", "si", "ref"]) t.f.removeAttribute(a);
      while (t.f.firstChild) t.f.removeChild(t.f.firstChild);
      if (text) t.f.appendChild(this.doc.createTextNode(text));
      else t.el.removeChild(t.f);
      count++;
    });
    this.sharedMasters = null;
    return count;
  }

  // ── writing ──────────────────────────────────────────────────────────────

  write(r: number, c: number, value: WriteValue): XmlElement | null {
    const existing = this.cell(r, c, false);
    if (existing) {
      const f = kid(existing, "f");
      if (f && f.getAttribute("t") === "shared") this.unshare(f.getAttribute("si") ?? "");
      if (f && f.getAttribute("t") === "array" && f.getAttribute("ref") && f.getAttribute("ref") !== cellName(r, c) && value.kind !== "formula") {
        throw new KontorError("array_formula", `${cellName(r, c)} on ${this.name} is the anchor of the array formula ${f.getAttribute("ref")}`, "Clear the whole array range first.");
      }
    }
    const el = existing ?? (value.kind === "empty" ? null : this.cell(r, c, true));
    if (!el) return null;
    this.edit();
    for (const local of ["f", "v", "is"]) {
      const old = kid(el, local);
      if (old) el.removeChild(old);
    }
    el.removeAttribute("t");
    const doc = this.doc;
    const before = kid(el, "extLst");
    const add = (node: XmlElement) => el.insertBefore(node, before);
    switch (value.kind) {
      case "number":
        add(mk(doc, "v", null, num(value.value)));
        break;
      case "string": {
        el.setAttribute("t", "s");
        add(mk(doc, "v", null, String(this.book.strings.add(value.value))));
        break;
      }
      case "bool":
        el.setAttribute("t", "b");
        add(mk(doc, "v", null, value.value ? "1" : "0"));
        break;
      case "error":
        el.setAttribute("t", "e");
        add(mk(doc, "v", null, value.value));
        break;
      case "formula": {
        const f = mk(doc, "f", value.array ? { t: "array", ref: value.array } : null, value.text);
        add(f);
        this.book.formulasChanged = true;
        break;
      }
      case "empty":
        break;
    }
    this.book.valuesChanged = true;
    return el;
  }

  /** Write a string as an inline string (used for very long, unique text). */
  writeInline(r: number, c: number, text: string): void {
    const el = this.cell(r, c, true)!;
    this.edit();
    for (const local of ["f", "v", "is"]) {
      const old = kid(el, local);
      if (old) el.removeChild(old);
    }
    el.setAttribute("t", "inlineStr");
    const t = mk(this.doc, "t", null, encodeSpreadsheetText(text));
    t.setAttributeNS(NS.xml, "xml:space", "preserve");
    el.appendChild(mk(this.doc, "is", null, t));
    this.book.valuesChanged = true;
  }

  setStyle(r: number, c: number, style: number): void {
    const el = this.cell(r, c, true)!;
    this.edit();
    if (style === 0) el.removeAttribute("s");
    else el.setAttribute("s", String(style));
  }

  styleAt(r: number, c: number): number {
    const el = this.cell(r, c, false);
    if (el) return Number(el.getAttribute("s") ?? 0);
    const row = this.row(r, false);
    return row ? this.defaultStyle(r, c, row) : this.defaultStyle(r, c, mk(this.doc, "row"));
  }

  // ── extent ───────────────────────────────────────────────────────────────

  /** Bounding box of cells that carry a value or formula (null when the sheet is empty). */
  usedRect(includeStyled = false): Rect | null {
    let r1 = Infinity;
    let c1 = Infinity;
    let r2 = -1;
    let c2 = -1;
    for (const { row, col, el } of this.cells()) {
      if (!includeStyled && !kid(el, "v") && !kid(el, "f") && !kid(el, "is")) continue;
      r1 = Math.min(r1, row);
      c1 = Math.min(c1, col);
      r2 = Math.max(r2, row);
      c2 = Math.max(c2, col);
    }
    return r2 < 0 ? null : { r1, c1, r2, c2 };
  }

  updateDimension(): void {
    const rect = this.usedRect(true);
    const ref = rect ? rectName(rect) : "A1";
    const dim = this.section("dimension");
    if (dim?.getAttribute("ref") === ref) return;
    const el = dim ?? this.section("dimension", true)!;
    this.edit();
    el.setAttribute("ref", ref);
  }

  // ── columns, rows, views ─────────────────────────────────────────────────

  /** Set attributes on columns c1..c2 (0-based), splitting existing <col> ranges as needed. */
  setColumns(c1: number, c2: number, attrs: Record<string, string | null>): void {
    const root = this.edit();
    const cols = this.section("cols") ?? insertOrdered(root, mk(this.doc, "cols"), WORKSHEET_ORDER);
    const lo = c1 + 1;
    const hi = c2 + 1;
    const entries = kids(cols, "col");
    for (const col of entries) {
      const min = Number(col.getAttribute("min"));
      const max = Number(col.getAttribute("max"));
      if (max < lo || min > hi) continue;
      // Split off the parts outside [lo, hi].
      if (min < lo) {
        const left = col.cloneNode(true) as XmlElement;
        left.setAttribute("max", String(lo - 1));
        cols.insertBefore(left, col);
        col.setAttribute("min", String(lo));
      }
      if (max > hi) {
        const right = col.cloneNode(true) as XmlElement;
        right.setAttribute("min", String(hi + 1));
        cols.insertBefore(right, col.nextSibling);
        col.setAttribute("max", String(hi));
      }
    }
    // Fill gaps with new <col> elements, then apply the attributes to every entry in range.
    let cursor = lo;
    const inRange = () => kids(cols, "col").filter((c) => Number(c.getAttribute("max")) >= lo && Number(c.getAttribute("min")) <= hi);
    for (const col of inRange().sort((a, b) => Number(a.getAttribute("min")) - Number(b.getAttribute("min")))) {
      const min = Number(col.getAttribute("min"));
      if (min > cursor) cols.insertBefore(mk(this.doc, "col", { min: cursor, max: min - 1, width: this.defaultWidth() }), col);
      cursor = Number(col.getAttribute("max")) + 1;
    }
    if (cursor <= hi) {
      const after = kids(cols, "col").find((c) => Number(c.getAttribute("min")) > hi) ?? null;
      cols.insertBefore(mk(this.doc, "col", { min: cursor, max: hi, width: this.defaultWidth() }), after);
    }
    for (const col of inRange()) for (const [k, v] of Object.entries(attrs)) v === null ? col.removeAttribute(k) : col.setAttribute(k, v);
  }

  /** Column width in characters (Excel's unit) for a 0-based column. */
  columnWidth(c: number): number {
    const cols = this.section("cols");
    if (cols) {
      for (const col of kids(cols, "col")) {
        if (c + 1 >= Number(col.getAttribute("min")) && c + 1 <= Number(col.getAttribute("max")) && col.getAttribute("width")) return Number(col.getAttribute("width"));
      }
    }
    return Number(this.defaultWidth());
  }

  private defaultWidth(): string {
    const pr = this.section("sheetFormatPr");
    const w = pr?.getAttribute("defaultColWidth");
    if (w) return w;
    const base = pr?.getAttribute("baseColWidth");
    return base ? String(Number(base) + 0.7109375) : "8.7109375";
  }

  sheetView(): XmlElement {
    const views = this.section("sheetViews") ?? this.section("sheetViews", true)!;
    let view = kid(views, "sheetView");
    if (!view) {
      this.edit();
      view = views.appendChild(mk(this.doc, "sheetView", { workbookViewId: 0 })) as XmlElement;
    }
    return view;
  }

  /** Text of an a1-style cell for messages. */
  static ref(r: number, c: number): string {
    return cellName(r, c);
  }
}

/** Parse "B7" for a sheet-level API that only takes single cells. */
export function cellArg(text: string): { row: number; col: number } {
  const c = parseCell(text);
  if (!c) throw new KontorError("invalid_ref", `"${text}" is not a cell reference`, 'Use A1 notation, e.g. "B7".');
  return c;
}

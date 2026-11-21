/**
 * Layout operations: merge, row heights, column widths (incl. autofit from font metrics) and
 * inserting/deleting rows and columns with references moved along.
 *
 * What moves on insert/delete: cells, row/column formats, formulas on every sheet that point
 * at the changed sheet, defined names (print areas too), merged ranges, conditional formats,
 * data validations, hyperlinks, the auto filter, tables, comments, drawing anchors and chart
 * series. Limits: structured references are not rewritten (tables keep their names, so they
 * stay valid); inserting or deleting columns inside a table is refused; formulas in other
 * workbooks (external links) are not touched.
 */
import { KontorError, textWidthPt } from "@kontor/core";
import { textOf, type XmlElement } from "@kontor/opc";
import { z } from "zod";
import { MAX_COLS, MAX_ROWS, cellName, colArg, colName, colSpans, parseSqref, rectName, rowSpans, type Rect } from "./addr.js";
import { Evaluator, computeCell } from "./calc.js";
import { shiftFormula, shiftSpan } from "./formula.js";
import { formatValue } from "./numfmt.js";
import { op } from "./opdef.js";
import { RangeArg, SheetArg } from "./schema.js";
import type { Sheet } from "./sheet.js";
import { WORKSHEET_ORDER, XM, ensureKid, kid, kids, mk } from "./sml.js";
import type { Workbook } from "./workbook.js";

export type ShiftHook = (book: Workbook, sheet: Sheet, axis: "row" | "col", at: number, count: number) => void;
/** Feature modules (tables, comments, drawings) register how their anchors move. */
export const shiftHooks: ShiftHook[] = [];
/** Checks before rows/columns change (e.g. tables refuse to be split). */
export const shiftGuards: ShiftHook[] = [];

/** Shift a rectangle; null when it was deleted entirely. */
export function shiftRect(r: Rect, axis: "row" | "col", at: number, count: number): Rect | null {
  if (axis === "row") {
    if (r.r1 === 0 && r.r2 === MAX_ROWS - 1) return r;
    const s = shiftSpan(r.r1, r.r2, at, count, MAX_ROWS);
    return s ? { ...r, r1: s[0], r2: s[1] } : null;
  }
  if (r.c1 === 0 && r.c2 === MAX_COLS - 1) return r;
  const s = shiftSpan(r.c1, r.c2, at, count, MAX_COLS);
  return s ? { ...r, c1: s[0], c2: s[1] } : null;
}

/** Shift a space-separated sqref; returns null when nothing is left. */
export function shiftSqref(sqref: string, axis: "row" | "col", at: number, count: number): string | null {
  const out = parseSqref(sqref)
    .map((r) => shiftRect(r, axis, at, count))
    .filter((r): r is Rect => r !== null)
    .map((r) => rectName(r));
  return out.length ? out.join(" ") : null;
}

function moveCells(sheet: Sheet, axis: "row" | "col", at: number, count: number): void {
  const data = sheet.sheetData();
  sheet.edit();
  for (const row of kids(data, "row")) {
    const r = Number(row.getAttribute("r")) - 1;
    if (axis === "row") {
      if (count < 0 && r >= at && r < at - count) {
        data.removeChild(row);
        continue;
      }
      if (r >= at) {
        const nr = r + count;
        if (nr >= MAX_ROWS) {
          data.removeChild(row);
          continue;
        }
        row.setAttribute("r", String(nr + 1));
        for (const { col, el } of sheet.rowCells(row)) el.setAttribute("r", cellName(nr, col));
      }
    } else {
      for (const { col, el } of sheet.rowCells(row)) {
        if (count < 0 && col >= at && col < at - count) {
          row.removeChild(el);
          continue;
        }
        if (col >= at) {
          const nc = col + count;
          if (nc >= MAX_COLS) row.removeChild(el);
          else el.setAttribute("r", cellName(r, nc));
        }
      }
      row.removeAttribute("spans");
    }
  }
  if (axis === "col") {
    const cols = sheet.section("cols");
    if (cols) {
      for (const col of kids(cols, "col")) {
        const s = shiftSpan(Number(col.getAttribute("min")) - 1, Number(col.getAttribute("max")) - 1, at, count, MAX_COLS);
        if (!s) cols.removeChild(col);
        else {
          col.setAttribute("min", String(s[0] + 1));
          col.setAttribute("max", String(s[1] + 1));
        }
      }
      if (!kids(cols, "col").length) cols.parentNode!.removeChild(cols);
    }
  }
  sheet.invalidate();
}

function shiftSheetRanges(sheet: Sheet, axis: "row" | "col", at: number, count: number): void {
  const root = sheet.root;
  const sq = (el: XmlElement, attr: string) => {
    const v = el.getAttribute(attr);
    if (v === null) return true;
    const next = shiftSqref(v, axis, at, count);
    if (next === null) return false;
    if (next !== v) el.setAttribute(attr, next);
    return true;
  };
  const merges = kid(root, "mergeCells");
  if (merges) {
    for (const m of kids(merges, "mergeCell")) if (!sq(m, "ref")) merges.removeChild(m);
    if (!kids(merges, "mergeCell").length) root.removeChild(merges);
    else merges.setAttribute("count", String(kids(merges, "mergeCell").length));
  }
  for (const cf of kids(root, "conditionalFormatting")) if (!sq(cf, "sqref")) root.removeChild(cf);
  const dvs = kid(root, "dataValidations");
  if (dvs) {
    for (const dv of kids(dvs, "dataValidation")) if (!sq(dv, "sqref")) dvs.removeChild(dv);
    if (!kids(dvs, "dataValidation").length) root.removeChild(dvs);
    else dvs.setAttribute("count", String(kids(dvs, "dataValidation").length));
  }
  const links = kid(root, "hyperlinks");
  if (links) for (const l of kids(links, "hyperlink")) if (!sq(l, "ref")) links.removeChild(l);
  const af = kid(root, "autoFilter");
  if (af && !sq(af, "ref")) root.removeChild(af);
  // x14 extension copies (data bars, x14 validations) keep their ranges in xm:sqref.
  for (const el of Array.from(root.getElementsByTagNameNS(XM, "sqref"))) {
    const next = shiftSqref(textOf(el as XmlElement), axis, at, count);
    if (next !== null) (el as XmlElement).textContent = next;
  }
}

/** Insert (count > 0) or delete (count < 0) rows or columns at 0-based `at`. */
export function insertDelete(book: Workbook, sheet: Sheet, axis: "row" | "col", at: number, count: number): void {
  for (const g of shiftGuards) g(book, sheet, axis, at, count);
  const name = sheet.name;
  // Shared formulas become plain ones first, so every cell carries its own references.
  for (const info of book.sheets()) {
    try {
      book.sheet(info.index).unshare();
    } catch {
      /* chart sheets */
    }
  }
  moveCells(sheet, axis, at, count);
  book.rewriteFormulas((f, fs) => shiftFormula(f, { sheet: name, formulaSheet: fs, axis, at, count }));
  shiftSheetRanges(sheet, axis, at, count);
  for (const h of shiftHooks) h(book, sheet, axis, at, count);
  book.valuesChanged = true;
  book.formulasChanged = true;
}

// ── merge ───────────────────────────────────────────────────────────────────

export function mergedRects(sheet: Sheet): Rect[] {
  const m = kid(sheet.root, "mergeCells");
  return m ? kids(m, "mergeCell").flatMap((x) => parseSqref(x.getAttribute("ref") ?? "")) : [];
}

function merge(sheet: Sheet, rect: Rect, warn: (m: string) => void): void {
  if (rect.r1 === rect.r2 && rect.c1 === rect.c2) throw new KontorError("invalid_range", "a merge needs at least two cells");
  for (const m of mergedRects(sheet)) {
    if (m.r1 <= rect.r2 && rect.r1 <= m.r2 && m.c1 <= rect.c2 && rect.c1 <= m.c2) throw new KontorError("overlapping_merge", `${rectName(rect)} overlaps the merged range ${rectName(m)}`, "Unmerge it first (cells.unmerge).");
  }
  // Excel keeps only the top-left value.
  let dropped = 0;
  for (const { row, col, el } of [...sheet.cells()]) {
    if (row < rect.r1 || row > rect.r2 || col < rect.c1 || col > rect.c2 || (row === rect.r1 && col === rect.c1)) continue;
    if (kid(el, "v") || kid(el, "f") || kid(el, "is")) {
      sheet.write(row, col, { kind: "empty" });
      dropped++;
    }
  }
  if (dropped) warn(`merging ${rectName(rect)} cleared ${dropped} value(s) outside the top-left cell`);
  const root = sheet.edit();
  const merges = ensureKid(root, "mergeCells", WORKSHEET_ORDER);
  merges.appendChild(mk(sheet.doc, "mergeCell", { ref: rectName(rect) }));
  merges.setAttribute("count", String(kids(merges, "mergeCell").length));
}

function unmerge(sheet: Sheet, rect: Rect): number {
  const merges = kid(sheet.root, "mergeCells");
  if (!merges) return 0;
  let n = 0;
  sheet.edit();
  for (const m of kids(merges, "mergeCell")) {
    const r = parseSqref(m.getAttribute("ref") ?? "")[0];
    if (r && r.r1 <= rect.r2 && rect.r1 <= r.r2 && r.c1 <= rect.c2 && rect.c1 <= r.c2) {
      merges.removeChild(m);
      n++;
    }
  }
  if (!kids(merges, "mergeCell").length) sheet.root.removeChild(merges);
  else merges.setAttribute("count", String(kids(merges, "mergeCell").length));
  return n;
}

// ── autofit ─────────────────────────────────────────────────────────────────

/** Display text of a cell (formatted number, text, boolean) for width measurement; `isText` is false for numbers. */
export function displayText(book: Workbook, sheet: Sheet, ev: Evaluator, r: number, c: number, el: XmlElement): { text: string; isText: boolean } {
  const d = sheet.readEl(el, r, c);
  let value = d.value;
  if (d.formula !== undefined) {
    const v = computeCell(ev, sheet.name, r, c);
    value = v === undefined || v === null || typeof v === "object" ? (v && typeof v === "object" ? (v as { code: string }).code : d.value) : v;
  }
  if (value === null || value === undefined) return { text: "", isText: true };
  if (typeof value === "number") return { text: formatValue(value, book.styles.numFmtCode(d.style)), isText: false };
  if (typeof value === "boolean") return { text: value ? "TRUE" : "FALSE", isText: false };
  return { text: String(value), isText: true };
}

export function autofitColumns(book: Workbook, sheet: Sheet, spans: [number, number][], o: { min: number; max: number; padding: number }): Record<string, number> {
  const styles = book.styles;
  const normal = styles.font(0);
  const digit = textWidthPt("0", { family: normal.name }, normal.size);
  const ev = new Evaluator(book);
  const merged = mergedRects(sheet).filter((m) => m.c1 !== m.c2);
  // Icon sets draw a glyph left of the value; budget about two digits for it.
  const iconRects: Rect[] = [];
  for (const cf of kids(sheet.root, "conditionalFormatting")) {
    if (kids(cf, "cfRule").some((r) => r.getAttribute("type") === "iconSet")) iconRects.push(...parseSqref(cf.getAttribute("sqref") ?? ""));
  }
  const widths = new Map<number, number>();
  const inSpan = (c: number) => spans.some(([a, b]) => c >= a && c <= b);
  for (const { row, col, el } of sheet.cells()) {
    if (!inSpan(col)) continue;
    if (merged.some((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2)) continue;
    const xf = styles.xf(Number(el.getAttribute("s") ?? 0));
    const align = xf ? kid(xf, "alignment") : null;
    const { text, isText } = displayText(book, sheet, ev, row, col, el);
    if (!text) continue;
    const f = styles.font(Number(el.getAttribute("s") ?? 0));
    // Wrapped text only needs room for its longest word; numbers never wrap and are measured whole.
    const pieces = isText && align?.getAttribute("wrapText") === "1" ? text.split(/\s+/) : text.split("\n");
    const longest = Math.max(...pieces.map((line) => textWidthPt(line, { family: f.name, bold: f.bold, italic: f.italic }, f.size)));
    const indent = Number(align?.getAttribute("indent") ?? 0) * 3 * digit;
    // Excel: characters = (pixels + 5 px padding) / max digit width; 5 px = 3.75 pt.
    const icon = iconRects.some((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2) ? 2 : 0;
    const chars = (longest + indent + 3.75) / digit + o.padding + icon;
    widths.set(col, Math.max(widths.get(col) ?? 0, chars));
  }
  const out: Record<string, number> = {};
  for (const [a, b] of spans) {
    for (let c = a; c <= b; c++) {
      const w = widths.get(c);
      if (w === undefined) continue;
      const width = Math.round(Math.min(o.max, Math.max(o.min, w)) * 100) / 100;
      sheet.setColumns(c, c, { width: String(width), customWidth: "1", bestFit: "1" });
      out[colName(c)] = width;
    }
  }
  return out;
}

// ── ops ─────────────────────────────────────────────────────────────────────

const ColsArg = z.union([z.string().min(1), z.number().int().min(1), z.array(z.union([z.string().min(1), z.number().int().min(1)])).min(1)]).describe('Columns: "B", "A:D", 3 or ["A", "C:E"]');
const RowsArg = z.union([z.string().min(1), z.number().int().min(1), z.array(z.union([z.string().min(1), z.number().int().min(1)])).min(1)]).describe('1-based rows: 3, "2:5" or [1, "4:6"]');

export const layoutOps = [
  op({
    name: "cells.merge",
    description: "Merge a range into one cell (keeps the top-left value). Use for titles and labels above columns, never inside data ranges: merged cells break sorting, filters and tables.",
    schema: z.strictObject({ range: RangeArg, sheet: SheetArg, center: z.boolean().default(false).describe("Also center the content") }),
    apply(ctx, a) {
      const { sheet, rect } = ctx.doc.range(a.range, a.sheet);
      merge(sheet, rect, ctx.warn);
      if (a.center) {
        const s = ctx.doc.styles.apply(sheet.styleAt(rect.r1, rect.c1), { align: { horizontal: "center", vertical: "center" } });
        sheet.setStyle(rect.r1, rect.c1, s);
      }
      return { sheet: sheet.name, merged: rectName(rect) };
    },
  }),
  op({
    name: "cells.unmerge",
    description: "Split merged cells that intersect a range.",
    schema: z.strictObject({ range: RangeArg, sheet: SheetArg }),
    apply(ctx, a) {
      const { sheet, rect } = ctx.doc.range(a.range, a.sheet);
      return { sheet: sheet.name, unmerged: unmerge(sheet, rect) };
    },
  }),
  op({
    name: "rows.setHeight",
    description: "Set row heights in points (Excel default ≈ 15), or hide/show rows.",
    schema: z.strictObject({ sheet: SheetArg, rows: RowsArg, height: z.number().min(0).max(409).optional(), hidden: z.boolean().optional() }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      let n = 0;
      for (const [r1, r2] of rowSpans(a.rows as never)) {
        for (let r = r1; r <= r2; r++) {
          const row = sheet.row(r, true)!;
          sheet.edit();
          if (a.height !== undefined) {
            row.setAttribute("ht", String(a.height));
            row.setAttribute("customHeight", "1");
          }
          if (a.hidden !== undefined) a.hidden ? row.setAttribute("hidden", "1") : row.removeAttribute("hidden");
          n++;
        }
      }
      return { sheet: sheet.name, rows: n };
    },
  }),
  op({
    name: "columns.setWidth",
    description: "Set column widths in characters of the default font (Excel default ≈ 8.43), or hide/show columns.",
    schema: z.strictObject({ sheet: SheetArg, columns: ColsArg, width: z.number().min(0).max(255).optional(), hidden: z.boolean().optional() }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      const attrs: Record<string, string | null> = {};
      if (a.width !== undefined) {
        attrs.width = String(a.width);
        attrs.customWidth = "1";
        attrs.bestFit = null;
      }
      if (a.hidden !== undefined) attrs.hidden = a.hidden ? "1" : null;
      const spans = colSpans(a.columns as never);
      for (const [c1, c2] of spans) sheet.setColumns(c1, c2, attrs);
      return { sheet: sheet.name, columns: spans.map(([x, y]) => (x === y ? colName(x) : `${colName(x)}:${colName(y)}`)) };
    },
  }),
  op({
    name: "columns.autofit",
    description: "Fit column widths to their content, measured with real font metrics (formatted numbers, bold headers). Wrapped cells count with their longest word; merged cells are ignored.",
    schema: z.strictObject({
      sheet: SheetArg,
      columns: ColsArg.optional().describe("Default: every used column"),
      min: z.number().min(0).default(6),
      max: z.number().min(1).max(255).default(60),
      padding: z.number().min(0).max(10).default(1.2).describe("Extra characters of breathing room"),
    }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      let spans: [number, number][];
      if (a.columns !== undefined) spans = colSpans(a.columns as never);
      else {
        const used = sheet.usedRect();
        if (!used) return { sheet: sheet.name, widths: {} };
        spans = [[used.c1, used.c2]];
      }
      return { sheet: sheet.name, widths: autofitColumns(ctx.doc, sheet, spans, { min: a.min, max: a.max, padding: a.padding }) };
    },
  }),
  op({
    name: "rows.insert",
    description: "Insert empty rows before row `at` (1-based). Formulas, names, merges, formats, validations, tables, charts and comments below move down.",
    schema: z.strictObject({ sheet: SheetArg, at: z.number().int().min(1), count: z.number().int().min(1).max(10000).default(1) }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      insertDelete(ctx.doc, sheet, "row", a.at - 1, a.count);
      return { sheet: sheet.name, inserted: `${a.at}:${a.at + a.count - 1}` };
    },
  }),
  op({
    name: "rows.delete",
    description: "Delete rows starting at `at` (1-based). References into deleted rows become #REF!, references below move up.",
    schema: z.strictObject({ sheet: SheetArg, at: z.number().int().min(1), count: z.number().int().min(1).max(100000).default(1) }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      insertDelete(ctx.doc, sheet, "row", a.at - 1, -a.count);
      return { sheet: sheet.name, deleted: `${a.at}:${a.at + a.count - 1}` };
    },
  }),
  op({
    name: "columns.insert",
    description: 'Insert empty columns before column `at` ("C" or 3). References to the right move.',
    schema: z.strictObject({ sheet: SheetArg, at: z.union([z.string().min(1), z.number().int().min(1)]), count: z.number().int().min(1).max(1000).default(1) }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      const at = colArg(a.at);
      insertDelete(ctx.doc, sheet, "col", at, a.count);
      return { sheet: sheet.name, inserted: `${colName(at)}:${colName(at + a.count - 1)}` };
    },
  }),
  op({
    name: "columns.delete",
    description: 'Delete columns starting at `at` ("C" or 3). References into deleted columns become #REF!.',
    schema: z.strictObject({ sheet: SheetArg, at: z.union([z.string().min(1), z.number().int().min(1)]), count: z.number().int().min(1).max(16384).default(1) }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      const at = colArg(a.at);
      insertDelete(ctx.doc, sheet, "col", at, -a.count);
      return { sheet: sheet.name, deleted: `${colName(at)}:${colName(at + a.count - 1)}` };
    },
  }),
];


/** Writing values and formats into ranges. */
import { KontorError } from "@kontor/core";
import { MAX_COLS, MAX_ROWS, cellName, rectName, type Rect } from "./addr.js";
import { dateSerial } from "./calc.js";
import { DYNAMIC_ARRAY_FUNCTIONS, normalizeFormula, tokenize, translateFormula } from "./formula.js";
import type { FormatArgs } from "./schema.js";
import type { Sheet, WriteValue } from "./sheet.js";
import { kid, kids } from "./sml.js";
import type { BorderStyle, ColorInput, FormatPatch, SidesPatch } from "./styles.js";
import type { Workbook } from "./workbook.js";

export type CellInputValue = number | string | boolean | null | { formula: string; array?: string | undefined } | { date: string } | { text: string } | { error: string };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/** ISO date/time text -> serial number, or null. */
export function isoToSerial(text: string): { serial: number; time: boolean } | null {
  const m = ISO_DATE.exec(text.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let serial = dateSerial(y, mo, d);
  const time = m[4] !== undefined;
  if (time) serial += (Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6] ?? 0)) / 86400;
  return { serial, time };
}

/** Hook for table-aware formula rewriting ([@Col] -> Table[[#This Row],[Col]]); installed by tables.ts. */
export const formulaHooks: { rewrite: (book: Workbook, sheet: Sheet, r: number, c: number, text: string) => string } = {
  rewrite: (_b, _s, _r, _c, text) => text,
};

export interface Written {
  value: WriteValue;
  /** Number format the cell needs (dates), if it has none yet. */
  dateFormat?: "date" | "datetime";
  /** Formula with [Column] references and no table around the cell (yet). */
  unresolved?: boolean;
}

export function toWriteValue(book: Workbook, sheet: Sheet, r: number, c: number, input: CellInputValue, warn?: (m: string) => void): Written {
  if (input === null) return { value: { kind: "empty" } };
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new KontorError("invalid_value", `${cellName(r, c)}: ${input} is not a finite number`);
    return { value: { kind: "number", value: input } };
  }
  if (typeof input === "boolean") return { value: { kind: "bool", value: input } };
  if (typeof input === "string") {
    if (input.startsWith("=") && input.length > 1) return toWriteValue(book, sheet, r, c, { formula: input }, warn);
    if (input.startsWith("'")) return { value: { kind: "string", value: input.slice(1) } };
    const date = isoToSerial(input);
    if (date) return { value: { kind: "number", value: date.serial }, dateFormat: date.time ? "datetime" : "date" };
    return { value: { kind: "string", value: input } };
  }
  if ("formula" in input) {
    const norm = normalizeFormula(input.formula);
    const dyn = norm.functions.filter((f) => DYNAMIC_ARRAY_FUNCTIONS.has(f));
    if (dyn.length && warn) warn(`${cellName(r, c)}: ${dyn.join(", ")} spills only in Excel 365; older apps show one value. Prefer classic functions or give "array" a range.`);
    const text = formulaHooks.rewrite(book, sheet, r, c, norm.text);
    const unresolved = text.includes("[") && tokenize(text).some((t) => t.k === "sref" && t.text.startsWith("["));
    return { value: { kind: "formula", text, array: input.array }, unresolved };
  }
  if ("date" in input) {
    const d = isoToSerial(input.date);
    if (!d) throw new KontorError("invalid_value", `${cellName(r, c)}: "${input.date}" is not an ISO date`, 'Use "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM".');
    return { value: { kind: "number", value: d.serial }, dateFormat: d.time ? "datetime" : "date" };
  }
  if ("text" in input) return { value: { kind: "string", value: input.text } };
  return { value: { kind: "error", value: input.error } };
}

/** Write a 2D block of values with its top-left corner at (r0, c0). */
export function writeBlock(book: Workbook, sheet: Sheet, r0: number, c0: number, rows: readonly (readonly CellInputValue[])[], warn?: (m: string) => void): Rect {
  const width = Math.max(1, ...rows.map((r) => r.length));
  if (r0 + rows.length > MAX_ROWS || c0 + width > MAX_COLS) throw new KontorError("out_of_bounds", "the values do not fit on the sheet");
  const dateCells: { r: number; c: number; kind: "date" | "datetime" }[] = [];
  const unresolved: string[] = [];
  rows.forEach((row, i) =>
    row.forEach((input, j) => {
      const r = r0 + i;
      const c = c0 + j;
      const w = toWriteValue(book, sheet, r, c, input, warn);
      if (w.value.kind === "formula" && w.value.array) {
        // The anchor carries the formula; the other cells of the array range only hold results.
        sheet.write(r, c, w.value);
        return;
      }
      sheet.write(r, c, w.value);
      if (w.dateFormat) dateCells.push({ r, c, kind: w.dateFormat });
      if (w.unresolved) unresolved.push(cellName(r, c));
    }),
  );
  if (unresolved.length && warn) warn(`${unresolved.length} formula(s) (${unresolved.slice(0, 3).join(", ")}${unresolved.length > 3 ? ", …" : ""}) use [Column] references without a table; they resolve when table.add covers the cells`);
  // Dates need a date format to read as dates; existing explicit formats win.
  const styles = book.styles;
  const memo = new Map<string, number>();
  for (const d of dateCells) {
    const s = sheet.styleAt(d.r, d.c);
    if (styles.isDate(s)) continue;
    const key = `${s}/${d.kind}`;
    let next = memo.get(key);
    if (next === undefined) {
      next = styles.apply(s, { numberFormat: book.formatCode(d.kind) });
      memo.set(key, next);
    }
    sheet.setStyle(d.r, d.c, next);
  }
  return { r1: r0, c1: c0, r2: r0 + Math.max(0, rows.length - 1), c2: c0 + width - 1 };
}

/** Fill a range with one formula, translated per cell like Excel's fill handle (the formula is written for the top-left cell). */
export function fillFormula(book: Workbook, sheet: Sheet, rect: Rect, formula: string, warn?: (m: string) => void): number {
  const first = toWriteValue(book, sheet, rect.r1, rect.c1, { formula }, warn).value;
  if (first.kind !== "formula") throw new KontorError("invalid_formula", "not a formula");
  let n = 0;
  for (let r = rect.r1; r <= rect.r2; r++) {
    for (let c = rect.c1; c <= rect.c2; c++) {
      sheet.write(r, c, { kind: "formula", text: translateFormula(first.text, r - rect.r1, c - rect.c1) });
      n++;
    }
  }
  return n;
}

// ── formats ────────────────────────────────────────────────────────────────

function colorOf(c: unknown): ColorInput | undefined {
  if (c === undefined) return undefined;
  return c as ColorInput;
}

/** Cell-level patch from the flat op arguments (borders are handled per position). */
export function basePatch(book: Workbook, f: FormatArgs): FormatPatch {
  const p: FormatPatch = {};
  if (f.style !== undefined) p.style = f.style;
  if (f.numberFormat !== undefined) p.numberFormat = book.formatCode(f.numberFormat);
  const font: NonNullable<FormatPatch["font"]> = {};
  if (f.bold !== undefined) font.bold = f.bold;
  if (f.italic !== undefined) font.italic = f.italic;
  if (f.underline !== undefined) font.underline = f.underline;
  if (f.strike !== undefined) font.strike = f.strike;
  if (f.fontSize !== undefined) font.size = f.fontSize;
  if (f.fontColor !== undefined) font.color = colorOf(f.fontColor);
  if (f.font !== undefined) font.name = f.font;
  if (Object.keys(font).length) p.font = font;
  if (f.fill !== undefined) p.fill = f.fill === "none" ? "none" : (f.fill as ColorInput);
  const align: NonNullable<FormatPatch["align"]> = {};
  if (f.align !== undefined) align.horizontal = f.align;
  if (f.valign !== undefined) align.vertical = f.valign;
  if (f.wrap !== undefined) align.wrap = f.wrap;
  if (f.indent !== undefined) align.indent = f.indent;
  if (f.rotation !== undefined) align.rotation = f.rotation;
  if (f.shrink !== undefined) align.shrink = f.shrink;
  if (Object.keys(align).length) p.align = align;
  if (f.locked !== undefined) p.locked = f.locked;
  return p;
}

/** Border sides of the cell at (r, c) within `rect`. */
function sidesAt(border: FormatArgs["border"], rect: Rect, r: number, c: number): SidesPatch | undefined {
  if (border === undefined) return undefined;
  const spec = typeof border === "string" ? { outline: border } : border;
  const color = spec.color as ColorInput | undefined;
  const side = (s: BorderStyle | undefined) => (s === undefined ? undefined : s === "none" ? ("none" as const) : color ? { style: s, color } : s);
  const out: SidesPatch = {};
  const set = (k: keyof SidesPatch, s: BorderStyle | undefined) => {
    const v = side(s);
    if (v !== undefined) out[k] = v;
  };
  if (spec.all) for (const k of ["top", "bottom", "left", "right"] as const) set(k, spec.all);
  if (spec.inner) {
    if (r > rect.r1) set("top", spec.inner);
    if (r < rect.r2) set("bottom", spec.inner);
    if (c > rect.c1) set("left", spec.inner);
    if (c < rect.c2) set("right", spec.inner);
  }
  if (spec.outline) {
    if (r === rect.r1) set("top", spec.outline);
    if (r === rect.r2) set("bottom", spec.outline);
    if (c === rect.c1) set("left", spec.outline);
    if (c === rect.c2) set("right", spec.outline);
  }
  if (spec.top && r === rect.r1) set("top", spec.top);
  if (spec.bottom && r === rect.r2) set("bottom", spec.bottom);
  if (spec.left && c === rect.c1) set("left", spec.left);
  if (spec.right && c === rect.c2) set("right", spec.right);
  return Object.keys(out).length ? out : undefined;
}

/** Apply a format to a range. Whole columns/rows are formatted through column/row styles plus their existing cells. */
export function formatRange(book: Workbook, sheet: Sheet, rect: Rect, f: FormatArgs): number {
  const styles = book.styles;
  const base = basePatch(book, f);
  const memo = new Map<string, number>();
  const next = (current: number, sides: SidesPatch | undefined) => {
    const key = `${current}|${sides ? JSON.stringify(sides) : ""}`;
    let v = memo.get(key);
    if (v === undefined) {
      v = styles.apply(current, sides ? { ...base, border: sides } : base);
      memo.set(key, v);
    }
    return v;
  };
  const wholeCols = rect.r1 === 0 && rect.r2 === MAX_ROWS - 1;
  const wholeRows = rect.c1 === 0 && rect.c2 === MAX_COLS - 1;
  let count = 0;
  if (wholeCols || wholeRows) {
    if (wholeCols) {
      for (let c = rect.c1; c <= rect.c2; c++) {
        const style = next(columnStyle(sheet, c), sidesAt(f.border, rect, 1, c));
        sheet.setColumns(c, c, { style: String(style) });
      }
    } else {
      for (let r = rect.r1; r <= rect.r2; r++) {
        const row = sheet.row(r, true)!;
        sheet.edit();
        const style = next(Number(row.getAttribute("s") ?? 0), sidesAt(f.border, rect, r, 1));
        row.setAttribute("s", String(style));
        row.setAttribute("customFormat", "1");
      }
    }
    for (const { row, col, el } of [...sheet.cells()]) {
      if (row < rect.r1 || row > rect.r2 || col < rect.c1 || col > rect.c2) continue;
      sheet.edit();
      el.setAttribute("s", String(next(Number(el.getAttribute("s") ?? 0), sidesAt(f.border, rect, row, col))));
      count++;
    }
    return count;
  }
  if ((rect.r2 - rect.r1 + 1) * (rect.c2 - rect.c1 + 1) > 2_000_000) throw new KontorError("range_too_large", `${rectName(rect)} has too many cells to format one by one`, "Format whole columns (A:C) or rows (2:5) instead.");
  for (let r = rect.r1; r <= rect.r2; r++) {
    for (let c = rect.c1; c <= rect.c2; c++) {
      sheet.setStyle(r, c, next(sheet.styleAt(r, c), sidesAt(f.border, rect, r, c)));
      count++;
    }
  }
  return count;
}

function columnStyle(sheet: Sheet, c: number): number {
  const cols = sheet.section("cols");
  if (!cols) return 0;
  for (const col of kids(cols, "col")) {
    if (c + 1 >= Number(col.getAttribute("min")) && c + 1 <= Number(col.getAttribute("max"))) return Number(col.getAttribute("style") ?? 0);
  }
  return 0;
}

/** Clear values (keeping formats), formats (keeping values) or both. */
export function clearRange(sheet: Sheet, rect: Rect, what: "values" | "formats" | "all"): number {
  let n = 0;
  for (const { row, col, el } of [...sheet.cells()]) {
    if (row < rect.r1 || row > rect.r2 || col < rect.c1 || col > rect.c2) continue;
    if (what !== "formats") sheet.write(row, col, { kind: "empty" });
    if (what !== "values") {
      sheet.edit();
      el.removeAttribute("s");
    }
    if (what === "all" && !kid(el, "f") && !kid(el, "v") && !kid(el, "is")) el.parentNode?.removeChild(el);
    n++;
  }
  if (what === "all") sheet.invalidate();
  return n;
}

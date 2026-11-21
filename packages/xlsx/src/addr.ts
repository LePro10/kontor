/**
 * A1 addressing: cell and range references, sheet-qualified references and quoting.
 * Rows and columns are 0-based internally; the A1 text is what agents and files use.
 */
import { KontorError } from "@kontor/core";

export const MAX_ROWS = 1048576;
export const MAX_COLS = 16384;

export interface CellAddr {
  row: number;
  col: number;
}

/** Inclusive, 0-based rectangle. Whole columns/rows use the sheet limits. */
export interface Rect {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface RangeRef extends Rect {
  /** Sheet name as written (unquoted), if the reference was qualified. */
  sheet?: string;
}

export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function colName(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function cellName(row: number, col: number, abs = false): string {
  return abs ? `$${colName(col)}$${row + 1}` : `${colName(col)}${row + 1}`;
}

const CELL_RE = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/;
const COL_RE = /^\$?([A-Za-z]{1,3})$/;
const ROW_RE = /^\$?(\d{1,7})$/;

/** Parse "B7" / "$B$7" (no sheet). Returns null if it is not a valid cell inside the sheet limits. */
export function parseCell(text: string): CellAddr | null {
  const m = CELL_RE.exec(text.trim());
  if (!m) return null;
  const col = colIndex(m[1]!);
  const row = Number(m[2]) - 1;
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
  return { row, col };
}

/** Split "'My Sheet'!A1:B2" into sheet name (unquoted) and the local part. */
export function splitSheet(text: string): { sheet?: string; local: string } {
  const t = text.trim();
  if (t.startsWith("'")) {
    let i = 1;
    let name = "";
    while (i < t.length) {
      if (t[i] === "'") {
        if (t[i + 1] === "'") {
          name += "'";
          i += 2;
          continue;
        }
        break;
      }
      name += t[i];
      i++;
    }
    if (t[i + 1] !== "!") throw new KontorError("invalid_ref", `invalid sheet-qualified reference "${text}"`);
    return { sheet: name, local: t.slice(i + 2) };
  }
  const bang = t.lastIndexOf("!");
  if (bang > 0) return { sheet: t.slice(0, bang), local: t.slice(bang + 1) };
  return { local: t };
}

/** Parse a local range: "A1", "A1:C9", "A:C", "3:5". Null when it is not a reference. */
export function parseLocalRange(text: string): Rect | null {
  const parts = text.trim().split(":");
  if (parts.length === 1) {
    const c = parseCell(parts[0]!);
    return c ? { r1: c.row, c1: c.col, r2: c.row, c2: c.col } : null;
  }
  if (parts.length !== 2) return null;
  const [a, b] = parts as [string, string];
  const ca = parseCell(a);
  const cb = parseCell(b);
  if (ca && cb) return normRect({ r1: ca.row, c1: ca.col, r2: cb.row, c2: cb.col });
  const cola = COL_RE.exec(a);
  const colb = COL_RE.exec(b);
  if (cola && colb) return normRect({ r1: 0, c1: colIndex(cola[1]!), r2: MAX_ROWS - 1, c2: colIndex(colb[1]!) });
  const rowa = ROW_RE.exec(a);
  const rowb = ROW_RE.exec(b);
  if (rowa && rowb) return normRect({ r1: Number(rowa[1]) - 1, c1: 0, r2: Number(rowb[1]) - 1, c2: MAX_COLS - 1 });
  return null;
}

function normRect(r: Rect): Rect {
  return { r1: Math.min(r.r1, r.r2), c1: Math.min(r.c1, r.c2), r2: Math.max(r.r1, r.r2), c2: Math.max(r.c1, r.c2) };
}

/** Parse "Sheet!A1:B2" or "A1:B2". Throws an agent-readable error for anything else. */
export function parseRange(text: string): RangeRef {
  const { sheet, local } = splitSheet(text);
  const rect = parseLocalRange(local);
  if (!rect) throw new KontorError("invalid_ref", `"${text}" is not a cell or range reference`, 'Use A1 notation: "B3", "A1:D20", "Data!A1:C9", "A:C" or "2:4".');
  return sheet !== undefined ? { ...rect, sheet } : rect;
}

export function rectName(r: Rect, abs = false): string {
  const wholeCols = r.r1 === 0 && r.r2 === MAX_ROWS - 1;
  const wholeRows = r.c1 === 0 && r.c2 === MAX_COLS - 1;
  const d = abs ? "$" : "";
  if (wholeCols && !wholeRows) return `${d}${colName(r.c1)}:${d}${colName(r.c2)}`;
  if (wholeRows && !wholeCols) return `${d}${r.r1 + 1}:${d}${r.r2 + 1}`;
  const a = cellName(r.r1, r.c1, abs);
  return r.r1 === r.r2 && r.c1 === r.c2 ? a : `${a}:${cellName(r.r2, r.c2, abs)}`;
}

/** Sheet names need quotes when they are not plain identifiers or could be read as a reference. */
export function quoteSheet(name: string): string {
  const plain = /^[A-Za-z_À-￿][A-Za-z0-9_.À-￿]*$/.test(name) && !parseCell(name) && !/^R\d*C\d*$/i.test(name) && !/^(TRUE|FALSE)$/i.test(name);
  return plain ? name : `'${name.replace(/'/g, "''")}'`;
}

export function qualified(sheet: string, r: Rect, abs = false): string {
  return `${quoteSheet(sheet)}!${rectName(r, abs)}`;
}

export function rectSize(r: Rect): { rows: number; cols: number } {
  return { rows: r.r2 - r.r1 + 1, cols: r.c2 - r.c1 + 1 };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;
}

export function contains(outer: Rect, inner: Rect): boolean {
  return inner.r1 >= outer.r1 && inner.r2 <= outer.r2 && inner.c1 >= outer.c1 && inner.c2 <= outer.c2;
}

/** Parse a space-separated sqref ("A1:B2 D4") into rectangles; invalid parts are skipped. */
export function parseSqref(sqref: string): Rect[] {
  return sqref
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => parseLocalRange(p))
    .filter((r): r is Rect => r !== null);
}

/** 1-based "C" or 3 -> 0-based column index. */
export function colArg(value: string | number): number {
  if (typeof value === "number") return value - 1;
  const m = COL_RE.exec(value.trim());
  if (!m) throw new KontorError("invalid_ref", `"${value}" is not a column`, 'Use letters ("C") or a 1-based number (3).');
  return colIndex(m[1]!);
}

/** "A:C", "B", ["A", "D"] -> list of [first, last] 0-based column spans. */
export function colSpans(value: string | number | readonly (string | number)[]): [number, number][] {
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => {
    if (typeof v === "string" && v.includes(":")) {
      const [a, b] = v.split(":") as [string, string];
      const x = colArg(a);
      const y = colArg(b);
      return [Math.min(x, y), Math.max(x, y)] as [number, number];
    }
    const c = colArg(v);
    return [c, c] as [number, number];
  });
}

/** "2:5", 3, [1, 4] -> list of [first, last] 0-based row spans. */
export function rowSpans(value: string | number | readonly (string | number)[]): [number, number][] {
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => {
    const s = String(v);
    const [a, b] = s.includes(":") ? (s.split(":") as [string, string]) : [s, s];
    const x = Number(a) - 1;
    const y = Number(b) - 1;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) throw new KontorError("invalid_ref", `"${v}" is not a row or row span`, 'Use 1-based rows: 3, "2:5".');
    return [Math.min(x, y), Math.max(x, y)] as [number, number];
  });
}

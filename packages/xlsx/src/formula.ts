/**
 * Lossless formula tokenizer and reference rewriting. One tokenizer serves copying formulas
 * (relative references move), row/column insertion and deletion, sheet renames, lint and the
 * evaluator. Joining the token texts always reproduces the input exactly, so only the
 * references that really change are touched.
 */
import { KontorError } from "@kontor/core";
import { MAX_COLS, MAX_ROWS, colIndex, colName, quoteSheet, type Rect } from "./addr.js";

export type TokKind = "str" | "num" | "bool" | "err" | "ref" | "func" | "name" | "sref" | "op" | "open" | "close" | "sep" | "ws" | "brace";

export interface Tok {
  k: TokKind;
  text: string;
}

export interface RefPoint {
  index: number;
  abs: boolean;
}

/** A parsed A1 reference token: a cell, an area, whole columns or whole rows. */
export interface RefTok extends Tok {
  k: "ref";
  /** Unquoted sheet name when qualified. 3D references (Sheet1:Sheet3!A1) keep the full text here. */
  sheet?: string;
  shape: "cell" | "area" | "cols" | "rows" | "ref-error";
  row1?: RefPoint;
  col1?: RefPoint;
  row2?: RefPoint;
  col2?: RefPoint;
}

const ERRORS = ["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A", "#GETTING_DATA", "#SPILL!", "#CALC!", "#FIELD!", "#BLOCKED!", "#UNKNOWN!", "#CONNECT!", "#BUSY!"];
const NAME_START = /[A-Za-z_\\À-￿]/;
const NAME_RE = /[A-Za-z_\\À-￿][A-Za-z0-9_.À-￿]*/y;
const SHEET_PREFIX_RE = /(?:'((?:[^']|'')+)'|([A-Za-z_À-￿][A-Za-z0-9_.À-￿]*(?::[A-Za-z_À-￿][A-Za-z0-9_.À-￿]*)?))!/y;
const LOCAL_RE = /(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+|#REF!)/y;
const NUM_RE = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

function match(re: RegExp, s: string, at: number): RegExpExecArray | null {
  re.lastIndex = at;
  return re.exec(s);
}

/** True when the character after a reference candidate would make it part of a longer name or call. */
function continuesName(s: string, at: number): boolean {
  const ch = s[at];
  return ch !== undefined && /[A-Za-z0-9_.(\[!À-￿]/.test(ch);
}

function point(text: string, kind: "col" | "row"): RefPoint {
  const abs = text.startsWith("$");
  const body = abs ? text.slice(1) : text;
  return { abs, index: kind === "col" ? colIndex(body) : Number(body) - 1 };
}

const CELL_PARTS = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/;

function parseLocal(local: string): Omit<RefTok, "k" | "text" | "sheet"> | null {
  if (local.toUpperCase() === "#REF!") return { shape: "ref-error" };
  const parts = local.split(":");
  const cell = (t: string) => {
    const m = CELL_PARTS.exec(t);
    if (!m) return null;
    const col = { abs: m[1] === "$", index: colIndex(m[2]!) };
    const row = { abs: m[3] === "$", index: Number(m[4]) - 1 };
    if (col.index >= MAX_COLS || row.index < 0 || row.index >= MAX_ROWS) return null;
    return { col, row };
  };
  if (parts.length === 1) {
    const c = cell(parts[0]!);
    return c ? { shape: "cell", col1: c.col, row1: c.row } : null;
  }
  const [a, b] = parts as [string, string];
  const ca = cell(a);
  const cb = cell(b);
  if (ca && cb) return { shape: "area", col1: ca.col, row1: ca.row, col2: cb.col, row2: cb.row };
  if (/^\$?[A-Za-z]{1,3}$/.test(a) && /^\$?[A-Za-z]{1,3}$/.test(b)) {
    const c1 = point(a, "col");
    const c2 = point(b, "col");
    if (c1.index >= MAX_COLS || c2.index >= MAX_COLS) return null;
    return { shape: "cols", col1: c1, col2: c2 };
  }
  if (/^\$?\d+$/.test(a) && /^\$?\d+$/.test(b)) {
    const r1 = point(a, "row");
    const r2 = point(b, "row");
    if (r1.index < 0 || r2.index < 0 || r1.index >= MAX_ROWS || r2.index >= MAX_ROWS) return null;
    return { shape: "rows", row1: r1, row2: r2 };
  }
  return null;
}

/** Consume a balanced [...] group starting at `at` (which is "["). Returns the end index (exclusive). */
function bracketEnd(s: string, at: number): number {
  let depth = 0;
  for (let i = at; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'" && i + 1 < s.length) {
      i++; // escape character inside structured references
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  throw new KontorError("invalid_formula", `unbalanced "[" in formula: ${s}`);
}

export function tokenize(formula: string): Tok[] {
  const s = formula;
  const out: Tok[] = [];
  let i = 0;
  const push = (k: TokKind, text: string) => {
    out.push({ k, text });
    i += text.length;
  };
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === '"') {
      let j = i + 1;
      for (;;) {
        if (j >= s.length) throw new KontorError("invalid_formula", `unterminated string in formula: ${s}`);
        if (s[j] === '"') {
          if (s[j + 1] === '"') {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      push("str", s.slice(i, j + 1));
      continue;
    }
    if (/\s/.test(ch)) {
      let j = i;
      while (j < s.length && /\s/.test(s[j]!)) j++;
      push("ws", s.slice(i, j));
      continue;
    }
    if (ch === "#") {
      const e = ERRORS.find((x) => s.slice(i, i + x.length).toUpperCase() === x);
      if (e) {
        push("err", s.slice(i, i + e.length));
        continue;
      }
    }
    // Sheet-qualified reference (or qualified name such as Sheet1!Total).
    if (ch === "'" || NAME_START.test(ch)) {
      const pre = match(SHEET_PREFIX_RE, s, i);
      if (pre) {
        const afterPrefix = i + pre[0].length;
        const loc = match(LOCAL_RE, s, afterPrefix);
        if (loc && !continuesName(s, afterPrefix + loc[0].length)) {
          const parsed = parseLocal(loc[1]!);
          if (parsed) {
            const sheet = pre[1] !== undefined ? pre[1].replace(/''/g, "'") : pre[2]!;
            out.push({ k: "ref", text: pre[0] + loc[0], sheet, ...parsed } as RefTok);
            i = afterPrefix + loc[0].length;
            continue;
          }
        }
        const nm = match(NAME_RE, s, afterPrefix);
        if (nm) {
          push("name", pre[0] + nm[0]);
          continue;
        }
      }
    }
    if (ch === "$" || /[A-Za-z0-9]/.test(ch)) {
      const loc = match(LOCAL_RE, s, i);
      if (loc && !continuesName(s, i + loc[0].length)) {
        const parsed = parseLocal(loc[1]!);
        if (parsed) {
          out.push({ k: "ref", text: loc[0], ...parsed } as RefTok);
          i += loc[0].length;
          continue;
        }
      }
    }
    if (/[0-9.]/.test(ch)) {
      const m = match(NUM_RE, s, i);
      if (m) {
        push("num", m[0]);
        continue;
      }
    }
    if (NAME_START.test(ch)) {
      const m = match(NAME_RE, s, i)!;
      const end = i + m[0].length;
      if (s[end] === "(") push("func", m[0]);
      else if (s[end] === "[") {
        const stop = bracketEnd(s, end);
        push("sref", s.slice(i, stop));
      } else if (/^(TRUE|FALSE)$/i.test(m[0])) push("bool", m[0]);
      else push("name", m[0]);
      continue;
    }
    if (ch === "[") {
      push("sref", s.slice(i, bracketEnd(s, i)));
      continue;
    }
    if (ch === "(") {
      push("open", ch);
      continue;
    }
    if (ch === ")") {
      push("close", ch);
      continue;
    }
    if (ch === "," || ch === ";") {
      push("sep", ch);
      continue;
    }
    if (ch === "{" || ch === "}") {
      push("brace", ch);
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === "<>" || two === "<=" || two === ">=") {
      push("op", two);
      continue;
    }
    if ("+-*/^&=<>%:@!".includes(ch)) {
      push("op", ch);
      continue;
    }
    throw new KontorError("invalid_formula", `unexpected character "${ch}" at position ${i + 1} in formula: ${s}`);
  }
  return out;
}

export function untokenize(tokens: readonly Tok[]): string {
  return tokens.map((t) => t.text).join("");
}

/** The rectangle a reference token covers (whole columns/rows use the sheet limits). */
export function refRect(t: RefTok): Rect | null {
  switch (t.shape) {
    case "cell":
      return { r1: t.row1!.index, c1: t.col1!.index, r2: t.row1!.index, c2: t.col1!.index };
    case "area":
      return {
        r1: Math.min(t.row1!.index, t.row2!.index),
        c1: Math.min(t.col1!.index, t.col2!.index),
        r2: Math.max(t.row1!.index, t.row2!.index),
        c2: Math.max(t.col1!.index, t.col2!.index),
      };
    case "cols":
      return { r1: 0, c1: Math.min(t.col1!.index, t.col2!.index), r2: MAX_ROWS - 1, c2: Math.max(t.col1!.index, t.col2!.index) };
    case "rows":
      return { r1: Math.min(t.row1!.index, t.row2!.index), c1: 0, r2: Math.max(t.row1!.index, t.row2!.index), c2: MAX_COLS - 1 };
    default:
      return null;
  }
}

function pointText(p: RefPoint, kind: "col" | "row"): string {
  return (p.abs ? "$" : "") + (kind === "col" ? colName(p.index) : String(p.index + 1));
}

function prefixOf(t: RefTok): string {
  return t.sheet === undefined ? "" : t.sheet.includes(":") && !t.text.startsWith("'") ? `${t.sheet}!` : `${quoteSheet(t.sheet)}!`;
}

/** Render a reference token after its points were changed. */
export function refText(t: RefTok, sheetOverride?: string): string {
  const prefix = sheetOverride !== undefined ? `${quoteSheet(sheetOverride)}!` : prefixOf(t);
  switch (t.shape) {
    case "cell":
      return prefix + pointText(t.col1!, "col") + pointText(t.row1!, "row");
    case "area":
      return `${prefix}${pointText(t.col1!, "col")}${pointText(t.row1!, "row")}:${pointText(t.col2!, "col")}${pointText(t.row2!, "row")}`;
    case "cols":
      return `${prefix}${pointText(t.col1!, "col")}:${pointText(t.col2!, "col")}`;
    case "rows":
      return `${prefix}${pointText(t.row1!, "row")}:${pointText(t.row2!, "row")}`;
    default:
      return prefix + "#REF!";
  }
}

/** Rewrite every reference token through `fn` (return null to keep it unchanged). */
export function mapRefs(formula: string, fn: (ref: RefTok) => string | null): string {
  if (!/[A-Za-z$#']/.test(formula)) return formula;
  const tokens = tokenize(formula);
  let changed = false;
  for (const t of tokens) {
    if (t.k !== "ref") continue;
    const next = fn(t as RefTok);
    if (next !== null && next !== t.text) {
      t.text = next;
      changed = true;
    }
  }
  return changed ? untokenize(tokens) : formula;
}

/** Copy semantics: relative parts move by (dr, dc); references pushed off the sheet become #REF!. */
export function translateFormula(formula: string, dr: number, dc: number): string {
  if (dr === 0 && dc === 0) return formula;
  return mapRefs(formula, (t) => {
    if (t.shape === "ref-error") return null;
    const copy: RefTok = { ...t, row1: t.row1 && { ...t.row1 }, col1: t.col1 && { ...t.col1 }, row2: t.row2 && { ...t.row2 }, col2: t.col2 && { ...t.col2 } } as RefTok;
    let broken = false;
    const mv = (p: RefPoint | undefined, d: number, max: number) => {
      if (!p || p.abs) return;
      p.index += d;
      if (p.index < 0 || p.index >= max) broken = true;
    };
    mv(copy.row1, dr, MAX_ROWS);
    mv(copy.row2, dr, MAX_ROWS);
    mv(copy.col1, dc, MAX_COLS);
    mv(copy.col2, dc, MAX_COLS);
    if (broken) return prefixOf(t) + "#REF!";
    return refText(copy);
  });
}

export interface ShiftSpec {
  /** Sheet whose rows/columns change. */
  sheet: string;
  /** Sheet the formula lives on (unqualified references point there); null for workbook-level names. */
  formulaSheet: string | null;
  axis: "row" | "col";
  /** 0-based first row/column inserted or deleted. */
  at: number;
  /** Positive = insert, negative = delete. */
  count: number;
}

function sameSheet(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Shift a 0-based span [a, b] for an insert/delete; null = the span was deleted entirely. */
export function shiftSpan(a: number, b: number, at: number, count: number, max: number): [number, number] | null {
  if (count > 0) {
    const na = a >= at ? a + count : a;
    const nb = b >= at ? b + count : b;
    if (na >= max) return null;
    return [na, Math.min(nb, max - 1)];
  }
  const n = -count;
  const end = at + n; // exclusive
  const na = a < at ? a : a >= end ? a - n : at;
  const nb = b < at ? b : b >= end ? b - n : at - 1;
  if (nb < na) return null;
  return [na, nb];
}

/** Move references after rows/columns were inserted or deleted. */
export function shiftFormula(formula: string, spec: ShiftSpec): string {
  return mapRefs(formula, (t) => {
    if (t.shape === "ref-error") return null;
    const target = t.sheet ?? spec.formulaSheet;
    if (target === null || target.includes(":") || !sameSheet(target, spec.sheet)) return null;
    const row = spec.axis === "row";
    if (row && t.shape === "cols") return null;
    if (!row && t.shape === "rows") return null;
    const p1 = row ? t.row1! : t.col1!;
    const p2 = t.shape === "cell" ? p1 : row ? t.row2! : t.col2!;
    const lo = Math.min(p1.index, p2.index);
    const hi = Math.max(p1.index, p2.index);
    const span = shiftSpan(lo, hi, spec.at, spec.count, row ? MAX_ROWS : MAX_COLS);
    if (!span) return prefixOf(t) + "#REF!";
    if (span[0] === lo && span[1] === hi) return null;
    const copy = { ...t, row1: t.row1 && { ...t.row1 }, col1: t.col1 && { ...t.col1 }, row2: t.row2 && { ...t.row2 }, col2: t.col2 && { ...t.col2 } } as RefTok;
    const q1 = row ? copy.row1! : copy.col1!;
    if (t.shape === "cell") q1.index = span[0];
    else {
      const q2 = row ? copy.row2! : copy.col2!;
      if (p1.index <= p2.index) {
        q1.index = span[0];
        q2.index = span[1];
      } else {
        q1.index = span[1];
        q2.index = span[0];
      }
    }
    return refText(copy);
  });
}

/** Rename the sheet in qualified references (and in qualified names). */
export function renameSheetInFormula(formula: string, from: string, to: string): string {
  if (!formula.includes("!")) return formula;
  const tokens = tokenize(formula);
  let changed = false;
  for (const t of tokens) {
    if (t.k === "ref") {
      const r = t as RefTok;
      if (r.sheet !== undefined && !r.sheet.includes(":") && sameSheet(r.sheet, from)) {
        t.text = refText(r, to);
        changed = true;
      }
    } else if (t.k === "name" && t.text.includes("!")) {
      const bang = t.text.lastIndexOf("!");
      const raw = t.text.slice(0, bang);
      const sheet = raw.startsWith("'") ? raw.slice(1, -1).replace(/''/g, "'") : raw;
      if (sameSheet(sheet, from)) {
        t.text = `${quoteSheet(to)}!${t.text.slice(bang + 1)}`;
        changed = true;
      }
    }
  }
  return changed ? untokenize(tokens) : formula;
}

/** Replace references to a removed sheet by #REF!. */
export function dropSheetInFormula(formula: string, sheet: string): string {
  return mapRefs(formula, (t) => (t.sheet !== undefined && sameSheet(t.sheet, sheet) ? "#REF!" : null));
}

/** All references of a formula with the sheet they point at (null = the formula's own sheet). */
export function formulaRefs(formula: string): { sheet: string | null; rect: Rect | null; text: string }[] {
  const out: { sheet: string | null; rect: Rect | null; text: string }[] = [];
  for (const t of tokenize(formula)) if (t.k === "ref") out.push({ sheet: (t as RefTok).sheet ?? null, rect: refRect(t as RefTok), text: t.text });
  return out;
}

/** Functions introduced after Excel 2007 must be stored with the _xlfn. prefix. */
const XLFN = new Set(
  (
    "AGGREGATE BINOM.DIST CEILING.MATH CEILING.PRECISE CHISQ.DIST CONCAT CONFIDENCE.NORM COVARIANCE.P COVARIANCE.S DAYS EXPON.DIST F.DIST FILTER FLOOR.MATH FLOOR.PRECISE FORECAST.LINEAR GAMMA.DIST IFNA IFS ISOWEEKNUM LET LOGNORM.DIST MAXIFS MINIFS MODE.MULT MODE.SNGL NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV PERCENTILE.EXC PERCENTILE.INC POISSON.DIST QUARTILE.EXC QUARTILE.INC RANDARRAY RANK.AVG RANK.EQ SEQUENCE SHEET SHEETS SORT SORTBY STDEV.P STDEV.S SWITCH T.DIST T.INV TEXTJOIN UNIQUE VAR.P VAR.S WEIBULL.DIST XLOOKUP XMATCH XOR TEXTBEFORE TEXTAFTER TEXTSPLIT VSTACK HSTACK TAKE DROP CHOOSECOLS CHOOSEROWS TOCOL TOROW WRAPROWS WRAPCOLS EXPAND LAMBDA"
  ).split(" "),
);
/** Dynamic-array functions spill only with array metadata that Kontor does not write. */
export const DYNAMIC_ARRAY_FUNCTIONS = new Set("FILTER SORT SORTBY UNIQUE SEQUENCE RANDARRAY VSTACK HSTACK TAKE DROP CHOOSECOLS CHOOSEROWS TOCOL TOROW WRAPROWS WRAPCOLS EXPAND TEXTSPLIT".split(" "));

export interface NormalizedFormula {
  text: string;
  functions: string[];
}

/**
 * Prepare an agent-written formula for the file: strip the leading "=", reject locale syntax
 * (";" separators), add _xlfn. prefixes. Function names are upper-cased.
 */
export function normalizeFormula(input: string): NormalizedFormula {
  let text = input.trim();
  if (text.startsWith("=")) text = text.slice(1);
  if (!text) throw new KontorError("invalid_formula", "empty formula");
  const tokens = tokenize(text);
  let depthBrace = 0;
  const functions: string[] = [];
  for (const t of tokens) {
    if (t.k === "brace") depthBrace += t.text === "{" ? 1 : -1;
    if (t.k === "sep" && t.text === ";" && depthBrace === 0) {
      throw new KontorError("invalid_formula", `formula uses ";" as argument separator: =${text}`, 'Files store formulas in en-US syntax: separate arguments with "," and use English function names (SUM, not SUMME).');
    }
    if (t.k === "func") {
      let name = t.text.toUpperCase();
      if (name.startsWith("_XLFN.")) name = name.slice(6);
      functions.push(name);
      t.text = XLFN.has(name) ? `_xlfn.${name}` : t.text.startsWith("_xlfn.") ? t.text : name;
    }
  }
  return { text: untokenize(tokens), functions };
}

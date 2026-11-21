/**
 * A small formula evaluator for cached values. Excel and Google Sheets recalculate on load
 * (fullCalcOnLoad), but LibreOffice, previews and file readers show the cached <v>. So every
 * formula Kontor can evaluate gets a correct cache; anything it cannot (unknown or volatile
 * functions, spills) loses its cache instead of keeping a stale one.
 */
import { textOf, type XmlElement } from "@kontor/opc";
import { MAX_COLS, MAX_ROWS, type Rect } from "./addr.js";
import { tokenize, refRect, type RefTok, type Tok } from "./formula.js";
import { kid, mk, num } from "./sml.js";
import type { Sheet } from "./sheet.js";
import type { TableMeta, Workbook } from "./workbook.js";

export class ErrorValue {
  constructor(readonly code: string) {}
}
export interface RangeValue {
  kind: "range";
  sheet: string;
  rect: Rect;
}
export type Scalar = number | string | boolean | ErrorValue | null;
export type Value = Scalar | RangeValue;

/** Thrown when a formula is outside what the evaluator supports. */
class NotComputable extends Error {}
const nc = (why: string): never => {
  throw new NotComputable(why);
};

const ERR = {
  div0: new ErrorValue("#DIV/0!"),
  value: new ErrorValue("#VALUE!"),
  ref: new ErrorValue("#REF!"),
  name: new ErrorValue("#NAME?"),
  num: new ErrorValue("#NUM!"),
  na: new ErrorValue("#N/A"),
};

const isRange = (v: Value): v is RangeValue => typeof v === "object" && v !== null && (v as RangeValue).kind === "range";
const isErr = (v: unknown): v is ErrorValue => v instanceof ErrorValue;

// ── parser ──────────────────────────────────────────────────────────────────

type Node =
  | { t: "lit"; v: Scalar }
  | { t: "ref"; tok: RefTok }
  | { t: "sref"; text: string }
  | { t: "name"; text: string }
  | { t: "un"; op: string; a: Node }
  | { t: "pct"; a: Node }
  | { t: "bin"; op: string; a: Node; b: Node }
  | { t: "call"; name: string; args: Node[] }
  | { t: "array"; rows: Scalar[][] };

class Parser {
  private i = 0;
  constructor(private readonly toks: Tok[]) {}

  static parse(formula: string): Node {
    const p = new Parser(tokenize(formula).filter((t) => t.k !== "ws"));
    const n = p.expr(0);
    if (p.i < p.toks.length) nc(`unexpected token ${p.toks[p.i]!.text}`);
    return n;
  }

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }

  private static readonly PREC: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };

  private expr(min: number): Node {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (!t || t.k !== "op") break;
      const prec = Parser.PREC[t.text];
      if (prec === undefined || prec < min) break;
      this.i++;
      // ^ is left-associative in Excel too.
      const right = this.expr(prec + 1);
      left = { t: "bin", op: t.text, a: left, b: right };
    }
    return left;
  }

  private unary(): Node {
    const t = this.peek();
    if (t && t.k === "op" && (t.text === "-" || t.text === "+")) {
      this.i++;
      return { t: "un", op: t.text, a: this.unary() };
    }
    if (t && t.k === "op" && t.text === "@") {
      this.i++;
      return this.unary();
    }
    let n = this.primary();
    while (this.peek()?.k === "op" && this.peek()!.text === "%") {
      this.i++;
      n = { t: "pct", a: n };
    }
    return n;
  }

  private primary(): Node {
    const t = this.toks[this.i++];
    if (!t) return nc("unexpected end");
    switch (t.k) {
      case "num":
        return { t: "lit", v: Number(t.text) };
      case "str":
        return { t: "lit", v: t.text.slice(1, -1).replace(/""/g, '"') };
      case "bool":
        return { t: "lit", v: t.text.toUpperCase() === "TRUE" };
      case "err":
        return { t: "lit", v: new ErrorValue(t.text.toUpperCase()) };
      case "ref": {
        if (this.peek()?.k === "op" && this.peek()!.text === ":") nc("range operator");
        return { t: "ref", tok: t as RefTok };
      }
      case "sref":
        return { t: "sref", text: t.text };
      case "name":
        return { t: "name", text: t.text };
      case "open": {
        const n = this.expr(0);
        if (this.toks[this.i++]?.k !== "close") nc("missing )");
        return n;
      }
      case "func": {
        const name = t.text.toUpperCase().replace(/^_XLFN\./, "").replace(/^_XLWS\./, "");
        if (this.toks[this.i++]?.k !== "open") nc("missing (");
        const args: Node[] = [];
        if (this.peek()?.k === "close") {
          this.i++;
          return { t: "call", name, args };
        }
        for (;;) {
          if (this.peek()?.k === "sep" || this.peek()?.k === "close") args.push({ t: "lit", v: null });
          else args.push(this.expr(0));
          const s = this.toks[this.i++];
          if (!s) nc("missing )");
          if (s!.k === "close") break;
          if (s!.k !== "sep") nc(`unexpected ${s!.text}`);
        }
        return { t: "call", name, args };
      }
      case "brace": {
        const rows: Scalar[][] = [[]];
        for (;;) {
          const x = this.toks[this.i++];
          if (!x) nc("unterminated array");
          if (x!.k === "brace") break;
          if (x!.k === "sep") {
            if (x!.text === ";") rows.push([]);
            continue;
          }
          let sign = 1;
          let tok = x!;
          if (tok.k === "op" && tok.text === "-") {
            sign = -1;
            tok = this.toks[this.i++]!;
          }
          const v = tok.k === "num" ? sign * Number(tok.text) : tok.k === "str" ? tok.text.slice(1, -1).replace(/""/g, '"') : tok.k === "bool" ? tok.text.toUpperCase() === "TRUE" : nc("array constant");
          rows[rows.length - 1]!.push(v as Scalar);
        }
        return { t: "array", rows };
      }
      default:
        return nc(`unexpected ${t.text}`);
    }
  }
}

// ── helpers ─────────────────────────────────────────────────────────────────

/** Excel's General text for a number (15 significant digits). */
export function numberText(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const s = Number(n.toPrecision(15)).toString();
  return s.includes("e") ? s.replace("e+", "E+").replace("e-", "E-") : s;
}

function toNumber(v: Scalar): number | ErrorValue {
  if (v === null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isErr(v)) return v;
  const t = v.trim();
  if (t === "") return ERR.value;
  const pct = t.endsWith("%");
  const n = Number(pct ? t.slice(0, -1) : t);
  return Number.isFinite(n) ? (pct ? n / 100 : n) : ERR.value;
}

function toText(v: Scalar): string | ErrorValue {
  if (v === null) return "";
  if (typeof v === "number") return numberText(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (isErr(v)) return v;
  return v;
}

function toBool(v: Scalar): boolean | ErrorValue {
  if (v === null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (isErr(v)) return v;
  if (/^true$/i.test(v)) return true;
  if (/^false$/i.test(v)) return false;
  return ERR.value;
}

function compare(a: Scalar, b: Scalar): number {
  const rank = (v: Scalar) => (typeof v === "number" || v === null ? 0 : typeof v === "string" ? 1 : 2);
  // Blank compares like 0 against numbers and like "" against text.
  if (a === null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0;
  if (b === null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0;
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === "string") {
    const x = a.toLowerCase();
    const y = (b as string).toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  const x = Number(a);
  const y = Number(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Serial date (1900 system, with Excel's phantom 29 Feb 1900). */
export function dateSerial(y: number, m: number, d: number): number {
  const ms = Date.UTC(y, m - 1, d);
  const serial = ms / 86400000 + 25569;
  return serial < 61 ? serial - 1 : serial;
}

export function serialToDate(serial: number): { y: number; m: number; d: number } {
  const s = serial < 61 ? serial + 1 : serial;
  const date = new Date(Math.round((s - 25569) * 86400000));
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function criteria(crit: Scalar): (v: Scalar) => boolean {
  if (typeof crit === "number" || typeof crit === "boolean") return (v) => v !== null && compare(v, crit) === 0;
  if (crit === null) return (v) => v === null || v === "";
  if (isErr(crit)) return (v) => isErr(v) && v.code === crit.code;
  const m = /^(<=|>=|<>|=|<|>)?(.*)$/s.exec(crit)!;
  const op = m[1] ?? "=";
  const rest = m[2]!;
  const n = rest.trim() !== "" && Number.isFinite(Number(rest)) ? Number(rest) : null;
  const target: Scalar = n !== null ? n : /^(true|false)$/i.test(rest) ? /^true$/i.test(rest) : rest;
  if (typeof target === "string" && (op === "=" || op === "<>") && /[*?]/.test(target)) {
    const re = new RegExp("^" + target.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/~\*/g, "\u0001").replace(/~\?/g, "\u0002").replace(/\*/g, ".*").replace(/\?/g, ".").replace(/\u0001/g, "\\*").replace(/\u0002/g, "\\?") + "$", "is");
    return (v) => (typeof v === "string" && re.test(v)) !== (op === "<>");
  }
  return (v) => {
    if (op === "=" && target === "") return v === null || v === "";
    if (op === "<>" && target === "") return !(v === null || v === "");
    if (v === null) return op === "<>";
    if (typeof target === "number" && typeof v !== "number") return op === "<>";
    if (typeof target === "string" && typeof v !== "string") return op === "<>";
    const c = compare(v, target);
    switch (op) {
      case "=":
        return c === 0;
      case "<>":
        return c !== 0;
      case "<":
        return c < 0;
      case ">":
        return c > 0;
      case "<=":
        return c <= 0;
      default:
        return c >= 0;
    }
  };
}

function round(n: number, digits: number, mode: "round" | "up" | "down"): number {
  const f = 10 ** digits;
  const x = Number((Math.abs(n) * f).toPrecision(15));
  const r = mode === "round" ? Math.round(x) : mode === "up" ? Math.ceil(x) : Math.floor(x);
  return (Math.sign(n) * r) / f;
}

// ── evaluator ───────────────────────────────────────────────────────────────

export class Evaluator {
  private memo = new Map<string, Scalar>();
  private active = new Set<string>();
  private parsed = new Map<string, Node>();
  private tables: Map<string, TableMeta> | null = null;

  constructor(private readonly book: Workbook) {}

  private sheetByName(name: string): Sheet {
    try {
      return this.book.sheet(name);
    } catch {
      return nc(`sheet ${name}`);
    }
  }

  /** Value of a cell, evaluating its formula when it has one. */
  cell(sheetName: string, r: number, c: number): Scalar {
    const key = `${sheetName.toLowerCase()}!${r},${c}`;
    if (this.memo.has(key)) return this.memo.get(key)!;
    const sheet = this.sheetByName(sheetName);
    const el = sheet.cell(r, c, false);
    if (!el) return null;
    const f = kid(el, "f");
    let value: Scalar;
    if (f && f.getAttribute("t") !== "dataTable") {
      if (this.active.has(key)) nc("circular reference");
      const ft = f.getAttribute("t");
      if (ft === "array") nc("array formula");
      const formula = sheet.formulaOf(el, r, c);
      if (!formula) nc("formula text missing");
      this.active.add(key);
      try {
        value = this.evaluate(formula!, sheet.name, r, c);
      } finally {
        this.active.delete(key);
      }
    } else {
      const d = sheet.readEl(el, r, c);
      value = d.kind === "error" ? new ErrorValue(String(d.value)) : (d.value as Scalar);
    }
    this.memo.set(key, value);
    return value;
  }

  /** Evaluate formula text in the context of a cell; the result is a scalar (implicit intersection is not supported). */
  evaluate(formula: string, sheetName: string, r: number, c: number): Scalar {
    let node = this.parsed.get(formula);
    if (!node) {
      node = Parser.parse(formula);
      this.parsed.set(formula, node);
    }
    const v = this.ev(node, { sheet: sheetName, r, c });
    return this.scalar(v);
  }

  private scalar(v: Value): Scalar {
    if (!isRange(v)) return typeof v === "number" && !Number.isFinite(v) ? ERR.num : v;
    if (v.rect.r1 === v.rect.r2 && v.rect.c1 === v.rect.c2) return this.cell(v.sheet, v.rect.r1, v.rect.c1);
    return nc("range result");
  }

  private ev(n: Node, ctx: { sheet: string; r: number; c: number }): Value {
    switch (n.t) {
      case "lit":
        return n.v;
      case "ref": {
        const rect = refRect(n.tok);
        if (!rect) return ERR.ref;
        const sheet = n.tok.sheet ?? ctx.sheet;
        if (sheet.includes(":")) nc("3D reference");
        return { kind: "range", sheet: this.sheetByName(sheet).name, rect };
      }
      case "sref":
        return this.structured(n.text, ctx);
      case "name":
        return this.name(n.text, ctx);
      case "array":
        if (n.rows.length === 1 && n.rows[0]!.length === 1) return n.rows[0]![0]!;
        return nc("array constant");
      case "un": {
        const a = this.scalar(this.ev(n.a, ctx));
        const x = toNumber(a);
        return isErr(x) ? x : n.op === "-" ? -x : x;
      }
      case "pct": {
        const x = toNumber(this.scalar(this.ev(n.a, ctx)));
        return isErr(x) ? x : x / 100;
      }
      case "bin": {
        const a = this.scalar(this.ev(n.a, ctx));
        const b = this.scalar(this.ev(n.b, ctx));
        if (isErr(a)) return a;
        if (isErr(b)) return b;
        if (n.op === "&") {
          const x = toText(a);
          const y = toText(b);
          return isErr(x) ? x : isErr(y) ? y : x + y;
        }
        if (["=", "<>", "<", ">", "<=", ">="].includes(n.op)) {
          const c = compare(a, b);
          return n.op === "=" ? c === 0 : n.op === "<>" ? c !== 0 : n.op === "<" ? c < 0 : n.op === ">" ? c > 0 : n.op === "<=" ? c <= 0 : c >= 0;
        }
        const x = toNumber(a);
        const y = toNumber(b);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        switch (n.op) {
          case "+":
            return x + y;
          case "-":
            return x - y;
          case "*":
            return x * y;
          case "/":
            return y === 0 ? ERR.div0 : x / y;
          default: {
            const p = x ** y;
            return Number.isFinite(p) ? p : ERR.num;
          }
        }
      }
      case "call":
        return this.call(n.name, n.args, ctx);
    }
  }

  private name(text: string, ctx: { sheet: string; r: number; c: number }): Value {
    if (text.includes("!")) nc("qualified name");
    const names = this.book.definedNames().filter((d) => d.name.toLowerCase() === text.toLowerCase());
    if (!names.length) {
      const table = this.tableMeta(text);
      if (table) return { kind: "range", sheet: table.sheet, rect: { ...table.rect, r1: table.rect.r1 + table.headerRows, r2: table.rect.r2 - table.totalsRows } };
      return ERR.name;
    }
    const idx = this.book.sheets().findIndex((s) => s.name.toLowerCase() === ctx.sheet.toLowerCase());
    const pick = names.find((d) => d.localSheetId === idx) ?? names.find((d) => d.localSheetId === undefined);
    if (!pick) return ERR.name;
    const node = Parser.parse(pick.ref);
    return this.ev(node, ctx);
  }

  private tableMeta(name: string): TableMeta | undefined {
    this.tables ??= this.book.tableIndex();
    return this.tables.get(name.toLowerCase());
  }

  /** Structured references: Table[Col], Table[[#This Row],[Col]], Table[#Totals], [@Col] … */
  private structured(text: string, ctx: { sheet: string; r: number; c: number }): Value {
    const open = text.indexOf("[");
    let tableName = text.slice(0, open);
    let table: TableMeta | undefined;
    if (tableName) table = this.tableMeta(tableName);
    else {
      this.tables ??= this.book.tableIndex();
      table = [...this.tables.values()].find((t) => t.sheet.toLowerCase() === ctx.sheet.toLowerCase() && ctx.r >= t.rect.r1 && ctx.r <= t.rect.r2 && ctx.c >= t.rect.c1 && ctx.c <= t.rect.c2);
      tableName = table?.name ?? "";
    }
    if (!table) return ERR.ref;
    let inner = text.slice(open + 1, -1).trim();
    const items: string[] = [];
    if (inner.startsWith("@")) {
      items.push("#This Row");
      inner = inner.slice(1).trim();
    }
    // Split "[#This Row],[Col]" / "[Col1]:[Col2]" / "Col" into specifiers and columns.
    const parts: string[] = [];
    const re = /\[((?:[^\[\]']|'.)*)\]|([^\[\],:]+)|(:)/g;
    for (const m of inner.matchAll(re)) {
      if (m[3]) parts.push(":");
      else if (m[1] !== undefined) parts.push(m[1].replace(/'(.)/g, "$1"));
      else if (m[2] !== undefined && m[2].trim()) parts.push(m[2].trim().replace(/'(.)/g, "$1"));
    }
    const cols: string[] = [];
    let range = false;
    for (const p of parts) {
      if (p === ":") range = true;
      else if (p.startsWith("#")) items.push(p.toLowerCase());
      else cols.push(p);
    }
    const r = table.rect;
    const header = { r1: r.r1, r2: r.r1 + table.headerRows - 1 };
    const data = { r1: r.r1 + table.headerRows, r2: r.r2 - table.totalsRows };
    const totals = { r1: r.r2 - table.totalsRows + 1, r2: r.r2 };
    let rows = data;
    const lower = items.map((i) => i.toLowerCase());
    if (lower.includes("#this row")) rows = { r1: ctx.r, r2: ctx.r };
    else if (lower.includes("#all")) rows = { r1: r.r1, r2: r.r2 };
    else if (lower.includes("#headers") && lower.includes("#data")) rows = { r1: header.r1, r2: data.r2 };
    else if (lower.includes("#data") && lower.includes("#totals")) rows = { r1: data.r1, r2: totals.r2 };
    else if (lower.includes("#headers")) rows = header;
    else if (lower.includes("#totals")) rows = totals;
    if (rows.r2 < rows.r1) return ERR.ref;
    const colIndex = (name: string) => {
      const i = table!.columns.findIndex((x) => x.toLowerCase() === name.toLowerCase());
      return i < 0 ? null : r.c1 + i;
    };
    let c1 = r.c1;
    let c2 = r.c2;
    if (cols.length) {
      const a = colIndex(cols[0]!);
      const b = colIndex(cols[range ? 1 : 0] ?? cols[0]!);
      if (a === null || b === null) return ERR.ref;
      c1 = Math.min(a, b);
      c2 = Math.max(a, b);
    }
    return { kind: "range", sheet: table.sheet, rect: { r1: rows.r1, r2: rows.r2, c1, c2 } };
  }

  // ── values of ranges ─────────────────────────────────────────────────────

  private *cellsOf(v: RangeValue): Generator<Scalar> {
    const sheet = this.sheetByName(v.sheet);
    const { r1, c1 } = v.rect;
    let { r2, c2 } = v.rect;
    // Whole columns/rows: only the used part matters.
    if (r2 === MAX_ROWS - 1 || c2 === MAX_COLS - 1) {
      const used = sheet.usedRect();
      if (!used) return;
      r2 = Math.min(r2, used.r2);
      c2 = Math.min(c2, used.c2);
    }
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) yield this.cell(v.sheet, r, c);
  }

  private grid(v: Value): Scalar[][] {
    if (!isRange(v)) return [[v]];
    const out: Scalar[][] = [];
    const sheet = this.sheetByName(v.sheet);
    let { r2, c2 } = v.rect;
    if (r2 === MAX_ROWS - 1 || c2 === MAX_COLS - 1) {
      const used = sheet.usedRect();
      r2 = used ? Math.min(r2, used.r2) : v.rect.r1;
      c2 = used ? Math.min(c2, used.c2) : v.rect.c1;
    }
    for (let r = v.rect.r1; r <= r2; r++) {
      const row: Scalar[] = [];
      for (let c = v.rect.c1; c <= c2; c++) row.push(this.cell(v.sheet, r, c));
      out.push(row);
    }
    return out;
  }

  /** Numbers for aggregate functions: direct arguments are coerced, range cells only count when numeric. */
  private numbers(args: Value[]): number[] | ErrorValue {
    const out: number[] = [];
    for (const a of args) {
      if (isRange(a)) {
        for (const v of this.cellsOf(a)) {
          if (isErr(v)) return v;
          if (typeof v === "number") out.push(v);
        }
      } else {
        if (a === null) continue;
        const n = toNumber(a);
        if (isErr(n)) return n;
        out.push(n);
      }
    }
    return out;
  }

  private call(name: string, argNodes: Node[], ctx: { sheet: string; r: number; c: number }): Value {
    const ev = (i: number) => this.ev(argNodes[i]!, ctx);
    const sc = (i: number): Scalar => (i < argNodes.length ? this.scalar(ev(i)) : null);
    const numArg = (i: number, dflt?: number): number | ErrorValue => {
      if (i >= argNodes.length || (argNodes[i]!.t === "lit" && (argNodes[i] as { v: Scalar }).v === null && dflt !== undefined)) {
        return dflt ?? ERR.value;
      }
      return toNumber(sc(i));
    };
    const all = () => argNodes.map((_, i) => ev(i));
    const agg = (fn: (xs: number[]) => number | ErrorValue): Value => {
      const xs = this.numbers(all());
      return isErr(xs) ? xs : fn(xs);
    };
    switch (name) {
      case "SUM":
        return agg((xs) => xs.reduce((a, b) => a + b, 0));
      case "PRODUCT":
        return agg((xs) => xs.reduce((a, b) => a * b, 1));
      case "AVERAGE":
        return agg((xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : ERR.div0));
      case "MIN":
        return agg((xs) => (xs.length ? Math.min(...xs) : 0));
      case "MAX":
        return agg((xs) => (xs.length ? Math.max(...xs) : 0));
      case "MEDIAN":
        return agg((xs) => {
          if (!xs.length) return ERR.num;
          const s = [...xs].sort((a, b) => a - b);
          const m = s.length >> 1;
          return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
        });
      case "COUNT": {
        let n = 0;
        for (const a of all()) {
          if (isRange(a)) for (const v of this.cellsOf(a)) n += typeof v === "number" ? 1 : 0;
          else n += typeof a === "number" || (typeof a === "string" && !isErr(toNumber(a))) || typeof a === "boolean" ? 1 : 0;
        }
        return n;
      }
      case "COUNTA": {
        let n = 0;
        for (const a of all()) {
          if (isRange(a)) for (const v of this.cellsOf(a)) n += v === null ? 0 : 1;
          else n += a === null ? 0 : 1;
        }
        return n;
      }
      case "COUNTBLANK": {
        let n = 0;
        const a = ev(0);
        if (isRange(a)) for (const v of this.cellsOf(a)) n += v === null || v === "" ? 1 : 0;
        return n;
      }
      case "SUBTOTAL": {
        const fn = toNumber(sc(0));
        if (isErr(fn)) return fn;
        const map: Record<number, string> = { 1: "AVERAGE", 2: "COUNT", 3: "COUNTA", 4: "MAX", 5: "MIN", 6: "PRODUCT", 9: "SUM" };
        const target = map[fn % 100];
        if (!target) return nc(`SUBTOTAL ${fn}`);
        return this.call(target, argNodes.slice(1), ctx);
      }
      case "ROUND":
      case "ROUNDUP":
      case "ROUNDDOWN": {
        const x = numArg(0);
        const d = numArg(1, 0);
        if (isErr(x)) return x;
        if (isErr(d)) return d;
        return round(x, Math.trunc(d), name === "ROUND" ? "round" : name === "ROUNDUP" ? "up" : "down");
      }
      case "INT": {
        const x = numArg(0);
        return isErr(x) ? x : Math.floor(x);
      }
      case "ABS":
      case "SQRT":
      case "EXP":
      case "LN":
      case "LOG10":
      case "SIGN": {
        const x = numArg(0);
        if (isErr(x)) return x;
        if ((name === "SQRT" && x < 0) || ((name === "LN" || name === "LOG10") && x <= 0)) return ERR.num;
        return name === "ABS" ? Math.abs(x) : name === "SQRT" ? Math.sqrt(x) : name === "EXP" ? Math.exp(x) : name === "LN" ? Math.log(x) : name === "LOG10" ? Math.log10(x) : Math.sign(x);
      }
      case "POWER": {
        const x = numArg(0);
        const y = numArg(1);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        return x ** y;
      }
      case "MOD": {
        const x = numArg(0);
        const y = numArg(1);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        if (y === 0) return ERR.div0;
        return x - y * Math.floor(x / y);
      }
      case "PI":
        return Math.PI;
      case "IF": {
        const cond = toBool(sc(0));
        if (isErr(cond)) return cond;
        if (cond) return argNodes.length > 1 ? ev(1) : true;
        return argNodes.length > 2 ? ev(2) : false;
      }
      case "IFS": {
        for (let i = 0; i + 1 < argNodes.length; i += 2) {
          const cond = toBool(sc(i));
          if (isErr(cond)) return cond;
          if (cond) return ev(i + 1);
        }
        return ERR.na;
      }
      case "IFERROR":
      case "IFNA": {
        const v = sc(0);
        if (isErr(v) && (name === "IFERROR" || v.code === "#N/A")) return ev(1);
        return v;
      }
      case "AND":
      case "OR": {
        const vals: boolean[] = [];
        for (const a of all()) {
          const list = isRange(a) ? [...this.cellsOf(a)].filter((v) => typeof v === "boolean" || typeof v === "number") : [a];
          for (const v of list) {
            if (v === null) continue;
            const b = toBool(v);
            if (isErr(b)) return b;
            vals.push(b);
          }
        }
        if (!vals.length) return ERR.value;
        return name === "AND" ? vals.every(Boolean) : vals.some(Boolean);
      }
      case "NOT": {
        const b = toBool(sc(0));
        return isErr(b) ? b : !b;
      }
      case "TRUE":
        return true;
      case "FALSE":
        return false;
      case "NA":
        return ERR.na;
      case "ISBLANK":
        return sc(0) === null;
      case "ISNUMBER":
        return typeof sc(0) === "number";
      case "ISTEXT":
        return typeof sc(0) === "string";
      case "ISERROR":
        return isErr(sc(0));
      case "ISNA": {
        const v = sc(0);
        return isErr(v) && v.code === "#N/A";
      }
      case "SUMIF":
      case "AVERAGEIF":
      case "COUNTIF": {
        const range = ev(0);
        if (!isRange(range)) return ERR.value;
        const test = criteria(sc(1));
        const g = this.grid(range);
        const sumRange = name !== "COUNTIF" && argNodes.length > 2 ? ev(2) : range;
        if (!isRange(sumRange)) return ERR.value;
        const s = this.grid({ ...sumRange, rect: { r1: sumRange.rect.r1, c1: sumRange.rect.c1, r2: sumRange.rect.r1 + g.length - 1, c2: sumRange.rect.c1 + (g[0]?.length ?? 1) - 1 } });
        let total = 0;
        let count = 0;
        g.forEach((row, i) =>
          row.forEach((v, j) => {
            if (!test(v)) return;
            const x = s[i]?.[j];
            if (name === "COUNTIF") count++;
            else if (typeof x === "number") {
              total += x;
              count++;
            }
          }),
        );
        return name === "COUNTIF" ? count : name === "SUMIF" ? total : count ? total / count : ERR.div0;
      }
      case "SUMIFS":
      case "COUNTIFS":
      case "AVERAGEIFS":
      case "MAXIFS":
      case "MINIFS": {
        const first = name === "COUNTIFS" ? 0 : 1;
        const target = name === "COUNTIFS" ? null : ev(0);
        if (target !== null && !isRange(target)) return ERR.value;
        const pairs: { g: Scalar[][]; test: (v: Scalar) => boolean }[] = [];
        for (let i = first; i + 1 < argNodes.length; i += 2) {
          const range = ev(i);
          if (!isRange(range)) return ERR.value;
          pairs.push({ g: this.grid(range), test: criteria(sc(i + 1)) });
        }
        if (!pairs.length) return ERR.value;
        const t = target ? this.grid(target) : pairs[0]!.g;
        const hits: number[] = [];
        let count = 0;
        t.forEach((row, i) =>
          row.forEach((x, j) => {
            if (!pairs.every((p) => p.test(p.g[i]?.[j] ?? null))) return;
            count++;
            if (typeof x === "number") hits.push(x);
          }),
        );
        switch (name) {
          case "COUNTIFS":
            return count;
          case "SUMIFS":
            return hits.reduce((a, b) => a + b, 0);
          case "AVERAGEIFS":
            return hits.length ? hits.reduce((a, b) => a + b, 0) / hits.length : ERR.div0;
          case "MAXIFS":
            return hits.length ? Math.max(...hits) : 0;
          default:
            return hits.length ? Math.min(...hits) : 0;
        }
      }
      case "SUMPRODUCT": {
        const grids = all().map((a) => this.grid(a));
        const rows = grids[0]?.length ?? 0;
        const cols = grids[0]?.[0]?.length ?? 0;
        if (grids.some((g) => g.length !== rows || (g[0]?.length ?? 0) !== cols)) return ERR.value;
        let total = 0;
        for (let i = 0; i < rows; i++) {
          for (let j = 0; j < cols; j++) {
            let p = 1;
            for (const g of grids) {
              const v = g[i]![j]!;
              if (isErr(v)) return v;
              p *= typeof v === "number" ? v : 0;
            }
            total += p;
          }
        }
        return total;
      }
      case "VLOOKUP":
      case "HLOOKUP": {
        const key = sc(0);
        const table = ev(1);
        const idx = numArg(2);
        if (!isRange(table) || isErr(idx)) return ERR.value;
        const exact = argNodes.length > 3 ? toBool(sc(3)) === false : false;
        let g = this.grid(table);
        if (name === "HLOOKUP") g = g[0]!.map((_, j) => g.map((row) => row[j]!));
        const k = Math.trunc(idx) - 1;
        if (k < 0 || k >= (g[0]?.length ?? 0)) return ERR.ref;
        const row = this.lookup(g.map((r) => r[0]!), key, exact ? 0 : 1);
        return row < 0 ? ERR.na : g[row]![k]!;
      }
      case "MATCH": {
        const key = sc(0);
        const range = ev(1);
        if (!isRange(range)) return ERR.value;
        const type = numArg(2, 1);
        if (isErr(type)) return type;
        const g = this.grid(range);
        const list = g.length === 1 ? g[0]! : g.map((r) => r[0]!);
        const i = this.lookup(list, key, type);
        return i < 0 ? ERR.na : i + 1;
      }
      case "XLOOKUP": {
        const key = sc(0);
        const look = ev(1);
        const ret = ev(2);
        if (!isRange(look) || !isRange(ret)) return ERR.value;
        const g = this.grid(look);
        const vertical = g.length > 1 || (g[0]?.length ?? 0) === 1;
        const list = vertical ? g.map((r) => r[0]!) : g[0]!;
        const i = this.lookup(list, key, 0);
        if (i < 0) return argNodes.length > 3 ? ev(3) : ERR.na;
        const rg = this.grid(ret);
        const hit = vertical ? rg[i]?.[0] : rg[0]?.[i];
        return hit === undefined ? ERR.ref : hit;
      }
      case "INDEX": {
        const range = ev(0);
        if (!isRange(range)) return argNodes.length === 1 ? range : ERR.value;
        const rr = numArg(1, 0);
        const cc = numArg(2, 0);
        if (isErr(rr)) return rr;
        if (isErr(cc)) return cc;
        const { r1, c1, r2, c2 } = range.rect;
        const single = r1 === r2;
        const row = single && argNodes.length === 2 ? 0 : rr - 1;
        const col = single && argNodes.length === 2 ? rr - 1 : cc === 0 ? 0 : cc - 1;
        if (row < 0 || col < 0 || r1 + row > r2 || c1 + col > c2) return ERR.ref;
        return { kind: "range", sheet: range.sheet, rect: { r1: r1 + row, r2: r1 + row, c1: c1 + col, c2: c1 + col } };
      }
      case "CHOOSE": {
        const i = numArg(0);
        if (isErr(i)) return i;
        const k = Math.trunc(i);
        if (k < 1 || k >= argNodes.length) return ERR.value;
        return ev(k);
      }
      case "ROWS":
      case "COLUMNS": {
        const a = ev(0);
        if (!isRange(a)) return 1;
        return name === "ROWS" ? a.rect.r2 - a.rect.r1 + 1 : a.rect.c2 - a.rect.c1 + 1;
      }
      case "ROW":
      case "COLUMN": {
        if (!argNodes.length) return name === "ROW" ? ctx.r + 1 : ctx.c + 1;
        const a = ev(0);
        if (!isRange(a)) return ERR.value;
        return name === "ROW" ? a.rect.r1 + 1 : a.rect.c1 + 1;
      }
      case "DATE": {
        const y = numArg(0);
        const m = numArg(1);
        const d = numArg(2);
        if (isErr(y)) return y;
        if (isErr(m)) return m;
        if (isErr(d)) return d;
        const yy = y < 1900 ? y + 1900 : y;
        return dateSerial(Math.trunc(yy), Math.trunc(m), Math.trunc(d));
      }
      case "YEAR":
      case "MONTH":
      case "DAY": {
        const s = numArg(0);
        if (isErr(s)) return s;
        const d = serialToDate(Math.floor(s));
        return name === "YEAR" ? d.y : name === "MONTH" ? d.m : d.d;
      }
      case "EDATE":
      case "EOMONTH": {
        const s = numArg(0);
        const k = numArg(1);
        if (isErr(s)) return s;
        if (isErr(k)) return k;
        const d = serialToDate(Math.floor(s));
        const months = d.m - 1 + Math.trunc(k);
        const y = d.y + Math.floor(months / 12);
        const m = (((months % 12) + 12) % 12) + 1;
        if (name === "EOMONTH") return dateSerial(y, m + 1, 0);
        const last = serialToDate(dateSerial(y, m + 1, 0)).d;
        return dateSerial(y, m, Math.min(d.d, last));
      }
      case "LEN": {
        const t = toText(sc(0));
        return isErr(t) ? t : t.length;
      }
      case "LEFT":
      case "RIGHT": {
        const t = toText(sc(0));
        const n = numArg(1, 1);
        if (isErr(t)) return t;
        if (isErr(n)) return n;
        return name === "LEFT" ? t.slice(0, n) : n <= 0 ? "" : t.slice(-n);
      }
      case "MID": {
        const t = toText(sc(0));
        const s = numArg(1);
        const n = numArg(2);
        if (isErr(t)) return t;
        if (isErr(s)) return s;
        if (isErr(n)) return n;
        return t.substr(s - 1, n);
      }
      case "UPPER":
      case "LOWER":
      case "TRIM": {
        const t = toText(sc(0));
        if (isErr(t)) return t;
        return name === "UPPER" ? t.toUpperCase() : name === "LOWER" ? t.toLowerCase() : t.trim().replace(/ {2,}/g, " ");
      }
      case "CONCATENATE":
      case "CONCAT": {
        let s = "";
        for (const a of all()) {
          const list = isRange(a) ? [...this.cellsOf(a)] : [a];
          for (const v of list) {
            const t = toText(v);
            if (isErr(t)) return t;
            s += t;
          }
        }
        return s;
      }
      case "PMT":
      case "FV":
      case "PV": {
        const rate = numArg(0);
        const nper = numArg(1);
        const third = numArg(2);
        const fourth = numArg(3, 0);
        const type = numArg(4, 0);
        for (const x of [rate, nper, third, fourth, type]) if (isErr(x)) return x;
        const [r, n, a, b, t] = [rate, nper, third, fourth, type] as number[];
        if (name === "PMT") {
          if (r === 0) return -(a! + b!) / n!;
          const f = (1 + r!) ** n!;
          return (-(a! * f + b!) * r!) / ((1 + r! * t!) * (f - 1));
        }
        if (name === "FV") {
          if (r === 0) return -(b! + a! * n!);
          const f = (1 + r!) ** n!;
          return -(b! * f + (a! * (1 + r! * t!) * (f - 1)) / r!);
        }
        if (r === 0) return -(b! + a! * n!);
        const f = (1 + r!) ** n!;
        return -(b! + (a! * (1 + r! * t!) * (f - 1)) / r!) / f;
      }
      case "NPV": {
        const rate = numArg(0);
        if (isErr(rate)) return rate;
        const xs = this.numbers(argNodes.slice(1).map((_, i) => ev(i + 1)));
        if (isErr(xs)) return xs;
        return xs.reduce((acc, x, i) => acc + x / (1 + rate) ** (i + 1), 0);
      }
      case "IRR": {
        const xs = this.numbers([ev(0)]);
        if (isErr(xs)) return xs;
        let r = argNodes.length > 1 ? (toNumber(sc(1)) as number) : 0.1;
        for (let k = 0; k < 50; k++) {
          let f = 0;
          let df = 0;
          xs.forEach((x, i) => {
            f += x / (1 + r) ** i;
            df -= (i * x) / (1 + r) ** (i + 1);
          });
          if (df === 0) return ERR.num;
          const next = r - f / df;
          if (Math.abs(next - r) < 1e-12) return next;
          r = next;
        }
        return ERR.num;
      }
      default:
        return nc(`function ${name}`);
    }
  }

  /** Position of `key` in `list`: type 0 exact, 1 largest <= key (sorted ascending), -1 smallest >= key. */
  private lookup(list: Scalar[], key: Scalar, type: number): number {
    if (type === 0) {
      const test = typeof key === "string" && /[*?]/.test(key) ? criteria(key) : (v: Scalar) => v !== null && compare(v, key) === 0 && typeof v === typeof key;
      return list.findIndex((v) => test(v));
    }
    let best = -1;
    for (let i = 0; i < list.length; i++) {
      const v = list[i]!;
      if (v === null || typeof v !== typeof key) continue;
      const c = compare(v, key);
      if (type > 0 ? c <= 0 : c >= 0) best = i;
      else break;
    }
    return best;
  }
}

/** The cached value as it should appear in the file, or null when it cannot be computed. */
export function computeCell(ev: Evaluator, sheet: string, r: number, c: number): Scalar | undefined {
  try {
    return ev.cell(sheet, r, c);
  } catch {
    // NotComputable, but also syntax Kontor does not parse (external references, …): no cache rather than a crash on save.
    return undefined;
  }
}

/** Write a cached result into a formula cell; returns true when the XML changed. */
function writeCache(sheet: Sheet, el: XmlElement, value: Scalar | undefined): boolean {
  const v = kid(el, "v");
  const t = el.getAttribute("t");
  if (value === undefined) {
    if (!v && !t) return false;
    sheet.edit();
    if (v) el.removeChild(v);
    el.removeAttribute("t");
    return true;
  }
  let type: string | null = null;
  let text: string;
  if (value === null) {
    // An empty result shows as 0 in Excel.
    text = "0";
  } else if (typeof value === "number") text = num(value);
  else if (typeof value === "boolean") {
    type = "b";
    text = value ? "1" : "0";
  } else if (isErr(value)) {
    type = "e";
    text = value.code;
  } else {
    type = "str";
    text = value;
  }
  if (v && t === type) {
    const old = textOf(v);
    if (old === text) return false;
    if (type === null && Math.abs(Number(old) - Number(text)) <= 1e-9 * Math.max(1, Math.abs(Number(text)))) return false;
  }
  sheet.edit();
  if (type) el.setAttribute("t", type);
  else el.removeAttribute("t");
  if (v) v.textContent = text;
  else el.insertBefore(mk(sheet.doc, "v", null, text), kid(el, "extLst"));
  return true;
}

/**
 * Refresh cached results of all formulas. Formulas on sheets Kontor changed lose an
 * uncomputable cache; on untouched sheets an uncomputable cache is left as Excel wrote it.
 */
export function recalc(book: Workbook): { computed: number; dropped: number } {
  const ev = new Evaluator(book);
  let computed = 0;
  let dropped = 0;
  for (const info of book.sheets()) {
    let sheet: Sheet;
    try {
      sheet = book.sheet(info.index);
    } catch {
      continue;
    }
    const touched = sheet.isDirty;
    for (const { row, col, el } of sheet.cells()) {
      const f = kid(el, "f");
      if (!f) continue;
      const ft = f.getAttribute("t");
      if (ft === "dataTable") continue;
      if (ft === "array") {
        if (touched && kid(el, "v")) {
          writeCache(sheet, el, undefined);
          dropped++;
        }
        continue;
      }
      const value = computeCell(ev, info.name, row, col);
      if (value === undefined && !touched) continue;
      if (value === undefined) dropped++;
      else computed++;
      writeCache(sheet, el, value);
    }
  }
  return { computed, dropped };
}

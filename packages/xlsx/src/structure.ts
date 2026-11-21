/** Tables (ListObjects), defined names, freeze panes and auto filters. */
import { KontorError, listSome } from "@kontor/core";
import { NS, xmlPart, type XmlElement } from "@kontor/opc";
import { z } from "zod";
import { cellName, parseCell, parseLocalRange, parseRange, qualified, rectName, type Rect } from "./addr.js";
import { formulaHooks } from "./cells.js";
import { normalizeFormula, tokenize, untokenize } from "./formula.js";
import { mergedRects, shiftGuards, shiftHooks, shiftRect } from "./layout.js";
import { op } from "./opdef.js";
import { RangeArg, SheetArg } from "./schema.js";
import type { Sheet } from "./sheet.js";
import { SHEETVIEW_ORDER, WORKSHEET_ORDER, X, ensureKid, insertOrdered, kid, kids, mk } from "./sml.js";
import { CT, XREL } from "./template.js";
import { workbookHooks, type TableMeta, type Workbook } from "./workbook.js";

// ── tables ──────────────────────────────────────────────────────────────────

export interface TableInfo extends TableMeta {
  id: number;
  el: XmlElement;
  sheetPart: string;
  relId: string;
}

export function tablesOf(book: Workbook): TableInfo[] {
  const out: TableInfo[] = [];
  const pkg = book.package;
  for (const info of book.sheets()) {
    if (!info.part || !pkg.hasPart(info.part)) continue;
    for (const rel of pkg.relsByType(info.part, XREL.table)) {
      if (!rel.partName || !pkg.hasPart(rel.partName)) continue;
      const el = pkg.getXml(rel.partName).documentElement!;
      const ref = parseLocalRange(el.getAttribute("ref") ?? "");
      if (!ref) continue;
      const cols = kid(el, "tableColumns");
      out.push({
        id: Number(el.getAttribute("id")),
        name: el.getAttribute("displayName") ?? el.getAttribute("name") ?? "",
        sheet: info.name,
        rect: ref,
        part: rel.partName,
        headerRows: el.getAttribute("headerRowCount") === "0" ? 0 : 1,
        totalsRows: Number(el.getAttribute("totalsRowCount") ?? 0),
        columns: cols ? kids(cols, "tableColumn").map((c) => c.getAttribute("name") ?? "") : [],
        el,
        sheetPart: info.part,
        relId: rel.id,
      });
    }
  }
  return out;
}

workbookHooks.tableIndex = (book) => new Map(tablesOf(book).map((t) => [t.name.toLowerCase(), t]));

const TOTALS: Record<string, number> = { average: 101, count: 103, countNums: 102, max: 104, min: 105, stdDev: 107, sum: 109, var: 110 };

const NAME_RE = /^[A-Za-z_\\][A-Za-z0-9_.\\]*$/;

function checkName(book: Workbook, name: string, what: "table" | "name"): void {
  if (!NAME_RE.test(name) || parseCell(name) || /^R\d*C\d*$/i.test(name) || name.length > 255) {
    throw new KontorError("invalid_name", `"${name}" is not a valid ${what} name`, "Use letters, digits, _ and . ; start with a letter or _ ; it must not look like a cell reference (e.g. Q1, R1C1).");
  }
  const lower = name.toLowerCase();
  if (tablesOf(book).some((t) => t.name.toLowerCase() === lower)) throw new KontorError("duplicate_name", `a table named "${name}" exists`);
  if (what === "table" && book.definedNames().some((d) => d.name.toLowerCase() === lower)) throw new KontorError("duplicate_name", `a defined name "${name}" exists`);
}

function escapeColumn(name: string): string {
  return name.replace(/(['#\[\]@])/g, "'$1");
}

/** Structured reference to the data of a column, e.g. Sales[Net Price]. */
export function columnRef(table: string, column: string): string {
  return `${table}[${/[\s'#\[\]@,:]/.test(column) ? `[${escapeColumn(column)}]` : escapeColumn(column)}]`;
}

export interface TableOptions {
  name?: string | undefined;
  style?: string | undefined;
  totals?: Record<string, string> | undefined;
  totalsLabel?: string | undefined;
  bandedRows?: boolean | undefined;
  bandedColumns?: boolean | undefined;
  firstColumn?: boolean | undefined;
  filter?: boolean | undefined;
  columns?: string[] | undefined;
}

export function addTable(book: Workbook, sheet: Sheet, rect: Rect, o: TableOptions, warn: (m: string) => void): TableInfo {
  const pkg = book.package;
  const tables = tablesOf(book);
  for (const t of tables) {
    if (t.sheet === sheet.name && t.rect.r1 <= rect.r2 && rect.r1 <= t.rect.r2 && t.rect.c1 <= rect.c2 && rect.c1 <= t.rect.c2) throw new KontorError("overlapping_table", `${rectName(rect)} overlaps table ${t.name} (${rectName(t.rect)})`);
  }
  if (mergedRects(sheet).some((m) => m.r1 <= rect.r2 + 1 && rect.r1 <= m.r2 && m.c1 <= rect.c2 && rect.c1 <= m.c2)) throw new KontorError("merged_cells", `${rectName(rect)} contains merged cells; tables cannot`, "Unmerge first.");
  if (rect.r2 <= rect.r1 && !o.columns) throw new KontorError("invalid_range", "a table needs a header row and at least one data row");
  const id = Math.max(0, ...tables.map((t) => t.id)) + 1;
  const name = o.name ?? `Table${id}`;
  checkName(book, name, "table");
  // Header cells must hold the (unique) column names as text.
  const width = rect.c2 - rect.c1 + 1;
  if (o.columns && o.columns.length !== width) throw new KontorError("invalid_args", `columns has ${o.columns.length} names but the range is ${width} columns wide`);
  const names: string[] = [];
  for (let i = 0; i < width; i++) {
    const c = rect.c1 + i;
    let label = o.columns?.[i] ?? "";
    if (!o.columns) {
      const d = sheet.read(rect.r1, c);
      label = d.value === null ? "" : String(d.value);
      if (d.formula !== undefined) throw new KontorError("invalid_header", `header cell ${cellName(rect.r1, c)} holds a formula`, "Table headers must be constant text.");
    }
    label = label.trim() || `Column${i + 1}`;
    let unique = label;
    for (let k = 2; names.some((n) => n.toLowerCase() === unique.toLowerCase()); k++) unique = `${label}${k}`;
    if (unique !== label) warn(`duplicate header "${label}" renamed to "${unique}"`);
    names.push(unique);
    const cur = sheet.read(rect.r1, c);
    if (cur.kind !== "string" || cur.value !== unique) sheet.write(rect.r1, c, { kind: "string", value: unique });
  }
  // Formulas written before the table existed ([@Units]*[@Price]) now get the table name.
  for (let r = rect.r1 + 1; r <= rect.r2; r++) {
    for (let c = rect.c1; c <= rect.c2; c++) {
      const el = sheet.cell(r, c, false);
      const f = el ? sheet.read(r, c).formula : undefined;
      if (!f || !f.includes("[")) continue;
      const q = qualifyStructured(f, name);
      if (q.text !== f) sheet.write(r, c, { kind: "formula", text: q.text });
    }
  }
  let full = rect;
  const totals = o.totals ?? null;
  const doc = sheet.doc;
  if (totals) {
    full = { ...rect, r2: rect.r2 + 1 };
    for (const key of Object.keys(totals)) if (!names.some((n) => n.toLowerCase() === key.toLowerCase())) throw new KontorError("invalid_args", `totals: no column "${key}"`, `Columns: ${listSome(names)}`);
  }
  const tableEl = (() => {
    const cols = names.map((n, i) => {
      const fn = totals ? Object.entries(totals).find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1] : undefined;
      const attrs: Record<string, string | number> = { id: i + 1, name: n };
      let inner = "";
      if (fn) {
        if (TOTALS[fn] !== undefined) attrs.totalsRowFunction = fn;
        else {
          attrs.totalsRowFunction = "custom";
          inner = `<totalsRowFormula>${escXml(normalizeFormula(fn).text)}</totalsRowFormula>`;
        }
      } else if (totals && i === 0) attrs.totalsRowLabel = o.totalsLabel ?? "Total";
      const calc = calculatedFormula(sheet, rect, rect.c1 + i);
      if (calc) inner = `<calculatedColumnFormula>${escXml(calc)}</calculatedColumnFormula>` + inner;
      const a = Object.entries(attrs).map(([k, v]) => `${k}="${escXml(String(v))}"`).join(" ");
      return inner ? `<tableColumn ${a}>${inner}</tableColumn>` : `<tableColumn ${a}/>`;
    });
    const filter = o.filter === false ? "" : `<autoFilter ref="${rectName(rect)}"/>`;
    const style = `<tableStyleInfo name="${escXml(o.style ?? "TableStyleMedium2")}" showFirstColumn="${o.firstColumn ? 1 : 0}" showLastColumn="0" showRowStripes="${o.bandedRows === false ? 0 : 1}" showColumnStripes="${o.bandedColumns ? 1 : 0}"/>`;
    return xmlPart(
      `<table xmlns="${X}" id="${id}" name="${escXml(name)}" displayName="${escXml(name)}" ref="${rectName(full)}"${totals ? ` totalsRowCount="1"` : ` totalsRowShown="0"`}>${filter}<tableColumns count="${names.length}">${cols.join("")}</tableColumns>${style}</table>`,
    );
  })();
  const part = pkg.nextPartName("/xl/tables/table%d.xml");
  pkg.addPart(part, tableEl, CT.table);
  const relId = pkg.addRel(sheet.part, XREL.table, part);
  const root = sheet.edit();
  const parts = ensureKid(root, "tableParts", WORKSHEET_ORDER);
  const tp = mk(doc, "tablePart");
  tp.setAttributeNS(NS.r, "r:id", relId);
  parts.appendChild(tp);
  parts.setAttribute("count", String(kids(parts, "tablePart").length));
  // A sheet-level auto filter on the same cells would conflict with the table's own.
  const af = kid(root, "autoFilter");
  if (af) {
    const r = parseLocalRange(af.getAttribute("ref") ?? "");
    if (r && r.r1 <= full.r2 && full.r1 <= r.r2 && r.c1 <= full.c2 && full.c1 <= r.c2) {
      root.removeChild(af);
      const pos = book.info(sheet.name).index - 1;
      book.removeDefinedName("_xlnm._FilterDatabase", pos);
    }
  }
  if (totals) {
    const tr = full.r2;
    names.forEach((n, i) => {
      const c = rect.c1 + i;
      const fn = Object.entries(totals).find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1];
      if (fn && TOTALS[fn] !== undefined) sheet.write(tr, c, { kind: "formula", text: `SUBTOTAL(${TOTALS[fn]},${columnRef(name, n)})` });
      else if (fn) sheet.write(tr, c, { kind: "formula", text: normalizeFormula(fn).text });
      else if (i === 0) sheet.write(tr, c, { kind: "string", value: o.totalsLabel ?? "Total" });
    });
    const totalStyle = book.styles.apply(sheet.styleAt(tr, rect.c1), { font: { bold: true } });
    for (let c = rect.c1; c <= rect.c2; c++) {
      const s = sheet.styleAt(tr, c);
      sheet.setStyle(tr, c, s === 0 ? totalStyle : book.styles.apply(s, { font: { bold: true } }));
    }
  }
  return tablesOf(book).find((t) => t.part === part)!;
}

function escXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The common formula of a column's data cells when every cell has the same one (a calculated column). */
function calculatedFormula(sheet: Sheet, rect: Rect, c: number): string | null {
  let common: string | null = null;
  for (let r = rect.r1 + 1; r <= rect.r2; r++) {
    const f = sheet.read(r, c).formula;
    if (!f || !f.includes("[#This Row]")) return null;
    if (common === null) common = f;
    else if (f !== common) return null;
  }
  return common;
}

export function removeTable(book: Workbook, t: TableInfo, keepData: boolean): void {
  const pkg = book.package;
  const sheet = book.sheet(t.sheet);
  const root = sheet.edit();
  const parts = kid(root, "tableParts");
  if (parts) {
    for (const p of kids(parts, "tablePart")) if (p.getAttributeNS(NS.r, "id") === t.relId) parts.removeChild(p);
    if (!kids(parts, "tablePart").length) root.removeChild(parts);
    else parts.setAttribute("count", String(kids(parts, "tablePart").length));
  }
  pkg.removeRel(t.sheetPart, t.relId);
  pkg.removePart(t.part);
  // Structured references to the removed table become plain ranges.
  const dataRect = { ...t.rect, r1: t.rect.r1 + t.headerRows, r2: t.rect.r2 - t.totalsRows };
  book.rewriteFormulas((f) => {
    if (!f.toLowerCase().includes(t.name.toLowerCase() + "[")) return f;
    const toks = tokenize(f);
    for (const tok of toks) {
      if (tok.k !== "sref" || !tok.text.toLowerCase().startsWith(t.name.toLowerCase() + "[")) continue;
      const m = /\[([^\[\]]+)\]\]?$/.exec(tok.text);
      const col = m ? t.columns.findIndex((c) => c.toLowerCase() === m[1]!.replace(/'(.)/g, "$1").toLowerCase()) : -1;
      const rect = col >= 0 ? { ...dataRect, c1: t.rect.c1 + col, c2: t.rect.c1 + col } : dataRect;
      tok.text = qualified(t.sheet, rect, true);
    }
    return untokenize(toks);
  });
  if (!keepData) for (let r = t.rect.r1; r <= t.rect.r2; r++) for (let c = t.rect.c1; c <= t.rect.c2; c++) sheet.write(r, c, { kind: "empty" });
}

/** [@Col] -> Table[[#This Row],[Col]] and bare [Col] -> Table[Col] (the form files store). */
export function qualifyStructured(text: string, tableName: string | null): { text: string; unresolved: boolean } {
  if (!text.includes("[")) return { text, unresolved: false };
  const toks = tokenize(text);
  let changed = false;
  let unresolved = false;
  for (const t of toks) {
    if (t.k !== "sref") continue;
    const open = t.text.indexOf("[");
    let prefix = t.text.slice(0, open);
    let body = t.text.slice(open);
    if (!prefix) {
      if (!tableName) {
        unresolved = true;
        continue;
      }
      prefix = tableName;
    }
    const at = /^\[@(?:\[(.*)\]|(.*))\]$/s.exec(body);
    if (at) body = `[[#This Row],[${at[1] ?? at[2]}]]`;
    else if (body === "[@]") body = "[#This Row]";
    const next = prefix + body;
    if (next !== t.text) {
      t.text = next;
      changed = true;
    }
  }
  return { text: changed ? untokenize(toks) : text, unresolved };
}

formulaHooks.rewrite = (book, sheet, r, c, text) => {
  if (!text.includes("[")) return text;
  const table = tablesOf(book).find((t) => t.sheet === sheet.name && r >= t.rect.r1 && r <= t.rect.r2 && c >= t.rect.c1 && c <= t.rect.c2);
  return qualifyStructured(text, table?.name ?? null).text;
};

shiftGuards.push((book, sheet, axis, at, count) => {
  for (const t of tablesOf(book)) {
    if (t.sheet !== sheet.name) continue;
    if (axis === "col") {
      const hits = count > 0 ? at > t.rect.c1 && at <= t.rect.c2 : at <= t.rect.c2 && at - count - 1 >= t.rect.c1 && !(at <= t.rect.c1 && at - count - 1 >= t.rect.c2);
      if (hits) throw new KontorError("table_columns", `columns change inside table ${t.name} (${rectName(t.rect)})`, "Kontor does not add or remove table columns; insert columns outside the table or rebuild it.");
    } else if (count < 0) {
      const end = at - count - 1;
      const headerGone = t.headerRows && at <= t.rect.r1 && end >= t.rect.r1 && end < t.rect.r2;
      if (headerGone) throw new KontorError("table_header", `deleting rows ${at + 1}:${end + 1} would remove the header of table ${t.name}`);
    }
  }
});

shiftHooks.push((book, sheet, axis, at, count) => {
  const pkg = book.package;
  for (const t of tablesOf(book)) {
    if (t.sheet !== sheet.name) continue;
    const next = shiftRect(t.rect, axis, at, count);
    const el = pkg.editXml(t.part).documentElement!;
    if (!next) {
      removeTable(book, t, true);
      continue;
    }
    el.setAttribute("ref", rectName(next));
    const af = kid(el, "autoFilter");
    if (af) af.setAttribute("ref", rectName({ ...next, r2: next.r2 - t.totalsRows }));
  }
});

// ── defined names, freeze, filter ───────────────────────────────────────────

/** Absolute, sheet-qualified form of a range reference; other formulas pass through normalized. */
export function nameRef(book: Workbook, ref: string, sheet?: string | number): string {
  const text = ref.trim().replace(/^=/, "");
  try {
    const r = parseRange(text);
    const s = book.sheet(r.sheet ?? sheet);
    return qualified(s.name, r, true);
  } catch (e) {
    if (e instanceof KontorError && e.code === "sheet_not_found") throw e;
    return normalizeFormula(text).text;
  }
}

export function freeze(sheet: Sheet, rows: number, cols: number): void {
  const view = sheet.sheetView();
  sheet.edit();
  const old = kid(view, "pane");
  if (old) view.removeChild(old);
  for (const s of kids(view, "selection")) if (s.getAttribute("pane")) view.removeChild(s);
  if (rows === 0 && cols === 0) return;
  const pane = rows && cols ? "bottomRight" : rows ? "bottomLeft" : "topRight";
  const tl = cellName(rows, cols);
  insertOrdered(view, mk(sheet.doc, "pane", { xSplit: cols || undefined, ySplit: rows || undefined, topLeftCell: tl, activePane: pane, state: "frozen" }), SHEETVIEW_ORDER);
  // Selections without a pane attribute belong to the top-left pane; keep one for the active pane.
  for (const s of kids(view, "selection")) view.removeChild(s);
  if (rows && cols) {
    insertOrdered(view, mk(sheet.doc, "selection", { pane: "topRight" }), SHEETVIEW_ORDER);
    insertOrdered(view, mk(sheet.doc, "selection", { pane: "bottomLeft" }), SHEETVIEW_ORDER);
  }
  insertOrdered(view, mk(sheet.doc, "selection", { pane, activeCell: tl, sqref: tl }), SHEETVIEW_ORDER);
}

export function frozenAt(sheet: Sheet): { rows: number; cols: number } {
  const view = kid(kid(sheet.root, "sheetViews") ?? sheet.root, "sheetView");
  const pane = view ? kid(view, "pane") : null;
  if (!pane || (pane.getAttribute("state") !== "frozen" && pane.getAttribute("state") !== "frozenSplit")) return { rows: 0, cols: 0 };
  return { rows: Number(pane.getAttribute("ySplit") ?? 0), cols: Number(pane.getAttribute("xSplit") ?? 0) };
}

export const structureOps = [
  op({
    name: "table.add",
    description:
      'Turn a range (header row + data) into an Excel table with style, banding, filter buttons and an optional totals row (added below the range). Columns are addressed as Table[Column]; in formulas inside the table [@Column] means "this row".',
    schema: z.strictObject({
      range: RangeArg,
      sheet: SheetArg,
      name: z.string().optional().describe("Table name, e.g. Sales (default Table1, Table2, …)"),
      style: z.string().optional().describe("Built-in table style, e.g. TableStyleMedium2 (default), TableStyleLight1, TableStyleLight9, TableStyleMedium4"),
      columns: z.array(z.string()).optional().describe("Header names to write into the first row of the range"),
      totals: z.record(z.string(), z.string()).optional().describe('Totals row: { "Amount": "sum", "Price": "average", "Units": "=SUBTOTAL(109,Sales[Units])" }; functions: sum, average, count, countNums, max, min, stdDev, var'),
      totalsLabel: z.string().optional().describe('Label in the first column of the totals row (default "Total")'),
      bandedRows: z.boolean().optional(),
      bandedColumns: z.boolean().optional(),
      firstColumn: z.boolean().optional().describe("Emphasize the first column"),
      filter: z.boolean().optional().describe("Show filter buttons (default true)"),
    }),
    apply(ctx, a) {
      const { sheet, rect } = ctx.doc.range(a.range, a.sheet);
      const t = addTable(ctx.doc, sheet, rect, a, ctx.warn);
      return { table: t.name, sheet: t.sheet, range: rectName(t.rect), columns: t.columns };
    },
  }),
  op({
    name: "table.remove",
    description: "Remove a table definition; the cells keep their values (keepData true) or are cleared. Structured references become plain ranges.",
    schema: z.strictObject({ name: z.string().min(1), keepData: z.boolean().default(true) }),
    apply(ctx, a) {
      const t = tablesOf(ctx.doc).find((x) => x.name.toLowerCase() === a.name.toLowerCase());
      if (!t) throw new KontorError("table_not_found", `no table "${a.name}"`, `Tables: ${listSome(tablesOf(ctx.doc).map((x) => x.name))}`);
      removeTable(ctx.doc, t, a.keepData);
      return { removed: t.name };
    },
  }),
  op({
    name: "name.define",
    description: 'Define a name for a range or constant, e.g. { name: "TaxRate", ref: "Inputs!B3" }. Formulas can then use =Net*TaxRate. Scope: the workbook, or one sheet with "scope".',
    schema: z.strictObject({
      name: z.string().min(1),
      ref: z.string().min(1).describe('Range ("Inputs!B3", "A1:A20") or a formula/constant ("=0.19")'),
      sheet: SheetArg.describe("Sheet for unqualified ranges"),
      scope: z.union([z.string(), z.number().int()]).optional().describe("Sheet that owns a local name (default: workbook-wide)"),
      comment: z.string().optional(),
    }),
    apply(ctx, a) {
      const book = ctx.doc;
      if (!NAME_RE.test(a.name) || parseCell(a.name) || /^R\d*C\d*$/i.test(a.name)) throw new KontorError("invalid_name", `"${a.name}" is not a valid name`, "Start with a letter or _, no spaces, and it must not look like a cell (A1, R1C1).");
      if (tablesOf(book).some((t) => t.name.toLowerCase() === a.name.toLowerCase())) throw new KontorError("duplicate_name", `"${a.name}" is a table name`);
      const ref = nameRef(book, a.ref, a.sheet);
      const local = a.scope !== undefined ? book.info(a.scope).index - 1 : undefined;
      book.setDefinedName(a.name, ref, { localSheetId: local, comment: a.comment });
      book.valuesChanged = true;
      return { name: a.name, ref };
    },
  }),
  op({
    name: "name.remove",
    description: "Delete a defined name (formulas using it then show #NAME?).",
    schema: z.strictObject({ name: z.string().min(1), scope: z.union([z.string(), z.number().int()]).optional() }),
    apply(ctx, a) {
      const local = a.scope !== undefined ? ctx.doc.info(a.scope).index - 1 : undefined;
      if (!ctx.doc.removeDefinedName(a.name, local)) throw new KontorError("name_not_found", `no defined name "${a.name}"`, `Names: ${listSome(ctx.doc.definedNames().map((d) => d.name))}`);
      ctx.doc.valuesChanged = true;
      return { removed: a.name };
    },
  }),
  op({
    name: "freeze",
    description: 'Freeze header rows and/or leading columns so they stay visible while scrolling: { rows: 1 } or { at: "B2" } (rows above and columns left of B2). rows 0 and columns 0 unfreeze.',
    schema: z.strictObject({ sheet: SheetArg, rows: z.number().int().min(0).optional(), columns: z.number().int().min(0).optional(), at: z.string().optional() }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      let rows = a.rows ?? 0;
      let cols = a.columns ?? 0;
      if (a.at) {
        const c = parseCell(a.at);
        if (!c) throw new KontorError("invalid_ref", `"${a.at}" is not a cell`);
        rows = c.row;
        cols = c.col;
      }
      freeze(sheet, rows, cols);
      return { sheet: sheet.name, rows, columns: cols, topLeft: cellName(rows, cols) };
    },
  }),
  op({
    name: "filter.set",
    description: "Add filter buttons (AutoFilter) to a header row range, e.g. A1:F200. Tables have their own filter; use this for plain ranges. remove: true deletes it.",
    schema: z.strictObject({ sheet: SheetArg, range: RangeArg.optional(), remove: z.boolean().optional() }),
    apply(ctx, a) {
      const book = ctx.doc;
      const sheet = a.range ? book.range(a.range, a.sheet).sheet : book.sheet(a.sheet);
      const pos = book.info(sheet.name).index - 1;
      const root = sheet.edit();
      const old = kid(root, "autoFilter");
      if (old) root.removeChild(old);
      book.removeDefinedName("_xlnm._FilterDatabase", pos);
      if (a.remove) return { sheet: sheet.name, removed: !!old };
      if (!a.range) throw new KontorError("invalid_args", 'give "range" (or remove: true)');
      const { rect } = book.range(a.range, a.sheet);
      if (tablesOf(book).some((t) => t.sheet === sheet.name && t.rect.r1 <= rect.r2 && rect.r1 <= t.rect.r2 && t.rect.c1 <= rect.c2 && rect.c1 <= t.rect.c2)) {
        throw new KontorError("table_filter", "the range overlaps a table, which has its own filter buttons", 'Use table.add with filter: true instead.');
      }
      insertOrdered(root, mk(sheet.doc, "autoFilter", { ref: rectName(rect) }), WORKSHEET_ORDER);
      book.setDefinedName("_xlnm._FilterDatabase", qualified(sheet.name, rect, true), { localSheetId: pos, hidden: true });
      return { sheet: sheet.name, range: rectName(rect) };
    },
  }),
];

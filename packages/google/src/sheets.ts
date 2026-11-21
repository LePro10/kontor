/**
 * Google Sheets: session with named ranges as stable IDs, operations mapped to batchUpdate
 * requests and `inspectSpreadsheet` with the same text layout as `inspectWorkbook`.
 */
import { z } from "zod";
import { defineOp, KontorError, listSome, OpRegistry, type ExecuteOptions } from "@kontor/core";
import { API, type GoogleClient } from "./http.js";
import { sheetsRangeName } from "./ids.js";
import { applyOps, BatchSession, HEX, hexToRgb, type ApplyResult } from "./session.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface GridRange {
  sheetId: number;
  startRowIndex: number;
  endRowIndex?: number;
  startColumnIndex: number;
  endColumnIndex?: number;
}

interface SheetInfo {
  sheetId: number;
  title: string;
}

interface Mirror {
  sheets: SheetInfo[];
  named: Map<string, GridRange>;
}

const META_FIELDS =
  "spreadsheetId,properties(title,locale),sheets(properties(sheetId,title,index,hidden,gridProperties),charts(chartId),conditionalFormats(booleanRule(condition(type)),gradientRule(minpoint(type))),tables(name,range,columnProperties(columnName))),namedRanges";

export class SheetsSession extends BatchSession {
  spreadsheet: Json;
  sheets: SheetInfo[] = [];
  named = new Map<string, GridRange>();

  private constructor(
    readonly client: GoogleClient,
    readonly spreadsheetId: string,
  ) {
    super();
  }

  static async open(client: GoogleClient, spreadsheetId: string): Promise<SheetsSession> {
    const s = new SheetsSession(client, spreadsheetId);
    await s.reload();
    return s;
  }

  async reload(): Promise<void> {
    this.load(await this.client.get(`${API.sheets}/spreadsheets/${encodeURIComponent(this.spreadsheetId)}`, { query: { fields: META_FIELDS } }));
  }

  load(spreadsheet: Json): void {
    this.spreadsheet = spreadsheet;
    this.sheets = (spreadsheet.sheets ?? []).map((s: Json) => ({ sheetId: s.properties?.sheetId ?? 0, title: s.properties?.title ?? "" }));
    this.named = new Map((spreadsheet.namedRanges ?? []).map((n: Json) => [n.name, { startRowIndex: 0, startColumnIndex: 0, ...n.range, sheetId: n.range?.sheetId ?? 0 }]));
  }

  protected saveMirror(): Mirror {
    return { sheets: this.sheets.map((s) => ({ ...s })), named: new Map(this.named) };
  }

  protected loadMirror(state: unknown): void {
    const m = state as Mirror;
    this.sheets = m.sheets;
    this.named = m.named;
  }

  sheetTitle(sheetId: number): string {
    return this.sheets.find((s) => s.sheetId === sheetId)?.title ?? String(sheetId);
  }

  /** "B2", "Data!A1:C9", "'My sheet'!A:A", a named range or a kt: ID. */
  range(ref: string): GridRange {
    const named = this.named.get(ref) ?? (ref.startsWith("kt:") ? this.named.get(sheetsRangeName(ref)) : undefined);
    if (named) return { ...named };
    const known = `Named ranges: ${listSome([...this.named.keys()])}`;
    if (ref.startsWith("kt:")) throw new KontorError("id_not_found", `No named range for "${ref}" (looked for ${sheetsRangeName(ref)})`, known);
    // Columns have at most 3 letters (XFD); a lone column ("A") needs a colon ("A:A"), so "Revenu" is not a range.
    const m = /^(?:(?:'((?:[^']|'')+)'|([^!]+))!)?(\$?[A-Z]{0,3}\$?\d*)(?::(\$?[A-Z]{0,3}\$?\d*))?$/i.exec(ref.trim());
    if (!m || !m[3] || (!m[4] && !/\d$/.test(m[3])) || (m[4] !== undefined && !m[4])) {
      throw new KontorError("invalid_range", `"${ref}" is neither an A1 range nor a known named range`, known);
    }
    const title = m[1]?.replace(/''/g, "'") ?? m[2];
    const sheet = title === undefined ? this.sheets[0] : this.sheets.find((s) => s.title === title);
    if (!sheet) throw new KontorError("sheet_not_found", `Sheet "${title ?? ""}" not found`, `Sheets: ${listSome(this.sheets.map((s) => s.title))}`);
    const a = cellOf(m[3]);
    const b = m[4] ? cellOf(m[4]) : { row: a.row !== undefined ? a.row : undefined, col: a.col !== undefined ? a.col : undefined };
    const out: GridRange = { sheetId: sheet.sheetId, startRowIndex: a.row ?? 0, startColumnIndex: a.col ?? 0 };
    if (b.row !== undefined) out.endRowIndex = b.row + 1;
    if (b.col !== undefined) out.endColumnIndex = b.col + 1;
    return out;
  }

  protected async send(): Promise<unknown[]> {
    const res: Json = await this.client.post(`${API.sheets}/spreadsheets/${encodeURIComponent(this.spreadsheetId)}:batchUpdate`, { requests: this.requests });
    return res?.replies ?? [];
  }
}

function cellOf(a1: string): { row?: number; col?: number } {
  const m = /^\$?([A-Z]*)\$?(\d*)$/i.exec(a1)!;
  const out: { row?: number; col?: number } = {};
  if (m[1]) out.col = [...m[1].toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  if (m[2]) out.row = Number(m[2]) - 1;
  return out;
}

export function columnName(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function a1(range: GridRange, title: string): string {
  const q = /^[A-Za-z_][A-Za-z0-9_]*$/.test(title) ? title : `'${title.replace(/'/g, "''")}'`;
  const start = `${columnName(range.startColumnIndex)}${range.startRowIndex + 1}`;
  const end = range.endRowIndex !== undefined && range.endColumnIndex !== undefined ? `${columnName(range.endColumnIndex - 1)}${range.endRowIndex}` : "";
  return `${q}!${start}${end && end !== start ? ":" + end : ""}`;
}

// ── operations ──

const CellValue = z
  .union([z.number(), z.boolean(), z.string(), z.null(), z.strictObject({ text: z.string().describe("Literal text, even if it starts with =") })])
  .describe('number, boolean, text, null (clear), "=FORMULA" (en-US syntax) or { text } for literal text');

function cellData(v: z.output<typeof CellValue>): Json {
  if (v === null) return {};
  if (typeof v === "number") return { userEnteredValue: { numberValue: v } };
  if (typeof v === "boolean") return { userEnteredValue: { boolValue: v } };
  if (typeof v === "string") return { userEnteredValue: v.startsWith("=") ? { formulaValue: v } : { stringValue: v } };
  return { userEnteredValue: { stringValue: v.text } };
}

const Color = z.string().regex(HEX);
const NUMBER_TYPES = ["TEXT", "NUMBER", "PERCENT", "CURRENCY", "DATE", "TIME", "DATE_TIME", "SCIENTIFIC"] as const;

export const sheetsOps = new OpRegistry<SheetsSession>().register(
  defineOp({
    name: "cells.set",
    description: 'Write values and formulas into a block starting at a cell ("=..." is a formula).',
    schema: z.strictObject({ at: z.string().min(1).describe('Top-left cell, e.g. "B2", "Data!A1" or a named range / kt: ID'), values: z.array(z.array(CellValue)).min(1).describe("Rows of values") }),
    apply({ doc }, a) {
      const r = doc.range(a.at);
      doc.requests.push({
        updateCells: { start: { sheetId: r.sheetId, rowIndex: r.startRowIndex, columnIndex: r.startColumnIndex }, rows: a.values.map((row) => ({ values: row.map(cellData) })), fields: "userEnteredValue" },
      });
      const cols = Math.max(...a.values.map((r) => r.length));
      return { range: a1({ ...r, endRowIndex: r.startRowIndex + a.values.length, endColumnIndex: r.startColumnIndex + cols }, doc.sheetTitle(r.sheetId)) };
    },
  }),
  defineOp({
    name: "cells.format",
    description: "Format a range: font, colors, alignment, wrap, number format. Only the given properties change.",
    schema: z.strictObject({
      range: z.string().min(1),
      bold: z.boolean().optional(),
      italic: z.boolean().optional(),
      size: z.number().min(1).max(400).optional(),
      font: z.string().optional(),
      color: Color.optional(),
      background: Color.optional(),
      align: z.enum(["left", "center", "right"]).optional(),
      wrap: z.boolean().optional(),
      numberFormat: z.strictObject({ type: z.enum(NUMBER_TYPES).default("NUMBER"), pattern: z.string().optional().describe('e.g. "#,##0.00 €" or "0.0%"') }).optional(),
    }),
    apply({ doc }, a) {
      const format: Json = {};
      const fields: string[] = [];
      const text: Json = {};
      if (a.bold !== undefined) (text.bold = a.bold), fields.push("textFormat.bold");
      if (a.italic !== undefined) (text.italic = a.italic), fields.push("textFormat.italic");
      if (a.size !== undefined) (text.fontSize = a.size), fields.push("textFormat.fontSize");
      if (a.font) (text.fontFamily = a.font), fields.push("textFormat.fontFamily");
      if (a.color) (text.foregroundColorStyle = { rgbColor: hexToRgb(a.color) }), fields.push("textFormat.foregroundColorStyle");
      if (Object.keys(text).length) format.textFormat = text;
      if (a.background) (format.backgroundColorStyle = { rgbColor: hexToRgb(a.background) }), fields.push("backgroundColorStyle");
      if (a.align) (format.horizontalAlignment = a.align.toUpperCase()), fields.push("horizontalAlignment");
      if (a.wrap !== undefined) (format.wrapStrategy = a.wrap ? "WRAP" : "OVERFLOW_CELL"), fields.push("wrapStrategy");
      if (a.numberFormat) (format.numberFormat = { type: a.numberFormat.type, ...(a.numberFormat.pattern ? { pattern: a.numberFormat.pattern } : {}) }), fields.push("numberFormat");
      if (!fields.length) throw new KontorError("invalid_args", "Nothing to format", "Give at least one of bold, italic, size, font, color, background, align, wrap, numberFormat.");
      doc.requests.push({ repeatCell: { range: doc.range(a.range), cell: { userEnteredFormat: format }, fields: fields.map((f) => `userEnteredFormat.${f}`).join(",") } });
    },
  }),
  defineOp({
    name: "name.add",
    description: "Create a named range. kt: IDs become kt_<id> (Sheets only allows letters, digits and _).",
    schema: z.strictObject({ id: z.string().min(1).describe('kt: ID or a plain name like "Revenue"'), range: z.string().min(1).describe('A1 range, e.g. "Data!B2:B13"') }),
    apply({ doc }, a) {
      const name = a.id.startsWith("kt:") ? sheetsRangeName(a.id) : a.id;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new KontorError("invalid_name", `"${name}" is not a valid Sheets name`, "Letters, digits and underscores only.");
      if (doc.named.has(name)) throw new KontorError("duplicate_id", `Named range "${name}" exists already`);
      const range = doc.range(a.range);
      doc.requests.push({ addNamedRange: { namedRange: { name, range } } });
      doc.named.set(name, range);
      return { name };
    },
  }),
);

export function applySheets(session: SheetsSession, ops: readonly unknown[], options?: ExecuteOptions): Promise<ApplyResult> {
  return applyOps(session, ops, sheetsOps, options);
}

// ── inspect ──

export interface InspectSpreadsheetOptions {
  rows?: number;
  cols?: number;
  /** Only this sheet (1-based index or title). */
  sheet?: number | string;
}

function cellText(v: Json): string {
  const formula = v?.userEnteredValue?.formulaValue;
  const shown = v?.formattedValue ?? "";
  return formula ? `${shown} {${formula}}` : shown;
}

/** Same text layout as `inspectWorkbook`. Reads a window of rows × cols per sheet. */
export async function inspectSpreadsheet(session: SheetsSession, o: InspectSpreadsheetOptions = {}): Promise<string> {
  const maxRows = o.rows ?? 12;
  const maxCols = o.cols ?? 10;
  const s = session.spreadsheet ?? {};
  const all: Json[] = s.sheets ?? [];
  const chosen = all.filter((sh, i) => o.sheet === undefined || o.sheet === i + 1 || o.sheet === sh.properties?.title);
  const ranges = chosen.map((sh) => a1({ sheetId: 0, startRowIndex: 0, startColumnIndex: 0, endRowIndex: maxRows + 1, endColumnIndex: maxCols + 1 }, sh.properties?.title ?? ""));
  const data: Json = ranges.length
    ? await session.client.get(`${API.sheets}/spreadsheets/${encodeURIComponent(session.spreadsheetId)}`, {
        query: { includeGridData: true, ranges, fields: "sheets(properties(title),data(rowData(values(formattedValue,userEnteredValue))))" },
      })
    : { sheets: [] };
  const grids = new Map<string, Json[]>((data.sheets ?? []).map((sh: Json) => [sh.properties?.title, sh.data?.[0]?.rowData ?? []]));

  const out: string[] = [];
  out.push(`workbook: ${all.length} sheet(s), theme (google), locale ${s.properties?.locale ?? "?"}`);
  const names: Json[] = s.namedRanges ?? [];
  if (names.length) out.push(`names: ${names.map((n) => `${n.name}=${a1({ startRowIndex: 0, startColumnIndex: 0, ...n.range }, session.sheetTitle(n.range?.sheetId ?? 0))}`).join("; ")}`);
  for (const sh of chosen) {
    const p = sh.properties ?? {};
    const rows: Json[] = grids.get(p.title) ?? [];
    let lastRow = -1;
    let lastCol = -1;
    rows.forEach((r: Json, ri: number) => (r.values ?? []).forEach((v: Json, ci: number) => cellText(v) && ((lastRow = Math.max(lastRow, ri)), (lastCol = Math.max(lastCol, ci)))));
    const frozenR = p.gridProperties?.frozenRowCount ?? 0;
    const frozenC = p.gridProperties?.frozenColumnCount ?? 0;
    const charts = sh.charts?.length ?? 0;
    const flags = [p.hidden ? "hidden" : "", frozenR || frozenC ? `frozen ${columnName(frozenC)}${frozenR + 1}` : "", charts ? `${charts} chart(s)` : "", sh.conditionalFormats?.length ? `${sh.conditionalFormats.length} conditional format(s)` : ""].filter(Boolean);
    const used = lastRow >= 0 ? `A1:${columnName(Math.min(lastCol, maxCols - 1))}${Math.min(lastRow, maxRows - 1) + 1}${lastRow >= maxRows || lastCol >= maxCols ? "+" : ""}` : "empty";
    out.push(`\n[${(p.index ?? 0) + 1}] ${p.title}: ${used}${flags.length ? ` (${flags.join(", ")})` : ""}`);
    for (const t of sh.tables ?? []) out.push(`  table ${t.name} ${a1({ startRowIndex: 0, startColumnIndex: 0, ...t.range }, p.title).split("!")[1]}: ${(t.columnProperties ?? []).map((c: Json) => c.columnName).join(" | ")}`);
    if (lastRow < 0) continue;
    for (let r = 0; r <= Math.min(lastRow, maxRows - 1); r++) {
      const values: Json[] = rows[r]?.values ?? [];
      const cells: string[] = [];
      for (let c = 0; c <= Math.min(lastCol, maxCols - 1); c++) {
        const text = cellText(values[c]);
        cells.push(text.length > 40 ? text.slice(0, 39) + "…" : text);
      }
      out.push(`  ${r + 1}: ${cells.join(" | ")}`);
    }
    if (lastRow >= maxRows) out.push("  … more row(s)");
  }
  return out.join("\n");
}

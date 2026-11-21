/** The operation catalogue for workbooks. Every op: zod schema in, small JSON result out. */
import { KontorError, OpRegistry, execute as coreExecute, listThemes, type ExecuteOptions, type ExecuteResult } from "@kontor/core";
import { z } from "zod";
import { parseCell, rectName, splitSheet, type Rect } from "./addr.js";
import { clearRange, fillFormula, formatRange, writeBlock, type CellInputValue } from "./cells.js";
import { renameSheetInFormula } from "./formula.js";
import { op } from "./opdef.js";
import { CellInput, Color, FormatFields, RangeArg, RangesArg, SheetArg, type FormatArgs } from "./schema.js";
import { SHEETPR_ORDER, WORKSHEET_ORDER, ensureKid, insertOrdered, kid, kids } from "./sml.js";
import type { ColorInput } from "./styles.js";
import { checkSheetName, type Workbook } from "./workbook.js";

const themeNames = () => listThemes().map((t) => t.name);

/** Resolve one or several ranges (all strings may be qualified). */
export function ranges(book: Workbook, input: string | string[], sheet?: string | number): { sheet: ReturnType<Workbook["sheet"]>; rect: Rect }[] {
  return (Array.isArray(input) ? input : [input]).map((r) => book.range(r, sheet));
}

/** The top-left cell of "B2", "Sheet!B2" or "B2:D9". */
function anchor(book: Workbook, at: string, sheet?: string | number) {
  const { sheet: name, local } = splitSheet(at);
  const first = local.split(":")[0]!;
  const cell = parseCell(first);
  if (!cell) return book.range(at, sheet);
  return { sheet: book.sheet(name ?? sheet), rect: { r1: cell.row, c1: cell.col, r2: cell.row, c2: cell.col } };
}

function setTabColor(book: Workbook, sheetRef: string | number | undefined, color: string | { color: string; tint?: number | undefined } | null) {
  const sheet = book.sheet(sheetRef);
  const root = sheet.edit();
  const pr = ensureKid(root, "sheetPr", WORKSHEET_ORDER);
  const old = kid(pr, "tabColor");
  if (old) pr.removeChild(old);
  if (color !== null) insertOrdered(pr, book.styles.colorEl("tabColor", color as ColorInput), SHEETPR_ORDER);
  if (!pr.attributes.length && !pr.firstChild) root.removeChild(pr);
  return sheet;
}

export const coreOps = [
  // ── workbook ────────────────────────────────────────────────────────────
  op({
    name: "workbook.create",
    description: "Create a new workbook with a theme (colors, fonts, named cell styles) and locale-aware number formats. Must be the first operation on an empty workbook.",
    schema: z.strictObject({
      theme: z.string().optional().describe(`Theme: ${themeNames().join(", ")} (default swiss)`),
      lang: z.string().optional().describe("Language tag, e.g. en-US, de-DE"),
      locale: z.string().optional().describe("Locale for date and currency formats; default: lang"),
      currency: z.string().length(3).optional().describe("ISO currency code for the currency format, e.g. EUR"),
      sheets: z.array(z.string().min(1)).min(1).optional().describe('Initial sheet names (default ["Sheet1"])'),
      title: z.string().optional(),
      author: z.string().optional(),
      seed: z.number().int().optional().describe("Seed for archetype variation"),
    }),
    apply(ctx, a) {
      if (!ctx.doc.isEmpty) throw new KontorError("workbook_exists", "workbook.create only works on an empty workbook");
      ctx.doc.init(a);
      const d = ctx.doc.designOrDefault();
      return { theme: d.theme.name, font: d.font, sheets: ctx.doc.sheets().map((s) => s.name), locale: ctx.doc.locale };
    },
  }),

  // ── sheets ──────────────────────────────────────────────────────────────
  op({
    name: "sheet.add",
    description: "Add a worksheet. It becomes the active sheet (the default target of later operations) unless activate is false.",
    schema: z.strictObject({
      name: z.string().min(1),
      position: z.number().int().min(1).optional().describe("1-based tab position; default: last"),
      tabColor: Color.optional(),
      activate: z.boolean().default(true),
    }),
    apply(ctx, a) {
      const info = ctx.doc.addSheet(a.name, a.position);
      if (a.tabColor) setTabColor(ctx.doc, info.name, a.tabColor);
      if (a.activate) ctx.doc.setActive(ctx.doc.info(info.name));
      return { sheet: info.name, index: info.index };
    },
  }),
  op({
    name: "sheet.rename",
    description: "Rename a sheet. Formulas, defined names, validations, conditional formats and charts that refer to it are updated.",
    schema: z.strictObject({ sheet: z.union([z.string(), z.number().int()]), name: z.string().min(1) }),
    apply(ctx, a) {
      const book = ctx.doc;
      const info = book.info(a.sheet);
      checkSheetName(a.name);
      if (book.sheets().some((s) => s.part !== info.part && s.name.toLowerCase() === a.name.toLowerCase())) throw new KontorError("duplicate_sheet", `a sheet named "${a.name}" already exists`);
      const old = info.name;
      book.rewriteFormulas((f) => renameSheetInFormula(f, old, a.name));
      book.root(true);
      info.el.setAttribute("name", a.name);
      return { sheet: a.name, previous: old };
    },
  }),
  op({
    name: "sheet.move",
    description: "Move a sheet to another tab position.",
    schema: z.strictObject({ sheet: z.union([z.string(), z.number().int()]), position: z.number().int().min(1) }),
    apply(ctx, a) {
      const book = ctx.doc;
      const all = book.sheets();
      const info = book.info(a.sheet);
      const from = info.index - 1;
      const to = Math.min(all.length - 1, a.position - 1);
      if (from === to) return { sheet: info.name, index: info.index };
      const parent = info.el.parentNode!;
      book.root(true);
      parent.removeChild(info.el);
      const rest = kids(parent as never, "sheet");
      parent.insertBefore(info.el, rest[to] ?? null);
      // localSheetId and tab indexes refer to positions.
      book.remapLocalSheetIds((i) => {
        if (i === from) return to;
        if (from < to && i > from && i <= to) return i - 1;
        if (from > to && i >= to && i < from) return i + 1;
        return i;
      });
      return { sheet: info.name, index: to + 1 };
    },
  }),
  op({
    name: "sheet.remove",
    description: "Delete a sheet and the parts only it uses (tables, drawings, comments). Formulas that referred to it show #REF!.",
    schema: z.strictObject({ sheet: z.union([z.string(), z.number().int()]) }),
    apply(ctx, a) {
      const book = ctx.doc;
      const info = book.info(a.sheet);
      const name = info.name;
      book.rewriteFormulas((f) => (f.includes("!") ? dropSheetRefs(f, name) : f));
      book.removeSheet(book.info(name));
      return { removed: name, sheets: book.sheets().map((s) => s.name) };
    },
  }),
  op({
    name: "sheet.setTabColor",
    description: "Set (or with null remove) the color of a sheet tab.",
    schema: z.strictObject({ sheet: SheetArg, color: z.union([Color, z.null()]) }),
    apply(ctx, a) {
      return { sheet: setTabColor(ctx.doc, a.sheet, a.color as never).name };
    },
  }),
  op({
    name: "sheet.setVisibility",
    description: 'Show or hide a sheet. "veryHidden" sheets can only be shown again by a program.',
    schema: z.strictObject({ sheet: z.union([z.string(), z.number().int()]), state: z.enum(["visible", "hidden", "veryHidden"]) }),
    apply(ctx, a) {
      const book = ctx.doc;
      const info = book.info(a.sheet);
      if (a.state !== "visible" && !book.sheets().some((s) => s.part !== info.part && s.state === "visible")) {
        throw new KontorError("last_sheet", `"${info.name}" is the last visible sheet`, "At least one sheet must stay visible.");
      }
      book.root(true);
      if (a.state === "visible") info.el.removeAttribute("state");
      else info.el.setAttribute("state", a.state);
      if (a.state !== "visible" && book.activeIndex() === info.index - 1) {
        const next = book.sheets().find((s) => s.state === "visible");
        if (next) book.setActive(next);
      }
      return { sheet: info.name, state: a.state };
    },
  }),
  op({
    name: "sheet.activate",
    description: "Make a sheet the active tab (shown when the file opens, default target of later operations).",
    schema: z.strictObject({ sheet: z.union([z.string(), z.number().int()]) }),
    apply(ctx, a) {
      const info = ctx.doc.info(a.sheet);
      ctx.doc.setActive(info);
      return { sheet: info.name };
    },
  }),
  op({
    name: "sheet.setView",
    description: "View options of a sheet: gridlines, row/column headings, zoom. Dashboards and reports usually hide gridlines.",
    schema: z.strictObject({
      sheet: SheetArg,
      gridlines: z.boolean().optional(),
      headings: z.boolean().optional(),
      zoom: z.number().int().min(10).max(400).optional().describe("Percent"),
      showZeros: z.boolean().optional(),
    }),
    apply(ctx, a) {
      const sheet = ctx.doc.sheet(a.sheet);
      const view = sheet.sheetView();
      sheet.edit();
      const flag = (name: string, v: boolean | undefined) => {
        if (v === undefined) return;
        if (v) view.removeAttribute(name);
        else view.setAttribute(name, "0");
      };
      flag("showGridLines", a.gridlines);
      flag("showRowColHeaders", a.headings);
      flag("showZeros", a.showZeros);
      if (a.zoom !== undefined) {
        if (a.zoom === 100) view.removeAttribute("zoomScale");
        else view.setAttribute("zoomScale", String(a.zoom));
      }
      return { sheet: sheet.name };
    },
  }),

  // ── cells ───────────────────────────────────────────────────────────────
  op({
    name: "cells.set",
    description:
      'Write values with the top-left cell at "at": a 2D array of rows (or "value" for one cell). Strings starting with "=" are formulas (en-US syntax, "," separators); inside tables [@Col] works. ISO date strings become dates. Optional format/style for the written block.',
    schema: z.strictObject({
      at: z.string().min(1).describe('Top-left cell, e.g. "B2" or "Data!A1"'),
      sheet: SheetArg,
      values: z.array(z.array(CellInput)).min(1).optional().describe("Rows of values"),
      value: CellInput.optional().describe("A single value (instead of values)"),
      format: z.strictObject(FormatFields).optional().describe("Format applied to the written block"),
    }),
    apply(ctx, a) {
      const book = ctx.doc;
      if ((a.values === undefined) === (a.value === undefined)) throw new KontorError("invalid_args", 'give either "values" (2D array) or "value"');
      const { sheet, rect } = anchor(book, a.at, a.sheet);
      const rows = (a.values ?? [[a.value!]]) as CellInputValue[][];
      const written = writeBlock(book, sheet, rect.r1, rect.c1, rows, ctx.warn);
      if (a.format) formatRange(book, sheet, written, a.format as FormatArgs);
      return { sheet: sheet.name, range: rectName(written) };
    },
  }),
  op({
    name: "cells.fill",
    description: 'Fill a range with one formula written for its top-left cell; relative references move per row/column like Excel\'s fill handle. E.g. range "D2:D20", formula "=B2*C2".',
    schema: z.strictObject({ range: RangeArg, sheet: SheetArg, formula: z.string().min(1), format: z.strictObject(FormatFields).optional() }),
    apply(ctx, a) {
      const { sheet, rect } = ctx.doc.range(a.range, a.sheet);
      const n = fillFormula(ctx.doc, sheet, rect, a.formula, ctx.warn);
      if (a.format) formatRange(ctx.doc, sheet, rect, a.format as FormatArgs);
      return { sheet: sheet.name, range: rectName(rect), cells: n };
    },
  }),
  op({
    name: "cells.format",
    description: "Format ranges: number format (presets follow the locale), named style (Input, Calculation, Output, Header, Total, Note, Title), font, fill, borders, alignment, wrap. Formats are patched onto the existing ones and de-duplicated.",
    schema: z.strictObject({ range: RangesArg, sheet: SheetArg, ...FormatFields }),
    apply(ctx, a) {
      const { range, sheet: sheetArg, ...fmt } = a;
      let n = 0;
      const out: string[] = [];
      for (const { sheet, rect } of ranges(ctx.doc, range, sheetArg)) {
        n += formatRange(ctx.doc, sheet, rect, fmt as FormatArgs);
        out.push(`${sheet.name}!${rectName(rect)}`);
      }
      return { ranges: out, cells: n };
    },
  }),
  op({
    name: "cells.clear",
    description: 'Clear values (formats stay), formats (values stay) or both ("all").',
    schema: z.strictObject({ range: RangesArg, sheet: SheetArg, what: z.enum(["values", "formats", "all"]).default("values") }),
    apply(ctx, a) {
      let n = 0;
      for (const { sheet, rect } of ranges(ctx.doc, a.range, a.sheet)) n += clearRange(sheet, rect, a.what);
      return { cells: n };
    },
  }),
];

/** References to a removed sheet become #REF! (qualified names too). */
function dropSheetRefs(formula: string, sheet: string): string {
  return renameSheetInFormula(formula, sheet, "\u0000").replace(/(?:'\u0000'|\u0000)!(?:\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+|[A-Za-z_][\w.]*)/g, "#REF!");
}

export const xlsxOps = new OpRegistry<Workbook>();

/** Register feature ops (called once from index.ts with every module's list). */
export function registerOps(...lists: Parameters<OpRegistry<Workbook>["register"]>[0][][]): void {
  for (const list of lists) xlsxOps.register(...list);
}

/** Apply operations to a workbook. See `xlsxOps.describe()` for the catalogue. */
export function execute(book: Workbook, ops: readonly unknown[], options?: ExecuteOptions): ExecuteResult {
  return coreExecute(book, ops, xlsxOps, options);
}

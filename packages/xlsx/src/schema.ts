/** Shared zod schemas for workbook operations. */
import { z } from "zod";
import { PRESET_FORMATS } from "./design.js";

export const Color = z
  .union([z.string().min(1), z.strictObject({ color: z.string().min(1), tint: z.number().min(-1).max(1).optional() })])
  .describe('Hex "#RRGGBB", a theme role (text, muted, surface, accent1, accent2, accent3, white) or { color, tint } with tint -1..1 (positive = lighter)');

export const BorderStyleSchema = z.enum(["none", "thin", "medium", "thick", "dashed", "dotted", "double", "hair", "mediumDashed", "dashDot"]);

export const BorderSchema = z
  .union([
    BorderStyleSchema,
    z.strictObject({
      all: BorderStyleSchema.optional().describe("Every edge of every cell"),
      outline: BorderStyleSchema.optional().describe("Only around the range"),
      inner: BorderStyleSchema.optional().describe("Only between cells of the range"),
      top: BorderStyleSchema.optional(),
      bottom: BorderStyleSchema.optional(),
      left: BorderStyleSchema.optional(),
      right: BorderStyleSchema.optional(),
      color: Color.optional(),
    }),
  ])
  .describe('A style for the outline ("thin") or { all | outline | inner | top | bottom | left | right, color }');

export const FormatFields = {
  numberFormat: z.string().min(1).optional().describe(`Preset (${PRESET_FORMATS.join(", ")}) or an Excel format code such as "#,##0.0" or "0.0%". Presets follow the workbook locale.`),
  style: z.string().optional().describe("Named cell style applied first: Input, Calculation, Output, Header, Total, Note, Title (or any style in the file)"),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.union([z.boolean(), z.enum(["single", "double"])]).optional(),
  strike: z.boolean().optional(),
  fontSize: z.number().min(1).max(409).optional(),
  fontColor: Color.optional(),
  font: z.string().min(1).optional().describe("Font family; default is the theme body font"),
  fill: z.union([Color, z.literal("none")]).optional().describe('Solid background color or "none"'),
  border: BorderSchema.optional(),
  align: z.enum(["general", "left", "center", "right", "fill", "justify", "centerContinuous"]).optional(),
  valign: z.enum(["top", "center", "bottom", "justify"]).optional(),
  wrap: z.boolean().optional(),
  indent: z.number().int().min(0).max(15).optional(),
  rotation: z.number().int().min(0).max(180).optional().describe("Text rotation in degrees (0-90 up, 91-180 down)"),
  shrink: z.boolean().optional(),
  locked: z.boolean().optional().describe("Cell lock for sheet protection"),
};

export const FormatSchema = z.strictObject(FormatFields);
export type FormatArgs = z.output<typeof FormatSchema>;

export const CellInput = z
  .union([
    z.number(),
    z.string(),
    z.boolean(),
    z.null(),
    z.strictObject({ formula: z.string().min(1), array: z.string().optional().describe("Range of a legacy array formula (CSE), e.g. C2:C10") }),
    z.strictObject({ date: z.string().describe("ISO date or date-time, e.g. 2026-11-20 or 2026-11-20T09:30") }),
    z.strictObject({ text: z.string().describe("Literal text, even if it starts with = or looks like a date") }),
    z.strictObject({ error: z.enum(["#N/A", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#NULL!"]) }),
  ])
  .describe('Number, text, boolean, null (clear), "=FORMULA", { formula }, { date: "2026-11-20" } or { text }. ISO date strings become dates.');

export const SheetArg = z.union([z.string().min(1), z.number().int()]).optional().describe("Sheet name or 1-based index; default: the active sheet");

export const RangeArg = z.string().min(1).describe('A1 range ("B2:D9", "Data!A1:C20", "A:C", "2:4"), a defined name or a table name');

export const RangesArg = z.union([RangeArg, z.array(RangeArg).min(1)]);

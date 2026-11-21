/** zod building blocks shared by the operation schemas. Lengths are points unless a unit is given ("2.5cm", "25mm", "1in"). */
import { COLOR_ROLES, normalizeHex, type ColorRole } from "@kontor/core";
import { z } from "zod";

export const isRole = (v: string): v is ColorRole => (COLOR_ROLES as readonly string[]).includes(v);

export const Color = z
  .string()
  .refine((v) => isRole(v) || normalizeHex(v) !== null, { message: 'expected a theme role (text, muted, bg, surface, accent1..accent3) or a hex color "#RRGGBB"' })
  .describe('Theme role (text, muted, accent1..3, surface, bg) or hex "#RRGGBB". Prefer roles: they follow the theme.');

const UNIT: Record<string, number> = { pt: 1, cm: 72 / 2.54, mm: 72 / 25.4, in: 72 };

/** A length: number of points, or a string with unit. Parsed to points. */
export const Length = z
  .union([z.number(), z.string().regex(/^-?\d+(\.\d+)?\s*(pt|cm|mm|in)$/, 'expected a number of points or a length like "2.5cm", "25mm", "1in", "12pt"')])
  .transform((v) => {
    if (typeof v === "number") return v;
    const m = /^(-?\d+(?:\.\d+)?)\s*(pt|cm|mm|in)$/.exec(v)!;
    return Number(m[1]) * UNIT[m[2]!]!;
  })
  .describe('Length in points, or with unit: "2.5cm", "25mm", "1in"');

export const Align = z.enum(["left", "center", "right", "justify"]);

export const FIELD_TYPES = ["page", "pages", "sectionPages", "date", "title", "author", "filename"] as const;

const runProps = {
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  code: z.boolean().optional().describe("Monospaced inline code (character style Code)"),
  color: Color.optional(),
  size: z.number().min(1).max(400).optional().describe("Font size in points - direct formatting; prefer a paragraph style"),
  font: z.string().min(1).optional().describe('"heading", "body" (theme fonts) or a font family name'),
  baseline: z.enum(["super", "sub"]).optional(),
  style: z.string().min(1).optional().describe('Character style by name, e.g. "Strong", "Emphasis"'),
};

export const Run = z.union([
  z.string(),
  z.strictObject({
    text: z.string().optional(),
    ...runProps,
    link: z.string().min(1).optional().describe('URL, or "#bookmark" for a link inside the document'),
    footnote: z.string().min(1).optional().describe("Footnote attached after this run (supports inline markup)"),
    endnote: z.string().min(1).optional(),
    field: z.enum(FIELD_TYPES).optional().describe("Insert a field instead of text"),
    break: z.enum(["line", "page", "column"]).optional(),
  }),
]);

export const Text = z
  .union([z.string(), z.array(Run)])
  .describe('Text: a string with inline markup (**bold**, *italic*, `code`, [label](url), [^footnote text]; "\\n" = line break) or an array of runs ({ text, bold, italic, code, link, color, baseline, footnote, … })');

export const paraProps = {
  style: z.string().min(1).optional().describe('Paragraph style by name, e.g. "Normal", "Quote", "Subtitle", "Title", "Caption", "Code Block", or any style of the document'),
  align: Align.optional(),
  keepNext: z.boolean().optional().describe("Keep on the same page as the next paragraph"),
  pageBreakBefore: z.boolean().optional(),
  spaceBefore: z.number().min(0).max(400).optional().describe("Space before in points (direct formatting)"),
  spaceAfter: z.number().min(0).max(400).optional(),
  indent: z.number().min(0).max(400).optional().describe("Left indent in points"),
  hanging: z.number().min(0).max(400).optional().describe("Hanging indent in points: the first line starts this far left of the indent (label, tab, then aligned text)"),
  frame: z
    .strictObject({ x: Length, y: Length, width: Length, height: Length.optional() })
    .nullable()
    .optional()
    .describe('Fix the paragraph at a place on the sheet, measured from its top-left corner (e.g. the information block of a DIN letter: { x: "125mm", y: "50mm", width: "75mm" }); consecutive paragraphs with the same frame form one block. null removes it.'),
  tabs: z
    .array(z.strictObject({ pos: z.union([Length, z.literal("right")]), align: z.enum(["left", "center", "right", "decimal"]).default("left"), leader: z.enum(["none", "dot"]).optional() }))
    .optional()
    .describe('Tab stops for "\\t" in the text; pos "right" = the right text margin (e.g. a date at the end of the line)'),
};

const targetShape = {
  id: z.string().min(1).optional().describe('Stable block id, e.g. "kt:intro"; with paragraph/table: the n-th one inside that tagged group'),
  index: z.number().int().optional().describe("1-based block index from inspect (-1 = last block)"),
  heading: z.string().min(1).optional().describe('Heading text or outline number ("2.3"); alone it addresses the heading itself'),
  paragraph: z.number().int().min(1).optional().describe("With heading: the n-th paragraph directly below that heading. With id: the n-th paragraph inside that group"),
  table: z.number().int().min(1).optional().describe("The n-th table below the heading, or of the whole document when no heading is given"),
  path: z.string().min(1).optional().describe('Path from inspect: "2.3" (heading), "2.3/p4" (4th paragraph of section 2.3), "2/t1" (table), "p2" (before the first heading)'),
};

/** Target fields spread into operations that act on one existing block. */
export const target = targetShape;

/** A block reference used for positions: id or path as string, or a target object. */
export const BlockRef = z
  .union([z.string().min(1), z.strictObject(targetShape)])
  .describe('Block reference: an id ("kt:intro", inside a group "kt:body/p2"), a path ("2.3/p4") or { id | index | heading (+ paragraph/table) | path }');

/** Where a new block goes. Default: the end of the document. */
export const position = {
  after: BlockRef.optional().describe("Insert after this block"),
  before: BlockRef.optional().describe("Insert before this block"),
  endOf: BlockRef.optional().describe("Insert at the end of this section (a heading) or inside this tagged group"),
};

export const newId = z.string().min(1).optional().describe('Stable id for later edits ("intro" becomes "kt:intro"); stored as a content control tag');

export type RunInput = z.infer<typeof Run>;
export type TextInput = z.infer<typeof Text>;

/** zod building blocks shared by the operation schemas. Lengths are points (slide = 960 x 540 pt at 16:9). */
import { z } from "zod";
import { isColor } from "./color.js";

/** The seven steps of the type scale, followed by the names of the first release (still accepted, mapped onto the scale). */
export const TEXT_STYLE_NAMES = ["display", "title", "heading", "lead", "body", "small", "note", "h1", "h2", "h3", "caption", "kicker", "kpi", "quote"] as const;

export const Color = z
  .string()
  .refine(isColor, { message: 'expected a theme role (text, muted, bg, surface, accent1..accent6, link) or a hex color "#RRGGBB"' })
  .describe('Theme role (text, muted, bg, surface, accent1..3) or hex "#RRGGBB". Prefer roles: they follow the theme.');

const Alpha = z.number().min(0).max(1);

export const Fill = z
  .union([
    z.literal("none"),
    Color,
    z.strictObject({ color: Color, alpha: Alpha.optional() }),
    z.strictObject({
      gradient: z.strictObject({
        angle: z.number().default(90).describe("Direction in degrees: 0 = left to right, 90 = top to bottom"),
        stops: z.array(z.strictObject({ pos: z.number().min(0).max(1), color: Color, alpha: Alpha.optional() })).min(2),
      }),
    }),
  ])
  .describe('Fill: "none", a color, { color, alpha } or { gradient: { angle, stops } }');

export const Line = z
  .union([
    z.literal("none"),
    z.strictObject({
      color: Color.optional(),
      alpha: Alpha.optional(),
      width: z.number().positive().max(100).optional().describe("Stroke width in points"),
      dash: z.enum(["solid", "dash", "dot", "dashDot"]).optional(),
      cap: z.enum(["flat", "round"]).optional(),
      head: z.enum(["none", "arrow", "triangle", "oval"]).optional(),
      tail: z.enum(["none", "arrow", "triangle", "oval"]).optional(),
    }),
  ])
  .describe('Outline: "none" or { color, width, dash, head, tail }');

export const Shadow = z
  .union([
    z.literal("none"),
    // true = the soft default shadow, false = none (what an agent tries first).
    z.boolean().transform((on): "none" | Record<string, never> => (on ? {} : "none")),
    z.strictObject({ color: Color.optional(), alpha: Alpha.optional(), blur: z.number().min(0).optional(), distance: z.number().min(0).optional(), angle: z.number().optional() }),
  ])
  .describe('Drop shadow: true (soft default), "none" or { color, alpha, blur, distance, angle }');

export const Align = z.enum(["left", "center", "right", "justify"]);
export const VAlign = z.enum(["top", "middle", "bottom"]);
export const TextStyleName = z.enum(TEXT_STYLE_NAMES).describe("Step of the type scale: display, title, heading, lead, body, small, note. (h1, h2, h3, caption, kicker, kpi, quote are old names for these steps.)");

const runProps = {
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  color: Color.optional(),
  size: z.number().min(1).max(400).optional().describe("Font size in points"),
  font: z.string().min(1).optional().describe('"heading", "body" (theme fonts) or a font family name'),
  tracking: z.number().min(-20).max(50).optional().describe("Letter spacing in points"),
  upper: z.boolean().optional().describe("Render in capitals (text itself is kept as typed)"),
};

export const Run = z.union([
  z.string(),
  z.strictObject({
    text: z.string(),
    ...runProps,
    link: z.string().min(1).optional().describe("URL the run links to"),
    baseline: z.enum(["super", "sub"]).optional(),
  }),
]);

const paraProps = {
  align: Align.optional(),
  lineHeight: z.number().min(0.5).max(3).optional().describe("Line spacing as a multiple of single spacing"),
  spaceBefore: z.number().min(0).max(200).optional().describe("Space before the paragraph in points"),
  spaceAfter: z.number().min(0).max(200).optional(),
  bulletColor: Color.optional().describe("Color of bullet glyphs / list numbers (default accent1)"),
};

export const Paragraph = z.union([
  z.string(),
  z.strictObject({
    text: z.string().optional().describe("Paragraph text; supports **bold**, *italic* and [label](url)"),
    runs: z.array(Run).optional().describe("Explicit runs instead of text"),
    level: z.number().int().min(0).max(8).optional().describe("Indent level (0 = top)"),
    bullet: z.union([z.boolean(), z.literal("number"), z.string().min(1).max(2)]).optional().describe('true = theme bullet, "number" = 1. 2. 3., or a custom bullet character'),
    style: TextStyleName.optional(),
    ...paraProps,
    ...runProps,
  }),
]);

export const Text = z
  .union([z.string(), z.array(Paragraph)])
  .describe('Text: a string (newline = new paragraph; **bold**, *italic*, [label](url)) or an array of paragraphs (string or { text | runs, level, bullet, … })');

/** Shape-level text defaults. */
export const textDefaults = {
  style: TextStyleName.optional(),
  ...runProps,
  ...paraProps,
  bullets: z.union([z.boolean(), z.literal("number")]).optional().describe("Turn every paragraph into a list item"),
};

export const SlideRefSchema = z.union([z.number().int(), z.string().min(1)]).describe('Slide: 1-based index (-1 = last) or slide key (e.g. "intro")');

export const target = {
  id: z.string().min(1).optional().describe('Stable shape id, e.g. "kt:s1.title"'),
  slide: SlideRefSchema.optional().describe("Narrows the id lookup to one slide; required with shapeId"),
  shapeId: z.number().int().positive().optional().describe("Numeric drawing id from inspect, for shapes without a kt: id"),
};

export const box = {
  x: z.number().optional().describe("Left edge in points"),
  y: z.number().optional().describe("Top edge in points"),
  w: z.number().positive().optional().describe("Width in points"),
  h: z.number().positive().optional().describe("Height in points"),
  col: z.number().int().min(1).max(12).optional().describe("Alternative to x: 1-based start column of the theme's 12-column grid"),
  span: z.number().int().min(1).max(12).optional().describe("Alternative to w: number of grid columns"),
};

export type RunInput = z.infer<typeof Run>;
export type ParagraphInput = z.infer<typeof Paragraph>;
export type TextInput = z.infer<typeof Text>;
export type FillInputT = z.infer<typeof Fill>;

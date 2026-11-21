/** The operation catalogue for Word documents. Every op: zod schema in, small JSON result out. */
import { KontorError, OpRegistry, defineOp, execute as coreExecute, type ExecuteOptions, type ExecuteResult, type OpContext } from "@kontor/core";
import { z } from "zod";
import { hasTarget, listBlocks, paragraphOf, resolveBlock, resolveInsertion, tableOf, unwrapSdt, type Block, type PositionInput, type TargetInput } from "./blocks.js";
import { addBookmark, checkBookmarkName, crossRefField, ensureHiddenBookmark } from "./bookmarks.js";
import { addChart } from "./charts.js";
import { addImage } from "./figures.js";
import { addComment, pruneComments, removeComments } from "./comments.js";
import { addGroup, addHeading, addList, addPageBreak, addParagraph, addTable, blockRef, moveBlock, placed, removeBlock, resolveTabs, type ListItemInput } from "./content.js";
import { resolveThemeOption, type Document } from "./document.js";
import { fieldCode, simpleField } from "./fields.js";
import { setHeadingNumbering } from "./lists.js";
import { addNote, noteReferenceRun, pruneNotes } from "./notes.js";
import { deleteText, inlinePoint, insertText, markDeleted, markParagraphMark, settleRevisions, liveRuns } from "./revisions.js";
import { BlockRef, Color, FIELD_TYPES, Length, Text, newId, paraProps, position, target } from "./schema.js";
import { addSection, listSections, sectionByIndex, updateSection, type SectionOptions } from "./sections.js";
import { applyTheme } from "./theme.js";
import { addRow, mergeCells, removeRow, setCell } from "./table.js";
import { TEMPLATE_NAMES, templateOps } from "./templates/index.js";
import { addToc, tocBlocks, updateToc } from "./toc.js";
import { applyParaProps, buildParagraph, envFor, replaceParagraphText, toSpecs } from "./text.js";

const op = <S extends z.ZodType>(def: Parameters<typeof defineOp<Document, S>>[0]) => defineOp<Document, S>(def);

const ThemeOption = z
  .union([
    z.string(),
    z.strictObject({
      base: z.string().optional(),
      colors: z.strictObject({ bg: Color, surface: Color, text: Color, muted: Color, accent1: Color, accent2: Color, accent3: Color }).partial().optional(),
      fonts: z.strictObject({ heading: z.string(), body: z.string() }).partial().optional(),
    }),
  ])
  .describe('Theme name (editorial, swiss, midnight, terra, atelier, campus, …), "auto" (a light theme picked from topic or title) or { base, colors: { accent1: "#0055FF", … }, fonts: { heading, body } }');

const Margins = z
  .strictObject({ top: Length, right: Length, bottom: Length, left: Length, header: Length.describe("Distance of the header from the top edge"), footer: Length.describe("Distance of the footer from the bottom edge") })
  .partial()
  .describe('Page margins, e.g. { left: "25mm", right: "20mm" }; header/footer: their distance from the sheet edge');

const HeaderFooter = z
  .union([z.string(), z.strictObject({ left: z.string().optional(), center: z.string().optional(), right: z.string().optional() })])
  .nullable()
  .describe('Header/footer line: a string or { left, center, right }. Fields: {page}, {pages}, {date}, {title}. "" = empty, null = remove (inherit from the previous section)');

const sectionProps = {
  marks: z
    .union([z.enum(["din-a", "din-b"]), z.array(Length).max(6)])
    .nullable()
    .optional()
    .describe('Fold and punch marks on the left sheet edge of the first page (needs a first-page header, set with differentFirstPage): "din-b" = 105 / 210 mm fold, 148.5 mm punch; "din-a" = 87 / 192 mm, 148.5 mm; or positions from the top edge. null removes them.'),
  paper: z.enum(["a4", "letter"]).optional(),
  orientation: z.enum(["portrait", "landscape"]).optional(),
  margins: Margins.optional(),
  columns: z
    .union([z.number().int().min(1).max(6), z.strictObject({ count: z.number().int().min(1).max(6), gap: Length.optional(), separator: z.boolean().optional() })])
    .optional()
    .describe("Number of text columns, or { count, gap, separator }"),
  header: HeaderFooter.optional(),
  headerFirst: HeaderFooter.optional().describe("Header of the first page of the section (turns on a different first page)"),
  headerEven: HeaderFooter.optional().describe("Header of even pages (turns on different odd and even pages for the document)"),
  footer: HeaderFooter.optional(),
  footerFirst: HeaderFooter.optional(),
  footerEven: HeaderFooter.optional(),
  differentFirstPage: z.boolean().optional().describe("First page without the regular header/footer"),
  pageNumberStart: z.number().int().min(0).optional().describe("Restart page numbering at this number"),
  pageNumberFormat: z.enum(["decimal", "lowerRoman", "upperRoman", "lowerLetter", "upperLetter"]).optional(),
  verticalAlign: z.enum(["top", "center", "bottom"]).optional().describe("Vertical position of the text on the page (title pages)"),
};

const Cell = z.union([
  Text,
  z.strictObject({ text: Text, align: z.enum(["left", "center", "right"]).optional(), valign: z.enum(["top", "center", "bottom"]).optional(), fill: Color.optional(), bold: z.boolean().optional() }),
]);

const ListItem: z.ZodType<ListItemInput> = z.lazy(() =>
  z.union([z.string(), z.strictObject({ text: Text, level: z.number().int().min(0).max(8).optional(), items: z.array(ListItem).optional() })]),
);

const listProps = {
  items: z.array(ListItem).min(1).describe('Items: strings or { text, items: [nested…] }'),
  kind: z.enum(["bullet", "number"]).default("bullet"),
  format: z.enum(["decimal", "lowerLetter", "upperLetter", "lowerRoman", "upperRoman"]).optional().describe("Number format of the first level"),
  start: z.number().int().min(0).optional().describe("First number (default 1). Every numbered list restarts unless continue is set."),
  continue: z.boolean().optional().describe("Continue the numbering of the previous numbered list"),
};

const tableProps = {
  rows: z.array(z.array(Cell)).min(1).describe("Rows of cells; a cell is text or { text, align, fill, bold }"),
  header: z.boolean().optional().describe("First row is the header (styled, repeated on every page). Default true."),
  widths: z.array(z.number().positive()).optional().describe("Column widths in points, or fractions that add up to 1. Default: fitted to the content."),
  align: z.array(z.enum(["left", "center", "right", "auto"])).optional().describe('Column alignment; "auto" right-aligns number columns'),
  style: z.string().optional().describe('"rules" (default: horizontal rules), "grid", "plain", or a table style of the document'),
  width: z.union([z.number().positive(), z.literal("content")]).optional().describe('Total width in points; default full text width, "content" = natural width'),
  caption: z.string().optional().describe('Caption above the table ("Table 1: …" with a SEQ field)'),
  source: z.string().optional().describe('Source line below the table, e.g. "Quelle: Stadtwerke, Zählerstände 2026" (Caption style)'),
  total: z.boolean().optional().describe("The last row is a total: bold, with a rule above it"),
};

const imageProps = {
  src: z.string().min(1).describe("Image file path or data: URI (PNG, JPEG, GIF)"),
  alt: z.string().optional().describe("Alternative text (describe what the image shows)"),
  width: z.union([Length, z.string().regex(/^\d+(\.\d+)?%$/)]).optional().describe('Width in points, with unit ("8cm") or as share of the text width ("60%"). The aspect ratio is always kept.'),
  height: Length.optional().describe("Maximum height; the image is scaled to fit, never distorted"),
  align: z.enum(["left", "center", "right"]).optional().describe("Alignment of an inline image (default center)"),
  caption: z.string().optional().describe('Caption below the image ("Figure 1: …" with a SEQ field)'),
};

const revisionMeta = {
  author: z.string().min(1).optional().describe('Author shown in Word (default "Kontor")'),
  date: z.string().optional().describe("ISO timestamp of the change (default now)"),
};

const ChartType = z.enum(["column", "bar", "line", "area", "pie", "donut"]);
const chartProps = {
  categories: z.array(z.string()).min(1).max(200).describe("Category labels (x axis, or slices of a pie)"),
  series: z.array(z.strictObject({ name: z.string(), values: z.array(z.number().finite().nullable()).describe("One number per category") })).min(1).max(12),
  highlight: z.union([z.string(), z.number().int().min(0)]).optional().describe("The series the figure is about (name or index): accent color, the others grey"),
  legend: z.boolean().optional().describe("Default: shown for several series and for pie/donut"),
  labels: z.boolean().optional().describe("Value labels on the data points"),
  stacked: z.boolean().optional(),
  numberFormat: z.string().optional().describe('Excel number format for axis and labels, e.g. "#,##0", "0 %"'),
  axisTitles: z.strictObject({ x: z.string().optional(), y: z.string().optional() }).optional().describe("Axis titles; give the unit here"),
  width: z.union([Length, z.string().regex(/^\d+(\.\d+)?%$/)]).optional().describe('Points or share of the text width: "100%" (default) or "50%"'),
  height: Length.optional().describe("Default: 45 % of the width"),
  caption: z.string().optional().describe('Caption below the chart ("Figure 1: …"); name the source and the date of the data'),
  alt: z.string().optional().describe("Alternative text: what the chart shows"),
};

const inline = {
  afterText: z.string().min(1).optional().describe("Place it directly after this text in the paragraph (default: at the end)"),
  occurrence: z.number().int().min(1).optional().describe("Which occurrence of the text (default 1)"),
};

const ContentBlock = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("heading"), text: Text, level: z.number().int().min(1).max(9).default(1), id: newId, pageBreakBefore: z.boolean().optional() }),
  z.strictObject({ type: z.literal("paragraph"), text: Text, id: newId, ...paraProps }),
  z.strictObject({ type: z.literal("list"), id: newId, ...listProps }),
  z.strictObject({ type: z.literal("table"), id: newId, ...tableProps }),
  z.strictObject({ type: z.literal("image"), id: newId, ...imageProps }),
  z.strictObject({ type: z.literal("chart"), kind: ChartType.describe("Chart type"), id: newId, ...chartProps }),
  z.strictObject({ type: z.literal("toc"), id: newId, title: z.string().nullable().optional(), levels: z.number().int().min(1).max(9).optional() }),
  z.strictObject({ type: z.literal("pageBreak") }),
]);
type ContentBlockT = z.infer<typeof ContentBlock>;

function pick(a: TargetInput): TargetInput {
  return { id: a.id, index: a.index, heading: a.heading, paragraph: a.paragraph, table: a.table, path: a.path };
}

function targetBlock(doc: Document, a: TargetInput): Block {
  doc.root(true);
  return resolveBlock(doc, pick(a));
}

/** Add one block of the bulk format (also used by the templates). */
export function addContentBlock(doc: Document, b: ContentBlockT, pos: { after?: unknown; before?: unknown; endOf?: unknown }, warn: (m: string) => void): { index: number; id: string | null; path: string } {
  const p = pos as PositionInput;
  switch (b.type) {
    case "heading":
      return addHeading(doc, { ...p, ...b });
    case "paragraph": {
      const { type: _t, ...rest } = b;
      return addParagraph(doc, { ...p, ...rest });
    }
    case "list":
      return addList(doc, { ...p, ...b });
    case "table":
      return addTable(doc, { ...p, ...b }, warn);
    case "image":
      return addImage(doc, { ...p, ...b }, warn);
    case "chart": {
      const { type: _t, kind, ...rest } = b;
      return addChart(doc, { ...p, ...rest, type: kind }, warn);
    }
    case "toc":
      return addToc(doc, { ...p, ...b });
    case "pageBreak":
      return addPageBreak(doc, p);
  }
}

/**
 * Run a template: its recipe is a list of ordinary operations that go through the same schemas
 * and the same code as operations sent by an agent (inside the running transaction).
 */
function applyTemplate(ctx: OpContext<Document>, name: string, content: Record<string, unknown>, variant: number | undefined): Record<string, unknown> {
  const recipe = templateOps(ctx.doc, name, content, { variant });
  for (const step of recipe.ops) {
    const { op: opName, ...args } = step;
    const def = docxOps.get(opName);
    const parsed = def?.schema.safeParse(args);
    if (!def || !parsed?.success) {
      const why = parsed?.error ? parsed.error.issues.map((i: { path: PropertyKey[]; message: string }) => `${i.path.map(String).join(".")}: ${i.message}`).join("; ") : "unknown operation";
      throw new KontorError("invalid_content", `template ${recipe.template}, step ${opName}: ${why}`, "Content blocks take the same arguments as content.add.");
    }
    def.apply(ctx, parsed.data);
  }
  return { template: recipe.template, variant: recipe.variant, variantName: recipe.variantName, ids: recipe.ids, blocks: listBlocks(ctx.doc).length };
}

export const docxOps: OpRegistry<Document> = new OpRegistry<Document>().register(
  // ── document ────────────────────────────────────────────────────────────
  op({
    name: "doc.create",
    description: `Create a new document with a complete style sheet from a theme. Must be the first operation on an empty document. "template" builds a ready structure with placeholder ids (${TEMPLATE_NAMES.join(", ")}).`,
    schema: z.strictObject({
      theme: ThemeOption.optional(),
      topic: z.string().max(300).optional().describe('What the document is about, in a few words. With theme "auto" Kontor picks a light theme that fits (default: the title)'),
      paper: z.enum(["a4", "letter"]).optional().describe("Default: letter for en-US/en-CA, otherwise a4"),
      landscape: z.boolean().optional(),
      margins: Margins.optional(),
      lang: z.string().optional().describe("Language tag, e.g. en-US, de-DE (proofing, date formats, caption labels)"),
      title: z.string().optional(),
      author: z.string().optional(),
      seed: z.number().int().optional().describe("Seed for template variation; same seed, same document"),
      hyphenation: z.boolean().optional().describe("Automatic hyphenation (useful with justified text and narrow columns)"),
      headingNumbers: z.boolean().optional().describe("Number headings 1, 1.1, 1.1.1 through the heading styles"),
      template: z.enum(TEMPLATE_NAMES as [string, ...string[]]).optional(),
      content: z.record(z.string(), z.unknown()).optional().describe("Content for the template; see the template's schema (describeTemplates)"),
      variant: z.number().int().min(0).optional().describe("Force a template variant instead of the seeded choice"),
    }),
    apply(ctx, a) {
      const doc = ctx.doc;
      if (!doc.isEmpty) throw new KontorError("document_exists", "doc.create only works on an empty document", "To restyle an existing document use doc.setTheme.");
      const { headingNumbers, template, content, variant, ...create } = a;
      // Letters, offers and invoices are set with DIN 5008 spacing.
      const kind = template && ["letter", "proposal", "offer", "invoice"].includes(template) ? "letter" : undefined;
      doc.init({ ...create, kind });
      if (headingNumbers) setHeadingNumbering(doc, true);
      const tokens = doc.tokens();
      const section = listSections(doc)[0]!;
      const out: Record<string, unknown> = { theme: doc.meta("kontor.theme"), paper: { width: Math.round(section.page.w), height: Math.round(section.page.h) }, textWidth: Math.round(section.textWidth), fonts: tokens.fonts };
      if (template) Object.assign(out, applyTemplate(ctx, template, content ?? {}, variant));
      else if (content) throw new KontorError("invalid_args", "content needs a template");
      return out;
    },
  }),
  op({
    name: "doc.setTheme",
    description: "Switch fonts, colors and the typographic styles of the document by rewriting the theme part and the Kontor-owned styles. Text that uses styles follows; direct formatting stays as it is.",
    schema: z.strictObject({ theme: ThemeOption }),
    apply(ctx, a) {
      const theme = resolveThemeOption(a.theme, ctx.doc.title);
      const res = applyTheme(ctx.doc, theme);
      if (listBlocks(ctx.doc).length > 0) ctx.warn("directly formatted text (explicit sizes, fonts, colors) keeps its formatting; everything set through styles follows the new theme");
      return { theme: theme.name, ...res };
    },
  }),
  op({
    name: "template.apply",
    description: `Fill an empty document with a template: ${TEMPLATE_NAMES.join(", ")}. Each one is a recipe of ordinary operations that leaves blocks with stable ids (e.g. kt:subject, kt:body).`,
    schema: z.strictObject({
      template: z.enum(TEMPLATE_NAMES as [string, ...string[]]),
      content: z.record(z.string(), z.unknown()).optional(),
      variant: z.number().int().min(0).optional(),
    }),
    apply(ctx, a) {
      if (listBlocks(ctx.doc).length > 0) throw new KontorError("document_not_empty", "template.apply needs a document without content", "Create a new document, or build the structure with content.add.");
      return applyTemplate(ctx, a.template, a.content ?? {}, a.variant);
    },
  }),

  // ── sections ────────────────────────────────────────────────────────────
  op({
    name: "section.add",
    description: "Insert a section break: everything after the position becomes a new section with its own page setup, columns, headers and footers. Default position: the end of the document.",
    schema: z.strictObject({
      ...position,
      ...sectionProps,
      type: z.enum(["nextPage", "continuous", "evenPage", "oddPage"]).default("nextPage").describe("How the new section starts"),
    }),
    apply(ctx, a) {
      const { after, before, endOf, ...options } = a;
      const s = addSection(ctx.doc, resolveInsertion(ctx.doc, { after, before, endOf }), options as SectionOptions);
      return { section: s.index, textWidth: Math.round(s.textWidth), landscape: s.landscape };
    },
  }),
  op({
    name: "sectionBreak.add",
    description: "Insert a plain section break that keeps the page setup (e.g. to restart page numbers or change columns later with section.update). Shortcut for section.add without options.",
    schema: z.strictObject({ ...position, type: z.enum(["nextPage", "continuous", "evenPage", "oddPage"]).default("nextPage") }),
    apply(ctx, a) {
      const { after, before, endOf, type } = a;
      const s = addSection(ctx.doc, resolveInsertion(ctx.doc, { after, before, endOf }), { type });
      return { section: s.index, textWidth: Math.round(s.textWidth), landscape: s.landscape };
    },
  }),
  op({
    name: "section.update",
    description: "Change page setup, columns, headers, footers or page numbering of a section. Page numbers are fields: use {page} and {pages} in header/footer text.",
    schema: z.strictObject({
      section: z.number().int().default(-1).describe("1-based section index (-1 = last). Default: the last section."),
      ...sectionProps,
      type: z.enum(["nextPage", "continuous", "evenPage", "oddPage"]).optional(),
    }),
    apply(ctx, a) {
      const { section, ...options } = a;
      const s = updateSection(ctx.doc, sectionByIndex(ctx.doc, section), options as SectionOptions);
      return { section: s.index, textWidth: Math.round(s.textWidth), landscape: s.landscape };
    },
  }),

  // ── content ─────────────────────────────────────────────────────────────
  op({
    name: "heading.add",
    description: 'Add a heading with a real heading style ("Heading 1" … "Heading 4"), so outline, navigation and the table of contents work.',
    schema: z.strictObject({ text: Text, level: z.number().int().min(1).max(9).default(1), id: newId, pageBreakBefore: z.boolean().optional().describe("Start on a new page"), ...position }),
    apply: (ctx, a) => addHeading(ctx.doc, a),
  }),
  op({
    name: "paragraph.add",
    description: "Add a paragraph. Formatting comes from the paragraph style; inline markup or runs add emphasis, links, code and footnotes.",
    schema: z.strictObject({ text: Text, id: newId, ...paraProps, ...position }),
    apply: (ctx, a) => addParagraph(ctx.doc, a),
  }),
  op({
    name: "paragraph.setText",
    description: "Replace the text of a paragraph or heading. Style and formatting are kept; comments stay attached.",
    schema: z.strictObject({ ...target, text: Text }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      if (block.kind !== "paragraph") {
        throw new KontorError("wrong_block_type", `paragraph.setText needs a single paragraph, but ${block.id ?? "block " + block.index} is a ${block.kind}`, block.kind === "table" ? "Use table.setCell." : "Address one paragraph by index or path.");
      }
      const p = paragraphOf(block, "paragraph.setText");
      if (replaceParagraphText(envFor(ctx.doc), p, toSpecs(a.text))) pruneNotes(ctx.doc);
      return blockRef(block);
    },
  }),
  op({
    name: "paragraph.update",
    description: "Change the style or paragraph formatting of a paragraph (e.g. turn it into a heading or a quote). Prefer styles over direct formatting.",
    schema: z.strictObject({ ...target, ...paraProps, level: z.number().int().min(1).max(9).optional().describe('Shortcut for style "Heading <level>"') }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      const p = paragraphOf(block, "paragraph.update");
      const { style, align, keepNext, pageBreakBefore, spaceBefore, spaceAfter, indent, hanging, level, tabs, frame } = a;
      applyParaProps(ctx.doc, p, { style: level !== undefined ? `heading ${level}` : style, align, keepNext, pageBreakBefore, spaceBefore, spaceAfter, indent, hanging, frame, tabs: resolveTabs(ctx.doc, tabs, p) });
      return placed(ctx.doc, block.el);
    },
  }),
  op({
    name: "paragraph.remove",
    description: "Remove a block: a paragraph, heading, table, or a tagged group such as a list or a figure with its caption.",
    schema: z.strictObject({ ...target, keepContent: z.boolean().optional().describe("Only drop the id (content control) and keep the content") }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      if (a.keepContent) {
        if (!block.id) throw new KontorError("invalid_args", "keepContent only applies to blocks with an id");
        unwrapSdt(block.el);
        return { removedId: block.id };
      }
      removeBlock(ctx.doc, block);
      pruneComments(ctx.doc);
      return { removed: block.id ?? block.path, blocks: listBlocks(ctx.doc).length };
    },
  }),
  op({
    name: "paragraph.move",
    description: "Move a block (paragraph, heading, table or tagged group) to another position.",
    schema: z.strictObject({ ...target, ...position }),
    apply(ctx, a) {
      const { after, before, endOf } = a;
      if (after === undefined && before === undefined && endOf === undefined) throw new KontorError("invalid_position", "give the new position: after, before or endOf");
      const block = targetBlock(ctx.doc, a);
      moveBlock(ctx.doc, block, { after, before, endOf });
      return placed(ctx.doc, block.el);
    },
  }),
  op({
    name: "list.add",
    description: "Add a real list (numbering definition in numbering.xml): bullets or numbers, nested through items. A numbered list restarts at 1 unless continue is set.",
    schema: z.strictObject({ ...listProps, id: newId.describe("Stable id for the whole list"), ...position }),
    apply: (ctx, a) => addList(ctx.doc, a),
  }),
  op({
    name: "table.add",
    description: "Add a table with a table style, fitted column widths and a header row that repeats on every page.",
    schema: z.strictObject({ ...tableProps, id: newId, ...position }),
    apply(ctx, a) {
      const { after, before, endOf } = a;
      return addContentBlock(ctx.doc, { type: "table", ...a } as ContentBlockT, { after, before, endOf }, ctx.warn);
    },
  }),
  op({
    name: "table.setCell",
    description: "Change one cell of a table: text, alignment, vertical alignment or fill. Rows and columns are 1-based; a merged cell is addressed by any column it covers.",
    schema: z.strictObject({
      ...target,
      row: z.number().int().describe("1-based row (-1 = last)"),
      col: z.number().int().min(1),
      text: Text.optional(),
      align: z.enum(["left", "center", "right"]).optional(),
      valign: z.enum(["top", "center", "bottom"]).optional(),
      fill: Color.nullable().optional().describe("Cell shading; null removes it"),
      bold: z.boolean().optional(),
    }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      const { row, col, text, align, valign, fill, bold } = a;
      setCell(ctx.doc, tableOf(block, "table.setCell"), row, col, { text, align, valign, fill, bold });
      pruneNotes(ctx.doc);
      return { ...blockRef(block), row, col };
    },
  }),
  op({
    name: "table.mergeCells",
    description: "Merge a rectangle of cells (gridSpan / vMerge). Text of the absorbed cells moves into the first cell.",
    schema: z.strictObject({ ...target, row: z.number().int().min(1), col: z.number().int().min(1), rowSpan: z.number().int().min(1).default(1), colSpan: z.number().int().min(1).default(1) }),
    apply(ctx, a) {
      if (a.rowSpan === 1 && a.colSpan === 1) throw new KontorError("invalid_args", "nothing to merge: give rowSpan and/or colSpan greater than 1");
      const block = targetBlock(ctx.doc, a);
      mergeCells(ctx.doc, tableOf(block, "table.mergeCells"), a.row, a.col, a.rowSpan, a.colSpan);
      return blockRef(block);
    },
  }),
  op({
    name: "table.addRow",
    description: "Add a row to a table. Cell formatting (alignment, borders) is copied from the neighbouring row.",
    schema: z.strictObject({ ...target, cells: z.array(Cell), position: z.number().int().optional().describe("1-based row position (default: append; -1 = before the last row)") }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      const row = addRow(ctx.doc, tableOf(block, "table.addRow"), a.cells, a.position);
      return { ...blockRef(block), row };
    },
  }),
  op({
    name: "table.removeRow",
    description: "Remove a row from a table.",
    schema: z.strictObject({ ...target, row: z.number().int().describe("1-based row (-1 = last)") }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      removeRow(tableOf(block, "table.removeRow"), a.row);
      pruneNotes(ctx.doc);
      return blockRef(block);
    },
  }),
  op({
    name: "image.add",
    description: "Add a picture: inline in its own paragraph (optionally with a numbered caption), or floating beside a paragraph with text wrapped around it. Never distorted.",
    schema: z.strictObject({
      ...imageProps,
      float: z.enum(["left", "right"]).optional().describe("Float beside the paragraph given in `anchor`, text wraps around"),
      anchor: BlockRef.optional().describe("With float or page: the paragraph the picture is anchored in"),
      page: z
        .strictObject({ x: Length, y: Length, width: Length, height: Length, focusY: z.number().min(0).max(1).optional().describe("Which part stays when the height is cropped: 0 top, 0.5 middle, 1 bottom") })
        .optional()
        .describe('Place the picture behind the text in a fixed box on the sheet, measured from its top-left corner, cropped to fill the box (cover photo bleeding off the edges), e.g. { x: 0, y: "148.5mm", width: "210mm", height: "148.5mm" }'),
      id: newId,
      ...position,
    }),
    apply: (ctx, a) => addImage(ctx.doc, a, ctx.warn),
  }),
  op({
    name: "chart.add",
    description: "Add a native chart as a figure in its own paragraph, with an optional numbered caption below. One series can be highlighted in the accent color; the others are grey.",
    schema: z.strictObject({ type: ChartType, ...chartProps, id: newId, ...position }),
    apply: (ctx, a) => addChart(ctx.doc, a, ctx.warn),
  }),
  op({
    name: "toc.add",
    description: "Add a table of contents: a real TOC field that Word refreshes when the file is opened, pre-filled with linked entries for the current headings.",
    schema: z.strictObject({
      title: z.string().nullable().optional().describe('Heading above the list; null for none (default "Contents" / "Inhalt" by language)'),
      levels: z.number().int().min(1).max(9).optional().describe("Deepest heading level (default 3)"),
      id: newId,
      ...position,
    }),
    apply: (ctx, a) => addToc(ctx.doc, a),
  }),
  op({
    name: "toc.update",
    description: "Rebuild the entries of the table of contents from the current headings (after headings were added, renamed or removed).",
    schema: z.strictObject({ ...target }),
    apply(ctx, a) {
      ctx.doc.root(true);
      const blocks = hasTarget(a) ? [resolveBlock(ctx.doc, pick(a))] : tocBlocks(ctx.doc);
      if (blocks.length === 0) throw new KontorError("block_not_found", "the document has no table of contents", "Add one with toc.add.");
      return { tocs: blocks.length, entries: blocks.reduce((n, b) => n + updateToc(ctx.doc, b), 0) };
    },
  }),
  op({
    name: "pageBreak.add",
    description: "Insert a page break. For a heading that should always start a page prefer heading.add with pageBreakBefore.",
    schema: z.strictObject({ ...position }),
    apply: (ctx, a) => addPageBreak(ctx.doc, a),
  }),
  op({
    name: "content.add",
    description: "Add several blocks in one call (heading, paragraph, list, table, image, toc, pageBreak), in order, at one position. Each block takes the same arguments as its own operation. With `id` the blocks become one tagged group; address its parts as \"kt:<id>/p2\" and append with endOf.",
    schema: z.strictObject({ blocks: z.array(ContentBlock), id: newId.describe("Wrap all blocks in one tagged group with this id"), ...position }),
    apply(ctx, a) {
      let pos: { after?: unknown; before?: unknown; endOf?: unknown } = { after: a.after, before: a.before, endOf: a.endOf };
      let group: Record<string, unknown> | undefined;
      if (a.id !== undefined) {
        group = { ...addGroup(ctx.doc, { id: a.id, after: a.after, before: a.before, endOf: a.endOf }) };
        pos = { endOf: group.id };
      } else if (a.blocks.length === 0) throw new KontorError("invalid_args", "content.add needs at least one block (an empty group needs an id)");
      const out: unknown[] = [];
      for (const b of a.blocks) {
        const res = addContentBlock(ctx.doc, b, pos, ctx.warn);
        out.push(res.id ? { index: res.index, id: res.id } : { index: res.index, path: res.path });
        // Chain: each block goes right after the previous one.
        if (!group && a.after !== undefined) pos = { after: { index: res.index } };
      }
      return group ? { ...group, added: out } : { added: out };
    },
  }),

  // ── notes, comments, changes ────────────────────────────────────────────
  ...(["footnote", "endnote"] as const).map((kind) =>
    op({
      name: `${kind}.add`,
      description: `Add ${kind === "footnote" ? "a footnote" : "an endnote"} to a paragraph: the reference mark goes after the given text (or at the end of the paragraph), the note text supports inline markup.`,
      schema: z.strictObject({ ...target, text: z.string().min(1).describe("Text of the note"), ...inline }),
      apply(ctx, a) {
        const block = targetBlock(ctx.doc, a);
        const p = paragraphOf(block, `${kind}.add`);
        const point = inlinePoint(p, { afterText: a.afterText, occurrence: a.occurrence });
        const id = addNote(ctx.doc, kind, a.text);
        point.parent.insertBefore(noteReferenceRun(ctx.doc, p.ownerDocument!, kind, id), point.before);
        return { ...blockRef(block), note: id };
      },
    }),
  ),
  op({
    name: "comment.add",
    description: "Attach a comment to a paragraph or to a piece of its text - the way to give feedback without changing the document.",
    schema: z.strictObject({
      ...target,
      comment: z.string().min(1).describe("The comment text"),
      text: z.string().min(1).optional().describe("The text the comment refers to (default: the whole paragraph)"),
      occurrence: z.number().int().min(1).optional(),
      author: z.string().min(1).optional().describe('Default "Kontor"'),
      initials: z.string().min(1).max(5).optional(),
      date: z.string().optional().describe("ISO timestamp (default now)"),
    }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      const { comment, text, occurrence, author, initials, date } = a;
      const id = addComment(ctx.doc, paragraphOf(block, "comment.add"), { comment, text, occurrence, author, initials, date });
      return { ...blockRef(block), comment: id };
    },
  }),
  op({
    name: "comment.remove",
    description: "Remove comments by id, or all comments.",
    schema: z.strictObject({ ids: z.array(z.number().int()).optional(), all: z.boolean().optional() }),
    apply(ctx, a) {
      if (!a.all && !a.ids?.length) throw new KontorError("invalid_args", "give ids or all: true");
      return { removed: removeComments(ctx.doc, a.all ? "all" : a.ids!) };
    },
  }),
  op({
    name: "revision.insert",
    description: "Suggest an insertion as a tracked change (w:ins): into a paragraph after a given text, or as a new paragraph at a position. The reader accepts or rejects it in Word.",
    schema: z.strictObject({
      ...target,
      text: Text,
      ...inline,
      at: z.enum(["start", "end"]).optional().describe("Without afterText: start or end of the paragraph (default end)"),
      newParagraph: z.strictObject({ ...position, style: z.string().optional() }).optional().describe("Insert the text as a new tracked paragraph at this position instead of into an existing one"),
      ...revisionMeta,
    }),
    apply(ctx, a) {
      const doc = ctx.doc;
      const meta = { author: a.author, date: a.date };
      const env = envFor(doc);
      if (a.newParagraph) {
        if (hasTarget(a)) throw new KontorError("invalid_args", "give either a target paragraph or newParagraph, not both");
        const { style, ...pos } = a.newParagraph;
        const at = resolveInsertion(doc, pos);
        const p = buildParagraph(env, [], { style });
        at.parent.insertBefore(p, at.before);
        const id = insertText(doc, env, p, toSpecs(a.text), {}, meta);
        markParagraphMark(doc, p, "ins", meta);
        return { ...placed(doc, p), revision: id };
      }
      const block = targetBlock(doc, a);
      const id = insertText(doc, env, paragraphOf(block, "revision.insert"), toSpecs(a.text), { afterText: a.afterText, occurrence: a.occurrence, at: a.at }, meta);
      return { ...blockRef(block), revision: id };
    },
  }),
  op({
    name: "revision.delete",
    description: "Suggest a deletion as a tracked change (w:del): a piece of text in a paragraph, or the whole paragraph.",
    schema: z.strictObject({
      ...target,
      text: z.string().min(1).optional().describe("Text to delete (default: all text of the paragraph)"),
      occurrence: z.number().int().min(1).optional(),
      wholeParagraph: z.boolean().optional().describe("Also delete the paragraph mark, so the paragraph disappears when the change is accepted"),
      ...revisionMeta,
    }),
    apply(ctx, a) {
      const block = targetBlock(ctx.doc, a);
      const p = paragraphOf(block, "revision.delete");
      const meta = { author: a.author, date: a.date };
      if (a.wholeParagraph && a.text !== undefined) throw new KontorError("invalid_args", "wholeParagraph deletes all text; do not combine it with text");
      const ids = a.wholeParagraph ? markDeleted(ctx.doc, liveRuns(p), meta) : deleteText(ctx.doc, p, meta, a.text, a.occurrence ?? 1).ids;
      if (a.wholeParagraph) ids.push(markParagraphMark(ctx.doc, p, "del", meta));
      return { ...blockRef(block), revisions: ids };
    },
  }),
  op({
    name: "revision.replace",
    description: "Suggest replacing a piece of text: the old text is marked deleted, the new text inserted, both tracked.",
    schema: z.strictObject({
      ...target,
      find: z.string().min(1).describe("Text to replace, exactly as it appears in the paragraph"),
      with: Text.describe("Replacement text"),
      occurrence: z.number().int().min(1).optional(),
      ...revisionMeta,
    }),
    apply(ctx, a) {
      const doc = ctx.doc;
      const block = targetBlock(doc, a);
      const p = paragraphOf(block, "revision.replace");
      const meta = { author: a.author, date: a.date };
      // Insert first: the anchor text is still plain runs then.
      const ins = insertText(doc, envFor(doc), p, toSpecs(a.with), { afterText: a.find, occurrence: a.occurrence }, meta);
      const del = deleteText(doc, p, meta, a.find, a.occurrence ?? 1);
      return { ...blockRef(block), revisions: [...del.ids, ins] };
    },
  }),
  ...(["accept", "reject"] as const).map((action) =>
    op({
      name: `revision.${action}`,
      description: `${action === "accept" ? "Accept" : "Reject"} tracked changes: all of them, those of one author, or specific ids (see inspect).`,
      schema: z.strictObject({ ids: z.array(z.number().int()).optional(), author: z.string().optional(), all: z.boolean().optional() }),
      apply(ctx, a) {
        if (!a.all && !a.ids?.length && a.author === undefined) throw new KontorError("invalid_args", "give ids, author or all: true");
        const n = settleRevisions(ctx.doc, action, { ids: a.ids, author: a.author });
        pruneNotes(ctx.doc);
        pruneComments(ctx.doc);
        return { [action === "accept" ? "accepted" : "rejected"]: n };
      },
    }),
  ),

  // ── fields, bookmarks, references ───────────────────────────────────────
  op({
    name: "field.add",
    description: "Insert a field into a paragraph: page number, page count, date, title, author or file name. Word keeps it up to date.",
    schema: z.strictObject({
      ...target,
      type: z.enum(FIELD_TYPES),
      format: z.string().optional().describe('Date picture such as "d. MMMM yyyy", or a number format switch for page (e.g. "roman")'),
      ...inline,
      at: z.enum(["start", "end"]).optional(),
    }),
    apply(ctx, a) {
      const doc = ctx.doc;
      const block = targetBlock(doc, a);
      const p = paragraphOf(block, "field.add");
      const point = inlinePoint(p, { afterText: a.afterText, occurrence: a.occurrence, at: a.at });
      const { instr, cached } = fieldCode(a.type, { lang: doc.lang, title: doc.title, author: "", now: new Date() }, a.format);
      point.parent.insertBefore(simpleField(p.ownerDocument!, instr, cached), point.before);
      return { ...blockRef(block), field: instr };
    },
  }),
  op({
    name: "bookmark.add",
    description: "Put a named bookmark on a paragraph or on a piece of its text, as a target for links ([label](#name)) and cross-references.",
    schema: z.strictObject({ ...target, name: z.string().min(1).max(40), text: z.string().min(1).optional().describe("Text to bookmark (default: the whole paragraph)"), occurrence: z.number().int().min(1).optional() }),
    apply(ctx, a) {
      checkBookmarkName(a.name);
      const block = targetBlock(ctx.doc, a);
      addBookmark(ctx.doc, paragraphOf(block, "bookmark.add"), a.name, a.text, a.occurrence ?? 1);
      return { ...blockRef(block), bookmark: a.name };
    },
  }),
  op({
    name: "crossRef.add",
    description: 'Insert a cross-reference field into a paragraph that shows the text or the page number of a bookmark or of another block (e.g. "see Results on page 4").',
    schema: z.strictObject({
      ...target,
      bookmark: z.string().min(1).optional().describe("Name of the bookmark to reference"),
      to: BlockRef.optional().describe("Alternatively the block to reference (a heading, a caption); a hidden bookmark is created for it"),
      show: z.enum(["text", "page"]).default("text"),
      ...inline,
      at: z.enum(["start", "end"]).optional(),
    }),
    apply(ctx, a) {
      const doc = ctx.doc;
      const block = targetBlock(doc, a);
      const p = paragraphOf(block, "crossRef.add");
      if ((a.bookmark === undefined) === (a.to === undefined)) throw new KontorError("invalid_args", "give exactly one of bookmark or to");
      let name = a.bookmark;
      if (a.to !== undefined) {
        const dest = resolveBlock(doc, a.to);
        name = ensureHiddenBookmark(doc, paragraphOf(dest, "crossRef.add"), "_Ref");
      }
      const point = inlinePoint(p, { afterText: a.afterText, occurrence: a.occurrence, at: a.at });
      point.parent.insertBefore(crossRefField(doc, p.ownerDocument!, name!, a.show), point.before);
      return { ...blockRef(block), bookmark: name };
    },
  }),
  op({
    name: "heading.setNumbering",
    description: "Turn automatic heading numbers (1, 1.1, 1.1.1) on or off. The numbers come from a numbering definition bound to the heading styles.",
    schema: z.strictObject({ on: z.boolean().default(true) }),
    apply(ctx, a) {
      setHeadingNumbering(ctx.doc, a.on);
      return { headingNumbers: a.on };
    },
  }),
);

/** Apply operations to a document. Atomic by default: on failure nothing is changed. */
export function execute(doc: Document, ops: readonly unknown[], options?: ExecuteOptions): ExecuteResult {
  return coreExecute(doc, ops, docxOps, options);
}


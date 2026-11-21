/**
 * Document design tokens - the ONLY place where visual choices for Word documents live.
 * styles.ts turns them into styles.xml, lists.ts into numbering definitions, table.ts into
 * table styles and the templates read their few layout measures from here. Restyling Kontor
 * documents means editing this file (or passing other tokens), nothing else.
 *
 * The look is deliberately conventional: headings in the text color, one quiet accent that is
 * only used for links, tables set with horizontal rules, generous but regular spacing.
 * All lengths are points.
 */
import { contrastRatio, mix, naturalLineHeight, normalizeHex, type ColorRole, type Theme, type ThemeColors } from "@kontor/core";

export const PARA_STYLE_KEYS = [
  "Title", "Subtitle", "Lead", "Heading1", "Heading2", "Heading3", "Heading4", "Quote", "Caption", "ListParagraph", "TOCHeading", "TOC1", "TOC2", "TOC3",
  "Header", "Footer", "FootnoteText", "EndnoteText", "TableText", "CodeBlock", "CommentText", "EnvelopeReturn",
] as const;
export type ParaStyleKey = (typeof PARA_STYLE_KEYS)[number];

export interface ParaToken {
  font: "heading" | "body" | "mono";
  /** Font size in points. */
  size: number;
  bold?: boolean;
  italic?: boolean;
  color: ColorRole;
  /** Line spacing as a multiple of single spacing. */
  lineHeight: number;
  /** Space before / after the paragraph in points. */
  before: number;
  after: number;
  keepNext?: boolean;
  keepLines?: boolean;
  align?: "left" | "center" | "right" | "justify";
  indentLeft?: number;
  indentRight?: number;
  /** Suppress the space between consecutive paragraphs of the same style. */
  contextual?: boolean;
  /** Background shading role. */
  shade?: ColorRole;
  /** A rule on the left edge of the paragraph (quotes): width in points and color role. */
  ruleLeft?: { width: number; color: ColorRole; gap: number };
}

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DocTokens {
  /** Role colors adjusted for print: white page, accents dark enough to read as text. */
  palette: ThemeColors;
  fonts: { heading: string; body: string; mono: string };
  body: { size: number; lineHeight: number; after: number };
  para: Record<ParaStyleKey, ParaToken>;
  link: { color: ColorRole; underline: boolean };
  /** Inline code: size relative to the surrounding text. */
  code: { sizeRatio: number };
  list: {
    /** Distance of the first-level marker from the text margin. */
    inset: number;
    /** Indent per level, also the hanging width reserved for the marker. */
    step: number;
    bullets: readonly string[];
    numberFormats: readonly ("decimal" | "lowerLetter" | "lowerRoman")[];
    itemGap: number;
  };
  table: {
    /** Top and bottom rule of a table, and the rule above a total row. */
    ruleHeavy: number;
    /** Rule under the header row. */
    ruleMid: number;
    /** Rules between body rows (in `rowRuleColor`), 0 for none. */
    ruleLight: number;
    rowRuleColor: string;
    ruleColor: ColorRole;
    gridColor: ColorRole;
    padX: number;
    padY: number;
    headerBold: boolean;
    /** Fill of the header row, or null for none (rules only). */
    headerFill: ColorRole | null;
    /** Space between a table and the paragraph that follows it. */
    gapAfter: number;
  };
  page: { a4: Margins; letter: Margins; headerDistance: number; footerDistance: number };
  /** Layout measures used by the templates. */
  layout: {
    /** Space above the title on a cover page (two alternatives picked by seed). */
    coverTop: readonly number[];
    /** Space between the title block and the author/date lines on a cover page. */
    coverGap: number;
    /** Width of the label column in "label: value" tables (memo head, invoice meta). */
    labelColumn: number;
    /** Blank space kept for a handwritten signature. */
    signatureGap: number;
    /** Report cover: top of the title block from the top edge of the sheet. */
    coverTitleTop: number;
    /** Report cover: size of the title (spec-documents.md, section 3: 32 pt). */
    coverTitleSize: number;
    /** Report margins (spec-documents.md, section 2): wider than the plain document default. */
    reportMargins: Margins;
  };
}

const MM = 72 / 25.4;
export const mm = (value: number): number => value * MM;

/**
 * Body sizes that give the same apparent size (spec-documents.md, section 3: 11 pt). Faces with a
 * large x-height are set a little smaller, small-eyed ones a little larger.
 */
const BODY_SIZE: Record<string, number> = { georgia: 10.5, verdana: 10, calibri: 11.5, "times new roman": 11.5 };

/** Leading (baseline to baseline) as a multiple of the font size: 1.35 for reading text (spec, section 2). */
const BODY_LEADING = 1.35;

/** Darken a color towards the text color until it reads on white (WCAG AA for normal text). */
function inkOnWhite(color: string, text: string): string {
  let c = "#" + normalizeHex(color)!;
  for (let i = 0; i < 12 && contrastRatio(c, "#FFFFFF") < 4.5; i++) c = "#" + mix(c, text, 0.15);
  return c.toUpperCase();
}

/** Print palette: documents are black on white whatever the screen theme does. */
export function printPalette(theme: Theme): ThemeColors {
  const c = theme.colors;
  const hex = (v: string) => "#" + normalizeHex(v)!.toUpperCase();
  const text = hex(theme.dark ? c.bg : c.text);
  const white = "#FFFFFF";
  const muted = theme.dark ? "#" + mix(text, white, 0.4).toUpperCase() : inkOnWhite(c.muted, text);
  const surface = theme.dark ? "#" + mix(text, white, 0.94).toUpperCase() : "#" + mix(c.surface, white, 0.35).toUpperCase();
  return {
    bg: white,
    surface,
    text,
    muted,
    accent1: inkOnWhite(c.accent1, text),
    accent2: inkOnWhite(c.accent2, text),
    accent3: inkOnWhite(c.accent3, text),
  };
}

const r05 = (n: number) => Math.round(n * 2) / 2;

/** Font role and weight of a deck text style, so a report and a deck of the same theme share one hand. */
function deckStyle(theme: Theme, name: "title" | "heading" | "lead"): { font: "heading" | "body"; bold: boolean } {
  const s = theme.type?.[name];
  return { font: s?.font === "body" ? "body" : "heading", bold: s?.bold ?? false };
}

/**
 * Derive the document tokens from a (screen) theme: its font pairing, the weights of its title and
 * heading styles, and its palette. `palette` is passed when the colors are read back from a file
 * (they are print-safe already). Sizes follow spec-documents.md, section 3, scaled from an 11 pt body.
 */
/**
 * What the document is: business letters (letter, offer, invoice) are set tighter than reading text,
 * after DIN 5008 (single spacing, a blank line between paragraphs); everything else uses the report values.
 */
export type DocKind = "document" | "letter";

export function docTokens(theme: Theme, palette: ThemeColors = printPalette(theme), kind: DocKind = "document"): DocTokens {
  const fonts = { heading: theme.fonts.heading, body: theme.fonts.body, mono: "Courier New" };
  const size = BODY_SIZE[fonts.body.toLowerCase()] ?? 11;
  const letter = kind === "letter";
  // Word's "single" spacing is the font's natural line height; aim for one leading across fonts.
  const leading = (target: number, font: string) => Math.round((target / naturalLineHeight(font)) * 100) / 100;
  const lineHeight = letter ? 1 : Math.min(1.4, Math.max(1.1, leading(BODY_LEADING, fonts.body)));
  const s = (pt: number) => r05((pt / 11) * size);
  // Titles and chapter heads take the deck's title style, the lower levels its heading style.
  const title = deckStyle(theme, "title");
  const head = deckStyle(theme, "heading");
  const fontOf = (role: "heading" | "body") => fonts[role];

  const heading = (st: { font: "heading" | "body"; bold: boolean }, pt: number, before: number, after: number, extra: Partial<ParaToken> = {}): ParaToken => ({
    font: st.font, size: s(pt), bold: st.bold, color: "text", lineHeight: leading(1.18, fontOf(st.font)), before, after, keepNext: true, keepLines: true, ...extra,
  });
  const note = s(8.5);
  // Letters: one blank line between paragraphs (DIN 5008); reading text: 6 pt.
  const after = letter ? r05(size * naturalLineHeight(fonts.body)) : 6;

  return {
    palette,
    fonts,
    body: { size, lineHeight, after },
    para: {
      // Documents without a cover open with a 26 pt title; the report cover sets its title at 32 pt (layout.coverTitleSize).
      Title: { font: title.font, size: s(26), bold: title.bold, color: "text", lineHeight: leading(1.06, fontOf(title.font)), before: 0, after: 12, keepNext: true, keepLines: true },
      Subtitle: { font: "body", size: s(14), color: "muted", lineHeight: leading(1.25, fonts.body), before: 0, after: 0, keepNext: true },
      Lead: { font: "body", size: s(13), color: "text", lineHeight: leading(1.32, fonts.body), before: 0, after: 12 },
      Heading1: heading(title, 20, 24, 8),
      // Level 2 stays in the title face (one family for the heads you scan), always bold so it holds against
      // the text; level 3 is a bold head at text size in the text face.
      Heading2: heading(title, 14, 18, 6, { bold: true }),
      Heading3: heading(head, 11, 12, 3, { bold: true }),
      Heading4: heading(head, 11, 10, 2, { bold: false, italic: true }),
      Quote: { font: "body", size, italic: true, color: "text", lineHeight, before: 6, after: 12, indentLeft: mm(10), ruleLeft: { width: 1.5, color: "accent1", gap: 8 } },
      Caption: { font: "body", size: s(9), color: "muted", lineHeight: leading(1.25, fonts.body), before: 4, after: 12 },
      // No space between items, the full paragraph space after the list (contextual spacing, as in Word's own styles).
      ListParagraph: { font: "body", size, color: "text", lineHeight, before: 0, after, contextual: true },
      TOCHeading: { font: title.font, size: s(14), bold: title.bold, color: "text", lineHeight: 1.15, before: 0, after: 12, keepNext: true },
      TOC1: { font: "body", size, color: "text", lineHeight: 1.15, before: 6, after: 2 },
      TOC2: { font: "body", size, color: "text", lineHeight: 1.15, before: 0, after: 2, indentLeft: 14 },
      TOC3: { font: "body", size: s(10.5), color: "muted", lineHeight: 1.15, before: 0, after: 2, indentLeft: 28 },
      Header: { font: "body", size: note, color: "muted", lineHeight: 1.15, before: 0, after: 0 },
      Footer: { font: "body", size: note, color: "muted", lineHeight: 1.15, before: 0, after: 0 },
      FootnoteText: { font: "body", size: note, color: "text", lineHeight: leading(1.2, fonts.body), before: 0, after: 2 },
      EndnoteText: { font: "body", size: note, color: "text", lineHeight: leading(1.2, fonts.body), before: 0, after: 2 },
      TableText: { font: "body", size: s(9.5), color: "text", lineHeight: leading(1.2, fonts.body), before: 0, after: 0 },
      // Consecutive code lines are separate paragraphs; contextual spacing keeps them together as one block.
      CodeBlock: { font: "mono", size: s(9.5), color: "text", lineHeight: 1.2, before: 4, after: after + 2, contextual: true, shade: "surface", keepLines: true },
      CommentText: { font: "body", size: 10, color: "text", lineHeight: 1, before: 0, after: 0 },
      // The one-line return address above the recipient in a window envelope (DIN 5008 sample: 8 pt).
      EnvelopeReturn: { font: "body", size: 8, color: "muted", lineHeight: 1.15, before: 0, after: 0 },
    },
    link: { color: "accent1", underline: true },
    code: { sizeRatio: 0.9 },
    list: { inset: 0, step: 18, bullets: ["•", "–", "·"], numberFormats: ["decimal", "lowerLetter", "lowerRoman"], itemGap: 0 },
    table: {
      ruleHeavy: 1,
      ruleMid: 0.75,
      ruleLight: 0.5,
      // "muted at 40 % opacity" on white, as an opaque color (Word has no transparent borders).
      rowRuleColor: "#" + mix(palette.muted, palette.bg, 0.6).toUpperCase(),
      ruleColor: "text",
      gridColor: "muted",
      padX: 6,
      // Letters (offer and invoice item lists) are set a little tighter.
      padY: letter ? 3 : 4,
      headerBold: true,
      headerFill: null,
      gapAfter: 12,
    },
    page: {
      // spec-documents.md, section 2: 30 mm all round (150 mm measure, about 80 characters per line); Letter 1.2 in.
      a4: { top: mm(30), right: mm(30), bottom: mm(30), left: mm(30) },
      letter: { top: 86.4, right: 86.4, bottom: 86.4, left: 86.4 },
      headerDistance: mm(15),
      footerDistance: mm(15),
    },
    layout: {
      coverTop: [mm(60), mm(60)],
      coverGap: 96,
      labelColumn: 78,
      signatureGap: 36,
      coverTitleTop: mm(60),
      coverTitleSize: s(32),
      reportMargins: { top: mm(30), right: mm(30), bottom: mm(30), left: mm(30) },
    },
  };
}

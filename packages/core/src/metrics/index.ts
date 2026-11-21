/**
 * Text measurement with real advance widths.
 *
 * The tables in ./data are generated (scripts/gen-font-metrics.mjs) from freely licensed fonts
 * that are metric-compatible with the proprietary fonts Office and Google ship:
 * Carlito = Calibri, Liberation Sans = Arial, Liberation Serif = Times New Roman,
 * Gelasio = Georgia, Caladea = Cambria. Kerning is ignored (it only ever makes text narrower,
 * so the overflow check errs on the safe side).
 */
import caladea from "./data/caladea.json" with { type: "json" };
import carlito from "./data/carlito.json" with { type: "json" };
import gelasio from "./data/gelasio.json" with { type: "json" };
import liberationSans from "./data/liberation-sans.json" with { type: "json" };
import liberationSerif from "./data/liberation-serif.json" with { type: "json" };
import { EMU_PER_PT } from "../units.js";

interface RawStyle {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  lineGap: number;
  avgWidth: number;
  capHeight: number;
  xHeight: number;
  ranges: (number | number[])[][];
}

interface RawFamily {
  family: string;
  substituteFor: string;
  styles: Record<string, RawStyle>;
}

interface StyleTable {
  unitsPerEm: number;
  lineHeight: number;
  capHeight: number;
  avgWidth: number;
  widths: Map<number, number>;
}

interface FamilyEntry {
  raw: RawFamily;
  /** Width multiplier for fonts that are only approximated by the table. */
  scale: number;
  /** Line height (multiple of the font size) of the *target* font when it differs from the substitute. */
  lineHeight?: number;
  approximate: boolean;
  /** Heavy display faces: always measured with the bold table of the substitute (then scaled). */
  bold?: boolean;
  styles: Map<string, StyleTable>;
}

const entry = (raw: unknown, opts: { scale?: number; lineHeight?: number; approximate?: boolean; bold?: boolean } = {}): FamilyEntry => {
  const e: FamilyEntry = { raw: raw as RawFamily, scale: opts.scale ?? 1, approximate: opts.approximate ?? false, styles: new Map() };
  if (opts.bold) e.bold = true;
  if (opts.lineHeight !== undefined) e.lineHeight = opts.lineHeight;
  return e;
};

/** Lower-cased family name -> metrics. Exact entries first, then documented approximations. */
const FAMILIES: Record<string, FamilyEntry> = {
  calibri: entry(carlito),
  carlito: entry(carlito),
  arial: entry(liberationSans),
  helvetica: entry(liberationSans),
  "liberation sans": entry(liberationSans),
  arimo: entry(liberationSans),
  "times new roman": entry(liberationSerif),
  "liberation serif": entry(liberationSerif),
  tinos: entry(liberationSerif),
  // Gelasio and Caladea match the advance widths but not the vertical metrics of Georgia/Cambria.
  georgia: entry(gelasio, { lineHeight: 1.136 }),
  gelasio: entry(gelasio),
  cambria: entry(caladea, { lineHeight: 1.172 }),
  caladea: entry(caladea),
  // Approximations (flagged): no free metric twin exists.
  "calibri light": entry(carlito, { approximate: true }),
  aptos: entry(liberationSans, { scale: 0.97, lineHeight: 1.22, approximate: true }),
  "segoe ui": entry(liberationSans, { scale: 1.0, lineHeight: 1.33, approximate: true }),
  "helvetica neue": entry(liberationSans, { approximate: true }),
  verdana: entry(liberationSans, { scale: 1.13, lineHeight: 1.215, approximate: true }),
  tahoma: entry(liberationSans, { scale: 1.0, lineHeight: 1.207, approximate: true }),
  "trebuchet ms": entry(liberationSans, { scale: 0.98, lineHeight: 1.16, approximate: true }),
  // Display faces, measured against Arial Bold on German sample text (Arial Black 1.12-1.17, Impact 0.81-0.91); upper end, so overflow errs on the safe side.
  "arial black": entry(liberationSans, { bold: true, scale: 1.17, lineHeight: 1.41, approximate: true }),
  impact: entry(liberationSans, { bold: true, scale: 0.91, lineHeight: 1.22, approximate: true }),
};

const FALLBACK = entry(liberationSans, { approximate: true });

export interface FontStyle {
  family: string;
  bold?: boolean;
  italic?: boolean;
}

function lookup(family: string): FamilyEntry {
  return FAMILIES[family.trim().toLowerCase()] ?? FALLBACK;
}

function table(e: FamilyEntry, bold?: boolean, italic?: boolean): StyleTable {
  if (e.bold) bold = true;
  const key = bold ? (italic ? "boldItalic" : "bold") : italic ? "italic" : "regular";
  let t = e.styles.get(key);
  if (t) return t;
  const raw = e.raw.styles[key] ?? e.raw.styles.regular!;
  const widths = new Map<number, number>();
  for (const [start, list] of raw.ranges as [number, number[]][]) list.forEach((w, i) => widths.set(start + i, w));
  t = {
    unitsPerEm: raw.unitsPerEm,
    lineHeight: e.lineHeight ?? (raw.ascender - raw.descender + raw.lineGap) / raw.unitsPerEm,
    capHeight: (raw.capHeight || raw.unitsPerEm * 0.7) / raw.unitsPerEm,
    avgWidth: raw.avgWidth,
    widths,
  };
  e.styles.set(key, t);
  return t;
}

/** "exact" when a metric-compatible table exists, "approximate" otherwise. */
export function metricsQuality(family: string): "exact" | "approximate" {
  const e = FAMILIES[family.trim().toLowerCase()];
  return e && !e.approximate ? "exact" : "approximate";
}

/** Natural line height of a font as a multiple of its size (what "100%" line spacing means). */
export function naturalLineHeight(family: string): number {
  return table(lookup(family)).lineHeight;
}

/** Cap height as a fraction of the font size - used for optical alignment. */
export function capHeightRatio(family: string): number {
  return table(lookup(family)).capHeight;
}

function advance(t: StyleTable, e: FamilyEntry, cp: number): number {
  let w = t.widths.get(cp);
  if (w === undefined) {
    // CJK and emoji are roughly full-width; everything else gets a wide-ish average.
    w = cp >= 0x2e80 ? t.unitsPerEm : cp < 0x20 ? 0 : t.avgWidth * 1.15;
  }
  return (w / t.unitsPerEm) * e.scale;
}

/** Width in points of a single line of text (no wrapping). */
export function textWidthPt(text: string, font: FontStyle | string, sizePt: number, trackingPt = 0): number {
  const f = typeof font === "string" ? { family: font } : font;
  const e = lookup(f.family);
  const t = table(e, f.bold, f.italic);
  let w = 0;
  for (const ch of text) w += advance(t, e, ch.codePointAt(0)!) * sizePt + trackingPt;
  return w;
}

export interface MeasureRun extends FontStyle {
  text: string;
  sizePt: number;
  /** Extra letter spacing per character in points. */
  trackingPt?: number;
}

export interface LayoutLine {
  text: string;
  widthPt: number;
  heightPt: number;
}

export interface LayoutOptions {
  /** Line spacing as a multiple of the natural line height (1 = 100 %). */
  lineHeight?: number;
  /** Left indent of the first line / the following lines in points. */
  firstIndentPt?: number;
  restIndentPt?: number;
}

const BREAK_AFTER = new Set(["-", "–", "—", "/"]);

/**
 * Greedy line breaking for one paragraph made of styled runs, the way PowerPoint wraps:
 * break at spaces and after hyphens/dashes, split words that are longer than the line.
 * "\n" (vertical tab / line break inside a paragraph) forces a new line.
 */
export function layoutRuns(runs: readonly MeasureRun[], widthPt: number, options: LayoutOptions = {}): LayoutLine[] {
  const mult = options.lineHeight ?? 1;
  const lines: LayoutLine[] = [];
  const eps = 0.01;
  let lineText = "";
  let lineWidth = 0;
  let lineHeight = 0;
  let pendingSpace = 0;
  let pendingSpaceText = "";
  let wordText = "";
  let wordWidth = 0;
  let wordHeight = 0;
  let lastHeight = 0;
  const avail = () => Math.max(1, widthPt - (lines.length === 0 ? (options.firstIndentPt ?? 0) : (options.restIndentPt ?? 0)));

  const pushLine = () => {
    lines.push({ text: lineText, widthPt: lineWidth, heightPt: lineHeight || lastHeight });
    lineText = "";
    lineWidth = 0;
    lineHeight = 0;
    pendingSpace = 0;
    pendingSpaceText = "";
  };
  const flushWord = () => {
    if (!wordText) return;
    if (lineText && lineWidth + pendingSpace + wordWidth > avail() + eps) pushLine();
    if (lineText) {
      lineText += pendingSpaceText;
      lineWidth += pendingSpace;
    }
    pendingSpace = 0;
    pendingSpaceText = "";
    lineText += wordText;
    lineWidth += wordWidth;
    lineHeight = Math.max(lineHeight, wordHeight);
    wordText = "";
    wordWidth = 0;
    wordHeight = 0;
  };

  for (const run of runs) {
    const e = lookup(run.family);
    const t = table(e, run.bold, run.italic);
    const h = run.sizePt * t.lineHeight * mult;
    lastHeight = h;
    const tracking = run.trackingPt ?? 0;
    for (const ch of run.text) {
      if (ch === "\n" || ch === "\u000b") {
        flushWord();
        pushLine();
        continue;
      }
      const w = advance(t, e, ch.codePointAt(0)!) * run.sizePt + tracking;
      if (ch === " " || ch === "\t") {
        flushWord();
        pendingSpace += w;
        pendingSpaceText += " ";
        lineHeight = Math.max(lineHeight, lineText ? h : 0);
        continue;
      }
      // A single word wider than the line is split at the character that no longer fits.
      if (wordText && wordWidth + w > avail() + eps && !lineText) {
        flushWord();
        pushLine();
      } else if (wordText && wordWidth + w > avail() + eps) {
        pushLine();
      }
      wordText += ch;
      wordWidth += w;
      wordHeight = Math.max(wordHeight, h);
      if (BREAK_AFTER.has(ch)) flushWord();
    }
  }
  flushWord();
  if (lineText || lines.length === 0) pushLine();
  return lines;
}

export interface MeasureOptions {
  bold?: boolean;
  italic?: boolean;
  /** Line spacing as a multiple of the natural line height (1 = 100 %). */
  lineHeight?: number;
  trackingPt?: number;
}

export interface TextMeasure {
  lines: string[];
  lineCount: number;
  /** Width of the widest line. */
  widthEmu: number;
  heightEmu: number;
  /** False when the font has no metric-compatible table and widths are an estimate. */
  exact: boolean;
}

/**
 * Measure wrapped text. `font` is a family name or `{ family, bold, italic }`. Paragraphs are
 * separated by "\n". Sizes in points, box width and results in EMU.
 */
export function measureText(text: string, font: FontStyle | string, sizePt: number, boxWidthEmu: number, options: MeasureOptions = {}): TextMeasure {
  const f: FontStyle = typeof font === "string" ? { family: font } : font;
  const run = (s: string): MeasureRun => {
    const r: MeasureRun = { text: s, family: f.family, sizePt, bold: options.bold ?? f.bold ?? false, italic: options.italic ?? f.italic ?? false };
    if (options.trackingPt !== undefined) r.trackingPt = options.trackingPt;
    return r;
  };
  const widthPt = boxWidthEmu / EMU_PER_PT;
  const lines: LayoutLine[] = [];
  const layoutOpts: LayoutOptions = options.lineHeight !== undefined ? { lineHeight: options.lineHeight } : {};
  for (const para of text.split("\n")) lines.push(...layoutRuns([run(para)], widthPt, layoutOpts));
  return {
    lines: lines.map((l) => l.text),
    lineCount: lines.length,
    widthEmu: Math.round(Math.max(0, ...lines.map((l) => l.widthPt)) * EMU_PER_PT),
    heightEmu: Math.round(lines.reduce((s, l) => s + l.heightPt, 0) * EMU_PER_PT),
    exact: metricsQuality(f.family) === "exact",
  };
}

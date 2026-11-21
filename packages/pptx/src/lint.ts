/**
 * Deck lint: the feedback loop for an agent. Rules look at the file as it is (not at the
 * operations that produced it), so they work on foreign decks too.
 *
 * Thresholds follow docs/design/spec-slides.md section 10 (per deck mode) and are options of each
 * rule: `lintDeck(deck, { rules: { "type-scale": { maxSizes: 9 } } })`.
 */
import { descendants, select } from "@kontor/opc";
import {
  CLOSING_CLICHE, MICROSOFT_CLOUD_FONTS, contrastRatio, countWords, findStockPhrases, fontFitsTarget, hasStaccatoTriple, hasUnspacedDash, isCommaTriple,
  isParallelPair, isSlideTypeWord, metricsQuality, mix, parseHex, round2, runLint, startsWithEmoji, startsWithNumberWord, titleHasVerb,
  type Finding, type LintOptions, type LintRule, type Report, type RuleOptions,
} from "@kontor/core";
import type { ImageStats } from "@kontor/core";
import { analyzeImage } from "@kontor/images";
import { listEffects, type EffectInfo } from "./anim.js";
import { slideRecords } from "./archetypes/index.js";
import type { ReadFill } from "./color.js";
import type { Deck, Slide } from "./deck.js";
import type { Box } from "./shapes.js";
import { readNotes } from "./slides.js";
import { slideSignature, titleShape, type SlideSignature } from "./signature.js";
import { measureParagraphs } from "./text.js";
import { readTransition } from "./transition.js";
import { layoutName, slideBackground, viewShapes, type ShapeView } from "./view.js";

// ── shared per-deck facts (computed once per lint run) ───────────────────────

interface SlideInfo {
  slide: Slide;
  index: number;
  views: ShapeView[];
  layout: string;
  title: ShapeView | null;
  titleText: string;
  sig: SlideSignature;
  /** Title Slide, Section Header, Closing and kind-G slides are not content slides. */
  content: boolean;
  /** The credits slide: a list by nature, exempt from the word limit and from the claim-title rule. */
  backMatter: boolean;
  fx?: EffectInfo[];
}

interface DeckInfo {
  deck: Deck;
  size: { w: number; h: number };
  slides: SlideInfo[];
  stats(part: string): ImageStats | null;
}

const SPECIAL_LAYOUTS = /^(title slide|section header|closing)$/i;
/** Layouts whose title is a statement or a picture caption: the title rules skip them. */
const FREE_TITLE_LAYOUTS = /^(title slide|section header|closing|statement|full picture)$/i;

let scope: WeakMap<Deck, DeckInfo> | null = null;

function info(deck: Deck): DeckInfo {
  const cached = scope?.get(deck);
  if (cached) return cached;
  const size = deck.slideSize();
  const statCache = new Map<string, ImageStats | null>();
  const records = slideRecords(deck);
  const slides: SlideInfo[] = deck.slides().map((slide) => {
    const views = viewShapes(slide);
    const sig = slideSignature(slide, views);
    const layout = layoutName(slide) ?? "";
    const title = titleShape(views, size.h);
    // Back matter (the credits slide) is no content slide: its title is a label by nature.
    const backMatter = !!slide.key && records[slide.key]?.layout === "credits";
    return { slide, index: slide.index, views, layout, title, titleText: (title?.text ?? "").replace(/\s+/g, " ").trim(), sig, content: !SPECIAL_LAYOUTS.test(layout) && sig.kind !== "G" && !backMatter, backMatter };
  });
  const d: DeckInfo = {
    deck,
    size,
    slides,
    stats(part) {
      if (!statCache.has(part)) {
        let s: ImageStats | null = null;
        try {
          s = analyzeImage(deck.package.getBytes(part));
        } catch {
          s = null;
        }
        statCache.set(part, s);
      }
      return statCache.get(part) ?? null;
    },
  };
  scope?.set(deck, d);
  return d;
}

const effectsOf = (si: SlideInfo): EffectInfo[] => (si.fx ??= listEffects(si.slide));

const num = (o: RuleOptions | undefined, key: string, fallback: number): number => (typeof o?.[key] === "number" ? (o[key] as number) : fallback);

const label = (v: ShapeView) => v.ref.id ?? `shapeId ${v.ref.shapeId} ("${v.ref.name}")`;
const tgt = (v: ShapeView) => ({ slide: 0, ...(v.ref.id ? { target: v.ref.id } : {}) });
const hasText = (v: ShapeView) => v.text.trim() !== "";
const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h);
const pct = (x: number) => `${Math.round(x * 100)} %`;
const maxSize = (v: ShapeView) => Math.max(0, ...v.paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size)));
const isFooterPlaceholder = (v: ShapeView) => !!v.placeholder && ["ftr", "sldNum", "dt"].includes(v.placeholder.type);
/** Footer zone: text whose box starts below 86 % of the slide height, and the footer placeholders. */
const inFooter = (v: ShapeView, h: number) => isFooterPlaceholder(v) || (!!v.box && v.box.y >= h * 0.86);
const noteSize = (deck: Deck) => deck.theme().tokens.type.note.size;
const SOURCE_RE = /^\s*(sources?|quellen?|note|notes|anmerkung|hinweis)\b/i;

interface SlideCtx {
  slide: Slide;
  info: SlideInfo;
  shapes: ShapeView[];
  size: { w: number; h: number };
  deck: Deck;
}

function perSlide(check: (ctx: SlideCtx, report: Report, options: RuleOptions | undefined) => void): (deck: Deck, report: Report, options?: RuleOptions) => void {
  return (deck, report, options) => {
    const d = info(deck);
    for (const si of d.slides) {
      check({ slide: si.slide, info: si, shapes: si.views, size: d.size, deck }, (f) => report({ ...f, slide: si.index }), options);
    }
  };
}

function intersection(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const bt = Math.min(a.y + a.h, b.y + b.h);
  return r > x && bt > y ? { x, y, w: r - x, h: bt - y } : null;
}

const contains = (outer: Box, inner: Box, tol = 1) =>
  inner.x >= outer.x - tol && inner.y >= outer.y - tol && inner.x + inner.w <= outer.x + outer.w + tol && inner.y + inner.h <= outer.y + outer.h + tol;

/** Where the text actually sits inside its frame (uses measured extent, not the frame size). */
function inkBox(v: ShapeView): Box | null {
  if (!v.box || !hasText(v)) return null;
  const [l, t, r, b] = v.insets;
  const availW = Math.max(1, v.box.w - l - r);
  const m = measureParagraphs(v.paragraphs, v.wrap ? availW : 1e6);
  const align = v.paragraphs[0]?.align ?? "left";
  const w = Math.min(availW, m.widthPt);
  const x = v.box.x + l + (align === "center" ? (availW - w) / 2 : align === "right" ? availW - w : 0);
  const availH = v.box.h - t - b;
  const y = v.box.y + t + (v.anchor === "middle" ? (availH - m.heightPt) / 2 : v.anchor === "bottom" ? availH - m.heightPt : 0);
  return { x, y, w, h: m.heightPt };
}

// ── the original ten rules ───────────────────────────────────────────────────

const overflow: LintRule<Deck> = {
  name: "text-overflow",
  description: "Text needs more room than its frame offers (measured with real font metrics plus a safety margin).",
  check: perSlide(({ shapes }, report) => {
    for (const v of shapes) {
      if (!v.box || !hasText(v) || v.vertical || v.autofit === "grow" || Math.abs(v.rotation % 180) > 1) continue;
      const [l, t, r, b] = v.insets;
      const availW = v.box.w - l - r;
      const availH = v.box.h - t - b;
      if (availW <= 0) continue;
      const m = measureParagraphs(v.paragraphs, v.wrap ? availW : 1e6);
      // 4 % margin: renderers differ slightly in line height and kerning.
      const needH = m.heightPt * 1.04;
      const over = needH - availH;
      const shrink = v.autofit === "shrink";
      if (over > 2 && needH > availH * (shrink ? 1.35 : 1.04)) {
        const severe = needH > availH * 1.3 || shrink;
        report({
          ...tgt(v),
          severity: severe ? "error" : "warning",
          message: `text of ${label(v)} needs about ${round2(m.heightPt)} pt of height but the frame offers ${round2(availH)} pt (${m.lineCount} lines)${m.exact ? "" : "; font metrics are approximate"}`,
          fix: `Shorten the text, reduce the font size, or increase the height to at least ${Math.ceil(needH + t + b)} pt.`,
        });
      } else if (m.widthPt > availW * 1.02 + 1) {
        report({
          ...tgt(v),
          severity: "warning",
          message: `a line of ${label(v)} is ${round2(m.widthPt)} pt wide but the frame offers ${round2(availW)} pt`,
          fix: "Widen the shape, shorten the longest word, or reduce the font size.",
        });
      }
    }
  }),
};

const minFontSize: LintRule<Deck> = {
  name: "min-font-size",
  description:
    'Text below the minimum for the deck mode: "present" 14 pt (footer zone 11 pt), "read" 10 pt (footer zone 8 pt). Options: minSize, minFooterSize, errorBelow (default 9), errorBelowFooter (default 7). The footer zone is text starting below 86 % of the slide height plus footer, slide number and date placeholders.',
  check: perSlide(({ shapes, deck, size }, report, o) => {
    const present = deck.mode === "present";
    const min = num(o, "minSize", present ? 14 : 10);
    const minFooter = num(o, "minFooterSize", present ? 11 : 8);
    const errBody = num(o, "errorBelow", 9);
    const errFooter = num(o, "errorBelowFooter", 7);
    for (const v of shapes) {
      const sizes = v.paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim() && r.explicitSize).map((r) => r.size));
      if (sizes.length === 0) continue;
      const lowest = Math.min(...sizes);
      const footer = inFooter(v, size.h);
      const limit = footer ? minFooter : min;
      if (lowest < limit) {
        report({
          ...tgt(v),
          severity: lowest < (footer ? errFooter : errBody) ? "error" : "warning",
          message: `${label(v)} uses ${lowest} pt text (minimum in a ${deck.mode} deck: ${limit} pt${footer ? ", footer zone" : ""})`,
          fix: `Use at least ${limit} pt${footer ? "" : ` (footers ${minFooter} pt)`}; cut content instead of shrinking it.`,
        });
      }
    }
  }),
};

const density: LintRule<Deck> = {
  name: "text-density",
  description:
    'More than 6 bullet points or too many words on one slide: "present" warns above 60 words, "read" above 260 (option maxWords). Footer text, text at or below the theme\'s note size (sources, footnotes) and the credits slide do not count. Info at 2/3 of the limit (present: 40 words).',
  check: perSlide(({ shapes, deck, size, info }, report, o) => {
    if (info.backMatter) return;
    const present = deck.mode === "present";
    const limit = num(o, "maxWords", present ? 60 : 260);
    const guide = num(o, "guideWords", present ? 40 : Math.round((limit * 2) / 3));
    const note = noteSize(deck);
    const counted = shapes.filter((v) => !inFooter(v, size.h) && !(hasText(v) && maxSize(v) <= note + 0.01));
    const bullets = counted.reduce((n, v) => n + v.paragraphs.filter((p) => p.bullet && p.text.trim()).length, 0);
    const words = counted.reduce((n, v) => n + countWords(v.text), 0);
    if (bullets > num(o, "maxBullets", 6)) report({ severity: "warning", message: `${bullets} bullet points on one slide`, fix: "Keep it to 6 or fewer; split the slide or group points under fewer headings." });
    if (words > limit) report({ severity: "warning", message: `${words} words on one slide (limit in a ${deck.mode} deck: ${limit})`, fix: "Move detail to the speaker notes or split the slide." });
    else if (words > guide) report({ severity: "info", message: `${words} words on one slide (guideline: about ${guide})`, fix: "Consider moving detail to the speaker notes." });
  }),
};

type Backdrop = { hex: string } | "unknown";

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** sRGB hex of a grey with the given relative luminance. */
function lumaToHex(luma: number): string {
  const l = clamp01(luma);
  const c = l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
  const v = Math.round(clamp01(c) * 255).toString(16).padStart(2, "0");
  return (v + v + v).toUpperCase();
}

/** Mean luminance of the picture cells under `ink`, weighted by overlap. */
function lumaUnder(frame: Box, ink: Box, stats: ImageStats): number | null {
  let sum = 0;
  let weight = 0;
  const cw = frame.w / 3;
  const ch = frame.h / 3;
  for (let cy = 0; cy < 3; cy++) {
    for (let cx = 0; cx < 3; cx++) {
      const hit = intersection({ x: frame.x + cx * cw, y: frame.y + cy * ch, w: cw, h: ch }, ink);
      if (!hit) continue;
      sum += (stats.luma[cy * 3 + cx] ?? 0) * area(hit);
      weight += area(hit);
    }
  }
  return weight > 0 ? sum / weight : null;
}

/** Color and opacity of a gradient fill at a point (stop positions and angle read from the file). */
function gradientAt(v: ShapeView, px: number, py: number): { hex: string; alpha: number } | null {
  if (!v.box || v.fill?.type !== "gradient" || v.fill.stops.length === 0) return null;
  const stops = v.fill.stops;
  const gs = select(v.ref.el, "p:spPr/a:gradFill/a:gsLst/a:gs");
  const pos = stops.map((_, i) => {
    const p = gs[i]?.getAttribute("pos");
    return p !== null && p !== undefined ? Number(p) / 100000 : stops.length > 1 ? i / (stops.length - 1) : 0;
  });
  const ang = (Number(select(v.ref.el, "p:spPr/a:gradFill/a:lin")[0]?.getAttribute("ang") ?? 5400000) / 60000) * (Math.PI / 180);
  const cx = v.box.x + v.box.w / 2;
  const cy = v.box.y + v.box.h / 2;
  const extent = Math.abs(v.box.w * Math.cos(ang)) + Math.abs(v.box.h * Math.sin(ang));
  const t = clamp01(extent > 0 ? ((px - cx) * Math.cos(ang) + (py - cy) * Math.sin(ang)) / extent + 0.5 : 0.5);
  let i = 0;
  while (i < stops.length - 2 && t > (pos[i + 1] ?? 1)) i++;
  const a = stops[i]!;
  const b = stops[Math.min(i + 1, stops.length - 1)]!;
  const span = (pos[Math.min(i + 1, stops.length - 1)] ?? 1) - (pos[i] ?? 0);
  const k = span > 0 ? clamp01((t - (pos[i] ?? 0)) / span) : 0;
  return { hex: mix(a.hex, b.hex, k), alpha: a.alpha + (b.alpha - a.alpha) * k };
}

function composite(v: ShapeView, below: Backdrop, at: { x: number; y: number }): Backdrop | null {
  const fill: ReadFill | null = v.fill;
  if (!fill || fill.type === "none") return null;
  if (fill.type === "solid") {
    if (fill.alpha >= 0.999) return { hex: fill.hex };
    return below === "unknown" ? "unknown" : { hex: mix(below.hex, fill.hex, fill.alpha) };
  }
  if (fill.type === "gradient") {
    const g = gradientAt(v, at.x, at.y);
    if (!g) return "unknown";
    if (g.alpha >= 0.999) return { hex: g.hex };
    return below === "unknown" ? "unknown" : { hex: mix(below.hex, g.hex, g.alpha) };
  }
  return "unknown"; // patterns, other fills: no single color to test against
}

const contrast: LintRule<Deck> = {
  name: "contrast",
  description:
    "WCAG contrast between text and what is behind it (4.5:1, or 3:1 for large text). Text on a picture is measured against the mean luminance of the picture cells under it, mixed with a solid or gradient scrim between picture and text. The quiet chapter numeral of Section Header slides (up to 3 digits at 120 pt or more) is exempt.",
  check: perSlide(({ info: si, shapes, deck }, report, o) => {
    const d = info(deck);
    const bgFill = slideBackground(si.slide);
    const base: Backdrop = bgFill?.type === "solid" ? { hex: bgFill.hex } : bgFill ? "unknown" : { hex: deck.schemeColor("bg1") ?? "FFFFFF" };
    const normal = num(o, "minRatio", 4.5);
    const largeNeed = num(o, "minRatioLarge", 3);
    shapes.forEach((v, index) => {
      if (!v.box || !hasText(v)) return;
      if (/^\s*\d{1,3}\s*$/.test(v.text) && maxSize(v) >= 120 && /^section header$/i.test(si.layout)) return;
      const ink = inkBox(v) ?? v.box;
      const centre = { x: ink.x + ink.w / 2, y: ink.y + ink.h / 2, w: 0.1, h: 0.1 };
      // Paint everything below the text in z-order, then the shape's own fill.
      let backdrop: Backdrop = base;
      for (const under of shapes.slice(0, index)) {
        if (!under.box || !contains(under.box, centre, 0)) continue;
        if (under.type === "image" && under.image) {
          const stats = d.stats(under.image.part);
          const luma = stats ? lumaUnder(under.box, ink, stats) : null;
          backdrop = luma === null ? "unknown" : { hex: lumaToHex(luma) };
          continue;
        }
        const next = composite(under, backdrop, centre);
        if (next) backdrop = next;
      }
      const own = composite(v, backdrop, centre);
      if (own) backdrop = own;
      if (backdrop === "unknown") return;
      const bgHex = backdrop.hex;
      const isLarge = (r: { size: number; bold: boolean }) => r.size >= 18 || (r.bold && r.size >= 14);
      let worst: { ratio: number; size: number; bold: boolean; color: string } | null = null;
      for (const p of v.paragraphs) {
        for (const r of p.runs) {
          if (!r.text.trim() || !r.color) continue;
          const ratio = contrastRatio(r.color, bgHex);
          const need = isLarge(r) ? largeNeed : normal;
          if (ratio < need && (!worst || ratio / need < worst.ratio / (isLarge(worst) ? largeNeed : normal))) worst = { ratio, size: r.size, bold: r.bold, color: r.color };
        }
      }
      if (worst) {
        const large = isLarge(worst);
        report({
          ...tgt(v),
          severity: worst.ratio < (large ? 2 : 3) ? "error" : "warning",
          message: `text of ${label(v)} (#${worst.color}, ${worst.size} pt) on #${bgHex} has contrast ${round2(worst.ratio)}:1; needs ${large ? largeNeed : normal}:1`,
          fix: 'Use the "text" role on light backgrounds and "bg" on dark or accent fills, darken/lighten the fill, or put a scrim between picture and text.',
        });
      }
    });
  }),
};

/**
 * Names of Morph shapes that a neighbouring slide shows on the slide, where Morph runs between the
 * two: into this slide (the previous slide shows it) or out of it (the next slide shows it). Such a
 * shape may wait outside the slide, so Morph flies it in or out instead of fading it.
 */
function morphStaging(deck: Deck, slide: Slide, size: { w: number; h: number }): Set<string> {
  const slides = info(deck).slides;
  const i = slides.findIndex((s) => s.slide === slide);
  const visible = (si: SlideInfo | undefined) =>
    si ? si.views.filter((v) => v.ref.morph && v.box && v.box.x + v.box.w > 0 && v.box.y + v.box.h > 0 && v.box.x < size.w && v.box.y < size.h).map((v) => v.ref.name) : [];
  const names = new Set<string>();
  if (readTransition(slide)?.type === "morph") for (const n of visible(slides[i - 1])) names.add(n);
  const next = slides[i + 1];
  if (next && readTransition(next.slide)?.type === "morph") for (const n of visible(next)) names.add(n);
  return names;
}

const offSlide: LintRule<Deck> = {
  name: "off-slide",
  description: "Shape lies partly or completely outside the slide. Pictures may bleed over the edge as long as at least 60 % of the frame is on the slide (option minPictureShare); a Morph zoom target (a !! picture on a slide entered by Morph) may bleed further. A Morph shape parked outside the slide is fine when a neighbouring slide shows it and Morph runs between the two (it flies in or out).",
  check: perSlide(({ shapes, size, slide, deck }, report, o) => {
    const minShare = num(o, "minPictureShare", 0.6);
    // Morph-Zoom: the close-up is the same picture enlarged beyond the edges (docs/design/motion.md).
    const zoomed = (v: ShapeView) => v.ref.morph && readTransition(slide)?.type === "morph";
    const parked = morphStaging(deck, slide, size);
    for (const v of shapes) {
      if (!v.box || v.ref.depth > 0) continue;
      const b = v.box;
      const outside = b.x + b.w <= 0 || b.y + b.h <= 0 || b.x >= size.w || b.y >= size.h;
      if (outside && v.ref.morph && parked.has(v.ref.name)) continue;
      const tol = 1.5;
      const partly = b.x < -tol || b.y < -tol || b.x + b.w > size.w + tol || b.y + b.h > size.h + tol;
      if (outside) report({ ...tgt(v), severity: "error", message: `${label(v)} is completely outside the slide`, fix: `Move it inside 0..${round2(size.w)} x 0..${round2(size.h)} pt or remove it.` });
      else if (partly && v.type === "image") {
        const on = intersection(b, { x: 0, y: 0, w: size.w, h: size.h });
        const share = on ? area(on) / Math.max(1, area(b)) : 0;
        if (share < minShare && !zoomed(v)) report({ ...tgt(v), severity: "warning", message: `picture ${label(v)} has only ${pct(share)} of its frame on the slide (bleed is fine from ${pct(minShare)})`, fix: "Move the picture so that more of it is visible, or crop it." });
      } else if (partly && (hasText(v) || v.type === "table" || v.type === "chart")) {
        report({ ...tgt(v), severity: "warning", message: `${label(v)} extends beyond the slide edge (x ${round2(b.x)}, y ${round2(b.y)}, w ${round2(b.w)}, h ${round2(b.h)})`, fix: "Move or shrink it so its content stays on the slide." });
      }
    }
  }),
};

const overlap: LintRule<Deck> = {
  name: "overlap",
  description: "Two texts collide, or text sits half on and half off a picture. Shapes that lie completely outside the slide (parked Morph shapes) are not compared; off-slide judges those.",
  check: perSlide(({ shapes, size }, report) => {
    // Only readable text counts: a lone decorative glyph (an oversized quotation mark) may sit close to text.
    const readable = (v: ShapeView) => /[\p{L}\p{N}]/u.test(v.text);
    const outside = (v: ShapeView) => !!v.box && (v.box.x + v.box.w <= 0 || v.box.y + v.box.h <= 0 || v.box.x >= size.w || v.box.y >= size.h);
    const texts = shapes.filter((v) => readable(v) && v.box && !outside(v) && v.ref.depth === 0 && Math.abs(v.rotation) < 1).map((v) => ({ v, ink: inkBox(v)! }));
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i]!;
        const b = texts[j]!;
        const hit = intersection(a.ink, b.ink);
        if (!hit) continue;
        const share = area(hit) / Math.max(1, Math.min(area(a.ink), area(b.ink)));
        if (share > 0.08 && hit.h > 3 && hit.w > 3) {
          report({ ...tgt(b.v), severity: share > 0.3 ? "error" : "warning", message: `text of ${label(b.v)} overlaps text of ${label(a.v)}`, fix: "Move one of them or reduce its size; shape.distribute can space stacked items evenly." });
        }
      }
      for (const pic of shapes) {
        if (pic.type !== "image" || !pic.box || pic.ref.depth > 0) continue;
        const a = texts[i]!;
        const hit = intersection(a.ink, pic.box);
        if (!hit || contains(pic.box, a.ink, 2)) continue;
        const share = area(hit) / Math.max(1, area(a.ink));
        if (share > 0.15) report({ ...tgt(a.v), severity: "warning", message: `text of ${label(a.v)} runs across the edge of picture ${label(pic)}`, fix: "Place the text fully on the picture (with an overlay for legibility) or fully beside it." });
      }
    }
  }),
};

const imageDistortion: LintRule<Deck> = {
  name: "image-distortion",
  description: "Picture is stretched: its frame does not match the aspect ratio of the (cropped) image.",
  check: perSlide(({ shapes }, report) => {
    for (const v of shapes) {
      if (!v.image || !v.box || v.box.w <= 0 || v.box.h <= 0) continue;
      const c = v.image.crop;
      const visible = (v.image.width * (1 - c.l - c.r)) / (v.image.height * (1 - c.t - c.b));
      const frame = v.box.w / v.box.h;
      const off = Math.abs(frame / visible - 1);
      if (off > 0.03) {
        report({ ...tgt(v), severity: off > 0.1 ? "error" : "warning", message: `picture ${label(v)} is distorted by ${Math.round(off * 100)} % (frame ${round2(frame)}:1, image ${round2(visible)}:1)`, fix: 'Re-add it with shape.addImage and fit "cover" (crops) or "contain" (keeps everything); do not resize pictures to arbitrary boxes.' });
      }
    }
  }),
};

const fontCount: LintRule<Deck> = {
  name: "font-families",
  description: "More than two font families in one deck.",
  check(deck, report) {
    const families = new Map<string, number>();
    for (const si of info(deck).slides) for (const v of si.views) for (const p of v.paragraphs) for (const r of p.runs) if (r.text.trim()) families.set(r.family, families.get(r.family) ?? si.index);
    if (families.size > 2) {
      report({ severity: "warning", message: `the deck uses ${families.size} font families: ${[...families.keys()].join(", ")}`, fix: 'Stick to the theme fonts ("heading" and "body").' });
    }
  },
};

const emptyShapes: LintRule<Deck> = {
  name: "empty-shape",
  description: "Text boxes or placeholders without content.",
  check: perSlide(({ shapes }, report) => {
    for (const v of shapes) {
      if (v.ref.kind !== "sp" || hasText(v)) continue;
      const invisible = (!v.fill || v.fill.type === "none") && !v.hasLine;
      if (v.placeholder && !["sldNum", "dt", "ftr", "hdr"].includes(v.placeholder.type)) {
        report({ ...tgt(v), severity: "warning", message: `placeholder ${label(v)} is empty`, fix: "Fill it with shape.setText or delete it with shape.remove." });
      } else if (invisible && v.type === "text") {
        report({ ...tgt(v), severity: "warning", message: `text box ${label(v)} is empty and invisible`, fix: "Remove it with shape.remove." });
      }
    }
  }),
};

const stockPhrases: LintRule<Deck> = {
  name: "stock-phrases",
  description:
    "Phrases and habits that make a deck read as machine-written: English and German stock phrases, emoji bullets, staccato triples (three sentences of at most four words in a row, info), comma triples as a title (info) and em/en dashes without spaces in titles.",
  check: perSlide(({ shapes, info: si }, report, o) => {
    const maxWords = num(o, "staccatoWords", 4);
    for (const v of shapes) {
      const hits = findStockPhrases(v.text);
      if (hits.length) report({ ...tgt(v), severity: "warning", message: `${label(v)} contains stock phrasing: ${hits.map((h) => `"${h}"`).join(", ")}`, fix: "Say the concrete thing instead: a number, a name, a verb." });
      if (v.paragraphs.filter((p) => startsWithEmoji(p.text)).length >= 2) {
        report({ ...tgt(v), severity: "warning", message: `${label(v)} uses emoji as bullets`, fix: "Use real list bullets (bullet: true) and let the words carry the meaning." });
      }
      // Staccato also across paragraphs: "Open a deck.\nChange one thing.\nDiff the file."
      if (hasText(v) && v !== si.title && hasStaccatoTriple(v.text, maxWords)) {
        report({ ...tgt(v), severity: "info", message: `${label(v)} reads as staccato: three sentences of ${maxWords} words or fewer in a row`, fix: "Write what you mean as one sentence, even when it has two or five points." });
      }
    }
    if (si.title && si.titleText) {
      if (isCommaTriple(si.titleText)) report({ ...tgt(si.title), severity: "info", message: `the title of the slide is a list of three: "${si.titleText}"`, fix: "Name the actual number of points, or state the result as a sentence." });
      if (hasUnspacedDash(si.titleText)) report({ ...tgt(si.title), severity: "warning", message: `the title uses a dash without spaces ("${si.titleText}"), a typical machine habit`, fix: "Split it into two sentences or use a comma or colon." });
    }
  }),
};

// ── anti-slop: visual ────────────────────────────────────────────────────────

interface Label {
  v: ShapeView;
  text: string;
  /** Same text on at least three consecutive slides: a chapter tracker, not a kicker. */
  tracker: boolean;
}

/** Rendered labels above the title: capitals, tracking above 0.5 pt, at most 14 pt, not top right. */
function slideLabels(si: SlideInfo, size: { w: number; h: number }): { v: ShapeView; text: string }[] {
  const t = si.title?.box;
  if (!si.title || !t) return [];
  const out: { v: ShapeView; text: string }[] = [];
  for (const v of si.views) {
    if (v === si.title || !v.box || !hasText(v) || v.ref.depth > 0) continue;
    if (v.ref.id?.endsWith(".status") || v.box.x >= (size.w * 2) / 3) continue;
    if (v.box.y + v.box.h / 2 >= t.y) continue;
    const runs = v.paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()));
    if (runs.length === 0) continue;
    const caps = runs.every((r) => r.upper) || (/\p{L}{2}/u.test(v.text) && v.text === v.text.toUpperCase());
    const tracked = runs.some((r) => r.tracking > 0.5);
    if (caps && tracked && Math.max(...runs.map((r) => r.size)) <= 14) out.push({ v, text: v.text.replace(/\s+/g, " ").trim() });
  }
  return out;
}

function deckLabels(d: DeckInfo): { si: SlideInfo; labels: Label[] }[] {
  const raw = d.slides.map((si) => ({ si, labels: slideLabels(si, d.size) }));
  // Runs of identical label text over consecutive slides.
  const key = (t: string) => t.toLowerCase();
  const out = raw.map(({ si, labels }) => ({ si, labels: labels.map((l) => ({ ...l, tracker: false })) as Label[] }));
  const texts = new Set(raw.flatMap((r) => r.labels.map((l) => key(l.text))));
  for (const text of texts) {
    let start = -1;
    const close = (end: number) => {
      if (start >= 0 && end - start >= 3) for (let i = start; i < end; i++) for (const l of out[i]!.labels) if (key(l.text) === text) l.tracker = true;
      start = -1;
    };
    out.forEach((r, i) => {
      if (r.labels.some((l) => key(l.text) === text)) {
        if (start < 0) start = i;
      } else close(i);
    });
    close(out.length);
  }
  return out;
}

const kickerOveruse: LintRule<Deck> = {
  name: "kicker-overuse",
  description:
    "Label above the title (rendered as capitals, tracking above 0.5 pt, at most 14 pt, top left): warning when more than 25 % of the slides have one (option maxShare) and the texts do not stay the same over at least three consecutive slides (a chapter tracker); error when the label is a slide-type word (timeline, overview, thesis, ...). Status fields top right do not count.",
  check(deck, report, o) {
    const d = info(deck);
    const labelled = deckLabels(d).map((x) => ({ si: x.si, labels: x.labels.filter((l) => !l.tracker) }));
    for (const { si, labels } of labelled) {
      for (const l of labels) {
        if (isSlideTypeWord(l.text)) report({ ...tgt(l.v), slide: si.index, severity: "error", message: `label "${l.text}" above the title only names the slide type`, fix: "Delete the label; if the slide needs a category, use `status` (top right) or deck.setSections for a chapter tracker." });
      }
    }
    const count = labelled.filter((x) => x.labels.length > 0).length;
    const share = d.slides.length ? count / d.slides.length : 0;
    if (count > 0 && share > num(o, "maxShare", 0.25)) {
      report({ severity: "warning", message: `${count} of ${d.slides.length} slides (${pct(share)}) carry a label above the title`, fix: "Delete the labels. Professional decks use a label only as a chapter tracker (same text over a whole section) or as a status with new information." });
    }
  },
};

const kickerIgnored: LintRule<Deck> = {
  name: "kicker-ignored",
  description: "The deprecated `kicker` field was sent to slide.add: it is no longer rendered.",
  check(deck, report) {
    const records = slideRecords(deck);
    for (const si of info(deck).slides) {
      if (si.slide.key && records[si.slide.key]?.kicker) {
        report({ slide: si.index, severity: "info", message: 'the `kicker` field was ignored: labels above the title are no longer rendered (anti-slop V1)', fix: "Use `status` for a short note top right with new information, or deck.setSections for a chapter tracker; otherwise put the information into the title." });
      }
    }
  },
};

const accentPhrase: LintRule<Deck> = {
  name: "accent-phrase-overuse",
  description: "Title set in two colors (half the title in the accent color): warning from the second such slide in the deck, or when the colored part exceeds 40 % of the characters (option maxShare).",
  check(deck, report, o) {
    let hits = 0;
    for (const si of info(deck).slides) {
      if (!si.title) continue;
      const chars = new Map<string, number>();
      for (const p of si.title.paragraphs) for (const r of p.runs) if (r.text.trim()) chars.set(r.color ?? "inherit", (chars.get(r.color ?? "inherit") ?? 0) + r.text.replace(/\s/g, "").length);
      if (chars.size < 2) continue;
      hits++;
      const total = [...chars.values()].reduce((a, b) => a + b, 0);
      // The base is the inherited title color when there is one, else the most frequent color.
      const base = chars.has("inherit") ? chars.get("inherit")! : Math.max(...chars.values());
      const share = (total - base) / total;
      if (hits >= 2 || share > num(o, "maxShare", 0.4)) {
        report({ ...tgt(si.title), slide: si.index, severity: "warning", message: `title in two colors (${pct(share)} of it colored)${hits >= 2 ? `; ${hits}. slide in this deck with that device` : ""}`, fix: "Set the title in one color; mark at most one word, and only once in the deck." });
      }
    }
  },
};

const DIGIT_START = /^[\s+\-−~€$£]*\d/;

/** Three or more big numbers (first character a digit, 48 pt and up) at the same height. */
function kpiRow(si: SlideInfo, minSize: number): ShapeView[] | null {
  const big = si.views.filter((v) => v.box && v.ref.depth >= 0 && hasText(v) && DIGIT_START.test(v.text) && maxSize(v) >= minSize);
  for (const a of big) {
    const cy = a.box!.y + a.box!.h / 2;
    const row = big.filter((b) => Math.abs(b.box!.y + b.box!.h / 2 - cy) <= 12);
    if (new Set(row.map((b) => Math.round(b.box!.x / 6))).size >= 3) return row;
  }
  return null;
}

const hasSourceLine = (si: SlideInfo) => si.views.some((v) => v.paragraphs.some((p) => SOURCE_RE.test(p.text)));

const kpiRowRule: LintRule<Deck> = {
  name: "kpi-row",
  description: "Three or more text boxes of 48 pt and up at the same height whose text starts with a digit: info on the first slide of the deck, warning from the second; warning as well when the slide has no source line (Source/Quelle/Note).",
  check(deck, report, o) {
    let n = 0;
    for (const si of info(deck).slides) {
      const row = kpiRow(si, num(o, "minSize", 48));
      if (!row) continue;
      n++;
      report({ slide: si.index, severity: n >= 2 ? "warning" : "info", target: row[0]!.ref.id ?? undefined, message: `row of ${row.length} big figures (${n}. such slide in the deck)`, fix: "Show numbers in context: a chart or table with a comment, or one single big number alone on the slide." } as Omit<Finding, "rule">);
      if (!hasSourceLine(si)) report({ slide: si.index, severity: "warning", message: "figures without a source line", fix: 'Add a text box that starts with "Source:" (or "Quelle:") and the unit and date of the numbers.' });
    }
  },
};

function lineThickness(v: ShapeView): number | null {
  const w = select(v.ref.el, "p:spPr/a:ln")[0]?.getAttribute("w");
  return w ? Number(w) / 12700 : null;
}

const isLineLike = (v: ShapeView) => v.type === "line" || v.geometry === "line" || v.geometry === "straightConnector1";

/** A horizontal rule with a text box right above and one right below, both starting at about the same x: a column head rule. */
function isHeadRule(v: ShapeView, texts: ShapeView[]): boolean {
  const b = v.box;
  if (!b || b.h > 2) return false;
  const above = texts.filter((t) => t.box!.x < b.x + b.w && t.box!.x + t.box!.w > b.x && b.y - (t.box!.y + t.box!.h) >= -2 && b.y - (t.box!.y + t.box!.h) <= 16);
  const below = texts.filter((t) => t.box!.x < b.x + b.w && t.box!.x + t.box!.w > b.x && t.box!.y - b.y >= -2 && t.box!.y - b.y <= 24);
  return above.some((a) => below.some((c) => Math.abs(a.box!.x - c.box!.x) <= 6));
}

function decorItems(si: SlideInfo): ShapeView[] {
  const texts = si.views.filter((v) => v.box && hasText(v));
  const out: ShapeView[] = [];
  for (const v of si.views) {
    if (!v.box) continue;
    if (isLineLike(v)) {
      const t = lineThickness(v) ?? 0.75;
      if (t < 2 && !isHeadRule(v, texts)) out.push(v);
    } else if (v.type === "shape" && v.geometry === "rect" && !hasText(v) && v.fill?.type === "solid" && Math.min(v.box.w, v.box.h) < 2 && !isHeadRule(v, texts)) out.push(v);
  }
  return out;
}

const decorLines: LintRule<Deck> = {
  name: "decor-lines",
  description:
    "Lines or rectangles thinner than 2 pt outside tables and charts: warning from 2 per slide (option perSlide) or when more than 50 % of the slides have one (option maxShare). A column head rule (text directly above and below it, same left edge) is structural and does not count; lines of 2 pt and more never count.",
  check(deck, report, o) {
    const d = info(deck);
    let slidesWith = 0;
    for (const si of d.slides) {
      const items = decorItems(si);
      if (items.length > 0) slidesWith++;
      if (items.length >= num(o, "perSlide", 2)) report({ slide: si.index, severity: "warning", target: items[0]!.ref.id ?? undefined, message: `${items.length} hairlines or thin bars on one slide`, fix: "Delete decorative rules; separate with space. Keep lines that carry data (axes, table rows) at 2 pt or more." } as Omit<Finding, "rule">);
    }
    const share = d.slides.length ? slidesWith / d.slides.length : 0;
    if (share > num(o, "maxShare", 0.5)) report({ severity: "warning", message: `${slidesWith} of ${d.slides.length} slides (${pct(share)}) carry decorative hairlines`, fix: "Drop the rule decoration for the whole deck." });
  },
};

const CARD_GEOMETRY = new Set(["rect", "roundRect", "round1Rect", "round2SameRect", "snip1Rect"]);

function cardRow(si: SlideInfo, size: { w: number; h: number }): ShapeView[] | null {
  const cards = si.views.filter((v) => v.box && v.ref.depth >= 0 && v.type === "shape" && v.geometry && CARD_GEOMETRY.has(v.geometry) && (v.fill?.type === "solid" || v.fill?.type === "gradient") && v.box.w >= 40 && v.box.h >= 40 && area(v.box) < size.w * size.h * 0.4);
  const connectors = si.views.filter((v) => v.box && (v.type === "line" || /arrow|chevron|line|connector/i.test(v.geometry ?? "")));
  for (const a of cards) {
    const row = cards
      .filter((b) => Math.abs(b.box!.y - a.box!.y) <= 6 && Math.abs(b.box!.h - a.box!.h) <= Math.max(3, a.box!.h * 0.04) && Math.abs(b.box!.w - a.box!.w) <= Math.max(3, a.box!.w * 0.04))
      .sort((p, q) => p.box!.x - q.box!.x);
    if (row.length < 3) continue;
    let linked = 0;
    for (let i = 0; i + 1 < row.length; i++) {
      const left = row[i]!.box!.x + row[i]!.box!.w;
      const right = row[i + 1]!.box!.x;
      if (connectors.some((c) => c.box!.x + c.box!.w / 2 >= left - 6 && c.box!.x + c.box!.w / 2 <= right + 6 && c.box!.y <= a.box!.y + a.box!.h + 6 && c.box!.y + c.box!.h >= a.box!.y - 6)) linked++;
    }
    if (linked >= Math.max(1, (row.length - 1) / 2)) continue; // a process chain is a diagram
    return row;
  }
  return null;
}

const cardGrid: LintRule<Deck> = {
  name: "card-grid",
  description: "Three or more equally sized filled rectangles in a row: info on the first two slides of the deck, warning from the third (option warnFrom). Cards linked by connector lines or arrows are a process diagram and do not count.",
  check(deck, report, o) {
    const d = info(deck);
    let n = 0;
    for (const si of d.slides) {
      const row = cardRow(si, d.size);
      if (!row) continue;
      n++;
      report({ slide: si.index, severity: n >= num(o, "warnFrom", 3) ? "warning" : "info", target: row[0]!.ref.id ?? undefined, message: `${row.length} equally sized cards in a row (${n}. such slide in the deck)`, fix: "Use free columns without a filled surface unless the items are really separate units; connect them with arrows if it is a process." } as Omit<Finding, "rule">);
    }
  },
};

/** Sizes (rounded to 0.5 pt) that carry at least `minShare` of the deck's text. */
function typeScale(d: DeckInfo, minShare: number): { sizes: number[]; total: number } {
  const note = noteSize(d.deck);
  const chars = new Map<number, number>();
  let total = 0;
  for (const si of d.slides) {
    for (const v of si.views) {
      if (inFooter(v, d.size.h)) continue;
      const t = v.text.replace(/\s/g, "");
      const numeral = t.length > 0 && t.length <= 3 && /^\d+$/.test(t) && maxSize(v) >= 48;
      if (numeral) continue;
      for (const p of v.paragraphs) {
        for (const r of p.runs) {
          if (r.size <= note + 0.01) continue;
          const n = r.text.replace(/\s/g, "").length;
          if (n === 0) continue;
          const s = Math.round(r.size * 2) / 2;
          chars.set(s, (chars.get(s) ?? 0) + n);
          total += n;
        }
      }
    }
  }
  const sizes = [...chars.entries()].filter(([, n]) => total > 0 && n / total >= minShare).map(([s]) => s).sort((a, b) => a - b);
  return { sizes, total };
}

const typeScaleRule: LintRule<Deck> = {
  name: "type-scale",
  description:
    'Too many font sizes in the deck: more than 7 in "present", more than 8 in "read" (option maxSizes). Counted are sizes (rounded to 0.5 pt) with at least 2 % of the text (option minShare); footer zone, footnotes at or below the note size and a single big chapter numeral (up to 3 digits) are ignored.',
  check(deck, report, o) {
    const present = deck.mode === "present";
    const { sizes } = typeScale(info(deck), num(o, "minShare", 0.02));
    const limit = num(o, "maxSizes", present ? 7 : 8);
    if (sizes.length > limit) report({ severity: "warning", message: `${sizes.length} font sizes carry the text (${sizes.join(", ")} pt); limit in a ${deck.mode} deck: ${limit}`, fix: "Use the theme type scale (display, title, heading, lead, body, small, note) and nothing in between." });
  },
};

/**
 * Slides that only continue the slide before them: Morph transition plus shared "!!" shapes (two or more, at least half).
 * Such a chain is one scene in several states, so the deck-wide rules (layout-monotony, rhythm, evidence-ratio) count it once.
 */
function sceneContinuations(d: { slides: SlideInfo[] }): Set<SlideInfo> {
  const out = new Set<SlideInfo>();
  const names = (si: SlideInfo) => new Set(si.views.filter((v) => v.ref.morph).map((v) => v.ref.name));
  for (let i = 1; i < d.slides.length; i++) {
    const si = d.slides[i]!;
    if (readTransition(si.slide)?.type !== "morph") continue;
    const before = names(d.slides[i - 1]!);
    const own = names(si);
    const shared = [...own].filter((n) => before.has(n)).length;
    // One carried-over title does not make a scene: at least two shapes, and half of the smaller slide, must continue.
    if (shared >= 2 && shared >= Math.min(own.size, before.size) / 2) out.add(si);
  }
  return out;
}

const layoutMonotony: LintRule<Deck> = {
  name: "layout-monotony",
  description:
    'Slides with the same signature (slideSignature: type, title position, columns, picture share, ground, evidence): warning from the 4th slide in a row (option maxRun 3), or when more than 50 % of the slides share one signature (option maxShare; only from minSlides = 5 slides). In "read" decks chart slides (type B) are exempt.',
  check(deck, report, o) {
    const d = info(deck);
    const read = deck.mode === "read";
    const continued = sceneContinuations(d);
    const scenes = d.slides.filter((s) => !continued.has(s));
    const slides = scenes.filter((s) => !(read && s.sig.kind === "B"));
    const maxRun = num(o, "maxRun", 3);
    let run = 0;
    let prev: SlideInfo | null = null;
    for (const si of scenes) {
      if (read && si.sig.kind === "B") {
        run = 0;
        prev = null;
        continue;
      }
      run = prev && prev.sig.key === si.sig.key ? run + 1 : 1;
      if (run === maxRun + 1) report({ slide: si.index, severity: "warning", message: `${run}. slide in a row with the same layout signature (${si.sig.key})`, fix: "Vary the composition: full picture, one centered line, a chart across the width, a color field as a divider." });
      prev = si;
    }
    if (slides.length >= num(o, "minSlides", 5)) {
      const counts = new Map<string, number>();
      for (const s of slides) counts.set(s.sig.key, (counts.get(s.sig.key) ?? 0) + 1);
      const [key, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
      if (n / slides.length > num(o, "maxShare", 0.5)) report({ severity: "warning", message: `${n} of ${slides.length} slides (${pct(n / slides.length)}) share the layout signature ${key}`, fix: "Alternate layouts; the rotation of slide.add variants does this when slides are added without a fixed variant." });
    }
  },
};

const rhythm: LintRule<Deck> = {
  name: "rhythm",
  description:
    'Deck rhythm: one slide type above 40 % of the slides (option maxTypeShare, from minSlides = 5), or more than 6 content slides in a row without a breather (section, one line, full picture; option maxRun). Warning in "present" decks, info in "read" decks.',
  check(deck, report, o) {
    const d = info(deck);
    const severity = deck.mode === "present" ? "warning" : "info";
    const kinds = new Map<string, number>();
    const continued = sceneContinuations(d);
    const scenes = d.slides.filter((s) => !continued.has(s));
    for (const s of scenes) kinds.set(s.sig.kind, (kinds.get(s.sig.kind) ?? 0) + 1);
    if (scenes.length >= num(o, "minSlides", 5)) {
      const [kind, n] = [...kinds.entries()].sort((a, b) => b[1] - a[1])[0]!;
      if (n / scenes.length > num(o, "maxTypeShare", 0.4)) report({ severity, message: `slide type ${kind} makes up ${n} of ${scenes.length} slides (${pct(n / scenes.length)})`, fix: "Mix in other slide types: chart, picture, process, a single statement." });
    }
    const maxRun = num(o, "maxRun", 6);
    let run = 0;
    for (const si of scenes) {
      if (!si.content || si.sig.breather) {
        run = 0;
        continue;
      }
      run++;
      if (run === maxRun + 1) report({ slide: si.index, severity, message: `${run} content slides in a row without a breather`, fix: "Add a chapter slide, a one-line slide or a full picture." });
    }
  },
};

// ── anti-slop: text ──────────────────────────────────────────────────────────

const titleClaim: LintRule<Deck> = {
  name: "title-claim",
  description:
    'Titles of content slides should state a claim. "present": warning under 3 words (option minWords), info without a verb and without a question mark. "read": warning under 6 words or without a verb. The verb check is a heuristic (word lists and suffix rules for English and German, see titleHasVerb) and can be wrong. Titles of Title Slide, Section Header, Closing, Statement and Full Picture slides are not checked.',
  check(deck, report, o) {
    const present = deck.mode === "present";
    const minWords = num(o, "minWords", present ? 3 : 6);
    const lang = deck.meta("kontor.lang")?.slice(0, 2);
    for (const si of info(deck).slides) {
      if (!si.content || FREE_TITLE_LAYOUTS.test(si.layout) || !si.title || !si.titleText) continue;
      const words = countWords(si.titleText);
      const verb = titleHasVerb(si.titleText, lang);
      const t = { ...tgt(si.title), slide: si.index };
      if (words < minWords) report({ ...t, severity: "warning", message: `title "${si.titleText}" has ${words} words; a claim needs at least ${minWords}`, fix: "State the result as a sentence: what is true, by how much, compared to what." });
      else if (!present && !verb) report({ ...t, severity: "warning", message: `title "${si.titleText}" seems to have no verb (heuristic)`, fix: "Write the title as a full sentence with the result in it." });
      else if (present && !verb && !si.titleText.includes("?")) report({ ...t, severity: "info", message: `title "${si.titleText}" has no verb and no question mark (heuristic)`, fix: "Make it a claim or a question; a topic label tells the audience nothing." });
    }
  },
};

const titlePattern: LintRule<Deck> = {
  name: "title-pattern",
  description: 'Title patterns of generated decks: starting with a number word ("Three rules for ...") or two equally long parts around a comma ("Faster deploys, quieter nights"). Info from the second hit in the deck (option fromHit).',
  check(deck, report, o) {
    let n = 0;
    for (const si of info(deck).slides) {
      if (!si.content || !si.title || !si.titleText) continue;
      const kind = startsWithNumberWord(si.titleText) ? "starts with a number word" : isParallelPair(si.titleText) ? "two parallel parts around a comma" : null;
      if (!kind) continue;
      n++;
      if (n >= num(o, "fromHit", 2)) report({ ...tgt(si.title), slide: si.index, severity: "info", message: `title "${si.titleText}" ${kind} (${n}. hit in the deck)`, fix: "Name the result in the title; the number belongs in the content." });
    }
  },
};

const titleLines: LintRule<Deck> = {
  name: "title-lines",
  description: "A title that needs more than 2 lines (option maxLines), measured with the font metrics. On Title Slide, Section Header, Statement, Full Picture and Closing the sentence is the slide; there the limit is 3 (option maxLinesFree).",
  check(deck, report, o) {
    for (const si of info(deck).slides) {
      const v = si.title;
      if (!v?.box || v.vertical) continue;
      const availW = v.box.w - v.insets[0] - v.insets[2];
      if (availW <= 0) continue;
      const m = measureParagraphs(v.paragraphs, v.wrap ? availW : 1e6);
      // Where the sentence is the slide (title, chapter, statement, full picture, closing) three lines are the design.
      const max = FREE_TITLE_LAYOUTS.test(si.layout) ? num(o, "maxLinesFree", 3) : num(o, "maxLines", 2);
      if (m.lineCount > max) report({ ...tgt(v), slide: si.index, severity: "warning", message: `title needs ${m.lineCount} lines`, fix: "Shorten the title to " + (max === 2 ? "two" : String(max)) + " lines or fewer; split a long claim between title and first line of text." });
    }
  },
};

const closingCliche: LintRule<Deck> = {
  name: "closing-cliche",
  description: 'The last slide is "Questions?" / "Thank you" (and the German equivalents).',
  check(deck, report) {
    const d = info(deck);
    const si = d.slides[d.slides.length - 1];
    if (!si) return;
    const candidate = si.title ?? [...si.views].filter((v) => v.box && hasText(v)).sort((a, b) => maxSize(b) - maxSize(a))[0];
    if (candidate && CLOSING_CLICHE.test(candidate.text.trim())) report({ ...tgt(candidate), slide: si.index, severity: "info", message: `closing slide says "${candidate.text.trim().replace(/\s+/g, " ")}"`, fix: "End on the core message or the next step; add contact details if people should reach you." });
  },
};

const missingSource: LintRule<Deck> = {
  name: "missing-source",
  description: 'Slide with a chart or table and no text starting with "Source", "Sources", "Quelle", "Note" or "Hinweis": info in "present", warning in "read". Slides with a figure row are covered by kpi-row.',
  check(deck, report, o) {
    const severity = deck.mode === "read" ? "warning" : "info";
    const minSize = num(o, "kpiMinSize", 48);
    for (const si of info(deck).slides) {
      if (!si.content) continue;
      if (!si.views.some((v) => v.type === "chart" || v.type === "table") || kpiRow(si, minSize) || hasSourceLine(si)) continue;
      report({ slide: si.index, severity, message: "chart or table without a source line", fix: 'Add a small text box that starts with "Source:" (or "Quelle:") with origin, unit and date.' });
    }
  },
};

const titlePlaceholder: LintRule<Deck> = {
  name: "title-placeholder",
  description: "Slide without a title placeholder (empty outline view, no title for screen readers, layout change has no effect). Warning; info for decks that Kontor did not create.",
  check(deck, report) {
    const ours = deck.meta("kontor.theme") !== undefined;
    for (const si of info(deck).slides) {
      if (si.views.some((v) => v.placeholder && (v.placeholder.type === "title" || v.placeholder.type === "ctrTitle"))) continue;
      report({ slide: si.index, severity: ours ? "warning" : "info", message: "slide has no title placeholder", fix: 'Set the title with shape.addText { placeholder: "title" } or build the slide with slide.add and a layout that has a title.' });
    }
  },
};

const BINGO_TYPES = ["kpi-row", "timeline", "quote", "image-beside-text", "closing-cliche"] as const;

const archetypeBingo: LintRule<Deck> = {
  name: "archetype-bingo",
  description: "A deck of fewer than 15 slides (option maxSlides) with at least four of the five stock slide types: figure row, timeline, quote, picture beside text, closing cliche.",
  check(deck, report, o) {
    const d = info(deck);
    if (d.slides.length >= num(o, "maxSlides", 15)) return;
    const records = slideRecords(deck);
    const found = new Set<string>();
    d.slides.forEach((si, i) => {
      const layout = (si.slide.key && records[si.slide.key]?.layout) || "";
      if (kpiRow(si, 48) || layout === "kpi") found.add("kpi-row");
      const dots = si.views.filter((v) => v.geometry === "ellipse" && v.box && v.box.w <= 24);
      if (layout === "timeline" || (dots.length >= 3 && new Set(dots.map((v) => Math.round(v.box!.y / 6))).size === 1)) found.add("timeline");
      if (layout === "quote" || si.views.some((v) => hasText(v) && /^\s*[“„"]/.test(v.text) && maxSize(v) >= 24 && v.text.trim().length > 3)) found.add("quote");
      if (layout === "image-left" || layout === "image-right" || (si.sig.kind === "A" && (si.sig.image === 1 || si.sig.image === 2) && si.sig.columns >= 2)) found.add("image-beside-text");
      if (i === d.slides.length - 1) {
        const c = si.title ?? si.views.find(hasText);
        if (c && CLOSING_CLICHE.test(c.text.trim())) found.add("closing-cliche");
      }
    });
    if (found.size >= num(o, "minTypes", 4)) report({ severity: "info", message: `${found.size} of ${BINGO_TYPES.length} stock slide types in a deck of ${d.slides.length} slides: ${[...found].join(", ")}`, fix: "Let the content decide the slide type; drop the types that only fill space." });
  },
};

/** True when the slide shows a chart, a table or a picture that is more than a placeholder. */
function slideHasEvidence(d: DeckInfo, si: SlideInfo, minEdge: number): boolean {
  return si.views.some((v) => {
    if (v.type === "chart" || v.type === "table") return true;
    if (v.type !== "image" || !v.image) return false;
    const stats = d.stats(v.image.part);
    return !stats || !isPlaceholder(stats, minEdge);
  });
}

/** A gradient, blur or flat area: little change between neighbours and (nearly) no hard step anywhere. */
function isPlaceholder(stats: ImageStats, minEdge: number, minSharp = 0.005): boolean {
  return stats.edgeEnergy < minEdge && (stats.sharpEdges ?? 0) < minSharp;
}

const evidenceRatio: LintRule<Deck> = {
  name: "evidence-ratio",
  description: 'Share of content slides with evidence (a chart, a table, or a picture that passes placeholder-image): warning under 20 % in "present", under 30 % in "read" (option minShare; only from minSlides = 5 slides).',
  check(deck, report, o) {
    const d = info(deck);
    const continued = sceneContinuations(d);
    const scenes = d.slides.filter((s) => !continued.has(s));
    const content = scenes.filter((s) => s.content);
    if (scenes.length < num(o, "minSlides", 5) || content.length === 0) return;
    const minEdge = num(o, "minEdgeEnergy", 0.02);
    const withEvidence = content.filter((s) => slideHasEvidence(d, s, minEdge)).length;
    const limit = num(o, "minShare", deck.mode === "read" ? 0.3 : 0.2);
    if (withEvidence / content.length < limit) report({ severity: "warning", message: `${withEvidence} of ${content.length} content slides (${pct(withEvidence / content.length)}) show evidence; expected at least ${pct(limit)}`, fix: "Replace decorative text slides with a chart, a table, a screenshot or a real photo of the subject." });
  },
};

// ── structure, fonts, ghosts ─────────────────────────────────────────────────

const HUE_BUCKETS = 12;

/** Hue bucket (30 degrees wide, centered on red, yellow, ...) of a saturated color; null for greys and near-black. */
function hueBucket(hex: string, minSat: number): number | null {
  const { r, g, b } = parseHex(hex);
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max < 0.15 || max === 0 || (max - min) / max < minSat) return null;
  const d = max - min;
  const R = r / 255, G = g / 255, B = b / 255;
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = (h * 60 + 360) % 360;
  return Math.floor(((h + 15) % 360) / (360 / HUE_BUCKETS));
}

const colorCount: LintRule<Deck> = {
  name: "color-count",
  description: "More than 2 colorful hues (saturation of 25 % and up, 30-degree hue buckets) in text and fills on one slide, outside charts and pictures (options maxHues, minSaturation).",
  check: perSlide(({ info: si, shapes, slide }, report, o) => {
    const minSat = num(o, "minSaturation", 0.25);
    const hues = new Map<number, string>();
    const add = (hex: string | null | undefined) => {
      if (!hex) return;
      const b = hueBucket(hex, minSat);
      if (b !== null && !hues.has(b)) hues.set(b, hex.replace("#", "").toUpperCase());
    };
    const bg = slideBackground(slide);
    if (bg?.type === "solid") add(bg.hex);
    for (const v of shapes) {
      if (v.type === "image" || v.type === "chart") continue;
      if (v.fill?.type === "solid") add(v.fill.hex);
      else if (v.fill?.type === "gradient") for (const s of v.fill.stops) add(s.hex);
      for (const p of v.paragraphs) for (const r of p.runs) if (r.text.trim()) add(r.color);
    }
    const limit = num(o, "maxHues", 2);
    if (hues.size > limit) report({ severity: "warning", message: `${hues.size} colorful hues on one slide (${[...hues.values()].map((h) => "#" + h).join(", ")}); limit ${limit} (${si.layout || "slide"})`, fix: "One accent color per slide outside charts; use accent2 and accent3 for data only." });
  }),
};

const fontTarget: LintRule<Deck> = {
  name: "font-target",
  description: "A font family used in the deck is not safe for the theme's target (portable, microsoft or google): it may be replaced on other machines. Also notes when no exact metrics exist for the font, so text-overflow is approximate.",
  check(deck, report) {
    const target = deck.theme().tokens.target;
    const seen = new Map<string, number>();
    for (const si of info(deck).slides) for (const v of si.views) for (const p of v.paragraphs) for (const r of p.runs) if (r.text.trim() && r.family && !r.family.startsWith("+") && !seen.has(r.family)) seen.set(r.family, si.index);
    for (const [family, first] of seen) {
      if (fontFitsTarget(family, target)) continue;
      const cloud = MICROSOFT_CLOUD_FONTS.some((f) => f.toLowerCase() === family.toLowerCase());
      report({ slide: first, severity: "warning", message: `font "${family}" is not safe for the target "${target}"${cloud ? " (a Microsoft cloud font)" : ""}${metricsQuality(family) === "exact" ? "" : "; there are no exact metrics for it, so text-overflow is approximate"}`, fix: `Use a portable font (Arial, Georgia, Calibri, Cambria ...) or change the theme target.` });
    }
  },
};

const ghostUnresolved: LintRule<Deck> = {
  name: "ghost-unresolved",
  description: 'A placeholder of deck.outline ("Evidence: ...", id ends with .todo) is still on a slide.',
  check: perSlide(({ shapes }, report) => {
    for (const v of shapes) if (v.ref.id?.endsWith(".todo")) report({ ...tgt(v), severity: "error", message: `evidence placeholder ${label(v)} was never replaced`, fix: "Fill the slide with slide.add { replace: <key>, layout, content } and real evidence." });
  }),
};

// ── animation and transitions ────────────────────────────────────────────────

const clickEffects = (fx: EffectInfo[]) => new Set(fx.filter((e) => e.click > 0).map((e) => e.click)).size;
/**
 * Effects of one slide that leave the shape where it is. A fade that runs together with a movement
 * of the same shape (the "enter" recipe: fade plus a short braking move) is one gesture and does not count.
 */
function still(fx: EffectInfo[]): EffectInfo[] {
  const at = (e: EffectInfo) => `${e.shapeId}:${e.paragraph ?? ""}:${e.click}`;
  const moving = new Set(fx.filter((e) => e.moves).map(at));
  return fx.filter((e) => !e.moves && !moving.has(at(e)));
}

const DIAGRAM_LAYOUT = /^(steps|process|timeline|diagram-steps)$/;

const animUniform: LintRule<Deck> = {
  name: "anim-uniform",
  description: 'More than 80 % of the effects are the same type without movement, in a deck with more than 8 effects (option maxShare, minEffects). Only in "present" decks.',
  check(deck, report, o) {
    if (deck.mode === "read") return;
    const all = info(deck).slides.flatMap((s) => effectsOf(s));
    if (all.length <= num(o, "minEffects", 8)) return;
    const byType = new Map<string, number>();
    for (const e of info(deck).slides.flatMap((s) => still(effectsOf(s)))) byType.set(e.effect, (byType.get(e.effect) ?? 0) + 1);
    const [type, n] = [...byType.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    if (n / all.length > num(o, "maxShare", 0.8)) report({ severity: "warning", message: `${n} of ${all.length} effects (${pct(n / all.length)}) are "${type}" without movement`, fix: "Pair fade with a short rise (anim.preset enter) and use wipe for lines and arrows; animate fewer objects." });
  },
};

const animEasing: LintRule<Deck> = {
  name: "anim-easing",
  description: "Moving effects (fly, path, zoom, grow, spin) without deceleration.",
  check(deck, report) {
    for (const si of info(deck).slides) {
      const bad = effectsOf(si).filter((e) => e.moves && e.decel === 0);
      if (bad.length) report({ slide: si.index, severity: "info", message: `${bad.length} moving effect(s) without deceleration (decel)`, fix: "Moving objects should slow down at the end: decel 100000 on every path." });
    }
  },
};

const animClicks: LintRule<Deck> = {
  name: "anim-clicks",
  description:
    '"present": warning above 2 clicks per slide (4 for process, steps and timeline slides) or above 1.5 clicks on average per animated slide (options maxClicks, maxClicksDiagram, maxAverage). "read": every click is a warning.',
  check(deck, report, o) {
    const d = info(deck);
    const read = deck.mode === "read";
    const records = slideRecords(deck);
    let animated = 0;
    let clicks = 0;
    for (const si of d.slides) {
      const fx = effectsOf(si);
      if (fx.length) animated++;
      const n = clickEffects(fx);
      clicks += n;
      if (n === 0) continue;
      if (read) {
        for (const c of [...new Set(fx.filter((e) => e.click > 0).map((e) => e.click))]) report({ slide: si.index, severity: "warning", message: `click ${c} on the slide: a read deck is not presented`, fix: "Remove the animation, or start effects automatically with the slide." });
        continue;
      }
      const diagram = si.sig.kind === "C" || DIAGRAM_LAYOUT.test((si.slide.key && records[si.slide.key]?.layout) || "");
      const limit = diagram ? num(o, "maxClicksDiagram", 4) : num(o, "maxClicks", 2);
      if (n > limit) report({ slide: si.index, severity: "warning", message: `${n} clicks on one slide (limit ${limit})`, fix: "Let effects start with the slide or after the previous one; a click is for a pause the speaker needs." });
    }
    if (!read && animated > 0 && clicks / animated > num(o, "maxAverage", 1.5)) report({ severity: "warning", message: `${round2(clicks / animated)} clicks per animated slide on average (limit ${num(o, "maxAverage", 1.5)})`, fix: "Fewer clicks: only where the speaker really needs a pause." });
  },
};

const animTiming: LintRule<Deck> = {
  name: "anim-timing",
  description: "More than 3 different durations in the deck, an appearance longer than 1000 ms, or a slide that is not fully built after 1600 ms (options maxDurations, maxEntrance, maxBuild).",
  check(deck, report, o) {
    const d = info(deck);
    const durations = new Set<number>();
    for (const si of d.slides) {
      const fx = effectsOf(si);
      for (const e of fx) durations.add(e.duration);
      const slow = fx.filter((e) => e.class === "entrance" && e.duration > num(o, "maxEntrance", 1000));
      if (slow.length) report({ slide: si.index, severity: "info", message: `${slow.length} appearance(s) take longer than ${num(o, "maxEntrance", 1000)} ms (${Math.max(...slow.map((e) => e.duration))} ms)`, fix: "Appearances take 500 to 700 ms." });
      const auto = fx.filter((e) => e.click === 0);
      const end = auto.length ? Math.max(...auto.map((e) => e.end)) : 0;
      if (end > num(o, "maxBuild", 1600)) report({ slide: si.index, severity: "info", message: `the slide is fully built only after ${end} ms`, fix: "Stagger in steps of 100 ms (at most 600 ms in total) and keep appearances short." });
    }
    if (durations.size > num(o, "maxDurations", 3)) report({ severity: "info", message: `${durations.size} different effect durations (${[...durations].sort((a, b) => a - b).join(", ")} ms)`, fix: "Use two durations: 500 ms for fades, 600 to 700 ms for movement." });
  },
};

const GIMMICK_EFFECTS = new Set(["spin", "bounce", "pulse"]);
const CALM_TRANSITIONS = new Set(["fade", "morph", "push", "wipe", "cut", "none"]);

const animGimmick: LintRule<Deck> = {
  name: "anim-gimmick",
  description: "Spin, bounce or pulse effects, and slide transitions other than fade, morph, push, wipe and cut.",
  check(deck, report) {
    for (const si of info(deck).slides) {
      const g = effectsOf(si).filter((e) => GIMMICK_EFFECTS.has(e.effect));
      if (g.length) report({ slide: si.index, severity: "info", message: `gimmick effect(s): ${[...new Set(g.map((e) => e.effect))].join(", ")}`, fix: "Remove it; emphasis comes from color or size, not from motion." });
      const t = readTransition(si.slide)?.type;
      if (t && !CALM_TRANSITIONS.has(t)) report({ slide: si.index, severity: "info", message: `transition "${t}" is a gimmick`, fix: "Use fade, morph, push, wipe or cut." });
    }
  },
};

/** Numeric values and axis maximum of a native chart on `slide`. */
function chartValues(slide: Slide, v: ShapeView): { values: number[]; max: number | null } | null {
  try {
    const blip = descendants(v.ref.el, "c:chart")[0];
    const id = blip?.getAttribute("r:id") ?? Array.from(blip?.attributes ?? []).find((a) => a.localName === "id")?.value;
    const part = id ? slide.deck.package.getRel(slide.part, id)?.partName : null;
    if (!part) return null;
    const root = slide.deck.package.getXml(part).documentElement!;
    const values = select(root, "//c:val//c:v").map((e) => Number(e.textContent)).filter((n) => Number.isFinite(n));
    const max = select(root, "//c:valAx/c:scaling/c:max")[0]?.getAttribute("val");
    return { values, max: max ? Number(max) : null };
  } catch {
    return null;
  }
}

const morphStartState: LintRule<Deck> = {
  name: "morph-start-state",
  description:
    "The slide before a morph transition must be readable on its own: warning when it holds nothing but the title, when all bars of the morph pair (shapes with the same name on both slides) are under 5 % of the largest bar of the next slide, or when all chart values are under 5 % of the axis maximum (option minShare).",
  check(deck, report, o) {
    const d = info(deck);
    const limit = num(o, "minShare", 0.05);
    d.slides.forEach((si, i) => {
      const next = d.slides[i + 1];
      if (!next || readTransition(next.slide)?.type !== "morph") return;
      const warn = (why: string) => report({ slide: si.index, severity: "warning", message: `the start state of the morph into slide ${next.index} is not readable on its own: ${why}`, fix: "Make the first slide complete (real values, visible content); in print, PDF and LibreOffice only this slide shows." });
      const content = si.views.filter((v) => v !== si.title && !inFooter(v, d.size.h) && (hasText(v) || v.type === "image" || v.type === "chart" || v.type === "table" || (v.type === "shape" && v.fill?.type !== "none" && v.fill !== null && v.box && area(v.box) > d.size.w * d.size.h * 0.005)));
      if (content.length === 0) return warn("nothing but the title is on it");
      const byName = new Map(next.views.filter((v) => v.box && v.ref.name).map((v) => [v.ref.name, v]));
      const pairs = si.views.filter((v) => v.box && v.type === "shape" && !hasText(v) && byName.get(v.ref.name)?.box).map((v) => ({ now: v.box!, then: byName.get(v.ref.name)!.box! }));
      if (pairs.length >= 2) {
        const useH = pairs.reduce((s, p) => s + p.then.h, 0) >= pairs.reduce((s, p) => s + p.then.w, 0);
        const dim = (b: Box) => (useH ? b.h : b.w);
        const top = Math.max(...pairs.map((p) => dim(p.then)));
        if (top > 4 && pairs.every((p) => dim(p.now) < limit * top)) return warn(`${pairs.length} shapes start below ${pct(limit)} of their final size`);
      }
      const chart = si.views.find((v) => v.type === "chart");
      if (chart) {
        const cur = chartValues(si.slide, chart);
        const nxt = next.views.find((v) => v.type === "chart");
        const axis = cur?.max ?? (nxt ? Math.max(0, ...(chartValues(next.slide, nxt)?.values ?? [0])) : 0);
        if (cur && cur.values.length >= 2 && axis > 0 && cur.values.every((x) => Math.abs(x) < limit * axis)) warn(`all chart values are under ${pct(limit)} of the axis maximum`);
      }
    });
  },
};

const transitionMix: LintRule<Deck> = {
  name: "transition-mix",
  description: "More than one transition type besides morph and cut in one deck.",
  check(deck, report, o) {
    const types = new Map<string, number>();
    for (const si of info(deck).slides) {
      const t = readTransition(si.slide)?.type;
      if (t && !["morph", "cut", "none"].includes(t)) types.set(t, (types.get(t) ?? 0) + 1);
    }
    if (types.size > num(o, "maxTypes", 1)) report({ severity: "warning", message: `${types.size} transition types in one deck: ${[...types.entries()].map(([t, n]) => `${t} (${n})`).join(", ")}`, fix: "Use one transition for the whole deck (fade) plus morph where objects really move." });
  },
};

const animRead: LintRule<Deck> = {
  name: "anim-read",
  description: 'In "read" decks every appearance animation is an info: nobody presents them.',
  check(deck, report) {
    if (deck.mode !== "read") return;
    for (const si of info(deck).slides) for (const e of effectsOf(si)) if (e.class === "entrance") report({ slide: si.index, severity: "info", message: `appearance animation "${e.effect}" in a read deck`, fix: "Remove it: read decks are scrolled or printed, not presented." });
  },
};

// ── pictures and icons ───────────────────────────────────────────────────────

const isSvgPicture = (v: ShapeView) => v.type === "image" && descendants(v.ref.el).some((e) => e.localName === "svgBlip");
const isCustomShape = (v: ShapeView) => v.ref.kind === "sp" && select(v.ref.el, "p:spPr/a:custGeom").length > 0;

const placeholderImage: LintRule<Deck> = {
  name: "placeholder-image",
  description: "A picture without content: a gradient, blur or flat area (mean difference of neighbouring pixels on a 64 x 64 thumbnail under 2 %, option minEdgeEnergy, and hard steps between fewer than 0.5 % of them, option minSharpEdges - so a night photo or a screenshot of a sparse page is not mistaken for a gradient). Icons (SVG pictures) and pictures under 36 pt are skipped.",
  check(deck, report, o) {
    const d = info(deck);
    const minEdge = num(o, "minEdgeEnergy", 0.02);
    for (const si of d.slides) {
      for (const v of si.views) {
        if (!v.image || !v.box || isSvgPicture(v) || Math.min(v.box.w, v.box.h) < 36) continue;
        const stats = d.stats(v.image.part);
        if (stats && isPlaceholder(stats, minEdge, num(o, "minSharpEdges", 0.005))) report({ ...tgt(v), slide: si.index, severity: "error", message: `picture ${label(v)} has no content (edge energy ${round2(stats.edgeEnergy * 100)} %, limit ${round2(minEdge * 100)} %): it is a gradient, blur or flat area`, fix: "Use a real photo, screenshot or chart (image.search, shape.addImage), or remove the picture." });
      }
    }
  },
};

const imageLayoutMonotony: LintRule<Deck> = {
  name: "image-layout-monotony",
  description: "More than 3 slides (option maxSlides) with their main picture in the same rectangle (within 2 % of the slide size, option tolerance). Pictures under 8 % of the slide (logos) are ignored; slides that continue the previous one by Morph count as one scene.",
  check(deck, report, o) {
    const d = info(deck);
    const tol = num(o, "tolerance", 0.02);
    // A Morph chain is one scene in several states (a camera move through pictures), so it counts once.
    const continued = sceneContinuations(d);
    const mains = d.slides.filter((si) => !continued.has(si)).flatMap((si) => {
      const pic = si.views.filter((v) => v.type === "image" && v.box && area(v.box) >= d.size.w * d.size.h * 0.08).sort((a, b) => area(b.box!) - area(a.box!))[0];
      return pic ? [{ si, box: pic.box! }] : [];
    });
    const used = new Set<number>();
    for (let i = 0; i < mains.length; i++) {
      if (used.has(i)) continue;
      const a = mains[i]!.box;
      const group = mains.map((m, k) => ({ m, k })).filter(({ m }) => Math.abs(m.box.x - a.x) <= tol * d.size.w && Math.abs(m.box.w - a.w) <= tol * d.size.w && Math.abs(m.box.y - a.y) <= tol * d.size.h && Math.abs(m.box.h - a.h) <= tol * d.size.h);
      group.forEach(({ k }) => used.add(k));
      if (group.length > num(o, "maxSlides", 3)) report({ slide: group[num(o, "maxSlides", 3)]!.m.si.index, severity: "warning", message: `${group.length} slides carry their picture in the same place (slides ${group.map(({ m }) => m.si.index).join(", ")})`, fix: "Change size and position of pictures from slide to slide: full bleed, wide band, small inset." });
    }
  },
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const imageAttribution: LintRule<Deck> = {
  name: "image-attribution",
  description: "A picture whose license requires attribution, but the credit text is neither in the notes of its slide nor on any slide of the deck (e.g. a credits slide).",
  check(deck, report) {
    const d = info(deck);
    const credits = deck.credits();
    const onSlides = norm(d.slides.map((si) => si.views.map((v) => v.text).join(" ")).join(" "));
    for (const si of d.slides) {
      const notes = norm(readNotes(si.slide));
      for (const v of si.views) {
        const credit = v.image ? credits[v.image.part] : undefined;
        if (!credit?.attributionRequired) continue;
        const text = norm(credit.text);
        if (text && (notes.includes(text) || onSlides.includes(text))) continue;
        report({ ...tgt(v), slide: si.index, severity: "warning", message: `picture ${label(v)} requires attribution (${credit.license ?? "license"}) but the credit is missing: "${credit.text}"`, fix: "Put the credit into the speaker notes or build a credits slide with deck.addCredits." });
      }
    }
  },
};

/** Icons: freeform shapes or SVG pictures between 16 and 72 pt. */
function icons(si: SlideInfo): ShapeView[] {
  return si.views.filter((v) => v.box && v.box.w >= 16 && v.box.w <= 72 && v.box.h >= 16 && v.box.h <= 72 && !hasText(v) && (isCustomShape(v) || isSvgPicture(v)));
}

const iconOveruse: LintRule<Deck> = {
  name: "icon-overuse",
  description: "Icons (freeform shapes or SVG pictures of 16 to 72 pt) on more than 30 % of the slides (warning, option maxShare, from minSlides = 5), or more than one icon row or column per slide (info).",
  check(deck, report, o) {
    const d = info(deck);
    let withIcons = 0;
    for (const si of d.slides) {
      const list = icons(si);
      if (list.length === 0) continue;
      withIcons++;
      const rows = new Map<number, ShapeView[]>();
      const cols = new Map<number, ShapeView[]>();
      for (const v of list) {
        const ry = Math.round((v.box!.y + v.box!.h / 2) / 8);
        const cx = Math.round((v.box!.x + v.box!.w / 2) / 8);
        rows.set(ry, [...(rows.get(ry) ?? []), v]);
        cols.set(cx, [...(cols.get(cx) ?? []), v]);
      }
      const clusters = new Set<ShapeView[]>();
      for (const r of rows.values()) if (r.length >= 2) clusters.add(r);
      for (const c of cols.values()) if (c.length >= 3 && !list.every((v) => [...clusters].some((r) => r.includes(v)))) clusters.add(c);
      if (clusters.size > 1) report({ slide: si.index, severity: "info", message: `${clusters.size} icon rows on one slide`, fix: "One icon row per slide at most; icons do not replace a number or a picture." });
    }
    const share = d.slides.length ? withIcons / d.slides.length : 0;
    if (d.slides.length >= num(o, "minSlides", 5) && share > num(o, "maxShare", 0.3)) report({ severity: "warning", message: `${withIcons} of ${d.slides.length} slides (${pct(share)}) carry icons`, fix: "Icons on at most 30 % of the slides, and only where they carry meaning." });
  },
};

export const PPTX_LINT_RULES: readonly LintRule<Deck>[] = [
  overflow, minFontSize, density, contrast, offSlide, overlap, imageDistortion, fontCount, emptyShapes, stockPhrases,
  kickerOveruse, kickerIgnored, accentPhrase, kpiRowRule, decorLines, cardGrid, typeScaleRule, layoutMonotony, rhythm,
  titleClaim, titlePattern, titleLines, closingCliche, missingSource, titlePlaceholder, archetypeBingo, evidenceRatio,
  animUniform, animEasing, animClicks, animTiming, animGimmick, morphStartState, transitionMix, animRead,
  colorCount, fontTarget, ghostUnresolved, placeholderImage, imageLayoutMonotony, imageAttribution, iconOveruse,
];

/** Check a deck and return findings sorted by slide and severity. */
export function lintDeck(deck: Deck, options?: LintOptions): Finding[] {
  const outer = scope;
  scope = new WeakMap();
  try {
    return runLint(deck, PPTX_LINT_RULES, options).map((f) => {
      // perSlide() stamps the slide number; the placeholder 0 from tgt() must not leak.
      if (f.slide === 0) delete f.slide;
      return f;
    });
  } finally {
    scope = outer;
  }
}

export interface DeckMetrics {
  slides: number;
  /** Slides with a rendered label above the title that is not a chapter tracker. */
  labelSlides: number;
  pictures: number;
  evidenceSlides: number;
  contentSlides: number;
  /** Sizes (0.5 pt steps) with at least 2 % of the text. */
  fontSizes: number[];
  layouts: string[];
  effects: number;
  /** Effects that are `fade` without movement: fades paired with a move of the same shape in the same click are not counted. */
  fadeOnly: number;
  /** Effects that wait for a click. */
  clickEffects: number;
  motionEffects: number;
  motionWithDecel: number;
  /** Distinct transition types in the deck (all slides). */
  transitionTypes: string[];
  /** Slides without a title placeholder. */
  titleFindings: number;
}

/** Deck facts that the audit in docs/design/anti-slop.md counts, computed with the same helpers as the rules. */
export function deckMetrics(deck: Deck): DeckMetrics {
  const prev = scope;
  scope = new WeakMap();
  try {
    const d = info(deck);
    const fx = d.slides.flatMap((s) => effectsOf(s));
    const content = d.slides.filter((s) => s.content);
    const types = new Set<string>();
    for (const si of d.slides) {
      const t = readTransition(si.slide)?.type;
      if (t && t !== "none") types.add(t);
    }
    return {
      slides: d.slides.length,
      labelSlides: deckLabels(d).filter((x) => x.labels.some((l) => !l.tracker)).length,
      pictures: d.slides.reduce((n, s) => n + s.views.filter((v) => v.type === "image").length, 0),
      evidenceSlides: content.filter((s) => slideHasEvidence(d, s, 0.02)).length,
      contentSlides: content.length,
      fontSizes: typeScale(d, 0.02).sizes,
      layouts: d.slides.map((s) => s.layout),
      effects: fx.length,
      fadeOnly: d.slides.reduce((n, s) => n + still(effectsOf(s)).filter((e) => e.effect === "fade").length, 0),
      clickEffects: fx.filter((e) => e.trigger === "onClick").length,
      motionEffects: fx.filter((e) => e.moves).length,
      motionWithDecel: fx.filter((e) => e.moves && e.decel > 0).length,
      transitionTypes: [...types],
      titleFindings: d.slides.filter((s) => !s.views.some((v) => v.placeholder && (v.placeholder.type === "title" || v.placeholder.type === "ctrTitle"))).length,
    };
  } finally {
    scope = prev;
  }
}

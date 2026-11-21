/**
 * Lint profile target "google": warns about features that will not survive a Drive conversion
 * (pptx → Slides, docx → Docs, xlsx → Sheets). Works on inspect output; features inspect does not
 * expose (image effects, data bars, icon sets, …) come from `scanOoxmlFeatures(bytes)`.
 * Every rule carries its evidence level - see docs/google-compat.md.
 */
import type { Finding, Severity } from "@kontor/core";
import { decodeXmlBytes, OpcPackage } from "@kontor/opc";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** documented = Google states it (help or API reference); assumed = expected, not yet tested. */
export type Evidence = "documented" | "assumed";

export interface GoogleRule {
  rule: string;
  kind: "slides" | "docs" | "sheets" | "all";
  severity: Severity;
  evidence: Evidence;
  summary: string;
}

export const GOOGLE_RULES: GoogleRule[] = [
  { rule: "google/morph", kind: "slides", severity: "warning", evidence: "assumed", summary: "Morph transitions do not exist in Slides" },
  { rule: "google/animation", kind: "slides", severity: "warning", evidence: "assumed", summary: "Most animation presets, emphasis effects and timings are lost or simplified" },
  { rule: "google/transition", kind: "slides", severity: "info", evidence: "assumed", summary: "Transitions map to the few Slides transitions; exact durations may change" },
  { rule: "google/chart", kind: "slides", severity: "warning", evidence: "assumed", summary: "Charts become static images (no data, not editable)" },
  { rule: "google/image-effect", kind: "slides", severity: "warning", evidence: "assumed", summary: "Duotone, artistic effects and recolouring are dropped" },
  { rule: "google/kt-names", kind: "slides", severity: "info", evidence: "documented", summary: "Shape names (kt: IDs) are not objectIds; keep them with convertWithIds" },
  { rule: "google/content-control", kind: "docs", severity: "warning", evidence: "assumed", summary: "Content controls (w:sdt) and with them the kt: IDs are removed" },
  { rule: "google/tracked-changes", kind: "docs", severity: "warning", evidence: "assumed", summary: "Tracked changes become suggestions" },
  { rule: "google/toc", kind: "docs", severity: "info", evidence: "assumed", summary: "The table of contents is rebuilt by Docs; formatting changes" },
  { rule: "google/fields", kind: "docs", severity: "info", evidence: "assumed", summary: "Fields (SEQ captions, cross references) become plain text" },
  { rule: "google/table-object", kind: "sheets", severity: "warning", evidence: "assumed", summary: "Excel tables (ListObject) may become plain ranges; structured references are rewritten or break" },
  { rule: "google/data-bar", kind: "sheets", severity: "warning", evidence: "documented", summary: "Sheets has no data bars or icon sets (only boolean and gradient rules)" },
  { rule: "google/macro", kind: "sheets", severity: "warning", evidence: "assumed", summary: "VBA macros do not run in Sheets" },
  { rule: "google/sheets-extra", kind: "sheets", severity: "info", evidence: "assumed", summary: "Sparklines, slicers, pivot caches and threaded comments may be dropped or rebuilt" },
  { rule: "google/font", kind: "all", severity: "info", evidence: "assumed", summary: "Theme fonts that Google does not offer are substituted" },
];

/** Fonts Google's editors offer by default (subset, from the font menu). Anything else is checked by the user. */
const GOOGLE_FONTS = new Set(
  ["Arial", "Times New Roman", "Courier New", "Georgia", "Verdana", "Trebuchet MS", "Comic Sans MS", "Impact", "Roboto", "Roboto Mono", "Roboto Slab", "Inter", "Lato", "Montserrat", "Open Sans", "Oswald", "Raleway", "Poppins", "Merriweather", "Playfair Display", "Lora", "Nunito", "Source Sans 3", "Source Serif 4", "IBM Plex Sans", "IBM Plex Serif", "IBM Plex Mono", "EB Garamond", "PT Sans", "PT Serif", "Noto Sans", "Noto Serif", "Work Sans", "DM Sans", "Fira Sans", "Libre Baskerville", "Space Grotesk", "Manrope"].map((f) => f.toLowerCase()),
);

export interface OoxmlFeatures {
  kind: "pptx" | "docx" | "xlsx";
  morph: number;
  animations: number;
  charts: number;
  imageEffects: number;
  contentControls: number;
  trackedChanges: number;
  fields: number;
  tables: number;
  structuredRefs: number;
  dataBars: number;
  iconSets: number;
  sparklines: number;
  slicers: number;
  pivots: number;
  threadedComments: number;
  macros: boolean;
  /** Major/minor latin fonts of the theme. */
  themeFonts: string[];
}

const count = (text: string, re: RegExp) => text.match(re)?.length ?? 0;

/** Scan the raw OOXML package for features inspect output does not show. */
export function scanOoxmlFeatures(data: Uint8Array): OoxmlFeatures {
  const pkg = OpcPackage.open(data);
  const names = pkg.partNames();
  const kind = names.some((n) => /ppt\/presentation\.xml$/.test(n)) ? "pptx" : names.some((n) => /word\/document\.xml$/.test(n)) ? "docx" : "xlsx";
  const f: OoxmlFeatures = { kind, morph: 0, animations: 0, charts: 0, imageEffects: 0, contentControls: 0, trackedChanges: 0, fields: 0, tables: 0, structuredRefs: 0, dataBars: 0, iconSets: 0, sparklines: 0, slicers: 0, pivots: 0, threadedComments: 0, macros: false, themeFonts: [] };
  for (const name of names) {
    if (/vbaProject\.bin$/i.test(name)) f.macros = true;
    if (/\/charts\/chart\d*\.xml$/.test(name)) f.charts++;
    if (/\/tables\/table\d*\.xml$/.test(name)) f.tables++;
    if (/pivotCacheDefinition\d*\.xml$/.test(name)) f.pivots++;
    if (/slicers?\/|slicerCache/.test(name)) f.slicers++;
    if (/threadedComments/.test(name)) f.threadedComments++;
    if (!/\.(xml|rels|vml)$/i.test(name)) continue;
    const xml = decodeXmlBytes(pkg.getBytes(name));
    if (/theme\/theme\d*\.xml$/.test(name) && f.themeFonts.length === 0) {
      for (const tag of ["majorFont", "minorFont"]) {
        const m = new RegExp(`<a:${tag}>\\s*<a:latin typeface="([^"]+)"`).exec(xml);
        if (m && !f.themeFonts.includes(m[1]!)) f.themeFonts.push(m[1]!);
      }
    }
    f.morph += count(xml, /<p159:morph\b/g);
    f.animations += count(xml, /<p:par>\s*<p:cTn [^>]*presetClass=/g);
    f.imageEffects += count(xml, /<a:duotone\b|<a14:imgEffect\b|<a:grayscl\b|<a:clrChange\b/g);
    f.contentControls += count(xml, /<w:sdt>/g);
    f.trackedChanges += count(xml, /<w:(ins|del)\b/g);
    f.fields += count(xml, /<w:fldSimple\b|<w:instrText\b/g);
    f.structuredRefs += count(xml, /<f\b[^>]*>[^<]*\w\[[^\]]*\]/g);
    f.dataBars += count(xml, /<(x14:)?dataBar\b/g);
    f.iconSets += count(xml, /<(x14:)?iconSet\b/g);
    f.sparklines += count(xml, /<x14:sparklineGroup\b/g);
  }
  // x14 data bars repeat the legacy rule in extLst; count rules, not both copies.
  f.dataBars = Math.ceil(f.dataBars / 2) || f.dataBars;
  return f;
}

function finding(rule: string, message: string, fix: string, extra: Partial<Finding> = {}): Finding {
  const r = GOOGLE_RULES.find((x) => x.rule === rule)!;
  return { severity: r.severity, rule, message: `${message} [${r.evidence}]`, fix, ...extra };
}

function fontFindings(fonts: unknown): Finding[] {
  const list = (Array.isArray(fonts) ? fonts : fonts && typeof fonts === "object" ? Object.values(fonts) : []).filter((x): x is string => typeof x === "string");
  return [...new Set(list)].filter((f) => !GOOGLE_FONTS.has(f.toLowerCase())).map((f) => finding("google/font", `Font "${f}" is probably not offered by Google and will be substituted`, "Use a Google font (e.g. Inter, Lato, Roboto) or check the look after conversion."));
}

const SAFE_EFFECTS = new Set(["appear", "fade", "fly", "zoom"]);

/** Findings for `inspectDeck` output (+ optional scan of the .pptx). */
export function lintDeckForGoogle(inspect: Json, features?: OoxmlFeatures): Finding[] {
  const out: Finding[] = [];
  let ids = 0;
  for (const slide of inspect?.slides ?? []) {
    const n = slide.index as number;
    if (slide.transition?.type === "morph") out.push(finding("google/morph", `Slide ${n} uses Morph`, "Accept a plain cut/fade in Slides or keep the presentation in PowerPoint.", { slide: n }));
    else if (slide.transition && !["fade", "cut", "none"].includes(slide.transition.type)) out.push(finding("google/transition", `Slide ${n}: transition "${slide.transition.type}" may look different`, "Check it in Slides.", { slide: n }));
    const lost = (slide.animations ?? []).filter((a: Json) => a.class !== "entrance" || !SAFE_EFFECTS.has(a.effect));
    if (lost.length) out.push(finding("google/animation", `Slide ${n}: ${lost.length} animation(s) likely lost (${[...new Set(lost.map((a: Json) => `${a.class ?? "?"}:${a.effect}`))].join(", ")})`, "Keep entrance appear/fade/fly/zoom; drop emphasis and exit effects.", { slide: n }));
    else if (slide.animations?.length) out.push({ ...finding("google/animation", `Slide ${n}: ${slide.animations.length} entrance animation(s) - timing and triggers may change`, "Check them in Slides.", { slide: n }), severity: "info" });
    for (const shape of slide.shapes ?? []) {
      if (shape.id) ids++;
      if (shape.type === "chart") out.push(finding("google/chart", `Slide ${n}: chart ${shape.id ?? shape.name ?? ""} becomes a static image`, "Link a Google Sheets chart after conversion if it must stay editable.", { slide: n, ...(shape.id ? { target: shape.id } : {}) }));
    }
  }
  if (ids) out.push(finding("google/kt-names", `${ids} kt: shape ID(s) will not become objectIds`, "Convert with convertWithIds() to map them (stored in Drive appProperties)."));
  if (features?.morph && !out.some((f) => f.rule === "google/morph")) out.push(finding("google/morph", `${features.morph} Morph transition(s) in the file`, "Accept a plain transition in Slides."));
  if (features?.imageEffects) out.push(finding("google/image-effect", `${features.imageEffects} image effect(s) (duotone, recolour, artistic)`, "Bake the effect into the image file before converting."));
  out.push(...fontFindings(features?.themeFonts ?? inspect?.theme?.fonts));
  return out;
}

/** Findings for `inspectDocument` output (+ optional scan of the .docx). */
export function lintDocumentForGoogle(inspect: Json, features?: OoxmlFeatures): Finding[] {
  const out: Finding[] = [];
  const blocks: Json[] = inspect?.blocks ?? [];
  const ids = blocks.filter((b) => b.id).length;
  const controls = features?.contentControls ?? ids;
  if (controls) out.push(finding("google/content-control", `${controls} content control(s); ${ids} carry kt: IDs`, "Convert with convertWithIds() - it recreates the IDs as named ranges kt:<id>."));
  const tracked = features?.trackedChanges ?? (inspect?.revisions?.length ?? 0);
  if (tracked) out.push(finding("google/tracked-changes", `${tracked} tracked change(s)`, "Accept or reject them first, or review them as suggestions in Docs."));
  if (blocks.some((b) => b.type === "toc")) out.push(finding("google/toc", "Table of contents", "Refresh it in Docs after the conversion."));
  if (features?.fields) out.push(finding("google/fields", `${features.fields} field(s) (captions, cross references, page numbers in text)`, "Check numbers and references after conversion."));
  out.push(...fontFindings(features?.themeFonts ?? inspect?.theme?.fonts));
  return out;
}

/** Findings for the `inspectWorkbook` text (+ optional scan of the .xlsx). */
export function lintWorkbookForGoogle(inspect: string, features?: OoxmlFeatures): Finding[] {
  const out: Finding[] = [];
  const tables = features?.tables ?? count(inspect, /^ {2}table /gm);
  const structured = features?.structuredRefs ?? count(inspect, /\{=[^}]*\w\[[^\]]*\]/g);
  if (tables || structured) out.push(finding("google/table-object", `${tables} table(s), ${structured} formula(s) with structured references`, "Prefer plain ranges or named ranges in formulas that must survive Sheets."));
  if (features?.dataBars || features?.iconSets) out.push(finding("google/data-bar", `${features.dataBars} data bar(s), ${features.iconSets} icon set(s)`, "Use colour scales or formula rules instead."));
  if (features?.macros || /macro-enabled/.test(inspect)) out.push(finding("google/macro", "Macro-enabled workbook", "Rewrite macros in Apps Script if needed."));
  const extras = features ? [features.sparklines && `${features.sparklines} sparkline group(s)`, features.slicers && `${features.slicers} slicer part(s)`, features.pivots && `${features.pivots} pivot cache(s)`, features.threadedComments && "threaded comments"].filter(Boolean) : [];
  if (extras.length) out.push(finding("google/sheets-extra", extras.join(", "), "Check them after conversion."));
  if (features) out.push(...fontFindings(features.themeFonts));
  return out;
}

/** One entry point: kind from the inspect shape (string = workbook). */
export function lintForGoogle(inspect: unknown, features?: OoxmlFeatures): Finding[] {
  if (typeof inspect === "string") return lintWorkbookForGoogle(inspect, features);
  const i = inspect as Json;
  if (Array.isArray(i?.slides)) return lintDeckForGoogle(i, features);
  return lintDocumentForGoogle(i, features);
}

/**
 * Design tokens. A theme is a small, opinionated system: role colors, two font families,
 * a seven-step type scale, a 12-column grid and a few stylistic switches the layout archetypes
 * obey. All lengths are points on a 960 x 540 pt (16:9) canvas.
 *
 * Every theme carries two sets of scale and grid, one per deck mode:
 *  - "present": a deck that is shown by a speaker (large type, wide margins, entrance motion);
 *  - "read": a deck that is sent around and read alone (small type, dense, footer, no entrances).
 * `theme.type` and `theme.grid` are the values of the active mode (`themeForMode`).
 *
 * Font choice ("portable" target): every family used by the built-in themes ships with
 * PowerPoint (desktop and web) AND is offered by Google Slides (Arial, Georgia, Calibri,
 * Cambria), so decks neither reflow nor fall back to a random default on either platform. Each
 * also has a freely licensed metric twin (Liberation Sans, Gelasio, Carlito, Caladea), which is
 * what makes the overflow lint exact. Themes with target "microsoft" or "google" may use the
 * fonts listed in MICROSOFT_CLOUD_FONTS / any Google font; the lint rule `font-target` checks it.
 */
export type ColorRole = "bg" | "surface" | "text" | "muted" | "accent1" | "accent2" | "accent3";

export const COLOR_ROLES: readonly ColorRole[] = ["bg", "surface", "text", "muted", "accent1", "accent2", "accent3"];

export type ThemeColors = Record<ColorRole, string>;

/** The type scale: six steps plus the footnote size. Nothing else exists. */
export type TextStyleName = "display" | "title" | "heading" | "lead" | "body" | "small" | "note";

export const TEXT_STYLES: readonly TextStyleName[] = ["display", "title", "heading", "lead", "body", "small", "note"];

/** Style names of the first release. They are still accepted and resolve to a step of the scale. */
export type LegacyTextStyleName = "h1" | "h2" | "h3" | "caption" | "kicker" | "kpi" | "quote";

export const LEGACY_TEXT_STYLES: Readonly<Record<LegacyTextStyleName, TextStyleName>> = {
  h1: "title",
  h2: "title",
  h3: "heading",
  caption: "small",
  kicker: "small",
  kpi: "display",
  quote: "title",
};

export type AnyTextStyleName = TextStyleName | LegacyTextStyleName;

export type DeckMode = "present" | "read";

export interface TextStyle {
  font: "heading" | "body";
  /** Font size in points. */
  size: number;
  bold?: boolean;
  italic?: boolean;
  /** Line spacing as a multiple of the font's natural line height. */
  lineHeight: number;
  /** Letter spacing in points (negative tightens large display type). */
  tracking?: number;
  upper?: boolean;
  color: ColorRole;
}

export interface ThemeGrid {
  columns: number;
  marginX: number;
  /** Top edge of the title on every content slide. */
  titleTop: number;
  /** Where the content area starts. */
  bodyTop: number;
  marginBottom: number;
  gutter: number;
  /** Rows between bodyTop and the bottom margin (for picture heights and chart areas). */
  rows: number;
  /** Baseline of the footer line (source left, page number right); read mode only. */
  footerBaseline?: number;
  /** @deprecated Same as titleTop; kept for callers of the first release. */
  marginTop: number;
}

export interface ThemeStyle {
  /** Alignment of the special slides (title, section, statement, closing). */
  heroAlign: "left" | "center";
  /** Signature mark, used on title and section slides only: none, short thick bar, or a stripe along the slide edge. */
  decor: "none" | "rule" | "bar" | "dot" | "edge";
  /** Corner radius of pictures and frames as a fraction of the shorter side (0 = square). */
  radius: number;
  /** How grouped content may be framed when a layout asks for it. Default layouts use no cards at all. */
  card: "none" | "fill" | "rule";
  /** Hairline weight in points (table rules, column heads). */
  hairline: number;
  /** Bullet glyph and its size relative to the text (1 = same size). */
  bullet: string;
  bulletSize: number;
  /** Background role of section dividers. */
  sectionFill: "accent" | "surface" | "dark";
  /** How the title slide uses a picture when one is given. */
  titleImage: "full" | "half" | "field";
}

/** Motion tokens (milliseconds and fractions of the slide), measured from professional decks; see docs/design/motion.md. */
export interface MotionTokens {
  duration: { fade: number; move: number; draw: number; morph: number; transition: number };
  distance: { rise: number; slide: number };
  stagger: { step: number; group: number; max: number };
  ease: { decel: number; accel: number };
}

export const MOTION: MotionTokens = {
  duration: { fade: 500, move: 600, draw: 700, morph: 1500, transition: 700 },
  distance: { rise: 0.035, slide: 0.03 },
  stagger: { step: 100, group: 400, max: 600 },
  ease: { decel: 100000, accel: 0 },
};

/** One picture language per deck. */
export type ImageTreatment = "natural" | "mono" | "duotone" | "muted";

export type FontTarget = "portable" | "microsoft" | "google";

export interface ThemeMode {
  type: Record<TextStyleName, TextStyle>;
  grid: ThemeGrid;
}

export interface Theme {
  name: string;
  label: string;
  description: string;
  dark: boolean;
  colors: ThemeColors;
  fonts: { heading: string; body: string };
  /** Active deck mode; `type` and `grid` hold that mode's values. */
  mode: DeckMode;
  type: Record<AnyTextStyleName, TextStyle>;
  grid: ThemeGrid;
  modes: Record<DeckMode, ThemeMode>;
  /** Spacing scale in points; archetypes only use these steps. */
  spacing: readonly number[];
  style: ThemeStyle;
  motion: MotionTokens;
  imageTreatment: ImageTreatment;
  /** Where the fonts are guaranteed to exist. */
  target: FontTarget;
}

const SPACING = [4, 8, 12, 16, 24, 32, 48, 64, 96] as const;

const GRID: Record<DeckMode, ThemeGrid> = {
  present: { columns: 12, marginX: 64, titleTop: 44, bodyTop: 132, marginBottom: 44, gutter: 24, rows: 6, marginTop: 44 },
  read: { columns: 12, marginX: 46, titleTop: 30, bodyTop: 112, marginBottom: 40, gutter: 16, rows: 6, footerBaseline: 518, marginTop: 30 },
};

/** Sizes of the scale per mode (docs/design/spec-slides.md, section 3). */
const SIZES: Record<DeckMode, Record<TextStyleName, number>> = {
  present: { display: 64, title: 36, heading: 24, lead: 20, body: 18, small: 14, note: 11 },
  read: { display: 44, title: 26, heading: 16, lead: 14, body: 12, small: 10, note: 8 },
};

type StyleSpec = Omit<TextStyle, "size"> & { size?: number };
type ScaleSpec = Record<TextStyleName, StyleSpec>;

function withLegacy(type: Record<TextStyleName, TextStyle>): Record<AnyTextStyleName, TextStyle> {
  const out = { ...type } as Record<AnyTextStyleName, TextStyle>;
  for (const [legacy, step] of Object.entries(LEGACY_TEXT_STYLES) as [LegacyTextStyleName, TextStyleName][]) out[legacy] = type[step];
  return out;
}

function buildMode(mode: DeckMode, spec: ScaleSpec, grid: Partial<ThemeGrid> = {}, sizes: Partial<Record<TextStyleName, number>> = {}): ThemeMode {
  const type = {} as Record<TextStyleName, TextStyle>;
  for (const step of TEXT_STYLES) {
    const s = spec[step];
    const size = s.size ?? sizes[step] ?? SIZES[mode][step];
    // Tracking of large type is given for the present size and shrinks with the read scale.
    const tracking = s.tracking !== undefined ? Math.round(s.tracking * (size / (sizes[step] ?? SIZES.present[step])) * 10) / 10 : undefined;
    type[step] = { ...s, size, ...(tracking !== undefined ? { tracking } : {}) };
  }
  const g = { ...GRID[mode], ...grid };
  g.marginTop = g.titleTop;
  return { type, grid: g };
}

interface ThemeSpec {
  name: string;
  label: string;
  description: string;
  dark: boolean;
  colors: ThemeColors;
  fonts: { heading: string; body: string };
  scale: ScaleSpec;
  /** Present-mode sizes that differ from the standard scale (a theme may collapse steps, never add one). */
  sizes?: Partial<Record<TextStyleName, number>>;
  grid?: Partial<Record<DeckMode, Partial<ThemeGrid>>>;
  style: ThemeStyle;
  imageTreatment: ImageTreatment;
  target?: FontTarget;
}

function defineTheme(spec: ThemeSpec): Theme {
  const modes: Record<DeckMode, ThemeMode> = {
    present: buildMode("present", spec.scale, spec.grid?.present, spec.sizes),
    read: buildMode("read", spec.scale, spec.grid?.read),
  };
  return {
    name: spec.name,
    label: spec.label,
    description: spec.description,
    dark: spec.dark,
    colors: spec.colors,
    fonts: spec.fonts,
    mode: "present",
    type: withLegacy(modes.present.type),
    grid: modes.present.grid,
    modes,
    spacing: SPACING,
    style: spec.style,
    motion: MOTION,
    imageTreatment: spec.imageTreatment,
    target: spec.target ?? "portable",
  };
}

/** The theme with scale and grid of the given deck mode. */
export function themeForMode(theme: Theme, mode: DeckMode): Theme {
  if (theme.mode === mode) return theme;
  const m = theme.modes[mode];
  return { ...theme, mode, type: withLegacy(m.type), grid: m.grid };
}

const editorial = defineTheme({
  name: "editorial",
  label: "Editorial",
  description: "Newspaper feel on white: Georgia headlines, Arial text, one strong cobalt accent, photographs left natural.",
  dark: false,
  colors: { bg: "#FFFFFF", surface: "#F1F2F4", text: "#1A1A1A", muted: "#5F6368", accent1: "#1B3FBF", accent2: "#D8452B", accent3: "#8A8F98" },
  // Georgia has the generous x-height a display serif needs on screens; Arial sets a quiet, neutral body next to it.
  fonts: { heading: "Georgia", body: "Arial" },
  scale: {
    display: { font: "heading", lineHeight: 0.98, tracking: -1.0, color: "text" },
    title: { font: "heading", lineHeight: 1.04, tracking: -0.4, color: "text" },
    heading: { font: "body", bold: true, lineHeight: 1.15, color: "text" },
    lead: { font: "body", lineHeight: 1.2, color: "muted" },
    body: { font: "body", lineHeight: 1.3, color: "text" },
    small: { font: "body", lineHeight: 1.25, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  style: { heroAlign: "left", decor: "none", radius: 0, card: "none", hairline: 0.75, bullet: "–", bulletSize: 1, sectionFill: "accent", titleImage: "half" },
  imageTreatment: "natural",
});

const swiss = defineTheme({
  name: "swiss",
  label: "Swiss",
  description: "International style: tight bold grotesque, strict grid, black and white with one red accent, photographs in greyscale.",
  dark: false,
  colors: { bg: "#FFFFFF", surface: "#F1F1EF", text: "#111111", muted: "#5C5C5C", accent1: "#E2001A", accent2: "#3A3A3A", accent3: "#A3A3A3" },
  // Arial is the one grotesque that is identical everywhere; set bold and tight it carries the style.
  fonts: { heading: "Arial", body: "Arial" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 0.94, tracking: -1.8, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 1.0, tracking: -0.7, color: "text" },
    heading: { font: "heading", bold: true, lineHeight: 1.12, color: "text" },
    lead: { font: "body", lineHeight: 1.2, color: "muted" },
    body: { font: "body", lineHeight: 1.28, color: "text" },
    small: { font: "body", lineHeight: 1.22, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  style: { heroAlign: "left", decor: "bar", radius: 0, card: "none", hairline: 1, bullet: "■", bulletSize: 0.5, sectionFill: "accent", titleImage: "field" },
  imageTreatment: "mono",
});

const midnight = defineTheme({
  name: "midnight",
  label: "Midnight",
  description: "Dark product deck: deep navy, soft white type, one luminous mint accent, screenshots in thin frames.",
  dark: true,
  colors: { bg: "#0B1020", surface: "#171F36", text: "#F4F6FB", muted: "#9DA8C2", accent1: "#5EEAD4", accent2: "#F6B26B", accent3: "#7C9CFF" },
  // Calibri's rounded, open forms stay legible as light-on-dark text where thin serifs would shimmer.
  fonts: { heading: "Calibri", body: "Calibri" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 0.94, tracking: -1.2, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 1.0, tracking: -0.4, color: "text" },
    heading: { font: "heading", bold: true, lineHeight: 1.12, color: "text" },
    lead: { font: "body", lineHeight: 1.18, color: "muted" },
    body: { font: "body", lineHeight: 1.25, color: "text" },
    small: { font: "body", lineHeight: 1.2, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  // Calibri runs small for its nominal size, so the text steps sit one notch higher.
  sizes: { lead: 22, body: 20, small: 15, note: 12 },
  style: { heroAlign: "left", decor: "none", radius: 0.02, card: "none", hairline: 0.75, bullet: "•", bulletSize: 1, sectionFill: "surface", titleImage: "full" },
  imageTreatment: "natural",
});

const terra: Theme = defineTheme({
  name: "terra",
  label: "Terra",
  description: "Field report: white ground, type in deep forest green instead of black, one green in four steps for data, a clay red for the one highlighted value.",
  dark: false,
  colors: { bg: "#FFFFFF", surface: "#EEF3EE", text: "#17332A", muted: "#56695F", accent1: "#1F7A4D", accent2: "#C8502B", accent3: "#9BB7A4" },
  // Cambria is a sturdy screen serif for headlines; Calibri is its designed companion (same ClearType family).
  fonts: { heading: "Cambria", body: "Calibri" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 0.96, tracking: -0.8, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 1.02, tracking: -0.2, color: "text" },
    heading: { font: "body", bold: true, lineHeight: 1.12, color: "text" },
    lead: { font: "body", lineHeight: 1.18, color: "muted" },
    body: { font: "body", lineHeight: 1.25, color: "text" },
    small: { font: "body", lineHeight: 1.2, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  sizes: { lead: 22, body: 20, small: 15, note: 12 },
  style: { heroAlign: "left", decor: "none", radius: 0, card: "none", hairline: 0.75, bullet: "•", bulletSize: 1, sectionFill: "dark", titleImage: "field" },
  imageTreatment: "natural",
});

const stage = defineTheme({
  name: "stage",
  label: "Stage",
  description: "Keynote on black: one family, four sizes, centred single lines, pictures carry the slide. For talks, not for handouts.",
  dark: true,
  colors: { bg: "#000000", surface: "#1C1C1E", text: "#F5F5F7", muted: "#98989F", accent1: "#FF9F0A", accent2: "#FFFFFF", accent3: "#636366" },
  fonts: { heading: "Arial", body: "Arial" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 1.0, tracking: -2.2, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 1.04, tracking: -1.0, color: "text" },
    heading: { font: "heading", bold: true, lineHeight: 1.15, color: "text" },
    lead: { font: "body", lineHeight: 1.2, color: "muted" },
    body: { font: "body", lineHeight: 1.3, color: "text" },
    small: { font: "body", lineHeight: 1.25, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  // Four sizes carry the deck: 72, 40, 22 and 14 (the footnote size only appears under charts).
  sizes: { display: 72, title: 40, heading: 22, lead: 22, body: 22, small: 14, note: 11 },
  grid: { present: { marginX: 80, titleTop: 48, bodyTop: 140 } },
  style: { heroAlign: "center", decor: "none", radius: 0, card: "none", hairline: 0.75, bullet: "•", bulletSize: 1, sectionFill: "surface", titleImage: "full" },
  imageTreatment: "natural",
});

const pop = defineTheme({
  name: "pop",
  label: "Pop",
  description: "Loud showcase deck on white: heavy tight grotesque, a saturated trio of ultramarine, signal red and sun yellow, photographs left natural.",
  dark: false,
  colors: { bg: "#FFFFFF", surface: "#F2F0EB", text: "#0E0E12", muted: "#4A4A55", accent1: "#1A2FD6", accent2: "#E8392B", accent3: "#FFC21A" },
  // Arial Black has no exact metric twin, so the weight comes from Arial Bold set very tight and large.
  fonts: { heading: "Arial", body: "Arial" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 0.92, tracking: -2.4, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 0.98, tracking: -1.0, color: "text" },
    heading: { font: "heading", bold: true, lineHeight: 1.1, color: "text" },
    lead: { font: "body", bold: true, lineHeight: 1.2, color: "accent1" },
    body: { font: "body", lineHeight: 1.28, color: "text" },
    small: { font: "body", lineHeight: 1.22, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  sizes: { display: 72, title: 40 },
  style: { heroAlign: "left", decor: "dot", radius: 0, card: "none", hairline: 1.5, bullet: "●", bulletSize: 0.6, sectionFill: "accent", titleImage: "full" },
  imageTreatment: "natural",
});

const noir = defineTheme({
  name: "noir",
  label: "Noir",
  description: "Cinematic dark deck on warm near-black: Georgia headlines, Arial text, one amber accent, pictures large and edge to edge.",
  dark: true,
  colors: { bg: "#15110E", surface: "#231D19", text: "#F3EDE4", muted: "#A89F94", accent1: "#E8A33D", accent2: "#D9542B", accent3: "#6E655C" },
  // A serif headline on warm black reads like a film title card; Arial keeps the running text calm.
  fonts: { heading: "Georgia", body: "Arial" },
  scale: {
    display: { font: "heading", lineHeight: 0.98, tracking: -0.5, color: "text" },
    title: { font: "heading", lineHeight: 1.04, tracking: -0.4, color: "text" },
    heading: { font: "body", bold: true, lineHeight: 1.15, color: "text" },
    lead: { font: "body", lineHeight: 1.2, color: "muted" },
    body: { font: "body", lineHeight: 1.3, color: "text" },
    small: { font: "body", lineHeight: 1.25, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  style: { heroAlign: "left", decor: "none", radius: 0, card: "none", hairline: 0.75, bullet: "–", bulletSize: 1, sectionFill: "surface", titleImage: "full" },
  imageTreatment: "natural",
});

const atelier = defineTheme({
  name: "atelier",
  label: "Atelier",
  description: "Quiet functional deck on warm light grey: regular-weight grotesque in black, exactly one orange accent, generous white space, no decoration.",
  dark: false,
  colors: { bg: "#EDEBE7", surface: "#E1DED8", text: "#161616", muted: "#54514C", accent1: "#B34700", accent2: "#3B3B3B", accent3: "#9A968F" },
  // Arial in regular weight: hierarchy through size and space, not through bold.
  fonts: { heading: "Arial", body: "Arial" },
  scale: {
    display: { font: "heading", lineHeight: 0.98, tracking: -1.6, color: "text" },
    title: { font: "heading", lineHeight: 1.04, tracking: -0.6, color: "text" },
    heading: { font: "heading", lineHeight: 1.15, color: "text" },
    lead: { font: "body", lineHeight: 1.22, color: "muted" },
    body: { font: "body", lineHeight: 1.32, color: "text" },
    small: { font: "body", lineHeight: 1.25, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  grid: { present: { marginX: 80 } },
  style: { heroAlign: "left", decor: "none", radius: 0, card: "none", hairline: 0.5, bullet: "–", bulletSize: 1, sectionFill: "surface", titleImage: "field" },
  imageTreatment: "natural",
});

const campus = defineTheme({
  name: "campus",
  label: "Campus",
  description: "Friendly, factual deck for school and university talks: white ground, deep blue type and accent, one warm orange for the key point.",
  dark: false,
  colors: { bg: "#FFFFFF", surface: "#EEF2F8", text: "#10213F", muted: "#4F5B70", accent1: "#1F4FA8", accent2: "#C25E00", accent3: "#8FA6CC" },
  // Calibri's open forms read well from the back of a classroom; Arial Bold headlines stay sturdy on projectors.
  fonts: { heading: "Arial", body: "Calibri" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 0.96, tracking: -1.2, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 1.02, tracking: -0.4, color: "text" },
    heading: { font: "heading", bold: true, lineHeight: 1.12, color: "accent1" },
    lead: { font: "body", lineHeight: 1.18, color: "muted" },
    body: { font: "body", lineHeight: 1.25, color: "text" },
    small: { font: "body", lineHeight: 1.2, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  sizes: { lead: 22, body: 20, small: 15, note: 12 },
  style: { heroAlign: "left", decor: "none", radius: 0.02, card: "none", hairline: 0.75, bullet: "•", bulletSize: 1, sectionFill: "accent", titleImage: "half" },
  imageTreatment: "natural",
});

const gazette = defineTheme({
  name: "gazette",
  label: "Gazette",
  description: "Culture-section deck on warm newsprint: black Times New Roman headlines, Georgia text, one oxblood accent, hairline rules, pictures in black and white.",
  dark: false,
  colors: { bg: "#EFE9DA", surface: "#E2DAC5", text: "#111111", muted: "#4A4438", accent1: "#8A1C1C", accent2: "#2B2B2B", accent3: "#8F8670" },
  // A bold Times headline over Georgia running text reads like a newspaper feature page.
  fonts: { heading: "Times New Roman", body: "Georgia" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 0.96, tracking: -0.8, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 1.02, tracking: -0.4, color: "text" },
    heading: { font: "heading", bold: true, lineHeight: 1.1, color: "text" },
    lead: { font: "body", lineHeight: 1.22, color: "muted" },
    body: { font: "body", lineHeight: 1.32, color: "text" },
    small: { font: "body", lineHeight: 1.25, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  style: { heroAlign: "left", decor: "rule", radius: 0, card: "none", hairline: 0.75, bullet: "–", bulletSize: 1, sectionFill: "surface", titleImage: "half" },
  imageTreatment: "mono",
});

const blueprint = defineTheme({
  name: "blueprint",
  label: "Blueprint",
  description: "Technical deck on blueprint blue: white Arial type, one signal-yellow accent, hairline rules, no decoration.",
  dark: true,
  colors: { bg: "#0F2A52", surface: "#173A6B", text: "#FFFFFF", muted: "#B4C6E4", accent1: "#FFD23F", accent2: "#7FD6FF", accent3: "#5F86BF" },
  // Arial Bold headlines stay neutral and exact in every renderer; yellow marks the one thing that matters.
  fonts: { heading: "Arial", body: "Arial" },
  scale: {
    display: { font: "heading", bold: true, lineHeight: 0.98, tracking: -0.8, color: "text" },
    title: { font: "heading", bold: true, lineHeight: 1.04, tracking: -0.4, color: "text" },
    heading: { font: "heading", bold: true, lineHeight: 1.12, color: "accent1" },
    lead: { font: "body", lineHeight: 1.2, color: "muted" },
    body: { font: "body", lineHeight: 1.3, color: "text" },
    small: { font: "body", lineHeight: 1.25, color: "muted" },
    note: { font: "body", lineHeight: 1.2, color: "muted" },
  },
  style: { heroAlign: "left", decor: "none", radius: 0, card: "none", hairline: 0.5, bullet: "–", bulletSize: 1, sectionFill: "surface", titleImage: "field" },
  imageTreatment: "natural",
});

const THEMES = new Map<string, Theme>([editorial, swiss, midnight, terra, stage, pop, noir, atelier, campus, gazette, blueprint].map((t) => [t.name, t]));

export function listThemes(): Theme[] {
  return [...THEMES.values()];
}

export function getTheme(name: string): Theme | undefined {
  return THEMES.get(name);
}

export function registerTheme(theme: Theme): void {
  THEMES.set(theme.name, theme);
}

export interface ThemeOverrides {
  colors?: Partial<ThemeColors>;
  fonts?: Partial<Theme["fonts"]>;
  imageTreatment?: ImageTreatment;
  target?: FontTarget;
}

/** Derive a theme from a base, e.g. to apply brand colors without touching the type system. */
export function deriveTheme(base: Theme, overrides: ThemeOverrides): Theme {
  return {
    ...base,
    colors: { ...base.colors, ...overrides.colors },
    fonts: { ...base.fonts, ...overrides.fonts },
    imageTreatment: overrides.imageTreatment ?? base.imageTreatment,
    target: overrides.target ?? base.target,
  };
}

/**
 * The cream-and-serif look is a deliberate variant, not a default: in 2026 it is what the
 * presentation generators produce (docs/design/anti-slop.md, V9).
 */
registerTheme({
  ...deriveTheme(editorial, { colors: { bg: "#FBF9F4", surface: "#F1EDE4", accent1: "#0F4C5C", accent2: "#9A3B2F" } }),
  name: "editorial-paper",
  label: "Editorial Paper",
  description: "Variant of editorial on warm paper with a petrol accent. Choose it on purpose; it is the look AI generators default to.",
});

/** Cloud fonts Microsoft 365 downloads on demand (PowerPoint desktop and web). Not available in Google Slides. */
export const MICROSOFT_CLOUD_FONTS: readonly string[] = [
  "Aptos", "Aptos Display", "Aptos Serif", "Aptos Mono", "Sitka", "Georgia Pro", "Walbaum", "Neue Haas Grotesk Text Pro", "Avenir Next LT Pro",
  "Source Sans Pro", "Tenorite", "Grandview", "Seaford", "Bahnschrift", "Gill Sans Nova", "Rockwell Nova", "Trade Gothic Next", "Univers", "Sagona",
  "Franklin Gothic", "Posterama", "Daytona", "Biome", "Verdana Pro", "Arial Nova",
];

/** Fonts that exist in PowerPoint (desktop and web) and in Google Slides alike. */
export const PORTABLE_FONTS: readonly string[] = ["Arial", "Georgia", "Calibri", "Cambria", "Times New Roman", "Verdana", "Trebuchet MS", "Courier New"];

/** Whether a font family is safe for a theme target. Google offers every Google font, so only the Microsoft-only families fail there. */
export function fontFitsTarget(family: string, target: FontTarget): boolean {
  const f = family.trim().toLowerCase();
  const inList = (list: readonly string[]) => list.some((x) => f === x.toLowerCase() || f.startsWith(x.toLowerCase() + " "));
  if (target === "portable") return inList(PORTABLE_FONTS);
  if (target === "microsoft") return inList(PORTABLE_FONTS) || inList(MICROSOFT_CLOUD_FONTS);
  return !inList(MICROSOFT_CLOUD_FONTS) || inList(PORTABLE_FONTS);
}

export interface GridBox {
  x: number;
  w: number;
}

/** Horizontal extent of `span` columns starting at 1-based column `col` on a slide `slideWidth` points wide. */
export function gridColumns(grid: ThemeGrid, slideWidth: number, col: number, span: number): GridBox {
  const colWidth = (slideWidth - 2 * grid.marginX - (grid.columns - 1) * grid.gutter) / grid.columns;
  return { x: grid.marginX + (col - 1) * (colWidth + grid.gutter), w: span * colWidth + (span - 1) * grid.gutter };
}

/** Vertical extent of `span` grid rows starting at 1-based `row` between bodyTop and the bottom margin. */
export function gridRows(grid: ThemeGrid, slideHeight: number, row: number, span: number): { y: number; h: number } {
  const rowHeight = (slideHeight - grid.bodyTop - grid.marginBottom - (grid.rows - 1) * grid.gutter) / grid.rows;
  return { y: grid.bodyTop + (row - 1) * (rowHeight + grid.gutter), h: span * rowHeight + (span - 1) * grid.gutter };
}

/** Deterministic PRNG (mulberry32) so a seed always yields the same layout variation. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

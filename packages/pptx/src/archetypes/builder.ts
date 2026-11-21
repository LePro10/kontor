/**
 * Builder used by layout archetypes: grid math, measured text placement, placeholders and the
 * shared slide furniture (title, status, tracker, source, footer). Archetypes describe *where*
 * things go; the builder makes sure text boxes are exactly as tall as their measured text, that
 * every size comes from the type scale and that the title sits at the same place on every slide.
 */
import { bestOn, contrastRatio, gridColumns, gridRows, mix, type DeckMode, type ImageCredit, type ImageTreatment, type TextStyleName, type Theme } from "@kontor/core";
import { REL, child, children, h, type XmlElement } from "@kontor/opc";
import type { AnimPreset, PresetOptions } from "../anim.js";
import type { FillInput, LineInput, ShadowInput } from "../color.js";
import type { Deck, ShapeRef, Slide } from "../deck.js";
import type { ParagraphInput, TextInput } from "../schema.js";
import { addLineShape, addPicture, addTextShape, readXfrm, writeXfrm, type BodyOptions, type Box } from "../shapes.js";
import { recipeFor, type DeckRecipe } from "../recipe.js";
import { setBackground } from "../slides.js";
import { measureInput, type TextDefaults } from "../text.js";

export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
  bottom: number;
  right: number;
}

export interface TextOptions extends TextDefaults, BodyOptions {
  fill?: FillInput | undefined;
  line?: LineInput | "none" | undefined;
  shadow?: ShadowInput | "none" | undefined;
  /** Fixed height; otherwise the measured text height is used. */
  h?: number | undefined;
  morphKey?: string | undefined;
  placeholder?: { type: string; idx?: number | undefined } | undefined;
  alt?: string | undefined;
  toBack?: boolean | undefined;
  rotation?: number | undefined;
}

/** What a slide stands on. Decides the ink colors of everything placed afterwards. */
export type Ground = "bg" | "surface" | "accent" | "dark" | "image";

/** The recipe of a deck: stored at creation, derived from theme and seed for decks that have none. */
export function deckRecipe(deck: Deck): DeckRecipe {
  const stored = deck.metaJson<DeckRecipe>("kontor.recipe");
  if (stored && stored.title && stored.section) return stored;
  return recipeFor(deck.theme().tokens, deck.seed);
}

export interface ImageSpec {
  src: string;
  alt?: string | undefined;
  focus?: { x: number; y: number } | undefined;
  credit?: ImageCredit | undefined;
}

export interface MotionStep {
  preset: AnimPreset;
  /** Roles of the shapes; an entry may be a list of roles that belong together. */
  targets: (string | string[])[];
  options?: PresetOptions;
}

const placed = (b: Box): Placed => ({ ...b, bottom: b.y + b.h, right: b.x + b.w });

/** Layouts whose read-mode variant carries footer and slide number. */
const FOOTER_LAYOUTS = new Set(["Title Only", "Title and Content", "Two Content", "Content with Sidebar", "Picture with Caption", "Chart"]);

export class Builder {
  readonly deck: Deck;
  readonly theme: Theme;
  readonly mode: DeckMode;
  readonly recipe: DeckRecipe;
  readonly W: number;
  readonly H: number;
  readonly ids: string[] = [];
  readonly motions: MotionStep[] = [];
  /** Back matter (credits) carries footer and page number but no chapter tracker. */
  backMatter = false;
  /** Facts about the slide that are remembered in its record (e.g. "emphasis"). */
  readonly flags = new Set<string>();
  /** Name of the slide layout in use. */
  layout = "Blank";
  ground: Ground = "bg";
  /** Main and secondary text color on the current ground (theme role or hex). */
  ink = "text";
  soft = "muted";
  private byRole = new Map<string, ShapeRef>();

  constructor(
    readonly slide: Slide,
    readonly variant: number,
    readonly warn: (message: string) => void,
  ) {
    this.deck = slide.deck;
    this.theme = this.deck.theme().tokens;
    this.mode = this.deck.mode;
    this.recipe = deckRecipe(this.deck);
    const size = this.deck.slideSize();
    this.W = size.w;
    this.H = size.h;
  }

  // ── grid ────────────────────────────────────────────────────────────────
  get mx(): number {
    return this.theme.grid.marginX;
  }
  get titleTop(): number {
    return this.theme.grid.titleTop;
  }
  get bodyTop(): number {
    return this.theme.grid.bodyTop;
  }
  get bottomY(): number {
    return this.H - this.theme.grid.marginBottom;
  }
  get contentW(): number {
    return this.W - 2 * this.mx;
  }
  get gutter(): number {
    return this.theme.grid.gutter;
  }
  get read(): boolean {
    return this.mode === "read";
  }
  /** x and width of `span` grid columns starting at 1-based `col`. */
  col(col: number, span: number): { x: number; w: number } {
    return gridColumns(this.theme.grid, this.W, col, span);
  }
  /** y and height of `span` grid rows starting at 1-based `row` of the content area. */
  row(row: number, span: number): { y: number; h: number } {
    return gridRows(this.theme.grid, this.H, row, span);
  }
  /** Spacing scale step (0-based index into the theme scale). */
  sp(step: number): number {
    return this.theme.spacing[Math.min(step, this.theme.spacing.length - 1)]!;
  }
  size(style: TextStyleName): number {
    return this.theme.type[style].size;
  }
  /** Height of one line of text in a style. */
  lineH(style: TextStyleName): number {
    return Math.ceil(this.measure("Xg", { style }, 2000));
  }
  /** Corner radius in points for a box, following the theme. */
  radius(w: number, h: number): number {
    return Math.min(16, Math.round(Math.min(w, h) * this.theme.style.radius));
  }
  /** Readable text role on top of a filled area of the given role color. */
  on(role: "accent1" | "accent2" | "surface" | "bg" | "text"): "bg" | "text" {
    const c = this.theme.colors;
    return bestOn(c[role], [c.bg, c.text]) === c.bg ? "bg" : "text";
  }

  // ── layout and ground ───────────────────────────────────────────────────

  /** Attach the slide to one of the deck's named layouts. */
  useLayout(name: string): void {
    const pkg = this.deck.package;
    const part = this.deck.layoutPart(name);
    this.layout = child(pkg.getXml(part).documentElement!, "p:cSld")?.getAttribute("name") ?? name;
    const current = pkg.relsByType(this.slide.part, REL.slideLayout)[0];
    if (current?.partName === part) return;
    if (current) pkg.removeRel(this.slide.part, current.id);
    pkg.addRel(this.slide.part, REL.slideLayout, part);
  }

  /**
   * Set what the following text stands on; it takes a readable color by default. With `paint`
   * (default) the slide background is set too; without, only the ink changes (text on a color field).
   */
  setGround(ground: Ground, paint = true): void {
    const c = this.theme.colors;
    this.ground = ground;
    if (ground === "bg" || ground === "image") {
      this.ink = ground === "image" ? "#FFFFFF" : "text";
      this.soft = ground === "image" ? "#F0F0F0" : "muted";
      return;
    }
    if (ground === "surface" || (ground === "dark" && this.theme.dark)) {
      this.ground = "surface";
      if (paint) setBackground(this.slide, "surface");
      this.ink = "text";
      this.soft = "muted";
      return;
    }
    const fill = ground === "accent" ? "accent1" : "text";
    if (paint) setBackground(this.slide, fill);
    this.ink = this.on(fill);
    // Secondary text on a strong field: the ink itself, slightly pulled towards the field.
    // It has to stay readable at small sizes; where the field is too light or too vivid for that, the ink is used as it is.
    const soft = "#" + mix(c[this.ink as "bg" | "text"], c[fill], 0.2);
    this.soft = contrastRatio(soft, c[fill]) >= 4.5 ? soft : this.ink;
  }

  /** Hex color of the current ground (for mixing quiet tones); pictures count as black. */
  get groundColor(): string {
    const c = this.theme.colors;
    return this.ground === "bg" ? c.bg : this.ground === "surface" ? c.surface : this.ground === "accent" ? c.accent1 : this.ground === "dark" ? c.text : "#000000";
  }

  /** Color for text of a style on the current ground. */
  private colorFor(style: TextStyleName | undefined): string {
    const role = this.theme.type[style ?? "body"].color;
    if (role === "muted") return this.soft;
    if (role === "text") return this.ink;
    return this.ground === "accent" || this.ground === "dark" || this.ground === "image" ? this.ink : role;
  }

  /** The accent color where it is visible, otherwise the ink (on accent grounds and pictures). */
  get accent(): string {
    if (this.ground === "accent" || this.ground === "image") return this.ink;
    // On a dark field the accent may sink into it; then the ink carries the emphasis.
    return contrastRatio(this.theme.colors.accent1, this.groundColor) >= 3 ? "accent1" : this.ink;
  }

  // ── text ────────────────────────────────────────────────────────────────
  /**
   * Layout decisions are taken against a slightly narrower box than the real one: renderers differ by
   * a percent or two in kerning and hinting, and a line that fits by a hair here wraps over there.
   */
  static readonly FIT = 0.95;

  measure(text: TextInput, defaults: TextDefaults, width: number): number {
    return measureInput(text, defaults, this.theme, width * Builder.FIT).heightPt;
  }

  lines(text: TextInput, defaults: TextDefaults, width: number): number {
    return measureInput(text, defaults, this.theme, width * Builder.FIT).lineCount;
  }

  /**
   * Pick the first style of `ladder` in which the text needs at most `maxLines` lines at `width`.
   * Sizes only ever come from the type scale; when even the last step is too long the caller
   * gets it anyway and the lint reports the overflow or the line count.
   */
  step(text: TextInput, ladder: readonly TextStyleName[], width: number, maxLines: number | readonly number[], extra: TextDefaults = {}): TextStyleName {
    for (let i = 0; i < ladder.length; i++) {
      const limit = typeof maxLines === "number" ? maxLines : (maxLines[i] ?? maxLines[maxLines.length - 1]!);
      if (this.lines(text, { ...extra, style: ladder[i]! }, width) <= limit) return ladder[i]!;
    }
    return ladder[ladder.length - 1]!;
  }

  /** Body text in the largest of the given styles that fits `maxHeight`. */
  fitBody(make: (style: TextStyleName) => TextInput, ladder: readonly TextStyleName[], width: number, maxHeight: number, extra: TextDefaults = {}): { style: TextStyleName; text: TextInput } {
    for (const style of ladder) {
      const text = make(style);
      if (this.measure(text, { ...extra, style }, width) <= maxHeight) return { style, text };
    }
    const style = ladder[ladder.length - 1]!;
    this.warn("the text does not fit its area even at the smallest size of the scale; shorten the content or split the slide");
    return { style, text: make(style) };
  }

  private register(role: string, shape: ShapeRef & { id: string }): void {
    this.ids.push(shape.id);
    this.byRole.set(role, shape);
  }

  idFor(role: string): string {
    return `${this.slide.key ?? "slide" + this.slide.sldId}.${role}`;
  }

  /** Place text; the box height is the measured height unless `h` is given. */
  text(role: string, box: { x: number; y: number; w: number }, text: TextInput, options: TextOptions = {}): Placed {
    const { h, morphKey, ...rest } = options;
    if (rest.color === undefined) rest.color = this.colorFor(rest.style as TextStyleName | undefined);
    // A placeholder would otherwise take the alignment of its layout.
    if (rest.placeholder && rest.align === undefined) rest.align = "left";
    const inset = typeof rest.inset === "number" ? rest.inset : 0;
    const height = h ?? Math.ceil(this.measure(text, rest, box.w - 2 * inset) + 2 * inset) + 1;
    const b: Box = { ...box, h: height };
    this.register(role, addTextShape(this.slide, { ...rest, id: morphKey ? undefined : this.idFor(role), morphKey, box: b, text }));
    return placed(b);
  }

  /** Text whose bottom edge sits at `bottom` (for blocks that are built upwards). */
  textAbove(role: string, box: { x: number; bottom: number; w: number }, text: TextInput, options: TextOptions = {}): Placed {
    const height = Math.ceil(this.measure(text, options, box.w)) + 1;
    return this.text(role, { x: box.x, y: box.bottom - height, w: box.w }, text, { ...options, h: height, valign: options.valign ?? "bottom" });
  }

  shape(role: string, box: Box, options: { geometry?: string; radius?: number; fill?: FillInput; line?: LineInput | "none"; shadow?: ShadowInput | "none"; toBack?: boolean; morphKey?: string; text?: TextInput; textOptions?: TextDefaults & BodyOptions } = {}): Placed {
    const { morphKey, text, textOptions, ...rest } = options;
    const geometry = rest.geometry ?? (rest.radius ? "roundRect" : "rect");
    this.register(role, addTextShape(this.slide, { ...rest, ...textOptions, geometry, id: morphKey ? undefined : this.idFor(role), morphKey, box, text: text ?? "", line: rest.line ?? "none" }));
    return placed(box);
  }

  line(role: string, from: { x: number; y: number }, to: { x: number; y: number }, line: LineInput, toBack = false): void {
    this.register(role, addLineShape(this.slide, { id: this.idFor(role), from, to, line, toBack }));
  }

  /** Place a picture cropped to the box, in the deck's picture language. */
  image(role: string, box: Box, image: ImageSpec, options: { radius?: number; toBack?: boolean; fit?: "cover" | "contain"; line?: LineInput; shadow?: ShadowInput; treatment?: ImageTreatment } = {}): Placed {
    const pic = addPicture(this.slide, {
      id: this.idFor(role), box, src: image.src, alt: image.alt, focus: image.focus, credit: image.credit,
      fit: options.fit ?? "cover", treatment: options.treatment ?? this.recipe.treatment,
      radius: options.radius, toBack: options.toBack, line: options.line, shadow: options.shadow,
    });
    this.register(role, pic);
    return placed(pic.box);
  }

  /** Register a shape that was created outside the builder (table, chart) under a role. */
  adopt(role: string, shape: ShapeRef & { id: string }): void {
    this.register(role, shape);
  }

  shapeFor(role: string): ShapeRef | undefined {
    return this.byRole.get(role);
  }

  /** Number of shapes placed so far; pass it to shiftSince() to move everything placed after this point. */
  mark(): number {
    return this.byRole.size;
  }

  /** Move all shapes created since `mark` (used to centre a block whose height is only known after building it). */
  shiftSince(mark: number, dx: number, dy: number): void {
    [...this.byRole.values()].slice(mark).forEach((shape) => {
      const cur = readXfrm(shape);
      if (cur) writeXfrm(shape, { x: cur.x + dx, y: cur.y + dy });
    });
  }

  /**
   * Vertical balance for a presented slide: a short block does not hang below the title with the
   * lower half empty - a third of the free height goes above it (a fifth in a read deck, and only
   * when the slide is less than half full). `centre` is for text-only slides (columns, comparison,
   * numbered points) that have already grown their type and gaps: the block then stands at the
   * optical centre of the free area (a little above the middle) instead of near the title.
   */
  balance(mark: number, top: number, usedBottom: number, bottom = this.bottomY, centre = false): number {
    // A read deck keeps the common top line unless the slide is less than half full.
    const free = bottom - usedBottom;
    if (free < (bottom - top) * (this.read ? 0.5 : 0.25)) return 0;
    const dy = Math.round(free * (this.read ? 0.2 : centre ? 0.42 : 0.33));
    this.shiftSince(mark, 0, dy);
    return dy;
  }

  /** Queue a motion recipe; it is applied when the slide is added with animations in a "present" deck. */
  motion(preset: AnimPreset, targets: (string | string[])[], options?: PresetOptions): void {
    this.motions.push({ preset, targets, ...(options ? { options } : {}) });
  }

  // ── slide furniture ─────────────────────────────────────────────────────

  /** Hairline for table-like structure (column heads). Not decoration. */
  rule(alpha = 1): LineInput {
    return { color: this.ink, alpha, width: 1 };
  }

  /**
   * The slide title in the layout's title placeholder: same position on every content slide,
   * at most two lines. Returns the box.
   */
  title(text: string, o: { x?: number; w?: number; style?: TextStyleName; type?: "title" | "ctrTitle"; y?: number; align?: "left" | "center" } = {}): Placed {
    const x = o.x ?? this.mx;
    const w = o.w ?? this.contentW;
    const style = o.style ?? "title";
    return this.text("title", { x, y: o.y ?? this.titleTop, w }, text, { style, placeholder: { type: o.type ?? "title" }, align: o.align });
  }

  /** Box of the slide title once header() has run. */
  titleBox: Placed | null = null;

  /**
   * Standard header of a content slide: the title in the title placeholder, at most two lines.
   * In a narrow column a long title steps down one size of the scale instead of running to three lines.
   * Returns the y where content starts.
   */
  header(content: { title: string }, o: { x?: number; w?: number } = {}): number {
    const w = o.w ?? this.contentW;
    // Stepping down only helps where the next size is still clearly a heading.
    const ladder: TextStyleName[] = this.size("heading") >= this.size("body") + 4 ? ["title", "heading"] : ["title"];
    const style = this.step(content.title, ladder, w, 2);
    const lines = this.lines(content.title, { style }, w);
    if (lines > 2) this.warn("the title runs over more than two lines; state the point in fewer words");
    // A two-line title is broken evenly: the narrowest box that still holds it in two lines, so no single word is left over.
    let width = w;
    if (lines === 2) {
      for (let f = 0.96; f >= 0.55; f -= 0.04) {
        if (this.lines(content.title, { style }, w * f) > 2) break;
        width = w * f;
      }
      // A little slack: another renderer's metrics must not push the title into a third line.
      width = Math.min(w, width * 1.06);
    }
    this.titleBox = this.title(content.title, { ...o, w: Math.round(width), style });
    return Math.max(this.bodyTop, this.titleBox.bottom + this.sp(3));
  }

  /** Status field, tracker and footer - everything around the content that is not content. */
  furniture(status?: string | undefined, footer?: string | undefined): void {
    if (status && !this.byRole.has("status")) this.status(status);
    if (this.read) {
      const section = this.section();
      if (section && !this.backMatter && FOOTER_LAYOUTS.has(this.layout) && !this.byRole.has("tracker")) this.tracker(section);
      if (FOOTER_LAYOUTS.has(this.layout)) this.footer(footer);
    }
  }

  /** Name of the chapter this slide belongs to (deck.setSections), if any. */
  section(): string | undefined {
    const sections = this.deck.metaJson<{ title: string; from: string }[]>("kontor.sections");
    if (!sections?.length) return undefined;
    let current: string | undefined;
    for (const s of this.deck.slides()) {
      const start = sections.find((x) => x.from === s.key);
      if (start) current = start.title;
      if (s.part === this.slide.part) break;
    }
    return current;
  }

  /** Small field top right with one piece of information that stands nowhere else ("Draft", "As of 30 Sep"). */
  status(text: string): void {
    const small = this.theme.type.small;
    const w = this.col(9, 4).w;
    const hgt = this.lineH("small");
    this.text("status", { x: this.W - this.mx - w, y: Math.max(8, this.titleTop - hgt - 6), w }, text, { style: "small", size: small.size, upper: true, tracking: 0.6, align: "right", color: this.soft });
  }

  /** Chapter name above the title (read decks with sections): the same on every slide of a chapter. */
  tracker(text: string): void {
    const hgt = this.lineH("small");
    this.text("tracker", { x: this.mx, y: Math.max(4, this.titleTop - hgt - 2), w: this.col(1, 8).w }, text, { style: "small", color: this.accent });
  }

  /** Footer line of a read deck: deck title (or the given text) left, page number right. */
  footer(text?: string | undefined): void {
    const g = this.theme.grid;
    if (g.footerBaseline === undefined) return;
    const hgt = this.lineH("note");
    const y = g.footerBaseline - hgt + 2;
    const label = text ?? this.deck.title;
    if (label) this.text("footer", { x: this.mx, y, w: this.contentW - 80 }, label, { style: "note", placeholder: { type: "ftr", idx: 11 }, h: hgt, valign: "bottom" });
    this.text("page", { x: this.W - this.mx - 60, y, w: 60 }, "‹#›", { style: "note", align: "right", placeholder: { type: "sldNum", idx: 12 }, h: hgt, valign: "bottom" });
    const shape = this.byRole.get("page")!;
    // Turn the run into a slide-number field so every app shows the real page number.
    const body = child(shape.el, "p:txBody");
    const p = body ? child(body, "a:p") : null;
    const run = p ? children(p, "a:r")[0] : undefined;
    if (p && run) {
      const doc = shape.el.ownerDocument!;
      const fld = h(doc, "a:fld", { id: "{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}", type: "slidenum" });
      for (const c of children(run)) fld.appendChild(c);
      p.replaceChild(fld, run);
    }
  }

  /** Source line bottom left (footnote size). Returns its top edge so content can end above it. */
  source(text: string | undefined, o: { x?: number; w?: number; placeholder?: { type: string; idx?: number } } = {}): number {
    if (!text) return this.bottomY;
    const label = /^(source|sources|quelle|quellen|note|hinweis)\b/i.test(text.trim()) ? text : `${this.deck.lang.toLowerCase().startsWith("de") ? "Quelle" : "Source"}: ${text}`;
    const p = this.textAbove("source", { x: o.x ?? this.mx, bottom: this.bottomY, w: o.w ?? this.contentW }, label, { style: "note", placeholder: o.placeholder });
    return p.y;
  }
}

/** Color at most three words of a sentence: `emphasis` must occur in `text`. Returns runs, or the plain text when it does not match. */
export function emphasize(text: string, emphasis: string | undefined, color: string, warn: (message: string) => void): ParagraphInput[] | string {
  if (!emphasis) return text;
  if (emphasis.trim().split(/\s+/).length > 3) {
    warn('"emphasis" takes at most three words; the sentence was set without it');
    return text;
  }
  const at = text.indexOf(emphasis);
  if (at < 0) {
    warn(`"emphasis" (${emphasis}) does not occur in the text; the sentence was set without it`);
    return text;
  }
  return text.split("\n").map((line) => {
    const i = line.indexOf(emphasis);
    if (i < 0) return { runs: [line] };
    return { runs: [line.slice(0, i), { text: emphasis, color }, line.slice(i + emphasis.length)].filter((r) => (typeof r === "string" ? r !== "" : true)) };
  });
}

export type { DeckRecipe, XmlElement };

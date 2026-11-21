/**
 * Slide archetypes: recipes that turn structured content into positioned, well-set shapes on the
 * theme grid (docs/design/spec-slides.md, section 7). Every archetype attaches the slide to a named
 * layout and puts its title into the title placeholder. Which variant is used is not random: the
 * archetype takes the one whose look has not been seen in the deck for the longest time.
 */
import { KontorError, hashSeed, listSome, mix, type TextStyleName } from "@kontor/core";
import { z } from "zod";
import { applyPreset } from "../anim.js";
import { ChartSchema, addChart } from "../chart.js";
import type { Slide } from "../deck.js";
import type { ParagraphInput, TextInput } from "../schema.js";
import { slideSignature } from "../signature.js";
import { addTable } from "../table.js";
import { Builder, deckRecipe, emphasize, type ImageSpec, type Placed } from "./builder.js";

const S = z.string().min(1);

const Focus = z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).describe("Which part of the picture to keep when cropping (0..1)");
export const ImageCreditSchema = z.strictObject({
  text: S.describe('Ready-made credit line, e.g. "Orchard" by Jane Doe, CC BY 2.0, via Openverse'),
  provider: S.optional(),
  id: S.optional(),
  creator: S.optional(),
  sourceUrl: S.optional(),
  license: S.optional(),
  licenseUrl: S.optional(),
  attributionRequired: z.boolean().optional(),
  changes: z.array(S).optional(),
});
/** A picture: a file path or data: URI, or an object - with `provider` and `id` for a picture from image.search. */
export const ImageInput = z
  .union([S, z.strictObject({ src: S.optional(), provider: S.optional(), id: S.optional(), alt: S.optional(), focus: Focus.optional(), credit: ImageCreditSchema.optional() })])
  .describe('Picture: file path or data: URI, or { src, alt, focus, credit }, or { provider, id } for a result of image.search (loaded by the async execute of CLI and MCP). Use real pictures with a concrete subject; a gradient or blur is reported by the lint as a placeholder.');
export type ImageInputT = z.infer<typeof ImageInput>;

/** Resolve an image input for building; provider references must have been loaded before. */
export function imageSpec(input: ImageInputT, extra: { alt?: string | undefined; focus?: { x: number; y: number } | undefined } = {}): ImageSpec {
  if (typeof input === "string") return { src: input, alt: extra.alt, focus: extra.focus };
  if (!input.src) {
    throw new KontorError(
      "image_unresolved",
      `the picture ${input.provider ?? "?"}:${input.id ?? "?"} has not been loaded`,
      "Pictures from a provider are loaded by executeAsync() (the CLI and the MCP server do this). The synchronous execute() only takes files and data: URIs.",
    );
  }
  return { src: input.src, alt: input.alt ?? extra.alt, focus: input.focus ?? extra.focus, credit: input.credit };
}

const Title = S.describe("The point of the slide as a sentence, not a topic: \"Build time fell from 34 to 11 minutes\", not \"Build times\". No full stop, no title case, at most two lines.");
const Source = S.optional().describe('Where the figures come from, e.g. "Eurostat, 2025". Set bottom left; "Source: " ("Quelle: " in German decks) is added when missing.');
const common = {
  status: S.max(40).optional().describe('Small field top right for one piece of information that stands nowhere else: "Draft", "As of 30 Sep". Use on few slides.'),
  kicker: z.string().optional().describe("Deprecated and no longer rendered (a label above every title is a mark of generated slides). Use `status`, or deck.setSections for a chapter tracker."),
};

export interface Archetype<T extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  variants: number;
  schema: T;
  /** Variant fixed by the deck recipe or the content instead of the rotation. */
  pick?(b: { recipe: ReturnType<typeof deckRecipe>; read: boolean; prev?: SlideRecord | undefined }, content: z.output<T>): number | undefined;
  build(b: Builder, content: z.output<T>): void;
}

const define = <T extends z.ZodType>(a: Archetype<T>): Archetype<T> => a;

const BulletItem = z.union([S, z.strictObject({ text: S, detail: S.optional() })]);
type BulletItemT = z.infer<typeof BulletItem>;

/** Paragraphs of a list: a bold lead-in with a quieter second line when `detail` is given. */
function listParas(b: Builder, items: readonly BulletItemT[], style: TextStyleName, bullet: boolean | "number" = true): ParagraphInput[] {
  const gap = Math.round(b.size(style) * 0.55);
  return items.map((item, i) => {
    const base = { bullet, spaceBefore: i === 0 ? 0 : gap };
    if (typeof item === "string") return { text: item, ...base };
    if (!item.detail) return { text: item.text, ...base };
    return { runs: [{ text: item.text, bold: true }, { text: "\n" + item.detail, color: b.soft }], ...base };
  });
}

const words = (s: string) => s.trim().split(/\s+/).length;
const sum = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0);

/** Body text of an image or screenshot slide: a paragraph, a list, or both. */
function bodyParas(b: Builder, c: { body?: string | undefined; bullets?: BulletItemT[] | undefined }, style: TextStyleName): ParagraphInput[] {
  const out: ParagraphInput[] = [];
  const gap = Math.round(b.size(style) * 0.55);
  if (c.body) for (const line of c.body.split("\n")) out.push({ text: line, spaceBefore: out.length ? gap : 0 });
  if (c.bullets) out.push(...listParas(b, c.bullets, style).map((p, i) => (typeof p === "string" || (i === 0 && out.length === 0) ? p : { ...p, spaceBefore: gap })));
  return out.length ? out : [""];
}

/** A block of title, subtitle and meta line for the special slides, centred on a share of the slide height. */
function typeBlock(b: Builder, c: { title: string; subtitle?: string | undefined; meta?: string | undefined }, at: { x: number; w: number }, o: { align: "left" | "center"; ph: "title" | "ctrTitle"; centre?: number; maxLines?: readonly number[] }): void {
  const { x, w } = at;
  const mark = b.mark();
  const style = b.step(c.title, ["display", "title"], w, o.maxLines ?? [3, 4]);
  let y = b.text("title", { x, y: 0, w }, c.title, { style, align: o.align, placeholder: { type: o.ph } }).bottom;
  if (c.subtitle) {
    const sw = o.align === "center" ? w : Math.min(w, b.col(1, 7).w);
    y = b.text("subtitle", { x: x + (w - sw) / 2 * (o.align === "center" ? 1 : 0), y: y + b.sp(3), w: sw }, c.subtitle, { style: "lead", color: b.soft, align: o.align, placeholder: { type: o.ph === "ctrTitle" ? "subTitle" : "body", idx: 1 } }).bottom;
  }
  const room = (c.meta ? b.bottomY - b.lineH("small") - b.sp(4) : b.bottomY) - y;
  b.shiftSince(mark, 0, Math.max(b.titleTop, Math.min(b.H * (o.centre ?? 0.46) - y / 2, room)));
  if (c.meta) b.textAbove("meta", { x, bottom: b.bottomY, w }, c.meta, { style: "small", color: b.soft, align: o.align });
}

/** A1: picture over the whole slide, text in the lower zone on a gradient. */
function pictureFull(b: Builder, c: { title: string; subtitle?: string | undefined; meta?: string | undefined }, image: ImageSpec, ph: "title" | "ctrTitle"): void {
  const center = b.recipe.align === "center";
  const align = center ? "center" : "left";
  b.image("image", { x: 0, y: 0, w: b.W, h: b.H }, image, { toBack: true });
  b.shape("scrim", { x: 0, y: b.H * 0.4, w: b.W, h: b.H * 0.6 }, { fill: { gradient: { angle: 90, stops: [{ pos: 0, color: "#000000", alpha: 0 }, { pos: 0.55, color: "#000000", alpha: 0.55 }, { pos: 1, color: "#000000", alpha: 0.8 }] } } });
  b.setGround("image");
  const { x, w } = b.col(center ? 2 : 1, center ? 10 : 9);
  let bottom = b.bottomY;
  if (c.meta) bottom = b.textAbove("meta", { x, bottom, w }, c.meta, { style: "small", color: b.soft, align }).y - b.sp(3);
  if (c.subtitle) bottom = b.textAbove("subtitle", { x, bottom, w }, c.subtitle, { style: "lead", color: b.soft, align }).y - b.sp(2);
  const style = b.step(c.title, ["display", "title"], w, [2, 3]);
  b.textAbove("title", { x, bottom, w }, c.title, { style, color: b.ink, align, placeholder: { type: ph } });
}

/** A2: picture over the whole slide, an opaque field in the accent color reaches into it from the lower left. */
function pictureField(b: Builder, c: { title: string; subtitle?: string | undefined; meta?: string | undefined }, image: ImageSpec, ph: "title" | "ctrTitle"): void {
  b.image("image", { x: 0, y: 0, w: b.W, h: b.H }, image, { toBack: true });
  const tw = b.col(1, 5).w;
  const pad = b.sp(5);
  const x = b.mx;
  const style = b.step(c.title, ["title", "heading"], tw, [3, 4]);
  const parts: { role: string; text: string; style: TextStyleName; gap: number; soft: boolean }[] = [{ role: "title", text: c.title, style, gap: 0, soft: false }];
  if (c.subtitle) parts.push({ role: "subtitle", text: c.subtitle, style: "body", gap: b.sp(2), soft: true });
  if (c.meta) parts.push({ role: "meta", text: c.meta, style: "small", gap: b.sp(4), soft: true });
  const need = pad + sum(parts.map((p) => p.gap + Math.ceil(b.measure(p.text, { style: p.style }, tw)) + 1)) + b.theme.grid.marginBottom;
  const fh = Math.max(Math.round(b.H * 0.34), need);
  b.shape("field", { x: 0, y: b.H - fh, w: x + tw + pad, h: fh }, { fill: "accent1" });
  b.setGround("accent", false);
  let y = b.H - fh + pad;
  for (const p of parts) y = b.text(p.role, { x, y: y + p.gap, w: tw }, p.text, { style: p.style, color: p.soft ? b.soft : b.ink, ...(p.role === "title" ? { placeholder: { type: ph } } : {}) }).bottom;
  b.setGround("image", false);
}

// ── G: title and closing ────────────────────────────────────────────────────

const TITLE_MODES = ["full", "half", "field"] as const;

const title = define({
  name: "title",
  description:
    "Opening slide: title, one line below it, sender and date. With `image` the deck's recipe decides between a full picture, a half picture and a picture with a color field (variant 0, 1, 2 to force one); without, a typographic slide.",
  variants: 3,
  schema: z.strictObject({ ...common, title: S.describe("Title of the deck"), subtitle: S.optional(), meta: S.optional().describe("Sender and date"), image: ImageInput.optional() }),
  pick: (b, c) => (c.image ? TITLE_MODES.indexOf(b.recipe.title) : 0),
  build(b, c) {
    b.useLayout("Title Slide");
    const center = b.recipe.align === "center";
    const align = center ? "center" : "left";
    if (!c.image) {
      // Typographic: type on the ground, in themes with a decor a field in the accent color at the right edge.
      const panel = !center && b.theme.style.decor !== "none";
      if (panel) b.shape("panel", { x: b.col(10, 3).x, y: 0, w: b.W - b.col(10, 3).x, h: b.H }, { fill: "accent1", toBack: true });
      typeBlock(b, c, center ? b.col(2, 10) : b.col(1, panel ? 8 : 10), { align, ph: "ctrTitle" });
    } else {
      const image = imageSpec(c.image);
      const mode = TITLE_MODES[b.variant]!;
      if (mode === "full") pictureFull(b, c, image, "ctrTitle");
      else if (mode === "field") pictureField(b, c, image, "ctrTitle");
      else {
        // A3: the picture fills the right part up to three slide edges.
        const pic = b.col(8, 5);
        b.image("image", { x: pic.x, y: 0, w: b.W - pic.x, h: b.H }, image);
        typeBlock(b, c, b.col(1, 6), { align: "left", ph: "ctrTitle" });
      }
    }
    b.motion("enter", ["title", ["subtitle", "meta"]]);
  },
});

const closing = define({
  name: "closing",
  description: "Last slide: the key message or the next step as a sentence, optionally up to four points, contact lines below. A bare \"Thank you\" or \"Questions?\" is reported by the lint.",
  variants: 1,
  schema: z.strictObject({ ...common, title: S.describe("Key message or next step as a sentence"), subtitle: S.optional(), points: z.array(S).min(2).max(4).optional(), contact: z.array(S).max(4).optional() }),
  build(b, c) {
    b.useLayout("Closing");
    if (b.recipe.accentArea === "section+closing") b.setGround(b.theme.style.sectionFill);
    const center = b.recipe.align === "center" && !c.points;
    const align = center ? "center" : "left";
    const at = b.col(center ? 2 : 1, center ? 10 : 9);
    const contact = c.contact?.length ? (center ? c.contact.join("   ·   ") : c.contact.join("\n")) : undefined;
    if (c.points) {
      const style = b.step(c.title, ["title", "heading"], at.w, 2);
      const t = b.text("title", { x: at.x, y: b.titleTop + b.sp(5), w: at.w }, c.title, { style, placeholder: { type: "title" } });
      const roles = numbered(b, t.bottom + b.sp(5), c.points.map((p) => ({ title: p })), b.col(1, 9), contact ? b.bottomY - b.sp(7) : b.bottomY);
      b.motion("enter", ["title"]);
      b.motion("stagger", roles);
      if (contact) b.textAbove("contact", { x: at.x, bottom: b.bottomY, w: at.w }, contact, { style: "small", color: b.soft });
      return;
    }
    typeBlock(b, { title: c.title, subtitle: c.subtitle }, at, { align, ph: "title", centre: contact ? 0.42 : 0.46 });
    if (contact) b.textAbove("contact", { x: at.x, bottom: b.bottomY, w: at.w }, contact, { style: "small", color: b.soft, align });
    b.motion("enter", ["title", ["subtitle", "contact"]]);
  },
});

// ── F: text ─────────────────────────────────────────────────────────────────

const section = define({
  name: "section",
  description: "Chapter divider on a color field: one line, optionally a line below. The deck's recipe decides whether a large chapter numeral stands behind it (variant 0: without, 1: with).",
  variants: 2,
  schema: z.strictObject({ ...common, title: S, subtitle: S.optional(), number: S.max(3).optional().describe("Chapter number; counted automatically when the deck uses numerals") }),
  pick: (b) => (b.recipe.section === "numeral" ? 1 : 0),
  build(b, c) {
    b.useLayout("Section Header");
    b.setGround(b.theme.style.sectionFill);
    const center = b.recipe.align === "center";
    if (b.variant === 1) {
      const n = c.number ?? String(b.deck.slides().filter((s) => s.part !== b.slide.part && s.index < b.slide.index && b.deck.metaJson<Record<string, { layout: string }>>("kontor.slides")?.[s.key ?? ""]?.layout === "section").length + 1);
      // The numeral is the one size outside the scale (spec-slides.md, F5): a quiet figure behind the line.
      const quiet = "#" + mix(b.theme.colors[b.ink as "bg" | "text"] ?? b.ink, b.groundColor, 0.8);
      const at = b.col(7, 6);
      b.text("number", { x: at.x, y: b.H - 250 - b.theme.grid.marginBottom + 30, w: at.w }, n, { style: "display", size: 200, tracking: -4, lineHeight: 1, color: quiet, align: "right", h: 250 });
    }
    typeBlock(b, c, center ? b.col(2, 10) : b.col(1, 9), { align: center ? "center" : "left", ph: "title", centre: 0.52, maxLines: [3, 3] });
    b.motion("enter", ["title", ["subtitle"]]);
  },
});

const statement = define({
  name: "statement",
  description: "One sentence on an otherwise empty slide, optionally a supporting line. `emphasis` colors the figure in it, once per deck. Variant 1 stands on the surface color.",
  variants: 2,
  schema: z.strictObject({
    ...common,
    statement: S.describe("One sentence; it is the title of the slide"),
    support: S.optional(),
    emphasis: S.optional().describe("The figure of the statement (e.g. \"38 %\"), set in the accent color. It must contain a number and is honoured on one slide per deck; otherwise the sentence is set plain."),
  }),
  build(b, c) {
    b.useLayout("Statement");
    if (b.variant === 1) b.setGround("surface");
    const center = b.recipe.align === "center";
    const align = center ? "center" : "left";
    const { x, w } = b.col(center ? 2 : 1, 10);
    const style = b.step(c.statement, ["display", "title"], w, [3, 4]);
    const mark = b.mark();
    // A colored part of a headline is a tell unless it marks the figure the sentence is about - and then once per deck.
    let emphasis = c.emphasis;
    if (emphasis && !/\d/.test(emphasis)) {
      b.warn('"emphasis" only marks a figure (e.g. "38 %"); the sentence was set without it');
      emphasis = undefined;
    }
    if (emphasis && Object.entries(slideRecords(b.deck)).some(([key, r]) => r.emphasis && key !== b.slide.key)) {
      b.warn('"emphasis" is already used on another slide of this deck; the sentence was set without it');
      emphasis = undefined;
    }
    if (emphasis && c.statement.includes(emphasis)) b.flags.add("emphasis");
    void mark;
    // The sentence is anchored, not measured into place: it grows upwards from a line below the middle
    // (or stands in the middle when it is alone), so the block is balanced however a renderer breaks it.
    const sentence = emphasize(c.statement, emphasis, b.accent, b.warn);
    if (c.support) {
      const split = Math.round(b.H * 0.6);
      b.text("title", { x, y: b.titleTop, w }, sentence, { style, align, placeholder: { type: "title" }, h: split - b.titleTop, valign: "bottom" });
      const sw = center ? w : Math.min(w, b.col(1, 7).w);
      b.text("support", { x: center ? x + (w - sw) / 2 : x, y: split + b.sp(4), w: sw }, c.support, { style: "lead", color: b.soft, align });
    } else {
      b.text("title", { x, y: b.titleTop, w }, sentence, { style, align, placeholder: { type: "title" }, h: b.bottomY - b.titleTop, valign: "middle" });
    }
    b.motion("enter", ["title", ["support"]]);
  },
});

const quote = define({
  name: "quote",
  description: "A quotation in the accent color with name and function below. No quotation-mark ornament. Variant 1 stands on the surface color.",
  variants: 2,
  schema: z.strictObject({ ...common, quote: S, author: S.optional(), role: S.optional() }),
  build(b, c) {
    b.useLayout("Statement");
    if (b.variant === 1) b.setGround("surface");
    const center = b.recipe.align === "center";
    const align = center ? "center" : "left";
    const { x, w } = b.col(center ? 2 : 1, center ? 10 : 9);
    const style = b.step(c.quote, ["title", "heading", "lead"], w, [4, 5, 8]);
    const mark = b.mark();
    let y = b.text("title", { x, y: 0, w }, c.quote, { style, color: b.accent, align, placeholder: { type: "title" } }).bottom;
    if (c.author) y = b.text("author", { x, y: y + b.sp(4), w }, [{ runs: [{ text: c.author, bold: true, color: b.ink }, ...(c.role ? [{ text: ", " + c.role }] : [])] }], { style: "small", color: b.soft, align }).bottom;
    b.shiftSince(mark, 0, Math.max(b.titleTop, b.H * 0.47 - y / 2));
    b.motion("enter", ["title", ["author"]]);
  },
});

const bullets = define({
  name: "bullets",
  description:
    "Title with a short list (strings or { text, detail }): at most four points on a presented slide, six in a read deck. Optional `aside` for a side note in a narrow column (variant 0: right of the list, 1: left of it). Use it for arguments; figures belong in a chart or table.",
  variants: 2,
  pick: (_b, c) => (c.aside ? undefined : 0),
  schema: z.strictObject({ ...common, title: Title, bullets: z.array(BulletItem).min(1).max(6), aside: z.strictObject({ title: S.optional(), text: S }).optional() }),
  build(b, c) {
    const right = b.variant === 1;
    b.useLayout(c.aside ? "Content with Sidebar" : "Title and Content");
    const top = b.header(c);
    if (!b.read && c.bullets.length > 4) b.warn("more than four points on a presented slide; split the slide or cut the list");
    const main = right ? b.col(5, 8) : b.col(1, 8);
    const sparse = c.bullets.length <= 4 && sum(c.bullets.map((i) => (typeof i === "string" ? words(i) : words(i.text) + words(i.detail ?? "")))) <= 40;
    const fitted = b.fitBody((s) => listParas(b, c.bullets, s), sparse ? ["lead", "body", "small"] : ["body", "small"], main.w, b.bottomY - top);
    const mark = b.mark();
    const body = b.text("body", { x: main.x, y: top, w: main.w }, fitted.text, { style: fitted.style, color: b.ink, placeholder: { type: "body", idx: 1 } });
    if (!c.aside) b.balance(mark, top, body.bottom);
    if (c.aside) {
      const a = right ? b.col(1, 3) : b.col(10, 3);
      let y = top;
      if (c.aside.title) y = b.text("asideTitle", { x: a.x, y, w: a.w }, c.aside.title, { style: "small", bold: true, color: b.ink }).bottom + b.sp(1);
      b.text("aside", { x: a.x, y, w: a.w }, c.aside.text, { style: "small", placeholder: { type: "body", idx: 2 } });
    }
    b.motion("enter", ["body", ["asideTitle", "aside"]]);
  },
});

/** Numbered sentences: number in the accent color, sentence beside it. Returns the roles per item for motion. */
function numbered(b: Builder, top: number, items: readonly { title: string; detail?: string | undefined }[], at: { x: number; w: number }, bottom = b.bottomY): string[][] {
  const numW = b.col(1, 1).w;
  const tx = at.x + numW + b.gutter;
  const tw = at.w - numW - b.gutter;
  const para = (it: { title: string; detail?: string | undefined }): TextInput => (it.detail ? [{ runs: [{ text: it.title, bold: true }, { text: "\n" + it.detail, color: b.soft }] }] : it.title);
  // Few short points are set a step larger: scale carries a text slide, not the empty space below it.
  const sparse = items.length <= 4 && sum(items.map((it) => words(it.title) + words(it.detail ?? ""))) <= (b.read ? 90 : 45);
  const ladder: TextStyleName[] = sparse ? ["heading", "lead", "body", "small"] : ["lead", "body", "small"];
  // The heading step only lends its size; font and weight stay those of running text.
  const set = (s: TextStyleName) => (s === "heading" ? { style: "lead" as TextStyleName, size: b.size("heading") } : { style: s });
  const height = (s: TextStyleName) => sum(items.map((it) => b.measure(para(it), set(s), tw) + 1));
  let style = ladder[ladder.length - 1]!;
  for (const s of ladder) {
    if (height(s) + (items.length - 1) * b.size(s) * 0.9 <= bottom - top) {
      style = s;
      break;
    }
  }
  const size = b.size(style);
  // Free height first widens the gaps (up to about a line), the rest is balanced above and below.
  const free = bottom - top - height(style) - (items.length - 1) * size * 0.9;
  const gap = Math.round(size * 0.9 + Math.max(0, Math.min(size * 1.1, (free * 0.5) / Math.max(1, items.length - 1))));
  const roles: string[][] = [];
  const mark = b.mark();
  let y = top;
  items.forEach((it, i) => {
    b.text(`n${i + 1}`, { x: at.x, y, w: numW }, String(i + 1), { ...set(style), bold: true, color: b.accent });
    y = b.text(`p${i + 1}`, { x: tx, y, w: tw }, para(it), { ...set(style), color: b.ink }).bottom + gap;
    roles.push([`n${i + 1}`, `p${i + 1}`]);
  });
  b.balance(mark, top, y - gap, bottom, true);
  if (y - gap > bottom + 1) b.warn("the points do not fit the slide; shorten them or use fewer");
  return roles;
}

const summary = define({
  name: "summary",
  description: "Three to five numbered sentences: the argument of the deck in short. In a read deck the first slide after the title; also fits the closing of a chapter.",
  variants: 1,
  schema: z.strictObject({ ...common, title: Title, points: z.array(S).min(2).max(5).describe("Complete sentences, one claim each") }),
  build(b, c) {
    b.useLayout("Title Only");
    const top = b.header(c);
    b.motion("stagger", numbered(b, top, c.points.map((p) => ({ title: p })), b.col(1, 10)));
  },
});

const steps = define({
  name: "steps",
  description: "Up to four steps below each other: number, a bold line and one sentence. For a sequence that needs explaining; for a chain with one step in focus use `process`.",
  variants: 1,
  schema: z.strictObject({ ...common, title: Title, steps: z.array(z.strictObject({ title: S, detail: S.optional() })).min(2).max(4) }),
  build(b, c) {
    b.useLayout("Title Only");
    const top = b.header(c);
    b.motion("stagger", numbered(b, top, c.steps, b.col(1, 9)));
  },
});

const ColumnContent = z.strictObject({ heading: S.optional(), body: S.optional(), bullets: z.array(BulletItem).max(6).optional() });
type ColumnT = z.infer<typeof ColumnContent>;

function buildColumns(b: Builder, c: { title: string; columns: ColumnT[] }): void {
  const n = c.columns.length;
  b.useLayout(n === 2 ? "Two Content" : "Title Only");
  const top = b.header(c);
  const avail = b.bottomY - top;
  const groups: string[][] = [];
  const mark = b.mark();
  if (b.variant === 1 && n <= 3) {
    // Rows: heading on the left, text on the right - for few items with some text each.
    const hw = b.col(1, 4);
    const tw = b.col(5, 7);
    const ladder: TextStyleName[] = sum(c.columns.map((col) => words(col.body ?? "") + (col.bullets?.length ?? 0) * 8)) <= 60 ? ["lead", "body", "small"] : ["body", "small"];
    let style: TextStyleName = "small";
    let heights: number[] = [];
    for (const s of ladder) {
      heights = c.columns.map((col) => Math.max(col.heading ? b.measure(col.heading, { style: "heading" }, hw.w) : 0, b.measure(bodyParas(b, col, s), { style: s }, tw.w)) + 1);
      style = s;
      if (sum(heights) + (n - 1) * b.sp(5) <= avail) break;
    }
    const gap = Math.min(b.sp(6), Math.max(b.sp(4), (avail - sum(heights)) / n));
    let y = top;
    c.columns.forEach((col, i) => {
      const roles: string[] = [];
      if (col.heading) roles.push((b.text(`heading${i + 1}`, { x: hw.x, y, w: hw.w }, col.heading, { style: "heading" }), `heading${i + 1}`));
      b.text(`body${i + 1}`, { x: tw.x, y: y + Math.max(0, (b.lineH("heading") - b.lineH(style)) / 2), w: tw.w }, bodyParas(b, col, style), { style, color: b.ink, ...(n === 2 ? { placeholder: { type: "body", idx: i + 1 } } : {}) });
      roles.push(`body${i + 1}`);
      groups.push(roles);
      y += heights[i]! + gap;
    });
    b.balance(mark, top, y - gap, b.bottomY, true);
  } else {
    // Few words per column are set a step larger in a presented deck: scale carries a text slide.
    const sparse = !b.read && sum(c.columns.map((col) => words(col.body ?? "") + sum((col.bullets ?? []).map((i) => (typeof i === "string" ? words(i) : words(i.text) + words(i.detail ?? "")))))) <= n * 22;
    const ladder: TextStyleName[] = n >= 4 && b.read ? ["small"] : sparse ? ["lead", "body", "small"] : ["body", "small"];
    /** One row of `count` columns from `y`: style, heading height and block height. */
    const fit = (cols: ColumnT[], w: number, room: number) => {
      const headH = Math.max(0, ...cols.map((col) => (col.heading ? b.measure(col.heading, { style: "heading" }, w) + 1 : 0)));
      const bodyOff = headH ? Math.ceil(headH) + b.sp(2) : 0;
      const tallest = (s: TextStyleName) => Math.max(...cols.map((col) => b.measure(bodyParas(b, col, s), { style: s }, w)));
      const style = ladder.find((s) => tallest(s) <= room - bodyOff) ?? ladder[ladder.length - 1]!;
      return { style, headH, bodyOff, height: bodyOff + tallest(style) };
    };
    const place = (cols: ColumnT[], first: number, at: (i: number) => { x: number; w: number }, y: number, style: TextStyleName, headH: number, bodyOff: number) =>
      cols.forEach((col, k) => {
        const i = first + k;
        const roles: string[] = [];
        if (col.heading) roles.push((b.text(`heading${i + 1}`, { x: at(k).x, y, w: at(k).w }, col.heading, { style: "heading", h: headH }), `heading${i + 1}`));
        b.text(`body${i + 1}`, { x: at(k).x, y: y + bodyOff, w: at(k).w }, bodyParas(b, col, style), { style, color: b.ink, ...(n === 2 ? { placeholder: { type: "body", idx: i + 1 } } : {}) });
        roles.push(`body${i + 1}`);
        groups.push(roles);
      });
    const span = n === 2 ? 5 : 12 / n;
    const at = (i: number) => (n === 2 ? b.col(i === 0 ? 1 : 7, span) : b.col(1 + i * span, span));
    const row = fit(c.columns, at(0).w, avail);
    // Four short columns in one row leave the lower half of a presented slide empty: set them as a 2 x 2 grid.
    const pair = (i: number) => b.col(i === 0 ? 1 : 7, 5);
    const rows = [c.columns.slice(0, 2), c.columns.slice(2)];
    if (!b.read && n === 4 && row.height < avail * 0.5) {
      // Both rows in the same body size: the largest step at which each row fits half the height.
      const half = (avail - b.sp(6)) / 2;
      const style = ladder.find((s) => rows.every((r) => Math.max(...r.map((col) => b.measure(bodyParas(b, col, s), { style: s }, pair(0).w))) <= half - fit(r, pair(0).w, avail).bodyOff)) ?? ladder[ladder.length - 1]!;
      const g = rows.map((r) => {
        const one = fit(r, pair(0).w, avail);
        return { ...one, height: one.bodyOff + Math.max(...r.map((col) => b.measure(bodyParas(b, col, style), { style }, pair(0).w))) };
      });
      // The row gap grows with the free height (up to about two lines).
      const gap = Math.round(Math.min(b.sp(10), Math.max(b.sp(6), (avail - g[0]!.height - g[1]!.height) * 0.35)));
      place(rows[0]!, 0, pair, top, style, g[0]!.headH, g[0]!.bodyOff);
      place(rows[1]!, 2, pair, top + g[0]!.height + gap, style, g[1]!.headH, g[1]!.bodyOff);
      b.balance(mark, top, top + g[0]!.height + gap + g[1]!.height, b.bottomY, true);
    } else {
      place(c.columns, 0, at, top, row.style, row.headH, row.bodyOff);
      b.balance(mark, top, top + row.height, b.bottomY, true);
    }
  }
  b.motion("stagger", groups);
}

const columns = define({
  name: "columns",
  description: "Two to four free columns without card backgrounds, each with a heading in bold and one to three sentences or a short list. Variant 1 (up to three items) sets them as rows: heading left, text right.",
  variants: 2,
  schema: z.strictObject({ ...common, title: Title, columns: z.array(ColumnContent).min(2).max(4) }),
  build: buildColumns,
});

const twoColumn = define({
  name: "two-column",
  description: "Two free columns (same as `columns` with two entries).",
  variants: 2,
  schema: z.strictObject({ ...common, title: Title, left: ColumnContent, right: ColumnContent }),
  build: (b, c) => buildColumns(b, { title: c.title, columns: [c.left, c.right] }),
});

// ── A: picture-led ──────────────────────────────────────────────────────────

const imageContent = {
  ...common,
  title: Title,
  body: S.optional(),
  bullets: z.array(BulletItem).max(5).optional(),
  image: ImageInput,
  caption: S.optional().describe("What the picture shows (place, date), set small"),
  alt: S.optional(),
  focus: Focus.optional(),
};

const imageSide = (side: "left" | "right") =>
  define({
    name: `image-${side}`,
    description: `Picture on the ${side}, title and text on the other side. Variant 0: the picture fills its half up to three slide edges; 1: a narrow picture column over the full height; 2: the picture stands in the content area below a full-width title.`,
    variants: 3,
    // A read deck carries footer and page number on every content slide: the picture stays in the content area.
    pick: (b) => (b.read ? 2 : undefined),
    schema: z.strictObject(imageContent),
    build(b, c) {
      const left = side === "left";
      const image = imageSpec(c.image, c);
      b.useLayout("Picture with Caption");
      let text: { x: number; w: number };
      let top: number;
      let bottom = b.bottomY;
      if (b.variant === 2) {
        top = b.header(c);
        // Presented, the picture takes the larger part; in a read deck both halves are equal.
        const span = b.read ? 6 : 7;
        const p = left ? b.col(1, span) : b.col(13 - span, span);
        // The text stands next to the picture, set off by a little more than a gutter - not a column away.
        const rest = left ? b.col(span + 1, 12 - span) : b.col(1, 12 - span);
        text = left ? { x: rest.x + b.sp(3), w: rest.w - b.sp(3) } : { x: rest.x, w: rest.w - b.sp(3) };
        const capH = c.caption ? b.lineH("small") + b.sp(1) : 0;
        const pic = b.image("image", { x: p.x, y: top, w: p.w, h: b.bottomY - top - capH }, image);
        if (c.caption) b.text("caption", { x: p.x, y: pic.bottom + b.sp(1), w: p.w }, c.caption, { style: "small", color: b.soft });
      } else {
        const span = b.variant === 0 ? 5 : 3;
        const edge = left ? b.col(span, 1) : b.col(13 - span, 1);
        b.image("image", left ? { x: 0, y: 0, w: edge.x + edge.w, h: b.H } : { x: edge.x, y: 0, w: b.W - edge.x, h: b.H }, image);
        // The text takes the remaining columns, set off from the picture by a little more than a gutter.
        const rest = left ? b.col(span + 1, 12 - span) : b.col(1, 12 - span);
        const off = b.sp(2);
        text = left ? { x: rest.x + off, w: rest.w - off } : { x: rest.x, w: rest.w - off };
        top = b.header(c, text);
        if (c.caption) bottom = b.textAbove("caption", { x: text.x, bottom: b.bottomY, w: text.w }, c.caption, { style: "small", color: b.soft }).y - b.sp(3);
      }
      if (c.body || c.bullets?.length) {
        const short = words(c.body ?? "") + sum((c.bullets ?? []).map((i) => (typeof i === "string" ? words(i) : words(i.text) + words(i.detail ?? "")))) <= 45;
        const fitted = b.fitBody((s) => bodyParas(b, c, s), short ? ["lead", "body", "small"] : ["body", "small"], text.w, bottom - top);
        const mark = b.mark();
        const body = b.text("body", { x: text.x, y: top, w: text.w }, fitted.text, { style: fitted.style, color: b.ink, placeholder: { type: "body", idx: 2 } });
        b.balance(mark, top, body.bottom, bottom);
        b.motion("enter", ["body"]);
      }
    },
  });

const fullBleed = define({
  name: "full-bleed-image",
  description: "A picture over the whole slide with one line of text. Variant 0 sets the text on a gradient in the lower zone, variant 1 on a field in the accent color that reaches into the picture.",
  variants: 2,
  // Directly after a title slide with a picture it takes the other of the two looks.
  pick: (b) => (b.prev?.layout === "title" ? (b.recipe.title === "field" ? 0 : b.recipe.title === "full" ? 1 : undefined) : undefined),
  schema: z.strictObject({ ...common, image: ImageInput, title: S, subtitle: S.optional(), alt: S.optional(), focus: Focus.optional() }),
  build(b, c) {
    b.useLayout("Full Picture");
    const image = imageSpec(c.image, c);
    if (b.variant === 1) pictureField(b, c, image, "title");
    else pictureFull(b, c, image, "title");
    b.motion("enter", ["title", ["subtitle"]]);
  },
});

const imageRow = define({
  name: "image-row",
  description: "Three to five pictures of equal size in a row, each with a short caption below: things of the same kind side by side (sites, products, people).",
  variants: 1,
  schema: z.strictObject({ ...common, title: Title, images: z.array(z.strictObject({ image: ImageInput, caption: S.optional(), alt: S.optional(), focus: Focus.optional() })).min(3).max(5), format: z.enum(["square", "portrait", "landscape", "wide"]).optional().describe("Shape of the frames; default: square for three, portrait for more. Use wide (16:9) for screenshots of slides or screens.") }),
  build(b, c) {
    b.useLayout("Title Only");
    let top = b.header(c);
    const n = c.images.length;
    const w = (b.contentW - (n - 1) * b.gutter) / n;
    const capH = Math.max(0, ...c.images.map((i) => (i.caption ? b.measure(i.caption, { style: "small" }, w) + 1 : 0)));
    const ratio = { square: 1, portrait: 1.33, landscape: 0.667, wide: 0.5625 }[c.format ?? (n <= 3 ? "square" : "portrait")];
    const room = b.bottomY - top - (capH ? capH + b.sp(1) : 0);
    const h = Math.min(room, w * ratio);
    // Presented: a low row stands in the optical middle of the free area.
    if (!b.read && room - h >= (b.bottomY - top) * 0.25) top += Math.round((room - h) * 0.36);
    const groups: string[][] = [];
    c.images.forEach((it, i) => {
      const x = b.mx + i * (w + b.gutter);
      const pic = b.image(`image${i + 1}`, { x, y: top, w, h }, imageSpec(it.image, it));
      const roles = [`image${i + 1}`];
      if (it.caption) roles.push((b.text(`caption${i + 1}`, { x, y: pic.bottom + b.sp(1), w }, it.caption, { style: "small", color: b.soft }), `caption${i + 1}`));
      groups.push(roles);
    });
    b.motion("stagger", groups);
  },
});

const screenshot = define({
  name: "screenshot",
  description: "A screenshot or document in a thin frame with a soft shadow, text beside it. The picture is shown whole and untreated. Variant 0: text left (4 columns), screenshot right (8); variant 1: screenshot left (7), text right (5).",
  variants: 2,
  schema: z.strictObject(imageContent),
  build(b, c) {
    b.useLayout("Picture with Caption");
    const top = b.header(c);
    const flip = b.variant === 1;
    const alone = !c.body && !c.bullets?.length;
    const text = flip ? b.col(9, 4) : b.col(1, 4);
    const frame = alone ? b.col(2, 10) : flip ? b.col(1, 7) : b.col(5, 8);
    const capH = c.caption ? b.lineH("small") + b.sp(1) : 0;
    const pic = b.image("image", { x: frame.x, y: top, w: frame.w, h: b.bottomY - top - capH }, imageSpec(c.image, c), { fit: "contain", treatment: "natural", radius: 6, line: { color: "muted", width: 0.75 }, shadow: { blur: 18, distance: 6, alpha: 0.18 } });
    if (c.caption) b.text("caption", { x: pic.x, y: pic.bottom + b.sp(1), w: pic.w }, c.caption, { style: "small", color: b.soft });
    if (c.body || c.bullets?.length) {
      const fitted = b.fitBody((s) => bodyParas(b, c, s), ["body", "small"], text.w, b.bottomY - top);
      b.text("body", { x: text.x, y: top, w: text.w }, fitted.text, { style: fitted.style, placeholder: { type: "body", idx: 2 } });
    }
    b.motion("enter", ["image", ["body", "caption"]]);
  },
});

// ── B: chart with a claim as title ──────────────────────────────────────────

const { title: _chartTitle, fontSize: _chartFont, ...chartFields } = ChartSchema;
void _chartTitle;
void _chartFont;
const ChartContent = z.strictObject(chartFields).describe("The chart: type, categories, series. Set `highlight` to the one value or series the title is about.");
type ChartContentT = z.infer<typeof ChartContent>;

function placeChart(b: Builder, role: string, box: { x: number; y: number; w: number; h: number }, chart: ChartContentT): void {
  if (box.h < 120) b.warn("little room is left for the chart; shorten the title or the text beside it");
  // Presented charts with few categories carry their axis and label text one step larger.
  const roomy = !b.read && chart.categories.length <= 6 && box.w >= b.contentW * 0.6;
  b.adopt(role, addChart(b.slide, { id: b.idFor(role), box, ...chart, fontSize: b.size(roomy ? "body" : "small") }));
}

/** Unit line directly below the title: what is measured, in which unit. Returns the y where content starts. */
function unitLine(b: Builder, top: number, unit: string | undefined, at: { x: number; w: number }, role = "unit", ph?: { type: string; idx: number }): number {
  if (!unit) return top;
  const y = (b.titleBox?.bottom ?? top) + b.sp(1);
  const u = b.text(role, { x: at.x, y, w: at.w }, unit, { style: "small", color: b.soft, ...(ph ? { placeholder: ph } : {}) });
  return Math.max(top, u.bottom + b.sp(3));
}

const chart = define({
  name: "chart",
  description:
    "A chart whose title states the conclusion. `unit` names measure and unit below the title, `source` the origin of the figures. Alone the chart spans the slide; with `points` (two to four statements) it shares it 8 to 4 columns (variant 1 puts the text on the right); with `callout` one sentence stands beside it in a box.",
  variants: 2,
  schema: z.strictObject({
    ...common,
    title: Title,
    unit: S.optional().describe('Measure and unit, e.g. "Median build time per commit, minutes"'),
    chart: ChartContent,
    points: z.array(S).min(1).max(4).optional().describe("Statements beside the chart"),
    callout: S.optional().describe("One sentence of comment in a box beside the chart"),
    source: Source,
  }),
  build(b, c) {
    b.useLayout("Chart");
    let top = b.header(c);
    top = unitLine(b, top, c.unit, { x: b.mx, w: b.contentW }, "unit", { type: "body", idx: 1 });
    if (b.read && !c.source) b.warn("a chart in a read deck needs a `source`");
    const bottom = c.source ? b.source(c.source, { placeholder: { type: "body", idx: 3 } }) - b.sp(3) : b.bottomY;
    const h = bottom - top;
    const after: string[] = [];
    if (c.points?.length) {
      const textRight = b.variant === 1;
      const text = textRight ? b.col(9, 4) : b.col(1, 4);
      const plot = textRight ? b.col(1, 8) : b.col(5, 8);
      const fitted = b.fitBody((s) => c.points!.map((p, i) => ({ text: p, spaceBefore: i ? Math.round(b.size(s) * 0.7) : 0 })), ["body", "small"], text.w, h);
      b.text("points", { x: text.x, y: top, w: text.w }, fitted.text, { style: fitted.style });
      placeChart(b, "chart", { x: plot.x, y: top, w: plot.w, h }, c.chart);
      after.push("points");
    } else if (c.callout) {
      const plot = b.col(1, 9);
      const box = b.col(10, 3);
      placeChart(b, "chart", { x: plot.x, y: top, w: plot.w, h }, c.chart);
      const pad = b.sp(2);
      const ch = Math.ceil(b.measure(c.callout, { style: "small" }, box.w - 2 * pad)) + 2 * pad + 1;
      b.shape("callout", { x: box.x, y: top, w: box.w, h: ch }, { fill: "surface", text: c.callout, textOptions: { style: "small", color: "text", inset: pad, valign: "top" } });
      after.push("callout");
    } else {
      placeChart(b, "chart", { x: b.mx, y: top, w: b.contentW, h }, c.chart);
    }
    if (c.chart.type === "pie" || c.chart.type === "donut") b.motion("enter", ["chart", after]);
    else b.motion("data-build", ["chart", after], { direction: c.chart.type === "column" ? "bottom" : "left" });
  },
});

const Panel = z.strictObject({ label: S.max(3).optional().describe('Designation, default "A." and "B."'), title: S.describe("What this chart shows"), unit: S.optional(), chart: ChartContent });

const chartPair = define({
  name: "chart-pair",
  description: "Two charts side by side, designated A. and B., each with its own line of description; one conclusion as slide title, one source line.",
  variants: 1,
  schema: z.strictObject({ ...common, title: Title, left: Panel, right: Panel, source: Source }),
  build(b, c) {
    b.useLayout("Two Content");
    const top = b.header(c);
    if (b.read && !c.source) b.warn("charts in a read deck need a `source`");
    const bottom = c.source ? b.source(c.source) - b.sp(3) : b.bottomY;
    const heads = ([c.left, c.right] as const).map((p, i) => {
      const at = b.col(i === 0 ? 1 : 7, 6);
      const label = p.label ?? (i === 0 ? "A." : "B.");
      const text: TextInput = [{ runs: [{ text: label + " ", bold: true, color: b.ink }, { text: p.title, bold: true, color: b.ink }, ...(p.unit ? [{ text: "\n" + p.unit }] : [])] }];
      return { at, text, h: Math.ceil(b.measure(text, { style: "small" }, at.w)) + 1 };
    });
    const headH = Math.max(...heads.map((x) => x.h));
    heads.forEach((x, i) => {
      const side = i === 0 ? "left" : "right";
      b.text(`${side}Head`, { x: x.at.x, y: top, w: x.at.w }, x.text, { style: "small", color: b.soft, h: headH });
      placeChart(b, `${side}Chart`, { x: x.at.x, y: top + headH + b.sp(2), w: x.at.w, h: bottom - top - headH - b.sp(2) }, (i === 0 ? c.left : c.right).chart);
    });
    b.motion("stagger", [["leftHead", "leftChart"], ["rightHead", "rightChart"]]);
  },
});

// ── E: tables and figures ───────────────────────────────────────────────────

const table = define({
  name: "table",
  description:
    "A table with horizontal rules only: bold head, figures right-aligned. At most 7 rows by 6 columns on a presented slide, 14 by 8 in a read deck. `highlightColumn` gives one column a surface field (the option the slide argues for). Use it instead of a row of big numbers when several figures matter.",
  variants: 1,
  schema: z.strictObject({
    ...common,
    title: Title,
    unit: S.optional(),
    columns: z.array(z.string()).min(2).max(8).describe("Column heads"),
    rows: z.array(z.array(z.string())).min(1).max(14),
    align: z.array(z.enum(["left", "center", "right"])).optional().describe("Per column; default: figures right, text left"),
    colWidths: z.array(z.number().positive()).optional().describe("Relative column widths"),
    highlightColumn: z.number().int().min(1).optional().describe("1-based column to mark"),
    source: Source,
  }),
  build(b, c) {
    b.useLayout("Title Only");
    let top = b.header(c);
    top = unitLine(b, top, c.unit, { x: b.mx, w: b.contentW });
    if (b.read && !c.source) b.warn("a table of figures in a read deck needs a `source`");
    const bottom = c.source ? b.source(c.source) - b.sp(3) : b.bottomY;
    const nRows = c.rows.length + 1;
    const nCols = c.columns.length;
    if (!b.read && (c.rows.length > 7 || nCols > 6)) b.warn("more than 7 rows or 6 columns on a presented slide; show the part that carries the point");
    const numeric = (col: number) => c.rows.every((r) => /^[\s+\-–−]?[\d.,\s]*\d[\d.,\s]*\s?(%|pt|pp|k|m|bn|M|€|\$|£)?$/.test((r[col] ?? "").trim().replace(/^[€$£]\s?/, "").replace(/(\d)\s[a-zäöü]{1,7}$/i, "$1")) || (r[col] ?? "").trim() === "–");
    const align = c.align ?? c.columns.map((_, i) => (i > 0 && numeric(i) ? ("right" as const) : ("left" as const)));
    const roomy = nRows <= 6 && nCols <= 5;
    const style: TextStyleName = roomy ? "body" : "small";
    // A short table is given tall rows: it is the evidence of the slide and should fill it.
    const rowH = Math.min(b.read ? (roomy ? 40 : 30) : nRows <= 5 ? 60 : 46, (bottom - top) / nRows);
    // Presented: a short table does not hang below the title; a third of the free height goes above it.
    const free = bottom - top - rowH * nRows;
    if (!b.read && free >= (bottom - top) * 0.25) top += Math.round(free * 0.33);
    if (rowH < b.size(style) * 1.6) b.warn("the table is too long for the slide; rows are tighter than the text allows");
    const at = nCols <= 2 ? b.col(1, 8) : nCols === 3 ? b.col(1, 10) : { x: b.mx, w: b.contentW };
    const ref = addTable(b.slide, { id: b.idFor("table"), box: { x: at.x, y: top, w: at.w, h: rowH * nRows }, rows: [c.columns, ...c.rows], align, size: b.size(style), colWidths: c.colWidths, highlightColumn: c.highlightColumn });
    b.adopt("table", ref);
    b.motion("enter", ["table"]);
  },
});

const kpi = define({
  name: "kpi",
  description:
    "One figure with a sentence that places it (use once per deck), or a row of two to four figures. A row of big numbers is the most common mark of generated slides: prefer `chart` with a highlighted value or `table`. Every figure needs a `source`.",
  variants: 1,
  schema: z.strictObject({
    ...common,
    title: Title.optional(),
    items: z.array(z.strictObject({ value: S.max(12), label: S, detail: S.optional() })).min(1).max(4),
    source: Source,
    footnote: S.optional().describe("Old name of `source`"),
  }),
  build(b, c) {
    b.useLayout(c.title ? "Title Only" : "Blank");
    const top = c.title ? b.header({ title: c.title }) : b.bodyTop;
    const src = c.source ?? c.footnote;
    if (!src) b.warn("figures without a `source` read as invented; name where they come from");
    const bottom = src ? b.source(src) - b.sp(3) : b.bottomY;
    const n = c.items.length;
    if (n === 1) {
      // E1: one figure, one sentence.
      const it = c.items[0]!;
      const at = b.col(1, 9);
      const mark = b.mark();
      let y = b.text("value1", { x: at.x, y: 0, w: at.w }, it.value, { style: "display", color: b.accent }).bottom;
      y = b.text("label1", { x: at.x, y: y + b.sp(2), w: b.col(1, 7).w }, it.detail ? [{ runs: [{ text: it.label, color: b.ink }, { text: "\n" + it.detail }] }] : it.label, { style: "lead", color: it.detail ? b.soft : b.ink }).bottom;
      b.shiftSince(mark, 0, Math.max(top, top + (bottom - top) * 0.45 - y / 2));
      b.motion("enter", ["value1", ["label1"]]);
      return;
    }
    const w = (b.contentW - (n - 1) * b.gutter) / n;
    const valueStyle: TextStyleName = n <= 3 && c.items.every((i) => b.lines(i.value, { style: "display" }, w) <= 1) ? "display" : "title";
    const groups: string[][] = [];
    const mark = b.mark();
    let lowest = 0;
    c.items.forEach((it, i) => {
      const x = b.mx + i * (w + b.gutter);
      let y = b.text(`value${i + 1}`, { x, y: 0, w }, it.value, { style: valueStyle, color: b.ink }).bottom;
      y = b.text(`label${i + 1}`, { x, y: y + b.sp(1), w }, it.detail ? [{ runs: [{ text: it.label, bold: true, color: b.ink }, { text: "\n" + it.detail }] }] : [{ runs: [{ text: it.label, color: b.ink }] }], { style: "small", color: b.soft }).bottom;
      lowest = Math.max(lowest, y);
      groups.push([`value${i + 1}`, `label${i + 1}`]);
    });
    b.shiftSince(mark, 0, Math.max(top, top + (bottom - top) * 0.42 - lowest / 2));
    b.motion("stagger", groups);
  },
});

// ── C: process ──────────────────────────────────────────────────────────────

const timeline = define({
  name: "timeline",
  description: "Three to five dated stations: a real date or period, what happened, optionally one line of detail. Variant 0 runs along a horizontal axis, variant 1 down the slide. Without real dates this is a list - use `steps` or `bullets`.",
  variants: 2,
  schema: z.strictObject({ ...common, title: Title, items: z.array(z.strictObject({ label: S.describe("Date or period"), title: S, detail: S.optional() })).min(3).max(5), source: Source }),
  build(b, c) {
    b.useLayout("Title Only");
    const top = b.header(c);
    const bottom = c.source ? b.source(c.source) - b.sp(3) : b.bottomY;
    const n = c.items.length;
    const body = (it: { title: string; detail?: string | undefined }): TextInput => (it.detail ? [{ runs: [{ text: it.title, bold: true, color: b.ink }, { text: "\n" + it.detail }] }] : [{ runs: [{ text: it.title, color: b.ink }] }]);
    const groups: string[][] = [];
    if (b.variant === 1) {
      const lw = b.col(1, 3);
      const tw = b.col(4, 7);
      const style: TextStyleName = sum(c.items.map((it) => b.measure(body(it), { style: "body" }, tw.w) + 1)) + (n - 1) * b.sp(4) <= bottom - top ? "body" : "small";
      let y = top;
      const mark = b.mark();
      c.items.forEach((it, i) => {
        b.text(`label${i + 1}`, { x: lw.x, y, w: lw.w }, it.label, { style, bold: true, color: b.accent });
        y = b.text(`text${i + 1}`, { x: tw.x, y, w: tw.w }, body(it), { style, color: b.soft }).bottom + b.sp(4);
        groups.push([`label${i + 1}`, `text${i + 1}`]);
      });
      b.balance(mark, top, y - b.sp(4), bottom);
      b.motion("stagger", groups);
      return;
    }
    const w = (b.contentW - (n - 1) * b.gutter) / n;
    const labelH = Math.max(...c.items.map((it) => b.measure(it.label, { style: "heading" }, w))) + 1;
    const textH = (st: TextStyleName) => Math.max(...c.items.map((it) => b.measure(body(it), { style: st }, w)));
    const textStyle: TextStyleName = !b.read && n <= 4 && labelH + b.sp(3) + 12 + b.sp(3) + textH("body") <= (bottom - top) * 0.7 ? "body" : "small";
    const block = labelH + b.sp(3) + 12 + b.sp(3) + textH(textStyle);
    // Presented: the axis sits in the optical middle of the free area, not directly below the title.
    const y0 = top + Math.max(0, b.read ? Math.min(b.sp(6), (bottom - top - block) * 0.3) : Math.round((bottom - top - block) * 0.36));
    const axisY = y0 + labelH + b.sp(3) + 6;
    b.line("axis", { x: b.mx, y: axisY }, { x: b.W - b.mx, y: axisY }, { color: b.soft, width: 2 }, true);
    c.items.forEach((it, i) => {
      const x = b.mx + i * (w + b.gutter);
      b.text(`label${i + 1}`, { x, y: y0, w }, it.label, { style: "heading", color: b.accent, h: labelH, valign: "bottom" });
      b.shape(`dot${i + 1}`, { x, y: axisY - 6, w: 12, h: 12 }, { geometry: "ellipse", fill: b.accent });
      b.text(`text${i + 1}`, { x, y: axisY + 6 + b.sp(3), w }, body(it), { style: textStyle, color: b.soft });
      groups.push([`label${i + 1}`, `dot${i + 1}`, `text${i + 1}`]);
    });
    b.motion("data-build", ["axis"], { direction: "left" });
    b.motion("stagger", groups);
  },
});

const process = define({
  name: "process",
  description:
    "A chain of three to six steps as boxes with arrows. With `focus` one step carries the accent color and its `detail` is explained below; add the same slide again with the next focus and a morph transition to walk through the chain. Without `focus` each step shows its detail below its box.",
  variants: 1,
  schema: z.strictObject({ ...common, title: Title, steps: z.array(z.strictObject({ label: S, detail: S.optional() })).min(3).max(6), focus: z.number().int().min(1).optional().describe("1-based step in focus"), note: S.optional() }),
  build(b, c) {
    b.useLayout("Title Only");
    const top = b.header(c);
    const n = c.steps.length;
    const gap = b.gutter + 8;
    const w = (b.contentW - (n - 1) * gap) / n;
    const h = Math.round(b.row(1, 2).h);
    const focus = c.focus !== undefined ? Math.min(c.focus, n) - 1 : -1;
    const pad = 10;
    const labelStyle: TextStyleName = c.steps.every((s) => b.lines(s.label, { style: "body", bold: true }, w - 2 * pad) <= 3) ? "body" : "small";
    const detailStyle: TextStyleName = !b.read && n <= 4 && c.steps.every((s) => !s.detail || b.lines(s.detail, { style: "body" }, w) <= 3) ? "body" : "small";
    const below = focus >= 0 ? (c.steps[focus]!.detail ? b.sp(5) + b.measure(c.steps[focus]!.label + ". " + c.steps[focus]!.detail, { style: "lead" }, b.col(1, 8).w) : 0) : Math.max(0, ...c.steps.map((s) => (s.detail ? b.sp(3) + b.measure(s.detail, { style: detailStyle }, w) : 0)));
    const room = (c.note ? b.bottomY - b.lineH("small") - b.sp(3) : b.bottomY) - top - b.sp(3) - h - below;
    // Presented: the chain stands in the optical middle of the free area.
    const y = top + b.sp(3) + (b.read ? 0 : Math.max(0, Math.round(room * 0.36)));
    const groups: string[][] = [];
    c.steps.forEach((s, i) => {
      const x = b.mx + i * (w + gap);
      const hot = i === focus;
      b.shape(`step${i + 1}`, { x, y, w, h }, {
        fill: hot ? "accent1" : "surface",
        radius: b.radius(w, h),
        morphKey: `process.step${i + 1}`,
        text: s.label,
        textOptions: { style: labelStyle, bold: true, color: hot ? b.on("accent1") : "text", align: "center", valign: "middle", inset: pad },
      });
      const roles = [`step${i + 1}`];
      if (i > 0) {
        b.line(`arrow${i}`, { x: x - gap + 4, y: y + h / 2 }, { x: x - 4, y: y + h / 2 }, { color: b.soft, width: 2, tail: "triangle" });
        roles.push(`arrow${i}`);
      }
      if (focus < 0 && s.detail) {
        b.text(`detail${i + 1}`, { x, y: y + h + b.sp(3), w }, s.detail, { style: detailStyle, color: b.soft });
        roles.push(`detail${i + 1}`);
      }
      // diagram-steps reads a step as [node, connector, ...labels].
      groups.push(roles);
    });
    if (focus >= 0) {
      const s = c.steps[focus]!;
      const at = b.col(1, 8);
      if (s.detail) b.text("explain", { x: at.x, y: y + h + b.sp(5), w: at.w }, [{ runs: [{ text: s.label + ". ", bold: true, color: b.ink }, { text: s.detail }] }], { style: "lead", color: b.soft, morphKey: "process.explain" });
    }
    if (c.note) b.textAbove("note", { x: b.mx, bottom: b.bottomY, w: b.contentW }, c.note, { style: "small", color: b.soft });
    // A walk-through with focus is carried by the morph transition; a plain chain builds step by step.
    if (focus < 0) b.motion(n <= 5 ? "diagram-steps" : "stagger", groups);
  },
});

// ── D: comparison ───────────────────────────────────────────────────────────

const Side = z.strictObject({ label: S, points: z.array(S).min(1).max(6) });

const comparison = define({
  name: "comparison",
  description: "Two options in free columns: column head with a rule below, points as plain lines. The side the slide argues for carries the accent color in its head (default: right).",
  variants: 1,
  schema: z.strictObject({ ...common, title: Title, left: Side, right: Side, highlight: z.enum(["left", "right", "none"]).default("right") }),
  build(b, c) {
    b.useLayout("Two Content");
    const top = b.header(c);
    const w = b.col(1, 6).w;
    const headH = Math.max(b.measure(c.left.label, { style: "heading" }, w), b.measure(c.right.label, { style: "heading" }, w)) + 1;
    const ruleY = top + headH + b.sp(1);
    const listTop = ruleY + b.sp(3);
    const paras = (side: z.infer<typeof Side>, s: TextStyleName): ParagraphInput[] => side.points.map((p, i) => ({ text: p, spaceBefore: i ? Math.round(b.size(s) * 0.8) : 0 }));
    // Few short points are set at heading size: the comparison is the slide, it should fill it.
    const set = (st: TextStyleName) => (st === "heading" ? { style: "lead" as TextStyleName, size: b.size("heading") } : { style: st });
    const tall = (st: TextStyleName) => Math.max(b.measure(paras(c.left, st), set(st), w), b.measure(paras(c.right, st), set(st), w));
    const sparse = Math.max(c.left.points.length, c.right.points.length) <= 4 && sum([...c.left.points, ...c.right.points].map(words)) <= (b.read ? 80 : 50);
    const style: TextStyleName = (sparse ? (["heading", "lead", "body", "small"] as const) : (["body", "small"] as const)).find((st) => tall(st) <= b.bottomY - listTop) ?? "small";
    // Free height first opens the gaps between the points (up to about a line more), the rest is centred.
    const most = Math.max(c.left.points.length, c.right.points.length);
    const roomy = b.read ? 0 : Math.max(0, Math.min(b.size(style), ((b.bottomY - listTop - tall(style)) * 0.5) / Math.max(1, most - 1)));
    const spaced = (side: z.infer<typeof Side>, s: TextStyleName): ParagraphInput[] => side.points.map((p, i) => ({ text: p, spaceBefore: i ? Math.round(b.size(s) * 0.8 + roomy) : 0 }));
    const tallSpaced = (st: TextStyleName) => Math.max(b.measure(spaced(c.left, st), set(st), w), b.measure(spaced(c.right, st), set(st), w));
    const mark = b.mark();
    const groups = (["left", "right"] as const).map((side, i) => {
      const x = b.col(i === 0 ? 1 : 7, 6).x;
      const hot = c.highlight === side;
      b.text(`${side}Label`, { x, y: top, w }, c[side].label, { style: "heading", color: hot ? b.accent : b.ink, h: headH, valign: "bottom" });
      b.line(`${side}Rule`, { x, y: ruleY }, { x: x + w, y: ruleY }, { color: hot ? b.accent : b.ink, width: 1 });
      // The side the slide argues for stands in the text color, the other one steps back.
      b.text(`${side}Body`, { x, y: listTop, w }, spaced(c[side], style), { ...set(style), color: c.highlight === "none" || hot ? b.ink : b.soft, placeholder: { type: "body", idx: i + 1 } });
      return [`${side}Label`, `${side}Rule`, `${side}Body`];
    });
    b.balance(mark, top, listTop + tallSpaced(style), b.bottomY, true);
    b.motion("compare", groups);
  },
});

const blank = define({
  name: "blank",
  description: "Empty slide for free placement with shape.* operations. Give it a title with shape.addText and placeholder \"title\" so the slide has one in the outline.",
  variants: 1,
  schema: z.strictObject({ ...common }),
  build(b) {
    b.useLayout("Blank");
  },
});

const ALL: Archetype<any>[] = [
  blank, title, section, statement, bullets, summary, steps, columns, twoColumn,
  imageSide("left"), imageSide("right"), fullBleed, imageRow, screenshot,
  chart, chartPair, table, kpi, quote, timeline, process, comparison, closing,
];
const ARCHETYPES = new Map<string, Archetype<any>>(ALL.map((a) => [a.name, a]));

export const ARCHETYPE_NAMES = ALL.map((a) => a.name);

export function getArchetype(name: string): Archetype | undefined {
  return ARCHETYPES.get(name);
}

/** Catalogue for agents: name, description, variants and content schema of every archetype. */
export function describeArchetypes(): { layout: string; description: string; variants: number; content: unknown }[] {
  return ALL.map((a) => ({ layout: a.name, description: a.description, variants: a.variants, content: z.toJSONSchema(a.schema, { io: "input" }) }));
}

export interface ApplyOptions {
  seed?: number | undefined;
  variant?: number | undefined;
  animate: boolean;
  warn: (message: string) => void;
}

/** What Kontor remembers about a slide it built: which archetype and variant, and whether a label was dropped. */
export interface SlideRecord {
  layout: string;
  variant: number;
  kicker?: boolean | undefined;
  /** The slide sets words of its headline in the accent color; allowed once per deck. */
  emphasis?: boolean | undefined;
}

export function slideRecords(deck: Slide["deck"]): Record<string, SlideRecord> {
  return deck.metaJson<Record<string, SlideRecord>>("kontor.slides") ?? {};
}

/**
 * Rotation: take the variant whose look (signature of the last slide built with it) lies furthest
 * away from the new slide; variants not used yet come first. The seed only decides where the
 * rotation starts.
 */
function rotate(slide: Slide, name: string, variants: number, seed: number): number {
  if (variants <= 1) return 0;
  const deck = slide.deck;
  const records = slideRecords(deck);
  const others = deck.slides().filter((s) => s.part !== slide.part);
  const signatures = others.map((s) => ({ key: s.key ?? "", index: s.index, signature: slideSignature(s).key }));
  const start = hashSeed(seed, name) % variants;
  let best = start;
  let bestDistance = -1;
  let bestRecency = -1;
  for (let k = 0; k < variants; k++) {
    const v = (start + k) % variants;
    // Look of this variant: the signature of the nearest slide built with it.
    const built = signatures.filter((s) => records[s.key]?.layout === name && records[s.key]?.variant === v);
    let distance = Infinity;
    for (const look of new Set(built.map((s) => s.signature))) {
      for (const s of signatures) if (s.signature === look) distance = Math.min(distance, Math.abs(s.index - slide.index));
    }
    // Where two variants look alike to the signature, the one used longer ago wins.
    const recency = Math.min(Infinity, ...built.map((s) => Math.abs(s.index - slide.index)));
    if (distance > bestDistance || (distance === bestDistance && recency > bestRecency)) {
      best = v;
      bestDistance = distance;
      bestRecency = recency;
    }
  }
  return best;
}

/** Build the shapes of an archetype on an (empty) slide. */
export function applyArchetype(slide: Slide, name: string, content: Record<string, unknown>, options: ApplyOptions): { ids: string[]; variant: number } {
  const archetype = ARCHETYPES.get(name);
  if (!archetype) throw new KontorError("unknown_layout", `unknown layout "${name}"; available layouts: ${listSome(ARCHETYPE_NAMES)}`);
  const parsed = archetype.schema.safeParse(content);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i: { path: PropertyKey[]; message: string }) => `content.${i.path.map(String).join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new KontorError("invalid_content", `layout "${name}": ${issues}`, `Expected content: ${JSON.stringify(z.toJSONSchema(archetype.schema, { io: "input" }))}`);
  }
  const data = parsed.data as { kicker?: string; status?: string };
  const deck = slide.deck;
  const recipe = deckRecipe(deck);
  const seed = options.seed ?? deck.seed;
  const fixed = options.variant !== undefined ? options.variant % archetype.variants : archetype.pick?.({ recipe, read: deck.mode === "read", prev: slideRecords(deck)[deck.slides()[slide.index - 2]?.key ?? ""] }, parsed.data);
  const variant = fixed ?? rotate(slide, name, archetype.variants, seed);
  const builder = new Builder(slide, variant, options.warn);
  archetype.build(builder, parsed.data);
  if (data.kicker) options.warn('"kicker" is no longer rendered: a label above the title carries no information. Use "status" for a real status, or deck.setSections for a chapter tracker in a read deck.');
  if (name !== "blank") builder.furniture(data.status);
  if (options.animate && deck.mode === "present") {
    const motion = builder.theme.motion;
    for (const step of builder.motions) {
      const targets = step.targets
        .map((t) => (Array.isArray(t) ? t.map((r) => builder.shapeFor(r)).filter((s) => s !== undefined) : builder.shapeFor(t)))
        .filter((t) => t !== undefined && (!Array.isArray(t) || t.length > 0)) as Parameters<typeof applyPreset>[2];
      if (targets.length === 0) continue;
      applyPreset(slide, step.preset, targets, motion, step.options ?? {});
    }
  }
  if (slide.key) {
    const records = slideRecords(deck);
    records[slide.key] = { layout: name, variant, ...(data.kicker ? { kicker: true } : {}), ...(builder.flags.has("emphasis") ? { emphasis: true } : {}) };
    deck.setMetaJson("kontor.slides", records);
  }
  return { ids: builder.ids, variant };
}

export type { Placed };

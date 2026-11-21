/** Compact JSON description of a deck so an agent can "see" a file before editing it. */
import { round2 } from "@kontor/core";
import { listEffects } from "./anim.js";
import type { Deck } from "./deck.js";
import { readNotes } from "./slides.js";
import { boxOut } from "./shapes.js";
import { readTable } from "./table.js";
import { readTransition } from "./transition.js";
import { titleShape } from "./signature.js";
import { layoutName, slideBackground, viewShapes, type ShapeView } from "./view.js";

export interface InspectOptions {
  /** Limit to these slides (1-based indexes). */
  slides?: number[];
  /** Cut long texts after this many characters (default 400). */
  maxText?: number;
}

function shapeJson(v: ShapeView, maxText: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (v.ref.id) out.id = v.ref.id;
  else out.name = v.ref.name;
  out.shapeId = v.ref.shapeId;
  out.type = v.type;
  if (v.ref.morph) out.morph = true;
  if (v.ref.depth > 0) out.inGroup = true;
  if (v.placeholder) out.placeholder = v.placeholder.type;
  if (v.box) out.box = boxOut(v.box);
  if (v.rotation) out.rotation = round2(v.rotation);
  if (v.geometry && v.geometry !== "rect" && v.type !== "image") out.geometry = v.geometry;
  if (v.text.trim()) {
    out.text = v.text.length > maxText ? v.text.slice(0, maxText) + "…" : v.text;
    const first = v.paragraphs.flatMap((p) => p.runs).find((r) => r.text.trim());
    if (first) out.font = { family: first.family, size: first.size, ...(first.bold ? { bold: true } : {}), ...(first.color ? { color: "#" + first.color } : {}) };
    const bullets = v.paragraphs.filter((p) => p.bullet).length;
    if (bullets) out.bullets = bullets;
  }
  if (v.fill?.type === "solid") out.fill = "#" + v.fill.hex + (v.fill.alpha < 1 ? `@${round2(v.fill.alpha)}` : "");
  else if (v.fill && v.fill.type !== "none" && v.type !== "image") out.fill = v.fill.type;
  if (v.image) out.image = { part: v.image.part, pixels: `${v.image.width}x${v.image.height}` };
  const alt = v.ref.nv.getAttribute("descr");
  if (alt) out.alt = alt;
  if (v.type === "table") out.rows = readTable(v.ref);
  return out;
}

export function inspectDeck(deck: Deck, options: InspectOptions = {}): Record<string, unknown> {
  const theme = deck.theme().tokens;
  const maxText = options.maxText ?? 400;
  const slides = deck.slides().filter((s) => !options.slides || options.slides.includes(s.index));
  return {
    slideSize: deck.slideSize(),
    theme: { name: deck.meta("kontor.theme") ?? null, fonts: theme.fonts, colors: theme.colors },
    mode: deck.mode,
    slideCount: deck.slides().length,
    slides: slides.map((slide) => {
      const views = viewShapes(slide);
      const byId = new Map(views.map((v) => [v.ref.shapeId, v]));
      const out: Record<string, unknown> = { index: slide.index };
      if (slide.key) out.key = slide.key;
      const layout = layoutName(slide);
      if (layout) out.layout = layout;
      const bg = slideBackground(slide);
      if (bg?.type === "solid") out.background = "#" + bg.hex;
      else if (bg && bg.type !== "none") out.background = bg.type;
      const transition = readTransition(slide);
      if (transition) out.transition = transition;
      const effects = listEffects(slide);
      if (effects.length) {
        out.animations = effects.map((e) => ({
          target: byId.get(e.shapeId)?.ref.id ?? `shapeId ${e.shapeId}`,
          ...(e.paragraph !== undefined ? { paragraph: e.paragraph } : {}),
          effect: e.effect,
          class: e.class,
          trigger: e.trigger,
          duration: e.duration,
          ...(e.delay ? { delay: e.delay } : {}),
        }));
      }
      const notes = readNotes(slide);
      if (notes) out.notes = notes.length > maxText ? notes.slice(0, maxText) + "…" : notes;
      out.shapes = views.map((v) => shapeJson(v, maxText));
      return out;
    }),
  };
}

/**
 * The titles of all slides in order - the horizontal logic of the deck. Read on their own they
 * should tell the story; a list of topics here means the slides state no points.
 */
export function inspectTitles(deck: Deck): { index: number; key?: string; layout?: string; section?: string; title: string | null }[] {
  const sections = deck.metaJson<{ title: string; from: string }[]>("kontor.sections") ?? [];
  const height = deck.slideSize().h;
  let current: string | undefined;
  return deck.slides().map((slide) => {
    const start = sections.find((x) => x.from === slide.key);
    if (start) current = start.title;
    const title = titleShape(viewShapes(slide), height)?.text.replace(/\s+/g, " ").trim() ?? null;
    const layout = layoutName(slide);
    return { index: slide.index, ...(slide.key ? { key: slide.key } : {}), ...(layout ? { layout } : {}), ...(current ? { section: current } : {}), title };
  });
}

/**
 * Morph carousel (op `deck.morphCarousel`): a row of cards under one title. On every slide one card
 * is in the active slot (large), its neighbours stand smaller beside it, the rest waits off the
 * slide. Morph moves every card one slot on, so the row turns like a carousel.
 *
 * Like the story engine this is a pure expansion into primitive ops; colours and fonts come from the theme.
 */
import { KontorError, bestOn, measureText, type Theme } from "@kontor/core";
import { z } from "zod";
import { ImageSrc } from "./schema.js";
import type { MorphOp } from "./story.js";

const CardId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "lowercase letters, digits and hyphens");

export const MorphCarouselSchema = z.strictObject({
  title: z.string().min(1).max(90).describe("Title of the sequence, the same on every slide; state the point as a sentence"),
  cards: z
    .array(
      z.strictObject({
        id: CardId.describe("Stable id of the card; it carries the Morph pairing across slides"),
        label: z.string().min(1).max(36).describe("Name of the card, shown under the row while the card is active (and on the card when it has no picture)"),
        text: z.string().min(1).max(160).describe("One or two sentences, shown while the card is active"),
        image: ImageSrc.optional().describe("File path, data URI or { provider, id }. Without a picture the card is a coloured field with its label"),
        alt: z.string().max(200).optional(),
        notes: z.string().max(1200).optional().describe("Speaker notes of the slide on which this card is active"),
      }),
    )
    .min(3)
    .max(8)
    .describe("3 to 8 cards; one slide per card"),
  duration: z.number().int().min(300).max(4000).default(1200).describe("Morph duration in ms"),
  credits: z.boolean().default(true).describe("Append a picture credits slide when provider pictures are used"),
  keyPrefix: z.string().regex(/^[a-z0-9-]{1,12}$/).default("car").describe("Prefix of the slide keys (car-01, car-02, ...)"),
});

export type MorphCarousel = z.infer<typeof MorphCarouselSchema>;
export type MorphCarouselInput = z.input<typeof MorphCarouselSchema>;

const EMU_PER_PT = 12700;

/** Largest of `sizes` at which `text` fits `w` x `h` in at most `maxLines` lines without breaking a word. */
function fitSize(text: string, family: string, bold: boolean, w: number, h: number, sizes: readonly number[], maxLines: number, lineHeight: number): number {
  const words = text.split(/\s+/).filter(Boolean);
  for (const size of sizes) {
    const m = measureText(text, { family, bold }, size, Math.round(w * 0.96 * EMU_PER_PT), { bold, lineHeight });
    const whole = words.every((word) => measureText(word, { family, bold }, size, Math.round(10000 * EMU_PER_PT), { bold }).widthEmu <= w * 0.96 * EMU_PER_PT);
    if (whole && m.lineCount <= maxLines && (m.heightEmu / EMU_PER_PT) * 1.08 <= h) return size;
  }
  return sizes[sizes.length - 1]!;
}

interface Box { x: number; y: number; w: number; h: number }

// Geometry on a 960 x 540 slide; other sizes scale with the width.
const X = 56;
const W = 848;
const TITLE_Y = 40;
const TOP = 128;
/** Slots relative to the active card: -1 (previous), 0 (active), +1, +2. */
const SLOT: Record<number, Box> = {
  [-1]: { x: 56, y: 161, w: 150, h: 180 },
  0: { x: 222, y: 122, w: 290, h: 258 },
  1: { x: 528, y: 146, w: 200, h: 210 },
  2: { x: 744, y: 171, w: 160, h: 160 },
};
// Every slot has its own size: the row reads as depth, not as a grid of equal cards.
const PARK_LEFT: Box = { x: -170, y: 188, w: 110, h: 130 },
  PARK_RIGHT: Box = { x: 1000, y: 198, w: 94, h: 110 };
const BLOCK_Y = 394;

export function morphCarouselOps(spec: MorphCarousel, theme: Theme, slideSize: { w: number; h: number } = { w: 960, h: 540 }): MorphOp[] {
  const seen = new Set<string>();
  for (const p of spec.cards) {
    if (seen.has(p.id)) throw new KontorError("duplicate_item", `card id "${p.id}" is used twice`, "Give every card its own id.");
    seen.add(p.id);
  }
  const k = slideSize.w / 960;
  const n = (v: number) => Math.round(v * k * 100) / 100;
  const geo = (b: Box) => ({ x: n(b.x), y: n(b.y), w: n(b.w), h: n(b.h) });
  const c = theme.colors;
  const inkOn = (fill: string) => bestOn(fill, [c.text, c.bg, "#FFFFFF", "#000000"]);
  const heading = theme.fonts.heading;
  const body = theme.fonts.body;
  const titleBold = theme.type.title.bold ?? false;
  const labelBold = theme.type.heading.bold ?? true;
  const titleSize = fitSize(spec.title, heading, titleBold, W, TOP - TITLE_Y - 8, [32, 28, 24, 20], 2, 1.05);

  const ops: MorphOp[] = [];
  let credits = false;
  spec.cards.forEach((active, i) => {
    const key = `${spec.keyPrefix}-${String(i + 1).padStart(2, "0")}`;
    const on = { slide: key };
    ops.push({ op: "slide.add", key, layout: "blank", content: {}, background: c.bg, ...(active.notes ? { notes: active.notes } : {}) });
    ops.push({
      op: "shape.addText", ...on, id: "car-title", morphKey: "car-title", placeholder: "title", text: spec.title,
      x: n(X), y: n(TITLE_Y), w: n(W), h: n(TOP - TITLE_Y - 8), size: Math.round(titleSize * k * 10) / 10, font: heading, color: c.text, align: "left", bold: titleBold,
      lineHeight: 1.05, inset: 0, autofit: "none", valign: "top",
    });
    spec.cards.forEach((p, j) => {
      const rel = j - i;
      // On the slide: slots -1..2. Parked: the card the neighbouring slide shows. Everything further away is left out.
      const box = SLOT[rel] ?? (rel === 3 ? PARK_RIGHT : rel === -2 ? PARK_LEFT : undefined);
      if (!box) return;
      const isActive = rel === 0;
      const id = `car-${p.id}`;
      if (p.image !== undefined) {
        if (typeof p.image === "object" && "provider" in p.image) throw new KontorError("no_image_provider", `card "${p.id}": a provider picture needs executeAsync`, "Run the batch through executeAsync (CLI, MCP and HTTP do), or pass a file path or data URI.");
        const src = typeof p.image === "string" ? p.image : p.image.src;
        const extra = typeof p.image === "string" ? {} : { ...(p.image.credit ? { credit: p.image.credit } : {}), ...(p.image.focus ? { focus: p.image.focus } : {}) };
        if (typeof p.image !== "string" && p.image.credit) credits = true;
        ops.push({ op: "shape.addImage", ...on, id, morphKey: id, src, alt: p.alt ?? p.label, ...geo(box), fit: "cover", geometry: "roundRect", radius: n(14), ...extra, ...(isActive ? {} : { opacity: 0.5 }) });
      } else {
        const fill = isActive ? c.accent1 : c.surface;
        ops.push({ op: "shape.addShape", ...on, id, morphKey: id, geometry: "roundRect", radius: n(14), ...geo(box), fill, line: "none" });
        if (rel >= -1 && rel <= 1) {
          const inner = { x: box.x + 14, y: box.y + 12, w: box.w - 28, h: box.h - 24 };
          const size = fitSize(p.label, heading, labelBold, inner.w, inner.h, isActive ? [26, 22, 20, 18] : [16, 14], 5, 1.1);
          ops.push({
            op: "shape.addText", ...on, id: `${id}-label`, morphKey: `${id}-label`, text: p.label, ...geo(inner), size: Math.round(size * k * 10) / 10, font: heading, color: inkOn(fill),
            align: "left", bold: labelBold, lineHeight: 1.1, inset: 0, autofit: "none", valign: "bottom",
          });
        }
      }
    });
    // Under the row: what the active card says. A picture card needs its name here, a colour card already carries it.
    let y = BLOCK_Y;
    if (active.image !== undefined) {
      const size = fitSize(active.label, heading, labelBold, W, 36, [26, 22, 20, 18], 1, 1.1);
      ops.push({
        op: "shape.addText", ...on, id: `${key}.label`, text: active.label, x: n(X), y: n(y), w: n(W), h: n(36), size: Math.round(size * k * 10) / 10, font: heading, color: c.text,
        align: "left", bold: labelBold, lineHeight: 1.1, inset: 0, autofit: "none", valign: "top",
      });
      y += 42;
    }
    const textH = 508 - y;
    const size = fitSize(active.text, body, false, 700, textH, [20, 18, 16], 4, 1.25);
    ops.push({
      op: "shape.addText", ...on, id: `${key}.text`, text: active.text, x: n(X), y: n(y), w: n(700), h: n(textH), size: Math.round(size * k * 10) / 10,
      font: body, color: c.text, align: "left", bold: false, lineHeight: 1.25, inset: 0, autofit: "none", valign: "top",
    });
    if (i > 0) ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: spec.duration });
  });
  if (spec.credits && credits) ops.push({ op: "deck.addCredits" });
  return ops;
}

/**
 * Morph gallery (op `deck.morphGallery`): a camera move through 3 to 6 pictures. The first slide
 * shows all pictures as a quiet grid under the title. Then one slide per picture: Morph grows the
 * picture to the full slide (optionally closer, with zoom and focus), the others wait beside the
 * slide and come in from the side on the next step. The last slide returns to the grid.
 *
 * Like the story engine this is a pure expansion into primitive ops; colours and fonts come from the theme.
 */
import { KontorError, measureText, type Theme } from "@kontor/core";
import { z } from "zod";
import { ImageSrc } from "./schema.js";
import type { MorphOp } from "./story.js";

const PictureId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "lowercase letters, digits and hyphens");

export const MorphGallerySchema = z.strictObject({
  title: z.string().min(1).max(90).describe("Title of the overview (first and last slide); state the point as a sentence"),
  pictures: z
    .array(
      z.strictObject({
        id: PictureId.describe("Stable id of the picture; it carries the Morph pairing across slides"),
        image: ImageSrc.describe("File path, data URI or { provider, id }"),
        alt: z.string().min(1).max(200).describe("What the picture shows (alt text)"),
        caption: z.string().min(1).max(120).describe("One sentence; it is the title of the slide on which the picture fills the frame"),
        focus: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional().describe("Focal point kept when cropping (0..1)"),
        zoom: z.number().min(1).max(4).optional().describe("1 = the whole picture fills the slide; 2 = twice as close around focus"),
        notes: z.string().max(1200).optional().describe("Speaker notes of the slide of this picture"),
      }),
    )
    .min(3)
    .max(6)
    .describe("3 to 6 pictures; one slide per picture plus the overview at both ends"),
  duration: z.number().int().min(300).max(4000).default(1400).describe("Morph duration in ms"),
  credits: z.boolean().default(true).describe("Append a picture credits slide when provider pictures are used"),
  keyPrefix: z.string().regex(/^[a-z0-9-]{1,12}$/).default("gal").describe("Prefix of the slide keys (gal-01, gal-02, ...)"),
});

export type MorphGallery = z.infer<typeof MorphGallerySchema>;
export type MorphGalleryInput = z.input<typeof MorphGallerySchema>;

interface Box { x: number; y: number; w: number; h: number }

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

// Geometry on a 960 x 540 slide; other sizes scale with the width.
const SLIDE_W = 960;
const SLIDE_H = 540;
const X = 56;
const W = 848;
const TITLE_Y = 40;
const GRID_TOP = 150;
const GRID_BOTTOM = 500;
const GAP = 12;
const SHADE_H = 132;
const PARK_GAP = 40;

/** The overview: one row for up to four pictures, two rows above that; all tiles are the same size, a shorter row is centred. */
function grid(count: number): Box[] {
  const rows = count <= 4 ? [count] : [Math.ceil(count / 2), count - Math.ceil(count / 2)];
  const h = (GRID_BOTTOM - GRID_TOP - (rows.length - 1) * GAP) / rows.length;
  const widest = Math.max(...rows);
  const w = (W - (widest - 1) * GAP) / widest; // one tile size for all rows
  const out: Box[] = [];
  rows.forEach((n, r) => {
    const x0 = X + (W - (n * w + (n - 1) * GAP)) / 2; // shorter rows are centred
    for (let i = 0; i < n; i++) out.push({ x: x0 + i * (w + GAP), y: GRID_TOP + r * (h + GAP), w, h });
  });
  return out;
}

export function morphGalleryOps(spec: MorphGallery, theme: Theme, slideSize: { w: number; h: number } = { w: 960, h: 540 }): MorphOp[] {
  const seen = new Set<string>();
  for (const p of spec.pictures) {
    if (seen.has(p.id)) throw new KontorError("duplicate_item", `picture id "${p.id}" is used twice`, "Give every picture its own id.");
    seen.add(p.id);
    if (typeof p.image === "object" && "provider" in p.image) throw new KontorError("no_image_provider", `picture "${p.id}": a provider picture needs executeAsync`, "Run the batch through executeAsync (CLI, MCP and HTTP do), or pass a file path or data URI.");
  }
  const k = slideSize.w / SLIDE_W;
  const n = (v: number) => Math.round(v * k * 100) / 100;
  const geo = (b: Box) => ({ x: n(b.x), y: n(b.y), w: n(b.w), h: n(b.h) });
  const c = theme.colors;
  const heading = theme.fonts.heading;
  const titleBold = theme.type.title.bold ?? false;
  const stage = theme.dark ? c.bg : c.text; // the dark ground behind the full pictures

  const count = spec.pictures.length;
  const tiles = grid(count);
  const FULL: Box = { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H };
  const park = (tile: Box, side: "left" | "right"): Box => ({ ...tile, x: side === "left" ? -tile.w - PARK_GAP : SLIDE_W + PARK_GAP, y: (SLIDE_H - tile.h) / 2 });
  const SHADE: Box = { x: 0, y: SLIDE_H - SHADE_H, w: SLIDE_W, h: SHADE_H };
  const SHADE_PARKED: Box = { ...SHADE, y: SLIDE_H + 20 };
  const titleBox: Box = { x: X, y: TITLE_Y, w: W, h: GRID_TOP - TITLE_Y - 14 };
  const captionBox: Box = { x: X, y: SLIDE_H - SHADE_H + 22, w: W, h: SHADE_H - 44 };
  const titleSize = fitSize(spec.title, heading, titleBold, titleBox.w, titleBox.h, [44, 40, 36, 32, 28, 24], 2, 1.05);

  // One state per slide: `active` is the index of the picture that fills the slide, null on the overview.
  const states: (number | null)[] = [null, ...spec.pictures.map((_, i) => i), null];
  const visible = (state: number | null | undefined, i: number) => state === null || state === i;

  const ops: MorphOp[] = [];
  let credits = false;
  states.forEach((active, s) => {
    const key = `${spec.keyPrefix}-${String(s + 1).padStart(2, "0")}`;
    const on = { slide: key };
    const picture = active === null ? undefined : spec.pictures[active]!;
    ops.push({ op: "slide.add", key, layout: "blank", content: {}, background: active === null ? c.bg : stage, ...(picture?.notes ? { notes: picture.notes } : {}) });
    spec.pictures.forEach((p, i) => {
      // A picture is on the slide when it is seen here or on a neighbour; otherwise it would only lie beside the slide.
      const here = visible(active, i);
      const near = (s > 0 && visible(states[s - 1], i)) || (s < states.length - 1 && visible(states[s + 1], i));
      if (!here && !near) return;
      const box = active === null ? tiles[i]! : active === i ? FULL : park(tiles[i]!, i < active ? "left" : "right");
      const image = p.image as Exclude<typeof p.image, { provider: string }>;
      const src = typeof image === "string" ? image : image.src;
      const focus = p.focus ?? (typeof image === "string" ? undefined : image.focus);
      if (typeof image !== "string" && image.credit) credits = true;
      ops.push({
        op: "shape.addImage", ...on, id: `gal-${p.id}`, morphKey: `gal-${p.id}`, src, alt: p.alt, ...geo(box), fit: "cover",
        ...(typeof image !== "string" && image.credit ? { credit: image.credit } : {}), ...(focus ? { focus } : {}),
        ...(active === i && p.zoom !== undefined && p.zoom > 1 ? { zoom: p.zoom } : {}),
      });
    });
    ops.push({ op: "shape.addShape", ...on, id: "gal-shade", morphKey: "gal-shade", geometry: "rect", ...geo(active === null ? SHADE_PARKED : SHADE), fill: { color: "#000000", alpha: 0.68 }, line: "none" });
    if (picture) {
      const size = fitSize(picture.caption, heading, titleBold, captionBox.w, captionBox.h, [32, 28, 24, 20], 2, 1.1);
      ops.push({
        op: "shape.addText", ...on, id: "gal-title", morphKey: "gal-title", placeholder: "title", text: picture.caption, ...geo(captionBox),
        size: Math.round(size * k * 10) / 10, font: heading, color: "#FFFFFF", align: "left", bold: titleBold, lineHeight: 1.1, inset: 0, autofit: "none", valign: "middle",
      });
    } else {
      ops.push({
        op: "shape.addText", ...on, id: "gal-title", morphKey: "gal-title", placeholder: "title", text: spec.title, ...geo(titleBox),
        size: Math.round(titleSize * k * 10) / 10, font: heading, color: c.text, align: "left", bold: titleBold, lineHeight: 1.05, inset: 0, autofit: "none", valign: "top",
      });
    }
    if (s > 0) ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: spec.duration });
  });
  if (spec.credits && credits) ops.push({ op: "deck.addCredits" });
  return ops;
}

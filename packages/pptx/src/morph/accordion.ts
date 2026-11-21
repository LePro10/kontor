/**
 * Morph accordion (op `deck.morphAccordion`): a stack of bars under one title. On every slide one
 * bar is open (tall, in the accent colour, with its text and picture), the others are closed.
 * Morph moves and resizes the bars between the slides, so the stack opens and closes like an accordion.
 *
 * Like the story engine this is a pure expansion into primitive ops; colours and fonts come from the theme.
 */
import { KontorError, bestOn, measureText, type Theme } from "@kontor/core";
import { z } from "zod";
import { ImageSrc } from "./schema.js";
import type { MorphOp } from "./story.js";

const PanelId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "lowercase letters, digits and hyphens");

export const MorphAccordionSchema = z.strictObject({
  title: z.string().min(1).max(90).describe("Title of the sequence, the same on every slide; state the point as a sentence"),
  panels: z
    .array(
      z.strictObject({
        id: PanelId.describe("Stable id of the panel; it carries the Morph pairing across slides"),
        label: z.string().min(1).max(36).describe("Name of the panel, shown on the closed bar and as heading of the open panel"),
        text: z.string().min(1).max(160).describe("One or two sentences, shown while the panel is open"),
        image: ImageSrc.optional().describe("File path, data URI or { provider, id }. Shown as a strip on the closed bar and in full height when open"),
        alt: z.string().max(200).optional(),
        notes: z.string().max(1200).optional().describe("Speaker notes of the slide on which this panel is open"),
      }),
    )
    .min(3)
    .max(5)
    .describe("3 to 5 panels; one slide per panel"),
  duration: z.number().int().min(300).max(4000).default(1200).describe("Morph duration in ms"),
  credits: z.boolean().default(true).describe("Append a picture credits slide when provider pictures are used"),
  keyPrefix: z.string().regex(/^[a-z0-9-]{1,12}$/).default("acc").describe("Prefix of the slide keys (acc-01, acc-02, ...)"),
});

export type MorphAccordion = z.infer<typeof MorphAccordionSchema>;
export type MorphAccordionInput = z.input<typeof MorphAccordionSchema>;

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
const X = 56;
const W = 848;
const TITLE_Y = 40;
const TOP = 128;
const BOTTOM = 500;
const GAP = 8;
const BAR = 48;
const PAD = 24;
const IMG_W = 280;

export function morphAccordionOps(spec: MorphAccordion, theme: Theme, slideSize: { w: number; h: number } = { w: 960, h: 540 }): MorphOp[] {
  const seen = new Set<string>();
  for (const p of spec.panels) {
    if (seen.has(p.id)) throw new KontorError("duplicate_item", `panel id "${p.id}" is used twice`, "Give every panel its own id.");
    seen.add(p.id);
  }
  const k = slideSize.w / 960;
  const n = (v: number) => Math.round(v * k * 100) / 100;
  const c = theme.colors;
  const inkOn = (fill: string) => bestOn(fill, [c.text, c.bg, "#FFFFFF", "#000000"]);
  const heading = theme.fonts.heading;
  const body = theme.fonts.body;
  const titleBold = theme.type.title.bold ?? false;
  const labelBold = theme.type.heading.bold ?? true;

  const count = spec.panels.length;
  const openH = BOTTOM - TOP - (count - 1) * (BAR + GAP);
  const withImages = spec.panels.some((p) => p.image !== undefined);
  const textW = withImages ? W - IMG_W - 2 * PAD - 24 : 640;
  const titleSize = fitSize(spec.title, heading, titleBold, W, TOP - TITLE_Y - 8, [32, 28, 24, 20], 2, 1.05);
  const openInk = inkOn(c.accent1);
  const closedInk = inkOn(c.surface);
  const LABEL_H = 38;
  const bodyTop = 18 + LABEL_H + 4;
  const bodyH = openH - bodyTop - 14;

  const ops: MorphOp[] = [];
  let credits = false;
  spec.panels.forEach((open, i) => {
    const key = `${spec.keyPrefix}-${String(i + 1).padStart(2, "0")}`;
    const on = { slide: key };
    ops.push({ op: "slide.add", key, layout: "blank", content: {}, background: c.bg, ...(open.notes ? { notes: open.notes } : {}) });
    ops.push({
      op: "shape.addText", ...on, id: "acc-title", morphKey: "acc-title", placeholder: "title", text: spec.title,
      x: n(X), y: n(TITLE_Y), w: n(W), h: n(TOP - TITLE_Y - 8), size: Math.round(titleSize * k * 10) / 10, font: heading, color: c.text, align: "left", bold: titleBold,
      lineHeight: 1.05, inset: 0, autofit: "none", valign: "top",
    });
    let y = TOP;
    for (const p of spec.panels) {
      const isOpen = p === open;
      const h = isOpen ? openH : BAR;
      const fill = isOpen ? c.accent1 : c.surface;
      ops.push({ op: "shape.addShape", ...on, id: `acc-${p.id}`, morphKey: `acc-${p.id}`, geometry: "rect", x: n(X), y: n(y), w: n(W), h: n(h), fill, line: "none" });
      if (p.image !== undefined) {
        if (typeof p.image === "object" && "provider" in p.image) throw new KontorError("no_image_provider", `panel "${p.id}": a provider picture needs executeAsync`, "Run the batch through executeAsync (CLI, MCP and HTTP do), or pass a file path or data URI.");
        const src = typeof p.image === "string" ? p.image : p.image.src;
        const extra = typeof p.image === "string" ? {} : { ...(p.image.credit ? { credit: p.image.credit } : {}), ...(p.image.focus ? { focus: p.image.focus } : {}) };
        if (typeof p.image !== "string" && p.image.credit) credits = true;
        ops.push({ op: "shape.addImage", ...on, id: `acc-${p.id}-img`, morphKey: `acc-${p.id}-img`, src, alt: p.alt ?? p.label, x: n(X + W - IMG_W), y: n(y), w: n(IMG_W), h: n(h), fit: "cover", ...extra });
      }
      const labelSize = isOpen ? fitSize(p.label, heading, labelBold, textW, LABEL_H, [26, 22, 20, 18], 1, 1.1) : fitSize(p.label, heading, labelBold, textW, BAR, [18, 16, 14], 1, 1.1);
      ops.push({
        op: "shape.addText", ...on, id: `acc-${p.id}-label`, morphKey: `acc-${p.id}-label`, text: p.label,
        x: n(X + PAD), y: n(isOpen ? y + 18 : y), w: n(textW), h: n(isOpen ? LABEL_H : BAR), size: Math.round(labelSize * k * 10) / 10, font: heading, color: isOpen ? openInk : closedInk,
        align: "left", bold: labelBold, lineHeight: 1.1, inset: 0, autofit: "none", valign: isOpen ? "top" : "middle",
      });
      if (isOpen) {
        const size = fitSize(p.text, body, false, textW, bodyH, [20, 18, 16, 14], 6, 1.25);
        ops.push({
          op: "shape.addText", ...on, id: `${key}.text`, text: p.text, x: n(X + PAD), y: n(y + bodyTop), w: n(textW), h: n(bodyH), size: Math.round(size * k * 10) / 10,
          font: body, color: openInk, align: "left", bold: false, lineHeight: 1.25, inset: 0, autofit: "none", valign: "top",
        });
      }
      y += h + GAP;
    }
    if (i > 0) ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: spec.duration });
  });
  if (spec.credits && credits) ops.push({ op: "deck.addCredits" });
  return ops;
}

/**
 * Morph timeline (op `deck.morphTimeline`): one track with a dot per station. The first and the last
 * slide show the whole track; in between there is one slide per station, on which the track sits at
 * the top, the active station takes a wide slot and its marker grows into a large figure with the
 * station's heading and text. Morph moves the dots and markers, so the view travels along the track.
 *
 * Like the story engine this is a pure expansion into primitive ops; colours and fonts come from the theme.
 * All Morph shapes stay on the slide on every slide, so nothing has to be parked.
 */
import { KontorError, measureText, type Theme } from "@kontor/core";
import { z } from "zod";
import type { MorphOp } from "./story.js";

const StationId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "lowercase letters, digits and hyphens");

export const MorphTimelineSchema = z.strictObject({
  title: z.string().min(1).max(90).describe("Title of the overview slides; state the point as a sentence"),
  stations: z
    .array(
      z.strictObject({
        id: StationId.describe("Stable id of the station; it carries the Morph pairing across slides"),
        when: z.string().min(1).max(16).describe('Marker on the track: a year, a step, a figure, e.g. "1960", "Q3", "Step 2"'),
        label: z.string().min(1).max(40).describe("Heading of the station; the title of its slide"),
        text: z.string().min(1).max(180).describe("One or two sentences, shown on the slide of the station"),
        notes: z.string().max(1200).optional().describe("Speaker notes of the slide of this station"),
      }),
    )
    .min(3)
    .max(8)
    .describe("3 to 8 stations in order; one slide per station plus an overview at the start and at the end"),
  duration: z.number().int().min(300).max(4000).default(1300).describe("Morph duration in ms"),
  keyPrefix: z.string().regex(/^[a-z0-9-]{1,12}$/).default("tl").describe("Prefix of the slide keys (tl-01, tl-02, ...)"),
});

export type MorphTimeline = z.infer<typeof MorphTimelineSchema>;
export type MorphTimelineInput = z.input<typeof MorphTimelineSchema>;

const EMU_PER_PT = 12700;

function fits(text: string, family: string, bold: boolean, size: number, w: number, h: number, maxLines: number, lineHeight: number): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  const m = measureText(text, { family, bold }, size, Math.round(w * 0.96 * EMU_PER_PT), { bold, lineHeight });
  const whole = words.every((word) => measureText(word, { family, bold }, size, Math.round(10000 * EMU_PER_PT), { bold }).widthEmu <= w * 0.96 * EMU_PER_PT);
  return whole && m.lineCount <= maxLines && (m.heightEmu / EMU_PER_PT) * 1.08 <= h;
}

/** Largest of `sizes` at which `text` fits; the smallest one when none fits. */
function fitSize(text: string, family: string, bold: boolean, w: number, h: number, sizes: readonly number[], maxLines: number, lineHeight: number): number {
  for (const size of sizes) if (fits(text, family, bold, size, w, h, maxLines, lineHeight)) return size;
  return sizes[sizes.length - 1]!;
}

/** `text`, shortened word by word (then letter by letter) with an ellipsis until it fits at `size`. */
function shorten(text: string, family: string, bold: boolean, size: number, w: number, h: number, maxLines: number, lineHeight: number): string {
  if (fits(text, family, bold, size, w, h, maxLines, lineHeight)) return text;
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = words.length - 1; i >= 1; i--) {
    const cut = `${words.slice(0, i).join(" ")}…`;
    if (fits(cut, family, bold, size, w, h, maxLines, lineHeight)) return cut;
  }
  let word = words[0] ?? text;
  while (word.length > 1) {
    word = word.slice(0, -1);
    if (fits(`${word}…`, family, bold, size, w, h, maxLines, lineHeight)) return `${word}…`;
  }
  return "…";
}

// Geometry on a 960 x 540 slide; other sizes scale with the width.
const X = 56;
const W = 848;
const OVERVIEW_Y = 310; // track on the overview slides
const DETAIL_Y = 104; // track on the station slides
const ACTIVE_W = 240; // slot of the active station on its slide

export function morphTimelineOps(spec: MorphTimeline, theme: Theme, slideSize: { w: number; h: number } = { w: 960, h: 540 }): MorphOp[] {
  const seen = new Set<string>();
  for (const s of spec.stations) {
    if (seen.has(s.id)) throw new KontorError("duplicate_item", `station id "${s.id}" is used twice`, "Give every station its own id.");
    seen.add(s.id);
  }
  const k = slideSize.w / 960;
  const n = (v: number) => Math.round(v * k * 100) / 100;
  const pt = (v: number) => Math.round(v * k * 10) / 10;
  const c = theme.colors;
  const heading = theme.fonts.heading;
  const body = theme.fonts.body;
  const titleBold = theme.type.title.bold ?? false;
  const figureBold = theme.type.display.bold ?? titleBold;
  const count = spec.stations.length;

  // One size per role for the whole sequence, so the deck stays within its type scale.
  const common = (texts: readonly string[], family: string, bold: boolean, w: number, h: number, sizes: readonly number[], lines: (size: number) => number, lineHeight: number): number =>
    sizes.find((size) => texts.every((t) => fits(t, family, bold, size, w, h, lines(size), lineHeight))) ?? sizes[sizes.length - 1]!;
  const overviewSlot = W / count;
  const whens = spec.stations.map((s) => s.when);
  const labels = spec.stations.map((s) => s.label);
  const markerSize = common(whens, heading, true, overviewSlot - 8, 36, [20, 16, 14], (size) => (size === 14 ? 2 : 1), 1.1);
  const figureSize = common(whens, heading, figureBold, W, 80, [72, 64, 56], () => 1, 1);
  const headingSize = common(labels, heading, titleBold, W, 88, [40, 36, 32], () => 2, 1.08);
  const textSize = common(spec.stations.map((s) => s.text), body, false, 640, 120, [24, 22, 20], () => 4, 1.3);
  const labelSize = common(labels, body, false, overviewSlot - 12, 96, [20, 16, 14], () => 4, 1.2);
  // The overview carries the headings only when the slide stays light; the station slides show them anyway.
  const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
  const overviewWords = words(spec.title) + whens.reduce((sum, t) => sum + words(t), 0) + labels.reduce((sum, t) => sum + words(t), 0);
  const overviewLabels = overviewWords <= 56;

  const states: (number | null)[] = [null, ...spec.stations.map((_, i) => i), null];
  const ops: MorphOp[] = [];
  states.forEach((active, si) => {
    const key = `${spec.keyPrefix}-${String(si + 1).padStart(2, "0")}`;
    const on = { slide: key };
    const station = active === null ? undefined : spec.stations[active]!;
    ops.push({ op: "slide.add", key, layout: "blank", content: {}, background: c.bg, ...(station?.notes ? { notes: station.notes } : {}) });

    const trackY = active === null ? OVERVIEW_Y : DETAIL_Y;
    ops.push({ op: "shape.addShape", ...on, id: "tl-track", morphKey: "tl-track", geometry: "rect", x: n(X), y: n(trackY - 1), w: n(W), h: n(2), fill: c.muted, line: "none" });

    // Slots: equal on the overview; on a station slide the active station takes a wide slot.
    const widths = spec.stations.map((_, j) => (active === null ? W / count : j === active ? ACTIVE_W : (W - ACTIVE_W) / (count - 1)));
    const centres: number[] = [];
    let x = X;
    for (const w of widths) {
      centres.push(x + w / 2);
      x += w;
    }

    spec.stations.forEach((s, j) => {
      const d = active === null ? 18 : j === active ? 30 : 12;
      const fill = active === null || j === active ? c.accent1 : c.muted;
      ops.push({ op: "shape.addShape", ...on, id: `tl-${s.id}-dot`, morphKey: `tl-${s.id}-dot`, geometry: "ellipse", x: n(centres[j]! - d / 2), y: n(trackY - d / 2), w: n(d), h: n(d), fill, line: "none" });
    });

    spec.stations.forEach((s, j) => {
      const id = `tl-${s.id}-when`;
      const slot = widths[j]! - 8;
      if (active !== null && j === active) {
        // The marker of the active station becomes the large figure of the slide.
        const size = figureSize;
        ops.push({ op: "shape.addText", ...on, id, morphKey: id, text: s.when, x: n(X), y: n(162), w: n(W), h: n(80), size: pt(size), font: heading, color: c.accent1, align: "left", bold: figureBold, lineHeight: 1, inset: 0, autofit: "none", valign: "top" });
        return;
      }
      const overview = active === null;
      const h = 36;
      const size = overview ? markerSize : 14;
      const lines = size === 14 ? 2 : 1;
      const text = shorten(s.when, heading, overview, size, slot, h, lines, 1.1);
      ops.push({
        op: "shape.addText", ...on, id, morphKey: id, text, x: n(centres[j]! - slot / 2), y: n(trackY - (overview ? 18 : 12) - h), w: n(slot), h: n(h), size: pt(size),
        font: heading, color: overview ? c.text : c.muted, align: "center", bold: overview, lineHeight: 1.1, inset: 0, autofit: "none", valign: "bottom",
      });
    });

    if (station) {
      const size = headingSize;
      ops.push({ op: "shape.addText", ...on, id: "tl-title", morphKey: "tl-title", placeholder: "title", text: station.label, x: n(X), y: n(254), w: n(W), h: n(88), size: pt(size), font: heading, color: c.text, align: "left", bold: titleBold, lineHeight: 1.08, inset: 0, autofit: "none", valign: "top" });
      const textW = 640;
      ops.push({ op: "shape.addText", ...on, id: `${key}.text`, text: station.text, x: n(X), y: n(358), w: n(textW), h: n(120), size: pt(textSize), font: body, color: c.text, align: "left", bold: false, lineHeight: 1.3, inset: 0, autofit: "none", valign: "top" });
    } else {
      const size = fitSize(spec.title, heading, titleBold, W, 120, [40, 32, 28], 2, 1.05);
      ops.push({ op: "shape.addText", ...on, id: "tl-title", morphKey: "tl-title", placeholder: "title", text: spec.title, x: n(X), y: n(56), w: n(W), h: n(120), size: pt(size), font: heading, color: c.text, align: "left", bold: titleBold, lineHeight: 1.05, inset: 0, autofit: "none", valign: "top" });
      if (overviewLabels) spec.stations.forEach((s, j) => {
        const slot = widths[j]! - 12;
        const text = shorten(s.label, body, false, labelSize, slot, 96, 4, 1.2);
        ops.push({ op: "shape.addText", ...on, id: `${key}.label-${s.id}`, text, x: n(centres[j]! - slot / 2), y: n(OVERVIEW_Y + 22), w: n(slot), h: n(96), size: pt(labelSize), font: body, color: c.text, align: "center", bold: false, lineHeight: 1.2, inset: 0, autofit: "none", valign: "top" });
      });
    }
    if (si > 0) ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: spec.duration });
  });
  return ops;
}

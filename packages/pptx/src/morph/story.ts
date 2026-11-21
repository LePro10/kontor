/**
 * The Morph story engine: turns a topic-agnostic story (items + scenes) into primitive ops.
 *
 * Model: one slide = one state. A small set of named shapes (the band, one shape per item, one bar
 * per item, a focus frame, the title) lives through the whole deck; every slide states the full
 * position of each of them, always in the same order. A shape that is not visible on a slide but
 * visible on a neighbour is parked just off the slide, so Morph flies it in or out.
 * Colours and fonts come from the deck theme; nothing here writes XML.
 */
import { KontorError, bestOn, contrastRatio, measureText, mix, relativeLuminance, type Theme } from "@kontor/core";
import type { MorphItem, MorphScene, MorphStory } from "./schema.js";

export type MorphOp = Record<string, unknown> & { op: string };
interface Box { x: number; y: number; w: number; h: number; rotation?: number }
type Look = MorphStory["look"];

const EMU_PER_PT = 12700;
const W = 960;
const H = 540;
const M = 56;
const LINE_Y = 318;

// ── palette ─────────────────────────────────────────────────────────────────

interface Palette {
  stage: string;
  ink: string;
  muted: string;
  accent: string;
  /** A quiet field on the stage (the theme's surface tone, when it differs from the stage). */
  field: string;
  /** One colour per item. */
  item: string[];
  heading: string;
  body: string;
  heavy: boolean;
}

const hex = (c: string) => (c.startsWith("#") ? c : `#${c}`).toUpperCase();
const blend = (a: string, b: string, t: number) => hex(mix(a, b, t));
const onFill = (fill: string) => bestOn(fill, ["#FFFFFF", "#0A0A0C"]);

function paletteFor(theme: Theme, story: MorphStory): Palette {
  const c = theme.colors;
  let stage = hex(c.bg);
  let ink = hex(c.text);
  if (story.look === "cinematic") {
    const dark = relativeLuminance(c.bg) < relativeLuminance(c.text) ? c.bg : c.text;
    const light = dark === c.bg ? c.text : c.bg;
    stage = blend(dark, "#000000", 0.45);
    ink = blend(light, "#FFFFFF", 0.3);
  }
  let muted = hex(c.muted);
  if (story.look === "cinematic" || contrastRatio(muted, stage) < 4.6) muted = blend(ink, stage, 0.3);
  // Accents that are visible on the stage, most colourful first as the theme orders them.
  const base = [c.accent1, c.accent2, c.accent3].map(hex).filter((a, i, all) => all.indexOf(a) === i && contrastRatio(a, stage) >= 1.5);
  if (base.length === 0) base.push(blend(ink, stage, 0.35));
  // One hue per deck: the items take steps of a ramp around the first accent (towards the ink and towards the stage).
  const a0 = base[0]!;
  const ramp = [a0, blend(a0, ink, 0.34), blend(a0, stage, 0.36), blend(a0, ink, 0.6), blend(a0, stage, 0.56), blend(a0, ink, 0.16)];
  const item = story.items.map((it, i) => (it.color ? hex(it.color) : ramp[i % ramp.length]!));
  const surface = hex(c.surface);
  const field = story.look !== "cinematic" && contrastRatio(surface, stage) >= 1.04 && contrastRatio(surface, stage) <= 1.6 ? surface : blend(stage, ink, 0.07);
  return { stage, ink, muted, accent: base[0]!, field, item, heading: theme.fonts.heading, body: theme.fonts.body, heavy: story.look !== "minimal" };
}

// ── text fitting ────────────────────────────────────────────────────────────

interface Fit { size: number; h: number; lines: number; ok: boolean }

/** Largest size (max..min) at which `text` fits `w` in at most `maxLines` lines; the height has some slack. */
function fit(text: string, family: string, bold: boolean, w: number, sizes: readonly number[], maxLines: number, lineHeight = 1.05): Fit {
  let last: Fit = { size: sizes[0]!, h: sizes[0]! * 1.4, lines: 1, ok: false };
  const words = text.split(/\s+/).filter(Boolean);
  for (const size of sizes) {
    const m = measureText(text, { family, bold }, size, Math.round(w * 0.97 * EMU_PER_PT), { bold, lineHeight });
    last = { size, h: Math.ceil((m.heightEmu / EMU_PER_PT) * 1.1 + size * 0.25), lines: m.lineCount, ok: false };
    // No word may be broken in the middle: every word has to fit the line on its own.
    const whole = words.every((word) => measureText(word, { family, bold }, size, Math.round(10000 * EMU_PER_PT), { bold }).widthEmu <= w * 0.97 * EMU_PER_PT);
    if (whole && m.lineCount <= maxLines && m.widthEmu <= w * 0.97 * EMU_PER_PT) return { ...last, ok: true };
  }
  return last;
}

// ── state model ─────────────────────────────────────────────────────────────

interface TextSpec { id: string; text: unknown; box: Box; size: number; font: string; color: string; bold?: boolean; align?: "left" | "center" | "right"; lineHeight?: number; title?: boolean; morph?: boolean; valign?: "top" | "middle" }
interface ItemState { box: Box; dim?: boolean }
interface BarState { box: Box; color: string; hidden?: boolean }
interface State {
  bg: string;
  band: Box & { color: string; alpha?: number };
  items: Map<string, ItemState>;
  bars: Map<string, BarState>;
  focus?: Box & { geometry: string; color: string };
  texts: TextSpec[];
  duration: number;
  notes?: string | undefined;
}

interface Ctx { story: MorphStory; p: Palette; index: Map<string, number>; spot: number; /** One title size for all spotlights of the deck: the largest that every one of them fits. */ spotTitle: number }

const sq = (cx: number, cy: number, d: number): Box => ({ x: cx - d / 2, y: cy - d / 2, w: d, h: d });

function itemOf(ctx: Ctx, id: string, where: string): MorphItem {
  const i = ctx.index.get(id);
  if (i === undefined) throw new KontorError("unknown_item", `${where}: no item with id "${id}"`, `Items: ${ctx.story.items.map((x) => x.id).join(", ")}`);
  return ctx.story.items[i]!;
}

/** The band as a panel on one side. bold: oversized and slightly slanted; minimal: a quiet tinted field; cinematic: a darkened field behind the picture, the stage keeps one tone. */
function panel(look: Look, side: "left" | "right", slant: number): Box {
  if (look === "cinematic") return side === "right" ? { x: 500, y: 0, w: 460, h: H, rotation: 0 } : { x: 0, y: 0, w: 460, h: H, rotation: 0 };
  if (look === "minimal") return side === "right" ? { x: 620, y: 0, w: 340, h: H, rotation: 0 } : { x: 0, y: 0, w: 340, h: H, rotation: 0 };
  return side === "right" ? { x: 548, y: -90, w: 560, h: 720, rotation: slant } : { x: -148, y: -90, w: 560, h: 720, rotation: slant };
}
function panelColor(ctx: Ctx, color: string): string {
  if (ctx.story.look === "cinematic") return blend(ctx.p.stage, color, 0.24);
  // minimal: one neutral field for the whole deck; the object carries the colour, not the ground.
  if (ctx.story.look === "minimal") return ctx.p.field;
  return color;
}
const line = (y = LINE_Y): Box => ({ x: 0, y: y - 1.5, w: W, h: 3, rotation: 0 });
/** cinematic: the floor a row stands on. */
const floorBand = (top: number): Box => ({ x: 0, y: top, w: W, h: H - top, rotation: 0 });

/** The type scale of a story: few sizes, so the deck reads as one system. */
const SCALE = [56, 44, 36, 32, 24, 18, 14] as const;
const from = (max: number, min = 24): number[] => SCALE.filter((s) => s <= max && s >= min);

function titleText(ctx: Ctx, text: string, box: { x: number; y: number; w: number }, max: number, maxLines: number, color = ctx.p.ink): TextSpec & { bottom: number } {
  const f = fit(text, ctx.p.heading, true, box.w, from(max), maxLines);
  return { id: "title", text, box: { ...box, h: f.h }, size: f.size, font: ctx.p.heading, color, bold: true, lineHeight: 1.05, title: true, morph: true, bottom: box.y + f.h };
}
function bodyText(ctx: Ctx, id: string, text: string, box: { x: number; y: number; w: number }, size: number, color: string, extra: Partial<TextSpec> = {}): TextSpec & { bottom: number } {
  const f = fit(text, ctx.p.body, extra.bold ?? false, box.w, [size], 99, 1.2);
  return { id, text, box: { ...box, h: f.h }, size: f.size, font: ctx.p.body, color, lineHeight: 1.2, ...extra, bottom: box.y + f.h };
}

function lineupBoxes(ctx: Ctx, scale: "equal" | "value", cy: number, maxD: number, x0 = M, x1 = W - M): { boxes: Map<string, Box>; slot: number; d: number } {
  const items = ctx.story.items;
  const slot = (x1 - x0) / items.length;
  const d = Math.max(28, Math.min(maxD, slot - 28));
  const top = Math.max(0, ...items.map((it) => Math.max(it.value ?? 0, 0)));
  const boxes = new Map<string, Box>();
  items.forEach((it, i) => {
    const own = scale === "value" && top > 0 ? Math.max(26, d * Math.sqrt(Math.max(it.value ?? 0, 0) / top)) : d;
    boxes.set(it.id, sq(x0 + slot * (i + 0.5), cy, own));
  });
  return { boxes, slot, d };
}

// ── scenes ──────────────────────────────────────────────────────────────────

function emptyState(ctx: Ctx, scene: MorphScene, band: State["band"], bg = ctx.p.stage): State {
  return { bg, band, items: new Map(), bars: new Map(), texts: [], duration: scene.duration ?? ctx.story.duration, notes: scene.notes };
}

function heroLayout(ctx: Ctx, side: "left" | "right", item: MorphItem | undefined): { hero: Box; text: { x: number; w: number } } {
  const look = ctx.story.look;
  const card = item?.imageShape === "card" && item.image !== undefined;
  const d = look === "cinematic" ? 400 : look === "minimal" ? 250 : 330;
  const cx = side === "right" ? (look === "cinematic" ? 730 : look === "minimal" ? 790 : 716) : look === "cinematic" ? 230 : look === "minimal" ? 170 : 244;
  const hero = card ? { x: cx - d * 0.4, y: H / 2 - d * 0.55, w: d * 0.8, h: d * 1.1 } : sq(cx, H / 2, d);
  // bold: the slanted band leaves more room than a straight panel, the text column uses it.
  const text = side === "right" ? { x: M, w: look === "minimal" ? 500 : look === "bold" ? 460 : 424 } : { x: look === "minimal" ? 404 : look === "bold" ? 452 : 480, w: look === "minimal" ? 500 : look === "bold" ? 452 : 424 };
  return { hero, text };
}

function cover(ctx: Ctx, scene: Extract<MorphScene, { kind: "cover" }>): State[] {
  const { p, story } = ctx;
  const item = scene.hero ? itemOf(ctx, scene.hero, "cover.hero") : undefined;
  const color = item ? p.item[ctx.index.get(item.id)!]! : p.accent;
  const s = emptyState(ctx, scene, { ...panel(story.look, "right", -7), color: panelColor(ctx, color) });
  const lay = heroLayout(ctx, "right", item);
  if (item) s.items.set(item.id, { box: lay.hero });
  // The title is the largest thing on the cover: it gets a wider column than the text under it (titles stay within two lines, lint title-lines).
  const tw = story.look === "bold" ? 470 : lay.text.w;
  const t = titleText(ctx, scene.title, { x: lay.text.x, y: 150, w: tw }, story.look === "minimal" ? 44 : 56, 2);
  // Sit the title block around the optical centre.
  const sub = scene.subtitle ? bodyText(ctx, "sub", scene.subtitle, { x: lay.text.x, y: 0, w: lay.text.w }, 18, p.muted) : undefined;
  const block = t.box.h + (sub ? 16 + sub.box.h : 0);
  t.box.y = Math.max(M, Math.round(H * 0.46 - block / 2));
  s.texts.push(t);
  if (sub) {
    sub.box.y = t.box.y + t.box.h + 16;
    s.texts.push(sub);
  }
  return [s];
}

function lineup(ctx: Ctx, scene: Extract<MorphScene, { kind: "lineup" }>): State[] {
  const { p, story } = ctx;
  const s = emptyState(ctx, scene, { ...line(), color: p.ink, alpha: 0.22 });
  const t = titleText(ctx, scene.title, { x: M, y: 44, w: W - 2 * M }, story.look === "minimal" ? 32 : 44, 2);
  s.texts.push(t);
  let head = t.bottom;
  if (scene.text) {
    const sub = bodyText(ctx, "sub", scene.text, { x: M, y: t.bottom + 8, w: 600 }, 18, p.muted);
    s.texts.push(sub);
    head = sub.bottom;
  }
  const n = story.items.length;
  const slot = (W - 2 * M) / n;
  // Few items: larger labels. A word wider than its slot would be broken in the middle: then the labels get twice the room and alternate between two rows.
  const size = n <= 4 ? 18 : 14;
  const wordFits = (w: number, at: number) => story.items.every((it) => it.label.split(/\s+/).every((word) => measureText(word, { family: p.body, bold: true }, at, Math.round(10000 * EMU_PER_PT), { bold: true }).widthEmu <= w * 0.95 * EMU_PER_PT));
  const narrow = slot - 10;
  const labelSize = wordFits(narrow, size) ? size : 14;
  const stagger = !wordFits(narrow, labelSize);
  const w = stagger ? Math.min(2 * slot - 12, 2 * (M + slot / 2 - 12)) : narrow;
  const fits = story.items.map((it) => fit(it.label, p.body, true, w, [labelSize], 3, 1.15));
  const rowH = Math.max(...fits.map((f) => f.h)) + 6;
  const details = stagger ? [] : story.items.map((it) => (it.detail ? fit(it.detail, p.body, false, w, [14], 2, 1.15) : undefined));
  const detailH = Math.max(0, ...details.map((f) => (f ? f.h + 2 : 0)));
  const under = 14 + rowH * (stagger ? 2 : 1) + detailH;
  // The row with its labels sits in the optical middle of the room under the heading, as large as that room allows.
  const room = { top: head + 28, bottom: H - 44 };
  const d0 = Math.max(60, Math.min(176, slot - 28, room.bottom - room.top - under));
  const cy = Math.round(room.top + (room.bottom - room.top - d0 - under) * 0.5 + d0 / 2);
  Object.assign(s.band, line(cy));
  const { boxes, d } = lineupBoxes(ctx, scene.scale, cy, d0);
  for (const [id, box] of boxes) s.items.set(id, { box });
  story.items.forEach((it, i) => {
    const cx = M + slot * (i + 0.5);
    const f = fits[i]!;
    const y = cy + d / 2 + 14 + (stagger && i % 2 === 1 ? rowH : 0);
    s.texts.push({ id: `label-${it.id}`, text: it.label, box: { x: cx - w / 2, y, w, h: f.h }, size: f.size, font: p.body, color: p.ink, bold: true, align: "center", lineHeight: 1.15, morph: true });
    const df = details[i];
    if (it.detail && df) s.texts.push({ id: `detail-${it.id}`, text: it.detail, box: { x: cx - w / 2, y: y + f.h + 2, w, h: df.h }, size: df.size, font: p.body, color: p.muted, align: "center", lineHeight: 1.15 });
  });
  return [s];
}

function spotlight(ctx: Ctx, scene: Extract<MorphScene, { kind: "spotlight" }>): State[] {
  const { p, story } = ctx;
  const item = itemOf(ctx, scene.item, "spotlight.item");
  const color = p.item[ctx.index.get(item.id)!]!;
  const side = ctx.spot++ % 2 === 0 ? "right" : "left";
  const s = emptyState(ctx, scene, { ...panel(story.look, side, side === "right" ? 7 : -7), color: panelColor(ctx, color) });
  const lay = heroLayout(ctx, side, item);
  s.items.set(item.id, { box: lay.hero });
  const fact = scene.fact;
  const body = scene.text ?? item.text;
  const t = titleText(ctx, scene.title ?? item.label, { x: lay.text.x, y: 0, w: lay.text.w }, ctx.spotTitle, 2);
  const parts: (TextSpec & { bottom: number })[] = [t];
  let y = t.box.h;
  const add = (spec: TextSpec & { bottom: number }, gap: number) => {
    spec.box.y = y + gap;
    y = spec.box.y + spec.box.h;
    parts.push(spec);
  };
  if (item.detail) add(bodyText(ctx, "detail", item.detail, { x: lay.text.x, y: 0, w: lay.text.w }, 18, p.muted), 6);
  if (body) add(bodyText(ctx, "text", body, { x: lay.text.x, y: 0, w: lay.text.w }, 18, p.ink), 18);
  if (fact) {
    const f = fit(fact.value, p.heading, true, lay.text.w, from(Math.max(36, t.size), 32), 1);
    add({ id: "fact", text: fact.value, box: { x: lay.text.x, y: 0, w: lay.text.w, h: f.h }, size: f.size, font: p.heading, color: p.ink, bold: true, lineHeight: 1, morph: true, bottom: 0 }, 26);
    add(bodyText(ctx, "fact-label", fact.label, { x: lay.text.x, y: 0, w: lay.text.w }, 18, p.muted), 0);
  }
  const top = Math.max(40, Math.round(H * 0.47 - y / 2));
  for (const part of parts) {
    part.box.y += top;
    s.texts.push(part);
  }
  return [s];
}

function bars(ctx: Ctx, scene: Extract<MorphScene, { kind: "bars" }>): State[] {
  const { p, story } = ctx;
  const ids = scene.items ?? story.items.filter((it) => it.value !== undefined).map((it) => it.id);
  const rows = ids.map((id) => itemOf(ctx, id, "bars.items"));
  if (rows.length < 2 || rows.some((it) => it.value === undefined)) throw new KontorError("bars_need_values", "a bars scene needs at least two items with a value", "Give the items a `value` (same unit) or leave the scene out.");
  if (scene.highlight) itemOf(ctx, scene.highlight, "bars.highlight");
  const side = 200;
  const x0 = side + 64;
  const color = scene.highlight ? p.item[ctx.index.get(scene.highlight)!]! : p.accent;
  const s = emptyState(ctx, scene, { x: 0, y: 0, w: side, h: H, rotation: 0, color: panelColor(ctx, color) });
  const t = titleText(ctx, scene.title, { x: x0, y: 44, w: W - M - x0 }, 32, 2);
  s.texts.push(t);
  const top = Math.max(t.bottom + 26, 150);
  const bottom = H - 62;
  const rowH = Math.min(88, (bottom - top) / rows.length);
  const barH = Math.max(12, Math.min(26, rowH - 34));
  const max = Math.max(...rows.map((it) => Math.max(it.value!, 0)), 1e-9);
  const strong = contrastRatio(color, p.stage) >= 1.5 ? color : p.ink;
  const quiet = story.look === "cinematic" ? blend(p.ink, p.stage, 0.62) : blend(p.ink, p.stage, 0.72);
  const start = top + ((bottom - top) - rowH * rows.length) / 2;
  rows.forEach((it, r) => {
    const cy = start + rowH * (r + 0.5);
    const d = Math.min(rowH - 14, 68);
    s.items.set(it.id, { box: sq(side / 2, cy, d) });
    const w = Math.max(3, (Math.max(it.value!, 0) / max) * 470);
    const on = !scene.highlight || scene.highlight === it.id;
    const barY = cy - barH / 2 + 10;
    s.bars.set(it.id, { box: { x: x0, y: barY, w, h: barH }, color: on ? strong : quiet });
    const lf = fit(it.label, p.body, true, 470, [14], 1);
    s.texts.push({ id: `label-${it.id}`, text: it.label, box: { x: x0, y: barY - lf.h - 2, w: 470, h: lf.h }, size: lf.size, font: p.body, color: p.ink, bold: true, lineHeight: 1.15, morph: true });
    const value = it.valueLabel ?? `${formatNumber(it.value!, story.language)}${scene.unit ? ` ${scene.unit}` : ""}`;
    const vf = fit(value, p.body, on, 150, [14], 1);
    s.texts.push({ id: `value-${it.id}`, text: value, box: { x: x0 + w + 10, y: barY + (barH - vf.h) / 2, w: 150, h: vf.h }, size: vf.size, font: p.body, color: on ? p.ink : p.muted, bold: on, lineHeight: 1.15 });
  });
  const prefix = story.language === "de" ? "Quelle" : "Source";
  const source = /^(quelle|source)/i.test(scene.source) ? scene.source : `${prefix}: ${scene.source}`;
  s.texts.push(bodyText(ctx, "source", source, { x: x0, y: H - 44, w: W - M - x0 }, 11, p.muted));
  return [s];
}

function cards(ctx: Ctx, scene: Extract<MorphScene, { kind: "cards" }>): State[] {
  const { p, story } = ctx;
  const n = story.items.length;
  const gap = 14;
  const area = 540;
  const allCards = story.items.every((it) => it.imageShape === "card" && it.image !== undefined);
  return scene.focus.map((id, step) => {
    const active = itemOf(ctx, id, "cards.focus");
    const color = p.item[ctx.index.get(active.id)!]!;
    const cy = 300;
    // cinematic: the whole stage; bold: a floor the row stands in front of; minimal: the line the row sits on.
    const band: State["band"] = story.look === "cinematic" ? { ...floorBand(H - 56), color: panelColor(ctx, color) } : story.look === "bold" ? { x: 0, y: H - 44, w: W, h: 44, rotation: 0, color } : { ...line(cy), color: p.ink, alpha: 0.22 };
    const s = emptyState(ctx, scene, band);
    if (step > 0) s.notes = undefined;
    const t = titleText(ctx, scene.title, { x: M, y: 44, w: W - 2 * M }, 32, 2);
    s.texts.push(t);
    const w = Math.min(allCards ? 120 : 116, (area - gap * (n - 1)) / (n - 1 + 1.7));
    const wa = w * 1.7;
    let x = M;
    for (const it of story.items) {
      const on = it.id === active.id;
      const bw = on ? wa : w;
      const bh = allCards ? (on ? 300 : 250) : bw;
      const box = { x, y: cy - bh / 2, w: bw, h: bh };
      s.items.set(it.id, { box, dim: !on });
      if (on) s.focus = { x: box.x - 6, y: box.y - 6, w: box.w + 12, h: box.h + 12, geometry: allCards ? "roundRect" : "ellipse", color: p.ink };
      x += bw + gap;
    }
    const tx = M + area + 40;
    const tw = W - M - tx;
    const name = fit(active.label, p.heading, true, tw, from(32, 14), 3);
    let y = Math.max(t.bottom + 24, 150);
    s.texts.push({ id: "card-name", text: active.label, box: { x: tx, y, w: tw, h: name.h }, size: name.size, font: p.heading, color: p.ink, bold: true, lineHeight: 1.05, morph: true });
    y += name.h + 4;
    if (active.detail) {
      const d = bodyText(ctx, "card-detail", active.detail, { x: tx, y, w: tw }, 14, p.muted);
      s.texts.push(d);
      y = d.bottom + 10;
    }
    if (active.text) s.texts.push(bodyText(ctx, "card-text", active.text, { x: tx, y: y + 4, w: tw }, active.text.length > 150 ? 14 : 18, p.ink));
    return s;
  });
}

function statement(ctx: Ctx, scene: Extract<MorphScene, { kind: "statement" }>): State[] {
  const { p, story } = ctx;
  // minimal: the sentence stands alone, the field waits beside the slide. bold and cinematic keep a block of colour at the edge.
  const band: State["band"] = story.look === "minimal" ? { x: -380, y: 0, w: 340, h: H, rotation: 0, color: p.field } : { x: 0, y: 0, w: 34, h: H, rotation: 0, color: p.accent };
  const s = emptyState(ctx, scene, band);
  const x = story.look === "minimal" ? M : 110;
  const w = Math.min(800, W - M - x);
  const t = titleText(ctx, scene.text, { x, y: 0, w }, 56, 2);
  t.box.y = Math.round(H * 0.46 - t.box.h / 2);
  const e = scene.emphasis;
  const at = e ? scene.text.indexOf(e) : -1;
  const behind = p.stage;
  const strong = [p.accent, ...p.item].find((c) => contrastRatio(c, behind) >= 3.2 && contrastRatio(c, p.stage) >= 3.2);
  if (e && at >= 0 && strong) {
    const runs = [scene.text.slice(0, at), { text: e, color: strong }, scene.text.slice(at + e.length)].filter((r) => (typeof r === "string" ? r.length > 0 : true));
    t.text = [{ runs }];
  }
  s.texts.push(t);
  return [s];
}

function closing(ctx: Ctx, scene: Extract<MorphScene, { kind: "closing" }>): State[] {
  const { p, story } = ctx;
  const inverse = story.look === "bold";
  const bg = inverse ? p.ink : p.stage;
  const ink = inverse ? p.stage : p.ink;
  const rowY = 424;
  const band: State["band"] = inverse ? { x: 0, y: 0, w: W, h: H, rotation: 0, color: bg } : story.look === "cinematic" ? { ...floorBand(rowY + 30), color: panelColor(ctx, p.accent) } : { ...line(rowY), color: p.ink, alpha: 0.22 };
  const s = emptyState(ctx, scene, band, bg);
  const t = titleText(ctx, scene.title, { x: M, y: 84, w: 820 }, 56, 2, ink);
  const sub = scene.text ? bodyText(ctx, "sub", scene.text, { x: M, y: 0, w: 620 }, 18, inverse ? blend(ink, bg, 0.25) : p.muted) : undefined;
  // The closing line sits in the middle of the room above the row.
  const block = t.box.h + (sub ? 14 + sub.box.h : 0);
  t.box.y = Math.max(M, Math.round((M + rowY - 74) / 2 - block / 2));
  s.texts.push(t);
  if (sub) {
    sub.box.y = t.box.y + t.box.h + 14;
    s.texts.push(sub);
  }
  const n = story.items.length;
  const { boxes } = lineupBoxes(ctx, "equal", rowY, 100, M, M + Math.min(W - 2 * M, n * 128));
  for (const [id, box] of boxes) s.items.set(id, { box });
  return [s];
}

function formatNumber(v: number, language: "de" | "en"): string {
  return new Intl.NumberFormat(language === "de" ? "de-DE" : "en-US", { maximumFractionDigits: 2 }).format(v);
}

// ── emit ────────────────────────────────────────────────────────────────────

const park = (b: Box, kind: "item" | "bar" | "focus"): Box => {
  if (kind === "focus") return { ...b, y: H + 40 };
  // A bar waits where it will stand, as an invisible sliver: Morph then grows it from its left edge.
  if (kind === "bar") return { ...b, w: 2 };
  return b.x + b.w / 2 < W / 2 ? { ...b, x: -b.w - 40 } : { ...b, x: W + 40 };
};

/** A neighbour's state of a shape that this slide does not show (next slide first: that is where it will enter). */
function neighbour<T>(states: State[], i: number, pick: (s: State) => T | undefined): T | undefined {
  const next = states[i + 1] ? pick(states[i + 1]!) : undefined;
  return next ?? (states[i - 1] ? pick(states[i - 1]!) : undefined);
}

/** The mark on an item without a picture: its initial; two letters when initials collide; numbers only as the last resort (a row of numbers reads as figures). */
function initials(items: readonly MorphItem[]): string[] {
  const ok = (marks: string[]) => new Set(marks).size === marks.length && marks.every((c) => /^[\p{L}\p{N}]+$/u.test(c));
  const first = items.map((it) => it.label.trim().charAt(0).toUpperCase());
  if (ok(first)) return first;
  const two = items.map((it) => it.label.trim().charAt(0).toUpperCase() + it.label.trim().charAt(1).toLowerCase());
  return ok(two) && two.every((c) => c.length === 2) ? two : items.map((_, i) => String(i + 1));
}

/**
 * Expand a story into primitive ops. `theme` is the theme of the deck (`deck.theme().tokens`);
 * `slideSize` in points (default 960 × 540; other sizes are scaled by width).
 */
export function morphStoryOps(story: MorphStory, theme: Theme, slideSize: { w: number; h: number } = { w: W, h: H }): MorphOp[] {
  const index = new Map<string, number>();
  story.items.forEach((it, i) => {
    if (index.has(it.id)) throw new KontorError("duplicate_item", `item id "${it.id}" is used twice`, "Item ids must be unique.");
    index.set(it.id, i);
  });
  const ctx: Ctx = { story, p: paletteFor(theme, story), index, spot: 0, spotTitle: story.look === "minimal" ? 44 : 56 };
  const { p } = ctx;
  // Spotlights are one series: they share a title size, so the heading does not jump between them.
  const spotW = story.look === "minimal" ? 500 : story.look === "bold" ? 452 : 424;
  for (const scene of story.scenes) {
    if (scene.kind !== "spotlight") continue;
    const text = scene.title ?? story.items[index.get(scene.item) ?? 0]?.label ?? "";
    ctx.spotTitle = Math.min(ctx.spotTitle, fit(text, p.heading, true, spotW, from(ctx.spotTitle), 2).size);
  }
  // The shared size does not sink under 32 pt for one long title; that one title then shrinks on its own.
  ctx.spotTitle = Math.max(32, ctx.spotTitle);
  const states: State[] = [];
  for (const scene of story.scenes) {
    switch (scene.kind) {
      case "cover": states.push(...cover(ctx, scene)); break;
      case "lineup": states.push(...lineup(ctx, scene)); break;
      case "spotlight": states.push(...spotlight(ctx, scene)); break;
      case "bars": states.push(...bars(ctx, scene)); break;
      case "cards": states.push(...cards(ctx, scene)); break;
      case "statement": states.push(...statement(ctx, scene)); break;
      case "closing": states.push(...closing(ctx, scene)); break;
    }
  }

  const k = slideSize.w / W;
  const n = (v: number) => Math.round(v * k * 100) / 100;
  const geo = (b: Box) => ({ x: n(b.x), y: n(b.y), w: n(b.w), h: n(b.h), ...(b.rotation ? { rotation: b.rotation } : {}) });
  const marks = initials(story.items);
  const ops: MorphOp[] = [];
  let credits = false;

  states.forEach((s, i) => {
    const key = `${story.keyPrefix}-${String(i + 1).padStart(2, "0")}`;
    const on = { slide: key };
    ops.push({ op: "slide.add", key, layout: "blank", content: {}, background: s.bg, ...(s.notes ? { notes: s.notes } : {}) });

    const { color, alpha, ...bandBox } = s.band;
    ops.push({ op: "shape.addShape", ...on, id: "band", morphKey: "band", geometry: "rect", ...geo(bandBox), fill: alpha === undefined ? color : { color, alpha }, line: "none" });

    for (const it of story.items) {
      const own = s.bars.get(it.id);
      const other = own ? undefined : neighbour(states, i, (x) => x.bars.get(it.id));
      const bar: BarState | undefined = own ?? (other ? { ...other, box: park(other.box, "bar"), hidden: true } : undefined);
      if (bar) ops.push({ op: "shape.addShape", ...on, id: `bar-${it.id}`, morphKey: `bar-${it.id}`, geometry: "rect", ...geo(bar.box), fill: bar.hidden ? { color: bar.color, alpha: 0 } : bar.color, line: "none" });
    }

    story.items.forEach((it, idx) => {
      const own = s.items.get(it.id);
      const other = own ? undefined : neighbour(states, i, (x) => x.items.get(it.id));
      const st = own ?? (other ? { ...other, box: park(other.box, "item") } : undefined);
      if (!st) return;
      const id = `item-${it.id}`;
      const base = p.item[idx]!;
      const round = Math.abs(st.box.w - st.box.h) < 0.5;
      if (it.image !== undefined) {
        if (typeof it.image === "object" && "provider" in it.image) throw new KontorError("no_image_provider", `item "${it.id}": a provider picture needs executeAsync`, "Run the batch through executeAsync (CLI, MCP and HTTP do), or pass a file path or data URI.");
        const src = typeof it.image === "string" ? it.image : it.image.src;
        const extra = typeof it.image === "string" ? {} : { ...(it.image.credit ? { credit: it.image.credit } : {}), ...(it.image.focus ? { focus: it.image.focus } : {}) };
        if (typeof it.image !== "string" && it.image.credit) credits = true;
        const shape = it.imageShape === "circle" ? { geometry: "ellipse" } : it.imageShape === "card" ? { geometry: "roundRect", radius: n(14) } : {};
        ops.push({ op: "shape.addImage", ...on, id, morphKey: id, src, alt: it.alt ?? it.label, ...geo(st.box), fit: "cover", ...shape, ...extra, ...(st.dim ? { opacity: 0.45 } : {}) });
      } else {
        // An item that sits on a band of its own colour would vanish: it takes the stage colour there.
        const cx = st.box.x + st.box.w / 2;
        const cy = st.box.y + st.box.h / 2;
        const inBand = cx > s.band.x && cx < s.band.x + s.band.w && cy > s.band.y && cy < s.band.y + s.band.h;
        const onOwnBand = s.band.alpha === undefined && hex(s.band.color) === base && !!own && inBand;
        const fill = st.dim ? blend(base, p.stage, 0.55) : onOwnBand ? p.stage : base;
        const size = Math.max(14, Math.round(Math.min(st.box.w, st.box.h) * (marks[idx]!.length > 1 ? 0.3 : 0.36) * k));
        // minimal: the plain shape is the object, its name stands beside or under it. The other looks set a letter into it.
        const mark = story.look === "minimal" ? {} : { text: marks[idx]!, size, font: p.heading, bold: true, color: onFill(fill), align: "center", valign: "middle", inset: 0, autofit: "none" };
        ops.push({
          op: "shape.addShape", ...on, id, morphKey: id, geometry: round ? "ellipse" : "roundRect", ...(round ? {} : { radius: n(14) }), ...geo(st.box), fill, line: "none",
          ...mark, alt: it.alt ?? it.label,
        });
      }
    });

    const focus = s.focus ?? (() => {
      const other = neighbour(states, i, (x) => x.focus);
      return other ? { ...other, ...park(other, "focus") } : undefined;
    })();
    if (focus) {
      const { geometry, color: stroke, ...fb } = focus;
      ops.push({ op: "shape.addShape", ...on, id: "focus", morphKey: "focus", geometry, ...(geometry === "roundRect" ? { radius: n(18) } : {}), ...geo(fb), fill: "none", line: { color: stroke, width: 2.5 } });
    }

    for (const t of s.texts) {
      ops.push({
        op: "shape.addText", ...on, ...(t.morph ? { id: t.id, morphKey: t.id } : { id: `${key}.${t.id}` }), ...(t.title ? { placeholder: "title" } : {}),
        text: t.text, ...geo(t.box), size: Math.round(t.size * k * 10) / 10, font: t.font, color: t.color, align: t.align ?? "left", bold: t.bold ?? false,
        lineHeight: t.lineHeight ?? 1.15, inset: 0, autofit: "none", valign: t.valign ?? "top",
      });
    }
    if (i > 0) ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: s.duration });
  });

  if (story.credits && credits) ops.push({ op: "deck.addCredits" });
  return ops;
}

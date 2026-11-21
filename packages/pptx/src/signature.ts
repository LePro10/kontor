/**
 * The signature of a slide: what a viewer perceives as "the same kind of slide again". One
 * definition, read from the file, shared by the variant rotation of the archetypes and by the
 * lint rules layout-monotony and rhythm - so what the rotation avoids is what the lint measures.
 */
import { contrastRatio } from "@kontor/core";
import type { Slide } from "./deck.js";
import { layoutName, slideBackground, viewShapes, type ShapeView } from "./view.js";

export type SlideKind =
  /** Picture-led. */
  | "A"
  /** Chart. */
  | "B"
  /** Process or diagram. */
  | "C"
  /** Table and figures. */
  | "E"
  /** Text. */
  | "F"
  /** Title and closing. */
  | "G";

export interface SlideSignature {
  kind: SlideKind;
  /** Where the title sits. */
  title: "top" | "middle" | "bottom" | "none";
  /** Number of content columns below the title (1 to 4). */
  columns: number;
  /** Share of the slide covered by pictures: 0 = none, 1 = under 30 %, 2 = 30 to 60 %, 3 = above 60 %. */
  image: 0 | 1 | 2 | 3;
  ground: "bg" | "surface" | "accent" | "dark" | "image";
  /** Main evidence on the slide. */
  evidence: "image" | "chart" | "table" | "diagram" | "none";
  /** Slides that give the audience a pause: section, one line, full picture. */
  breather: boolean;
  /** Everything above as one comparable string. */
  key: string;
}

/** The shape that acts as the slide title: the title placeholder, else the largest text in the upper part. */
export function titleShape(views: readonly ShapeView[], slideH: number): ShapeView | null {
  const ph = views.find((v) => v.placeholder && (v.placeholder.type === "title" || v.placeholder.type === "ctrTitle") && v.text.trim() !== "");
  if (ph) return ph;
  let best: ShapeView | null = null;
  let bestSize = 0;
  for (const v of views) {
    if (!v.box || v.text.trim() === "" || (v.type !== "text" && v.type !== "shape")) continue;
    const size = Math.max(0, ...v.paragraphs.flatMap((p) => p.runs.map((r) => r.size)));
    // A real title is clearly larger than body text and not a single figure.
    if (size < 20 || /^[\d\s.,%+–-]+$/.test(v.text.trim())) continue;
    if (size > bestSize + 0.5 || (Math.abs(size - bestSize) <= 0.5 && best?.box && v.box.y < best.box.y)) {
      best = v;
      bestSize = size;
    }
  }
  return best && best.box && best.box.y < slideH * 0.8 ? best : null;
}

const area = (v: ShapeView) => (v.box ? Math.max(0, v.box.w) * Math.max(0, v.box.h) : 0);

export function slideSignature(slide: Slide, views: readonly ShapeView[] = viewShapes(slide)): SlideSignature {
  const deck = slide.deck;
  const { w: W, h: H } = deck.slideSize();
  const colors = deck.theme().tokens.colors;
  const title = titleShape(views, H);
  const layout = layoutName(slide) ?? "";

  // Picture share: union is approximated by the sum, clipped to the slide.
  let covered = 0;
  for (const v of views) {
    if (v.type !== "image" || !v.box) continue;
    const x0 = Math.max(0, v.box.x), y0 = Math.max(0, v.box.y), x1 = Math.min(W, v.box.x + v.box.w), y1 = Math.min(H, v.box.y + v.box.h);
    covered += Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  }
  const share = Math.min(1, covered / (W * H));
  const image: SlideSignature["image"] = share === 0 ? 0 : share < 0.3 ? 1 : share <= 0.6 ? 2 : 3;

  let ground: SlideSignature["ground"] = "bg";
  const bg = slideBackground(slide);
  if (share > 0.85 || bg?.type === "image") ground = "image";
  else if (bg?.type === "solid") {
    const hex = bg.hex.toUpperCase();
    const same = (a: string) => a.replace("#", "").toUpperCase() === hex.replace("#", "");
    if (same(colors.bg)) ground = "bg";
    else if (same(colors.surface)) ground = "surface";
    else if (same(colors.accent1) || same(colors.accent2) || same(colors.accent3)) ground = "accent";
    else ground = contrastRatio(hex, colors.bg) > 3 ? "dark" : "surface";
  }

  const has = (t: ShapeView["type"]) => views.some((v) => v.type === t);
  const lines = views.filter((v) => v.type === "line").length;
  const evidence: SlideSignature["evidence"] = has("chart") ? "chart" : has("table") ? "table" : image > 0 ? "image" : lines >= 2 ? "diagram" : "none";

  // Columns: distinct left edges of content below the title, in steps of a twelfth of the slide.
  const top = title?.box ? title.box.y + title.box.h - 4 : H * 0.2;
  const starts = new Set<number>();
  for (const v of views) {
    if (!v.box || v === title || v.ref.depth > 0) continue;
    if (v.type === "line" || v.box.y < top || v.box.w < W * 0.08 || v.box.h < 12) continue;
    if (v.box.y > H * 0.86 && v.box.h < 40) continue; // footer zone
    if (v.type === "shape" && v.text.trim() === "" && area(v) > W * H * 0.5) continue; // background panels
    starts.add(Math.round((v.box.x / W) * 12));
  }
  const columns = Math.max(1, Math.min(4, starts.size));

  const mid = title?.box ? title.box.y + title.box.h / 2 : 0;
  const titlePos: SlideSignature["title"] = !title?.box ? "none" : title.box.y < H * 0.22 && mid < H * 0.36 ? "top" : mid > H * 0.66 ? "bottom" : "middle";

  let kind: SlideKind;
  if (/^(title slide|closing)$/i.test(layout)) kind = "G";
  else if (evidence === "chart") kind = "B";
  else if (evidence === "table") kind = "E";
  else if (image >= 1) kind = "A";
  else if (evidence === "diagram") kind = "C";
  else kind = "F";

  const words = views.reduce((n, v) => n + (v.text.trim() ? v.text.trim().split(/\s+/).length : 0), 0);
  const breather = /^(section header|statement|full picture)$/i.test(layout) || ground === "image" || ((ground === "accent" || ground === "dark") && words <= 30) || (titlePos === "middle" && words <= 25 && evidence === "none");

  const key = [kind, titlePos, columns, image, ground, evidence].join("|");
  return { kind, title: titlePos, columns, image, ground, evidence, breather, key };
}

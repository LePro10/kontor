/** Read-only, resolved view of a slide's shapes - the shared basis of inspect and lint. */
import { REL, attr, child, children, descendants, select, type XmlElement } from "@kontor/opc";
import { readFill, type ReadFill } from "./color.js";
import type { Deck, ShapeRef, Slide } from "./deck.js";
import { sniffImage } from "./image.js";
import { effectiveXfrm, placeholderOf, readXfrm, type Box } from "./shapes.js";
import { readParagraphs, type ReadPara } from "./text.js";

export interface ShapeView {
  ref: ShapeRef;
  /** Position on the slide in points (group transforms applied); null if unknown. */
  box: Box | null;
  rotation: number;
  type: "text" | "shape" | "image" | "line" | "table" | "chart" | "group" | "other";
  placeholder: { type: string; idx: string } | null;
  paragraphs: ReadPara[];
  text: string;
  fill: ReadFill | null;
  hasLine: boolean;
  /** Text frame insets [left, top, right, bottom] in points. */
  insets: [number, number, number, number];
  autofit: "none" | "shrink" | "grow";
  wrap: boolean;
  anchor: "top" | "middle" | "bottom";
  vertical: boolean;
  geometry: string | null;
  /** For pictures: pixel size of the source and the crop fractions. */
  image?: { width: number; height: number; crop: { l: number; t: number; r: number; b: number }; part: string };
}

interface GroupTransform {
  ox: number;
  oy: number;
  cx: number;
  cy: number;
  sx: number;
  sy: number;
}

function groupTransform(group: ShapeRef): GroupTransform | null {
  const x = select(group.el, "p:grpSpPr/a:xfrm")[0];
  if (!x) return null;
  const n = (name: string, a: string) => Number(child(x, name)?.getAttribute(a) ?? 0) / 12700;
  const ext = { cx: n("a:ext", "cx"), cy: n("a:ext", "cy") };
  const chExt = { cx: n("a:chExt", "cx") || ext.cx, cy: n("a:chExt", "cy") || ext.cy };
  return { ox: n("a:off", "x"), oy: n("a:off", "y"), cx: n("a:chOff", "x"), cy: n("a:chOff", "y"), sx: chExt.cx ? ext.cx / chExt.cx : 1, sy: chExt.cy ? ext.cy / chExt.cy : 1 };
}

function classify(shape: ShapeRef, hasText: boolean): ShapeView["type"] {
  switch (shape.kind) {
    case "pic":
      return "image";
    case "cxnSp":
      return "line";
    case "grpSp":
      return "group";
    case "graphicFrame": {
      const uri = descendants(shape.el, "a:graphicData")[0]?.getAttribute("uri") ?? "";
      return uri.endsWith("/table") ? "table" : uri.endsWith("/chart") ? "chart" : "other";
    }
    default: {
      const txBox = select(shape.el, "p:nvSpPr/p:cNvSpPr")[0]?.getAttribute("txBox") === "1";
      return txBox || (hasText && !select(shape.el, "p:spPr/a:prstGeom")[0]) ? "text" : hasText && placeholderOf(shape) ? "text" : "shape";
    }
  }
}

/** Defaults a placeholder inherits from the master text styles (size and color), good enough for lint. */
function placeholderDefaults(deck: Deck, ph: { type: string } | null): { size: number } | undefined {
  if (!ph) return undefined;
  const master = deck.theme().masterPart;
  const styles = child(deck.package.getXml(master).documentElement!, "p:txStyles");
  const style = styles ? child(styles, ["title", "ctrTitle"].includes(ph.type) ? "p:titleStyle" : ph.type === "body" || ph.type === "subTitle" || ph.type === "obj" ? "p:bodyStyle" : "p:otherStyle") : null;
  const sz = style ? select(style, "a:lvl1pPr/a:defRPr")[0]?.getAttribute("sz") : null;
  return sz ? { size: Number(sz) / 100 } : undefined;
}

export function viewShapes(slide: Slide): ShapeView[] {
  const deck = slide.deck;
  const out: ShapeView[] = [];
  const transforms: (GroupTransform | null)[] = [];
  const groupStack: XmlElement[] = [];
  for (const ref of slide.shapes()) {
    while (groupStack.length > ref.depth) {
      groupStack.pop();
      transforms.pop();
    }
    const own = ref.depth === 0 ? effectiveXfrm(slide, ref) : readXfrm(ref);
    let box: Box | null = own ? { x: own.x, y: own.y, w: own.w, h: own.h } : null;
    if (box) {
      for (let i = transforms.length - 1; i >= 0; i--) {
        const t = transforms[i];
        if (!t) continue;
        box = { x: t.ox + (box.x - t.cx) * t.sx, y: t.oy + (box.y - t.cy) * t.sy, w: box.w * t.sx, h: box.h * t.sy };
      }
    }
    const ph = placeholderOf(ref);
    const body = ref.kind === "sp" ? child(ref.el, "p:txBody") : null;
    const paragraphs = body ? readParagraphs(deck, body, slide.part, placeholderDefaults(deck, ph)) : [];
    const text = paragraphs.map((p) => p.text).join("\n");
    const bodyPr = body ? child(body, "a:bodyPr") : null;
    const ins = (name: string, fallback: number) => (bodyPr?.hasAttribute(name) ? Number(bodyPr.getAttribute(name)) / 12700 : fallback);
    const spPr = child(ref.el, "p:spPr");
    const ln = spPr ? child(spPr, "a:ln") : null;
    const anchor = bodyPr?.getAttribute("anchor");
    const view: ShapeView = {
      ref,
      box,
      rotation: own?.rot ?? 0,
      type: classify(ref, text.trim() !== ""),
      placeholder: ph,
      paragraphs,
      text,
      fill: ref.kind === "pic" ? { type: "image" } : readFill(deck, spPr),
      hasLine: !!ln && !child(ln, "a:noFill") && children(ln).length > 0,
      insets: [ins("lIns", 7.2), ins("tIns", 3.6), ins("rIns", 7.2), ins("bIns", 3.6)],
      autofit: bodyPr && child(bodyPr, "a:normAutofit") ? "shrink" : bodyPr && child(bodyPr, "a:spAutoFit") ? "grow" : "none",
      wrap: bodyPr?.getAttribute("wrap") !== "none",
      anchor: anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : "top",
      vertical: !!bodyPr?.getAttribute("vert") && bodyPr.getAttribute("vert") !== "horz",
      geometry: spPr ? (child(spPr, "a:prstGeom")?.getAttribute("prst") ?? null) : null,
    };
    if (ref.kind === "pic") {
      const blip = descendants(ref.el, "a:blip")[0];
      const rel = blip ? deck.package.getRel(slide.part, attr(blip, "r:embed") ?? "") : null;
      if (rel?.partName && deck.package.hasPart(rel.partName)) {
        const info = sniffImage(deck.package.getBytes(rel.partName));
        const src = descendants(ref.el, "a:srcRect")[0];
        const f = (a: string) => Number(src?.getAttribute(a) ?? 0) / 100000;
        if (info) view.image = { width: info.width, height: info.height, crop: { l: f("l"), t: f("t"), r: f("r"), b: f("b") }, part: rel.partName };
      }
    }
    out.push(view);
    if (ref.kind === "grpSp") {
      groupStack.push(ref.el);
      transforms.push(groupTransform(ref));
    }
  }
  return out;
}

/** Background fill of a slide, following slide -> layout -> master. */
export function slideBackground(slide: Slide): ReadFill | null {
  const pkg = slide.deck.package;
  let part: string | null = slide.part;
  for (let hop = 0; part && hop < 3; hop++) {
    const bg = select(pkg.getXml(part).documentElement!, "p:cSld/p:bg")[0];
    if (bg) {
      const pr = child(bg, "p:bgPr");
      if (pr) return readFill(slide.deck, pr);
      const ref = child(bg, "p:bgRef");
      const color = ref ? children(ref)[0] : null;
      if (color) {
        const hex = color.localName === "schemeClr" ? slide.deck.schemeColor(color.getAttribute("val") ?? "") : color.getAttribute("val");
        if (hex) return { type: "solid", hex, alpha: 1 };
      }
    }
    part = pkg.relTarget(part, hop === 0 ? REL.slideLayout : REL.slideMaster);
  }
  return null;
}

export function layoutName(slide: Slide): string | null {
  const pkg = slide.deck.package;
  const part = pkg.relTarget(slide.part, REL.slideLayout);
  if (!part || !pkg.hasPart(part)) return null;
  return select(pkg.getXml(part).documentElement!, "p:cSld")[0]?.getAttribute("name") ?? null;
}

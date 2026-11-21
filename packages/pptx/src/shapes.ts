/** Creating, reading and patching drawing objects on a slide. */
import { KontorError, emuToPt, gridColumns, listSome, mix, ptToEmu, round2, type ImageCredit, type ImageTreatment } from "@kontor/core";
import { prepareForEmbed } from "@kontor/images";
import { REL, child, children, descendants, ensureChild, h, insertInOrder, replaceChoice, setAttrs, type XmlDocument, type XmlElement } from "@kontor/opc";
import { fillEl, lineEl, shadowEl, type FillInput, type LineInput, type ShadowInput } from "./color.js";
import { makeName, normalizeId, toShapeRef, type Deck, type ShapeRef, type Slide } from "./deck.js";
import { containBox, coverCrop, ensureMediaPart, loadImage, sniffImage } from "./image.js";
import { FILLS, ORDER } from "./order.js";
import { buildParagraphs, toSpec, type TextDefaults } from "./text.js";
import type { TextInput } from "./schema.js";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoxInput {
  x?: number | undefined;
  y?: number | undefined;
  w?: number | undefined;
  h?: number | undefined;
  col?: number | undefined;
  span?: number | undefined;
}

/** Resolve x/w or grid col/span into points; missing values come from `fallback`. */
export function resolveBox(deck: Deck, input: BoxInput, fallback?: Partial<Box>): Partial<Box> {
  const out: Partial<Box> = { ...fallback };
  const grid = deck.theme().tokens.grid;
  const width = deck.slideSize().w;
  if (input.col !== undefined) {
    const g = gridColumns(grid, width, input.col, input.span ?? 1);
    out.x = g.x;
    if (input.span !== undefined) out.w = g.w;
  } else if (input.span !== undefined) {
    out.w = gridColumns(grid, width, 1, input.span).w;
  }
  if (input.x !== undefined) out.x = input.x;
  if (input.y !== undefined) out.y = input.y;
  if (input.w !== undefined) out.w = input.w;
  if (input.h !== undefined) out.h = input.h;
  return out;
}

export function requireBox(deck: Deck, input: BoxInput, what: string): Box {
  const b = resolveBox(deck, input);
  const missing = (["x", "y", "w", "h"] as const).filter((k) => b[k] === undefined);
  if (missing.length) throw new KontorError("invalid_box", `${what} needs a position and size; missing: ${missing.join(", ")}`, "Give x, y, w, h in points (slide is 960 x 540), or col/span for the grid columns.");
  return b as Box;
}

// ── naming ─────────────────────────────────────────────────────────────────

export interface NameOptions {
  id?: string | undefined;
  morphKey?: string | undefined;
}

/** Decide the cNvPr name for a new shape: caller id, morph key, or an automatic `kt:<slide>.<kind><n>`. */
export function nameForNewShape(slide: Slide, kind: string, opts: NameOptions): { name: string; id: string } {
  const existing = new Set(slide.shapes().map((s) => s.id));
  let id: string;
  if (opts.morphKey !== undefined || opts.id !== undefined) {
    id = normalizeId((opts.id ?? opts.morphKey)!);
    if (existing.has(id)) {
      throw new KontorError("duplicate_id", `id ${id} already exists on ${slide.label()}`, "Ids must be unique per slide. Use shape.update / shape.setText to change the existing shape, or pick another id.");
    }
  } else {
    const prefix = `kt:${slide.key ?? `slide${slide.sldId}`}.${kind}`;
    let n = 1;
    while (existing.has(prefix + n)) n++;
    id = prefix + n;
  }
  return { name: makeName(id, opts.morphKey !== undefined), id };
}

// ── geometry ───────────────────────────────────────────────────────────────

export interface Xfrm extends Box {
  rot: number;
  flipH: boolean;
  flipV: boolean;
}

function xfrmEl(shape: ShapeRef): XmlElement | null {
  if (shape.kind === "graphicFrame") return child(shape.el, "p:xfrm");
  const pr = child(shape.el, shape.kind === "grpSp" ? "p:grpSpPr" : "p:spPr");
  return pr ? child(pr, "a:xfrm") : null;
}

export function readXfrm(shape: ShapeRef): Xfrm | null {
  const x = xfrmEl(shape);
  const off = x ? child(x, "a:off") : null;
  const ext = x ? child(x, "a:ext") : null;
  if (!x || !off || !ext) return null;
  return {
    x: emuToPt(Number(off.getAttribute("x") ?? 0)),
    y: emuToPt(Number(off.getAttribute("y") ?? 0)),
    w: emuToPt(Number(ext.getAttribute("cx") ?? 0)),
    h: emuToPt(Number(ext.getAttribute("cy") ?? 0)),
    rot: Number(x.getAttribute("rot") ?? 0) / 60000,
    flipH: x.getAttribute("flipH") === "1",
    flipV: x.getAttribute("flipV") === "1",
  };
}

/** Placeholder descriptor of a shape, if it is one. */
export function placeholderOf(shape: ShapeRef): { type: string; idx: string } | null {
  const first = children(shape.el)[0];
  const nvPr = first ? child(first, "p:nvPr") : null;
  const ph = nvPr ? child(nvPr, "p:ph") : null;
  return ph ? { type: ph.getAttribute("type") ?? "body", idx: ph.getAttribute("idx") ?? "0" } : null;
}

/** Geometry including what a placeholder inherits from its layout or master. Top-level coordinates only. */
export function effectiveXfrm(slide: Slide, shape: ShapeRef): Xfrm | null {
  const own = readXfrm(shape);
  if (own) return own;
  const ph = placeholderOf(shape);
  if (!ph) return null;
  const pkg = slide.deck.package;
  let part = pkg.relTarget(slide.part, REL.slideLayout);
  for (let hop = 0; part && hop < 2; hop++) {
    const root = pkg.getXml(part).documentElement!;
    const tree = child(child(root, "p:cSld")!, "p:spTree");
    for (const el of tree ? children(tree) : []) {
      const ref = toShapeRef(el);
      const other = ref ? placeholderOf(ref) : null;
      if (!ref || !other) continue;
      const sameIdx = other.idx === ph.idx;
      const sameType = other.type === ph.type || (["title", "ctrTitle"].includes(other.type) && ["title", "ctrTitle"].includes(ph.type));
      if ((hop === 0 && sameIdx) || (hop === 1 && sameType)) {
        const x = readXfrm(ref);
        if (x) return x;
      }
    }
    part = pkg.relTarget(part, REL.slideMaster);
  }
  return null;
}

export function writeXfrm(shape: ShapeRef, patch: Partial<Box> & { rotation?: number | undefined; flipH?: boolean | undefined; flipV?: boolean | undefined }): void {
  const doc = shape.el.ownerDocument!;
  let x = xfrmEl(shape);
  if (!x) {
    if (patch.x === undefined || patch.y === undefined || patch.w === undefined || patch.h === undefined) {
      throw new KontorError("no_geometry", `shape ${shape.id ?? shape.name} inherits its position from the layout`, "Pass x, y, w and h together to give it its own geometry.");
    }
    if (shape.kind === "graphicFrame") {
      x = h(doc, "p:xfrm");
      shape.el.insertBefore(x, children(shape.el)[1] ?? null);
    } else {
      const prName = shape.kind === "grpSp" ? "p:grpSpPr" : "p:spPr";
      const pr = child(shape.el, prName) ?? (shape.el.insertBefore(h(doc, prName), children(shape.el)[1] ?? null) as XmlElement);
      x = insertInOrder(pr, h(doc, "a:xfrm"), ORDER.spPr);
    }
  }
  const off = ensureChild(x, "a:off", ORDER.xfrm);
  const ext = ensureChild(x, "a:ext", ORDER.xfrm);
  if (patch.x !== undefined) off.setAttribute("x", String(ptToEmu(patch.x)));
  else if (!off.hasAttribute("x")) off.setAttribute("x", "0");
  if (patch.y !== undefined) off.setAttribute("y", String(ptToEmu(patch.y)));
  else if (!off.hasAttribute("y")) off.setAttribute("y", "0");
  if (patch.w !== undefined) ext.setAttribute("cx", String(Math.max(0, ptToEmu(patch.w))));
  if (patch.h !== undefined) ext.setAttribute("cy", String(Math.max(0, ptToEmu(patch.h))));
  if (patch.rotation !== undefined) setAttrs(x, { rot: patch.rotation ? Math.round((((patch.rotation % 360) + 360) % 360) * 60000) : null });
  if (patch.flipH !== undefined) setAttrs(x, { flipH: patch.flipH ? 1 : null });
  if (patch.flipV !== undefined) setAttrs(x, { flipV: patch.flipV ? 1 : null });
}

function xfrmNode(doc: XmlDocument, box: Box, rotation?: number, flipH = false, flipV = false): XmlElement {
  return h(
    doc,
    "a:xfrm",
    { rot: rotation ? Math.round((((rotation % 360) + 360) % 360) * 60000) : undefined, flipH: flipH ? 1 : undefined, flipV: flipV ? 1 : undefined },
    h(doc, "a:off", { x: ptToEmu(box.x), y: ptToEmu(box.y) }),
    h(doc, "a:ext", { cx: Math.max(0, ptToEmu(box.w)), cy: Math.max(0, ptToEmu(box.h)) }),
  );
}

export const GEOMETRIES = [
  "rect", "roundRect", "ellipse", "triangle", "rtTriangle", "diamond", "parallelogram", "trapezoid", "pentagon", "hexagon", "octagon",
  "star5", "rightArrow", "leftArrow", "upArrow", "downArrow", "chevron", "homePlate", "plus", "donut", "arc", "pie", "blockArc", "frame",
  "wedgeRectCallout", "wedgeRoundRectCallout", "cloud", "heart", "round2SameRect", "snip1Rect", "line",
] as const;

function geometryNode(doc: XmlDocument, geometry: string, box: Box, radius?: number): XmlElement {
  const av = h(doc, "a:avLst");
  if (geometry === "roundRect" && radius !== undefined) {
    const adj = Math.max(0, Math.min(50000, Math.round((radius / Math.max(1, Math.min(box.w, box.h))) * 100000)));
    av.appendChild(h(doc, "a:gd", { name: "adj", fmla: `val ${adj}` }));
  }
  return h(doc, "a:prstGeom", { prst: geometry }, av);
}

// ── text bodies ────────────────────────────────────────────────────────────

export type Inset = number | [number, number, number, number];

export interface BodyOptions {
  valign?: "top" | "middle" | "bottom" | undefined;
  /** Inner padding in points: one number or [left, top, right, bottom]. */
  inset?: Inset | undefined;
  /** none = fixed box, shrink = PowerPoint shrinks text on overflow, grow = box grows with text. */
  autofit?: "none" | "shrink" | "grow" | undefined;
  wrap?: boolean | undefined;
}

export function insetToArray(inset: Inset | undefined, fallback = 0): [number, number, number, number] {
  if (inset === undefined) return [fallback, fallback, fallback, fallback];
  return typeof inset === "number" ? [inset, inset, inset, inset] : inset;
}

function applyBodyOptions(bodyPr: XmlElement, o: BodyOptions): void {
  const doc = bodyPr.ownerDocument!;
  if (o.inset !== undefined) {
    const [l, t, r, b] = insetToArray(o.inset);
    setAttrs(bodyPr, { lIns: ptToEmu(l), tIns: ptToEmu(t), rIns: ptToEmu(r), bIns: ptToEmu(b) });
  }
  if (o.valign !== undefined) setAttrs(bodyPr, { anchor: { top: "t", middle: "ctr", bottom: "b" }[o.valign] });
  if (o.wrap !== undefined) setAttrs(bodyPr, { wrap: o.wrap ? "square" : "none" });
  if (o.autofit !== undefined) {
    const tag = { none: "a:noAutofit", shrink: "a:normAutofit", grow: "a:spAutoFit" }[o.autofit];
    replaceChoice(bodyPr, ["a:noAutofit", "a:normAutofit", "a:spAutoFit"], h(doc, tag), ORDER.bodyPr);
  }
}

function textBody(slide: Slide, text: TextInput, defaults: TextDefaults, body: BodyOptions): XmlElement {
  const doc = slide.root.ownerDocument!;
  const bodyPr = h(doc, "a:bodyPr", { wrap: "square", rtlCol: 0 });
  applyBodyOptions(bodyPr, { inset: 0, valign: "top", autofit: "none", ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) });
  const spec = toSpec(text, defaults, slide.deck.theme().tokens, "full");
  return h(doc, "p:txBody", null, bodyPr, h(doc, "a:lstStyle"), buildParagraphs(doc, spec, { deck: slide.deck, slide }));
}

// ── creation ───────────────────────────────────────────────────────────────

export interface CommonShapeOptions extends NameOptions {
  rotation?: number | undefined;
  fill?: FillInput | undefined;
  line?: LineInput | "none" | undefined;
  shadow?: ShadowInput | "none" | undefined;
  /** Alternative text for screen readers. */
  alt?: string | undefined;
  /** Insert behind everything else instead of on top. */
  toBack?: boolean | undefined;
}

function place(slide: Slide, el: XmlElement, toBack?: boolean): ShapeRef {
  const tree = slide.spTree;
  if (toBack) {
    const firstShape = children(tree).find((c) => toShapeRef(c));
    tree.insertBefore(el, firstShape ?? child(tree, "p:extLst"));
  } else {
    tree.insertBefore(el, child(tree, "p:extLst"));
  }
  return toShapeRef(el)!;
}

export interface TextShapeOptions extends CommonShapeOptions, TextDefaults, BodyOptions {
  box: Box;
  text: TextInput;
  geometry?: string | undefined;
  /** Corner radius in points (roundRect). */
  radius?: number | undefined;
  /** Make the shape a placeholder of the slide's layout (title, body …). It keeps its own geometry and formatting. */
  placeholder?: { type: string; idx?: number | undefined } | undefined;
}

/** Add a text box, or with `geometry` an auto shape that may carry text. */
export function addTextShape(slide: Slide, o: TextShapeOptions): ShapeRef & { id: string } {
  slide.edit();
  const doc = slide.root.ownerDocument!;
  const isBox = o.geometry === undefined;
  const { name, id } = nameForNewShape(slide, isBox ? "text" : "shape", o);
  const ph = o.placeholder;
  const geometry = o.geometry ?? "rect";
  const spPr = h(doc, "p:spPr", null, xfrmNode(doc, o.box, o.rotation), geometryNode(doc, geometry, o.box, o.radius));
  spPr.appendChild(fillEl(doc, o.fill ?? (isBox ? "none" : "accent1")));
  if (o.line !== undefined) spPr.appendChild(lineEl(doc, o.line));
  else if (!isBox) spPr.appendChild(lineEl(doc, "none"));
  if (o.shadow !== undefined) spPr.appendChild(shadowEl(doc, o.shadow));
  const filled = o.fill !== undefined && o.fill !== "none";
  const body: BodyOptions = {
    valign: o.valign ?? (isBox ? "top" : "middle"),
    inset: o.inset ?? (isBox && !filled ? 0 : 12),
    autofit: o.autofit,
    wrap: o.wrap,
  };
  const defaults: TextDefaults = { ...o };
  if (!isBox && defaults.align === undefined) defaults.align = "center";
  const el = h(
    doc,
    "p:sp",
    null,
    h(
      doc,
      "p:nvSpPr",
      null,
      h(doc, "p:cNvPr", { id: slide.nextShapeId(), name, descr: o.alt }),
      ph ? h(doc, "p:cNvSpPr", null, h(doc, "a:spLocks", { noGrp: 1 })) : h(doc, "p:cNvSpPr", isBox ? { txBox: 1 } : null),
      ph ? h(doc, "p:nvPr", null, h(doc, "p:ph", { type: ph.type, idx: ph.idx })) : h(doc, "p:nvPr"),
    ),
    spPr,
    textBody(slide, o.text, defaults, body),
  );
  return { ...place(slide, el, o.toBack), id };
}

export interface LineShapeOptions extends NameOptions {
  from: { x: number; y: number };
  to: { x: number; y: number };
  line?: LineInput | undefined;
  toBack?: boolean | undefined;
  alt?: string | undefined;
}

/** Add a straight line (connector) between two points. */
export function addLineShape(slide: Slide, o: LineShapeOptions): ShapeRef & { id: string } {
  slide.edit();
  const doc = slide.root.ownerDocument!;
  const { name, id } = nameForNewShape(slide, "line", o);
  const box: Box = { x: Math.min(o.from.x, o.to.x), y: Math.min(o.from.y, o.to.y), w: Math.abs(o.to.x - o.from.x), h: Math.abs(o.to.y - o.from.y) };
  const flipH = o.to.x < o.from.x;
  const flipV = o.to.y < o.from.y;
  const el = h(
    doc,
    "p:cxnSp",
    null,
    h(doc, "p:nvCxnSpPr", null, h(doc, "p:cNvPr", { id: slide.nextShapeId(), name, descr: o.alt }), h(doc, "p:cNvCxnSpPr"), h(doc, "p:nvPr")),
    h(doc, "p:spPr", null, xfrmNode(doc, box, 0, flipH, flipV), geometryNode(doc, "line", box), lineEl(doc, o.line ?? { color: "text", width: 1 })),
  );
  return { ...place(slide, el, o.toBack), id };
}

export interface PictureOptions extends NameOptions {
  box: Box;
  src: string;
  fit?: "cover" | "contain" | undefined;
  /** Which part of the image to keep when cropping (0..1, default centre). */
  focus?: { x: number; y: number } | undefined;
  radius?: number | undefined;
  geometry?: "rect" | "roundRect" | "ellipse" | undefined;
  opacity?: number | undefined;
  /** 1 = cover; larger values show a smaller window around `focus` (more pixels are embedded for it). */
  zoom?: number | undefined;
  rotation?: number | undefined;
  line?: LineInput | "none" | undefined;
  shadow?: ShadowInput | "none" | undefined;
  alt?: string | undefined;
  toBack?: boolean | undefined;
  /** Picture language: natural (default), mono, duotone or muted. Written as DrawingML effect, or into the pixels when the deck bakes effects. */
  treatment?: ImageTreatment | undefined;
  /** Origin and licence of the picture; stored in the deck and added to the alternative text. */
  credit?: ImageCredit | undefined;
}

const pct = (fraction: number) => Math.round(fraction * 100000);

/** DrawingML children of a:blip for a picture treatment (as found in Microsoft's own decks and templates). */
function treatmentEffects(doc: XmlDocument, treatment: ImageTreatment, dark: boolean): XmlElement[] {
  switch (treatment) {
    case "mono":
      return [h(doc, "a:grayscl")];
    case "duotone":
      return [
        h(doc, "a:duotone", null,
          dark ? h(doc, "a:prstClr", { val: "black" }) : h(doc, "a:schemeClr", { val: "accent1" }, h(doc, "a:shade", { val: 45000 }), h(doc, "a:satMod", { val: 135000 })),
          dark ? h(doc, "a:schemeClr", { val: "accent1" }) : h(doc, "a:prstClr", { val: "white" })),
      ];
    case "muted":
      return [h(doc, "a:lum", { bright: -10000, contrast: -10000 })];
    default:
      return [];
  }
}

/** Change words for treatments computed into the pixels (see pictureChanges in ops.ts for DrawingML effects). */
const BAKED_CHANGE: Record<ImageTreatment, string> = { natural: "", mono: "greyscale", duotone: "duotone", muted: "toned down" };

/**
 * Re-crop a picture inside its (possibly new) frame: "cover" for the frame's aspect, then `zoom` (1 = cover,
 * 2 = twice as close) around `focus` (0..1 in the image). Morph animates the crop, so this is the
 * "zoom inside the frame" move. `opacity` sets the picture's transparency (1 = opaque).
 */
export function setPictureFrame(slide: Slide, shape: ShapeRef, o: { zoom?: number | undefined; focus?: { x?: number | undefined; y?: number | undefined } | undefined; opacity?: number | undefined; recrop?: boolean }): void {
  const doc = slide.root.ownerDocument!;
  const blip = descendants(shape.el, "a:blip")[0];
  const blipFill = child(shape.el, "p:blipFill");
  if (!blip || !blipFill) throw new KontorError("not_a_picture", `${shape.id ?? shape.name} is not a picture`, "zoom, focus and opacity apply to pictures only; use fill { color, alpha } for shapes.");
  if (o.opacity !== undefined) {
    for (const old of children(blip, "a:alphaModFix")) old.parentNode?.removeChild(old);
    if (o.opacity < 1) { const fx = h(doc, "a:alphaModFix", { amt: pct(o.opacity) }); if (blip.firstChild) blip.insertBefore(fx, blip.firstChild); else blip.appendChild(fx); }
  }
  if (o.zoom === undefined && o.focus === undefined && !o.recrop) return;
  const rel = slide.deck.package.getRel(slide.part, blip.getAttribute("r:embed") ?? "");
  const info = rel?.partName ? sniffImage(slide.deck.package.getBytes(rel.partName)) : null;
  const xfrm = (() => { const x = descendants(shape.el, "a:xfrm")[0]; return x ? child(x, "a:ext") : null; })();
  if (!info || !xfrm) return;
  const boxW = Number(xfrm.getAttribute("cx"));
  const boxH = Number(xfrm.getAttribute("cy"));
  const fx = o.focus?.x ?? 0.5;
  const fy = o.focus?.y ?? 0.5;
  const c = coverCrop(info.width, info.height, boxW, boxH, fx, fy);
  const zoom = Math.max(1, o.zoom ?? 1);
  // Visible window in image fractions, centred on the focus point and kept inside the image.
  const win = (cut0: number, cut1: number, f: number) => {
    const size = (1 - cut0 - cut1) / zoom;
    const start = Math.min(Math.max(f - size / 2, 0), 1 - size);
    return zoom === 1 ? [cut0, cut1] : [start, 1 - start - size];
  };
  const [l, r] = win(c.l, c.r, fx);
  const [t, b] = win(c.t, c.b, fy);
  for (const old of children(blipFill, "a:srcRect")) old.parentNode?.removeChild(old);
  const rect = h(doc, "a:srcRect", { l: pct(l!) || undefined, t: pct(t!) || undefined, r: pct(r!) || undefined, b: pct(b!) || undefined });
  const stretch = child(blipFill, "a:stretch");
  if (stretch) blipFill.insertBefore(rect, stretch); else blipFill.appendChild(rect);
}

/** Add a picture. The image is never stretched: "cover" crops via a:srcRect, "contain" shrinks the frame. */
export function addPicture(slide: Slide, o: PictureOptions): ShapeRef & { id: string; box: Box } {
  slide.edit();
  const deck = slide.deck;
  const doc = slide.root.ownerDocument!;
  let image = loadImage(deck, o.src);
  const treatment = o.treatment ?? "natural";
  const bake = deck.bakeImageEffects && treatment !== "natural";
  // Embed at most twice the frame size in pixels (of the part that stays visible after cropping).
  const visible = o.fit === "contain" ? { w: 1, h: 1 } : (() => {
    const c = coverCrop(image.width, image.height, o.box.w, o.box.h, o.focus?.x, o.focus?.y);
    const z = Math.max(1, o.zoom ?? 1);
    return { w: (1 - c.l - c.r) / z, h: (1 - c.t - c.b) / z };
  })();
  const maxWidth = Math.min(2880, Math.max(64, Math.ceil(Math.max((o.box.w * 2) / visible.w, ((o.box.h * 2) / visible.h) * (image.width / image.height)))));
  if (image.ext !== "gif" && (image.width > maxWidth * 1.15 || bake)) {
    const tokens = deck.theme().tokens;
    const prepared = prepareForEmbed(image.bytes, {
      maxWidth,
      treatment: bake ? treatment : "natural",
      colors: tokens.dark ? { dark: "#000000", light: tokens.colors.accent1 } : { dark: "#" + mix(tokens.colors.accent1, "#000000", 0.55), light: "#FFFFFF" },
    });
    if (prepared.changed) {
      const info = sniffImage(prepared.bytes);
      if (info) image = { bytes: prepared.bytes, ...info };
    }
  }
  const mediaPart = ensureMediaPart(deck, image);
  // Baked treatments change the pixels themselves; the credit has to say so (CC BY: indicate changes).
  if (o.credit) deck.setCredit(mediaPart, bake ? { ...o.credit, changes: [...new Set([...(o.credit.changes ?? []), BAKED_CHANGE[treatment]])] } : o.credit);
  const existingRel = deck.package.getRels(slide.part).find((r) => r.type === REL.image && r.partName === mediaPart);
  const relId = existingRel?.id ?? deck.package.addRel(slide.part, REL.image, mediaPart);
  const { name, id } = nameForNewShape(slide, "image", o);
  const fit = o.fit ?? "cover";
  const box = fit === "contain" ? containBox(image.width, image.height, o.box) : o.box;
  const blip = h(doc, "a:blip", { "r:embed": relId }, o.opacity !== undefined && o.opacity < 1 ? h(doc, "a:alphaModFix", { amt: pct(o.opacity) }) : null);
  if (!bake) for (const fx of treatmentEffects(doc, treatment, deck.theme().tokens.dark)) blip.appendChild(fx);
  const blipFill = h(doc, "p:blipFill", null, blip);
  if (fit === "cover") {
    const c = coverCrop(image.width, image.height, box.w, box.h, o.focus?.x, o.focus?.y);
    if (c.l || c.t || c.r || c.b) blipFill.appendChild(h(doc, "a:srcRect", { l: pct(c.l) || undefined, t: pct(c.t) || undefined, r: pct(c.r) || undefined, b: pct(c.b) || undefined }));
  }
  blipFill.appendChild(h(doc, "a:stretch", null, h(doc, "a:fillRect")));
  const geometry = o.geometry ?? (o.radius ? "roundRect" : "rect");
  const spPr = h(doc, "p:spPr", null, xfrmNode(doc, box, o.rotation), geometryNode(doc, geometry, box, o.radius));
  if (o.line !== undefined) spPr.appendChild(lineEl(doc, o.line));
  if (o.shadow !== undefined) spPr.appendChild(shadowEl(doc, o.shadow));
  const el = h(
    doc,
    "p:pic",
    null,
    h(doc, "p:nvPicPr", null, h(doc, "p:cNvPr", { id: slide.nextShapeId(), name, descr: [o.alt, o.credit ? `Photo: ${o.credit.text}` : undefined].filter(Boolean).join(" \u2013 ") }), h(doc, "p:cNvPicPr", null, h(doc, "a:picLocks", { noChangeAspect: 1 })), h(doc, "p:nvPr")),
    blipFill,
    spPr,
  );
  const ref = { ...place(slide, el, o.toBack), id, box };
  if (o.zoom !== undefined && o.zoom > 1 && fit === "cover") setPictureFrame(slide, ref, { zoom: o.zoom, focus: o.focus });
  return ref;
}

// ── patching ───────────────────────────────────────────────────────────────

function propsEl(shape: ShapeRef, create: boolean): XmlElement | null {
  if (shape.kind === "graphicFrame") return null;
  const name = shape.kind === "grpSp" ? "p:grpSpPr" : "p:spPr";
  const existing = child(shape.el, name);
  if (existing || !create) return existing;
  return shape.el.insertBefore(h(shape.el.ownerDocument!, name), children(shape.el)[1] ?? null) as XmlElement;
}

const order = (shape: ShapeRef) => (shape.kind === "grpSp" ? ORDER.grpSpPr : ORDER.spPr);

export function setFill(shape: ShapeRef, fill: FillInput): void {
  const pr = propsEl(shape, true);
  if (!pr || shape.kind === "pic") throw new KontorError("unsupported", `cannot set a fill on a ${shape.kind}`);
  replaceChoice(pr, FILLS, fillEl(pr.ownerDocument!, fill), order(shape));
}

export function setLine(shape: ShapeRef, line: LineInput | "none"): void {
  const pr = propsEl(shape, true);
  if (!pr || shape.kind === "grpSp") throw new KontorError("unsupported", `cannot set an outline on a ${shape.kind}`);
  const doc = pr.ownerDocument!;
  const old = child(pr, "a:ln");
  if (line === "none" || !old) {
    replaceChoice(pr, ["a:ln"], lineEl(doc, line), ORDER.spPr);
    return;
  }
  // Patch the existing outline so unrelated settings (compound type, joins, extensions) survive.
  const fresh = lineEl(doc, { ...line, color: line.color ?? "text" });
  if (line.width !== undefined) old.setAttribute("w", fresh.getAttribute("w")!);
  if (line.cap !== undefined) setAttrs(old, { cap: line.cap === "round" ? "rnd" : "flat" });
  if (line.color !== undefined || child(old, "a:noFill")) replaceChoice(old, FILLS, child(fresh, "a:solidFill"), ORDER.ln);
  if (line.dash !== undefined) replaceChoice(old, ["a:prstDash", "a:custDash"], child(fresh, "a:prstDash"), ORDER.ln);
  if (line.head !== undefined) replaceChoice(old, ["a:headEnd"], child(fresh, "a:headEnd"), ORDER.ln);
  if (line.tail !== undefined) replaceChoice(old, ["a:tailEnd"], child(fresh, "a:tailEnd"), ORDER.ln);
}

export function setShadow(shape: ShapeRef, shadow: ShadowInput | "none"): void {
  const pr = propsEl(shape, true);
  if (!pr) throw new KontorError("unsupported", `cannot set a shadow on a ${shape.kind}`);
  replaceChoice(pr, ["a:effectLst", "a:effectDag"], shadowEl(pr.ownerDocument!, shadow), order(shape));
}

export function setRadius(shape: ShapeRef, radius: number): void {
  const pr = propsEl(shape, false);
  const geom = pr ? child(pr, "a:prstGeom") : null;
  const box = readXfrm(shape);
  if (!pr || !geom || !box) throw new KontorError("unsupported", "radius needs a shape with preset geometry and its own size");
  replaceChoice(pr, ["a:prstGeom"], geometryNode(pr.ownerDocument!, radius > 0 ? "roundRect" : "rect", box, radius), ORDER.spPr);
}

export function setBodyOptions(shape: ShapeRef, o: BodyOptions): void {
  const body = child(shape.el, "p:txBody");
  if (!body) throw new KontorError("no_text", `shape ${shape.id ?? shape.name} has no text body`);
  applyBodyOptions(ensureChild(body, "a:bodyPr", ORDER.txBody), o);
}

/** Change the stable id and/or the Morph flag of a shape. */
export function renameShape(slide: Slide, shape: ShapeRef, opts: { id?: string | undefined; morph?: boolean | undefined }): string {
  const id = opts.id !== undefined ? normalizeId(opts.id) : (shape.id ?? normalizeId(`${slide.key ?? "slide"}.shape${shape.shapeId}`));
  const clash = slide.shapes().find((s) => s.id === id && s.el !== shape.el);
  if (clash) throw new KontorError("duplicate_id", `id ${id} already exists on ${slide.label()}`);
  shape.nv.setAttribute("name", makeName(id, opts.morph ?? shape.morph));
  return id;
}

/** Relationship ids referenced anywhere in a subtree (r:embed, r:link, r:id, r:pict, …). */
export function referencedRelIds(el: XmlElement): Set<string> {
  const ids = new Set<string>();
  const visit = (e: XmlElement) => {
    for (const a of Array.from(e.attributes)) if (a.namespaceURI === "http://schemas.openxmlformats.org/officeDocument/2006/relationships") ids.add(a.value);
  };
  visit(el);
  descendants(el).forEach(visit);
  return ids;
}

/** Drop relationships of a slide that nothing in its XML references any more, and orphaned target parts. */
export function pruneRels(slide: Slide, candidates: Iterable<string>): void {
  const pkg = slide.deck.package;
  const used = referencedRelIds(slide.root);
  for (const relId of candidates) {
    if (used.has(relId)) continue;
    const rel = pkg.getRel(slide.part, relId);
    if (!rel || rel.type === REL.slideLayout || rel.type === REL.notesSlide) continue;
    pkg.removeRel(slide.part, relId);
    if (rel.partName) slide.deck.collectGarbage(rel.partName);
  }
}

/** z-order helpers. */
export function reorder(slide: Slide, shape: ShapeRef, where: "front" | "back" | "forward" | "backward"): void {
  const parent = shape.el.parentNode as XmlElement;
  const siblings = children(parent).filter((c) => toShapeRef(c));
  const i = siblings.indexOf(shape.el);
  const ext = child(parent, "p:extLst");
  if (where === "front") parent.insertBefore(shape.el, ext);
  else if (where === "back") {
    if (siblings[0] !== shape.el) parent.insertBefore(shape.el, siblings[0]!);
  } else if (where === "forward") {
    if (i < siblings.length - 1) parent.insertBefore(shape.el, siblings[i + 2] ?? ext);
  } else if (i > 0) parent.insertBefore(shape.el, siblings[i - 1]!);
}

/** Wrap top-level shapes in a group whose child coordinate space equals the slide's (so nothing moves). */
export function groupShapes(slide: Slide, shapes: ShapeRef[], opts: NameOptions): ShapeRef & { id: string } {
  slide.edit();
  const doc = slide.root.ownerDocument!;
  const tree = slide.spTree;
  if (shapes.length < 2) throw new KontorError("invalid_group", "a group needs at least two shapes");
  const boxes = shapes.map((s) => {
    if (s.el.parentNode !== tree) throw new KontorError("invalid_group", `shape ${s.id ?? s.name} is already inside a group`, "Only top-level shapes can be grouped.");
    const b = readXfrm(s);
    if (!b) throw new KontorError("invalid_group", `shape ${s.id ?? s.name} has no own geometry`);
    return b;
  });
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w));
  const b = Math.max(...boxes.map((bb) => bb.y + bb.h));
  const { name, id } = nameForNewShape(slide, "group", opts);
  const off = { x: ptToEmu(x), y: ptToEmu(y) };
  const ext = { cx: ptToEmu(r - x), cy: ptToEmu(b - y) };
  const grp = h(
    doc,
    "p:grpSp",
    null,
    h(doc, "p:nvGrpSpPr", null, h(doc, "p:cNvPr", { id: slide.nextShapeId(), name }), h(doc, "p:cNvGrpSpPr"), h(doc, "p:nvPr")),
    h(doc, "p:grpSpPr", null, h(doc, "a:xfrm", null, h(doc, "a:off", off), h(doc, "a:ext", ext), h(doc, "a:chOff", off), h(doc, "a:chExt", ext))),
  );
  // The group takes the z-position of its top-most member; members keep their relative order.
  const ordered = children(tree).filter((c) => shapes.some((s) => s.el === c));
  const top = ordered[ordered.length - 1]!;
  tree.insertBefore(grp, top.nextSibling);
  for (const el of ordered) grp.appendChild(el);
  return { ...toShapeRef(grp)!, id };
}

/** Dissolve a group, mapping child geometry back into the parent's coordinate space. */
export function ungroupShape(slide: Slide, group: ShapeRef): ShapeRef[] {
  slide.edit();
  if (group.kind !== "grpSp") throw new KontorError("invalid_group", `shape ${group.id ?? group.name} is not a group`);
  const x = xfrmEl(group);
  const num = (el: XmlElement | null, a: string, d = 0) => Number(el?.getAttribute(a) ?? d);
  const off = x ? child(x, "a:off") : null;
  const ext = x ? child(x, "a:ext") : null;
  const chOff = x ? child(x, "a:chOff") : null;
  const chExt = x ? child(x, "a:chExt") : null;
  const sx = chExt && num(chExt, "cx") ? num(ext, "cx") / num(chExt, "cx") : 1;
  const sy = chExt && num(chExt, "cy") ? num(ext, "cy") / num(chExt, "cy") : 1;
  const parent = group.el.parentNode as XmlElement;
  const out: ShapeRef[] = [];
  for (const el of children(group.el)) {
    const ref = toShapeRef(el);
    if (!ref) continue;
    const cx = xfrmEl(ref);
    const cOff = cx ? child(cx, "a:off") : null;
    const cExt = cx ? child(cx, "a:ext") : null;
    if (cOff && cExt && x) {
      cOff.setAttribute("x", String(Math.round(num(off, "x") + (num(cOff, "x") - num(chOff, "x")) * sx)));
      cOff.setAttribute("y", String(Math.round(num(off, "y") + (num(cOff, "y") - num(chOff, "y")) * sy)));
      cExt.setAttribute("cx", String(Math.round(num(cExt, "cx") * sx)));
      cExt.setAttribute("cy", String(Math.round(num(cExt, "cy") * sy)));
    }
    parent.insertBefore(el, group.el);
    out.push(toShapeRef(el)!);
  }
  parent.removeChild(group.el);
  return out;
}

/** Compact, JSON-friendly box. */
export function boxOut(b: Box): Box {
  return { x: round2(b.x), y: round2(b.y), w: round2(b.w), h: round2(b.h) };
}

export function describeIds(shapes: ShapeRef[]): string {
  return listSome(shapes.map((s) => s.id ?? `#${s.shapeId}`));
}

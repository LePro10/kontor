/** Icons: a tiny SVG-to-DrawingML converter for stroke icon sets (Lucide, Tabler) and SVG pictures with PNG fallback. */
import { KontorError, ptToEmu } from "@kontor/core";
import { NS, REL, child, children, h, type XmlDocument, type XmlElement } from "@kontor/opc";
import { fillEl, lineEl } from "./color.js";
import { toShapeRef, type ShapeRef, type Slide } from "./deck.js";
import { containBox, sniffImage } from "./image.js";
import { nameForNewShape, type Box } from "./shapes.js";

export type Segment = { type: "M" | "L"; x: number; y: number } | { type: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number } | { type: "Z" };

export interface SvgPath {
  filled: boolean;
  segments: Segment[];
}

export interface SvgIcon {
  viewBox: { x: number; y: number; w: number; h: number };
  strokeWidth: number;
  paths: SvgPath[];
}

// ── path data ──────────────────────────────────────────────────────────────

const NUM = /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
const PARAMS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Endpoint-to-centre arc conversion (SVG spec F.6.5), emitted as cubic Béziers of at most 90 degrees. */
function arcToCubics(x0: number, y0: number, rxIn: number, ryIn: number, rotDeg: number, large: boolean, sweep: boolean, x: number, y: number): Segment[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if ((x0 === x && y0 === y) ) return [];
  if (rx === 0 || ry === 0) return [{ type: "L", x, y }];
  const phi = (rotDeg * Math.PI) / 180;
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const x1p = cosP * dx + sinP * dy;
  const y1p = -sinP * dx + cosP * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let coef = den === 0 ? 0 : Math.sqrt(Math.max(0, num / den));
  if (large === sweep) coef = -coef;
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cosP * cxp - sinP * cyp + (x0 + x) / 2;
  const cy = sinP * cxp + cosP * cyp + (y0 + y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;
  const theta1 = ang(1, 0, ux, uy);
  let delta = ang(ux, uy, vx, vy);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / n;
  const k = (4 / 3) * Math.tan(step / 4);
  const out: Segment[] = [];
  const point = (t: number) => ({ cos: Math.cos(t), sin: Math.sin(t) });
  for (let i = 0; i < n; i++) {
    const a = theta1 + i * step;
    const b = a + step;
    const pa = point(a);
    const pb = point(b);
    const map = (px: number, py: number) => ({ x: cosP * rx * px - sinP * ry * py + cx, y: sinP * rx * px + cosP * ry * py + cy });
    const c1 = map(pa.cos - k * pa.sin, pa.sin + k * pa.cos);
    const c2 = map(pb.cos + k * pb.sin, pb.sin - k * pb.cos);
    const end = i === n - 1 ? { x, y } : map(pb.cos, pb.sin);
    out.push({ type: "C", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: end.x, y: end.y });
  }
  return out;
}

/** Parse SVG path data into absolute M/L/C/Z segments. */
export function parsePathData(d: string): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrl: { x: number; y: number; kind: "C" | "Q" } | null = null;
  const bad = (m: string) => new KontorError("invalid_svg", `invalid path data: ${m}`, "Use a path from Lucide or Tabler (absolute/relative M L H V C S Q T A Z).");
  const readNum = (): number => {
    const m = NUM.exec(d.slice(i));
    if (!m) throw bad(`number expected at offset ${i}`);
    i += m[0].length;
    return Number(m[1]);
  };
  const readFlag = (): boolean => {
    while (i < d.length && /[\s,]/.test(d[i]!)) i++;
    const c = d[i];
    if (c !== "0" && c !== "1") throw bad(`arc flag expected at offset ${i}`);
    i++;
    return c === "1";
  };
  const hasNum = () => NUM.test(d.slice(i));
  const skipWs = () => {
    while (i < d.length && /[\s,]/.test(d[i]!)) i++;
  };
  let cmd = "";
  let first = true;
  for (;;) {
    skipWs();
    if (i >= d.length) break;
    const ch = d[i]!;
    if (/[a-zA-Z]/.test(ch)) {
      if (!(ch.toUpperCase() in PARAMS)) throw bad(`unknown command ${ch}`);
      cmd = ch;
      i++;
    } else if (!cmd || !hasNum() || PARAMS[cmd.toUpperCase()] === 0) throw bad(`unexpected '${ch}' at offset ${i}`);
    if (first && cmd.toUpperCase() !== "M") throw bad("path must start with M");
    first = false;
    const rel = cmd === cmd.toUpperCase() ? false : true;
    const up = cmd.toUpperCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    if (up === "Z") {
      out.push({ type: "Z" });
      cx = sx;
      cy = sy;
      lastCtrl = null;
      continue;
    }
    if (up === "M") {
      const x = readNum() + ox;
      const y = readNum() + oy;
      out.push({ type: "M", x, y });
      cx = sx = x;
      cy = sy = y;
      cmd = rel ? "l" : "L"; // implicit repeats are lineto
      lastCtrl = null;
    } else if (up === "L") {
      const x = readNum() + ox;
      const y = readNum() + oy;
      out.push({ type: "L", x, y });
      cx = x;
      cy = y;
      lastCtrl = null;
    } else if (up === "H") {
      cx = readNum() + ox;
      out.push({ type: "L", x: cx, y: cy });
      lastCtrl = null;
    } else if (up === "V") {
      cy = readNum() + oy;
      out.push({ type: "L", x: cx, y: cy });
      lastCtrl = null;
    } else if (up === "C" || up === "S") {
      let x1: number;
      let y1: number;
      if (up === "C") {
        x1 = readNum() + ox;
        y1 = readNum() + oy;
      } else if (lastCtrl?.kind === "C") {
        x1 = 2 * cx - lastCtrl.x;
        y1 = 2 * cy - lastCtrl.y;
      } else {
        x1 = cx;
        y1 = cy;
      }
      const x2 = readNum() + ox;
      const y2 = readNum() + oy;
      const x = readNum() + ox;
      const y = readNum() + oy;
      out.push({ type: "C", x1, y1, x2, y2, x, y });
      lastCtrl = { x: x2, y: y2, kind: "C" };
      cx = x;
      cy = y;
    } else if (up === "Q" || up === "T") {
      let qx: number;
      let qy: number;
      if (up === "Q") {
        qx = readNum() + ox;
        qy = readNum() + oy;
      } else if (lastCtrl?.kind === "Q") {
        qx = 2 * cx - lastCtrl.x;
        qy = 2 * cy - lastCtrl.y;
      } else {
        qx = cx;
        qy = cy;
      }
      const x = readNum() + ox;
      const y = readNum() + oy;
      out.push({ type: "C", x1: cx + (2 / 3) * (qx - cx), y1: cy + (2 / 3) * (qy - cy), x2: x + (2 / 3) * (qx - x), y2: y + (2 / 3) * (qy - y), x, y });
      lastCtrl = { x: qx, y: qy, kind: "Q" };
      cx = x;
      cy = y;
    } else {
      const rx = readNum();
      const ry = readNum();
      const rot = readNum();
      const large = readFlag();
      const sweep = readFlag();
      const x = readNum() + ox;
      const y = readNum() + oy;
      out.push(...arcToCubics(cx, cy, rx, ry, rot, large, sweep, x, y));
      cx = x;
      cy = y;
      lastCtrl = null;
    }
  }
  return out;
}

// ── elements ───────────────────────────────────────────────────────────────

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]!] = m[2] ?? m[3] ?? "";
  return out;
}

function ellipseSegments(cx: number, cy: number, rx: number, ry: number): Segment[] {
  return [{ type: "M", x: cx + rx, y: cy }, ...arcToCubics(cx + rx, cy, rx, ry, 0, false, true, cx, cy + ry), ...arcToCubics(cx, cy + ry, rx, ry, 0, false, true, cx - rx, cy), ...arcToCubics(cx - rx, cy, rx, ry, 0, false, true, cx, cy - ry), ...arcToCubics(cx, cy - ry, rx, ry, 0, false, true, cx + rx, cy), { type: "Z" }];
}

function rectSegments(x: number, y: number, w: number, hh: number, rxIn: number | undefined, ryIn: number | undefined): Segment[] {
  let rx = rxIn ?? ryIn ?? 0;
  let ry = ryIn ?? rxIn ?? 0;
  rx = Math.min(Math.max(rx, 0), w / 2);
  ry = Math.min(Math.max(ry, 0), hh / 2);
  if (rx === 0 || ry === 0) return [{ type: "M", x, y }, { type: "L", x: x + w, y }, { type: "L", x: x + w, y: y + hh }, { type: "L", x, y: y + hh }, { type: "Z" }];
  const a = (x0: number, y0: number, x1: number, y1: number) => arcToCubics(x0, y0, rx, ry, 0, false, true, x1, y1);
  return [
    { type: "M", x: x + rx, y },
    { type: "L", x: x + w - rx, y },
    ...a(x + w - rx, y, x + w, y + ry),
    { type: "L", x: x + w, y: y + hh - ry },
    ...a(x + w, y + hh - ry, x + w - rx, y + hh),
    { type: "L", x: x + rx, y: y + hh },
    ...a(x + rx, y + hh, x, y + hh - ry),
    { type: "L", x, y: y + ry },
    ...a(x, y + ry, x + rx, y),
    { type: "Z" },
  ];
}

function points(s: string | undefined): [number, number][] {
  const nums = (s ?? "").match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g)?.map(Number) ?? [];
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i]!, nums[i + 1]!]);
  return out;
}

/** Parse a Lucide/Tabler style stroke icon into absolute path segments. */
export function parseSvgIcon(svg: string): SvgIcon {
  const root = /<svg\b([^>]*)>/i.exec(svg);
  if (!root) throw new KontorError("invalid_svg", "no <svg> element found", "Pass the full SVG markup of one icon.");
  const ra = attrs(root[1]!);
  const vb = (ra.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  let viewBox = { x: 0, y: 0, w: 24, h: 24 };
  if (vb.length === 4 && vb.every((n) => Number.isFinite(n)) && vb[2]! > 0 && vb[3]! > 0) viewBox = { x: vb[0]!, y: vb[1]!, w: vb[2]!, h: vb[3]! };
  else if (ra.width && ra.height && Number.parseFloat(ra.width) > 0 && Number.parseFloat(ra.height) > 0) viewBox = { x: 0, y: 0, w: Number.parseFloat(ra.width), h: Number.parseFloat(ra.height) };
  const strokeWidth = ra["stroke-width"] !== undefined && Number.isFinite(Number(ra["stroke-width"])) ? Number(ra["stroke-width"]) : 2;
  const rootFilled = ra.fill === "currentColor";

  const paths: SvgPath[] = [];
  for (const m of svg.slice(root.index + root[0].length).matchAll(/<(path|circle|ellipse|rect|line|polyline|polygon)\b([^>]*?)\/?>/gi)) {
    const tag = m[1]!.toLowerCase();
    const a = attrs(m[2]!);
    const fillAttr = a.fill ?? (rootFilled ? "currentColor" : "none");
    if ((a.stroke === "none" || (a.stroke === undefined && ra.stroke === "none")) && fillAttr === "none") continue;
    const n = (k: string) => (a[k] === undefined ? 0 : Number.parseFloat(a[k]!));
    const opt = (k: string) => (a[k] === undefined ? undefined : Number.parseFloat(a[k]!));
    let segments: Segment[] = [];
    if (tag === "path") segments = parsePathData(a.d ?? "");
    else if (tag === "circle") segments = n("r") > 0 ? ellipseSegments(n("cx"), n("cy"), n("r"), n("r")) : [];
    else if (tag === "ellipse") segments = n("rx") > 0 && n("ry") > 0 ? ellipseSegments(n("cx"), n("cy"), n("rx"), n("ry")) : [];
    else if (tag === "rect") segments = n("width") > 0 && n("height") > 0 ? rectSegments(n("x"), n("y"), n("width"), n("height"), opt("rx"), opt("ry")) : [];
    else if (tag === "line") segments = [{ type: "M", x: n("x1"), y: n("y1") }, { type: "L", x: n("x2"), y: n("y2") }];
    else {
      const pts = points(a.points);
      segments = pts.map(([x, y], idx): Segment => ({ type: idx === 0 ? "M" : "L", x, y }));
      if (tag === "polygon" && segments.length) segments.push({ type: "Z" });
    }
    if (segments.length) paths.push({ filled: fillAttr === "currentColor", segments });
  }
  if (!paths.length) throw new KontorError("invalid_svg", "the SVG has no drawable content", "Supported elements: path, circle, ellipse, rect, line, polyline, polygon.");
  return { viewBox, strokeWidth, paths };
}

// ── DrawingML ──────────────────────────────────────────────────────────────

const SPACE = 1000;

/** `a:custGeom` for the icon; path space is viewBox x 1000, stroked and filled sub-paths in separate `a:path`s. */
export function iconGeometry(doc: XmlDocument, icon: SvgIcon): XmlElement {
  const { viewBox: vb } = icon;
  const w = Math.round(vb.w * SPACE);
  const hh = Math.round(vb.h * SPACE);
  const px = (v: number) => Math.round((v - vb.x) * SPACE);
  const py = (v: number) => Math.round((v - vb.y) * SPACE);
  const pt = (x: number, y: number) => h(doc, "a:pt", { x: px(x), y: py(y) });
  const build = (list: SvgPath[], attrsOf: Record<string, string | number>) => {
    const el = h(doc, "a:path", { w, h: hh, ...attrsOf });
    for (const p of list) {
      for (const s of p.segments) {
        if (s.type === "M") el.appendChild(h(doc, "a:moveTo", null, pt(s.x, s.y)));
        else if (s.type === "L") el.appendChild(h(doc, "a:lnTo", null, pt(s.x, s.y)));
        else if (s.type === "C") el.appendChild(h(doc, "a:cubicBezTo", null, pt(s.x1, s.y1), pt(s.x2, s.y2), pt(s.x, s.y)));
        else el.appendChild(h(doc, "a:close"));
      }
    }
    return el;
  };
  const stroked = icon.paths.filter((p) => !p.filled);
  const filled = icon.paths.filter((p) => p.filled);
  const pathLst = h(doc, "a:pathLst");
  if (stroked.length) pathLst.appendChild(build(stroked, { fill: "none" }));
  if (filled.length) pathLst.appendChild(build(filled, { stroke: 0 }));
  return h(doc, "a:custGeom", null, h(doc, "a:avLst"), h(doc, "a:gdLst"), h(doc, "a:ahLst"), h(doc, "a:cxnLst"), h(doc, "a:rect", { l: "0", t: "0", r: "r", b: "b" }), pathLst);
}

function xfrmNode(doc: XmlDocument, box: Box, rotation?: number): XmlElement {
  return h(
    doc,
    "a:xfrm",
    { rot: rotation ? Math.round((((rotation % 360) + 360) % 360) * 60000) : undefined },
    h(doc, "a:off", { x: ptToEmu(box.x), y: ptToEmu(box.y) }),
    h(doc, "a:ext", { cx: Math.max(0, ptToEmu(box.w)), cy: Math.max(0, ptToEmu(box.h)) }),
  );
}

function place(slide: Slide, el: XmlElement): ShapeRef {
  slide.spTree.insertBefore(el, child(slide.spTree, "p:extLst"));
  return toShapeRef(el)!;
}

export interface IconOptions {
  box: Box;
  svg: string;
  /** Theme role or hex colour; default "text". */
  color?: string | undefined;
  /** Stroke width in points; default: the icon's own stroke scaled to the box. */
  strokeWidth?: number | undefined;
  id?: string | undefined;
  morphKey?: string | undefined;
  alt?: string | undefined;
  rotation?: number | undefined;
}

/** Add an icon as a native freeform shape (recolourable, scalable, editable in PowerPoint). */
export function addIcon(slide: Slide, o: IconOptions): ShapeRef & { id: string } {
  const icon = parseSvgIcon(o.svg);
  slide.edit();
  const doc = slide.root.ownerDocument!;
  const { name, id } = nameForNewShape(slide, "icon", o);
  const side = Math.min(o.box.w, o.box.h);
  const box: Box = { x: o.box.x + (o.box.w - side) / 2, y: o.box.y + (o.box.h - side) / 2, w: side, h: side };
  // Keep the icon's aspect ratio inside the square.
  const aspect = icon.viewBox.w / icon.viewBox.h;
  if (aspect > 1) {
    box.h = side / aspect;
    box.y = o.box.y + (o.box.h - box.h) / 2;
  } else if (aspect < 1) {
    box.w = side * aspect;
    box.x = o.box.x + (o.box.w - box.w) / 2;
  }
  const color = o.color ?? "text";
  const width = o.strokeWidth ?? (box.w * icon.strokeWidth) / icon.viewBox.w;
  const anyFilled = icon.paths.some((p) => p.filled);
  const onlyFilled = icon.paths.every((p) => p.filled);
  const ln = onlyFilled ? lineEl(doc, "none") : lineEl(doc, { color, width, cap: "round" });
  if (!onlyFilled) ln.appendChild(h(doc, "a:round"));
  const spPr = h(doc, "p:spPr", null, xfrmNode(doc, box, o.rotation), iconGeometry(doc, icon), anyFilled ? fillEl(doc, color) : fillEl(doc, "none"), ln);
  const el = h(
    doc,
    "p:sp",
    null,
    h(doc, "p:nvSpPr", null, h(doc, "p:cNvPr", { id: slide.nextShapeId(), name, descr: o.alt }), h(doc, "p:cNvSpPr"), h(doc, "p:nvPr")),
    spPr,
  );
  return { ...place(slide, el), id };
}

export interface SvgPictureOptions {
  box: Box;
  svg: Uint8Array | string;
  /** PNG fallback for viewers without SVG support. */
  png: Uint8Array;
  id?: string | undefined;
  morphKey?: string | undefined;
  alt?: string | undefined;
}

const SVG_BLIP_URI = "{96DAC541-7B7A-43D3-8B79-37D633B846F1}";
const NS_ASVG = "http://schemas.microsoft.com/office/drawing/2016/SVG/main";

/** Add an SVG picture (Office 2016+) with a PNG fallback; the picture keeps the PNG's aspect ratio inside the box. */
export function addSvgPicture(slide: Slide, o: SvgPictureOptions): ShapeRef & { id: string } {
  const info = sniffImage(o.png);
  if (!info || info.ext !== "png" || !info.width || !info.height) throw new KontorError("unsupported_image", "the PNG fallback is not a valid PNG");
  const svgBytes = typeof o.svg === "string" ? new TextEncoder().encode(o.svg) : o.svg;
  slide.edit();
  const deck = slide.deck;
  const pkg = deck.package;
  const doc = slide.root.ownerDocument!;
  const pngPart = pkg.nextPartName("/ppt/media/image%d.png");
  pkg.addPart(pngPart, o.png, "image/png", { asDefault: true });
  const svgPart = pkg.nextPartName("/ppt/media/image%d.svg");
  pkg.addPart(svgPart, svgBytes, "image/svg+xml", { asDefault: true });
  const pngRel = pkg.addRel(slide.part, REL.image, pngPart);
  const svgRel = pkg.addRel(slide.part, REL.image, svgPart);
  const { name, id } = nameForNewShape(slide, "icon", o);
  const box = containBox(info.width, info.height, o.box);

  const svgBlip = doc.createElementNS(NS_ASVG, "asvg:svgBlip");
  svgBlip.setAttributeNS(NS.r, "r:embed", svgRel);
  const blip = h(doc, "a:blip", { "r:embed": pngRel }, h(doc, "a:extLst", null, h(doc, "a:ext", { uri: SVG_BLIP_URI }, svgBlip)));
  const el = h(
    doc,
    "p:pic",
    null,
    h(doc, "p:nvPicPr", null, h(doc, "p:cNvPr", { id: slide.nextShapeId(), name, descr: o.alt ?? "" }), h(doc, "p:cNvPicPr", null, h(doc, "a:picLocks", { noChangeAspect: 1 })), h(doc, "p:nvPr")),
    h(doc, "p:blipFill", null, blip, h(doc, "a:stretch", null, h(doc, "a:fillRect"))),
    h(doc, "p:spPr", null, xfrmNode(doc, box), h(doc, "a:prstGeom", { prst: "rect" }, h(doc, "a:avLst"))),
  );
  return { ...place(slide, el), id };
}

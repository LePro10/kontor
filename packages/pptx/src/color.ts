/** Colors, fills, lines and shadows as DrawingML, plus reading them back for lint/inspect. */
import { KontorError, mix, normalizeHex, ptToEmu } from "@kontor/core";
import { child, children, h, is, type XmlDocument, type XmlElement } from "@kontor/opc";
import type { Deck } from "./deck.js";

/** Role names an agent may use instead of hex values; they map to theme scheme slots. */
export const ROLE_TO_SCHEME: Record<string, string> = {
  bg: "bg1",
  text: "tx1",
  surface: "bg2",
  muted: "tx2",
  accent1: "accent1",
  accent2: "accent2",
  accent3: "accent3",
  accent4: "accent4",
  accent5: "accent5",
  accent6: "accent6",
  link: "hlink",
};

const NAMED: Record<string, string> = { white: "FFFFFF", black: "000000" };

export function isColor(value: string): boolean {
  return value in ROLE_TO_SCHEME || value in NAMED || normalizeHex(value) !== null;
}

/** Build the color element; theme roles become a:schemeClr so re-theming in PowerPoint keeps working. */
export function colorEl(doc: XmlDocument, color: string, alpha?: number): XmlElement {
  const a = alpha !== undefined && alpha < 1 ? h(doc, "a:alpha", { val: Math.round(Math.max(0, alpha) * 100000) }) : null;
  const scheme = ROLE_TO_SCHEME[color];
  if (scheme) return h(doc, "a:schemeClr", { val: scheme }, a);
  const hex = NAMED[color] ?? normalizeHex(color);
  if (!hex) throw new KontorError("invalid_color", `invalid color "${color}": use a theme role (${Object.keys(ROLE_TO_SCHEME).join(", ")}) or hex "#RRGGBB"`);
  return h(doc, "a:srgbClr", { val: hex }, a);
}

export function solidFill(doc: XmlDocument, color: string, alpha?: number): XmlElement {
  return h(doc, "a:solidFill", null, colorEl(doc, color, alpha));
}

export interface GradientInput {
  angle: number;
  stops: { pos: number; color: string; alpha?: number | undefined }[];
}

export type FillInput = string | { color: string; alpha?: number | undefined } | { gradient: GradientInput };

export function fillEl(doc: XmlDocument, fill: FillInput): XmlElement {
  if (fill === "none") return h(doc, "a:noFill");
  if (typeof fill === "string") return solidFill(doc, fill);
  if ("gradient" in fill) {
    const g = fill.gradient;
    const stops = [...g.stops].sort((x, y) => x.pos - y.pos).map((s) => h(doc, "a:gs", { pos: Math.round(s.pos * 100000) }, colorEl(doc, s.color, s.alpha)));
    const ang = Math.round((((g.angle % 360) + 360) % 360) * 60000);
    return h(doc, "a:gradFill", { rotWithShape: 1 }, h(doc, "a:gsLst", null, stops), h(doc, "a:lin", { ang, scaled: 0 }));
  }
  return solidFill(doc, fill.color, fill.alpha);
}

export interface LineInput {
  color?: string | undefined;
  alpha?: number | undefined;
  /** Width in points. */
  width?: number | undefined;
  dash?: "solid" | "dash" | "dot" | "dashDot" | undefined;
  cap?: "flat" | "round" | undefined;
  head?: "none" | "arrow" | "triangle" | "oval" | undefined;
  tail?: "none" | "arrow" | "triangle" | "oval" | undefined;
}

const DASH: Record<string, string> = { solid: "solid", dash: "dash", dot: "sysDot", dashDot: "dashDot" };

export function lineEl(doc: XmlDocument, line: LineInput | "none"): XmlElement {
  if (line === "none") return h(doc, "a:ln", null, h(doc, "a:noFill"));
  const end = (tag: string, type?: string) => (type ? h(doc, tag, { type, w: "med", len: "med" }) : null);
  return h(
    doc,
    "a:ln",
    { w: ptToEmu(line.width ?? 1), cap: line.cap === "round" ? "rnd" : undefined },
    solidFill(doc, line.color ?? "text", line.alpha),
    line.dash && line.dash !== "solid" ? h(doc, "a:prstDash", { val: DASH[line.dash] }) : null,
    end("a:headEnd", line.head),
    end("a:tailEnd", line.tail),
  );
}

export interface ShadowInput {
  color?: string | undefined;
  alpha?: number | undefined;
  /** Blur radius, distance in points; angle in degrees (90 = straight down). */
  blur?: number | undefined;
  distance?: number | undefined;
  angle?: number | undefined;
}

export function shadowEl(doc: XmlDocument, shadow: ShadowInput | "none"): XmlElement {
  if (shadow === "none") return h(doc, "a:effectLst");
  return h(
    doc,
    "a:effectLst",
    null,
    h(
      doc,
      "a:outerShdw",
      { blurRad: ptToEmu(shadow.blur ?? 18), dist: ptToEmu(shadow.distance ?? 6), dir: Math.round((shadow.angle ?? 90) * 60000), algn: "ctr", rotWithShape: 0 },
      colorEl(doc, shadow.color ?? "#000000", shadow.alpha ?? 0.18),
    ),
  );
}

export interface ReadColor {
  hex: string;
  /** 0..1 */
  alpha: number;
}

/** Resolve a color element (a:srgbClr, a:schemeClr, a:sysClr, a:prstClr) including the common luminance transforms. */
export function readColorEl(deck: Deck, el: XmlElement | null | undefined): ReadColor | null {
  if (!el) return null;
  let hex: string | null = null;
  if (is(el, "a:srgbClr")) hex = normalizeHex(el.getAttribute("val") ?? "");
  else if (is(el, "a:schemeClr")) hex = deck.schemeColor(el.getAttribute("val") ?? "");
  else if (is(el, "a:sysClr")) hex = normalizeHex(el.getAttribute("lastClr") ?? "");
  else if (is(el, "a:prstClr")) hex = { white: "FFFFFF", black: "000000" }[el.getAttribute("val") ?? ""] ?? null;
  if (!hex) return null;
  let alpha = 1;
  for (const mod of children(el)) {
    const v = Number(mod.getAttribute("val") ?? 100000) / 100000;
    switch (mod.localName) {
      case "alpha":
        alpha = v;
        break;
      case "lumMod":
      case "shade":
        hex = mix("000000", hex, v);
        break;
      case "lumOff":
      case "tint":
        hex = mod.localName === "tint" ? mix("FFFFFF", hex, v) : mix(hex, "FFFFFF", v);
        break;
    }
  }
  return { hex, alpha };
}

export type ReadFill = { type: "none" } | { type: "solid"; hex: string; alpha: number } | { type: "gradient"; stops: ReadColor[] } | { type: "image" } | { type: "other" };

/** Read the fill of an element that owns fill children (p:spPr, a:tcPr, p:bgPr, a:rPr). Null = not specified. */
export function readFill(deck: Deck, owner: XmlElement | null | undefined): ReadFill | null {
  if (!owner) return null;
  if (child(owner, "a:noFill")) return { type: "none" };
  const solid = child(owner, "a:solidFill");
  if (solid) {
    const c = readColorEl(deck, children(solid)[0]);
    return c ? { type: "solid", ...c } : { type: "other" };
  }
  const grad = child(owner, "a:gradFill");
  if (grad) {
    const stops = children(child(grad, "a:gsLst") ?? grad, "a:gs").map((gs) => readColorEl(deck, children(gs)[0])).filter((c): c is ReadColor => !!c);
    return { type: "gradient", stops };
  }
  if (child(owner, "a:blipFill")) return { type: "image" };
  if (child(owner, "a:pattFill") || child(owner, "a:grpFill")) return { type: "other" };
  return null;
}

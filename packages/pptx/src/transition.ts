/**
 * Slide transitions. Classic ones are plain p:transition; a custom duration needs the p14
 * attribute and Morph the p159 element, both wrapped in mc:AlternateContent with a fallback
 * for older consumers - exactly the shape PowerPoint writes.
 */
import { KontorError } from "@kontor/core";
import { NS, children, descendants, h, insertInOrder, is, remove, type XmlElement } from "@kontor/opc";
import type { Slide } from "./deck.js";
import { ORDER } from "./order.js";

export const TRANSITION_TYPES = ["none", "fade", "push", "wipe", "cut", "morph"] as const;
export type TransitionType = (typeof TRANSITION_TYPES)[number];

export interface TransitionSpec {
  type: TransitionType;
  /** Milliseconds. */
  duration?: number | undefined;
  /** Direction of movement for push/wipe. */
  direction?: "left" | "right" | "up" | "down" | undefined;
  /** Morph granularity. */
  morphBy?: "object" | "word" | "char" | undefined;
  /** Fade through black. */
  throughBlack?: boolean | undefined;
  /** Auto-advance after this many milliseconds. */
  advanceAfter?: number | undefined;
  /** Whether a click advances the slide (default true). */
  advanceOnClick?: boolean | undefined;
}

const DIR: Record<string, string> = { left: "l", right: "r", up: "u", down: "d" };
const DIR_BACK: Record<string, string> = { l: "left", r: "right", u: "up", d: "down" };

function existingTransitionNodes(root: XmlElement): XmlElement[] {
  return children(root).filter((c) => is(c, "p:transition") || (is(c, "mc:AlternateContent") && descendants(c, "p:transition").length > 0));
}

export function clearTransition(slide: Slide): boolean {
  const nodes = existingTransitionNodes(slide.root);
  if (nodes.length === 0) return false;
  slide.edit();
  nodes.forEach(remove);
  return true;
}

export function setTransition(slide: Slide, spec: TransitionSpec): void {
  const root = slide.edit();
  const doc = root.ownerDocument!;
  existingTransitionNodes(root).forEach(remove);
  if (spec.type === "none") return;
  if (spec.duration !== undefined && spec.duration <= 0) throw new KontorError("invalid_args", "transition duration must be positive (milliseconds)");

  const duration = spec.type === "morph" ? Math.round(spec.duration ?? 2000) : spec.duration !== undefined ? Math.round(spec.duration) : undefined;
  // Legacy speed attribute for consumers that ignore p14:dur.
  const spd = duration === undefined ? undefined : duration >= 1000 ? "slow" : duration >= 600 ? "med" : "fast";
  const common = {
    spd: spd === "fast" ? undefined : spd, // "fast" is the schema default and PowerPoint omits it
    advClick: spec.advanceOnClick === false ? 0 : undefined,
    advTm: spec.advanceAfter !== undefined ? Math.round(spec.advanceAfter) : undefined,
  };
  const classic = (): XmlElement => {
    switch (spec.type) {
      case "push":
        return h(doc, "p:push", { dir: spec.direction && spec.direction !== "left" ? DIR[spec.direction] : undefined });
      case "wipe":
        return h(doc, "p:wipe", { dir: spec.direction && spec.direction !== "left" ? DIR[spec.direction] : undefined });
      case "cut":
        return h(doc, "p:cut");
      default:
        return h(doc, "p:fade", { thruBlk: spec.throughBlack ? 1 : undefined });
    }
  };

  let node: XmlElement;
  if (spec.type === "morph") {
    const option = { object: "byObject", word: "byWord", char: "byChar" }[spec.morphBy ?? "object"];
    const rich = h(doc, "p:transition", { ...common, "xmlns:p14": NS.p14, "p14:dur": duration }, h(doc, "p159:morph", { option }));
    node = h(
      doc,
      "mc:AlternateContent",
      { "xmlns:mc": NS.mc },
      h(doc, "mc:Choice", { "xmlns:p159": NS.p159, Requires: "p159" }, rich),
      // Consumers without Morph (older PowerPoint, most third-party viewers) show a fade instead.
      h(doc, "mc:Fallback", null, h(doc, "p:transition", common, h(doc, "p:fade"))),
    );
  } else if (duration !== undefined) {
    node = h(
      doc,
      "mc:AlternateContent",
      { "xmlns:mc": NS.mc },
      h(doc, "mc:Choice", { "xmlns:p14": NS.p14, Requires: "p14" }, h(doc, "p:transition", { ...common, "p14:dur": duration }, classic())),
      h(doc, "mc:Fallback", null, h(doc, "p:transition", common, classic())),
    );
  } else {
    node = h(doc, "p:transition", common, classic());
  }
  insertInOrder(root, node, ORDER.sld);
}

export interface TransitionInfo {
  type: string;
  duration?: number;
  direction?: string;
  morphBy?: string;
  advanceAfter?: number;
}

export function readTransition(slide: Slide): TransitionInfo | null {
  const node = existingTransitionNodes(slide.root)[0];
  if (!node) return null;
  // Prefer the richest variant (mc:Choice) - that is what PowerPoint plays.
  const tr = is(node, "p:transition") ? node : descendants(node, "p:transition")[0]!;
  const kind = children(tr)[0];
  const info: TransitionInfo = { type: kind?.localName ?? "none" };
  const dur = tr.getAttributeNS(NS.p14, "dur");
  if (dur) info.duration = Number(dur);
  else if (tr.getAttribute("spd")) info.duration = { slow: 1000, med: 750, fast: 500 }[tr.getAttribute("spd")!] ?? 500;
  const dir = kind?.getAttribute("dir");
  if (kind && (is(kind, "p:push") || is(kind, "p:wipe"))) info.direction = DIR_BACK[dir ?? "l"] ?? "left";
  if (kind && kind.localName === "morph") info.morphBy = { byObject: "object", byWord: "word", byChar: "char" }[kind.getAttribute("option") ?? "byObject"] ?? "object";
  if (tr.getAttribute("advTm")) info.advanceAfter = Number(tr.getAttribute("advTm"));
  return info;
}

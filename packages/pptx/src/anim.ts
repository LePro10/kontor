/**
 * Slide animations (p:timing).
 *
 * The XML mirrors what PowerPoint itself writes (checked against PowerPoint-authored files):
 *
 *   p:timing > p:tnLst > p:par[tmRoot] > p:seq[mainSeq] > p:par (click group, delay=indefinite)
 *     > p:par (time slot inside the click, delay = accumulated start) > p:par (effect, presetID/Class/Subtype)
 *
 * An existing timing tree is extended in place - unknown nodes (media, triggers, motion paths)
 * are never regenerated. Time-node ids are renumbered in document order after each change,
 * which is also what PowerPoint does on save.
 */
import { KontorError } from "@kontor/core";
import { append, child, children, descendants, ensureChild, fragmentOne, h, insertInOrder, is, remove, select, type XmlElement } from "@kontor/opc";
import type { ShapeRef, Slide } from "./deck.js";
import { ORDER } from "./order.js";

export type EffectClass = "entrance" | "exit" | "emphasis" | "path";
export type Trigger = "onClick" | "withPrevious" | "afterPrevious";
export type Direction = "left" | "right" | "top" | "bottom";

export const ENTRANCE_EXIT_EFFECTS = ["appear", "fade", "fly", "wipe", "zoom"] as const;
export const EMPHASIS_EFFECTS = ["pulse", "grow", "spin"] as const;
/** "path" moves the shape along a short straight line that ends at its own position. */
export const PATH_EFFECTS = ["path"] as const;
export type EffectName = (typeof ENTRANCE_EXIT_EFFECTS)[number] | (typeof EMPHASIS_EFFECTS)[number] | (typeof PATH_EFFECTS)[number];

export interface EffectSpec {
  class: EffectClass;
  effect: EffectName;
  trigger: Trigger;
  /** Milliseconds. */
  duration?: number | undefined;
  delay?: number | undefined;
  /** Entrance: where the object comes from. Exit: where it leaves to. */
  direction?: Direction | undefined;
  /** grow: scale factor (1.5 = 150 %); spin: degrees (360 = one clockwise turn). */
  amount?: number | undefined;
  /** Share of the duration spent accelerating / decelerating, 0..100000 (100000 = ease out over the whole effect). */
  accel?: number | undefined;
  decel?: number | undefined;
  /** path: where the movement starts, as a fraction of the slide width / height relative to the final position. It always ends at 0 0. */
  dx?: number | undefined;
  dy?: number | undefined;
}

interface Preset {
  id: number;
  subtype: number;
  defaultDuration: number;
}

// PowerPoint's direction bit flags: top 1, right 2, bottom 4, left 8.
const DIR_SUBTYPE: Record<Direction, number> = { top: 1, right: 2, bottom: 4, left: 8 };
// wipe(up) reveals starting at the top edge; subtype 1 ("From Top") pairs with it, and so on.
const WIPE_FILTER: Record<Direction, string> = { top: "wipe(up)", right: "wipe(right)", bottom: "wipe(down)", left: "wipe(left)" };

const CLASS_ATTR: Record<EffectClass, string> = { entrance: "entr", exit: "exit", emphasis: "emph", path: "path" };
const NODE_TYPE: Record<Trigger, string> = { onClick: "clickEffect", withPrevious: "withEffect", afterPrevious: "afterEffect" };

function preset(spec: EffectSpec): Preset {
  const dir = spec.direction ?? (spec.effect === "wipe" ? "left" : "bottom");
  if (spec.class === "path" || spec.effect === "path") {
    if (spec.class !== "path" || spec.effect !== "path") throw new KontorError("invalid_effect", 'the "path" effect has class "path"');
    if (!spec.dx && !spec.dy) throw new KontorError("invalid_effect", 'a path needs "dx" and/or "dy": where the movement starts, as a fraction of the slide (e.g. dy 0.035)');
    return { id: 42, subtype: 0, defaultDuration: 600 };
  }
  if (spec.class === "emphasis") {
    switch (spec.effect) {
      case "pulse":
        return { id: 26, subtype: 0, defaultDuration: 500 };
      case "grow":
        return { id: 6, subtype: 0, defaultDuration: 2000 };
      case "spin":
        return { id: 8, subtype: 0, defaultDuration: 2000 };
      default:
        throw new KontorError("invalid_effect", `"${spec.effect}" is not an emphasis effect`, `Emphasis effects: ${EMPHASIS_EFFECTS.join(", ")}.`);
    }
  }
  switch (spec.effect) {
    case "appear":
      return { id: 1, subtype: 0, defaultDuration: 0 };
    case "fade":
      return { id: 10, subtype: 0, defaultDuration: 500 };
    case "fly":
      return { id: 2, subtype: DIR_SUBTYPE[dir], defaultDuration: 500 };
    case "wipe":
      return { id: 22, subtype: DIR_SUBTYPE[dir], defaultDuration: 500 };
    case "zoom":
      return { id: 53, subtype: spec.class === "entrance" ? 16 : 32, defaultDuration: 500 };
    default:
      throw new KontorError("invalid_effect", `"${spec.effect}" is not an ${spec.class} effect`, `Entrance/exit effects: ${ENTRANCE_EXIT_EFFECTS.join(", ")}.`);
  }
}

const PRESET_NAMES: Record<string, string> = {
  "entr:1": "appear", "entr:10": "fade", "entr:2": "fly", "entr:22": "wipe", "entr:53": "zoom",
  "exit:1": "appear", "exit:10": "fade", "exit:2": "fly", "exit:22": "wipe", "exit:53": "zoom",
  "emph:26": "pulse", "emph:6": "grow", "emph:8": "spin", "path:42": "path",
};

/** Path coordinates as PowerPoint writes them: up to five significant digits, no exponent for plain values. */
const pathNum = (v: number) => (v === 0 ? "0" : String(Number(v.toPrecision(5))));

/** Behaviour XML for one effect. `tgt` is the complete p:spTgt element; ids are placeholders (renumbered later). */
function behaviours(spec: EffectSpec, tgt: string, duration: number): string {
  const dir = spec.direction ?? (spec.effect === "wipe" ? "left" : "bottom");
  const tgtEl = `<p:tgtEl>${tgt}</p:tgtEl>`;
  const setVisibility = (value: "visible" | "hidden", delay: number) =>
    `<p:set><p:cBhvr><p:cTn id="0" dur="1" fill="hold"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst></p:cTn>${tgtEl}` +
    `<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${value}"/></p:to></p:set>`;
  const animEffect = (transition: "in" | "out", filter: string, extra = "") =>
    `<p:animEffect transition="${transition}" filter="${filter}"><p:cBhvr><p:cTn id="0" dur="${duration}"${extra}/>${tgtEl}</p:cBhvr></p:animEffect>`;
  const value = (v: string) => (/^-?\d+(\.\d+)?$/.test(v) ? `<p:fltVal val="${v}"/>` : `<p:strVal val="${v}"/>`);
  const anim = (attrName: string, from: string, to: string, additive: boolean, hold: boolean) =>
    `<p:anim calcmode="lin" valueType="num"><p:cBhvr${additive ? ' additive="base"' : ""}><p:cTn id="0" dur="${duration}"${hold ? ' fill="hold"' : ""}/>${tgtEl}` +
    `<p:attrNameLst><p:attrName>${attrName}</p:attrName></p:attrNameLst></p:cBhvr>` +
    `<p:tavLst><p:tav tm="0"><p:val>${value(from)}</p:val></p:tav><p:tav tm="100000"><p:val>${value(to)}</p:val></p:tav></p:tavLst></p:anim>`;
  // Exit effects end by hiding the object one millisecond before the effect is over.
  const hide = setVisibility("hidden", Math.max(0, duration - 1));

  if (spec.class === "path") {
    // Structure taken literally from Microsoft's own decks (docs/design/motion.md): relative path that ends on the layout position.
    const dx = spec.dx ?? 0;
    const dy = spec.dy ?? 0;
    return (
      `<p:animMotion origin="layout" path="M ${pathNum(dx)} ${pathNum(dy)} L 0 0" pathEditMode="relative" rAng="0" ptsTypes="AA">` +
      `<p:cBhvr><p:cTn id="0" dur="${duration}" fill="hold"/>${tgtEl}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr>` +
      `<p:rCtr x="${Math.round((-dx / 2) * 100000)}" y="${Math.round((-dy / 2) * 100000)}"/></p:animMotion>`
    );
  }
  if (spec.class === "entrance") {
    const show = setVisibility("visible", 0);
    switch (spec.effect) {
      case "appear":
        return show;
      case "fade":
        return show + animEffect("in", "fade");
      case "wipe":
        return show + animEffect("in", WIPE_FILTER[dir]);
      case "fly": {
        const x = dir === "left" ? "0-#ppt_w/2" : dir === "right" ? "1+#ppt_w/2" : "#ppt_x";
        const y = dir === "top" ? "0-#ppt_h/2" : dir === "bottom" ? "1+#ppt_h/2" : "#ppt_y";
        return show + anim("ppt_x", x, "#ppt_x", true, true) + anim("ppt_y", y, "#ppt_y", true, true);
      }
      case "zoom":
        return show + anim("ppt_w", "0", "#ppt_w", false, true) + anim("ppt_h", "0", "#ppt_h", false, true) + animEffect("in", "fade");
    }
  }
  if (spec.class === "exit") {
    switch (spec.effect) {
      case "appear":
        return setVisibility("hidden", 0);
      case "fade":
        return animEffect("out", "fade") + hide;
      case "wipe":
        return animEffect("out", WIPE_FILTER[dir]) + hide;
      case "fly": {
        const x = dir === "left" ? "0-ppt_w/2" : dir === "right" ? "1+ppt_w/2" : "ppt_x";
        const y = dir === "top" ? "0-ppt_h/2" : dir === "bottom" ? "1+ppt_h/2" : "ppt_y";
        return anim("ppt_x", "ppt_x", x, true, false) + anim("ppt_y", "ppt_y", y, true, false) + hide;
      }
      case "zoom":
        return anim("ppt_w", "ppt_w", "0", false, false) + anim("ppt_h", "ppt_h", "0", false, false) + animEffect("out", "fade") + hide;
    }
  }
  switch (spec.effect) {
    case "pulse":
      return (
        animEffect("out", "fade", ' tmFilter="0, 0; .2, .5; .8, .5; 1, 0"') +
        `<p:animScale><p:cBhvr><p:cTn id="0" dur="${Math.round(duration / 2)}" autoRev="1" fill="hold"/>${tgtEl}</p:cBhvr><p:by x="105000" y="105000"/></p:animScale>`
      );
    case "grow": {
      const by = Math.round((spec.amount ?? 1.5) * 100000);
      return `<p:animScale><p:cBhvr><p:cTn id="0" dur="${duration}" fill="hold"/>${tgtEl}</p:cBhvr><p:by x="${by}" y="${by}"/></p:animScale>`;
    }
    case "spin":
      return (
        `<p:animRot by="${Math.round((spec.amount ?? 360) * 60000)}"><p:cBhvr><p:cTn id="0" dur="${duration}" fill="hold"/>${tgtEl}` +
        `<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>`
      );
  }
  throw new KontorError("invalid_effect", `unsupported effect ${spec.class}/${spec.effect}`);
}

// ── tree helpers ───────────────────────────────────────────────────────────

const cTnOf = (node: XmlElement): XmlElement | null => child(node, "p:cTn");
const kidsOf = (node: XmlElement): XmlElement | null => {
  const c = cTnOf(node);
  return c ? child(c, "p:childTnLst") : null;
};

function condDelay(cTn: XmlElement | null): number {
  const st = cTn ? child(cTn, "p:stCondLst") : null;
  const d = st ? child(st, "p:cond")?.getAttribute("delay") : null;
  return d && /^\d+$/.test(d) ? Number(d) : 0;
}

/** End time of an effect relative to the start of its time slot. */
function effectEnd(effectPar: XmlElement): number {
  const own = cTnOf(effectPar);
  let longest = 0;
  for (const c of own ? descendants(own, "p:cTn") : []) {
    const dur = c.getAttribute("dur");
    if (!dur || !/^\d+$/.test(dur)) continue;
    const factor = c.getAttribute("autoRev") === "1" ? 2 : 1;
    longest = Math.max(longest, condDelay(c) + Number(dur) * factor);
  }
  // The 1 ms visibility switch is bookkeeping, not visible duration.
  return condDelay(own) + (longest <= 1 ? 0 : longest);
}

function slotEnd(slot: XmlElement): number {
  const list = kidsOf(slot);
  let end = 0;
  for (const e of list ? children(list, "p:par") : []) end = Math.max(end, effectEnd(e));
  return condDelay(cTnOf(slot)) + end;
}

function isEffectPar(el: XmlElement): boolean {
  const c = is(el, "p:par") ? cTnOf(el) : null;
  return !!c && (c.hasAttribute("presetClass") || /^(click|with|after)Effect$/.test(c.getAttribute("nodeType") ?? ""));
}

/** Renumber every p:cTn id in document order and keep p:tn references pointing at the same nodes. */
function renumber(timing: XmlElement): void {
  const map = new Map<string, string>();
  let n = 0;
  const nodes = descendants(timing, "p:cTn");
  for (const c of nodes) {
    const old = c.getAttribute("id") ?? "";
    const next = String(++n);
    if (old && old !== "0" && !map.has(old)) map.set(old, next);
    c.setAttribute("id", next);
  }
  for (const tn of descendants(timing, "p:tn")) {
    const mapped = map.get(tn.getAttribute("val") ?? "");
    if (mapped) tn.setAttribute("val", mapped);
  }
}

interface MainSeq {
  timing: XmlElement;
  cTn: XmlElement;
  list: XmlElement;
}

function findMainSeq(slideRoot: XmlElement): MainSeq | null {
  const timing = child(slideRoot, "p:timing");
  if (!timing) return null;
  for (const seq of select(timing, "p:tnLst/p:par/p:cTn/p:childTnLst/p:seq")) {
    const cTn = cTnOf(seq);
    if (cTn?.getAttribute("nodeType") === "mainSeq") {
      return { timing, cTn, list: child(cTn, "p:childTnLst") ?? append(cTn, h(cTn.ownerDocument!, "p:childTnLst")) };
    }
  }
  return null;
}

function ensureMainSeq(slideRoot: XmlElement): MainSeq {
  const existing = findMainSeq(slideRoot);
  if (existing) return existing;
  const doc = slideRoot.ownerDocument!;
  const timing = child(slideRoot, "p:timing") ?? insertInOrder(slideRoot, h(doc, "p:timing"), ORDER.sld);
  const tnLst = ensureChild(timing, "p:tnLst", ORDER.timing);
  let rootPar = child(tnLst, "p:par");
  if (!rootPar) {
    rootPar = append(tnLst, fragmentOne(doc, '<p:par><p:cTn id="0" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst/></p:cTn></p:par>'));
  }
  const rootCTn = cTnOf(rootPar)!;
  const rootList = child(rootCTn, "p:childTnLst") ?? append(rootCTn, h(doc, "p:childTnLst"));
  const cond = (evt: string) => `<p:cond evt="${evt}" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>`;
  const seq = fragmentOne(
    doc,
    `<p:seq concurrent="1" nextAc="seek"><p:cTn id="0" dur="indefinite" nodeType="mainSeq"><p:childTnLst/></p:cTn>` +
      `<p:prevCondLst>${cond("onPrev")}</p:prevCondLst><p:nextCondLst>${cond("onNext")}</p:nextCondLst></p:seq>`,
  );
  rootList.insertBefore(seq, rootList.firstChild); // the main sequence precedes interactive sequences
  renumber(timing);
  const cTn = cTnOf(seq)!;
  return { timing, cTn, list: child(cTn, "p:childTnLst")! };
}

function hasVisibleBackground(shape: ShapeRef): boolean {
  const spPr = child(shape.el, "p:spPr");
  if (!spPr) return false;
  if (child(spPr, "a:solidFill") || child(spPr, "a:gradFill") || child(spPr, "a:blipFill") || child(spPr, "a:pattFill")) return true;
  const ln = child(spPr, "a:ln");
  return !!ln && !child(ln, "a:noFill") && children(ln).length > 0;
}

function isChartFrame(shape: ShapeRef): boolean {
  return shape.kind === "graphicFrame" && descendants(shape.el, "a:graphicData").some((g) => (g.getAttribute("uri") ?? "").endsWith("/chart"));
}

/** Register the build entry PowerPoint keeps per animated shape and return the grpId for the effect (or null). */
function registerBuild(timing: XmlElement, shape: ShapeRef, byParagraph: boolean): number | null {
  const chart = isChartFrame(shape);
  if (shape.kind !== "sp" && !chart) return null; // pictures, connectors, groups and tables carry no build entry
  const doc = timing.ownerDocument!;
  const bldLst = ensureChild(timing, "p:bldLst", ORDER.timing);
  const spid = String(shape.shapeId);
  const mine = children(bldLst).filter((b) => b.getAttribute("spid") === spid);
  if (byParagraph) {
    const existing = mine.find((b) => b.getAttribute("build") === "p");
    if (existing) return Number(existing.getAttribute("grpId") ?? 0);
  }
  let grpId = 0;
  for (const b of mine) grpId = Math.max(grpId, Number(b.getAttribute("grpId") ?? 0) + 1);
  if (chart) bldLst.appendChild(h(doc, "p:bldGraphic", { spid, grpId }, h(doc, "p:bldAsOne")));
  else bldLst.appendChild(h(doc, "p:bldP", { spid, grpId, build: byParagraph ? "p" : undefined, animBg: !byParagraph && hasVisibleBackground(shape) ? 1 : undefined }));
  return grpId;
}

function effectPar(doc: XmlElement["ownerDocument"], spec: EffectSpec, tgt: string, grpId: number | null): XmlElement {
  const p = preset(spec);
  const duration = Math.max(1, Math.round(spec.duration ?? p.defaultDuration));
  const ease = (name: string, v: number | undefined) => (v ? ` ${name}="${Math.max(0, Math.min(100000, Math.round(v)))}"` : "");
  return fragmentOne(
    doc!,
    `<p:par><p:cTn id="0" presetID="${p.id}" presetClass="${CLASS_ATTR[spec.class]}" presetSubtype="${p.subtype}"${ease("accel", spec.accel)}${ease("decel", spec.decel)} fill="hold"` +
      `${grpId !== null ? ` grpId="${grpId}"` : ""} nodeType="${NODE_TYPE[spec.trigger]}"><p:stCondLst><p:cond delay="${Math.max(0, Math.round(spec.delay ?? 0))}"/></p:stCondLst>` +
      `<p:childTnLst>${behaviours(spec, tgt, duration)}</p:childTnLst></p:cTn></p:par>`,
  );
}

const slotXml = (delay: number) => `<p:par><p:cTn id="0" fill="hold"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst><p:childTnLst/></p:cTn></p:par>`;

/** Put an effect node into the main sequence according to its trigger. */
function attach(main: MainSeq, effect: XmlElement, trigger: Trigger): void {
  const doc = main.list.ownerDocument!;
  const groups = children(main.list, "p:par");
  const last = groups[groups.length - 1];
  const newGroup = (autoStart: boolean): XmlElement => {
    const begin = autoStart ? `<p:cond evt="onBegin" delay="0"><p:tn val="${main.cTn.getAttribute("id")}"/></p:cond>` : "";
    const group = fragmentOne(doc, `<p:par><p:cTn id="0" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>${begin}</p:stCondLst><p:childTnLst>${slotXml(0)}</p:childTnLst></p:cTn></p:par>`);
    main.list.appendChild(group);
    return group;
  };
  if (trigger === "onClick" || !last) {
    // An effect that is not click-triggered but opens the slide starts automatically (evt="onBegin").
    const group = newGroup(trigger !== "onClick");
    kidsOf(children(kidsOf(group)!, "p:par")[0]!)!.appendChild(effect);
    return;
  }
  const slots = kidsOf(last) ?? append(cTnOf(last)!, h(doc, "p:childTnLst"));
  const lastSlot = children(slots, "p:par").pop();
  if (!lastSlot) {
    const slot = append(slots, fragmentOne(doc, slotXml(0)));
    kidsOf(slot)!.appendChild(effect);
  } else if (trigger === "withPrevious") {
    kidsOf(lastSlot)!.appendChild(effect);
  } else {
    // afterPrevious: a new time slot that starts when everything before it in this click has finished.
    const slot = append(slots, fragmentOne(doc, slotXml(slotEnd(lastSlot))));
    kidsOf(slot)!.appendChild(effect);
  }
}

function paragraphCount(shape: ShapeRef): number[] {
  const body = child(shape.el, "p:txBody");
  const out: number[] = [];
  (body ? children(body, "a:p") : []).forEach((p, i) => {
    // PowerPoint only builds paragraphs that contain text.
    if (children(p).some((c) => (is(c, "a:r") || is(c, "a:fld")) && (child(c, "a:t")?.textContent ?? "") !== "")) out.push(i);
  });
  return out;
}

export interface AddEffectOptions extends EffectSpec {
  /** Animate each paragraph of the text separately. */
  byParagraph?: boolean | undefined;
  /** Trigger for the second and following paragraphs (default onClick). */
  paragraphTrigger?: Trigger | undefined;
}

/** Add an animation effect for a shape and return how many effect nodes were created. */
export function addEffect(slide: Slide, shape: ShapeRef, options: AddEffectOptions): number {
  preset(options); // validate before touching the document
  if (shape.depth > 0) throw new KontorError("unsupported", `shape ${shape.id ?? shape.name} is inside a group`, "Animate the group itself, or ungroup first.");
  const paragraphs = options.byParagraph ? paragraphCount(shape) : [];
  if (options.byParagraph && shape.kind !== "sp") throw new KontorError("unsupported", "byParagraph needs a text shape");
  if (options.byParagraph && paragraphs.length === 0) throw new KontorError("no_text", `shape ${shape.id ?? shape.name} has no text paragraphs to build`);
  const main = ensureMainSeq(slide.edit());
  const doc = main.timing.ownerDocument;
  const grpId = registerBuild(main.timing, shape, !!options.byParagraph);
  let count = 0;
  if (options.byParagraph) {
    paragraphs.forEach((index, n) => {
      const spec: EffectSpec = { ...options, trigger: n === 0 ? options.trigger : (options.paragraphTrigger ?? "onClick"), delay: n === 0 ? options.delay : 0 };
      const tgt = `<p:spTgt spid="${shape.shapeId}"><p:txEl><p:pRg st="${index}" end="${index}"/></p:txEl></p:spTgt>`;
      attach(main, effectPar(doc, spec, tgt, grpId), spec.trigger);
      count++;
    });
  } else {
    attach(main, effectPar(doc, options, `<p:spTgt spid="${shape.shapeId}"/>`, grpId), options.trigger);
    count = 1;
  }
  renumber(main.timing);
  return count;
}

// ── removal / pruning ──────────────────────────────────────────────────────

function cleanup(slide: Slide): void {
  const root = slide.root;
  const timing = child(root, "p:timing");
  if (!timing) return;
  const main = findMainSeq(root);
  if (main) {
    for (const group of children(main.list, "p:par")) {
      const slots = kidsOf(group);
      for (const slot of slots ? children(slots, "p:par") : []) {
        const list = kidsOf(slot);
        if (!list || children(list).length === 0) remove(slot);
      }
      if (!slots || children(slots).length === 0) {
        remove(group);
        continue;
      }
      // If the click-triggered effect is gone, the next one becomes the click effect.
      const autoStart = select(group, "p:cTn/p:stCondLst/p:cond[@evt='onBegin']").length > 0;
      const first = cTnOf(children(kidsOf(children(slots, "p:par")[0]!)!, "p:par")[0] ?? group);
      if (!autoStart && first && /^(with|after)Effect$/.test(first.getAttribute("nodeType") ?? "")) first.setAttribute("nodeType", "clickEffect");
    }
    if (children(main.list).length === 0) remove(main.cTn.parentNode!);
  }
  const rootList = select(timing, "p:tnLst/p:par/p:cTn/p:childTnLst")[0];
  const bldLst = child(timing, "p:bldLst");
  if (bldLst && children(bldLst).length === 0) remove(bldLst);
  if (!rootList || children(rootList).length === 0) {
    remove(timing); // nothing left to play: an empty p:childTnLst would be schema-invalid
    return;
  }
  renumber(timing);
}

/** The time node to delete for a given target reference: the effect, or else the nearest self-contained node. */
function owningNode(tgt: XmlElement, timing: XmlElement): XmlElement | null {
  let fallback: XmlElement | null = null;
  for (let n = tgt.parentNode as XmlElement | null; n && n !== timing; n = n.parentNode as XmlElement | null) {
    if (isEffectPar(n)) return n;
    if (is(n, "p:seq") && cTnOf(n)?.getAttribute("nodeType") !== "mainSeq") return n; // interactive sequence triggered by / acting on the shape
    if (!fallback && n.parentNode && is(n.parentNode as XmlElement, "p:childTnLst")) fallback = n;
  }
  return fallback;
}

/**
 * Remove every animation that references the given shape ids (or all effects when `spids` is null).
 * `paragraphFrom` limits removal to paragraph targets with index >= that value.
 */
export function removeEffects(slide: Slide, spids: ReadonlySet<number> | null, paragraphFrom?: number): number {
  const timing = child(slide.root, "p:timing");
  if (!timing) return 0;
  const doomed = new Set<XmlElement>();
  for (const tgt of descendants(timing, "p:spTgt")) {
    const spid = Number(tgt.getAttribute("spid"));
    if (spids && !spids.has(spid)) continue;
    if (paragraphFrom !== undefined) {
      const rg = select(tgt, "p:txEl/p:pRg")[0];
      if (!rg || Number(rg.getAttribute("st")) < paragraphFrom) continue;
    }
    const node = owningNode(tgt, timing);
    if (node) doomed.add(node);
  }
  if (doomed.size === 0 && paragraphFrom !== undefined) return 0;
  slide.edit();
  for (const node of doomed) remove(node);
  const bldLst = child(timing, "p:bldLst");
  if (bldLst) {
    const stillTargeted = new Set(descendants(timing, "p:spTgt").map((t) => Number(t.getAttribute("spid"))));
    for (const b of children(bldLst)) {
      const spid = Number(b.getAttribute("spid"));
      if ((spids === null || spids.has(spid)) && !stillTargeted.has(spid)) remove(b);
    }
  }
  cleanup(slide);
  return doomed.size;
}

/**
 * Keep a paragraph build consistent after the text of `shape` changed from `before` to `after`
 * paragraphs: effects on removed paragraphs are dropped, new paragraphs get a copy of the last
 * paragraph's effect. Returns a note for the caller when something was adjusted.
 */
export function syncParagraphBuild(slide: Slide, shape: ShapeRef, before: number, after: number): string | null {
  const timing = child(slide.root, "p:timing");
  if (!timing || before === after) return null;
  const mine = descendants(timing, "p:spTgt").filter((t) => Number(t.getAttribute("spid")) === shape.shapeId && select(t, "p:txEl/p:pRg").length > 0);
  if (mine.length === 0) return null;
  if (after < before) {
    const n = removeEffects(slide, new Set([shape.shapeId]), after);
    return n ? `removed ${n} paragraph animation(s) for paragraphs that no longer exist` : null;
  }
  const main = findMainSeq(slide.root);
  const lastIndex = Math.max(...mine.map((t) => Number(select(t, "p:txEl/p:pRg")[0]!.getAttribute("st"))));
  const source = mine.map((t) => owningNode(t, timing)).filter((n, i) => n && Number(select(mine[i]!, "p:txEl/p:pRg")[0]!.getAttribute("st")) === lastIndex)[0];
  if (!main || !source || !isEffectPar(source) || lastIndex !== before - 1) return "new paragraphs are not animated; re-apply anim.add with byParagraph to rebuild";
  slide.edit();
  let anchor = source;
  for (let index = before; index < after; index++) {
    const clone = source.cloneNode(true) as XmlElement;
    for (const rg of descendants(clone, "p:pRg")) {
      rg.setAttribute("st", String(index));
      rg.setAttribute("end", String(index));
    }
    for (const c of descendants(clone, "p:cTn")) c.setAttribute("id", "0");
    const nodeType = cTnOf(clone)!.getAttribute("nodeType");
    const slot = anchor.parentNode!.parentNode!.parentNode as XmlElement; // effect > childTnLst > cTn > slot par
    const group = slot.parentNode!.parentNode!.parentNode as XmlElement;
    const doc = clone.ownerDocument!;
    if (nodeType === "withEffect") {
      anchor.parentNode!.insertBefore(clone, anchor.nextSibling);
    } else if (nodeType === "afterEffect") {
      const newSlot = fragmentOne(doc, slotXml(slotEnd(slot)));
      kidsOf(newSlot)!.appendChild(clone);
      slot.parentNode!.insertBefore(newSlot, slot.nextSibling);
    } else {
      const newGroup = fragmentOne(doc, `<p:par><p:cTn id="0" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>${slotXml(0)}</p:childTnLst></p:cTn></p:par>`);
      kidsOf(children(kidsOf(newGroup)!, "p:par")[0]!)!.appendChild(clone);
      group.parentNode!.insertBefore(newGroup, group.nextSibling);
    }
    anchor = clone;
  }
  renumber(timing);
  return `extended the paragraph animation to ${after - before} new paragraph(s)`;
}

// ── reading ────────────────────────────────────────────────────────────────

export interface EffectInfo {
  shapeId: number;
  paragraph?: number;
  class: EffectClass | "other";
  effect: string;
  presetId: number;
  presetSubtype: number;
  trigger: Trigger;
  duration: number;
  delay: number;
  accel: number;
  decel: number;
  /** Motion path as written in the file (path effects). */
  path?: string;
  /** True for effects that move or scale the shape (path, fly, zoom, grow, spin). */
  moves: boolean;
  /** Milliseconds from the start of the click (or of the slide) until this effect has finished. */
  end: number;
  /** Index of the click this effect belongs to; 0 = plays when the slide appears. */
  click: number;
}

/** Effects of the main sequence in playback order. */
export function listEffects(slide: Slide): EffectInfo[] {
  const main = findMainSeq(slide.root);
  if (!main) return [];
  const out: EffectInfo[] = [];
  let click = 0;
  const groups = children(main.list, "p:par");
  const groupOf = (par: XmlElement): { index: number; auto: boolean; slotDelay: number } => {
    const slot = par.parentNode?.parentNode?.parentNode as XmlElement | undefined;
    const group = slot?.parentNode?.parentNode?.parentNode as XmlElement | undefined;
    const index = group ? groups.indexOf(group) : -1;
    const auto = !!group && select(group, "p:cTn/p:stCondLst/p:cond[@evt='onBegin']").length > 0;
    return { index, auto, slotDelay: slot ? condDelay(cTnOf(slot)) : 0 };
  };
  let lastGroup = -1;
  for (const par of descendants(main.list, "p:par")) {
    if (!isEffectPar(par)) continue;
    const cTn = cTnOf(par)!;
    const g = groupOf(par);
    if (g.index !== lastGroup) {
      if (!g.auto) click++;
      lastGroup = g.index;
    }
    const tgt = descendants(par, "p:spTgt")[0];
    if (!tgt) continue;
    const cls = cTn.getAttribute("presetClass") ?? "";
    const presetId = Number(cTn.getAttribute("presetID") ?? 0);
    const nodeType = cTn.getAttribute("nodeType");
    const info: EffectInfo = {
      shapeId: Number(tgt.getAttribute("spid")),
      class: cls === "entr" ? "entrance" : cls === "exit" ? "exit" : cls === "emph" ? "emphasis" : cls === "path" ? "path" : "other",
      effect: PRESET_NAMES[`${cls}:${presetId}`] ?? `preset${presetId}`,
      presetId,
      presetSubtype: Number(cTn.getAttribute("presetSubtype") ?? 0),
      trigger: nodeType === "withEffect" ? "withPrevious" : nodeType === "afterEffect" ? "afterPrevious" : "onClick",
      duration: effectEnd(par) - condDelay(cTn),
      delay: condDelay(cTn),
      accel: Number(cTn.getAttribute("accel") ?? 0),
      decel: Number(cTn.getAttribute("decel") ?? 0),
      moves: cls === "path" || [2, 53].includes(presetId) || (cls === "emph" && [6, 8].includes(presetId)) || descendants(par, "p:animMotion").length > 0,
      end: g.slotDelay + effectEnd(par),
      click: g.auto ? 0 : click,
    };
    const motion = descendants(par, "p:animMotion")[0];
    if (motion?.getAttribute("path")) info.path = motion.getAttribute("path")!;
    const rg = select(tgt, "p:txEl/p:pRg")[0];
    if (rg) info.paragraph = Number(rg.getAttribute("st"));
    out.push(info);
  }
  return out;
}

// ── recipes ────────────────────────────────────────────────────────────────

/** Motion values a recipe needs; the theme's `motion` tokens have this shape. */
export interface MotionValues {
  duration: { fade: number; move: number; draw: number; morph: number; transition: number };
  distance: { rise: number; slide: number };
  stagger: { step: number; group: number; max: number };
  ease: { decel: number; accel: number };
}

export type EnterMove = "rise" | "left" | "right" | "none";

/**
 * The standard entrance: fade plus a short decelerating path that ends on the shape's position.
 * Both effects start together; `trigger` and `delay` apply to the pair.
 */
export function addEntrance(slide: Slide, shape: ShapeRef, motion: MotionValues, o: { trigger: Trigger; delay?: number; move?: EnterMove } = { trigger: "withPrevious" }): number {
  const delay = o.delay ?? 0;
  let n = addEffect(slide, shape, { class: "entrance", effect: "fade", trigger: o.trigger, duration: motion.duration.fade, delay });
  const move = o.move ?? "rise";
  if (move !== "none") {
    const d = move === "rise" ? { dy: motion.distance.rise } : { dx: move === "left" ? -motion.distance.slide : motion.distance.slide };
    n += addEffect(slide, shape, { class: "path", effect: "path", trigger: "withPrevious", duration: motion.duration.move, delay, decel: motion.ease.decel, ...d });
  }
  return n;
}

export const ANIM_PRESETS = ["enter", "stagger", "diagram-steps", "focus", "reveal", "compare", "data-build", "morph-zoom"] as const;
export type AnimPreset = (typeof ANIM_PRESETS)[number];

export interface PresetOptions {
  /** data-build: side the chart is wiped in from (left for lines and time series, bottom for columns). */
  direction?: Direction | undefined;
  /** Deck mode "read": clicks are replaced by short delays. */
  noClicks?: boolean | undefined;
}

/**
 * Apply a motion recipe (docs/design/motion.md). `targets` are shapes in reading order; an entry
 * may be a list of shapes that belong together (one side of a comparison, one step of a process:
 * [node, connector, label]). Returns the number of effects added.
 */
export function applyPreset(slide: Slide, preset: AnimPreset, targets: readonly (ShapeRef | readonly ShapeRef[])[], motion: MotionValues, options: PresetOptions = {}): number {
  const groups = targets.map((t) => (Array.isArray(t) ? (t as readonly ShapeRef[]) : [t as ShapeRef])).filter((g) => g.length > 0);
  if (groups.length === 0) throw new KontorError("invalid_args", `preset "${preset}" needs at least one target`);
  const fade = (shape: ShapeRef, trigger: Trigger, delay: number) => addEffect(slide, shape, { class: "entrance", effect: "fade", trigger, duration: motion.duration.fade, delay });
  const click: Trigger = options.noClicks ? "afterPrevious" : "onClick";
  let n = 0;
  switch (preset) {
    case "enter": {
      groups[0]!.forEach((s, i) => (n += addEntrance(slide, s, motion, { trigger: "withPrevious", delay: motion.stagger.step, move: i === 0 ? "rise" : "none" })));
      for (const g of groups.slice(1)) for (const s of g) n += fade(s, "withPrevious", motion.stagger.group);
      return n;
    }
    case "stagger": {
      const together = groups.length > 7;
      groups.forEach((g, i) => {
        const delay = together ? motion.stagger.step : Math.min(i * motion.stagger.step, motion.stagger.max);
        g.forEach((s, k) => (n += addEntrance(slide, s, motion, { trigger: "withPrevious", delay, move: k === 0 ? "rise" : "none" })));
      });
      return n;
    }
    case "diagram-steps": {
      if (groups.length - 1 > 4) throw new KontorError("invalid_args", `diagram-steps allows at most 4 clicks, got ${groups.length - 1} steps after the first`, "Spread the process over several slides with the same title.");
      groups.forEach((g, i) => {
        const [node, connector, ...labels] = g as [ShapeRef, ShapeRef | undefined, ...ShapeRef[]];
        if (i === 0) {
          for (const s of g) n += addEntrance(slide, s, motion, { trigger: "withPrevious", delay: motion.stagger.step, move: s === node ? "rise" : "none" });
          return;
        }
        if (connector) {
          n += addEffect(slide, connector, { class: "entrance", effect: "wipe", direction: "left", trigger: click, duration: motion.duration.fade });
          n += addEntrance(slide, node, motion, { trigger: "withPrevious", delay: 2 * motion.stagger.step, move: "left" });
        } else {
          n += addEntrance(slide, node, motion, { trigger: click, move: "left" });
        }
        for (const s of labels) n += fade(s, "withPrevious", motion.stagger.group);
      });
      return n;
    }
    case "focus": {
      const [next, previous] = [groups[0]!, groups[1]];
      next.forEach((s, i) => (n += fade(s, i === 0 ? click : "withPrevious", 0)));
      for (const s of previous ?? []) n += addEffect(slide, s, { class: "exit", effect: "fade", trigger: "withPrevious", duration: 300 });
      return n;
    }
    case "reveal": {
      groups[0]!.forEach((s, i) => (n += addEntrance(slide, s, motion, { trigger: i === 0 ? click : "withPrevious", move: i === 0 ? "rise" : "none" })));
      for (const g of groups.slice(1)) for (const s of g) n += fade(s, "withPrevious", motion.stagger.group);
      return n;
    }
    case "compare": {
      for (const s of groups[0]!) n += addEntrance(slide, s, motion, { trigger: "withPrevious", delay: motion.stagger.step, move: "left" });
      (groups[1] ?? []).forEach((s, i) => {
        if (options.noClicks) n += addEntrance(slide, s, motion, { trigger: "withPrevious", delay: motion.stagger.step + motion.stagger.group, move: "right" });
        else n += addEntrance(slide, s, motion, { trigger: i === 0 ? "onClick" : "withPrevious", move: "right" });
      });
      for (const g of groups.slice(2)) for (const s of g) n += fade(s, "withPrevious", motion.stagger.group);
      return n;
    }
    case "data-build": {
      for (const s of groups[0]!) n += addEffect(slide, s, { class: "entrance", effect: "wipe", direction: options.direction ?? "left", trigger: "withPrevious", duration: motion.duration.draw, delay: motion.stagger.step });
      groups.slice(1).forEach((g, gi) => g.forEach((s, i) => (n += addEntrance(slide, s, motion, { trigger: gi === 0 && i === 0 ? click : "withPrevious", move: i === 0 ? "rise" : "none" }))));
      return n;
    }
    case "morph-zoom": {
      // The camera move itself is the Morph transition (set by the op); captions wait until it has almost settled.
      for (const g of groups) for (const s of g) n += fade(s, "withPrevious", 1000);
      return n;
    }
  }
}

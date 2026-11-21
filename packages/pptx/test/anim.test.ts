/**
 * Animation timing and transitions: the XML must have the shape PowerPoint itself writes,
 * otherwise the file opens with a repair dialog or silently loses its animations.
 * The reference signatures below were taken from PowerPoint-authored files (Apache POI,
 * LibreOffice and Open-XML-SDK test corpora); see docs/HANDOFF.md for what is not covered.
 */
import { describe, expect, it } from "vitest";
import { attr, child, children, descendants, select, serializeXml, type XmlElement } from "@kontor/opc";
import { Deck } from "../src/index.js";
import { deckWith, fails, png, reopen, run } from "./helpers.js";

const BASE = [
  { op: "slide.add", layout: "blank", key: "a" },
  { op: "shape.addText", id: "t", x: 50, y: 50, w: 300, h: 120, text: "One\nTwo\nThree" },
  { op: "shape.addShape", id: "s", geometry: "rect", x: 400, y: 50, w: 100, h: 100, fill: "accent1" },
  { op: "shape.addShape", id: "u", geometry: "ellipse", x: 600, y: 50, w: 100, h: 100, fill: "accent2" },
];

/** Serialize a fragment the way it stands in the slide part (p/a/r are declared on the slide root there). */
const x = (el: XmlElement) => serializeXml(el).replace(/ xmlns:(p|a|r)="[^"]+"/g, "");
const stage = (ops: unknown[] = []) => deckWith([...BASE, ...ops]);
const timingOf = (deck: Deck, slide = 1) => child(deck.slide(slide).root, "p:timing");
const ctn = (el: XmlElement) => child(el, "p:cTn")!;
const kids = (par: XmlElement) => children(child(ctn(par), "p:childTnLst")!);
const stCond = (node: XmlElement) => children(child(node, "p:stCondLst")!, "p:cond");
const spid = (deck: Deck, id: string) => String(deck.resolveShape({ id }).shape.shapeId);

/** tmRoot -> mainSeq -> click groups -> slots -> effects, as plain data. */
function tree(deck: Deck, slide = 1) {
  const timing = timingOf(deck, slide)!;
  const rootPar = children(child(timing, "p:tnLst")!)[0]!;
  const seq = kids(rootPar)[0]!;
  const groups = kids(seq).map((group) => ({
    el: group,
    conds: stCond(ctn(group)),
    slots: kids(group).map((slot) => ({
      delay: stCond(ctn(slot))[0]!.getAttribute("delay"),
      effects: kids(slot).map((effect) => {
        const c = ctn(effect);
        return {
          el: c,
          presetID: c.getAttribute("presetID"),
          presetClass: c.getAttribute("presetClass"),
          presetSubtype: c.getAttribute("presetSubtype"),
          nodeType: c.getAttribute("nodeType"),
          grpId: c.getAttribute("grpId"),
          fill: c.getAttribute("fill"),
          delay: stCond(c)[0]!.getAttribute("delay"),
          spids: [...new Set(descendants(c, "p:spTgt").map((t) => t.getAttribute("spid")))],
          paragraphs: [...new Set(descendants(c, "p:pRg").map((r) => `${r.getAttribute("st")}-${r.getAttribute("end")}`))],
        };
      }),
    })),
  }));
  return { timing, rootPar, seq, groups, effects: groups.flatMap((g) => g.slots.flatMap((s) => s.effects)) };
}

/** What an effect does, independent of ids, targets and durations. */
function signature(effect: XmlElement): string[] {
  return children(child(effect, "p:childTnLst")!).map((b) => {
    const cb = child(b, "p:cBhvr");
    const inner = cb ? child(cb, "p:cTn") : null;
    const names = cb ? descendants(cb, "p:attrName").map((n) => n.textContent).join(",") : "";
    let s = b.nodeName;
    if (b.nodeName === "p:animEffect") s += `[${b.getAttribute("transition")}:${b.getAttribute("filter")}]`;
    if (names) s += `(${names})`;
    if (cb?.getAttribute("additive")) s += `+${cb.getAttribute("additive")}`;
    if (b.nodeName === "p:set") s += `=${descendants(b, "p:strVal")[0]?.getAttribute("val")}`;
    if (b.nodeName === "p:anim") s += `{${descendants(b, "p:tav").map((t) => (descendants(t, "p:strVal")[0] ?? descendants(t, "p:fltVal")[0])?.getAttribute("val")).join("→")}}`;
    if (b.nodeName === "p:animScale") s += `{by ${child(b, "p:by")?.getAttribute("x")},${child(b, "p:by")?.getAttribute("y")}}`;
    if (b.nodeName === "p:animRot") s += `{by ${b.getAttribute("by")}}`;
    if (inner?.getAttribute("fill")) s += ` fill=${inner.getAttribute("fill")}`;
    if (inner?.getAttribute("autoRev")) s += " autoRev";
    const st = inner ? child(inner, "p:stCondLst") : null;
    if (st) s += ` st=${child(st, "p:cond")!.getAttribute("delay")}`;
    return s;
  });
}

describe("timing tree skeleton", () => {
  it("builds tmRoot -> mainSeq -> click group -> slot -> effect exactly like PowerPoint", () => {
    const deck = stage([{ op: "anim.add", id: "t", effect: "fade" }]);
    const t = tree(deck);
    expect(children(t.timing).map((e) => e.nodeName)).toEqual(["p:tnLst", "p:bldLst"]);
    expect(t.rootPar.nodeName).toBe("p:par");
    expect(x(ctn(t.rootPar)).startsWith('<p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">')).toBe(true);
    expect(t.seq.nodeName).toBe("p:seq");
    expect(t.seq.getAttribute("concurrent")).toBe("1");
    expect(t.seq.getAttribute("nextAc")).toBe("seek");
    expect(ctn(t.seq).getAttribute("nodeType")).toBe("mainSeq");
    expect(ctn(t.seq).getAttribute("dur")).toBe("indefinite");
    // The sequence advances on next / goes back on previous - without these PowerPoint ignores clicks.
    expect(children(t.seq).map((e) => e.nodeName)).toEqual(["p:cTn", "p:prevCondLst", "p:nextCondLst"]);
    expect(x(child(t.seq, "p:prevCondLst")!)).toContain('<p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>');
    expect(x(child(t.seq, "p:nextCondLst")!)).toContain('<p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>');

    expect(t.groups).toHaveLength(1);
    const group = t.groups[0]!;
    expect(ctn(group.el).getAttribute("fill")).toBe("hold");
    expect(group.conds.map((c) => c.getAttribute("delay"))).toEqual(["indefinite"]);
    expect(group.slots).toHaveLength(1);
    expect(group.slots[0]!.delay).toBe("0");
    const [effect] = group.slots[0]!.effects;
    expect(effect).toMatchObject({ presetID: "10", presetClass: "entr", presetSubtype: "0", nodeType: "clickEffect", grpId: "0", fill: "hold", delay: "0" });
    expect(effect!.spids).toEqual([spid(deck, "t")]);
  });

  it("puts p:timing after the transition and before p:extLst in the slide", () => {
    const deck = stage([{ op: "anim.add", id: "t", effect: "fade" }, { op: "slide.setTransition", slide: 1, type: "morph" }]);
    expect(children(deck.slide(1).root).map((e) => e.nodeName)).toEqual(["p:cSld", "p:clrMapOvr", "mc:AlternateContent", "p:timing"]);
    // A default duration is now always written, so the transition is wrapped in mc:AlternateContent.
    const plain = stage([{ op: "slide.setTransition", slide: 1, type: "fade" }, { op: "anim.add", id: "t", effect: "fade" }]);
    expect(children(plain.slide(1).root).map((e) => e.nodeName)).toEqual(["p:cSld", "p:clrMapOvr", "mc:AlternateContent", "p:timing"]);
  });

  it("numbers p:cTn ids 1..n in document order and keeps p:tn references valid", () => {
    const deck = stage([
      { op: "anim.add", id: "t", effect: "wipe", direction: "left", trigger: "afterPrevious", byParagraph: true },
      { op: "anim.add", id: "s", effect: "zoom" },
      { op: "anim.add", id: "u", effect: "spin", trigger: "withPrevious" },
      { op: "anim.clear", id: "s" },
      { op: "anim.add", id: "s", effect: "fly", direction: "bottom", trigger: "afterPrevious" },
    ]);
    const timing = timingOf(deck)!;
    const ids = descendants(timing, "p:cTn").map((c) => Number(c.getAttribute("id")));
    expect(ids).toEqual(ids.map((_, i) => i + 1));
    const mainSeqId = ctn(tree(deck).seq).getAttribute("id");
    for (const tn of descendants(timing, "p:tn")) expect(tn.getAttribute("val")).toBe(mainSeqId);
    // Every target exists on the slide.
    const shapeIds = new Set(deck.slide(1).shapes().map((s) => String(s.shapeId)));
    for (const t of descendants(timing, "p:spTgt")) expect(shapeIds.has(t.getAttribute("spid")!)).toBe(true);
    for (const b of children(child(timing, "p:bldLst")!)) expect(shapeIds.has(b.getAttribute("spid")!)).toBe(true);
  });
});

describe("triggers", () => {
  it("onClick opens a new click group, withPrevious joins the slot, afterPrevious adds a slot at the end time", () => {
    const deck = stage([
      { op: "anim.add", id: "t", effect: "fade", duration: 400 },
      { op: "anim.add", id: "s", effect: "fade", trigger: "withPrevious", delay: 100, duration: 900 },
      { op: "anim.add", id: "u", effect: "fade", trigger: "afterPrevious", delay: 250 },
      { op: "anim.add", id: "s", effect: "pulse" },
    ]);
    const t = tree(deck);
    expect(t.groups).toHaveLength(2);
    const [g1, g2] = t.groups;
    expect(g1!.slots).toHaveLength(2);
    expect(g1!.slots[0]!.effects.map((e) => e.nodeType)).toEqual(["clickEffect", "withEffect"]);
    expect(g1!.slots[0]!.effects[1]!.delay).toBe("100");
    // Second slot starts when everything before it has finished: max(400, 100 + 900).
    expect(g1!.slots[1]!.delay).toBe("1000");
    expect(g1!.slots[1]!.effects[0]).toMatchObject({ nodeType: "afterEffect", delay: "250" });
    expect(g2!.slots[0]!.effects[0]).toMatchObject({ nodeType: "clickEffect", presetClass: "emph", presetID: "26" });
  });

  it("starts with the slide when the first effect is not click-triggered", () => {
    for (const trigger of ["withPrevious", "afterPrevious"]) {
      const deck = stage([{ op: "anim.add", id: "t", effect: "fade", trigger }]);
      const t = tree(deck);
      const conds = t.groups[0]!.conds;
      expect(conds).toHaveLength(2);
      expect(conds[0]!.getAttribute("delay")).toBe("indefinite");
      expect(x(conds[1]!)).toBe(`<p:cond evt="onBegin" delay="0"><p:tn val="${ctn(t.seq).getAttribute("id")}"/></p:cond>`);
      expect(t.effects[0]!.nodeType).toBe(trigger === "withPrevious" ? "withEffect" : "afterEffect");
    }
  });

  it("writes duration and delay in milliseconds", () => {
    const deck = stage([{ op: "anim.add", id: "s", effect: "wipe", direction: "top", duration: 1250, delay: 300 }]);
    const effect = tree(deck).effects[0]!;
    expect(effect.delay).toBe("300");
    expect(descendants(effect.el, "p:animEffect")[0]!.getAttribute("filter")).toBe("wipe(up)");
    expect(ctn(child(descendants(effect.el, "p:animEffect")[0]!, "p:cBhvr")!).getAttribute("dur")).toBe("1250");
  });
});

describe("effect presets match PowerPoint-authored files", () => {
  const VIS = "p:set(style.visibility)=visible fill=hold st=0";
  const HIDE = "p:set(style.visibility)=hidden fill=hold st=499";
  // [class, effect, direction, presetID, presetSubtype, behaviours]
  const REFERENCE: [string, string, string | undefined, string, string, string[]][] = [
    ["entrance", "appear", undefined, "1", "0", [VIS]],
    ["entrance", "fade", undefined, "10", "0", [VIS, "p:animEffect[in:fade]"]],
    ["entrance", "fly", "top", "2", "1", [VIS, "p:anim(ppt_x)+base{#ppt_x→#ppt_x} fill=hold", "p:anim(ppt_y)+base{0-#ppt_h/2→#ppt_y} fill=hold"]],
    ["entrance", "fly", "right", "2", "2", [VIS, "p:anim(ppt_x)+base{1+#ppt_w/2→#ppt_x} fill=hold", "p:anim(ppt_y)+base{#ppt_y→#ppt_y} fill=hold"]],
    ["entrance", "fly", "bottom", "2", "4", [VIS, "p:anim(ppt_x)+base{#ppt_x→#ppt_x} fill=hold", "p:anim(ppt_y)+base{1+#ppt_h/2→#ppt_y} fill=hold"]],
    ["entrance", "fly", "left", "2", "8", [VIS, "p:anim(ppt_x)+base{0-#ppt_w/2→#ppt_x} fill=hold", "p:anim(ppt_y)+base{#ppt_y→#ppt_y} fill=hold"]],
    ["entrance", "wipe", "top", "22", "1", [VIS, "p:animEffect[in:wipe(up)]"]],
    ["entrance", "wipe", "right", "22", "2", [VIS, "p:animEffect[in:wipe(right)]"]],
    ["entrance", "wipe", "bottom", "22", "4", [VIS, "p:animEffect[in:wipe(down)]"]],
    ["entrance", "wipe", "left", "22", "8", [VIS, "p:animEffect[in:wipe(left)]"]],
    ["entrance", "zoom", undefined, "53", "16", [VIS, "p:anim(ppt_w){0→#ppt_w} fill=hold", "p:anim(ppt_h){0→#ppt_h} fill=hold", "p:animEffect[in:fade]"]],
    ["exit", "appear", undefined, "1", "0", ["p:set(style.visibility)=hidden fill=hold st=0"]],
    ["exit", "fade", undefined, "10", "0", ["p:animEffect[out:fade]", HIDE]],
    ["exit", "zoom", undefined, "53", "32", ["p:anim(ppt_w){ppt_w→0}", "p:anim(ppt_h){ppt_h→0}", "p:animEffect[out:fade]", HIDE]],
    ["emphasis", "pulse", undefined, "26", "0", ["p:animEffect[out:fade]", "p:animScale{by 105000,105000} fill=hold autoRev"]],
    ["emphasis", "grow", undefined, "6", "0", ["p:animScale{by 150000,150000} fill=hold"]],
    ["emphasis", "spin", undefined, "8", "0", ["p:animRot(r){by 21600000} fill=hold"]],
  ];

  it.each(REFERENCE)("%s %s %s -> presetID %s / subtype %s", (cls, effect, direction, presetID, presetSubtype, behaviours) => {
    const deck = stage([{ op: "anim.add", id: "s", class: cls, effect, ...(direction ? { direction } : {}) }]);
    const e = tree(deck).effects[0]!;
    expect(e.presetClass).toBe({ entrance: "entr", exit: "exit", emphasis: "emph" }[cls]);
    expect(e.presetID).toBe(presetID);
    expect(e.presetSubtype).toBe(presetSubtype);
    expect(signature(e.el)).toEqual(behaviours);
  });

  it("exit fly and exit wipe mirror the entrance (not verified against a PowerPoint sample)", () => {
    const deck = stage([
      { op: "anim.add", id: "s", class: "exit", effect: "fly", direction: "left" },
      { op: "anim.add", id: "u", class: "exit", effect: "wipe", direction: "bottom" },
    ]);
    const [fly, wipe] = tree(deck).effects;
    expect(fly).toMatchObject({ presetClass: "exit", presetID: "2", presetSubtype: "8" });
    expect(signature(fly!.el).at(-1)).toMatch(/^p:set\(style\.visibility\)=hidden/);
    expect(wipe).toMatchObject({ presetClass: "exit", presetID: "22", presetSubtype: "4" });
    expect(signature(wipe!.el)).toEqual(["p:animEffect[out:wipe(down)]", "p:set(style.visibility)=hidden fill=hold st=499"]);
  });

  it("grow and spin take an amount", () => {
    const deck = stage([{ op: "anim.add", id: "s", effect: "grow", amount: 1.2 }, { op: "anim.add", id: "u", effect: "spin", amount: -90 }]);
    const [grow, spin] = tree(deck).effects;
    expect(signature(grow!.el)).toEqual(["p:animScale{by 120000,120000} fill=hold"]);
    expect(signature(spin!.el)).toEqual(["p:animRot(r){by -5400000} fill=hold"]);
  });
});

describe("build list", () => {
  it("registers text shapes with p:bldP and marks animated backgrounds", () => {
    const deck = stage([{ op: "anim.add", id: "t", effect: "fade" }, { op: "anim.add", id: "s", effect: "fade" }]);
    const bld = children(child(timingOf(deck)!, "p:bldLst")!);
    expect(bld.map((b) => x(b))).toEqual([`<p:bldP spid="${spid(deck, "t")}" grpId="0"/>`, `<p:bldP spid="${spid(deck, "s")}" grpId="0" animBg="1"/>`]);
  });

  it("builds by paragraph: one effect per paragraph with p:txEl/p:pRg and build=\"p\"", () => {
    const deck = stage([{ op: "anim.add", id: "t", effect: "fade", byParagraph: true }]);
    const t = tree(deck);
    expect(t.effects.map((e) => e.paragraphs)).toEqual([["0-0"], ["1-1"], ["2-2"]]);
    // Each paragraph waits for its own click by default.
    expect(t.groups).toHaveLength(3);
    expect(t.effects.every((e) => e.grpId === "0" && e.nodeType === "clickEffect")).toBe(true);
    expect(x(children(child(t.timing, "p:bldLst")!)[0]!)).toBe(`<p:bldP spid="${spid(deck, "t")}" grpId="0" build="p"/>`);
    expect(x(descendants(t.effects[1]!.el, "p:spTgt")[0]!)).toBe(`<p:spTgt spid="${spid(deck, "t")}"><p:txEl><p:pRg st="1" end="1"/></p:txEl></p:spTgt>`);
  });

  it("can chain the paragraphs automatically", () => {
    const deck = stage([{ op: "anim.add", id: "t", effect: "wipe", direction: "left", byParagraph: true, paragraphTrigger: "afterPrevious", duration: 300 }]);
    const t = tree(deck);
    expect(t.groups).toHaveLength(1);
    expect(t.groups[0]!.slots.map((s) => s.delay)).toEqual(["0", "300", "600"]);
    expect(t.effects.map((e) => e.nodeType)).toEqual(["clickEffect", "afterEffect", "afterEffect"]);
  });

  it("follows the text when shape.setText changes the number of paragraphs", () => {
    const deck = stage([{ op: "anim.add", id: "t", effect: "fade", byParagraph: true }]);
    run(deck, [{ op: "shape.setText", id: "t", text: "One\nTwo\nThree\nFour" }]);
    expect(tree(deck).effects.map((e) => e.paragraphs[0])).toEqual(["0-0", "1-1", "2-2", "3-3"]);
    const r = run(deck, [{ op: "shape.setText", id: "t", text: "Only one" }]);
    expect(tree(deck).effects.map((e) => e.paragraphs[0])).toEqual(["0-0"]);
    expect(r.warnings.map((w) => w.message).join(" ")).toContain("paragraph animation");
    const ids = descendants(timingOf(deck)!, "p:cTn").map((c) => Number(c.getAttribute("id")));
    expect(ids).toEqual(ids.map((_, i) => i + 1));
  });

  it("gives pictures no build entry and no grpId, like PowerPoint", () => {
    const deck = stage([{ op: "shape.addImage", id: "pic", src: png(40, 20), x: 100, y: 300, w: 200, h: 100 }, { op: "anim.add", id: "pic", effect: "fly", direction: "bottom" }]);
    const t = tree(deck);
    expect(t.effects[0]!.grpId).toBeNull();
    expect(child(t.timing, "p:bldLst")).toBeNull();
  });

  it("registers charts with p:bldGraphic", () => {
    const deck = stage([
      { op: "chart.add", id: "c", x: 100, y: 250, w: 400, h: 250, type: "column", categories: ["A", "B"], series: [{ name: "S", values: [1, 2] }] },
      { op: "anim.add", id: "c", effect: "fade" },
    ]);
    const bld = children(child(timingOf(deck)!, "p:bldLst")!);
    expect(x(bld[0]!)).toBe(`<p:bldGraphic spid="${spid(deck, "c")}" grpId="0"><p:bldAsOne/></p:bldGraphic>`);
  });
});

describe("removing animations", () => {
  it("anim.clear for one shape keeps the others; clearing the last one removes p:timing", () => {
    const deck = stage([
      { op: "anim.add", id: "t", effect: "fade" },
      { op: "anim.add", id: "s", effect: "fade", trigger: "withPrevious" },
      { op: "anim.add", id: "u", effect: "fade" },
    ]);
    run(deck, [{ op: "anim.clear", id: "t" }]);
    let t = tree(deck);
    expect(t.effects.map((e) => e.spids[0])).toEqual([spid(deck, "s"), spid(deck, "u")]);
    expect(children(child(t.timing, "p:bldLst")!).map((b) => b.getAttribute("spid"))).toEqual([spid(deck, "s"), spid(deck, "u")]);
    run(deck, [{ op: "anim.clear", slide: 1 }]);
    expect(timingOf(deck)).toBeNull();
    t = tree(stage([{ op: "anim.add", id: "t", effect: "fade" }]));
    expect(t.effects).toHaveLength(1);
  });

  it("shape.remove prunes the shape's effects and build entries, leaving no dangling spid", () => {
    const deck = stage([{ op: "anim.add", id: "t", effect: "fade", byParagraph: true }, { op: "anim.add", id: "s", effect: "zoom" }]);
    run(deck, [{ op: "shape.remove", id: "t" }]);
    const timing = timingOf(deck)!;
    expect([...new Set(descendants(timing, "p:spTgt").map((x) => x.getAttribute("spid")))]).toEqual([spid(deck, "s")]);
    expect(tree(deck).groups).toHaveLength(1);
    run(deck, [{ op: "shape.remove", id: "s" }]);
    expect(timingOf(deck)).toBeNull();
  });

  it("survives save and reopen, and more effects can be appended afterwards", () => {
    const deck = reopen(stage([{ op: "anim.add", id: "t", effect: "fade" }]));
    run(deck, [{ op: "anim.add", id: "s", effect: "wipe", direction: "right", trigger: "afterPrevious" }]);
    const t = tree(deck);
    expect(t.groups).toHaveLength(1);
    expect(t.groups[0]!.slots.map((s) => s.delay)).toEqual(["0", "500"]);
    expect(select(t.timing, "p:bldLst/p:bldP")).toHaveLength(2);
  });

  it("rejects effects that make no sense", () => {
    const deck = stage();
    expect(fails(deck, [{ op: "anim.add", id: "t", effect: "sparkle" }]).code).toBe("invalid_args");
    expect(fails(deck, [{ op: "anim.add", id: "nope", effect: "fade" }]).message).toContain("existing ids");
  });
});

describe("transitions", () => {
  const transitionXml = (deck: Deck, slide = 1) => {
    const root = deck.slide(slide).root;
    return x((child(root, "mc:AlternateContent") ?? child(root, "p:transition"))!);
  };

  it("writes the plain p:transition fallback for fade, push, wipe and cut", () => {
    // The default duration (700 ms) wraps every transition in mc:AlternateContent; the Fallback holds the plain element.
    const xmlFor = (spec: Record<string, unknown>) => {
      const root = stage([{ op: "slide.setTransition", slide: 1, ...spec }]).slide(1).root;
      const ac = child(root, "mc:AlternateContent");
      return x((ac ? child(child(ac, "mc:Fallback")!, "p:transition")! : child(root, "p:transition")!));
    };
    expect(xmlFor({ type: "fade" })).toBe('<p:transition spd="med"><p:fade/></p:transition>');
    expect(xmlFor({ type: "cut" })).toBe("<p:transition><p:cut/></p:transition>");
    expect(xmlFor({ type: "push", direction: "up" })).toBe('<p:transition><p:push dir="u"/></p:transition>');
    expect(xmlFor({ type: "wipe", direction: "right" })).toBe('<p:transition><p:wipe dir="r"/></p:transition>');
    // "l" is the schema default and PowerPoint leaves it out.
    expect(xmlFor({ type: "push", direction: "left" })).toBe('<p:transition><p:push/></p:transition>');
  });

  it("wraps an exact duration in mc:AlternateContent with a p14:dur choice and a plain fallback", () => {
    const deck = stage([{ op: "slide.setTransition", slide: 1, type: "fade", duration: 600, advanceAfter: 3000, advanceOnClick: false }]);
    expect(transitionXml(deck)).toBe(
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">' +
        '<p:transition spd="med" advClick="0" advTm="3000" p14:dur="600"><p:fade/></p:transition></mc:Choice>' +
        '<mc:Fallback><p:transition spd="med" advClick="0" advTm="3000"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>',
    );
  });

  it("writes Morph exactly as PowerPoint does: p159 choice, fade fallback", () => {
    const deck = stage([{ op: "slide.add", layout: "blank", key: "b", transition: { type: "morph", duration: 1400 } }]);
    expect(transitionXml(deck, 2)).toBe(
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
        '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">' +
        '<p:transition spd="slow" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" p14:dur="1400"><p159:morph option="byObject"/></p:transition>' +
        "</mc:Choice><mc:Fallback><p:transition spd=\"slow\"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>",
    );
    // Reopening and re-reading must not disturb the markup-compatibility block.
    const again = reopen(deck);
    expect(transitionXml(again, 2)).toBe(transitionXml(deck, 2));
  });

  it("replaces and removes transitions without leaving a second one behind", () => {
    const deck = stage([{ op: "slide.setTransition", slide: 1, type: "morph" }]);
    run(deck, [{ op: "slide.setTransition", slide: 1, type: "wipe", direction: "down" }]);
    const root = deck.slide(1).root;
    expect(child(root, "mc:AlternateContent")).toBeNull();
    expect(x(child(root, "p:transition")!)).toBe('<p:transition><p:wipe dir="d"/></p:transition>');
    run(deck, [{ op: "slide.setTransition", slide: 1, type: "none" }]);
    expect(children(deck.slide(1).root).map((e) => e.nodeName)).toEqual(["p:cSld", "p:clrMapOvr"]);
  });

  it("leaves a foreign mc:AlternateContent that is not a transition alone", () => {
    const deck = stage();
    const slide = deck.slide(1);
    const root = slide.edit();
    const doc = root.ownerDocument!;
    const MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";
    const ac = doc.createElementNS(MC, "mc:AlternateContent");
    const choice = doc.createElementNS(MC, "mc:Choice");
    choice.setAttribute("Requires", "x99");
    choice.setAttribute("xmlns:x99", "urn:example:x99");
    choice.appendChild(doc.createElementNS("urn:example:x99", "x99:thing"));
    ac.appendChild(choice);
    slide.spTree.appendChild(ac);
    run(deck, [{ op: "slide.setTransition", slide: 1, type: "morph" }, { op: "slide.setTransition", slide: 1, type: "none" }]);
    expect(x(deck.slide(1).spTree)).toContain("x99:thing");
  });
});

describe("morph pairs", () => {
  it("morphKey names both shapes !!kt:<key> so PowerPoint pairs them", () => {
    const deck = deckWith([
      { op: "slide.add", layout: "blank", key: "a" },
      { op: "shape.addShape", morphKey: "hero", geometry: "ellipse", x: 100, y: 100, w: 100, h: 100, fill: "accent1" },
      { op: "slide.add", layout: "blank", key: "b", transition: { type: "morph" } },
      { op: "shape.addShape", morphKey: "hero", geometry: "ellipse", x: 500, y: 200, w: 300, h: 300, fill: "accent1" },
    ]);
    for (const n of [1, 2]) {
      const names = select(deck.slide(n).spTree, "p:sp/p:nvSpPr/p:cNvPr").map((c) => attr(c, "name"));
      expect(names).toEqual(["!!kt:hero"]);
    }
    // The id stays addressable without the !! marker; the slide narrows the lookup.
    run(deck, [{ op: "shape.update", id: "kt:hero", slide: 2, x: 520 }]);
    expect(fails(deck, [{ op: "shape.update", id: "hero", x: 1 }]).code).toBe("ambiguous_id");
  });

  it("slide.duplicate with morph pairs every shape and sets the transition on the copy", () => {
    const deck = stage([{ op: "slide.duplicate", slide: "a", key: "b", morph: true, morphDuration: 900 }]);
    const names = (n: number) => select(deck.slide(n).spTree, "p:sp/p:nvSpPr/p:cNvPr").map((c) => attr(c, "name"));
    expect(names(1)).toEqual(["!!kt:t", "!!kt:s", "!!kt:u"]);
    expect(names(2)).toEqual(names(1));
    expect(child(deck.slide(1).root, "mc:AlternateContent")).toBeNull();
    expect(x(child(deck.slide(2).root, "mc:AlternateContent")!)).toContain('p14:dur="900"><p159:morph option="byObject"/>');
    run(deck, [{ op: "shape.update", id: "s", slide: "b", x: 700, w: 200, h: 200 }]);
    expect(deck.resolveShape({ id: "s", slide: 1 }).shape.name).toBe("!!kt:s");
  });

  it("warns about a morph transition without any pair", () => {
    const deck = stage();
    const r = run(deck, [{ op: "slide.add", layout: "blank", key: "b" }, { op: "shape.addText", id: "other", x: 10, y: 10, w: 100, h: 40, text: "x" }, { op: "slide.setTransition", slide: 2, type: "morph" }]);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});

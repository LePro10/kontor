import { describe, expect, it } from "vitest";
import type { Deck } from "../src/index.js";
import { lintDeck, PPTX_LINT_RULES } from "../src/index.js";
import { deckWith, png, run } from "./helpers.js";

const RULES = ["text-overflow", "min-font-size", "text-density", "contrast", "off-slide", "overlap", "image-distortion", "font-families", "empty-shape", "stock-phrases"];

/** A deck with one blank slide plus the given ops. */
const slideWith = (ops: unknown[]) => deckWith([{ op: "slide.add" }, ...ops]);
const hits = (deck: Deck, rule: string) => lintDeck(deck, { only: [rule] }).filter((f) => f.rule === rule);

const SENTENCE = "The quarterly revenue grew faster than planned across every region we serve today.";

describe("lint rule catalogue", () => {
  it("keeps the ten original rules (the anti-slop rules are covered in lint-slop.test.ts)", () => {
    const names = PPTX_LINT_RULES.map((r) => r.name);
    for (const rule of RULES) expect(names).toContain(rule);
    expect(new Set(names).size).toBe(names.length);
  });

  it("a small clean slide has no findings at all", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "title", text: "Revenue grew", style: "h1", x: 60, y: 60, w: 600, h: 70 },
      { op: "shape.addText", id: "body", text: "Up 12 percent in Europe.", x: 60, y: 160, w: 600, h: 40 },
    ]);
    expect(lintDeck(deck, { only: RULES })).toEqual([]);
  });
});

describe("text-overflow", () => {
  it("flags text that needs far more height than the frame offers", () => {
    const deck = slideWith([{ op: "shape.addText", id: "t", text: SENTENCE.repeat(3), size: 24, x: 60, y: 60, w: 300, h: 40 }]);
    const [f] = hits(deck, "text-overflow");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("error");
    expect(f!.target).toBe("kt:t");
    expect(f!.slide).toBe(1);
    expect(f!.fix).toBeTruthy();
    expect(f!.fix!.length).toBeGreaterThan(10);
    expect(f!.message).toContain("kt:t");
  });

  it("a frame that fits the text is clean", () => {
    const deck = slideWith([{ op: "shape.addText", id: "t", text: SENTENCE.repeat(3), size: 24, x: 60, y: 60, w: 800, h: 300 }]);
    expect(hits(deck, "text-overflow")).toEqual([]);
  });

  it("flags a single unbreakable line that is wider than its non-wrapping frame", () => {
    const deck = slideWith([{ op: "shape.addText", id: "w", text: "Supercalifragilisticexpialidocious", size: 40, x: 60, y: 60, w: 100, h: 80 }]);
    const [f] = hits(deck, "text-overflow");
    expect(f).toBeDefined();
    expect(f!.target).toBe("kt:w");
    expect(f!.fix).toBeTruthy();
  });

  it("is not reported for frames that grow with their text", () => {
    const deck = slideWith([{ op: "shape.addText", id: "t", text: SENTENCE.repeat(3), size: 24, x: 60, y: 60, w: 300, h: 40, autofit: "grow" }]);
    expect(hits(deck, "text-overflow")).toEqual([]);
  });
});

describe("min-font-size", () => {
  it("flags text below 9 pt as an error and below 10.5 pt as a warning", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "tiny", text: "Footnote", size: 8, x: 60, y: 60, w: 300, h: 30 },
      { op: "shape.addText", id: "small", text: "Caption", size: 10, x: 60, y: 120, w: 300, h: 30 },
    ]);
    const found = hits(deck, "min-font-size");
    const tiny = found.find((f) => f.target === "kt:tiny")!;
    const small = found.find((f) => f.target === "kt:small")!;
    expect(tiny.severity).toBe("error");
    expect(small.severity).toBe("warning");
    expect(tiny.fix).toBeTruthy();
    expect(small.fix).toBeTruthy();
  });

  it("14 pt text is clean", () => {
    const deck = slideWith([{ op: "shape.addText", id: "ok", text: "Readable", size: 14, x: 60, y: 60, w: 300, h: 30 }]);
    expect(hits(deck, "min-font-size")).toEqual([]);
  });
});

describe("text-density", () => {
  it("flags more than six bullet points", () => {
    const deck = slideWith([{ op: "shape.addText", id: "list", text: ["a", "b", "c", "d", "e", "f", "g"], bullets: true, x: 60, y: 60, w: 600, h: 300 }]);
    const f = hits(deck, "text-density").find((x) => x.message.includes("bullet"))!;
    expect(f).toBeDefined();
    expect(f.severity).toBe("warning");
    expect(f.slide).toBe(1);
    expect(f.fix).toBeTruthy();
  });

  it("flags more than 70 words as a warning and 40+ words as info", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
    const heavy = slideWith([{ op: "shape.addText", id: "w", text: words(80), x: 40, y: 40, w: 880, h: 400, size: 14 }]);
    const f = hits(heavy, "text-density")[0]!;
    expect(f.severity).toBe("warning");
    expect(f.message).toContain("80 words");
    expect(f.fix).toBeTruthy();
    const medium = slideWith([{ op: "shape.addText", id: "w", text: words(50), x: 40, y: 40, w: 880, h: 400, size: 14 }]);
    expect(hits(medium, "text-density")[0]!.severity).toBe("info");
  });

  it("six bullets and a short text are clean", () => {
    const deck = slideWith([{ op: "shape.addText", id: "list", text: ["a", "b", "c", "d", "e", "f"], bullets: true, x: 60, y: 60, w: 600, h: 300 }]);
    expect(hits(deck, "text-density")).toEqual([]);
  });
});

describe("contrast", () => {
  it("flags light grey text on the white background as an error", () => {
    const deck = slideWith([{ op: "shape.addText", id: "faint", text: "Barely visible", color: "#EEEEEE", size: 20, x: 60, y: 60, w: 400, h: 50 }]);
    const [f] = hits(deck, "contrast");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("error");
    expect(f!.target).toBe("kt:faint");
    expect(f!.message).toMatch(/\d+(\.\d+)?:1/);
    expect(f!.fix).toBeTruthy();
  });

  it("accounts for the shape's own fill", () => {
    const deck = slideWith([{ op: "shape.addShape", id: "chip", x: 60, y: 60, w: 300, h: 60, fill: "#222222", text: "Dark on dark", color: "#333333", size: 20 }]);
    expect(hits(deck, "contrast")[0]?.target).toBe("kt:chip");
  });

  it("uses a slide background override", () => {
    const deck = slideWith([{ op: "slide.setBackground", background: "#000000" }, { op: "shape.addText", id: "t", text: "Black on black", color: "#111111", size: 20, x: 60, y: 60, w: 400, h: 50 }]);
    expect(hits(deck, "contrast")[0]?.target).toBe("kt:t");
  });

  it("theme text on the theme background and bg on an accent fill are clean", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "plain", text: "Good contrast", color: "text", size: 20, x: 60, y: 60, w: 400, h: 50 },
      { op: "shape.addShape", id: "chip", x: 60, y: 160, w: 300, h: 60, fill: "text", text: "Inverted", color: "bg", size: 20 },
    ]);
    expect(hits(deck, "contrast")).toEqual([]);
  });
});

describe("off-slide", () => {
  it("flags a shape that is completely outside as an error", () => {
    const deck = slideWith([{ op: "shape.addText", id: "gone", text: "Where am I", x: 1200, y: 100, w: 200, h: 40 }]);
    const [f] = hits(deck, "off-slide");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("error");
    expect(f!.target).toBe("kt:gone");
    expect(f!.fix).toBeTruthy();
  });

  it("flags text that extends beyond the edge as a warning", () => {
    const deck = slideWith([{ op: "shape.addText", id: "edge", text: "Cut off", x: 800, y: 100, w: 300, h: 40 }]);
    const [f] = hits(deck, "off-slide");
    expect(f!.severity).toBe("warning");
    expect(f!.target).toBe("kt:edge");
  });

  it("a Morph shape may wait outside the slide when a neighbour shows it and Morph runs between them", () => {
    const deck = deckWith([
      { op: "slide.add", key: "a" },
      { op: "shape.addShape", slide: "a", id: "ball", morphKey: "ball", x: 100, y: 100, w: 80, h: 80, fill: "accent1" },
      { op: "shape.addShape", slide: "a", id: "comet", morphKey: "comet", x: 1100, y: 100, w: 80, h: 80, fill: "accent1" },
      { op: "slide.add", key: "b" },
      { op: "shape.addShape", slide: "b", id: "ball", morphKey: "ball", x: -200, y: 100, w: 80, h: 80, fill: "accent1" },
      { op: "shape.addShape", slide: "b", id: "comet", morphKey: "comet", x: 400, y: 100, w: 80, h: 80, fill: "accent1" },
      { op: "shape.addShape", slide: "b", id: "lost", morphKey: "lost", x: 1200, y: 100, w: 80, h: 80, fill: "accent1" },
      { op: "slide.setTransition", slide: "b", type: "morph" },
    ]);
    // ball exits, comet enters; "lost" has no partner and stays an error.
    expect(hits(deck, "off-slide").map((f) => f.target)).toEqual(["kt:lost"]);
    run(deck, [{ op: "slide.setTransition", slide: "b", type: "fade" }]);
    expect(hits(deck, "off-slide").map((f) => f.target).sort()).toEqual(["kt:ball", "kt:comet", "kt:lost"]);
  });

  it("a shape inside the slide is clean, and so is a full-bleed decorative panel", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "in", text: "Inside", x: 100, y: 100, w: 300, h: 40 },
      { op: "shape.addShape", id: "panel", x: -20, y: 0, w: 1000, h: 540, fill: "surface" },
    ]);
    expect(hits(deck, "off-slide")).toEqual([]);
  });
});

describe("overlap", () => {
  it("flags two texts printed on top of each other", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "a", text: "First line of text", x: 60, y: 60, w: 400, h: 50 },
      { op: "shape.addText", id: "b", text: "Second line of text", x: 80, y: 64, w: 400, h: 50 },
    ]);
    const [f] = hits(deck, "overlap");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("error");
    expect(f!.target).toBe("kt:b");
    expect(f!.message).toContain("kt:a");
    expect(f!.fix).toBeTruthy();
  });

  it("flags text that runs across the edge of a picture", () => {
    const deck = slideWith([
      { op: "shape.addImage", id: "pic", src: png(100, 100), x: 400, y: 100, w: 200, h: 200 },
      { op: "shape.addText", id: "cap", text: "A caption that starts on the picture and ends beside it", x: 300, y: 180, w: 600, h: 40 },
    ]);
    const [f] = hits(deck, "overlap");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("warning");
    expect(f!.target).toBe("kt:cap");
  });

  it("separate texts and text fully on a picture are clean", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "a", text: "First", x: 60, y: 60, w: 400, h: 50 },
      { op: "shape.addText", id: "b", text: "Second", x: 60, y: 140, w: 400, h: 50 },
      { op: "shape.addImage", id: "pic", src: png(100, 100), x: 600, y: 100, w: 300, h: 300 },
      { op: "shape.addText", id: "on", text: "On the picture", color: "#FFFFFF", x: 620, y: 120, w: 260, h: 40 },
    ]);
    expect(hits(deck, "overlap")).toEqual([]);
  });
});

describe("image-distortion", () => {
  // shape.update re-crops pictures, so the stretch is done the way an editor app would: on the frame's a:ext only.
  const stretch = (deck: Deck, cxPt: number, cyPt?: number) => {
    const ext = deck.slide(1).shapes().find((s) => s.id === "kt:pic")!.el.getElementsByTagName("a:ext")[0]!;
    ext.setAttribute("cx", String(cxPt * 12700));
    if (cyPt !== undefined) ext.setAttribute("cy", String(cyPt * 12700));
    return deck;
  };

  it("flags a picture whose frame was resized to a different aspect ratio", () => {
    const deck = stretch(slideWith([{ op: "shape.addImage", id: "pic", src: png(200, 200), x: 100, y: 100, w: 200, h: 200 }]), 400, 100);
    const [f] = hits(deck, "image-distortion");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("error");
    expect(f!.target).toBe("kt:pic");
    expect(f!.fix).toContain("shape.addImage");
  });

  it("warns on a small distortion (under 10 percent)", () => {
    const deck = stretch(slideWith([{ op: "shape.addImage", id: "pic", src: png(200, 200), x: 100, y: 100, w: 200, h: 200 }]), 212);
    const [f] = hits(deck, "image-distortion");
    expect(f!.severity).toBe("warning");
  });

  it("cover and contain pictures are clean", () => {
    const deck = slideWith([
      { op: "shape.addImage", id: "c", src: png(400, 100), x: 100, y: 100, w: 200, h: 200, fit: "cover" },
      { op: "shape.addImage", id: "k", src: png(400, 100), x: 400, y: 100, w: 200, h: 200, fit: "contain" },
    ]);
    expect(hits(deck, "image-distortion")).toEqual([]);
  });
});

describe("font-families", () => {
  it("flags a deck that uses more than two font families", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "a", text: "One", font: "Courier New", x: 60, y: 60, w: 300, h: 40 },
      { op: "shape.addText", id: "b", text: "Two", font: "Georgia", x: 60, y: 120, w: 300, h: 40 },
      { op: "shape.addText", id: "c", text: "Three", font: "Impact", x: 60, y: 180, w: 300, h: 40 },
    ]);
    const [f] = hits(deck, "font-families");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("warning");
    expect(f!.message).toContain("Courier New");
    expect(f!.fix).toContain("heading");
  });

  it("theme heading and body fonts only are clean", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "a", text: "Heading", font: "heading", x: 60, y: 60, w: 300, h: 40 },
      { op: "shape.addText", id: "b", text: "Body", font: "body", x: 60, y: 120, w: 300, h: 40 },
    ]);
    expect(hits(deck, "font-families")).toEqual([]);
  });
});

describe("empty-shape", () => {
  it("flags an empty, invisible text box", () => {
    const deck = slideWith([{ op: "shape.addText", id: "void", text: "", x: 60, y: 60, w: 300, h: 40 }]);
    const [f] = hits(deck, "empty-shape");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("warning");
    expect(f!.target).toBe("kt:void");
    expect(f!.fix).toContain("shape.remove");
  });

  it("filled text boxes and visible decorative shapes are clean", () => {
    const deck = slideWith([
      { op: "shape.addText", id: "full", text: "Content", x: 60, y: 60, w: 300, h: 40 },
      { op: "shape.addShape", id: "deco", x: 60, y: 160, w: 100, h: 100, fill: "accent1" },
      { op: "shape.addShape", id: "rule", geometry: "line", from: { x: 60, y: 300 }, to: { x: 300, y: 300 }, line: { color: "text" } },
    ]);
    expect(hits(deck, "empty-shape")).toEqual([]);
  });
});

describe("stock-phrases", () => {
  it("flags machine-sounding phrases", () => {
    const deck = slideWith([{ op: "shape.addText", id: "fluff", text: "Unlock the full potential of our game-changing platform", x: 60, y: 60, w: 700, h: 60 }]);
    const [f] = hits(deck, "stock-phrases");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("warning");
    expect(f!.target).toBe("kt:fluff");
    expect(f!.fix).toBeTruthy();
  });

  it("flags emoji used as bullets", () => {
    const deck = slideWith([{ op: "shape.addText", id: "emo", text: ["\u{1F680} Fast", "\u{1F4A1} Smart", "✅ Done"], x: 60, y: 60, w: 400, h: 150 }]);
    const [f] = hits(deck, "stock-phrases");
    expect(f).toBeDefined();
    expect(f!.message).toContain("emoji");
  });

  it("concrete wording is clean", () => {
    const deck = slideWith([{ op: "shape.addText", id: "plain", text: "Revenue grew 12 percent in Europe", x: 60, y: 60, w: 700, h: 60 }]);
    expect(hits(deck, "stock-phrases")).toEqual([]);
  });
});

describe("lint options", () => {
  /** A deck that triggers several rules at once. */
  const noisy = () =>
    slideWith([
      { op: "shape.addText", id: "tiny", text: "Unlock the full potential", size: 8, color: "#EEEEEE", x: 60, y: 60, w: 400, h: 30 },
      { op: "shape.addText", id: "gone", text: "Outside", x: 1200, y: 100, w: 200, h: 40 },
    ]);

  it("reports several rules and sorts errors before warnings per slide", () => {
    const found = lintDeck(noisy());
    const rules = new Set(found.map((f) => f.rule));
    expect(rules).toContain("min-font-size");
    expect(rules).toContain("contrast");
    expect(rules).toContain("off-slide");
    expect(rules).toContain("stock-phrases");
    const order = { error: 0, warning: 1, info: 2 } as const;
    const sevs = found.map((f) => order[f.severity]);
    expect(sevs).toEqual([...sevs].sort((a, b) => a - b));
  });

  it("only restricts the run to the named rules", () => {
    const found = lintDeck(noisy(), { only: ["off-slide"] });
    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found.map((f) => f.rule))).toEqual(new Set(["off-slide"]));
    expect(lintDeck(noisy(), { only: ["off-slide", "contrast"] }).map((f) => f.rule).every((r) => r === "off-slide" || r === "contrast")).toBe(true);
  });

  it("disable skips the named rules", () => {
    const all = lintDeck(noisy());
    const found = lintDeck(noisy(), { disable: ["contrast", "stock-phrases"] });
    expect(found.some((f) => f.rule === "contrast" || f.rule === "stock-phrases")).toBe(false);
    expect(found.length).toBe(all.filter((f) => f.rule !== "contrast" && f.rule !== "stock-phrases").length);
    expect(found.some((f) => f.rule === "off-slide")).toBe(true);
  });

  it("only with an unknown rule name yields nothing and disable of an unknown name changes nothing", () => {
    expect(lintDeck(noisy(), { only: ["no-such-rule"] })).toEqual([]);
    expect(lintDeck(noisy(), { disable: ["no-such-rule"] }).length).toBe(lintDeck(noisy()).length);
  });

  it("findings never carry a placeholder slide number 0 and always have a message and rule", () => {
    const all = PPTX_LINT_RULES.map((r) => r.name);
    for (const f of lintDeck(noisy())) {
      expect(f.slide === undefined || f.slide >= 1).toBe(true);
      expect(f.message.length).toBeGreaterThan(5);
      expect(all).toContain(f.rule);
    }
  });
});

describe("overlap and parked Morph shapes", () => {
  it("does not compare texts that lie completely outside the slide, but still reports them on the slide", () => {
    const text = (id: string, x: number) => ({ op: "shape.addText", id, text: "Parked label", x, y: 200, w: 200, h: 40, size: 18 });
    const off = deckWith([{ op: "slide.add", layout: "blank", content: {} }, text("a", 1000), text("b", 1000)]);
    expect(lintDeck(off).filter((f) => f.rule === "overlap")).toEqual([]);
    const on = deckWith([{ op: "slide.add", layout: "blank", content: {} }, text("a", 300), text("b", 300)]);
    expect(lintDeck(on).some((f) => f.rule === "overlap")).toBe(true);
  });
});

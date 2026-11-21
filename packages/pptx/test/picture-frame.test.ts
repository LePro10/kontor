import { describe, expect, it } from "vitest";
import { lintDeck } from "../src/index.js";
import { deckWith, fails, photo, run, slideXml } from "./helpers.js";

const srcRect = (xml: string) => {
  const m = /<a:srcRect([^>]*)\/>/.exec(xml);
  if (!m) return { l: 0, t: 0, r: 0, b: 0 };
  const v = (k: string) => Number(new RegExp(`${k}="(\\d+)"`).exec(m[1]!)?.[1] ?? 0) / 100000;
  return { l: v("l"), t: v("t"), r: v("r"), b: v("b") };
};

const withPicture = (w = 300, h = 300) =>
  deckWith([{ op: "slide.add", layout: "blank", key: "p" }, { op: "shape.addImage", slide: "p", id: "pic", src: photo(400, 400, 3), x: 100, y: 100, w, h }]);

describe("shape.update on pictures: zoom, focus, opacity, re-crop", () => {
  it("zoom 2 shows half of the picture, centred on the focus", () => {
    const deck = withPicture();
    run(deck, [{ op: "shape.update", id: "kt:pic", zoom: 2, focus: { x: 0.25, y: 0.5 } }]);
    const c = srcRect(slideXml(deck, 1));
    expect(1 - c.l - c.r).toBeCloseTo(0.5, 3);
    expect(1 - c.t - c.b).toBeCloseTo(0.5, 3);
    expect(c.l).toBeCloseTo(0, 3); // window 0..0.5 holds the focus 0.25 in its centre
    expect(c.t).toBeCloseTo(0.25, 3);
  });

  it("zoom near the edge keeps the window inside the picture", () => {
    const deck = withPicture();
    run(deck, [{ op: "shape.update", id: "kt:pic", zoom: 4, focus: { x: 1, y: 0 } }]);
    const c = srcRect(slideXml(deck, 1));
    expect(c.r).toBeCloseTo(0, 3);
    expect(c.t).toBeCloseTo(0, 3);
    expect(c.l).toBeCloseTo(0.75, 3);
  });

  it("shape.addImage with zoom embeds more pixels and crops around the focus", () => {
    const deck = deckWith([
      { op: "slide.add", layout: "blank", key: "a" },
      { op: "shape.addImage", slide: "a", id: "near", src: photo(3000, 3000, 5), x: 100, y: 100, w: 200, h: 200, zoom: 3, focus: { x: 0.5, y: 0.5 } },
      { op: "shape.addImage", slide: "a", id: "far", src: photo(3000, 3000, 6), x: 400, y: 100, w: 200, h: 200 },
    ]);
    const c = srcRect(slideXml(deck, 1));
    expect(1 - c.l - c.r).toBeCloseTo(1 / 3, 3);
    const sizes = deck.package.partNames().filter((n) => n.startsWith("/ppt/media/")).map((n) => deck.package.getBytes(n).length);
    expect(Math.max(...sizes)).toBeGreaterThan(Math.min(...sizes) * 2);
  });

  it("opacity writes and removes a:alphaModFix", () => {
    const deck = withPicture();
    run(deck, [{ op: "shape.update", id: "kt:pic", opacity: 0.4 }]);
    expect(slideXml(deck, 1)).toContain('<a:alphaModFix amt="40000"/>');
    run(deck, [{ op: "shape.update", id: "kt:pic", opacity: 1 }]);
    expect(slideXml(deck, 1)).not.toContain("alphaModFix");
  });

  it("a new frame aspect re-crops the picture instead of stretching it", () => {
    const deck = withPicture(300, 300);
    run(deck, [{ op: "shape.update", id: "kt:pic", w: 600, h: 200 }]);
    const c = srcRect(slideXml(deck, 1));
    // A square picture in a 3:1 frame shows a third of its height.
    expect(1 - c.t - c.b).toBeCloseTo(1 / 3, 3);
    expect(lintDeck(deck, { only: ["image-distortion"] })).toEqual([]);
  });

  it("zoom on a shape that is not a picture fails with a hint", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank" }, { op: "shape.addText", id: "t", text: "Hi", x: 10, y: 10, w: 100, h: 40 }]);
    const err = fails(deck, [{ op: "shape.update", id: "kt:t", zoom: 2 }]);
    expect(err.message).toContain("not a picture");
  });
});

describe("shape.update park", () => {
  it("moves the shape just outside the chosen edge and keeps its size", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank" }, { op: "shape.addShape", id: "b", x: 100, y: 120, w: 80, h: 60, fill: "accent1" }]);
    const box = (edge: string) => (run(deck, [{ op: "shape.update", id: "kt:b", park: edge }]).results[0]!.result as { box: { x: number; y: number; w: number; h: number } }).box;
    expect(box("left")).toMatchObject({ x: -104, y: 120, w: 80, h: 60 });
    expect(box("right")).toMatchObject({ x: 984, y: 120 });
    expect(box("top")).toMatchObject({ x: 984, y: -84 });
    expect(box("bottom")).toMatchObject({ y: 564 });
  });
});

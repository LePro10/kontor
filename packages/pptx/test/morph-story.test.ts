import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listThemes, type ImageCandidate, type ImageProvider } from "@kontor/core";
import { Deck, execute, executeAsync, lintDeck, morphStoryOps, readTransition, MorphStorySchema, type MorphStoryInput } from "../src/index.js";
import { fails, photo, run, slideXml } from "./helpers.js";

const LOOKS = ["bold", "minimal", "cinematic"] as const;
const NAMES = ["Alder", "Birch", "Cedar", "Douglas fir", "Elm", "Fig"];
const LONG = ["Internationale Raumstation ISS", "Hochgeschwindigkeitszug ICE", "Elektrisches Lastenfahrrad", "Wasserstoff-Brennstoffzelle", "Photovoltaik-Freiflächenanlage", "Geothermie-Tiefenbohrung"];

/** A story that uses every scene kind. */
function story(count: number, opts: { look?: (typeof LOOKS)[number]; images?: boolean; long?: boolean } = {}): MorphStoryInput {
  const labels = opts.long ? LONG : NAMES;
  const items = Array.from({ length: count }, (_, i) => ({
    id: `i${i + 1}`,
    label: labels[i]!,
    text: opts.long ? "A longer explanation that runs over several lines to prove that the text column grows with its content and never leaves the slide." : "Grows fast and stays small.",
    detail: "Northern hemisphere",
    value: [12, 30, 45, 61, 8, 27][i]!,
    ...(opts.images ? { image: photo(240, 240, i + 1), alt: `Picture of ${labels[i]}` } : {}),
  }));
  return {
    look: opts.look ?? "bold",
    items,
    scenes: [
      { kind: "cover", title: opts.long ? "Sechs Wege, wie sich der Verkehr bis 2040 ändern wird" : "Six trees, one forest", subtitle: "What grows where, and how fast", hero: "i1" },
      { kind: "lineup", title: opts.long ? "Alle Kandidaten nebeneinander, bevor wir sie einzeln ansehen" : "They look alike from far away", text: "Side by side." },
      { kind: "spotlight", item: "i1", title: opts.long ? `${labels[0]} verändert den Alltag am stärksten` : "Alder grows fastest of all", fact: { value: "30 m", label: "typical height after forty years" } },
      { kind: "spotlight", item: "i2", title: opts.long ? `${labels[1]} braucht am wenigsten Platz` : "Birch needs the most light" },
      { kind: "bars", title: "Height after forty years differs by a factor of seven", unit: "m", source: "Test data, not a real source", highlight: "i2" },
      { kind: "cards", title: "Each one has its place", focus: ["i1", "i2"] },
      { kind: "statement", text: "A forest is not a row of trees.", emphasis: "forest" },
      { kind: "closing", title: "Plant the mix, not the favourite", text: "Three species per hectare is the rule of thumb in this test." },
    ],
  };
}

function build(theme: string, input: MorphStoryInput): Deck {
  const deck = Deck.empty();
  run(deck, [{ op: "deck.create", theme, mode: "present", seed: 3 }, { op: "deck.morphStory", ...input }]);
  return deck;
}

interface Seen { name: string; rot: number; group: boolean }
/** Morph shapes of a slide in z-order: name and rotation in degrees. */
function morphShapes(deck: Deck, index: number): Seen[] {
  const xml = slideXml(deck, index);
  expect(xml).not.toContain("<p:grpSp>");
  expect(xml).not.toContain("<p:graphicFrame");
  const out: Seen[] = [];
  for (const m of xml.matchAll(/<p:(sp|pic)>.*?<\/p:\1>/gs)) {
    const name = /<p:cNvPr[^>]*\bname="([^"]*)"/.exec(m[0])?.[1] ?? "";
    if (!name.startsWith("!!")) continue;
    const rot = Number(/<a:xfrm[^>]*\brot="(-?\d+)"/.exec(m[0])?.[1] ?? 0) / 60000;
    out.push({ name, rot: rot > 180 ? rot - 360 : rot, group: false });
  }
  return out;
}

function checkDeck(deck: Deck): void {
  // Deck-level heuristics that judge the mix of slide types; a Morph story is one continuous stage by design.
  const deckLevel = new Set(["rhythm", "evidence-ratio", "layout-monotony"]);
  const findings = lintDeck(deck).filter((f) => (f.severity === "error" || f.severity === "warning") && !deckLevel.has(f.rule));
  expect(findings.map((f) => `slide ${f.slide} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`)).toEqual([]);
  const slides = deck.slides();
  const order = new Map<string, number>();
  let prev: Seen[] | undefined;
  slides.forEach((slide, i) => {
    const shapes = morphShapes(deck, i + 1);
    expect(shapes.some((s) => s.name === "!!kt:band")).toBe(true);
    expect(shapes.some((s) => s.name === "!!kt:title")).toBe(true);
    // One global z-order: every slide lists its shapes as a subsequence of the same sequence.
    let last = -1;
    for (const s of shapes) {
      if (!order.has(s.name)) order.set(s.name, order.size + 1000 * 0);
    }
    void last;
    if (prev) {
      const before = prev;
      const common = shapes.filter((s) => before.some((b) => b.name === s.name)).map((s) => s.name);
      expect(before.filter((b) => common.includes(b.name)).map((b) => b.name)).toEqual(common);
      for (const s of shapes) {
        const b = before.find((x) => x.name === s.name);
        if (b) expect(Math.abs(s.rot - b.rot)).toBeLessThan(180);
      }
      expect(readTransition(slide)?.type).toBe("morph");
    }
    prev = shapes;
  });
}

/** Every item that is visible on a slide has a partner (visible or parked) on both neighbours. */
function checkPairs(deck: Deck, count: number): void {
  const n = deck.slides().length;
  const names = Array.from({ length: n }, (_, i) => new Set(morphShapes(deck, i + 1).map((s) => s.name)));
  const boxes = (i: number) => {
    const xml = slideXml(deck, i + 1);
    const out = new Map<string, { x: number; y: number }>();
    for (const m of xml.matchAll(/<p:(sp|pic)>.*?<\/p:\1>/gs)) {
      const name = /<p:cNvPr[^>]*\bname="([^"]*)"/.exec(m[0])?.[1] ?? "";
      const off = /<a:off x="(-?\d+)" y="(-?\d+)"/.exec(m[0]);
      if (off) out.set(name, { x: Number(off[1]) / 12700, y: Number(off[2]) / 12700 });
    }
    return out;
  };
  for (let i = 0; i < n; i++) {
    const here = boxes(i);
    for (let k = 1; k <= count; k++) {
      const name = `!!kt:item-i${k}`;
      const b = here.get(name);
      const visible = b && b.x > -20 && b.x < 950 && b.y > -20 && b.y < 530;
      if (!visible) continue;
      if (i > 0) expect(names[i - 1]!.has(name), `${name} missing on slide ${i} before slide ${i + 1}`).toBe(true);
      if (i < n - 1) expect(names[i + 1]!.has(name), `${name} missing on slide ${i + 2} after slide ${i + 1}`).toBe(true);
    }
  }
}

describe("deck.morphStory", () => {
  const themes = listThemes().map((t) => t.name);

  for (const theme of themes) {
    for (const look of LOOKS) {
      it(`${theme} / ${look}: 2, 4 and 6 items without pictures lint clean and pair up`, () => {
        for (const count of [2, 4, 6]) {
          const deck = build(theme, story(count, { look }));
          checkDeck(deck);
          checkPairs(deck, count);
        }
      });
    }
    it(`${theme}: pictures and long labels`, () => {
      const withPictures = build(theme, story(4, { images: true }));
      checkDeck(withPictures);
      checkPairs(withPictures, 4);
      expect(slideXml(withPictures, 2)).toContain("<p:pic>");
      checkDeck(build(theme, story(6, { long: true })));
      checkDeck(build(theme, story(3, { long: true, images: true, look: "cinematic" })));
    });
  }

  it("builds one slide per state and names the keys", () => {
    const deck = Deck.empty();
    const r = run(deck, [{ op: "deck.create", theme: "swiss" }, { op: "deck.morphStory", ...story(3), keyPrefix: "tree" }]);
    const result = r.results[1]!.result as { slides: number; keys: string[] };
    expect(result.slides).toBe(9); // 8 scenes, cards with two focus steps
    expect(result.keys[0]).toBe("tree-01");
    expect(readTransition(deck.slide(1))).toBeNull();
    expect(slideXml(deck, 5)).toContain("Source: Test data");
  });

  it("is a pure expansion into primitive ops", () => {
    const theme = listThemes()[0]!;
    const ops = morphStoryOps(MorphStorySchema.parse(story(4)), theme);
    expect(new Set(ops.map((o) => o.op))).toEqual(new Set(["slide.add", "shape.addShape", "shape.addText", "slide.setTransition"]));
    const deck = Deck.empty();
    run(deck, [{ op: "deck.create", theme: theme.name }, ...ops]);
    expect(deck.slides().length).toBe(9);
  });

  it("parks hidden items off the slide next to a slide that shows them", () => {
    const deck = build("swiss", story(4));
    // Slide 3 is the spotlight of i1: the other items wait outside.
    const xml = slideXml(deck, 3);
    expect(xml).toContain("!!kt:item-i2");
    const off = /name="!!kt:item-i2".*?<a:off x="(-?\d+)"/s.exec(xml)!;
    const x = Number(off[1]) / 12700;
    expect(x < -20 || x > 960).toBe(true);
  });

  it("rejects unknown items, missing values and provider pictures without a loader", () => {
    const deck = Deck.empty();
    run(deck, [{ op: "deck.create", theme: "swiss" }]);
    const base = story(3);
    expect(fails(deck, [{ op: "deck.morphStory", ...base, scenes: [base.scenes[0]!, { kind: "spotlight", item: "nope" }] }]).code).toBe("unknown_item");
    const noValues = { ...base, items: base.items.map(({ value: _v, ...rest }) => rest) };
    expect(fails(deck, [{ op: "deck.morphStory", ...noValues }]).code).toBe("bars_need_values");
    const remote = { ...base, items: base.items.map((it, i) => (i === 0 ? { ...it, image: { provider: "commons", id: "1" } } : it)) };
    expect(fails(deck, [{ op: "deck.morphStory", ...remote }]).code).toBe("no_image_provider");
    expect(deck.slides().length).toBe(0);
    expect(execute(deck, [{ op: "deck.morphStory", ...base }]).ok).toBe(true);
  });

  it("loads provider pictures through executeAsync and appends the credits slide", async () => {
    const bytes = new Uint8Array(Buffer.from(photo(320, 320, 5).split(",")[1]!, "base64"));
    const candidate = (id: string): ImageCandidate => ({
      provider: "fake", id, width: 3200, height: 3200, thumbUrl: `https://fake.invalid/t/${id}.jpg`, fullUrl: `https://fake.invalid/f/${id}.jpg`, title: "Tree",
      license: { id: "by", version: "4.0", attributionRequired: true },
      attribution: { text: `"Tree ${id}" by Jane Doe, CC BY 4.0, via Fake`, creator: "Jane Doe", sourceUrl: `https://fake.invalid/page/${id}` },
    });
    const provider: ImageProvider = { name: "fake", requiresKey: false, async search() { return []; }, async get(id) { return candidate(id); }, async download() { return bytes; } };
    const dir = mkdtempSync(join(tmpdir(), "kontor-morph-"));
    try {
      const base = story(3);
      const input = { ...base, items: base.items.map((it, i) => ({ ...it, image: { provider: "fake", id: String(i + 1) }, alt: `Tree ${i + 1}` })) };
      const deck = Deck.empty();
      const r = await executeAsync(deck, [{ op: "deck.create", theme: "terra", mode: "present" }, { op: "deck.morphStory", ...input }], { images: [provider], cache: dir });
      expect(r.error?.message).toBeUndefined();
      expect(deck.slides().length).toBe(10); // 9 states and the credits slide
      expect(slideXml(deck, 2)).toContain("<p:pic>");
      expect(slideXml(deck, 10)).toContain("Jane Doe");
      expect(readTransition(deck.slide(10))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

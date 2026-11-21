import { describe, expect, it } from "vitest";
import { lintDeck } from "../src/index.js";
import { deckWith, run } from "./helpers.js";

const story = {
  op: "deck.morphStory",
  look: "minimal",
  items: [
    { id: "one", label: "First" },
    { id: "two", label: "Second" },
    { id: "three", label: "Third" },
  ],
  scenes: [
    { kind: "cover", title: "Three things decide the outcome" },
    { kind: "lineup", title: "All three have to work together" },
    { kind: "spotlight", item: "one", title: "The first one sets the pace" },
    { kind: "spotlight", item: "two", title: "The second one carries the load" },
    { kind: "spotlight", item: "three", title: "The third one keeps it honest" },
    { kind: "statement", text: "None of them works alone." },
    { kind: "closing", title: "Start with the first one today" },
  ],
};
const DECK_WIDE = ["layout-monotony", "rhythm", "evidence-ratio"];
const deckWide = (deck: Parameters<typeof lintDeck>[0]) => lintDeck(deck).filter((f) => DECK_WIDE.includes(f.rule) && f.severity === "warning").map((f) => f.rule);

describe("deck-wide lint rules and Morph scenes", () => {
  it("count a Morph chain as one scene", () => {
    expect(deckWide(deckWith([story]))).toEqual([]);
  });

  it("still fire when the same slides are separate slides (no Morph)", () => {
    const deck = deckWith([story]);
    run(deck, deck.slides().map((_, i) => ({ op: "slide.setTransition", slide: i + 1, type: "fade" })));
    expect(new Set(deckWide(deck)).size).toBeGreaterThan(0);
  });
});

describe("a carried-over title is not a scene", () => {
  it("keeps the deck-wide warnings when slides only share one Morph shape", () => {
    const ops: unknown[] = [];
    for (let i = 1; i <= 7; i++) {
      ops.push({ op: "slide.add", key: `s${i}`, layout: "blank", content: {} });
      ops.push({ op: "shape.addText", slide: `s${i}`, id: "head", morphKey: "head", placeholder: "title", text: `Point number ${i} stands on its own slide`, x: 60, y: 40, w: 800, h: 60, size: 32 });
      ops.push({ op: "shape.addText", slide: `s${i}`, id: `s${i}.body`, text: "A sentence of body text that explains the point in plain words.", x: 60, y: 140, w: 800, h: 200, size: 20 });
      if (i > 1) ops.push({ op: "slide.setTransition", slide: `s${i}`, type: "morph" });
    }
    expect(new Set(deckWide(deckWith(ops))).size).toBeGreaterThan(0);
  });
});

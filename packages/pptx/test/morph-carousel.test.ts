import { describe, expect, it } from "vitest";
import { listThemes } from "@kontor/core";
import { Deck, lintDeck, readTransition, type MorphCarouselInput } from "../src/index.js";
import { fails, photo, run, slideXml } from "./helpers.js";

const LABELS = ["Sunlight zone", "Twilight zone", "Midnight zone", "Abyssal plain", "Deep-sea trench with a long name", "Hadal zone", "Seamount", "Cold seep"];
const TEXT = "Below this line the light no longer reaches the plants. What lives here has to cope with less and less of it, slide after slide.";

function spec(count: number, images = false): MorphCarouselInput {
  return {
    title: "Eight stations decide how far the light reaches",
    cards: Array.from({ length: count }, (_, i) => ({ id: `c${i + 1}`, label: LABELS[i]!, text: TEXT, ...(images ? { image: photo(320, 240, i + 1), alt: `Station ${i + 1}` } : {}) })),
  };
}

function build(theme: string, input: MorphCarouselInput): Deck {
  const deck = Deck.empty();
  run(deck, [{ op: "deck.create", theme, mode: "present" }, { op: "deck.morphCarousel", ...input }]);
  return deck;
}

/** Names of the Morph shapes of a slide, in z-order. */
function morphNames(deck: Deck, index: number): string[] {
  return [...slideXml(deck, index).matchAll(/<p:cNvPr[^>]*\bname="(!![^"]*)"/g)].map((m) => m[1]!);
}

function check(deck: Deck, count: number): void {
  const findings = lintDeck(deck).filter((f) => f.severity === "error" || f.severity === "warning");
  expect(findings.map((f) => `${f.rule} slide ${f.slide ?? "-"}: ${f.message}`)).toEqual([]);
  expect(deck.slides().length).toBe(count);
  for (let i = 1; i <= count; i++) {
    expect(readTransition(deck.slide(i))?.type ?? null).toBe(i === 1 ? null : "morph");
    expect(slideXml(deck, i)).not.toContain("<p:grpSp>");
    expect(slideXml(deck, i)).not.toContain("<p:graphicFrame>");
    if (i === 1) continue;
    // Shapes two neighbouring slides share stand in the same order on both, and the active card is one of them.
    const a = morphNames(deck, i - 1);
    const b = morphNames(deck, i);
    const shared = a.filter((x) => b.includes(x));
    expect(b.filter((x) => a.includes(x))).toEqual(shared);
    expect(shared).toContain("!!kt:car-title");
    expect(shared).toContain(`!!kt:car-c${i}`);
    expect(shared).toContain(`!!kt:car-c${i - 1}`);
  }
}

describe("deck.morphCarousel", () => {
  for (const theme of listThemes().map((t) => t.name)) {
    it(`${theme}: 3, 5 and 8 cards lint clean with a stable shape order`, () => {
      for (const count of [3, 5, 8]) check(build(theme, spec(count)), count);
    });
    it(`${theme}: with pictures`, () => {
      check(build(theme, spec(5, true)), 5);
    });
  }

  it("puts a different card into the active slot on every slide", () => {
    const deck = build("swiss", spec(4));
    const width = (index: number, id: string) => {
      const m = new RegExp(`name="!!kt:car-${id}"[\\s\\S]*?<a:ext cx="(\\d+)" cy="(\\d+)"`).exec(slideXml(deck, index));
      return m ? Number(m[1]) / 12700 : 0;
    };
    for (let i = 1; i <= 4; i++) for (let p = 1; p <= 4; p++) expect(width(i, `c${p}`) > 200).toBe(i === p);
  });

  it("rejects duplicate ids and provider pictures without a loader", () => {
    const base = spec(3);
    const twice = { ...base, cards: base.cards.map((p) => ({ ...p, id: "same" })) };
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.morphCarousel", ...twice }]).code).toBe("duplicate_item");
    const remote = { ...base, cards: base.cards.map((p, i) => (i === 0 ? { ...p, image: { provider: "commons", id: "1" } } : p)) };
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.morphCarousel", ...remote }]).code).toBe("no_image_provider");
  });
});

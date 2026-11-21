import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listThemes, type ImageCandidate, type ImageProvider } from "@kontor/core";
import { Deck, executeAsync, lintDeck, readTransition, type MorphAccordionInput } from "../src/index.js";
import { fails, photo, run, slideXml } from "./helpers.js";

const LABELS = ["Sunlight zone", "Twilight zone", "Midnight zone", "Abyssal plain", "Deep-sea trench with a long name"];
const TEXT = "Below this line the light no longer reaches the plants. What lives here has to cope with less and less of it, slide after slide.";

function spec(count: number, images = false): MorphAccordionInput {
  return {
    title: "Four stations decide how far the light reaches",
    panels: Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, label: LABELS[i]!, text: TEXT, ...(images ? { image: photo(320, 240, i + 1), alt: `Station ${i + 1}` } : {}) })),
  };
}

function build(theme: string, input: MorphAccordionInput): Deck {
  const deck = Deck.empty();
  run(deck, [{ op: "deck.create", theme, mode: "present" }, { op: "deck.morphAccordion", ...input }]);
  return deck;
}

/** Names of the Morph shapes of a slide, in z-order. */
function morphNames(deck: Deck, index: number): string[] {
  return [...slideXml(deck, index).matchAll(/<p:cNvPr[^>]*\bname="(!![^"]*)"/g)].map((m) => m[1]!);
}

function check(deck: Deck, count: number, images: boolean): void {
  const findings = lintDeck(deck).filter((f) => f.severity === "error" || f.severity === "warning");
  expect(findings.map((f) => `${f.rule} slide ${f.slide ?? "-"}: ${f.message}`)).toEqual([]);
  expect(deck.slides().length).toBe(count);
  const first = morphNames(deck, 1);
  // title + per panel: bar, label (+ picture)
  expect(first.length).toBe(1 + count * (images ? 3 : 2));
  for (let i = 1; i <= count; i++) {
    expect(morphNames(deck, i)).toEqual(first);
    expect(readTransition(deck.slide(i))?.type ?? null).toBe(i === 1 ? null : "morph");
    expect(slideXml(deck, i)).not.toContain("<p:grpSp>");
    expect(slideXml(deck, i)).not.toContain("<p:graphicFrame>");
  }
}

describe("deck.morphAccordion", () => {
  for (const theme of listThemes().map((t) => t.name)) {
    it(`${theme}: 3, 4 and 5 panels lint clean with a stable shape order`, () => {
      for (const count of [3, 4, 5]) check(build(theme, spec(count)), count, false);
    });
    it(`${theme}: with pictures`, () => {
      check(build(theme, spec(4, true)), 4, true);
    });
  }

  it("opens a different panel on every slide", () => {
    const deck = build("swiss", spec(4));
    const height = (index: number, id: string) => {
      const m = new RegExp(`name="!!kt:acc-${id}"[\\s\\S]*?<a:ext cx="(\\d+)" cy="(\\d+)"`).exec(slideXml(deck, index));
      return Number(m![2]) / 12700;
    };
    for (let i = 1; i <= 4; i++) for (let p = 1; p <= 4; p++) expect(height(i, `p${p}`) > 100).toBe(i === p);
  });

  it("rejects duplicate ids and provider pictures without a loader", () => {
    const base = spec(3);
    const twice = { ...base, panels: base.panels.map((p) => ({ ...p, id: "same" })) };
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.morphAccordion", ...twice }]).code).toBe("duplicate_item");
    const remote = { ...base, panels: base.panels.map((p, i) => (i === 0 ? { ...p, image: { provider: "commons", id: "1" } } : p)) };
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.morphAccordion", ...remote }]).code).toBe("no_image_provider");
  });

  it("loads provider pictures through executeAsync and appends the credits slide", async () => {
    const bytes = new Uint8Array(Buffer.from(photo(320, 320, 5).split(",")[1]!, "base64"));
    const candidate = (id: string): ImageCandidate => ({
      provider: "fake", id, width: 3200, height: 3200, thumbUrl: `https://fake.invalid/t/${id}.jpg`, fullUrl: `https://fake.invalid/f/${id}.jpg`, title: "Reef",
      license: { id: "by", version: "4.0", attributionRequired: true },
      attribution: { text: `"Reef ${id}" by Jane Doe, CC BY 4.0, via Fake`, creator: "Jane Doe", sourceUrl: `https://fake.invalid/page/${id}` },
    });
    const provider: ImageProvider = { name: "fake", requiresKey: false, async search() { return []; }, async get(id) { return candidate(id); }, async download() { return bytes; } };
    const dir = mkdtempSync(join(tmpdir(), "kontor-accordion-"));
    try {
      const base = spec(3);
      const input = { ...base, panels: base.panels.map((p, i) => ({ ...p, image: { provider: "fake", id: String(i + 1) }, alt: `Reef ${i + 1}` })) };
      const deck = Deck.empty();
      const r = await executeAsync(deck, [{ op: "deck.create", theme: "terra", mode: "present" }, { op: "deck.morphAccordion", ...input }], { images: [provider], cache: dir });
      expect(r.error?.message).toBeUndefined();
      expect(deck.slides().length).toBe(4); // 3 states and the credits slide
      expect(slideXml(deck, 2)).toContain("<p:pic>");
      expect(slideXml(deck, 4)).toContain("Jane Doe");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

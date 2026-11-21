import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listThemes, type ImageCandidate, type ImageProvider } from "@kontor/core";
import { Deck, executeAsync, lintDeck, readTransition, type MorphGalleryInput } from "../src/index.js";
import { fails, photo, run, slideXml } from "./helpers.js";

const CAPTIONS = [
  "Below 200 metres the light no longer feeds any plant.",
  "Light can be measured down to about 1,000 metres.",
  "Animals were still found at a depth of 4,000 metres.",
  "Two people reached the deepest point of the sea in 1960.",
  "The way back up took more than three hours.",
  "Nobody returned to this place for the next fifty years.",
];

function spec(count: number, extra: Partial<MorphGalleryInput["pictures"][number]> = {}): MorphGalleryInput {
  return {
    title: "Four stations decide how far the light reaches",
    pictures: Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, image: photo(320, 240, i + 1), alt: `Station ${i + 1}`, caption: CAPTIONS[i]!, ...extra })),
  };
}

function build(theme: string, input: MorphGalleryInput): Deck {
  const deck = Deck.empty();
  run(deck, [{ op: "deck.create", theme, mode: "present" }, { op: "deck.morphGallery", ...input }]);
  return deck;
}

/** Names of the Morph shapes of a slide, in z-order. */
function morphNames(deck: Deck, index: number): string[] {
  return [...slideXml(deck, index).matchAll(/<p:cNvPr[^>]*\bname="(!![^"]*)"/g)].map((m) => m[1]!);
}

function check(deck: Deck, count: number): void {
  const findings = lintDeck(deck).filter((f) => f.severity === "error" || f.severity === "warning");
  expect(findings.map((f) => `${f.rule} slide ${f.slide ?? "-"}: ${f.message}`)).toEqual([]);
  expect(deck.slides().length).toBe(count + 2);
  const all = morphNames(deck, 1);
  // every picture, the shade and the title
  expect(all.length).toBe(count + 2);
  expect(morphNames(deck, count + 2)).toEqual(all);
  for (let i = 1; i <= count + 2; i++) {
    const names = morphNames(deck, i);
    // the shapes of a slide keep the order of the overview, and every slide shares shapes with the one before
    expect(names).toEqual(all.filter((n) => names.includes(n)));
    expect(names).toContain("!!kt:gal-shade");
    expect(names).toContain("!!kt:gal-title");
    if (i > 1) {
      const before = morphNames(deck, i - 1);
      expect(names.filter((n) => before.includes(n)).length).toBeGreaterThanOrEqual(3);
      if (i <= count + 1) expect(names).toContain(`!!kt:gal-p${i - 1}`);
    }
    expect(readTransition(deck.slide(i))?.type ?? null).toBe(i === 1 ? null : "morph");
    expect(slideXml(deck, i)).not.toContain("<p:grpSp>");
    expect(slideXml(deck, i)).not.toContain("<p:graphicFrame>");
  }
}

describe("deck.morphGallery", () => {
  for (const theme of listThemes().map((t) => t.name)) {
    it(`${theme}: 3, 4 and 6 pictures lint clean with a stable shape order`, () => {
      for (const count of [3, 4, 6]) check(build(theme, spec(count)), count);
    });
  }

  it("fills the slide with the active picture and brings its neighbours in from the side", () => {
    const deck = build("swiss", spec(4));
    const box = (index: number, id: string) => {
      const m = new RegExp(`name="!!kt:gal-${id}"[\\s\\S]*?<a:off x="(-?\\d+)" y="(-?\\d+)"/><a:ext cx="(\\d+)" cy="(\\d+)"`).exec(slideXml(deck, index));
      return m ? { x: Number(m[1]) / 12700, w: Number(m[3]) / 12700, h: Number(m[4]) / 12700 } : null;
    };
    for (let p = 1; p <= 4; p++) {
      const full = box(p + 1, `p${p}`)!;
      expect([Math.round(full.x), Math.round(full.w), Math.round(full.h)]).toEqual([0, 960, 540]);
    }
    // on the slide of picture 2: picture 1 waits on the left, picture 3 on the right, picture 4 is not there
    expect(box(3, "p1")!.x).toBeLessThan(-100);
    expect(box(3, "p3")!.x).toBeGreaterThan(960);
    expect(box(3, "p4")).toBeNull();
  });

  it("accepts zoom and focus for the close-up", () => {
    check(build("midnight", spec(3, { zoom: 2, focus: { x: 0.6, y: 0.4 } })), 3);
  });

  it("rejects duplicate ids and provider pictures without a loader", () => {
    const base = spec(3);
    const twice = { ...base, pictures: base.pictures.map((p) => ({ ...p, id: "same" })) };
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.morphGallery", ...twice }]).code).toBe("duplicate_item");
    const remote = { ...base, pictures: base.pictures.map((p, i) => (i === 0 ? { ...p, image: { provider: "commons", id: "1" } } : p)) };
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.morphGallery", ...remote }]).code).toBe("no_image_provider");
  });

  it("loads provider pictures through executeAsync and appends the credits slide", async () => {
    const bytes = new Uint8Array(Buffer.from(photo(320, 320, 5).split(",")[1]!, "base64"));
    const candidate = (id: string): ImageCandidate => ({
      provider: "fake", id, width: 3200, height: 3200, thumbUrl: `https://fake.invalid/t/${id}.jpg`, fullUrl: `https://fake.invalid/f/${id}.jpg`, title: "Reef",
      license: { id: "by", version: "4.0", attributionRequired: true },
      attribution: { text: `"Reef ${id}" by Jane Doe, CC BY 4.0, via Fake`, creator: "Jane Doe", sourceUrl: `https://fake.invalid/page/${id}` },
    });
    const provider: ImageProvider = { name: "fake", requiresKey: false, async search() { return []; }, async get(id) { return candidate(id); }, async download() { return bytes; } };
    const dir = mkdtempSync(join(tmpdir(), "kontor-gallery-"));
    try {
      const base = spec(3);
      const input = { ...base, pictures: base.pictures.map((p, i) => ({ ...p, image: { provider: "fake", id: String(i + 1) } })) };
      const deck = Deck.empty();
      const r = await executeAsync(deck, [{ op: "deck.create", theme: "terra", mode: "present" }, { op: "deck.morphGallery", ...input }], { images: [provider], cache: dir });
      expect(r.error?.message).toBeUndefined();
      expect(deck.slides().length).toBe(6); // overview, 3 pictures, overview and the credits slide
      expect(slideXml(deck, 2)).toContain("<p:pic>");
      expect(slideXml(deck, 6)).toContain("Jane Doe");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

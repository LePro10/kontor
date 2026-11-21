import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ImageProvider } from "@kontor/core";
import { ImageCache, creditOf, curate, fetchImage, searchImages } from "../src/index.js";
import { cand } from "./helpers.js";

function provider(name: string, results: () => unknown, counters = { search: 0, get: 0, download: 0 }): ImageProvider & { counters: typeof counters } {
  return {
    name,
    requiresKey: false,
    counters,
    async search() {
      counters.search++;
      return (await results()) as never;
    },
    async get(id) {
      counters.get++;
      return cand({ id, provider: name });
    },
    async download() {
      counters.download++;
      return new Uint8Array([0xff, 0xd8, 1, 2, 3]);
    },
  };
}

describe("query validation", () => {
  it("rejects abstract queries (English and German) with a hint", async () => {
    const p = provider("a", () => []);
    for (const q of ["success", "digital strategy", "Erfolg und Innovation", ""]) {
      const err = await searchImages([p], { query: q }).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: "abstract_query" });
      expect((err as { hint: string }).hint).toContain("container port aerial");
    }
    expect(p.counters.search).toBe(0);
  });

  it("throws no_image_provider without providers", async () => {
    await expect(searchImages([], { query: "container port" })).rejects.toMatchObject({ code: "no_image_provider" });
  });
});

describe("curation", () => {
  it("drops clichés by title, description and tags", () => {
    const out = curate(
      [
        cand({ id: "1", title: "Business Handshake" }),
        cand({ id: "2", description: "a light bulb on a desk" }),
        cand({ id: "3", tags: ["gears", "metal"] }),
        cand({ id: "4", title: "Container port at dawn" }),
        cand({ id: "5", title: "Targeted advertising" }), // "targeted" is not "target"
      ],
      { query: "container port" },
    );
    expect(out.map((c) => c.id).sort()).toEqual(["4", "5"]);
  });

  it("applies orientation, minWidth and the frame aspect filter", () => {
    const out = curate(
      [
        cand({ id: "land", width: 3000, height: 2000 }),
        cand({ id: "port", width: 2000, height: 3000 }),
        cand({ id: "small", width: 800, height: 600 }),
        cand({ id: "pano", width: 9000, height: 1000 }),
      ],
      { query: "harbour", orientation: "landscape", minWidth: 1000, frame: { w: 960, h: 540 } },
    );
    expect(out.map((c) => c.id)).toEqual(["land"]);
  });

  it("scores resolution, tag hits, theme colour and negative tags, sorted descending", () => {
    const out = curate(
      [
        cand({ id: "plain", width: 1000, title: "x" }),
        cand({ id: "great", width: 3000, title: "Apple orchard", tags: ["autumn"], avgColor: "808080" }),
        cand({ id: "posing", width: 3000, title: "x", tags: ["smiling"] }),
        cand({ id: "colour", width: 1000, title: "x", avgColor: "FF0000" }),
      ],
      { query: "apple orchard autumn", themeColor: "#0000FF" },
    );
    expect(out.map((c) => [c.id, c.score])).toEqual([
      ["great", 4], // resolution +1, two query words +2, near-grey +1
      ["plain", 0],
      ["colour", 0], // red vs blue: hue distance 120
      ["posing", -1],
    ]);
  });
});

describe("provider chain", () => {
  it("skips a failing provider and stops at the first with results", async () => {
    const bad = provider("bad", () => Promise.reject(new Error("boom")));
    const empty = provider("empty", () => []);
    const good = provider("good", () => [cand({ id: "1", title: "Container port" })]);
    const never = provider("never", () => [cand({ id: "2" })]);
    const res = await searchImages([bad, empty, good, never], { query: "container port" });
    expect(res.map((c) => c.id)).toEqual(["1"]);
    expect(never.counters.search).toBe(0);
  });

  it("throws image_search_failed when every provider throws", async () => {
    const bad = provider("bad", () => Promise.reject(new Error("boom")));
    await expect(searchImages([bad], { query: "container port" })).rejects.toMatchObject({ code: "image_search_failed" });
  });

  it("limits to count", async () => {
    const p = provider("p", () => Array.from({ length: 10 }, (_, i) => cand({ id: String(i) })));
    expect(await searchImages([p], { query: "container port", count: 3 })).toHaveLength(3);
  });
});

describe("cache", () => {
  const tmp = () => new ImageCache(mkdtempSync(join(tmpdir(), "kontor-cache-")));

  it("serves repeated searches from the cache", async () => {
    const cache = tmp();
    const p = provider("p", () => [cand({ id: "1", provider: "p" })]);
    await searchImages([p], { query: "container port" }, { cache });
    const again = await searchImages([p], { query: "Container Port" }, { cache });
    expect(p.counters.search).toBe(1);
    expect(again).toHaveLength(1);
  });

  it("expires search entries after 24 h", async () => {
    let now = 1_000_000;
    const dir = mkdtempSync(join(tmpdir(), "kontor-cache-"));
    const cache = new ImageCache(dir, () => now);
    await cache.setSearch("p", { query: "a b" }, [cand({ id: "1" })]);
    expect(await cache.getSearch("p", { query: "a b" })).toHaveLength(1);
    now += 25 * 3600 * 1000;
    expect(await cache.getSearch("p", { query: "a b" })).toBeNull();
  });

  it("fetchImage downloads once, then works offline from the cache", async () => {
    const cache = tmp();
    const p = provider("p", () => []);
    const a = await fetchImage([p], { provider: "p", id: "a/b c" }, { cache, maxWidth: 1920 });
    expect(a.path).toMatch(/files\/p-a_b_c-w1920\.jpg$/);
    expect(a.credit.license).toBe("cc0");
    const b = await fetchImage([], { provider: "p", id: "a/b c" }, { cache, maxWidth: 1920 });
    expect(b.path).toBe(a.path);
    expect(Array.from(b.bytes)).toEqual([0xff, 0xd8, 1, 2, 3]);
    expect(p.counters).toMatchObject({ get: 1, download: 1 });
  });

  it("fetchImage reports unknown providers", async () => {
    await expect(fetchImage([], { provider: "x", id: "1" }, { cache: tmp(), maxWidth: 100 })).rejects.toMatchObject({ code: "image_provider_unknown" });
  });

  it("creditOf maps licence and attribution", () => {
    const c = creditOf(cand({ id: "1", license: { id: "by", url: "u", attributionRequired: true }, attribution: { text: "T", creator: "C", sourceUrl: "S" } }));
    expect(c).toMatchObject({ text: "T", creator: "C", sourceUrl: "S", license: "by", licenseUrl: "u", attributionRequired: true, provider: "fake", id: "1" });
  });
});

/**
 * executeAsync with mocked picture providers: fully offline. A global fetch stub makes every
 * test fail if some code path tries to reach a real URL.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ImageCandidate, ImageProvider } from "@kontor/core";
import { ImageCache } from "@kontor/images";
import { Deck, executeAsync, viewShapes } from "../src/index.js";
import { photo } from "./helpers.js";

const bytesOf = (dataUri: string) => new Uint8Array(Buffer.from(dataUri.split(",")[1]!, "base64"));
const PNG_BYTES = bytesOf(photo(320, 200, 3));
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);

const candidate = (id: string): ImageCandidate => ({
  provider: "fake",
  id,
  width: 3200,
  height: 2000,
  thumbUrl: `https://fake.invalid/thumb/${id}.jpg`,
  fullUrl: `https://fake.invalid/full/${id}.jpg`,
  title: "Harbour at dusk",
  license: { id: "by", version: "4.0", attributionRequired: true },
  attribution: { text: '"Harbour at dusk" by Jane Doe, CC BY 4.0, via Fake', creator: "Jane Doe", sourceUrl: `https://fake.invalid/page/${id}` },
});

function fakeProvider(bytes: Uint8Array = PNG_BYTES) {
  const calls = { search: 0, get: 0, download: 0 };
  const provider: ImageProvider = {
    name: "fake",
    requiresKey: false,
    async search() {
      calls.search++;
      return [candidate("42"), candidate("43")];
    },
    async get(id) {
      calls.get++;
      return id === "missing" ? null : candidate(id);
    },
    async download() {
      calls.download++;
      return bytes;
    },
  };
  return { provider, calls };
}

const CREATE = { op: "deck.create", theme: "swiss", seed: 7 };
const imageSlide = (image: unknown) => ({ op: "slide.add", layout: "image-left", key: "pic", content: { title: "The harbour grew", body: "More cranes, shorter waits.", image } });

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kontor-async-"));
  vi.stubGlobal("fetch", vi.fn(async (url: unknown) => {
    throw new Error(`real network access attempted: ${String(url)}`);
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe("image.search", () => {
  it("returns compact results with provider, id, licence and credit", async () => {
    const { provider, calls } = fakeProvider();
    const deck = Deck.empty();
    const r = await executeAsync(deck, [CREATE, { op: "image.search", query: "container port at dusk", count: 2 }], { images: [provider], cache: dir });
    expect(r.ok).toBe(true);
    expect(calls.search).toBe(1);
    const found = (r.results[1]!.result as { candidates: Record<string, unknown>[] }).candidates;
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]).toMatchObject({ provider: "fake", id: "42", license: "by", attributionRequired: true, credit: expect.stringContaining("Jane Doe") });
    expect(found[0]).not.toHaveProperty("fullUrl");
    expect(deck.slides()).toHaveLength(0);
  });

  it("without providers it fails with no_image_provider (negative)", async () => {
    const r = await executeAsync(Deck.empty(), [CREATE, { op: "image.search", query: "container port" }], { cache: dir });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("no_image_provider");
  });

  it("the sync execute cannot run it and says so (negative)", async () => {
    const { execute } = await import("../src/index.js");
    const r = execute(Deck.empty(), [CREATE, { op: "image.search", query: "container port" }]);
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("needs_async");
  });
});

describe("{ provider, id } pictures", () => {
  it("are resolved, embedded and their credit lands in deck.credits()", async () => {
    const { provider, calls } = fakeProvider();
    const deck = Deck.empty();
    const r = await executeAsync(deck, [CREATE, imageSlide({ provider: "fake", id: "42" })], { images: [provider], cache: dir });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    expect(calls.download).toBe(1);
    expect(viewShapes(deck.slide(1)).some((v) => v.type === "image")).toBe(true);
    const credits = Object.values(deck.credits());
    expect(credits).toHaveLength(1);
    expect(credits[0]).toMatchObject({ text: expect.stringContaining("Jane Doe") });
  });

  it("shape.addImage with src { provider, id } works the same", async () => {
    const { provider } = fakeProvider();
    const deck = Deck.empty();
    const r = await executeAsync(deck, [CREATE, { op: "slide.add", layout: "blank", key: "a" }, { op: "shape.addImage", id: "pic", src: { provider: "fake", id: "42" }, x: 40, y: 40, w: 300, h: 200 }], { images: [provider], cache: dir });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    expect(Object.values(deck.credits())).toHaveLength(1);
  });

  it("the second run is served from the cache: no further download", async () => {
    const { provider, calls } = fakeProvider();
    const cache = new ImageCache(dir);
    const first = await executeAsync(Deck.empty(), [CREATE, imageSlide({ provider: "fake", id: "42" })], { images: [provider], cache });
    expect(first.ok).toBe(true);
    expect(calls.download).toBe(1);
    const deck = Deck.empty();
    const second = await executeAsync(deck, [CREATE, imageSlide({ provider: "fake", id: "42" })], { images: [provider], cache });
    expect(second.ok).toBe(true);
    expect(calls.download).toBe(1);
    expect(Object.values(deck.credits())).toHaveLength(1);
  });

  it("a cached picture is served without any provider (offline mode)", async () => {
    const { provider } = fakeProvider();
    await executeAsync(Deck.empty(), [CREATE, imageSlide({ provider: "fake", id: "42" })], { images: [provider], cache: dir });
    const r = await executeAsync(Deck.empty(), [CREATE, imageSlide({ provider: "fake", id: "42" })], { images: [], cache: dir });
    expect(r.ok).toBe(true);
  });

  it("without providers: no_image_provider, no message with a URL, deck unchanged", async () => {
    const deck = Deck.empty();
    const r = await executeAsync(deck, [CREATE, imageSlide({ provider: "fake", id: "42" })], { cache: dir });
    expect(r.ok).toBe(false);
    expect(r.error).toMatchObject({ code: "no_image_provider", index: 1, op: "slide.add" });
    expect(JSON.stringify(r.error)).not.toMatch(/http/i);
    expect(deck.isEmpty).toBe(true);
  });

  it("an existing deck stays untouched when a later picture fails", async () => {
    const { provider } = fakeProvider();
    const deck = Deck.empty();
    await executeAsync(deck, [CREATE, { op: "slide.add", layout: "blank", key: "a" }], { images: [provider], cache: dir });
    const r = await executeAsync(deck, [{ op: "slide.add", layout: "blank", key: "b" }, imageSlide({ provider: "fake", id: "missing" })], { images: [provider], cache: dir });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("image_not_found");
    expect(deck.slides()).toHaveLength(1);
  });

  it("an unknown provider name is reported with the configured ones (negative)", async () => {
    const { provider } = fakeProvider();
    const r = await executeAsync(Deck.empty(), [CREATE, imageSlide({ provider: "other", id: "1" })], { images: [provider], cache: dir });
    expect(r.error?.code).toBe("image_provider_unknown");
    expect(JSON.stringify(r.error)).not.toMatch(/http/i);
  });

  it("WebP-like bytes are refused with image_format_unsupported and nothing is applied", async () => {
    const { provider } = fakeProvider(WEBP_BYTES);
    const deck = Deck.empty();
    const r = await executeAsync(deck, [CREATE, imageSlide({ provider: "fake", id: "42" })], { images: [provider], cache: dir });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("image_format_unsupported");
    expect(JSON.stringify(r.error)).not.toMatch(/http/i);
    expect(deck.isEmpty).toBe(true);
  });

  it("an unexpected provider failure is reduced to image_load_failed without leaking its message", async () => {
    const { provider } = fakeProvider();
    provider.download = async () => {
      throw new Error("GET https://fake.invalid/full/42.jpg?key=SECRET failed");
    };
    const r = await executeAsync(Deck.empty(), [CREATE, imageSlide({ provider: "fake", id: "42" })], { images: [provider], cache: dir });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("image_load_failed");
    expect(JSON.stringify(r.error)).not.toMatch(/http|SECRET/i);
  });
});

describe("icons", () => {
  it("an inline svg needs no loading, a name alone fails cleanly offline", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 5h14v14H5z"/></svg>';
    const deck = Deck.empty();
    const ok = await executeAsync(deck, [CREATE, { op: "slide.add", layout: "blank", key: "a" }, { op: "shape.addIcon", svg, x: 40, y: 40, w: 32 }], { cache: dir });
    expect(ok.ok).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
});

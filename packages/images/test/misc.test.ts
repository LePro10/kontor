import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImageCache, fetchIcon, loadDotEnv, providersFromEnv, rasterizeSvg } from "../src/index.js";
import { fakeFetch } from "./helpers.js";

describe("loadDotEnv", () => {
  it("parses values, quotes, comments and export", () => {
    const dir = mkdtempSync(join(tmpdir(), "kontor-env-"));
    writeFileSync(
      join(dir, ".env"),
      ['# comment', 'PEXELS_API_KEY=abc123', 'UNSPLASH_ACCESS_KEY="q w#x"', "export A='single # kept'", "B=val # trailing", "", "not a line", "EMPTY="].join("\n"),
    );
    expect(loadDotEnv(dir)).toEqual({ PEXELS_API_KEY: "abc123", UNSPLASH_ACCESS_KEY: "q w#x", A: "single # kept", B: "val", EMPTY: "" });
  });
  it("returns {} without a file", () => {
    expect(loadDotEnv(mkdtempSync(join(tmpdir(), "kontor-env-")))).toEqual({});
  });
});

describe("providersFromEnv", () => {
  it("orders unsplash, pexels, openverse, commons", () => {
    expect(providersFromEnv({ UNSPLASH_ACCESS_KEY: "a", PEXELS_API_KEY: "b" }).map((p) => p.name)).toEqual(["unsplash", "pexels", "openverse", "commons"]);
    expect(providersFromEnv({}).map((p) => p.name)).toEqual(["openverse", "commons"]);
  });
});

describe("icons", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="red"/></svg>';
  it("fetches from the pinned CDN path and caches", async () => {
    const { fetch, calls } = fakeFetch((u) => (u.pathname.endsWith("/arrow-right.svg") ? new Response(svg) : new Response("Not found", { status: 404 })));
    const cache = new ImageCache(mkdtempSync(join(tmpdir(), "kontor-icons-")));
    expect(await fetchIcon("lucide", "arrow-right", { cache, fetch })).toBe(svg);
    expect(calls[0]!.url).toBe("https://cdn.jsdelivr.net/npm/lucide-static@0.460.0/icons/arrow-right.svg");
    expect(await fetchIcon("lucide", "arrow-right", { cache, fetch })).toBe(svg);
    expect(calls).toHaveLength(1);
    await fetchIcon("tabler", "arrow-right", { fetch });
    expect(calls[1]!.url).toBe("https://cdn.jsdelivr.net/npm/@tabler/icons@3.24.0/icons/outline/arrow-right.svg");
  });
  it("rejects bad names and unknown icons", async () => {
    const { fetch } = fakeFetch(() => new Response("Not found", { status: 404 }));
    await expect(fetchIcon("lucide", "../x", { fetch })).rejects.toMatchObject({ code: "icon_not_found" });
    await expect(fetchIcon("lucide", "nope", { fetch })).rejects.toMatchObject({ code: "icon_not_found" });
  });
});

const hasResvg = await import("@resvg/resvg-wasm").then(() => true, () => false);
describe.skipIf(!hasResvg)("rasterizeSvg", () => {
  it("renders a tiny SVG to PNG at the requested width", async () => {
    const png = await rasterizeSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>', 40);
    expect(Array.from(png.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
    const { decodeImage } = await import("../src/index.js");
    const r = decodeImage(png)!;
    expect([r.width, r.height]).toEqual([40, 40]);
    expect(Array.from(r.data.subarray(0, 4))).toEqual([255, 0, 0, 255]);
  });
});

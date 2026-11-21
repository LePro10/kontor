import type { ImageCandidate } from "@kontor/core";
import type { Raster } from "../src/pixels.js";

export type Handler = (url: URL, init: RequestInit | undefined) => Response | undefined;

/** Fake fetch: the first handler that returns a Response wins; unknown URLs give 599. Records all calls. */
export function fakeFetch(...handlers: Handler[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    calls.push({ url: url.href, headers: { ...(init?.headers as Record<string, string> | undefined) } });
    for (const h of handlers) {
      const r = h(url, init);
      if (r) return r;
    }
    return new Response("unexpected", { status: 599 });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function cand(over: Partial<ImageCandidate> & { id: string }): ImageCandidate {
  return {
    provider: "fake",
    width: 2400,
    height: 1600,
    thumbUrl: "https://example.test/t.jpg",
    fullUrl: "https://example.test/f.jpg",
    license: { id: "cc0", attributionRequired: false },
    attribution: { text: "x", sourceUrl: "https://example.test" },
    ...over,
  };
}

export function raster(w: number, h: number, f: (x: number, y: number) => [number, number, number, number?]): Raster {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = f(x, y);
      data.set([r, g, b, a], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

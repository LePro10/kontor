import type { ImageCandidate, ImageProvider, ImageQuery } from "@kontor/core";
import { Http, clampCount, type ProviderOptions } from "../http.js";
import { hexToRgb, rgbToHsv } from "../pixels.js";

export interface UnsplashOptions extends ProviderOptions {
  key: string;
  /** utm_source for links back to Unsplash (their guidelines ask for the app name). */
  appName?: string;
}

interface UsPhoto {
  id: string;
  width: number;
  height: number;
  description?: string | null;
  alt_description?: string | null;
  color?: string | null;
  urls: { raw: string; thumb?: string; small?: string; regular?: string };
  links: { html: string };
  user?: { name?: string };
  tags?: { title?: string }[];
}

const BASE = "https://api.unsplash.com";

/** Unsplash only knows named colours; map a hex to the nearest one. */
export function unsplashColor(hex: string): string | undefined {
  const rgb = hexToRgb(hex);
  if (!rgb) return undefined;
  const { h, s, v } = rgbToHsv(rgb.r, rgb.g, rgb.b);
  if (v < 0.2) return "black";
  if (s < 0.12) return v > 0.85 ? "white" : "black_and_white";
  if (h < 15 || h >= 345) return "red";
  if (h < 40) return "orange";
  if (h < 70) return "yellow";
  if (h < 165) return "green";
  if (h < 200) return "teal";
  if (h < 260) return "blue";
  if (h < 300) return "purple";
  return "magenta";
}

export function unsplash(options: UnsplashOptions): ImageProvider {
  const http = new Http("unsplash", options);
  const headers = { Authorization: `Client-ID ${options.key}`, "Accept-Version": "v1" };
  const utm = `utm_source=${encodeURIComponent(options.appName ?? "image-search-client")}&utm_medium=referral`;
  const triggered = new Set<string>();

  function map(p: UsPhoto): ImageCandidate {
    const creator = p.user?.name;
    const tags = (p.tags ?? []).map((t) => t.title).filter((t): t is string => !!t);
    return {
      provider: "unsplash",
      id: p.id,
      width: p.width,
      height: p.height,
      thumbUrl: p.urls.small ?? p.urls.thumb ?? p.urls.raw,
      fullUrl: p.urls.raw,
      title: p.alt_description ?? undefined,
      description: p.description ?? p.alt_description ?? undefined,
      tags: tags.length ? tags : undefined,
      avgColor: p.color?.replace("#", "").toUpperCase() || undefined,
      license: { id: "unsplash", url: "https://unsplash.com/license", attributionRequired: false },
      attribution: {
        text: `Photo by ${creator ?? "unknown"} on Unsplash`,
        creator,
        sourceUrl: `${p.links.html}${p.links.html.includes("?") ? "&" : "?"}${utm}`,
      },
    };
  }

  return {
    name: "unsplash",
    requiresKey: true,
    async search(query: ImageQuery, signal?: AbortSignal) {
      const p = new URLSearchParams({ query: query.query, per_page: String(clampCount(query.count, 2, 30)) });
      if (query.orientation) p.set("orientation", query.orientation === "square" ? "squarish" : query.orientation);
      const color = query.color ? unsplashColor(query.color) : undefined;
      if (color) p.set("color", color);
      if (query.locale) p.set("lang", query.locale.slice(0, 2));
      const json = await http.getJson<{ results?: UsPhoto[] }>(`${BASE}/search/photos?${p}`, { headers, signal });
      return (json?.results ?? []).map(map);
    },
    async get(id, signal) {
      if (!/^[\w-]+$/.test(id)) return null;
      const p = await http.getJson<UsPhoto>(`${BASE}/photos/${id}`, { headers, signal, allow404: true });
      return p ? map(p) : null;
    },
    async download(candidate, maxWidth, signal) {
      const sep = candidate.fullUrl.includes("?") ? "&" : "?";
      const bytes = (await http.getBytes(`${candidate.fullUrl}${sep}w=${maxWidth}&q=85&fm=jpg`, { signal }))!;
      if (!triggered.has(candidate.id)) {
        triggered.add(candidate.id);
        // API guideline: report the download once (this is the documented download_location endpoint).
        await http.getBytes(`${BASE}/photos/${encodeURIComponent(candidate.id)}/download`, { headers, signal }).catch(() => undefined);
      }
      return bytes;
    },
  };
}

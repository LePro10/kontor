import type { ImageCandidate, ImageProvider, ImageQuery } from "@kontor/core";
import { Http, clampCount, type ProviderOptions } from "../http.js";

export interface PexelsOptions extends ProviderOptions {
  key: string;
}

interface PxPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer?: string;
  avg_color?: string | null;
  alt?: string | null;
  src: { original: string; large2x?: string; medium?: string; small?: string; tiny?: string };
}

const BASE = "https://api.pexels.com/v1";

export function pexels(options: PexelsOptions): ImageProvider {
  const http = new Http("pexels", options);
  const headers = { Authorization: options.key };

  function map(p: PxPhoto): ImageCandidate {
    const creator = p.photographer;
    return {
      provider: "pexels",
      id: String(p.id),
      width: p.width,
      height: p.height,
      thumbUrl: p.src.medium ?? p.src.small ?? p.src.original,
      fullUrl: p.src.original,
      title: p.alt ?? undefined,
      description: p.alt ?? undefined,
      avgColor: p.avg_color?.replace("#", "").toUpperCase() || undefined,
      license: { id: "pexels", url: "https://www.pexels.com/license/", attributionRequired: false },
      attribution: { text: `Photo by ${creator ?? "unknown"} on Pexels`, creator, sourceUrl: p.url },
    };
  }

  return {
    name: "pexels",
    requiresKey: true,
    async search(query: ImageQuery, signal?: AbortSignal) {
      const p = new URLSearchParams({ query: query.query, per_page: String(clampCount(query.count, 2, 80)) });
      if (query.orientation) p.set("orientation", query.orientation);
      if (query.color) p.set("color", query.color.replace("#", ""));
      if (query.locale) p.set("locale", query.locale);
      const json = await http.getJson<{ photos?: PxPhoto[] }>(`${BASE}/search?${p}`, { headers, signal });
      return (json?.photos ?? []).map(map);
    },
    async get(id, signal) {
      if (!/^\d+$/.test(id)) return null;
      const p = await http.getJson<PxPhoto>(`${BASE}/photos/${id}`, { headers, signal, allow404: true });
      return p ? map(p) : null;
    },
    async download(candidate, maxWidth, signal) {
      // The image CDN needs no key; the Authorization header stays on the API host.
      return (await http.getBytes(`${candidate.fullUrl}?auto=compress&cs=tinysrgb&w=${maxWidth}`, { signal }))!;
    },
  };
}

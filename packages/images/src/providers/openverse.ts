import type { ImageCandidate, ImageProvider, ImageQuery } from "@kontor/core";
import { Http, licenseAllowed, type ProviderOptions } from "../http.js";

export interface OpenverseOptions extends ProviderOptions {
  /** Restrict to `category=photograph`. */
  photographsOnly?: boolean;
}

interface OvResult {
  id: string;
  title?: string | null;
  url?: string | null;
  thumbnail?: string | null;
  width?: number | null;
  height?: number | null;
  creator?: string | null;
  license?: string;
  license_version?: string | null;
  license_url?: string | null;
  foreign_landing_url?: string | null;
  attribution?: string | null;
  tags?: { name: string }[] | null;
}

const BASE = "https://api.openverse.org/v1/images/";

export function openverse(options: OpenverseOptions = {}): ImageProvider {
  const http = new Http("openverse", options);

  function map(r: OvResult): ImageCandidate | null {
    if (!r.id || !r.url || !r.license) return null;
    const license = r.license.toLowerCase();
    const credited = !(license === "cc0" || license === "pdm");
    const tags = (r.tags ?? []).map((t) => t.name).filter(Boolean);
    const title = r.title ?? undefined;
    const text =
      r.attribution ??
      `"${title ?? "Untitled"}"${r.creator ? ` by ${r.creator}` : ""}, ${license.toUpperCase()}${r.license_version ? ` ${r.license_version}` : ""}, via Openverse`;
    return {
      provider: "openverse",
      id: r.id,
      width: r.width ?? 0,
      height: r.height ?? 0,
      thumbUrl: r.thumbnail ?? r.url,
      fullUrl: r.url,
      title,
      tags: tags.length ? tags : undefined,
      license: {
        id: license,
        version: r.license_version ?? undefined,
        url: r.license_url ?? undefined,
        attributionRequired: credited,
      },
      attribution: {
        text,
        creator: r.creator ?? undefined,
        sourceUrl: r.foreign_landing_url ?? r.url,
      },
    };
  }

  return {
    name: "openverse",
    requiresKey: false,
    async search(query: ImageQuery, signal?: AbortSignal) {
      const p = new URLSearchParams({
        q: query.query,
        license_type: "commercial,modification",
        // Anonymous clients may ask for at most 20 per page.
        page_size: String(Math.max(1, Math.min(20, Math.round((query.count ?? 8) * 2.5)))),
        mature: "false",
        // This source answers with WebP whatever the file name says; Office cannot embed that.
        excluded_source: "rawpixel",
      });
      if (query.orientation) {
        p.set("aspect_ratio", { landscape: "wide", portrait: "tall", square: "square" }[query.orientation]);
      }
      // Most indexed pictures are 1024 px Flickr sizes; ask for large ones when the frame needs them.
      if ((query.minWidth ?? 0) >= 1400) p.set("size", "large");
      if (options.photographsOnly) p.set("category", "photograph");
      const json = await http.getJson<{ results?: OvResult[] }>(`${BASE}?${p}`, { signal });
      return (json?.results ?? [])
        .map(map)
        .filter((c): c is ImageCandidate => c !== null && licenseAllowed(c.license.id, query.allowShareAlike));
    },
    async get(id, signal) {
      if (!/^[\w-]+$/.test(id)) return null;
      const r = await http.getJson<OvResult>(`${BASE}${id}/`, { signal, allow404: true });
      return r ? map(r) : null;
    },
    async download(candidate, _maxWidth, signal) {
      return (await http.getBytes(candidate.fullUrl, { signal }))!;
    },
  };
}

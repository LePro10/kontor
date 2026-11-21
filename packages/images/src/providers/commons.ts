import type { ImageCandidate, ImageLicense, ImageProvider, ImageQuery } from "@kontor/core";
import { Http, clampCount, licenseAllowed, stripHtml, type ProviderOptions } from "../http.js";

export interface CommonsOptions extends ProviderOptions {
  /** Thumbnail width requested during the search (default 1920). */
  thumbWidth?: number;
}

interface MetaValue {
  value?: string;
}
interface CommonsPage {
  pageid: number;
  title?: string;
  index?: number;
  imageinfo?: {
    url?: string;
    thumburl?: string;
    width?: number;
    height?: number;
    mime?: string;
    descriptionurl?: string;
    extmetadata?: Record<string, MetaValue | undefined>;
  }[];
}
interface CommonsResponse {
  query?: { pages?: Record<string, CommonsPage> };
}

const API = "https://commons.wikimedia.org/w/api.php";
const FREE_LICENSES = "haswbstatement:P275=Q6938433|P275=Q20007257|P275=Q14947546|P275=Q19125117|P6216=Q19652";

/** Map the free-text LicenseShortName to a short licence id; null for licences we do not accept. */
export function commonsLicense(short: string | undefined, url: string | undefined): ImageLicense | null {
  const s = (short ?? "").trim();
  const by = /^CC[ -]BY(?:[ -](NC|ND|SA))*[ -]?([\d.]+)?/i.exec(s);
  if (by) {
    const parts = /^CC[ -]BY((?:[ -](?:NC|ND|SA))*)/i.exec(s)?.[1] ?? "";
    const mods = parts.split(/[ -]/).filter(Boolean).map((m) => m.toLowerCase());
    return { id: ["by", ...mods].join("-"), version: by[2], url, attributionRequired: true };
  }
  if (/^(CC0|CC[ -]Zero)/i.test(s)) return { id: "cc0", url, attributionRequired: false };
  if (/^(public domain|PD\b|PDM)/i.test(s)) return { id: "pdm", url, attributionRequired: false };
  return null;
}

export function commons(options: CommonsOptions = {}): ImageProvider {
  const http = new Http("commons", options);
  const searchWidth = options.thumbWidth ?? 1920;

  function map(page: CommonsPage): ImageCandidate | null {
    const info = page.imageinfo?.[0];
    if (!info?.url || (info.mime !== "image/jpeg" && info.mime !== "image/png")) return null;
    const meta = info.extmetadata ?? {};
    const lic = commonsLicense(meta.LicenseShortName?.value, meta.LicenseUrl?.value);
    if (!lic) return null;
    const flag = meta.AttributionRequired?.value;
    if (flag) lic.attributionRequired = flag.toLowerCase() === "true";
    const title =
      stripHtml(meta.ObjectName?.value) || (page.title ?? "").replace(/^File:/, "").replace(/\.\w+$/, "");
    const creator = stripHtml(meta.Artist?.value) || undefined;
    const description = stripHtml(meta.ImageDescription?.value) || undefined;
    const categories = (meta.Categories?.value ?? "").split("|").filter(Boolean).slice(0, 12);
    const licName = stripHtml(meta.LicenseShortName?.value);
    return {
      provider: "commons",
      id: String(page.pageid),
      width: info.width ?? 0,
      height: info.height ?? 0,
      thumbUrl: info.thumburl ?? info.url,
      fullUrl: info.thumburl ?? info.url,
      title,
      description,
      tags: categories.length ? categories : undefined,
      license: lic,
      attribution: {
        text: `"${title}"${creator ? ` by ${creator}` : ""}, ${licName}, via Wikimedia Commons`,
        creator,
        sourceUrl: info.descriptionurl ?? info.url,
      },
    };
  }

  const base = (width: number) =>
    new URLSearchParams({
      action: "query",
      prop: "imageinfo",
      iiprop: "url|size|extmetadata|mime",
      iiurlwidth: String(width),
      format: "json",
      origin: "*",
    });

  function pagesOf(json: CommonsResponse | null): CommonsPage[] {
    return Object.values(json?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  }

  return {
    name: "commons",
    requiresKey: false,
    async search(query: ImageQuery, signal?: AbortSignal) {
      const p = base(searchWidth);
      p.set("generator", "search");
      // Most files on Commons are share-alike. Unless those are wanted, the search itself is narrowed to
      // CC0, CC BY 2.0/3.0/4.0 and public domain via the structured licence statements (P275, P6216).
      const free = query.allowShareAlike ? "" : ` ${FREE_LICENSES}`;
      p.set("gsrsearch", `${query.query} filetype:bitmap${free}`);
      p.set("gsrnamespace", "6");
      p.set("gsrlimit", String(clampCount(query.count)));
      const json = await http.getJson<CommonsResponse>(`${API}?${p}`, { signal });
      return pagesOf(json)
        .map(map)
        .filter((c): c is ImageCandidate => c !== null && licenseAllowed(c.license.id, query.allowShareAlike))
        .filter((c) => {
          if (!query.orientation || !c.width || !c.height) return true;
          return query.orientation === "landscape" ? c.width > c.height : query.orientation === "portrait" ? c.height > c.width : true;
        });
    },
    async get(id, signal) {
      if (!/^\d+$/.test(id)) return null;
      const p = base(searchWidth);
      p.set("pageids", id);
      const json = await http.getJson<CommonsResponse>(`${API}?${p}`, { signal });
      const page = pagesOf(json)[0];
      return page ? map(page) : null;
    },
    async download(candidate, maxWidth, signal) {
      let url = candidate.fullUrl;
      if (maxWidth !== searchWidth && /^\d+$/.test(candidate.id)) {
        // Ask for a thumbnail of exactly the width we need, never the original file.
        const p = base(maxWidth);
        p.set("pageids", candidate.id);
        const json = await http.getJson<CommonsResponse>(`${API}?${p}`, { signal });
        const info = pagesOf(json)[0]?.imageinfo?.[0];
        url = info?.thumburl ?? url;
      }
      return (await http.getBytes(url, { signal }))!;
    },
  };
}

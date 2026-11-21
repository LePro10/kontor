import { KontorError } from "@kontor/core";
import type { ImageCandidate, ImageCredit, ImageProvider, ImageQuery, ImageRef } from "@kontor/core";
import type { ImageCache } from "./cache.js";
import { hexToRgb, rgbToHsv } from "./pixels.js";

export const ABSTRACT_WORDS: readonly string[] = [
  "success", "innovation", "teamwork", "strategy", "growth", "synergy", "future", "digital", "solution",
  "solutions", "business", "concept", "idea", "ideas", "vision", "leadership", "partnership", "technology",
  "erfolg", "innovation", "zusammenarbeit", "strategie", "wachstum", "zukunft", "lösung", "loesung", "lösungen",
  "digitalisierung", "idee", "ideen", "vision", "führung", "partnerschaft", "technologie",
];

export const CLICHE_PHRASES: readonly string[] = [
  "handshake", "light bulb", "lightbulb", "robot hand", "puzzle", "chess", "dartboard", "target", "gears",
  "cogwheel", "thumbs up", "piggy bank", "businessman", "business people", "pointing at", "concept",
  "3d render", "isolated on white", "word cloud",
];

const NEGATIVE_TAGS = ["smiling", "posing", "looking at camera", "studio"];

export type CuratedQuery = ImageQuery & {
  textOnImage?: boolean;
  themeColor?: string;
  /** Target frame; only its aspect ratio and width are used. */
  frame?: { w: number; h: number };
};

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CLICHE_RE = CLICHE_PHRASES.map((p) => new RegExp(`\\b${escapeRe(p)}s?\\b`, "i"));

const STOPWORDS = new Set(["and", "or", "the", "a", "an", "of", "for", "with", "in", "und", "oder", "der", "die", "das", "für", "mit", "in"]);

export function assertConcreteQuery(query: string): void {
  const w = words(query).filter((x) => !STOPWORDS.has(x));
  if (w.length === 0 || w.every((x) => ABSTRACT_WORDS.includes(x))) {
    throw new KontorError(
      "abstract_query",
      `The query "${query}" only contains abstract words and would return generic stock photos`,
      'Describe a concrete subject, place and perspective, e.g. "container port aerial" instead of "logistics" or "apple orchard autumn rows" instead of "harvest success".',
    );
  }
}

const textOf = (c: ImageCandidate) => [c.title, c.description, ...(c.tags ?? [])].filter(Boolean).join(" | ");

export function isCliche(c: ImageCandidate): boolean {
  const t = textOf(c);
  return CLICHE_RE.some((re) => re.test(t));
}

function orientationOk(c: ImageCandidate, o: ImageQuery["orientation"]): boolean {
  if (!o || !c.width || !c.height) return true;
  const r = c.width / c.height;
  return o === "landscape" ? r > 1 : o === "portrait" ? r < 1 : r >= 0.8 && r <= 1.25;
}

function hueClose(avgHex: string, themeHex: string): boolean {
  const a = hexToRgb(avgHex);
  const t = hexToRgb(themeHex);
  if (!a || !t) return false;
  const ha = rgbToHsv(a.r, a.g, a.b);
  if (ha.s < 0.12) return true; // nearly grey fits any theme
  const ht = rgbToHsv(t.r, t.g, t.b);
  const d = Math.abs(ha.h - ht.h);
  return Math.min(d, 360 - d) < 60;
}

/** Technical filters, cliché filter and score (without the edge-energy criterion). */
export function curate(cands: readonly ImageCandidate[], query: CuratedQuery): ImageCandidate[] {
  const qWords = [...new Set(words(query.query).filter((w) => w.length > 2))];
  const frameRatio = query.frame ? query.frame.w / query.frame.h : undefined;
  const need = query.minWidth ?? (query.frame ? query.frame.w * 2 : 1920);
  const out: ImageCandidate[] = [];
  for (const c of cands) {
    if (isCliche(c)) continue;
    if (!orientationOk(c, query.orientation)) continue;
    if (query.minWidth && c.width && c.width < query.minWidth) continue;
    if (frameRatio && c.width && c.height) {
      const f = c.width / c.height / frameRatio;
      if (f > 2 || f < 0.5) continue;
    }
    let score = 0;
    if (c.width > need) score += 1;
    const hay = new Set(words([c.title, ...(c.tags ?? [])].filter(Boolean).join(" ")));
    if (qWords.filter((w) => hay.has(w)).length >= 2) score += 2;
    if (query.themeColor && c.avgColor && hueClose(c.avgColor, query.themeColor)) score += 1;
    const lower = textOf(c).toLowerCase();
    if (NEGATIVE_TAGS.some((n) => lower.includes(n))) score -= 2;
    out.push({ ...c, score });
  }
  return out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

export async function searchImages(
  providers: readonly ImageProvider[],
  query: CuratedQuery,
  options: { cache?: ImageCache; signal?: AbortSignal } = {},
): Promise<ImageCandidate[]> {
  if (providers.length === 0) {
    throw new KontorError(
      "no_image_provider",
      "No image provider is configured",
      "Pass providers (openverse(), commons(), localProvider(dir), or unsplash/pexels with an API key from .env).",
    );
  }
  assertConcreteQuery(query.query);
  const { textOnImage: _t, themeColor: _c, frame: _f, ...plain } = query;
  const count = query.count ?? 8;
  const failures: string[] = [];
  for (const provider of providers) {
    try {
      let raw = await options.cache?.getSearch(provider.name, plain);
      if (!raw) {
        raw = await provider.search(plain, options.signal);
        if (options.cache) {
          await options.cache.setSearch(provider.name, plain, raw).catch(() => undefined);
          await Promise.all(raw.map((c) => options.cache!.setMeta(c).catch(() => undefined)));
        }
      }
      const result = curate(raw, query);
      if (result.length > 0) return result.slice(0, count);
    } catch (e) {
      if (options.signal?.aborted) throw e;
      failures.push(`${provider.name}: ${e instanceof KontorError ? e.message : "failed"}`);
    }
  }
  if (failures.length === providers.length) {
    throw new KontorError("image_search_failed", `All image providers failed (${failures.join("; ")})`, "Check the network connection and API keys, or use localProvider(dir).");
  }
  return [];
}

export function creditOf(c: ImageCandidate): ImageCredit {
  return {
    text: c.attribution.text,
    provider: c.provider,
    id: c.id,
    creator: c.attribution.creator,
    sourceUrl: c.attribution.sourceUrl,
    license: c.license.id,
    licenseUrl: c.license.url,
    attributionRequired: c.license.attributionRequired,
  };
}

export async function fetchImage(
  providers: readonly ImageProvider[],
  ref: ImageRef,
  options: { cache: ImageCache; maxWidth: number; signal?: AbortSignal },
): Promise<{ path: string; bytes: Uint8Array; candidate: ImageCandidate; credit: ImageCredit }> {
  const { cache, maxWidth, signal } = options;
  const cachedFile = await cache.getFile(ref.provider, ref.id, maxWidth);
  const cachedMeta = await cache.getMeta(ref.provider, ref.id);
  if (cachedFile && cachedMeta) {
    return { path: cachedFile.path, bytes: cachedFile.bytes, candidate: cachedMeta, credit: creditOf(cachedMeta) };
  }
  const provider = providers.find((p) => p.name === ref.provider);
  if (!provider) {
    throw new KontorError(
      "image_provider_unknown",
      `Image provider "${ref.provider}" is not configured`,
      `Configured: ${providers.map((p) => p.name).join(", ") || "(none)"}.`,
    );
  }
  const candidate = cachedMeta ?? (await provider.get(ref.id, signal));
  if (!candidate) {
    throw new KontorError("image_not_found", `Image ${ref.provider}:${ref.id} was not found`, "Run image.search again and use an id from its result.");
  }
  const bytes = await provider.download(candidate, maxWidth, signal);
  // Some hosts answer with WebP or AVIF whatever the file name says; Office cannot embed those.
  if (!isEmbeddable(bytes)) {
    throw new KontorError("image_format_unsupported", `Image ${ref.provider}:${ref.id} is not delivered as JPEG, PNG or GIF`, "Pick another result of image.search; this host only serves a format that Office files cannot hold.");
  }
  const path = await cache.setFile(ref.provider, ref.id, maxWidth, bytes);
  await cache.setMeta(candidate);
  return { path, bytes, candidate, credit: creditOf(candidate) };
}

/** JPEG, PNG or GIF by their first bytes - the picture formats every Office application reads. */
export function isEmbeddable(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const gif = bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  return jpeg || png || gif;
}

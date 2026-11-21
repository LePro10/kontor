/**
 * The network layer in front of the synchronous, atomic execute(): everything that has to be
 * loaded (pictures of a provider, icons, search results) is resolved first, then the batch runs
 * as before. Nothing is written to the deck while loading, so a failed download changes nothing.
 */
import { KontorError, type ExecuteOptions, type ExecuteResult, type ImageProvider } from "@kontor/core";
import { ImageCache, analyzeImage, fetchIcon, fetchImage, searchImages } from "@kontor/images";
import type { Deck } from "./deck.js";
import { execute } from "./ops.js";

export interface AsyncExecuteOptions extends ExecuteOptions {
  /** Picture sources in order of preference. Without them image.search and { provider, id } fail with a clear error. */
  images?: readonly ImageProvider[] | undefined;
  /** Cache directory (or cache) for search results, pictures and icons. Default: .kontor/cache/images below the working directory. */
  cache?: ImageCache | string | undefined;
  /** Width in pixels pictures are downloaded at (default 2400; they are scaled to the frame when embedded). */
  maxWidth?: number | undefined;
  signal?: AbortSignal | undefined;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const isRef = (v: unknown): v is Json & { provider: string; id: string } => isObject(v) && typeof v.provider === "string" && typeof v.id === "string" && typeof v.src !== "string";

/** Focus estimate pulled half-way towards the centre: a hint for cropping, not a decision. */
function softFocus(bytes: Uint8Array): { x: number; y: number } | undefined {
  const stats = analyzeImage(bytes);
  if (!stats) return undefined;
  const round = (v: number) => Math.round((0.5 + (v - 0.5) * 0.5) * 100) / 100;
  return { x: round(stats.focus.x), y: round(stats.focus.y) };
}

export async function executeAsync(deck: Deck, ops: readonly unknown[], options: AsyncExecuteOptions = {}): Promise<ExecuteResult> {
  if (!Array.isArray(ops)) return execute(deck, ops, options);
  const providers = options.images ?? [];
  const cache = options.cache instanceof ImageCache ? options.cache : new ImageCache(options.cache ?? ".kontor/cache/images");
  const maxWidth = options.maxWidth ?? 2400;
  const signal = options.signal;
  const prepared = structuredClone(ops) as unknown[];

  const load = async (ref: { provider: string; id: string }) => {
    try {
      // The cache is asked first, so a deck can be rebuilt offline from pictures loaded earlier.
      return await fetchImage(providers, ref, { cache, maxWidth, ...(signal ? { signal } : {}) });
    } catch (e) {
      if (providers.length === 0) throw new KontorError("no_image_provider", `no image provider is configured and ${ref.provider}:${ref.id} is not in the cache`, "Pass `images` to executeAsync (openverse() and commons() of @kontor/images need no key).");
      throw e;
    }
  };

  /** Replace every { provider, id } below `node` by a loaded picture: src, credit and a focus estimate. */
  const resolve = async (node: unknown): Promise<void> => {
    if (Array.isArray(node)) {
      for (const item of node) await resolve(item);
      return;
    }
    if (!isObject(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if (isRef(value)) {
        const got = await load(value);
        if (key === "src") {
          // shape.addImage: src becomes the file, credit and focus sit beside it.
          node.src = got.path;
          node.credit ??= got.credit;
          node.focus ??= softFocus(got.bytes);
        } else {
          const { provider: _p, id: _i, ...rest } = value;
          node[key] = { ...rest, src: got.path, credit: rest.credit ?? got.credit, focus: rest.focus ?? softFocus(got.bytes) };
        }
      } else await resolve(value);
    }
  };

  for (let index = 0; index < prepared.length; index++) {
    const raw = prepared[index];
    if (!isObject(raw) || typeof raw.op !== "string") continue;
    try {
      if (raw.op === "image.search") {
        if (typeof raw.query !== "string") continue; // the schema reports it
        const found = await searchImages(
          providers,
          {
            query: raw.query,
            ...(typeof raw.orientation === "string" ? { orientation: raw.orientation as "landscape" | "portrait" | "square" } : {}),
            minWidth: typeof raw.minWidth === "number" ? raw.minWidth : 1600,
            ...(typeof raw.count === "number" ? { count: raw.count } : {}),
            ...(raw.allowShareAlike === true ? { allowShareAlike: true } : {}),
            themeColor: deck.isEmpty ? undefined : deck.theme().tokens.colors.accent1,
          },
          { cache, ...(signal ? { signal } : {}) },
        );
        raw.results = found.map((c) => ({
          provider: c.provider, id: c.id, width: c.width, height: c.height, preview: c.thumbUrl, title: c.title,
          license: c.license.id, attributionRequired: c.license.attributionRequired, credit: c.attribution.text, score: c.score,
        }));
      } else if (raw.op === "shape.addIcon" && typeof raw.name === "string" && typeof raw.svg !== "string") {
        raw.svg = await fetchIcon(raw.set === "tabler" ? "tabler" : "lucide", raw.name, { cache });
      } else {
        await resolve(raw);
      }
    } catch (e) {
      const known = e instanceof KontorError;
      // Messages of the picture layer never carry URLs, headers or keys; anything else is reduced to its kind.
      return {
        ok: false,
        results: [],
        warnings: [],
        error: {
          index,
          op: raw.op,
          code: known ? e.code : "image_load_failed",
          message: `op[${index}] ${raw.op}: ${known ? e.message : "loading failed"}`,
          hint: `${known && e.hint ? e.hint + " " : ""}Nothing was applied.`,
        },
      };
    }
  }
  return execute(deck, prepared, options);
}

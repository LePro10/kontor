import { KontorError } from "@kontor/core";
import type { ImageCache } from "./cache.js";
import { Http } from "./http.js";

const URLS = {
  lucide: (n: string) => `https://cdn.jsdelivr.net/npm/lucide-static@0.460.0/icons/${n}.svg`,
  tabler: (n: string) => `https://cdn.jsdelivr.net/npm/@tabler/icons@3.24.0/icons/outline/${n}.svg`,
};

/** SVG source of an icon (Lucide: ISC, Tabler: MIT). Cached on disk when a cache is given. */
export async function fetchIcon(
  set: "lucide" | "tabler",
  name: string,
  options: { cache?: ImageCache; fetch?: typeof fetch } = {},
): Promise<string> {
  if (!(set in URLS)) throw new KontorError("icon_set_unknown", `Unknown icon set "${String(set)}"`, 'Use "lucide" or "tabler".');
  if (!/^[a-z0-9-]+$/.test(name)) {
    throw new KontorError("icon_not_found", `Invalid icon name "${name}"`, "Icon names are lowercase with hyphens, e.g. arrow-right.");
  }
  const cached = await options.cache?.getIcon(set, name);
  if (cached) return cached;
  const http = new Http(`icons/${set}`, options.fetch ? { fetch: options.fetch } : {});
  const bytes = await http.getBytes(URLS[set](name), { allow404: true });
  const svg = bytes ? new TextDecoder().decode(bytes) : "";
  if (!svg.includes("<svg")) {
    throw new KontorError("icon_not_found", `Icon "${name}" does not exist in ${set}`, `Check the name at ${set === "lucide" ? "lucide.dev/icons" : "tabler.io/icons"}.`);
  }
  await options.cache?.setIcon(set, name, svg);
  return svg;
}

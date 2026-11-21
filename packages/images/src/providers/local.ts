import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ImageCandidate, ImageProvider, ImageQuery } from "@kontor/core";
import { imageSize } from "../pixels.js";

const EXT = new Set([".jpg", ".jpeg", ".png"]);

/** User material from a directory; the id is the file name. Files whose name matches a query word come first. */
export function localProvider(dir: string): ImageProvider {
  const root = resolve(dir);

  async function candidateOf(name: string): Promise<ImageCandidate | null> {
    if (name !== basename(name) || !EXT.has(extname(name).toLowerCase())) return null;
    const file = join(root, name);
    let bytes: Uint8Array;
    try {
      if (!(await stat(file)).isFile()) return null;
      bytes = await readFile(file);
    } catch {
      return null;
    }
    const size = imageSize(bytes);
    if (!size) return null;
    const url = pathToFileURL(file).href;
    const title = name.replace(/\.\w+$/, "").replace(/[-_]+/g, " ");
    return {
      provider: "local",
      id: name,
      width: size.width,
      height: size.height,
      thumbUrl: url,
      fullUrl: url,
      title,
      license: { id: "own", attributionRequired: false },
      attribution: { text: `Own image: ${name}`, sourceUrl: url },
    };
  }

  return {
    name: "local",
    requiresKey: false,
    async search(query: ImageQuery) {
      let names: string[];
      try {
        names = (await readdir(root)).sort();
      } catch {
        return [];
      }
      const words = query.query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
      const out: ImageCandidate[] = [];
      for (const n of names) {
        const c = await candidateOf(n);
        if (c) out.push(c);
      }
      const hit = (c: ImageCandidate) => words.some((w) => c.id.toLowerCase().includes(w));
      return [...out.filter(hit), ...out.filter((c) => !hit(c))];
    },
    get: (id) => candidateOf(id),
    async download(candidate) {
      if (candidate.id !== basename(candidate.id)) throw new Error("invalid local image id");
      return new Uint8Array(await readFile(join(root, candidate.id)));
    },
  };
}

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ImageCandidate, ImageQuery } from "@kontor/core";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The cache holds public picture metadata and bytes only: never keys, URLs with credentials or headers. */
export function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
}

function extOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "png";
  return "bin";
}

export class ImageCache {
  readonly dir: string;
  constructor(
    dir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.dir = resolve(dir);
  }

  private async write(file: string, data: string | Uint8Array): Promise<string> {
    const path = join(this.dir, file);
    await mkdir(join(path, ".."), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, path);
    return path;
  }

  private async readJson<T>(file: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(join(this.dir, file), "utf8")) as T;
    } catch {
      return null;
    }
  }

  // search results (24 h)
  searchKey(provider: string, query: ImageQuery): string {
    const q = {
      q: query.query.trim().toLowerCase(),
      o: query.orientation ?? null,
      w: query.minWidth ?? null,
      c: query.color ?? null,
      n: query.count ?? null,
      l: query.locale ?? null,
      sa: query.allowShareAlike ?? false,
    };
    return createHash("sha256").update(JSON.stringify([provider, q])).digest("hex").slice(0, 32);
  }

  async getSearch(provider: string, query: ImageQuery): Promise<ImageCandidate[] | null> {
    const e = await this.readJson<{ ts: number; candidates: ImageCandidate[] }>(`searches/${this.searchKey(provider, query)}.json`);
    if (!e || this.now() - e.ts > DAY_MS) return null;
    return e.candidates;
  }

  async setSearch(provider: string, query: ImageQuery, candidates: ImageCandidate[]): Promise<void> {
    await this.write(`searches/${this.searchKey(provider, query)}.json`, JSON.stringify({ ts: this.now(), candidates }));
  }

  // candidate metadata
  async getMeta(provider: string, id: string): Promise<ImageCandidate | null> {
    return this.readJson<ImageCandidate>(`meta/${provider}-${safeId(id)}.json`);
  }

  async setMeta(candidate: ImageCandidate): Promise<void> {
    await this.write(`meta/${candidate.provider}-${safeId(candidate.id)}.json`, JSON.stringify(candidate));
  }

  // downloaded bytes
  async getFile(provider: string, id: string, maxWidth: number): Promise<{ path: string; bytes: Uint8Array } | null> {
    for (const ext of ["jpg", "png", "bin"]) {
      const path = join(this.dir, `files/${provider}-${safeId(id)}-w${maxWidth}.${ext}`);
      try {
        await stat(path);
        return { path, bytes: new Uint8Array(await readFile(path)) };
      } catch {
        /* try the next extension */
      }
    }
    return null;
  }

  async setFile(provider: string, id: string, maxWidth: number, bytes: Uint8Array): Promise<string> {
    return this.write(`files/${provider}-${safeId(id)}-w${maxWidth}.${extOf(bytes)}`, bytes);
  }

  // text assets (icons)
  async getIcon(set: string, name: string): Promise<string | null> {
    try {
      return await readFile(join(this.dir, `icons/${set}-${safeId(name)}.svg`), "utf8");
    } catch {
      return null;
    }
  }

  async setIcon(set: string, name: string, svg: string): Promise<void> {
    await this.write(`icons/${set}-${safeId(name)}.svg`, svg);
  }
}

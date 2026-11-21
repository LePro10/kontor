import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ImageProvider } from "@kontor/core";
import type { ProviderOptions } from "./http.js";
import { commons } from "./providers/commons.js";
import { openverse } from "./providers/openverse.js";
import { pexels } from "./providers/pexels.js";
import { unsplash } from "./providers/unsplash.js";

/** Parse `<dir>/.env` (KEY=VALUE, quotes, `#` comments, optional `export`). {} when there is no file. Never logs. */
export function loadDotEnv(dir: string): Record<string, string> {
  let text: string;
  try {
    text = readFileSync(join(dir, ".env"), "utf8");
  } catch {
    return {};
  }
  const out: Record<string, string> = {};
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) continue;
    let v = m[2]!.trim();
    const q = v[0];
    if ((q === '"' || q === "'") && v.indexOf(q, 1) > 0) {
      const end = v.indexOf(q, 1);
      v = v.slice(1, end);
      if (q === '"') v = v.replace(/\\n/g, "\n").replace(/\\"/g, '"');
    } else {
      v = v.replace(/\s+#.*$/, "").trim();
    }
    out[m[1]!] = v;
  }
  return out;
}

/** Providers in order: unsplash and pexels (with key), then openverse and commons. */
export function providersFromEnv(env: Record<string, string | undefined>, options: ProviderOptions = {}): ImageProvider[] {
  const list: ImageProvider[] = [];
  if (env.UNSPLASH_ACCESS_KEY) list.push(unsplash({ ...options, key: env.UNSPLASH_ACCESS_KEY }));
  if (env.PEXELS_API_KEY) list.push(pexels({ ...options, key: env.PEXELS_API_KEY }));
  list.push(openverse(options), commons(options));
  return list;
}

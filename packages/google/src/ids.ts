/**
 * Stable kt: IDs on Google files.
 * - Slides: objectIds are free to choose on creation but cannot be renamed later, so converted
 *   elements keep Google's objectId and the kt:id → objectId map lives in Drive appProperties.
 * - Docs: named ranges called exactly `kt:<id>`.
 * - Sheets: named ranges only allow letters, digits and underscores, so `kt:sales.total`
 *   becomes `kt_sales_total` (see sheetsRangeName).
 */
import { createHash } from "node:crypto";

/** objectId for a new Slides element: 5–50 chars, [A-Za-z0-9_] first, then also '-' and ':'. */
export function objectIdFor(ktId: string): string {
  let id = ktId.replace(/[^A-Za-z0-9_\-:]/g, "_");
  if (!/^[A-Za-z0-9_]/.test(id)) id = "_" + id;
  if (id.length > 50) id = id.slice(0, 41) + "_" + createHash("sha1").update(ktId).digest("hex").slice(0, 8);
  while (id.length < 5) id += "_";
  return id;
}

/** Named-range name in Sheets for a kt: ID (letters, digits, underscore; must not look like a cell). */
export function sheetsRangeName(ktId: string): string {
  const bare = ktId.startsWith("kt:") ? ktId.slice(3) : ktId;
  return "kt_" + bare.replace(/[^A-Za-z0-9_]/g, "_");
}

/** Named-range name in Docs: the kt: ID itself. */
export function docsRangeName(ktId: string): string {
  return ktId.startsWith("kt:") ? ktId : `kt:${ktId}`;
}

// ── Slides map in Drive appProperties ──

/** Drive limits: 30 private properties per app and file, 124 bytes (UTF-8) for key + value. */
export const APP_PROPERTY_LIMIT = 30;
export const APP_PROPERTY_BYTES = 124;
const KEY = (i: number) => `kt${i}`;
const bytes = (s: string) => Buffer.byteLength(s, "utf8");

export interface EncodedIdMap {
  /** Properties to PATCH (unused old chunks are set to null, which deletes them). */
  properties: Record<string, string | null>;
  /** kt IDs that did not fit into the 30 properties. They stay unmapped. */
  overflow: string[];
}

/**
 * Pack `kt:id → objectId` into chunks "id=objectId;id=objectId" (kt: prefix dropped, ';' and '='
 * escaped). Never truncates silently: whatever does not fit is reported in `overflow`.
 */
export function encodeIdMap(map: Record<string, string>, previous: Record<string, string> = {}): EncodedIdMap {
  const esc = (s: string) => s.replace(/%/g, "%25").replace(/;/g, "%3B").replace(/=/g, "%3D");
  const chunks: string[] = [];
  const overflow: string[] = [];
  let current = "";
  for (const [kt, objectId] of Object.entries(map).sort(([a], [b]) => a.localeCompare(b))) {
    const pair = `${esc(kt.startsWith("kt:") ? kt.slice(3) : kt)}=${esc(objectId)}`;
    if (chunks.length >= APP_PROPERTY_LIMIT) {
      overflow.push(kt);
      continue;
    }
    const key = KEY(chunks.length);
    const next = current ? `${current};${pair}` : pair;
    if (bytes(key) + bytes(next) <= APP_PROPERTY_BYTES) {
      current = next;
      continue;
    }
    if (current) chunks.push(current);
    current = "";
    if (chunks.length >= APP_PROPERTY_LIMIT || bytes(KEY(chunks.length)) + bytes(pair) > APP_PROPERTY_BYTES) {
      overflow.push(kt);
      continue;
    }
    current = pair;
  }
  if (current) {
    if (chunks.length < APP_PROPERTY_LIMIT) chunks.push(current);
    else overflow.push(...current.split(";").map((p) => "kt:" + decodeURIComponent(p.split("=")[0]!)));
  }
  const properties: Record<string, string | null> = {};
  chunks.forEach((c, i) => (properties[KEY(i)] = c));
  for (const key of Object.keys(previous)) if (/^kt\d+$/.test(key) && !(key in properties)) properties[key] = null;
  return { properties, overflow };
}

export function decodeIdMap(appProperties: Record<string, string> | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  const keys = Object.keys(appProperties ?? {})
    .filter((k) => /^kt\d+$/.test(k))
    .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  for (const key of keys) {
    for (const pair of appProperties![key]!.split(";")) {
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      map["kt:" + decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
    }
  }
  return map;
}

/**
 * Keep kt: IDs across a Drive conversion. After the upload, the Google file is matched against the
 * inspect output of the source file (by order, text and position); the result is persisted so
 * route B keeps addressing elements by kt: ID:
 * - Slides: kt:id → objectId in Drive appProperties (objectIds cannot be renamed),
 * - Docs: named ranges kt:<id>,
 * - Sheets: defined names and table names of the workbook become named ranges where missing.
 *
 * A wrong mapping edits the wrong element, so ambiguous matches stay unmapped and are reported.
 */
import { DocsSession } from "./docs.js";
import { uploadAndConvert, type DriveFile, type GoogleKind, type UploadOptions } from "./drive.js";
import type { GoogleClient } from "./http.js";
import { docsRangeName } from "./ids.js";
import { a1, SheetsSession } from "./sheets.js";
import { inspectPresentation, SlidesSession } from "./slides.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface MatchReport {
  /** kt IDs that were mapped (kt:id → objectId for Slides, → named range for Docs/Sheets). */
  mapped: Record<string, string>;
  /** Source IDs with no counterpart in the Google file. */
  unmatched: string[];
  /** Source IDs with several equally good candidates - left unmapped on purpose. */
  ambiguous: string[];
  /** IDs that matched but could not be stored (appProperties full). */
  unsaved: string[];
}

/** Compare texts the way inspect prints them: whitespace collapsed, a cut "…" means prefix match. */
function norm(text: unknown): string {
  return String(text ?? "")
    .replace(/[\u000b\r\n\t ]+/g, " ")
    .trim()
    .toLowerCase();
}

function textMatches(source: string, target: string): boolean {
  if (!source) return false;
  if (source.endsWith("…")) return target.startsWith(source.slice(0, -1).trimEnd());
  return target === source;
}

// ── Slides ──

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const TYPE_GROUPS: Record<string, string[]> = {
  text: ["text", "shape"],
  shape: ["shape", "text"],
  image: ["image"],
  chart: ["chart", "image"],
  table: ["table"],
  line: ["line"],
  group: ["group"],
  other: ["other", "image", "shape"],
};

function distance(a: Box, b: Box, as: { w: number; h: number }, bs: { w: number; h: number }): number {
  const n = (v: number, s: number) => (s ? v / s : v);
  const cx = n(a.x + a.w / 2, as.w) - n(b.x + b.w / 2, bs.w);
  const cy = n(a.y + a.h / 2, as.h) - n(b.y + b.h / 2, bs.h);
  const dw = n(a.w, as.w) - n(b.w, bs.w);
  const dh = n(a.h, as.h) - n(b.h, bs.h);
  return Math.hypot(cx, cy) + 0.5 * Math.hypot(dw, dh);
}

/**
 * Match `inspectDeck(source)` against the converted presentation. Slides correspond by order;
 * shapes first by unique text, then by type and nearest position (relative to the slide size).
 */
export function matchSlideIds(source: Json, session: SlidesSession, inspected: Json): MatchReport {
  const report: MatchReport = { mapped: {}, unmatched: [], ambiguous: [], unsaved: [] };
  const srcSize = source.slideSize ?? { w: 0, h: 0 };
  const dstSize = inspected.slideSize ?? { w: 0, h: 0 };
  const srcSlides: Json[] = source.slides ?? [];
  const dstSlides: Json[] = inspected.slides ?? [];
  srcSlides.forEach((slide, i) => {
    const target = dstSlides[i];
    const ids = (slide.shapes ?? []).filter((s: Json) => s.id).map((s: Json) => s.id as string);
    if (!target) {
      if (slide.key) report.unmatched.push(slide.key);
      report.unmatched.push(...ids);
      return;
    }
    if (slide.key) report.mapped[slide.key] = target.objectId;
    const used = new Set<string>();
    const candidates: Json[] = target.shapes ?? [];
    const withIds: Json[] = (slide.shapes ?? []).filter((s: Json) => s.id);
    // Pass 1: unique text matches. Pass 2: position within compatible types.
    const pending: Json[] = [];
    for (const shape of withIds) {
      const text = norm(shape.text);
      if (!text) {
        pending.push(shape);
        continue;
      }
      const hits = candidates.filter((c) => !used.has(c.shapeId) && textMatches(text, norm(c.text)));
      if (hits.length === 1) {
        report.mapped[shape.id] = hits[0].shapeId;
        used.add(hits[0].shapeId);
      } else if (hits.length > 1) {
        pending.push({ ...shape, _hits: hits });
      } else pending.push(shape);
    }
    for (const shape of pending) {
      const types = TYPE_GROUPS[shape.type] ?? [shape.type];
      const pool: Json[] = (shape._hits ?? candidates.filter((c) => types.includes(c.type))).filter((c: Json) => !used.has(c.shapeId) && c.box);
      if (!shape.box || pool.length === 0) {
        report.unmatched.push(shape.id);
        continue;
      }
      const ranked = pool.map((c) => ({ c, d: distance(shape.box, c.box, srcSize, dstSize) })).sort((a, b) => a.d - b.d);
      const best = ranked[0]!;
      const second = ranked[1];
      // Close enough (5 % of the slide) and clearly better than the runner-up.
      if (best.d <= 0.05 && (!second || second.d > best.d * 2 + 0.005)) {
        report.mapped[shape.id] = best.c.shapeId;
        used.add(best.c.shapeId);
      } else if (shape._hits || (second && best.d <= 0.05)) report.ambiguous.push(shape.id);
      else report.unmatched.push(shape.id);
    }
  });
  return report;
}

/** Match, then store the map in appProperties. */
export async function persistSlideIds(source: Json, session: SlidesSession, inspected: Json): Promise<MatchReport> {
  const report = matchSlideIds(source, session, inspected);
  session.addMappings(report.mapped);
  report.unsaved = await session.saveIdMap();
  return report;
}

// ── Docs ──

interface SourceBlock {
  id?: string;
  type: string;
  lines: string[];
}

function sourceBlocks(source: Json): SourceBlock[] {
  return (source.blocks ?? []).map((b: Json) => {
    let lines: string[];
    if (Array.isArray(b.items)) lines = b.items.map((i: string) => norm(i));
    else if (b.type === "table") lines = [];
    else lines = String(b.text ?? "").split("\n").map(norm).filter(Boolean);
    return { ...(b.id ? { id: b.id } : {}), type: b.type, lines };
  });
}

interface TargetBlock {
  kind: "p" | "table";
  text: string;
  start: number;
  end: number;
}

function targetBlocks(document: Json): TargetBlock[] {
  const out: TargetBlock[] = [];
  for (const el of document?.body?.content ?? []) {
    if (el.paragraph) {
      const text = (el.paragraph.elements ?? []).map((e: Json) => e.textRun?.content ?? "").join("");
      out.push({ kind: "p", text: norm(text), start: el.startIndex ?? 0, end: el.endIndex });
    } else if (el.table) out.push({ kind: "table", text: "", start: el.startIndex ?? 0, end: el.endIndex });
  }
  return out;
}

/**
 * Match `inspectDocument(source)` against the converted document, in order: every source block
 * (with or without ID) consumes the next Google block with the same text, so duplicates resolve
 * by position. Tables match the next table. Returns spans per kt: ID.
 */
export function matchDocIds(source: Json, document: Json): MatchReport & { spans: Record<string, { start: number; end: number }> } {
  const report = { mapped: {} as Record<string, string>, unmatched: [] as string[], ambiguous: [] as string[], unsaved: [] as string[], spans: {} as Record<string, { start: number; end: number }> };
  const targets = targetBlocks(document);
  let cursor = 0;
  for (const block of sourceBlocks(source)) {
    let found = -1;
    let count = 1;
    if (block.type === "table") {
      found = targets.findIndex((t, i) => i >= cursor && t.kind === "table");
    } else if (block.lines.length) {
      count = block.lines.length;
      found = targets.findIndex((t, i) => i >= cursor && t.kind === "p" && textMatches(block.lines[0]!, t.text));
      // All lines must follow in order (lists, multi-paragraph content controls).
      if (found >= 0 && !block.lines.every((line, k) => targets[found + k]?.kind === "p" && textMatches(line, targets[found + k]!.text))) {
        if (block.id) report.ambiguous.push(block.id);
        continue;
      }
    }
    if (found < 0) {
      if (block.id) report.unmatched.push(block.id);
      continue;
    }
    cursor = found + count;
    if (!block.id) continue;
    const first = targets[found]!;
    const last = targets[found + count - 1]!;
    // Paragraph ranges stop before the final newline (like ranges created by paragraph.add).
    const span = { start: first.start, end: last.kind === "p" ? last.end - 1 : last.end };
    if (span.end <= span.start) {
      report.unmatched.push(block.id);
      continue;
    }
    report.spans[block.id] = span;
    report.mapped[block.id] = docsRangeName(block.id);
  }
  return report;
}

/** Match and create the named ranges kt:<id> in one batchUpdate. */
export async function persistDocIds(source: Json, session: DocsSession): Promise<MatchReport> {
  const result = matchDocIds(source, session.document);
  for (const [id, span] of Object.entries(result.spans)) {
    const name = docsRangeName(id);
    if (session.ranges.has(name)) continue;
    session.requests.push({ createNamedRange: { name, range: { startIndex: span.start, endIndex: span.end } } });
    session.ranges.set(name, [span]);
  }
  if (session.requests.length) await session.commit();
  return { mapped: result.mapped, unmatched: result.unmatched, ambiguous: result.ambiguous, unsaved: [] };
}

// ── Sheets ──

/** Defined names and tables from the `inspectWorkbook` text. */
export function parseWorkbookInspect(text: string): { names: { name: string; ref: string }[]; tables: { name: string; sheet: string; range: string }[] } {
  const names: { name: string; ref: string }[] = [];
  const tables: { name: string; sheet: string; range: string }[] = [];
  let sheet = "";
  for (const line of text.split("\n")) {
    const n = /^names: (.*)$/.exec(line);
    if (n) for (const part of n[1]!.split("; ")) {
      const eq = part.indexOf("=");
      if (eq > 0) names.push({ name: part.slice(0, eq), ref: part.slice(eq + 1) });
    }
    const s = /^\[\d+\] (.+?): /.exec(line);
    if (s) sheet = s[1]!;
    const t = /^ {2}table (\S+) ([A-Z]+\d+:[A-Z]+\d+):/.exec(line);
    if (t) tables.push({ name: t[1]!, sheet, range: t[2]! });
  }
  return { names, tables };
}

/**
 * Make sure every defined name and table of the source workbook exists as a named range in the
 * converted spreadsheet (tables usually become plain ranges, so their name would be lost).
 */
export async function persistSheetIds(sourceInspect: string, session: SheetsSession): Promise<MatchReport> {
  const report: MatchReport = { mapped: {}, unmatched: [], ambiguous: [], unsaved: [] };
  const { names, tables } = parseWorkbookInspect(sourceInspect);
  const wanted = [...names.map((n) => ({ name: n.name, ref: n.ref.replace(/\$/g, "") })), ...tables.map((t) => ({ name: t.name, ref: `'${t.sheet.replace(/'/g, "''")}'!${t.range}` }))];
  for (const w of wanted) {
    if (session.named.has(w.name)) {
      const r = session.named.get(w.name)!;
      report.mapped[w.name] = a1(r, session.sheetTitle(r.sheetId));
      continue;
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(w.name)) {
      report.unmatched.push(w.name);
      continue;
    }
    try {
      const range = session.range(w.ref);
      session.requests.push({ addNamedRange: { namedRange: { name: w.name, range } } });
      session.named.set(w.name, range);
      report.mapped[w.name] = a1(range, session.sheetTitle(range.sheetId));
    } catch {
      report.unmatched.push(w.name); // formula names (not a plain range) or a missing sheet
    }
  }
  if (session.requests.length) await session.commit();
  return report;
}

// ── one call: convert and keep the IDs ──

export interface ConvertResult {
  file: DriveFile & { kind: GoogleKind };
  ids: MatchReport;
}

/**
 * Upload with conversion, then map the source's kt: IDs onto the Google file.
 * `sourceInspect` is the output of inspectDeck / inspectDocument / inspectWorkbook for the same file.
 */
export async function convertWithIds(client: GoogleClient, options: UploadOptions & { sourceInspect: unknown }): Promise<ConvertResult> {
  const file = await uploadAndConvert(client, options);
  let ids: MatchReport;
  if (file.kind === "slides") {
    const session = await SlidesSession.open(client, file.id);
    ids = await persistSlideIds(options.sourceInspect, session, inspectPresentation(session));
  } else if (file.kind === "docs") {
    ids = await persistDocIds(options.sourceInspect, await DocsSession.open(client, file.id));
  } else {
    ids = await persistSheetIds(String(options.sourceInspect), await SheetsSession.open(client, file.id));
  }
  return { file, ids };
}

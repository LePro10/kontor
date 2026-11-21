/**
 * Google Docs: session with named ranges `kt:<id>`, operations mapped to batchUpdate requests and
 * `inspectGoogleDocument` in the shape of `inspectDocument`.
 *
 * Docs addresses text by UTF-16 index and applies requests one after another, so the session keeps
 * a mirror of paragraph boundaries and named ranges and shifts it locally with every insert.
 * Operations whose effect cannot be tracked (text.replace) mark the mirror stale; index-based
 * operations after them in the same batch are refused with a "commit first" hint.
 */
import { z } from "zod";
import { defineOp, KontorError, listSome, OpRegistry, type ExecuteOptions } from "@kontor/core";
import { API, type GoogleClient } from "./http.js";
import { docsRangeName } from "./ids.js";
import { applyOps, BatchSession, cut, type ApplyResult } from "./session.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface Span {
  start: number;
  end: number;
}

interface Mirror {
  paragraphs: Span[];
  ranges: Map<string, Span[]>;
  stale: string | null;
}

export class DocsSession extends BatchSession {
  document: Json;
  /** Top-level body paragraphs (start inclusive, end exclusive, end includes the newline). */
  paragraphs: Span[] = [];
  /** Named ranges by name. */
  ranges = new Map<string, Span[]>();
  /** Set when an operation changed the text in a way the mirror cannot follow. */
  stale: string | null = null;

  private constructor(
    readonly client: GoogleClient,
    readonly documentId: string,
  ) {
    super();
  }

  static async open(client: GoogleClient, documentId: string): Promise<DocsSession> {
    const s = new DocsSession(client, documentId);
    await s.reload();
    return s;
  }

  async reload(): Promise<void> {
    this.document = await this.client.get(`${API.docs}/documents/${encodeURIComponent(this.documentId)}`);
    this.load(this.document);
  }

  /** Build the mirror from a document JSON (exported for tests). */
  load(document: Json): void {
    this.document = document;
    this.paragraphs = (document.body?.content ?? []).filter((c: Json) => c.paragraph).map((c: Json) => ({ start: c.startIndex ?? 0, end: c.endIndex }));
    this.ranges = new Map();
    for (const [name, group] of Object.entries<Json>(document.namedRanges ?? {})) {
      const spans: Span[] = [];
      for (const nr of group.namedRanges ?? []) for (const r of nr.ranges ?? []) if (!r.segmentId) spans.push({ start: r.startIndex ?? 0, end: r.endIndex });
      this.ranges.set(name, spans);
    }
    this.stale = null;
  }

  protected saveMirror(): Mirror {
    return { paragraphs: this.paragraphs.map((p) => ({ ...p })), ranges: new Map([...this.ranges].map(([k, v]) => [k, v.map((s) => ({ ...s }))])), stale: this.stale };
  }

  protected loadMirror(state: unknown): void {
    const m = state as Mirror;
    this.paragraphs = m.paragraphs;
    this.ranges = m.ranges;
    this.stale = m.stale;
  }

  requireFresh(op: string): void {
    if (this.stale) throw new KontorError("commit_first", `${op} needs text positions, but "${this.stale}" earlier in this batch changed them unpredictably`, "Put text.replace last in the batch, or commit and run the rest in a new batch.");
  }

  /** The (single) span of named range kt:<id>. */
  range(id: string): Span {
    const name = docsRangeName(id);
    const spans = this.ranges.get(name);
    if (!spans?.length) throw new KontorError("id_not_found", `No named range "${name}"`, `Known: ${listSome([...this.ranges.keys()].filter((k) => k.startsWith("kt:")))}`);
    if (spans.length > 1) throw new KontorError("id_ambiguous", `Named range "${name}" has ${spans.length} parts`, "Kontor only edits single-part kt: ranges.");
    return spans[0]!;
  }

  /** Shift everything at or after `at` by `delta`; spans that contain `at` grow or shrink. */
  shift(at: number, delta: number): void {
    const move = (s: Span) => {
      if (s.start >= at) {
        s.start += delta;
        s.end += delta;
      } else if (s.end > at) s.end += delta;
    };
    this.paragraphs.forEach(move);
    for (const spans of this.ranges.values()) spans.forEach(move);
  }

  protected async send(): Promise<unknown[]> {
    const body: Json = { requests: this.requests };
    if (this.document?.revisionId) body.writeControl = { requiredRevisionId: this.document.revisionId };
    const res: Json = await this.client.post(`${API.docs}/documents/${encodeURIComponent(this.documentId)}:batchUpdate`, body);
    return res?.replies ?? [];
  }
}

// ── operations ──

const STYLE = { normal: "NORMAL_TEXT", title: "TITLE", subtitle: "SUBTITLE" } as const;
const RESET_FIELDS = "bold,italic,underline,strikethrough,smallCaps,fontSize,weightedFontFamily,foregroundColor,backgroundColor,link,baselineOffset";
const NewId = z.string().regex(/^kt:/).optional().describe("kt: ID for the new paragraph (becomes a named range)");
const After = z.string().min(1).optional().describe("Insert after the paragraph holding this kt: ID (default: end of the document)");

/** Insert a new top-level paragraph; returns its span (text without the newline). */
function insertParagraph(doc: DocsSession, text: string, namedStyleType: string, id: string | undefined, after: string | undefined, op: string): Span {
  doc.requireFresh(op);
  if (text.includes("\n")) throw new KontorError("invalid_args", "text must be a single paragraph (no line breaks)", "Use one operation per paragraph.");
  if (id && doc.ranges.has(docsRangeName(id))) throw new KontorError("duplicate_id", `ID "${id}" is already used`);
  const last = doc.paragraphs[doc.paragraphs.length - 1];
  if (!last) throw new KontorError("empty_body", "The document has no body paragraph to insert into");
  const len = text.length;
  let at: number;
  let insert: string;
  let span: Span;
  const anchor = after ? doc.range(after) : undefined;
  const host = anchor ? doc.paragraphs.find((p) => p.start <= anchor.end - 1 && anchor.end - 1 < p.end) : undefined;
  if (anchor && !host) throw new KontorError("id_not_in_body", `"${after}" is not inside a top-level body paragraph`);

  // Text can only go inside a paragraph: insert at the start of the next paragraph when one follows
  // directly, otherwise (table, TOC or end of body next) split the host before its final newline.
  if (host && host !== last && doc.paragraphs.some((p) => p.start === host.end)) {
    // Start of the next paragraph: "text\n" becomes a paragraph of its own before it.
    at = host.end;
    insert = text + "\n";
    doc.shift(at, len + 1);
    span = { start: at, end: at + len };
    doc.paragraphs.splice(doc.paragraphs.indexOf(host) + 1, 0, { start: at, end: at + len + 1 });
  } else if (!host && last.end - last.start === 1 && doc.paragraphs.length === 1) {
    // Empty document: fill the single empty paragraph.
    at = last.start;
    insert = text;
    doc.shift(at, len);
    last.start = at; // the shift moved the paragraph that starts at the insertion point
    span = { start: at, end: at + len };
  } else {
    // Split the host (or the last paragraph) before its final newline.
    const target = host ?? last;
    at = target.end - 1;
    insert = "\n" + text;
    const end = target.end;
    doc.shift(at, len + 1);
    target.end = end; // the old paragraph keeps its extent, the new text follows it
    span = { start: end, end: end + len };
    doc.paragraphs.splice(doc.paragraphs.indexOf(target) + 1, 0, { start: end, end: end + len + 1 });
  }
  doc.requests.push({ insertText: { location: { index: at }, text: insert } });
  const paragraphRange = { startIndex: span.start, endIndex: span.end + 1 };
  doc.requests.push({ updateParagraphStyle: { range: paragraphRange, paragraphStyle: { namedStyleType }, fields: "namedStyleType" } });
  if (len) doc.requests.push({ updateTextStyle: { range: { startIndex: span.start, endIndex: span.end }, textStyle: {}, fields: RESET_FIELDS } });
  if (id) {
    const name = docsRangeName(id);
    doc.requests.push({ createNamedRange: { name, range: { startIndex: span.start, endIndex: span.end } } });
    doc.ranges.set(name, [{ ...span }]);
  }
  return span;
}

export const docsOps = new OpRegistry<DocsSession>().register(
  defineOp({
    name: "paragraph.add",
    description: "Insert a paragraph (normal, title or subtitle) after a kt: ID or at the end.",
    schema: z.strictObject({ text: z.string().min(1), id: NewId, after: After, style: z.enum(["normal", "title", "subtitle"]).default("normal") }),
    apply({ doc }, a) {
      return insertParagraph(doc, a.text, STYLE[a.style], a.id, a.after, "paragraph.add");
    },
  }),
  defineOp({
    name: "heading.add",
    description: "Insert a heading (level 1-6) after a kt: ID or at the end.",
    schema: z.strictObject({ text: z.string().min(1), level: z.number().int().min(1).max(6).default(1), id: NewId, after: After }),
    apply({ doc }, a) {
      return insertParagraph(doc, a.text, `HEADING_${a.level}`, a.id, a.after, "heading.add");
    },
  }),
  defineOp({
    name: "paragraph.setText",
    description: "Replace the text of the named range kt:<id> (keeps the range and the paragraph style).",
    schema: z.strictObject({ id: z.string().min(1), text: z.string().min(1).describe("New text; an empty range would vanish, so remove text with text.replace instead") }),
    apply({ doc }, a) {
      doc.requireFresh("paragraph.setText");
      if (a.text.includes("\n")) throw new KontorError("invalid_args", "text must not contain line breaks");
      const span = doc.range(a.id);
      const delta = a.text.length - (span.end - span.start);
      const oldEnd = span.end;
      doc.requests.push({ replaceNamedRangeContent: { namedRangeName: docsRangeName(a.id), text: a.text } });
      doc.shift(oldEnd, delta);
      span.end = span.start + a.text.length;
    },
  }),
  defineOp({
    name: "text.replace",
    description: "Replace every occurrence of a text in the document. Put it last in a batch: later index-based operations need a commit first.",
    schema: z.strictObject({ find: z.string().min(1), replace: z.string(), matchCase: z.boolean().default(true) }),
    apply({ doc }, a) {
      doc.requests.push({ replaceAllText: { containsText: { text: a.find, matchCase: a.matchCase }, replaceText: a.replace } });
      if (a.find.length !== a.replace.length) doc.stale = "text.replace";
    },
  }),
);

export function applyDocs(session: DocsSession, ops: readonly unknown[], options?: ExecuteOptions): Promise<ApplyResult> {
  return applyOps(session, ops, docsOps, options);
}

// ── inspect ──

function paragraphText(p: Json): string {
  return (p.elements ?? []).map((e: Json) => e.textRun?.content ?? "").join("").replace(/\n$/, "");
}

const HEADING = /^HEADING_(\d)$/;

export interface InspectGoogleDocumentOptions {
  maxText?: number;
  outlineOnly?: boolean;
}

/** Same compact structure as `inspectDocument`: outline, blocks with index/path/id, page size. */
export function inspectGoogleDocument(session: DocsSession, options: InspectGoogleDocumentOptions = {}): Record<string, unknown> {
  const d = session.document ?? {};
  const maxText = options.maxText ?? 200;
  // kt: ranges by start index, to tag the block they start in.
  const idAt: { id: string; start: number }[] = [];
  for (const [name, spans] of session.ranges) if (name.startsWith("kt:") && spans[0]) idAt.push({ id: name, start: spans[0].start });
  const idFor = (start: number, end: number) => idAt.find((r) => r.start >= start && r.start < end)?.id;

  const blocks: Record<string, unknown>[] = [];
  const counters: number[] = [];
  let section = "";
  const count = { p: 0, t: 0, g: 0 };
  const lists = d.lists ?? {};
  for (const el of d.body?.content ?? []) {
    if (el.sectionBreak) continue;
    const start = el.startIndex ?? 0;
    const end = el.endIndex ?? start;
    if (el.paragraph) {
      const p = el.paragraph;
      const text = paragraphText(p);
      const styleType: string = p.paragraphStyle?.namedStyleType ?? "NORMAL_TEXT";
      const m = HEADING.exec(styleType);
      const level = m ? Number(m[1]) : 0;
      const prev = blocks[blocks.length - 1];
      if (p.bullet && prev?.type === "list" && prev._list === p.bullet.listId) {
        (prev.items as string[]).push(`${"  ".repeat(p.bullet.nestingLevel ?? 0)}${cut(text.trim(), maxText)}`);
        prev._end = end;
        continue;
      }
      const b: Record<string, unknown> = { index: blocks.length + 1 };
      const id = idFor(start, end);
      if (id) b.id = id;
      if (level > 0) {
        counters.length = level;
        for (let k = 0; k < level; k++) counters[k] ??= 0;
        counters[level - 1]!++;
        section = counters.join(".");
        count.p = count.t = count.g = 0;
        b.path = section;
        b.type = "heading";
        b.level = level;
        b.text = cut(text.trim(), maxText);
      } else if (p.bullet) {
        b.path = `${section ? section + "/" : ""}p${++count.p}`;
        b.type = "list";
        const glyph = lists[p.bullet.listId]?.listProperties?.nestingLevels?.[0]?.glyphType;
        b.kind = glyph && glyph !== "GLYPH_TYPE_UNSPECIFIED" && glyph !== "NONE" ? "numbered" : "bullet";
        b.items = [cut(text.trim(), maxText)];
        b._list = p.bullet.listId;
      } else {
        b.path = `${section ? section + "/" : ""}p${++count.p}`;
        b.type = text.trim() ? "paragraph" : "empty";
        if (styleType !== "NORMAL_TEXT") b.style = styleType.toLowerCase();
        if (text.trim()) b.text = cut(text.trim(), maxText);
      }
      blocks.push(b);
    } else if (el.table) {
      const rows: string[][] = (el.table.tableRows ?? []).map((r: Json) =>
        (r.tableCells ?? []).map((c: Json) => cut((c.content ?? []).filter((x: Json) => x.paragraph).map((x: Json) => paragraphText(x.paragraph)).join("\n").trim(), 60)),
      );
      const b: Record<string, unknown> = { index: blocks.length + 1, path: `${section ? section + "/" : ""}t${++count.t}`, type: "table", columns: el.table.columns, rows: rows.slice(0, 30) };
      const id = idFor(start, end);
      if (id) b.id = id;
      if (rows.length > 30) b.moreRows = rows.length - 30;
      blocks.push(b);
    } else if (el.tableOfContents) {
      blocks.push({ index: blocks.length + 1, path: `${section ? section + "/" : ""}g${++count.g}`, type: "toc" });
    }
  }
  for (const b of blocks) delete b._list, delete b._end;

  const style = d.documentStyle ?? {};
  const pt = (x: Json) => (x?.magnitude ?? 0) * (x?.unit === "EMU" ? 1 / 12700 : 1);
  const width = pt(style.pageSize?.width);
  const out: Record<string, unknown> = {
    title: d.title,
    theme: { name: null, fonts: null },
    sections: [{ index: 1, page: { width: Math.round(width), height: Math.round(pt(style.pageSize?.height)) }, textWidth: Math.round(width - pt(style.marginLeft) - pt(style.marginRight)) }],
    blockCount: blocks.length,
    outline: blocks.filter((b) => b.type === "heading").map((b) => ({ path: b.path, level: b.level, index: b.index, ...(b.id ? { id: b.id } : {}), text: b.text })),
  };
  if (!options.outlineOnly) out.blocks = blocks;
  const named = [...session.ranges.keys()].filter((k) => !k.startsWith("kt:"));
  if (named.length) out.namedRanges = named;
  const suggestions = JSON.stringify(d.body ?? {}).match(/"suggestedInsertionIds"|"suggestedDeletionIds"/g)?.length ?? 0;
  if (suggestions) out.suggestions = suggestions;
  const images = Object.keys(d.inlineObjects ?? {}).length + Object.keys(d.positionedObjects ?? {}).length;
  if (images) out.images = images;
  return out;
}

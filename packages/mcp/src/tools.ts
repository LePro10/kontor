/**
 * The Kontor agent tool surface, independent of any transport. Each tool has a name, a short
 * description, a zod input schema and an async `run`. The MCP server, the HTTP server and library
 * users (agent frameworks that define tools with zod) all use this list.
 */
import { basename, dirname } from "node:path";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { KontorError, listThemes, type Finding } from "@kontor/core";
import type { ImageProvider } from "@kontor/core";
import { loadDotEnv, providersFromEnv } from "@kontor/images";
import { Deck, describeArchetypes, describeStorylines, inspectDeck, inspectTitles, pptxOps, PPTX_LINT_RULES } from "@kontor/pptx";
import * as docx from "@kontor/docx";
import * as xlsx from "@kontor/xlsx";
import * as google from "@kontor/google";
import { CREATE_OP, emptyDoc, executeAny, inspectDefault, kindOf, lintAny, openDoc, saveAtomic, type Kind } from "./kinds.js";
import { converterFromEnv, exportPdf, type PreviewConverter } from "@kontor/render";
import { Workspace, checkOpPaths } from "./workspace.js";

/** Workflow guidance sent once per session (MCP `instructions`), so tool descriptions can stay short. */
export const KONTOR_INSTRUCTIONS = `Kontor edits .pptx/.docx/.xlsx files in a workspace through JSON operations.
Workflow: brief -> outline -> fill -> lint -> preview -> fix.
1. Decks: kontor_create with "outline" (message + sections of one-sentence claims) builds a ghost deck. Read the titles (kontor_inspect outline:true): they must tell the story alone.
2. Fill each ghost slide: kontor_apply [{op:"slide.add", replace:<key>, layout, content}]. Look up layouts/ops with kontor_describe (names first, schemas only for what you use).
3. Titles are claims with a verb and the result ("Churn fell to 2.1% after the onboarding change"), not topics. Every number has a unit, source and date. Prefer real evidence (chart, table, picture) over decoration; no "Questions?" or "Thank you" ending.
4. Address elements by their kt: ids from kontor_inspect; never by position. Small edits: one targeted op (shape.setText, paragraph.setText, cells.set), not a rebuild.
5. Before finishing: kontor_lint until there are no errors, then kontor_preview a few pages if available. kontor_export writes a PDF.`;

// ── options ──

export interface KontorToolsOptions {
  /** Workspace root; every file path is resolved inside it. */
  root: string;
  /** Preview and PDF converter; default an HTTP converter when KONTOR_CONVERTER_URL is set, else LibreOffice + pdftoppm. `null` disables previews and export (clear error). */
  converter?: PreviewConverter | null;
  /** Google client; default: built from KONTOR_GOOGLE_* in `env` when present. `false` disables the Google tools. */
  google?: google.GoogleClient | false;
  /** Environment for picture provider keys and Google credentials. Default: process.env plus `<root>/.env`. Values are never returned. */
  env?: Record<string, string | undefined>;
  /** Picture loading for decks. Default: providers from env (Openverse, Commons, keyed ones), cache `<root>/.kontor/cache/images`. */
  images?: { providers?: ImageProvider[]; cacheDir?: string; offline?: boolean };
  /** Most findings returned by lint and apply (default 25); the summary always counts all. */
  maxFindings?: number;
}

export interface ToolImage {
  page: number;
  mimeType: "image/png";
  /** Base64 PNG. */
  data: string;
}

export interface ToolOutput {
  /** JSON result for the agent. */
  data: Record<string, unknown>;
  /** True when the tool ran but the outcome is a failure the agent should fix (e.g. a rejected batch). */
  isError?: boolean;
  images?: ToolImage[];
}

export interface KontorTool<S extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  description: string;
  schema: S;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run(args: z.output<S>): Promise<ToolOutput>;
}

// ── shared schemas ──

const FilePath = z.string().min(1).describe("Path relative to the workspace root, ending in .pptx, .docx or .xlsx");
const Op = z.looseObject({ op: z.string().min(1) });
const Ops = z.array(Op).describe('Operations [{ "op": "...", ...args }]; schemas via kontor_describe');
const Type = z.enum(["pptx", "docx", "xlsx"]);

const SEVERITY_ORDER: Record<string, number> = { error: 0, warning: 1, info: 2 };

/** Counts of all findings plus the most severe ones; `brief` (after apply/create) leaves out infos. */
function lintSummary(findings: readonly Finding[], max: number, brief = false): Record<string, unknown> {
  const count = (s: string) => findings.filter((f) => f.severity === s).length;
  const sorted = [...findings].filter((f) => !brief || f.severity !== "info").sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3));
  const out: Record<string, unknown> = { errors: count("error"), warnings: count("warning"), infos: count("info"), findings: sorted.slice(0, max) };
  if (sorted.length > max) out.truncated = sorted.length - max;
  if (brief && (out.truncated || count("info"))) out.more = "kontor_lint lists every finding";
  return out;
}

const firstSentence = (text: string) => {
  const m = /^(.+?[.!?])(\s|$)/s.exec(text);
  return (m ? m[1]! : text).slice(0, 200);
};

function pick<T extends Record<string, unknown>>(list: T[], key: keyof T, names: string[] | undefined, summary: (t: T) => Record<string, unknown>): unknown {
  if (!names?.length) return list.map(summary);
  const found = list.filter((t) => names.includes(String(t[key])));
  const missing = names.filter((n) => !found.some((t) => String(t[key]) === n));
  if (missing.length) throw new KontorError("unknown_name", `unknown: ${missing.join(", ")}`, `Known: ${list.map((t) => String(t[key])).join(", ")}`);
  return found;
}

// ── the tools ──

export function createKontorTools(options: KontorToolsOptions): KontorTool[] {
  const ws = new Workspace(options.root);
  const env = options.env ?? { ...loadDotEnv(ws.root), ...process.env };
  const max = options.maxFindings ?? 25;
  const images = {
    providers: options.images?.offline ? [] : (options.images?.providers ?? providersFromEnv(env)),
    cacheDir: options.images?.cacheDir ? ws.resolve(options.images.cacheDir) : `${ws.root}/.kontor/cache/images`,
  };
  const converter = options.converter === undefined ? converterFromEnv(env) : options.converter;
  let googleClient: google.GoogleClient | undefined;
  if (options.google) googleClient = options.google;
  else if (options.google === undefined && google.hasGoogleEnv(env as NodeJS.ProcessEnv)) googleClient = new google.GoogleClient(google.authFromEnv(env as NodeJS.ProcessEnv));

  /** Apply a batch to a file (created when missing), save atomically, attach a lint summary. */
  async function applyBatch(file: string, ops: unknown[], o: { atomic: boolean; lint: boolean; out?: string | undefined }): Promise<ToolOutput> {
    const abs = ws.resolve(file);
    const kind = kindOf(abs);
    const outAbs = o.out ? ws.resolve(o.out) : abs;
    if (o.out && kindOf(outAbs) !== kind) throw new KontorError("invalid_out", "out must have the same extension as file");
    checkOpPaths(ops, ws);
    let created = false;
    let doc;
    try {
      doc = openDoc(abs, file).doc;
    } catch (e) {
      if ((e as KontorError).code !== "file_not_found") throw e;
      created = true;
      doc = emptyDoc(kind);
    }
    doc.baseDir = ws.root;
    const result = await executeAny(kind, doc, ops, o.atomic, images);
    const data: Record<string, unknown> = { ok: result.ok, file: ws.rel(outAbs), created, results: result.results };
    if (result.warnings.length) data.warnings = result.warnings;
    if (!result.ok) {
      data.error = result.error;
      data.written = false;
      return { data, isError: true };
    }
    if (doc.isEmpty) throw new KontorError("nothing_created", `${file} does not exist and the operations do not create it`, `Start with { "op": "${CREATE_OP[kind]}" } or use kontor_create.`);
    if (kind === "pptx") data.slides = (doc as Deck).slides().length;
    if (o.lint) data.lint = lintSummary(lintAny(kind, doc), Math.min(max, 8), true);
    saveAtomic(doc, outAbs);
    data.written = true;
    return { data };
  }

  const tools: KontorTool[] = [];
  const add = <S extends z.ZodType>(t: KontorTool<S>) => tools.push(t as unknown as KontorTool);

  add({
    name: "kontor_create",
    title: "Create a file",
    description:
      'Create a new .pptx, .docx or .xlsx with a theme. Decks: pass "outline" (message + sections of claims) to get a ghost deck to fill, and mode "read" for decks read without a speaker. Documents: "template" (e.g. report, letter, memo) with "content". Workbooks: "template" is an archetype (e.g. budget). Returns ids and a lint summary.',
    schema: z.object({
      file: FilePath,
      theme: z.string().optional().describe("Theme name (kontor_describe topic themes)"),
      title: z.string().optional(),
      lang: z.string().optional().describe("Language tag, e.g. en-US"),
      mode: z.enum(["present", "read"]).optional().describe("Decks only"),
      template: z.string().optional().describe("docx template or xlsx archetype"),
      content: z.record(z.string(), z.unknown()).optional().describe("Content for the template/archetype"),
      outline: z.record(z.string(), z.unknown()).optional().describe("Decks: deck.outline args { message, sections: [{ claim, slides: [{ claim, evidence? }] }] }"),
      overwrite: z.boolean().optional().describe("Replace an existing file (default false)"),
    }),
    annotations: { destructiveHint: false },
    async run(a) {
      const abs = ws.resolve(a.file);
      const kind = kindOf(abs);
      if (existsSync(abs) && !a.overwrite) throw new KontorError("file_exists", `${a.file} already exists`, "Edit it with kontor_apply, or pass overwrite: true to replace it.");
      if (kind !== "pptx" && a.outline) throw new KontorError("invalid_args", "outline is for decks", "Documents: use a template or heading.add; workbooks: an archetype.");
      if (kind !== "pptx" && a.mode) throw new KontorError("invalid_args", "mode is for decks");
      const base: Record<string, unknown> = {};
      for (const k of ["theme", "title", "lang"] as const) if (a[k] !== undefined) base[k] = a[k];
      const ops: Record<string, unknown>[] = [];
      if (kind === "pptx") {
        if (a.template) throw new KontorError("invalid_args", "decks have no template", 'Use "outline" for a ghost deck, then slide.add with a layout.');
        ops.push({ op: "deck.create", ...base, ...(a.mode ? { mode: a.mode } : {}) });
        if (a.outline) ops.push({ op: "deck.outline", ...a.outline });
      } else if (kind === "docx") {
        ops.push({ op: "doc.create", ...base, ...(a.template ? { template: a.template } : {}), ...(a.content ? { content: a.content } : {}) });
      } else {
        ops.push({ op: "workbook.create", ...base });
        if (a.template) ops.push({ op: "archetype.apply", name: a.template, ...(a.content ? { content: a.content } : {}), removeDefaultSheet: true });
      }
      // Overwrite means: start from an empty file.
      return createFresh(abs, kind, ops);
    },
  });

  async function createFresh(abs: string, kind: Kind, ops: unknown[]): Promise<ToolOutput> {
    const doc = emptyDoc(kind);
    doc.baseDir = ws.root;
    checkOpPaths(ops, ws);
    const result = await executeAny(kind, doc, ops, true, images);
    const data: Record<string, unknown> = { ok: result.ok, file: ws.rel(abs), created: true, results: result.results };
    if (result.warnings.length) data.warnings = result.warnings;
    if (!result.ok) return { data: { ...data, error: result.error, written: false }, isError: true };
    if (kind === "pptx") data.slides = (doc as Deck).slides().length;
    data.lint = lintSummary(lintAny(kind, doc), Math.min(max, 8), true);
    saveAtomic(doc, abs);
    data.written = true;
    data.next = kind === "pptx" ? "Read the titles (kontor_inspect outline:true), then fill slides with slide.add { replace: key, layout, content }." : "kontor_inspect to see the ids, then kontor_apply to fill them.";
    return { data };
  }

  add({
    name: "kontor_apply",
    title: "Apply operations",
    description:
      "Apply a batch of operations to a file (created if missing; the first op must then be deck.create/doc.create/workbook.create). Atomic: if one op fails nothing is written and the error has a hint. Returns per-op results, warnings and a lint summary. Prefer small targeted ops on kt: ids over rebuilding.",
    schema: z.object({
      file: FilePath,
      ops: Ops.min(1),
      out: FilePath.optional().describe("Write to this path instead of updating file"),
      atomic: z.boolean().optional().describe("Default true"),
      lint: z.boolean().optional().describe("Include lint summary (default true)"),
    }),
    annotations: { destructiveHint: false },
    run: (a) => applyBatch(a.file, a.ops, { atomic: a.atomic !== false, lint: a.lint !== false, out: a.out }),
  });

  add({
    name: "kontor_inspect",
    title: "Inspect structure",
    description:
      "Compact structure of a file with the kt: ids to address. outline:true gives only slide titles / headings (cheap; read them as the storyline). Paged: slides of a deck, blocks of a document; workbooks by sheet.",
    schema: z.object({
      file: FilePath,
      outline: z.boolean().optional(),
      page: z.number().int().min(1).optional().describe("Page of the listing (default 1)"),
      pageSize: z.number().int().min(1).max(50).optional().describe("Slides (default 5) or blocks (default 40) per page"),
      slides: z.array(z.number().int().min(1)).optional().describe("Decks: these slide numbers instead of a page"),
      sheet: z.union([z.string(), z.number().int().min(1)]).optional().describe("Workbooks: sheet name or number"),
      rows: z.number().int().min(1).optional(),
      cols: z.number().int().min(1).optional(),
      maxText: z.number().int().min(0).optional().describe("Cut texts after this many characters (default 200)"),
    }),
    annotations: { readOnlyHint: true },
    async run(a) {
      const abs = ws.resolve(a.file);
      const { kind, doc } = openDoc(abs, a.file);
      const page = a.page ?? 1;
      const maxText = a.maxText ?? 200;
      if (kind === "pptx") {
        const deck = doc as Deck;
        const total = deck.slides().length;
        if (a.outline) return { data: { file: a.file, slideCount: total, titles: inspectTitles(deck) } };
        const size = a.pageSize ?? 5;
        const slides = a.slides ?? Array.from({ length: Math.max(0, Math.min(size, total - (page - 1) * size)) }, (_, i) => (page - 1) * size + i + 1);
        const data: Record<string, unknown> = slides.length ? { ...inspectDeck(deck, { slides, maxText }) } : { slideCount: total, slides: [] };
        if (!a.slides) data.paging = { page, pageSize: size, total, ...(page * size < total ? { nextPage: page + 1 } : {}) };
        return { data };
      }
      if (kind === "docx") {
        const d = doc as docx.Document;
        if (a.outline) return { data: docx.inspectDocument(d, { outlineOnly: true, maxText }) };
        const size = a.pageSize ?? 40;
        const r = docx.inspectDocument(d, { from: (page - 1) * size + 1, to: page * size, maxText }) as Record<string, unknown> & { blockCount?: number };
        const total = r.blockCount ?? 0;
        return { data: { ...r, paging: { page, pageSize: size, total, ...(page * size < total ? { nextPage: page + 1 } : {}) } } };
      }
      const o: xlsx.InspectOptions = {};
      if (a.sheet !== undefined) o.sheet = a.sheet;
      if (a.rows) o.rows = a.rows;
      if (a.cols) o.cols = a.cols;
      return { data: { file: a.file, text: xlsx.inspectWorkbook(doc as xlsx.Workbook, o) } };
    },
  });

  add({
    name: "kontor_lint",
    title: "Lint a file",
    description:
      'Check a file without rendering: overflow, contrast, density, overlap, title quality, placeholders, broken formulas, missing alt text ... Each finding has a fix. target "google" adds what Google Slides/Docs/Sheets conversion loses. Run before you finish; fix every error.',
    schema: z.object({
      file: FilePath,
      target: z.literal("google").optional(),
      only: z.array(z.string()).optional().describe("Only these rule names"),
      disable: z.array(z.string()).optional().describe("Skip these rule names"),
    }),
    annotations: { readOnlyHint: true },
    async run(a) {
      const abs = ws.resolve(a.file);
      const { kind, doc, bytes } = openDoc(abs, a.file);
      const o: { only?: string[]; disable?: string[] } = {};
      if (a.only) o.only = a.only;
      if (a.disable) o.disable = a.disable;
      const findings = lintAny(kind, doc, o);
      if (a.target === "google") {
        let gf = google.lintForGoogle(inspectDefault(kind, doc), google.scanOoxmlFeatures(bytes));
        if (a.only) gf = gf.filter((f) => a.only!.includes(f.rule));
        if (a.disable) gf = gf.filter((f) => !a.disable!.includes(f.rule));
        findings.push(...gf);
      }
      return { data: { file: a.file, ...lintSummary(findings, max) } };
    },
  });

  add({
    name: "kontor_preview",
    title: "Render preview",
    description: "Render pages/slides as PNG to check the look (needs LibreOffice on the server). Ask for few pages at low dpi; use after lint is clean.",
    schema: z.object({
      file: FilePath,
      pages: z.array(z.number().int().min(1)).min(1).max(4).optional().describe("1-based, default [1]"),
      dpi: z.number().int().min(20).max(150).optional().describe("Default 50"),
    }),
    annotations: { readOnlyHint: true },
    async run(a) {
      const abs = ws.resolve(a.file);
      const { bytes } = openDoc(abs, a.file);
      if (!converter) throw new KontorError("preview_unavailable", "no preview converter is configured on this server", "Rely on kontor_lint, or configure a converter (LibreOffice or an HTTP converter).");
      const r = await converter.render({ name: basename(abs), data: bytes }, { pages: a.pages ?? [1], dpi: a.dpi ?? 50 });
      return {
        data: { file: a.file, pageCount: r.pageCount, rendered: r.pages.map((p) => p.page) },
        images: r.pages.map((p) => ({ page: p.page, mimeType: "image/png" as const, data: Buffer.from(p.png).toString("base64") })),
      };
    },
  });

  add({
    name: "kontor_export",
    title: "Export PDF",
    description: "Convert a pptx/docx/xlsx file to PDF in the workspace (needs LibreOffice or an HTTP converter on the server). Default out: same name with .pdf.",
    schema: z.object({ file: FilePath, out: z.string().min(1).optional().describe("Output path ending in .pdf") }),
    annotations: { destructiveHint: false, idempotentHint: true },
    async run(a) {
      const abs = ws.resolve(a.file);
      const { bytes } = openDoc(abs, a.file);
      const outAbs = ws.resolve(a.out ?? a.file.replace(/\.\w+$/, ".pdf"));
      if (!outAbs.toLowerCase().endsWith(".pdf")) throw new KontorError("invalid_out", "out must end in .pdf");
      const { pdf, pageCount } = await exportPdf(converter, { name: basename(abs), data: bytes });
      mkdirSync(dirname(outAbs), { recursive: true });
      const tmp = `${outAbs}.kontor-tmp`;
      writeFileSync(tmp, pdf);
      renameSync(tmp, outAbs);
      return { data: { file: a.file, out: ws.rel(outAbs), pageCount, bytes: pdf.length } };
    },
  });

  add({
    name: "kontor_describe",
    title: "Describe catalog",
    description:
      'Look up what you need instead of guessing: topic "ops" (operation names; pass names for full JSON Schemas), "layouts" (deck slide layouts), "templates" (docx templates / xlsx archetypes), "themes", "storylines" (pptx: story templates with one question per chapter and slide, answer them and call deck.outline), "rules" (lint rules). type: pptx (default), docx, xlsx, or slides/docs/sheets for native Google ops.',
    schema: z.object({
      topic: z.enum(["ops", "layouts", "templates", "themes", "storylines", "rules"]),
      type: z.enum(["pptx", "docx", "xlsx", "slides", "docs", "sheets"]).optional(),
      names: z.array(z.string()).optional().describe("Full details for these names only"),
    }),
    annotations: { readOnlyHint: true },
    async run(a) {
      const type = a.type ?? "pptx";
      const summary = (o: { op: string; description: string }) => ({ op: o.op, summary: firstSentence(o.description) });
      let data: unknown;
      switch (a.topic) {
        case "ops": {
          const reg = { pptx: pptxOps, docx: docx.docxOps, xlsx: xlsx.xlsxOps, slides: google.slidesOps, docs: google.docsOps, sheets: google.sheetsOps }[type];
          data = pick(reg.describe() as { op: string; description: string; args: unknown }[], "op", a.names, summary);
          break;
        }
        case "layouts":
          if (type !== "pptx") throw new KontorError("invalid_args", "layouts are for pptx", 'Use topic "templates" for docx and xlsx.');
          data = pick(describeArchetypes() as unknown as { layout: string; description: string; variants: number }[], "layout", a.names, (l) => ({ layout: l.layout, summary: firstSentence(l.description), variants: l.variants }));
          break;
        case "templates":
          if (type === "docx") data = pick(docx.describeTemplates() as unknown as { template: string; description: string }[], "template", a.names, (t) => ({ template: t.template, summary: t.description }));
          else if (type === "xlsx") data = pick(xlsx.describeArchetypes() as unknown as { name: string; summary: string }[], "name", a.names, (t) => ({ name: t.name, summary: t.summary }));
          else throw new KontorError("invalid_args", "templates are for docx and xlsx", 'Decks use topic "layouts" and kontor_create with "outline".');
          break;
        case "themes":
          data = pick(listThemes().map((t) => ({ name: t.name, description: t.description, dark: t.dark, fonts: t.fonts, colors: t.colors })) as Record<string, unknown>[], "name", a.names, (t) => ({ name: t.name, description: t.description, dark: t.dark }));
          break;
        case "storylines":
          if (type !== "pptx") throw new KontorError("invalid_args", "storylines are for pptx");
          data = pick(describeStorylines() as unknown as { name: string; description: string; slides: number }[], "name", a.names, (x) => ({ name: x.name, summary: firstSentence(x.description), slides: x.slides }));
          break;
        case "rules": {
          const rules =
            type === "docx" ? docx.DOCX_LINT_RULES : type === "xlsx" ? xlsx.XLSX_LINT_RULES : type === "pptx" ? PPTX_LINT_RULES : [];
          const list = rules.map((r) => ({ rule: r.name, description: r.description })) as Record<string, unknown>[];
          const g = google.GOOGLE_RULES.filter((r) => r.kind === "all" || r.kind === ({ pptx: "slides", docx: "docs", xlsx: "sheets" } as Record<string, string>)[type] || r.kind === type).map((r) => ({ rule: r.rule, description: r.summary, target: "google" }));
          data = pick([...list, ...g], "rule", a.names, (r) => r);
          break;
        }
      }
      return { data: { topic: a.topic, type, items: data } };
    },
  });

  if (googleClient) {
    const client = googleClient;
    add({
      name: "kontor_google_convert",
      title: "Convert to Google",
      description: "Upload a workspace file to Google Drive as Slides/Docs/Sheets, map its kt: ids onto the Google file and return the link. Lint with target google first: it lists what the conversion loses.",
      schema: z.object({ file: FilePath, name: z.string().optional().describe("Name in Drive (default: file name)") }),
      annotations: { openWorldHint: true },
      async run(a) {
        const abs = ws.resolve(a.file);
        const { kind, doc, bytes } = openDoc(abs, a.file);
        const name = a.name ? `${a.name.replace(/\.(pptx|docx|xlsx)$/i, "")}.${kind}` : basename(abs);
        const { file, ids } = await google.convertWithIds(client, { name, data: bytes, sourceInspect: inspectDefault(kind, doc) });
        return {
          data: {
            fileId: file.id,
            kind: file.kind,
            link: file.webViewLink,
            ids: { mapped: Object.keys(ids.mapped).length, unmatched: ids.unmatched, ambiguous: ids.ambiguous, unsaved: ids.unsaved },
          },
        };
      },
    });
    add({
      name: "kontor_google_export",
      title: "Export from Google",
      description: "Export a Google file to the workspace as pptx, docx, xlsx or pdf.",
      schema: z.object({ fileId: z.string().min(1), format: z.enum(["pptx", "docx", "xlsx", "pdf"]), file: z.string().min(1).describe("Output path in the workspace") }),
      annotations: { openWorldHint: true, destructiveHint: false },
      async run(a) {
        const abs = ws.resolve(a.file);
        if (!abs.toLowerCase().endsWith(`.${a.format}`)) throw new KontorError("invalid_out", `file must end in .${a.format}`);
        const bytes = await google.exportFile(client, a.fileId, a.format);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, bytes);
        return { data: { file: ws.rel(abs), bytes: bytes.length } };
      },
    });
    add({
      name: "kontor_google_apply",
      title: "Edit a Google file",
      description:
        "Apply native operations to a Google Slides/Docs/Sheets file in one batchUpdate (nothing is sent if one fails). The ops differ from the OOXML ones: kontor_describe topic ops type slides|docs|sheets. Empty ops returns the inspect view.",
      schema: z.object({ fileId: z.string().min(1), kind: z.enum(["slides", "docs", "sheets"]), ops: Ops, inspect: z.boolean().optional().describe("Return the inspect view after applying") }),
      annotations: { openWorldHint: true, destructiveHint: false },
      async run(a) {
        const data: Record<string, unknown> = { fileId: a.fileId, kind: a.kind };
        let isError = false;
        const view = async (): Promise<unknown> => {
          if (a.kind === "slides") return google.inspectPresentation(await google.SlidesSession.open(client, a.fileId));
          if (a.kind === "docs") return google.inspectGoogleDocument(await google.DocsSession.open(client, a.fileId));
          return google.inspectSpreadsheet(await google.SheetsSession.open(client, a.fileId));
        };
        if (a.ops.length) {
          const r =
            a.kind === "slides"
              ? await google.applySlides(await google.SlidesSession.open(client, a.fileId), a.ops)
              : a.kind === "docs"
                ? await google.applyDocs(await google.DocsSession.open(client, a.fileId), a.ops)
                : await google.applySheets(await google.SheetsSession.open(client, a.fileId), a.ops);
          Object.assign(data, { ok: r.ok, results: r.results });
          if (r.warnings.length) data.warnings = r.warnings;
          if (!r.ok) {
            data.error = r.error;
            isError = true;
          }
        }
        if (!isError && (a.inspect || !a.ops.length)) data.inspect = await view();
        return isError ? { data, isError } : { data };
      },
    });
  }

  return tools;
}

// ── calling a tool by name (HTTP and library users; MCP validates in the SDK) ──

export interface ToolErrorBody {
  code: string;
  message: string;
  hint?: string;
  issues?: unknown;
}

export type CallOutcome =
  | ({ status: "ok" | "failed" } & ToolOutput)
  | { status: "invalid" | "not_found" | "error"; error: ToolErrorBody };

/** Turn any thrown value into the error body agents see (code, message, hint). */
export function errorBody(e: unknown): ToolErrorBody {
  if (e instanceof KontorError) return { code: e.code, message: e.message, ...(e.hint ? { hint: e.hint } : {}) };
  return { code: "internal_error", message: (e as Error)?.message ?? String(e) };
}

/** Validate the arguments with the tool's zod schema and run it. Never throws. */
export async function callTool(tools: readonly KontorTool[], name: string, args: unknown): Promise<CallOutcome> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { status: "not_found", error: { code: "unknown_tool", message: `unknown tool ${name}`, hint: `Tools: ${tools.map((t) => t.name).join(", ")}` } };
  const parsed = tool.schema.safeParse(args ?? {});
  if (!parsed.success) return { status: "invalid", error: { code: "invalid_args", message: z.prettifyError(parsed.error), issues: parsed.error.issues } };
  try {
    const out = await tool.run(parsed.data);
    return { status: out.isError ? "failed" : "ok", ...out };
  } catch (e) {
    return { status: "error", error: errorBody(e) };
  }
}

/** JSON Schema of a tool's input (for hosts that need plain JSON Schema). */
export function toolJsonSchema(tool: KontorTool): unknown {
  return z.toJSONSchema(tool.schema, { io: "input", unrepresentable: "any" });
}

export { Workspace, checkOpPaths } from "./workspace.js";
export { libreOfficeConverter, httpConverter, converterFromEnv, exportPdf, type PreviewConverter, type PreviewInput, type PreviewOptions, type PreviewOutput, type LibreOfficeOptions, type HttpConverterOptions } from "@kontor/render";

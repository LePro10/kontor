/**
 * kontor - command line adapter. Everything goes through the same execute()/lint/inspect
 * functions a library user calls; this file only parses arguments and prints JSON.
 *
 *   (.docx and .xlsx work the same way; the file extension picks the package)
 *   Files: .pptx, .docx and .xlsx; the extension picks the package.
  kontor apply <file.pptx|docx|xlsx> <ops.json|-> [-o out.pptx] [--lint] [--no-atomic]
 *   kontor lint <file.pptx> [--only a,b] [--disable a,b] [--text] [--target google]
 *   kontor inspect <file.pptx> [--slides 1,3] [--max-text 200]
 *   kontor describe [ops|layouts|themes] [--type pptx|docx|xlsx]
 *   kontor export <file> --pdf [-o out.pdf]
 *
 * Exit codes: 0 ok, 1 the operation batch failed or lint found errors, 2 usage or I/O problem.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { converterFromEnv, exportPdf, type PreviewConverter } from "@kontor/render";
import { KontorError, listThemes, type ExecuteResult, type Finding } from "@kontor/core";
import { ImageCache, loadDotEnv, providersFromEnv } from "@kontor/images";
import { Deck, describeArchetypes, describeStorylines, execute, executeAsync, inspectDeck, inspectTitles, lintDeck, pptxOps } from "@kontor/pptx";
import * as docx from "@kontor/docx";
import * as xlsx from "@kontor/xlsx";
import { lintForGoogle, scanOoxmlFeatures } from "@kontor/google";

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
  cwd: string;
  /** Contents of standard input, read lazily (for `apply file -`). */
  stdin: () => string;
  /** Environment for API keys of picture providers (default: none). Values are never printed. */
  env?: Record<string, string | undefined>;
  /** Converter for `export` (default: KONTOR_CONVERTER_URL as HTTP converter, else local LibreOffice). */
  converter?: PreviewConverter;
}

const USAGE = `kontor - Office files for AI agents

Usage:
  Files: .pptx, .docx and .xlsx; the extension picks the package.
  kontor apply <file.pptx|docx|xlsx> <ops.json|-> [-o out.pptx] [--lint] [--no-atomic] [--offline] [--cache dir]
      Apply a JSON array of operations. Creates the file when it does not exist
      (the first operation must then be deck.create). Without -o the file is updated in place.
      Pictures ({ provider, id }, image.search) and icons are loaded from Openverse and Wikimedia
      Commons; Unsplash and Pexels join when UNSPLASH_ACCESS_KEY or PEXELS_API_KEY are set in the
      environment or in .env. --offline uses only what is in the cache (default .kontor/cache/images).
  kontor lint <file> [--only rule,rule] [--disable rule,rule] [--text] [--target google]
      Check a file: overflow, contrast, density, overlap ... Prints findings as JSON.
      --target google adds the Google Slides/Docs/Sheets compatibility findings (google/*).
  kontor inspect <file> [--slides 1,3] [--max-text 200] [--titles]   (docx: --from N --to N --outline; xlsx: --sheet S --rows N --cols N)
      Slides, shapes, ids and text as compact JSON (xlsx: plain text). --titles prints only the slide titles in order:
      read on their own they should tell the story of the deck.
  kontor describe [ops|layouts|themes] [--type pptx|docx|xlsx]
      Catalogue of operations (with JSON Schemas), layouts/templates/archetypes, storylines (pptx) and themes. Default type: pptx.
  kontor export <file> --pdf [-o out.pdf]
      Convert the file to PDF (default: next to it, same name). Uses LibreOffice (soffice, or KONTOR_SOFFICE);
      with KONTOR_CONVERTER_URL set, an HTTP converter such as Gotenberg instead.
`;

class UsageError extends Error {}

interface Parsed {
  positional: string[];
  flags: Map<string, string | true>;
}

/** Flags that take a value; everything else starting with "-" is a boolean switch. */
const VALUE_FLAGS = new Set(["-o", "--out", "--only", "--disable", "--slides", "--max-text", "--cache", "--target", "--type", "--from", "--to", "--sheet", "--rows", "--cols"]);

function parseArgs(argv: readonly string[]): Parsed {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-" || !a.startsWith("-")) positional.push(a);
    else if (VALUE_FLAGS.has(a)) {
      const v = argv[++i];
      if (v === undefined) throw new UsageError(`${a} needs a value`);
      flags.set(a === "-o" ? "--out" : a, v);
    } else if (a.includes("=") && VALUE_FLAGS.has(a.slice(0, a.indexOf("=")))) flags.set(a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1));
    else flags.set(a, true);
  }
  return { positional, flags };
}

function known(p: Parsed, allowed: readonly string[]): void {
  for (const f of p.flags.keys()) if (!allowed.includes(f)) throw new UsageError(`unknown option ${f}`);
}

const list = (v: string | true | undefined): string[] | undefined => (typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined);

type Kind = "pptx" | "docx" | "xlsx";
type AnyDoc = Deck | docx.Document | xlsx.Workbook;

function kindOf(path: string): Kind {
  const ext = extname(path).toLowerCase();
  if (ext === ".pptx" || ext === ".docx" || ext === ".xlsx") return ext.slice(1) as Kind;
  throw new UsageError(`unsupported file type "${extname(path)}" - supported: .pptx, .docx, .xlsx`);
}

const emptyDoc = (kind: Kind): AnyDoc => (kind === "pptx" ? Deck.empty() : kind === "docx" ? docx.Document.empty() : xlsx.Workbook.empty());

function openDoc(path: string): { kind: Kind; doc: AnyDoc } {
  const kind = kindOf(path);
  if (!existsSync(path)) throw new UsageError(`file not found: ${path}`);
  try {
    const data = readFileSync(path);
    return { kind, doc: kind === "pptx" ? Deck.open(data) : kind === "docx" ? docx.Document.open(data) : xlsx.Workbook.open(data) };
  } catch (e) {
    throw new UsageError(`cannot open ${path}: ${(e as Error).message}`);
  }
}

/** Core lint of any kind. */
function lintAny(kind: Kind, doc: AnyDoc, options: { only?: string[]; disable?: string[] }): Finding[] {
  return kind === "pptx" ? lintDeck(doc as Deck, options) : kind === "docx" ? docx.lintDocument(doc as docx.Document, options) : xlsx.lintWorkbook(doc as xlsx.Workbook, options);
}

function summary(findings: readonly Finding[]): { errors: number; warnings: number; infos: number } {
  const count = (s: string) => findings.filter((f) => f.severity === s).length;
  return { errors: count("error"), warnings: count("warning"), infos: count("info") };
}

interface ApplyJob {
  kind: Kind;
  deck: AnyDoc;
  ops: unknown[];
  file: string;
  outFile: string;
  created: boolean;
  atomic: boolean;
  lint: boolean;
}

function prepareApply(p: Parsed, io: CliIo): ApplyJob {
  known(p, ["--out", "--lint", "--no-atomic", "--offline", "--cache"]);
  const [fileArg, opsArg] = p.positional;
  if (!fileArg || !opsArg || p.positional.length > 2) throw new UsageError("usage: kontor apply <file.pptx|docx|xlsx> <ops.json|-> [-o out]");
  const file = resolve(io.cwd, fileArg);
  const outFile = typeof p.flags.get("--out") === "string" ? resolve(io.cwd, p.flags.get("--out") as string) : file;

  let raw: string;
  if (opsArg === "-") raw = io.stdin();
  else {
    const opsFile = resolve(io.cwd, opsArg);
    if (!existsSync(opsFile)) throw new UsageError(`operations file not found: ${opsFile}`);
    raw = readFileSync(opsFile, "utf8");
  }
  let ops: unknown;
  try {
    ops = JSON.parse(raw);
  } catch (e) {
    throw new UsageError(`operations are not valid JSON: ${(e as Error).message}`);
  }
  if (ops && typeof ops === "object" && !Array.isArray(ops) && Array.isArray((ops as { ops?: unknown }).ops)) ops = (ops as { ops: unknown[] }).ops;
  if (!Array.isArray(ops)) throw new UsageError('operations must be a JSON array of { "op": ..., ... } objects (or { "ops": [...] })');

  const created = !existsSync(file);
  const kind = kindOf(file);
  const deck = created ? emptyDoc(kind) : openDoc(file).doc;
  // Relative image paths in operations are resolved next to the operations file.
  deck.baseDir = opsArg === "-" ? io.cwd : dirname(resolve(io.cwd, opsArg));
  return { kind, deck, ops, file, outFile, created, atomic: p.flags.get("--no-atomic") !== true, lint: p.flags.get("--lint") === true };
}

function finishApply(job: ApplyJob, result: ExecuteResult, io: CliIo): number {
  const { deck, file, outFile, created } = job;
  const report: Record<string, unknown> = { ok: result.ok, file: outFile, created, results: result.results, warnings: result.warnings };
  if (job.kind === "pptx") report.slides = (deck as Deck).isEmpty ? 0 : (deck as Deck).slides().length;
  if (!result.ok) {
    report.error = result.error;
    report.written = false;
    delete report.slides;
    io.out(JSON.stringify(report, null, 2));
    return 1;
  }
  if (deck.isEmpty) throw new UsageError(`${file} does not exist and the operations do not create a file; start with ${JSON.stringify({ op: job.kind === "pptx" ? "deck.create" : job.kind === "docx" ? "doc.create" : "workbook.create" })}`);
  if (job.lint) {
    const findings = lintAny(job.kind, deck, {});
    report.lint = { ...summary(findings), findings };
  }
  // Write next to the target and rename, so a crash never leaves a half-written deck.
  const tmp = `${outFile}.kontor-tmp`;
  writeFileSync(tmp, deck.save());
  renameSync(tmp, outFile);
  report.written = true;
  io.out(JSON.stringify(report, null, 2));
  return 0;
}

function runSync(job: ApplyJob): ExecuteResult {
  const o = { atomic: job.atomic };
  return job.kind === "pptx" ? execute(job.deck as Deck, job.ops, o) : job.kind === "docx" ? docx.execute(job.deck as docx.Document, job.ops, o) : xlsx.execute(job.deck as xlsx.Workbook, job.ops, o);
}

function apply(p: Parsed, io: CliIo): number {
  const job = prepareApply(p, io);
  return finishApply(job, runSync(job), io);
}

/** apply with the network layer: pictures of providers, image.search and icons are loaded before the batch runs. */
async function applyAsync(p: Parsed, io: CliIo): Promise<number> {
  const job = prepareApply(p, io);
  if (job.kind !== "pptx") return finishApply(job, runSync(job), io);
  // Keys come from the environment or .env and go straight into the providers; they are never echoed.
  const env = { ...loadDotEnv(io.cwd), ...(io.env ?? {}) };
  const cacheDir = typeof p.flags.get("--cache") === "string" ? resolve(io.cwd, p.flags.get("--cache") as string) : resolve(io.cwd, ".kontor/cache/images");
  const images = p.flags.get("--offline") === true ? [] : providersFromEnv(env);
  const result = await executeAsync(job.deck as Deck, job.ops, { atomic: job.atomic, images, cache: new ImageCache(cacheDir) });
  return finishApply(job, result, io);
}

function lint(p: Parsed, io: CliIo): number {
  known(p, ["--only", "--disable", "--text", "--target"]);
  const [fileArg] = p.positional;
  if (!fileArg || p.positional.length > 1) throw new UsageError("usage: kontor lint <file> [--target google]");
  const target = p.flags.get("--target");
  if (target !== undefined && target !== "google") throw new UsageError('--target takes "google"');
  const file = resolve(io.cwd, fileArg);
  const { kind, doc } = openDoc(file);
  const options: { only?: string[]; disable?: string[] } = {};
  const only = list(p.flags.get("--only"));
  const disable = list(p.flags.get("--disable"));
  if (only) options.only = only;
  if (disable) options.disable = disable;
  const findings = lintAny(kind, doc, options);
  if (target === "google") {
    // Same input as examples/google-convert.ts: the inspect view plus a raw scan of the package.
    const inspected = kind === "pptx" ? inspectDeck(doc as Deck) : kind === "docx" ? docx.inspectDocument(doc as docx.Document) : xlsx.inspectWorkbook(doc as xlsx.Workbook);
    let gf = lintForGoogle(inspected, scanOoxmlFeatures(new Uint8Array(readFileSync(file))));
    if (only) gf = gf.filter((f) => only.includes(f.rule));
    if (disable) gf = gf.filter((f) => !disable.includes(f.rule));
    findings.push(...gf);
  }
  const s = summary(findings);
  if (p.flags.get("--text") === true) {
    for (const f of findings) {
      io.out(`${f.severity.padEnd(7)} ${f.slide ? `slide ${f.slide} ` : ""}${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}${f.fix ? `\n        fix: ${f.fix}` : ""}`);
    }
    io.out(`${s.errors} error(s), ${s.warnings} warning(s), ${s.infos} note(s)`);
  } else io.out(JSON.stringify({ file, ...s, findings }, null, 2));
  return s.errors > 0 ? 1 : 0;
}

function num(p: Parsed, flag: string, min: number): number | undefined {
  const v = p.flags.get(flag);
  if (typeof v !== "string") return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) throw new UsageError(`${flag} takes a number >= ${min}`);
  return n;
}

function inspect(p: Parsed, io: CliIo): number {
  known(p, ["--slides", "--max-text", "--titles", "--from", "--to", "--outline", "--sheet", "--rows", "--cols"]);
  const [fileArg] = p.positional;
  if (!fileArg || p.positional.length > 1) throw new UsageError("usage: kontor inspect <file>");
  const { kind, doc } = openDoc(resolve(io.cwd, fileArg));
  if (kind === "docx") {
    const o: docx.InspectOptions = {};
    const from = num(p, "--from", 1);
    const to = num(p, "--to", 1);
    const maxText = num(p, "--max-text", 0);
    if (from !== undefined) o.from = from;
    if (to !== undefined) o.to = to;
    if (maxText !== undefined) o.maxText = maxText;
    if (p.flags.get("--outline") === true) o.outlineOnly = true;
    io.out(JSON.stringify(docx.inspectDocument(doc as docx.Document, o), null, 2));
    return 0;
  }
  if (kind === "xlsx") {
    const o: xlsx.InspectOptions = {};
    const sheet = p.flags.get("--sheet");
    if (typeof sheet === "string") o.sheet = /^\d+$/.test(sheet) ? Number(sheet) : sheet;
    const rows = num(p, "--rows", 1);
    const cols = num(p, "--cols", 1);
    if (rows !== undefined) o.rows = rows;
    if (cols !== undefined) o.cols = cols;
    io.out(xlsx.inspectWorkbook(doc as xlsx.Workbook, o));
    return 0;
  }
  const deck = doc as Deck;
  const options: { slides?: number[]; maxText?: number } = {};
  const slides = list(p.flags.get("--slides"));
  if (slides) {
    options.slides = slides.map(Number);
    if (options.slides.some((n) => !Number.isInteger(n) || n < 1)) throw new UsageError("--slides takes 1-based slide numbers, e.g. --slides 1,3");
  }
  const maxText = p.flags.get("--max-text");
  if (typeof maxText === "string") {
    options.maxText = Number(maxText);
    if (!Number.isFinite(options.maxText) || options.maxText < 0) throw new UsageError("--max-text takes a number");
  }
  if (p.flags.get("--titles") === true) {
    const titles = inspectTitles(deck).filter((t) => !options.slides || options.slides.includes(t.index));
    for (const t of titles) io.out(`${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);
    return 0;
  }
  io.out(JSON.stringify(inspectDeck(deck, options), null, 2));
  return 0;
}

function describe(p: Parsed, io: CliIo): number {
  known(p, ["--type"]);
  const type = p.flags.get("--type") ?? "pptx";
  if (type !== "pptx" && type !== "docx" && type !== "xlsx") throw new UsageError('--type takes pptx, docx or xlsx');
  const what = p.positional[0] ?? "all";
  if (type === "docx" || type === "xlsx") {
    const all: Record<string, () => unknown> =
      type === "docx"
        ? { ops: () => docx.docxOps.describe(), templates: () => docx.describeTemplates() }
        : { ops: () => xlsx.xlsxOps.describe(), archetypes: () => xlsx.describeArchetypes() };
    if (what !== "all" && !(what in all)) throw new UsageError(`unknown topic "${what}" for ${type}; choose ${Object.keys(all).join(" or ")}`);
    io.out(JSON.stringify(what === "all" ? Object.fromEntries(Object.entries(all).map(([k, f]) => [k, f()])) : all[what]!(), null, 2));
    return 0;
  }
  const themes = () => listThemes().map((t) => ({ name: t.name, description: t.description, dark: t.dark, fonts: t.fonts, colors: t.colors }));
  const all: Record<string, () => unknown> = { ops: () => pptxOps.describe(), layouts: () => describeArchetypes(), themes, storylines: () => describeStorylines() };
  if (what !== "all" && !(what in all)) throw new UsageError(`unknown topic "${what}"; choose ops, layouts, themes or storylines`);
  io.out(JSON.stringify(what === "all" ? { ops: all.ops!(), layouts: all.layouts!(), themes: themes(), storylines: describeStorylines() } : all[what]!(), null, 2));
  return 0;
}

/** `kontor export <file> --pdf [-o out.pdf]`: whole file to PDF through the converter. Exit 1 when the conversion fails. */
async function exportFile(p: Parsed, io: CliIo): Promise<number> {
  known(p, ["--pdf", "-o", "--out"]);
  const [fileArg] = p.positional;
  if (!fileArg || p.positional.length > 1 || !p.flags.has("--pdf")) throw new UsageError("usage: kontor export <file.pptx|docx|xlsx> --pdf [-o out.pdf]");
  const file = resolve(io.cwd, fileArg);
  kindOf(file);
  if (!existsSync(file)) throw new UsageError(`file not found: ${file}`);
  const outArg = p.flags.get("-o") ?? p.flags.get("--out");
  const out = typeof outArg === "string" ? resolve(io.cwd, outArg) : file.replace(/\.\w+$/, ".pdf");
  if (!out.toLowerCase().endsWith(".pdf")) throw new UsageError("-o must end in .pdf");
  try {
    const { pdf, pageCount } = await exportPdf(io.converter ?? converterFromEnv(io.env ?? process.env), { name: basename(file), data: readFileSync(file) });
    const tmp = `${out}.kontor-tmp`;
    writeFileSync(tmp, pdf);
    renameSync(tmp, out);
    io.out(JSON.stringify({ ok: true, file: fileArg, out: outArg ?? out, pages: pageCount, bytes: pdf.length }));
    return 0;
  } catch (e) {
    if (!(e instanceof KontorError)) throw e;
    io.out(JSON.stringify({ ok: false, error: { code: e.code, message: e.message, ...(e.hint ? { hint: e.hint } : {}) } }));
    return 1;
  }
}

/** Run the CLI. Returns the process exit code; never calls process.exit itself. */
export function main(argv: readonly string[], io: CliIo): number {
  const [command, ...rest] = argv;
  try {
    if (!command || command === "help" || command === "--help" || command === "-h") {
      io.out(USAGE);
      return command ? 0 : 2;
    }
    const parsed = parseArgs(rest);
    if (parsed.flags.has("--help") || parsed.flags.has("-h")) {
      io.out(USAGE);
      return 0;
    }
    switch (command) {
      case "apply":
        return apply(parsed, io);
      case "lint":
        return lint(parsed, io);
      case "inspect":
        return inspect(parsed, io);
      case "describe":
        return describe(parsed, io);
      case "export":
        throw new UsageError("export runs asynchronously; call mainAsync() (the kontor binary does)");
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`kontor: ${e.message}`);
      return 2;
    }
    io.err(`kontor: unexpected error: ${(e as Error)?.stack ?? String(e)}`);
    return 2;
  }
}

/**
 * Like main(), but `apply` may load pictures and icons first. This is what the `kontor` binary runs;
 * main() stays synchronous for callers that never touch the network.
 */
export async function mainAsync(argv: readonly string[], io: CliIo): Promise<number> {
  const [command, ...rest] = argv;
  if (command !== "apply" && command !== "export") return main(argv, io);
  try {
    const parsed = parseArgs(rest);
    if (parsed.flags.has("--help") || parsed.flags.has("-h")) return main(argv, io);
    return command === "export" ? await exportFile(parsed, io) : await applyAsync(parsed, io);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`kontor: ${e.message}`);
      return 2;
    }
    io.err(`kontor: unexpected error: ${(e as Error)?.stack ?? String(e)}`);
    return 2;
  }
}

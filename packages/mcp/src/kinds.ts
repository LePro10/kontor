/**
 * Per-extension dispatch (.pptx / .docx / .xlsx), the same rules as the CLI: the file extension picks
 * the package. Kept as a small copy here so the adapters do not depend on the CLI package.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, extname } from "node:path";
import { KontorError, type ExecuteResult, type Finding } from "@kontor/core";
import type { ImageProvider } from "@kontor/core";
import { ImageCache } from "@kontor/images";
import { Deck, executeAsync, inspectDeck, lintDeck } from "@kontor/pptx";
import * as docx from "@kontor/docx";
import * as xlsx from "@kontor/xlsx";

export type Kind = "pptx" | "docx" | "xlsx";
export type AnyDoc = Deck | docx.Document | xlsx.Workbook;

export const CREATE_OP: Record<Kind, string> = { pptx: "deck.create", docx: "doc.create", xlsx: "workbook.create" };

export function kindOf(path: string): Kind {
  const ext = extname(path).toLowerCase();
  if (ext === ".pptx" || ext === ".docx" || ext === ".xlsx") return ext.slice(1) as Kind;
  throw new KontorError("unsupported_file_type", `unsupported file type "${extname(path) || path}"`, "Use a .pptx, .docx or .xlsx file name.");
}

export const emptyDoc = (kind: Kind): AnyDoc => (kind === "pptx" ? Deck.empty() : kind === "docx" ? docx.Document.empty() : xlsx.Workbook.empty());

export function openDoc(abs: string, shown: string): { kind: Kind; doc: AnyDoc; bytes: Uint8Array } {
  const kind = kindOf(abs);
  if (!existsSync(abs)) throw new KontorError("file_not_found", `file not found: ${shown}`, "Create it first with kontor_create (or kontor_apply starting with a create operation).");
  const bytes = new Uint8Array(readFileSync(abs));
  try {
    return { kind, bytes, doc: kind === "pptx" ? Deck.open(bytes) : kind === "docx" ? docx.Document.open(bytes) : xlsx.Workbook.open(bytes) };
  } catch (e) {
    throw new KontorError("file_unreadable", `cannot open ${shown}: ${(e as Error).message}`, "Is it a valid Office file?");
  }
}

export function lintAny(kind: Kind, doc: AnyDoc, options: { only?: string[]; disable?: string[] } = {}): Finding[] {
  return kind === "pptx" ? lintDeck(doc as Deck, options) : kind === "docx" ? docx.lintDocument(doc as docx.Document, options) : xlsx.lintWorkbook(doc as xlsx.Workbook, options);
}

/** The inspect view the Google id mapping and lint expect (default options). */
export function inspectDefault(kind: Kind, doc: AnyDoc): unknown {
  return kind === "pptx" ? inspectDeck(doc as Deck) : kind === "docx" ? docx.inspectDocument(doc as docx.Document) : xlsx.inspectWorkbook(doc as xlsx.Workbook);
}

export interface ImageSetup {
  providers: ImageProvider[];
  cacheDir: string;
}

/** Run a batch; pptx goes through executeAsync so pictures from providers and icons load first. */
export async function executeAny(kind: Kind, doc: AnyDoc, ops: unknown[], atomic: boolean, images: ImageSetup): Promise<ExecuteResult> {
  if (kind === "pptx") return executeAsync(doc as Deck, ops, { atomic, images: images.providers, cache: new ImageCache(images.cacheDir) });
  return kind === "docx" ? docx.execute(doc as docx.Document, ops, { atomic }) : xlsx.execute(doc as xlsx.Workbook, ops, { atomic });
}

/** Write next to the target and rename, so a crash never leaves a half-written file. */
export function saveAtomic(doc: AnyDoc, abs: string): void {
  mkdirSync(dirname(abs), { recursive: true });
  const tmp = `${abs}.kontor-tmp`;
  writeFileSync(tmp, doc.save());
  renameSync(tmp, abs);
}

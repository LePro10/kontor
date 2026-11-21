/**
 * Preview PNGs and PDF export behind an injectable converter. The default runs a local LibreOffice
 * (soffice -> PDF) and poppler (pdftoppm -> PNG); `httpConverter` sends the file to an HTTP service
 * such as Gotenberg instead. No native modules: only child processes and fetch.
 * Shared by the CLI (`kontor export`) and the agent tools (`kontor_preview`, `kontor_export`).
 */
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KontorError } from "@kontor/core";

export interface PreviewInput {
  /** File name with extension (no directories), e.g. "deck.pptx". */
  name: string;
  data: Uint8Array;
}

export interface PreviewOptions {
  /** 1-based page / slide numbers to render. */
  pages: number[];
  /** Resolution in dots per inch. */
  dpi: number;
}

export interface PreviewOutput {
  pageCount: number;
  pages: { page: number; png: Uint8Array }[];
}

export interface PreviewConverter {
  render(input: PreviewInput, options: PreviewOptions): Promise<PreviewOutput>;
  /** The whole file as PDF. Optional: a converter that only renders previews leaves it out. */
  pdf?(input: PreviewInput): Promise<Uint8Array>;
}

export interface LibreOfficeOptions {
  /** Path of soffice (used alone when given); default: $KONTOR_SOFFICE, `soffice` on PATH, then the macOS app bundle. */
  soffice?: string;
  /** Path of pdftoppm; default: `pdftoppm` on PATH. */
  pdftoppm?: string;
  /** Timeout per external call in ms (default 120 s). */
  timeoutMs?: number;
}

export interface HttpConverterOptions {
  /** Base URL of the service, e.g. "http://gotenberg:3000". */
  url: string;
  /** Route that turns an office file into PDF (default Gotenberg's "/forms/libreoffice/convert"). */
  route?: string;
  /** Multipart field name of the file (default "files", as Gotenberg expects). */
  field?: string;
  /** Extra request headers, e.g. authorization for a protected service. */
  headers?: Record<string, string>;
  /** fetch implementation (default the global one); injectable for tests. */
  fetch?: typeof fetch;
  /** Path of pdftoppm for previews (PNG); default `pdftoppm` on PATH. */
  pdftoppm?: string;
  /** Timeout per call in ms (default 120 s). */
  timeoutMs?: number;
}

type Purpose = "preview" | "export";

function run(cmd: string, args: string[], timeout: number): Promise<void> {
  return new Promise((ok, fail) => {
    // execFile with an argument array: file names never pass through a shell.
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err) => (err ? fail(err) : ok()));
  });
}

const notInstalled = (purpose: Purpose, what: string) =>
  new KontorError(
    `${purpose}_unavailable`,
    `${purpose} needs ${what}, which is not installed`,
    purpose === "preview"
      ? "Install LibreOffice and poppler (macOS: brew install --cask libreoffice && brew install poppler), set KONTOR_SOFFICE, or inject a converter. Until then rely on kontor_lint."
      : "Install LibreOffice (macOS: brew install --cask libreoffice), set KONTOR_SOFFICE, or use an HTTP converter (KONTOR_CONVERTER_URL, e.g. Gotenberg).",
  );

/** Number of pages in a PDF (counts page objects; good enough for files LibreOffice wrote). */
export function pdfPageCount(pdf: Uint8Array): number {
  const text = Buffer.from(pdf).toString("latin1");
  return (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

const isPdf = (bytes: Uint8Array) => bytes.length > 4 && Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";

const safeName = (name: string) => name.replace(/[^\w.-]/g, "_");

/** Render the given pages of a PDF as PNG with pdftoppm. */
async function pdfToPngs(pdf: Uint8Array, o: PreviewOptions, pdftoppm: string, timeout: number): Promise<PreviewOutput> {
  const dir = mkdtempSync(join(tmpdir(), "kontor-pages-"));
  try {
    const pdfPath = join(dir, "doc.pdf");
    writeFileSync(pdfPath, pdf);
    const pageCount = pdfPageCount(pdf);
    const pages: PreviewOutput["pages"] = [];
    for (const page of o.pages) {
      if (page > pageCount) continue;
      const base = join(dir, `page-${page}`);
      try {
        await run(pdftoppm, ["-r", String(o.dpi), "-png", "-f", String(page), "-l", String(page), "-singlefile", pdfPath, base], timeout);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") throw notInstalled("preview", "pdftoppm (poppler)");
        throw new KontorError("preview_failed", `pdftoppm failed: ${(e as Error).message.split("\n")[0]}`);
      }
      pages.push({ page, png: new Uint8Array(readFileSync(`${base}.png`)) });
    }
    return { pageCount, pages };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Converter that runs LibreOffice headless with a private profile (PDF), then pdftoppm per page (PNG). */
export function libreOfficeConverter(options: LibreOfficeOptions = {}): PreviewConverter {
  const timeout = options.timeoutMs ?? 120_000;
  const sofficeCandidates = options.soffice ? [options.soffice] : [process.env.KONTOR_SOFFICE, "soffice", "/Applications/LibreOffice.app/Contents/MacOS/soffice"].filter((s): s is string => !!s);

  async function toPdf(input: PreviewInput, purpose: Purpose): Promise<Uint8Array> {
    const dir = mkdtempSync(join(tmpdir(), "kontor-convert-"));
    try {
      const src = join(dir, safeName(input.name));
      writeFileSync(src, input.data);
      const profile = join(dir, "profile");
      let converted = false;
      for (const soffice of sofficeCandidates) {
        if (soffice.includes("/") && !existsSync(soffice)) continue;
        try {
          await run(soffice, [`-env:UserInstallation=file://${profile}`, "--headless", "--convert-to", "pdf", "--outdir", dir, src], timeout);
          converted = true;
          break;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
          throw new KontorError(`${purpose}_failed`, `LibreOffice failed: ${(e as Error).message.split("\n")[0]}`, "Check that the file opens in LibreOffice.");
        }
      }
      if (!converted) throw notInstalled(purpose, "LibreOffice (soffice)");
      const pdfPath = src.replace(/\.\w+$/, ".pdf");
      if (!existsSync(pdfPath)) throw new KontorError(`${purpose}_failed`, "LibreOffice produced no PDF", "Check that the file opens in LibreOffice.");
      return new Uint8Array(readFileSync(pdfPath));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  return {
    async render(input, o) {
      return pdfToPngs(await toPdf(input, "preview"), o, options.pdftoppm ?? "pdftoppm", timeout);
    },
    pdf: (input) => toPdf(input, "export"),
  };
}

/**
 * Converter that posts the file to an HTTP service and gets a PDF back. The defaults fit Gotenberg
 * (`POST /forms/libreoffice/convert`, multipart field "files"); previews then run pdftoppm locally.
 */
export function httpConverter(options: HttpConverterOptions): PreviewConverter {
  const timeout = options.timeoutMs ?? 120_000;
  const doFetch = options.fetch ?? globalThis.fetch;
  const endpoint = options.url.replace(/\/+$/, "") + (options.route ?? "/forms/libreoffice/convert");

  async function toPdf(input: PreviewInput, purpose: Purpose): Promise<Uint8Array> {
    const form = new FormData();
    form.append(options.field ?? "files", new Blob([Buffer.from(input.data)]), safeName(input.name));
    let res: Response;
    try {
      res = await doFetch(endpoint, { method: "POST", body: form, headers: options.headers, signal: AbortSignal.timeout(timeout) });
    } catch (e) {
      throw new KontorError(`${purpose}_unavailable`, `the converter at ${options.url} cannot be reached: ${(e as Error).message}`, "Check the converter URL and that the service runs.");
    }
    if (!res.ok) throw new KontorError(`${purpose}_failed`, `the converter answered HTTP ${res.status}`, "Check that the file opens in LibreOffice and the converter logs.");
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!isPdf(bytes)) throw new KontorError(`${purpose}_failed`, "the converter did not return a PDF");
    return bytes;
  }

  return {
    async render(input, o) {
      return pdfToPngs(await toPdf(input, "preview"), o, options.pdftoppm ?? "pdftoppm", timeout);
    },
    pdf: (input) => toPdf(input, "export"),
  };
}

/**
 * The converter configured by the environment: an HTTP converter when KONTOR_CONVERTER_URL is set
 * (Gotenberg-compatible), otherwise local LibreOffice.
 */
export function converterFromEnv(env: Record<string, string | undefined> = process.env): PreviewConverter {
  const url = env.KONTOR_CONVERTER_URL;
  return url ? httpConverter({ url }) : libreOfficeConverter();
}

/** Convert a file to PDF with a converter; checks that a PDF came back. */
export async function exportPdf(converter: PreviewConverter | null | undefined, input: PreviewInput): Promise<{ pdf: Uint8Array; pageCount: number }> {
  if (!converter?.pdf) throw new KontorError("export_unavailable", "no PDF converter is configured", "Use LibreOffice (default) or an HTTP converter such as Gotenberg.");
  const pdf = await converter.pdf(input);
  if (!isPdf(pdf)) throw new KontorError("export_failed", "the converter did not return a PDF");
  return { pdf, pageCount: pdfPageCount(pdf) };
}

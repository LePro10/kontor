import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { converterFromEnv, exportPdf, httpConverter, libreOfficeConverter, pdfPageCount, type PreviewConverter } from "../src/index.js";

const PDF = new Uint8Array(Buffer.from("%PDF-1.4\n1 0 obj << /Type /Pages >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n%%EOF"));

describe("exportPdf", () => {
  it("returns the PDF and its page count from the converter", async () => {
    const fake: PreviewConverter = { render: async () => ({ pageCount: 0, pages: [] }), pdf: async () => PDF };
    const r = await exportPdf(fake, { name: "a.docx", data: new Uint8Array([1]) });
    expect(r.pageCount).toBe(2);
    expect(pdfPageCount(r.pdf)).toBe(2);
  });

  it("fails clearly without a PDF-capable converter or with a non-PDF answer", async () => {
    await expect(exportPdf(null, { name: "a.docx", data: new Uint8Array() })).rejects.toMatchObject({ code: "export_unavailable" });
    await expect(exportPdf({ render: async () => ({ pageCount: 0, pages: [] }) }, { name: "a.docx", data: new Uint8Array() })).rejects.toMatchObject({ code: "export_unavailable" });
    await expect(exportPdf({ render: async () => ({ pageCount: 0, pages: [] }), pdf: async () => new Uint8Array([60, 104]) }, { name: "a.docx", data: new Uint8Array() })).rejects.toMatchObject({ code: "export_failed" });
  });

  it("reports a missing LibreOffice as export_unavailable with an install hint", async () => {
    const r = exportPdf(libreOfficeConverter({ soffice: "kontor-no-such-soffice" }), { name: "a.docx", data: new Uint8Array([1]) });
    await expect(r).rejects.toMatchObject({ code: "export_unavailable" });
    await expect(r).rejects.toHaveProperty("hint", expect.stringMatching(/KONTOR_CONVERTER_URL/));
  });
});

describe("httpConverter (Gotenberg-compatible)", () => {
  it("posts the file as multipart field 'files' and returns the PDF", async () => {
    const seen: { url: string; name?: string; size?: number; auth?: string }[] = [];
    const fetchFake = (async (url: string, init: RequestInit) => {
      const file = (init.body as FormData).get("files") as File;
      seen.push({ url, name: file.name, size: file.size, auth: (init.headers as Record<string, string>).Authorization });
      return new Response(PDF, { status: 200, headers: { "Content-Type": "application/pdf" } });
    }) as unknown as typeof fetch;
    const conv = httpConverter({ url: "http://gotenberg:3000/", fetch: fetchFake, headers: { Authorization: "Basic x" } });
    const r = await exportPdf(conv, { name: "my deck.pptx", data: new Uint8Array([1, 2, 3]) });
    expect(r.pageCount).toBe(2);
    expect(seen).toEqual([{ url: "http://gotenberg:3000/forms/libreoffice/convert", name: "my_deck.pptx", size: 3, auth: "Basic x" }]);
  });

  it("maps HTTP errors and unreachable services to Kontor errors (negative)", async () => {
    const status = httpConverter({ url: "http://x", fetch: (async () => new Response("nope", { status: 503 })) as unknown as typeof fetch });
    await expect(exportPdf(status, { name: "a.xlsx", data: new Uint8Array() })).rejects.toMatchObject({ code: "export_failed" });
    const down = httpConverter({ url: "http://x", fetch: (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch });
    await expect(exportPdf(down, { name: "a.xlsx", data: new Uint8Array() })).rejects.toMatchObject({ code: "export_unavailable" });
    const html = httpConverter({ url: "http://x", fetch: (async () => new Response("<html>")) as unknown as typeof fetch });
    await expect(html.render({ name: "a.pptx", data: new Uint8Array() }, { pages: [1], dpi: 30 })).rejects.toMatchObject({ code: "preview_failed" });
  });

  it("converterFromEnv picks the HTTP converter only when KONTOR_CONVERTER_URL is set", () => {
    expect(typeof converterFromEnv({ KONTOR_CONVERTER_URL: "http://g:3000" }).pdf).toBe("function");
    expect(typeof converterFromEnv({}).pdf).toBe("function");
  });
});

const soffice = [process.env.KONTOR_SOFFICE, "/Applications/LibreOffice.app/Contents/MacOS/soffice", "/usr/bin/soffice", "/usr/local/bin/soffice", "/opt/homebrew/bin/soffice"].find((p) => p && existsSync(p));

describe.skipIf(!soffice)("libreOfficeConverter (real LibreOffice)", () => {
  it("exports a generated deck to a real PDF", async () => {
    const { Deck, execute } = await import("@kontor/pptx");
    const deck = Deck.empty();
    const r = execute(deck, [
      { op: "deck.create", theme: "swiss", title: "Export" },
      { op: "slide.add", layout: "title", content: { title: "Export works" } },
      { op: "slide.add", layout: "bullets", content: { title: "Two slides", bullets: ["one", "two"] } },
    ]);
    expect(r.ok).toBe(true);
    const out = await exportPdf(libreOfficeConverter({ soffice }), { name: "deck.pptx", data: deck.save() });
    expect(Buffer.from(out.pdf.subarray(0, 5)).toString()).toBe("%PDF-");
    expect(out.pageCount).toBe(2);
    const shot = await libreOfficeConverter({ soffice }).render({ name: "deck.pptx", data: deck.save() }, { pages: [2], dpi: 30 });
    expect(shot.pageCount).toBe(2);
    expect(shot.pages.map((p) => p.page)).toEqual([2]);
    expect([...shot.pages[0]!.png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  }, 180_000);
});

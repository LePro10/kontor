import { describe, expect, it, beforeEach } from "vitest";
import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GoogleClient } from "@kontor/google";
import { createKontorMcpServer } from "../src/server.js";
import { callTool, createKontorTools, libreOfficeConverter, type KontorToolsOptions, type PreviewConverter } from "../src/tools.js";
import { png } from "../../pptx/test/helpers.js";
import { MockFetch } from "../../google/test/mock.js";

type Content = { type: string; text?: string; data?: string; mimeType?: string };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kontor-mcp-"));
});

async function connect(extra: Partial<KontorToolsOptions> = {}) {
  const server = createKontorMcpServer({ root, images: { offline: true }, google: false, converter: null, ...extra });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Content[]; isError?: boolean };
    const text = r.content.find((c) => c.type === "text")?.text ?? "{}";
    let data: Record<string, any> = {};
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { data, isError: r.isError === true, content: r.content };
  };
  return { client, call };
}

const OUTLINE = {
  message: "We should roll out the new onboarding to all customers in Q1",
  sections: [
    { claim: "The pilot cut churn", slides: [{ claim: "Churn fell from 3.0% to 2.1% in the pilot group" }, { claim: "Support tickets per account halved" }] },
    { claim: "The rollout is cheap", slides: [{ claim: "Rollout costs 40,000 EUR, recovered in two months" }] },
  ],
};

describe("tool list and instructions", () => {
  it("exposes a small tool surface with workflow instructions", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["kontor_create", "kontor_apply", "kontor_inspect", "kontor_lint", "kontor_preview", "kontor_export", "kontor_describe"]);
    // The whole tool list must stay small: catalogs come from kontor_describe on demand.
    expect(JSON.stringify(tools).length).toBeLessThan(8000);
    for (const t of tools) expect(t.description!.length).toBeLessThan(450);
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toMatch(/outline/);
    expect(instructions).toMatch(/kontor_lint/);
    expect(instructions.split("\n").length).toBeLessThanOrEqual(12);
  });

  it("adds the Google tools only when a client is configured", async () => {
    const mock = new MockFetch();
    const g = new GoogleClient({ getAccessToken: async () => "token", fetch: mock.fetch });
    const { client } = await connect({ google: g });
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("kontor_google_convert");
    expect(names).toContain("kontor_google_export");
    expect(names).toContain("kontor_google_apply");
    expect(createKontorTools({ root, google: false, env: {} }).some((t) => t.name.startsWith("kontor_google"))).toBe(false);
    // Without credentials in env there are no Google tools either.
    expect(createKontorTools({ root, env: {} }).some((t) => t.name.startsWith("kontor_google"))).toBe(false);
  });
});

describe("decks: outline, fill, inspect, lint", () => {
  it("creates a ghost deck, reads the titles, fills a slide and lints", async () => {
    const { call } = await connect();
    const ok = await call("kontor_create", { file: "decks/q1.pptx", theme: "swiss", mode: "read", outline: OUTLINE });
    expect(ok.isError).toBe(false);
    expect(ok.data.written).toBe(true);
    expect(ok.data.lint.findings.some((f: { rule: string }) => f.rule === "ghost-unresolved")).toBe(true);

    const outline = await call("kontor_inspect", { file: "decks/q1.pptx", outline: true });
    const titles = outline.data.titles.map((t: { title: string }) => t.title);
    expect(titles).toContain("Churn fell from 3.0% to 2.1% in the pilot group");
    const target = outline.data.titles.find((t: { title: string }) => t.title.startsWith("Churn fell"));

    const filled = await call("kontor_apply", {
      file: "decks/q1.pptx",
      ops: [{ op: "slide.add", replace: target.key, layout: "bullets", content: { title: target.title, bullets: ["Pilot: 1,200 accounts, Sep-Nov 2026", "Control group unchanged at 3.0%"] } }],
    });
    expect(filled.isError).toBe(false);
    expect(filled.data.results[0].op).toBe("slide.add");
    expect(typeof filled.data.lint.errors).toBe("number");

    const page = await call("kontor_inspect", { file: "decks/q1.pptx", pageSize: 2 });
    expect(page.data.slides).toHaveLength(2);
    expect(page.data.paging).toMatchObject({ page: 1, pageSize: 2, nextPage: 2 });
    expect(JSON.stringify(page.data)).toMatch(/kt:/);
    const past = await call("kontor_inspect", { file: "decks/q1.pptx", page: 99 });
    expect(past.data.slides).toEqual([]);
    expect(past.data.paging.nextPage).toBeUndefined();

    const lint = await call("kontor_lint", { file: "decks/q1.pptx", target: "google" });
    expect(lint.data).toHaveProperty("errors");
    expect(Array.isArray(lint.data.findings)).toBe(true);
  });

  it("refuses to overwrite unless asked and validates per-type options", async () => {
    const { call } = await connect();
    expect((await call("kontor_create", { file: "a.pptx" })).isError).toBe(false);
    const again = await call("kontor_create", { file: "a.pptx" });
    expect(again.isError).toBe(true);
    expect(again.data.error.code).toBe("file_exists");
    expect((await call("kontor_create", { file: "a.pptx", overwrite: true })).isError).toBe(false);
    expect((await call("kontor_create", { file: "b.docx", outline: OUTLINE })).data.error.code).toBe("invalid_args");
    expect((await call("kontor_create", { file: "b.txt" })).data.error.code).toBe("unsupported_file_type");
  });

  it("a failed batch writes nothing and returns the error with a hint", async () => {
    const { call } = await connect();
    await call("kontor_create", { file: "a.pptx", theme: "swiss" });
    const before = readFileSync(join(root, "a.pptx"));
    const r = await call("kontor_apply", { file: "a.pptx", ops: [{ op: "slide.add" }, { op: "shape.setText", id: "kt:nope", text: "x" }] });
    expect(r.isError).toBe(true);
    expect(r.data.ok).toBe(false);
    expect(r.data.written).toBe(false);
    expect(r.data.error.index).toBe(1);
    expect(readFileSync(join(root, "a.pptx")).equals(before)).toBe(true);
  });

  it("caps lint findings and reports how many were cut", async () => {
    const tools = createKontorTools({ root, images: { offline: true }, google: false, converter: null, maxFindings: 1 });
    await callTool(tools, "kontor_create", { file: "g.pptx", outline: OUTLINE });
    const r = await callTool(tools, "kontor_lint", { file: "g.pptx" });
    expect(r.status).toBe("ok");
    const data = (r as { data: Record<string, any> }).data;
    expect(data.findings).toHaveLength(1);
    expect(data.truncated).toBeGreaterThan(0);
    expect(data.errors).toBeGreaterThanOrEqual(1);
  });
});

describe("documents and workbooks", () => {
  it("creates a document from a template and inspects it with paging", async () => {
    const { call } = await connect();
    const r = await call("kontor_create", { file: "memo.docx", template: "memo", theme: "terra" });
    expect(r.isError).toBe(false);
    const i = await call("kontor_inspect", { file: "memo.docx", pageSize: 2 });
    expect(i.data.blocks.length).toBeLessThanOrEqual(2);
    expect(i.data.paging.total).toBeGreaterThan(0);
    expect(JSON.stringify(i.data.blocks)).toMatch(/kt:/);
    const outline = await call("kontor_inspect", { file: "memo.docx", outline: true });
    expect(outline.isError).toBe(false);
  });

  it("creates a workbook from an archetype", async () => {
    const { call } = await connect();
    const r = await call("kontor_create", { file: "budget.xlsx", template: "budget" });
    expect(r.isError).toBe(false);
    const i = await call("kontor_inspect", { file: "budget.xlsx" });
    expect(i.data.text).toMatch(/Budget/);
    const lint = await call("kontor_lint", { file: "budget.xlsx" });
    expect(lint.data.errors).toBe(0);
  });
});

describe("workspace protection", () => {
  it("rejects files outside the root: .., absolute paths and symlinks", async () => {
    const { call } = await connect();
    const outside = mkdtempSync(join(tmpdir(), "kontor-outside-"));
    for (const file of ["../x.pptx", join(outside, "x.pptx"), "/etc/x.pptx", "a/../../x.pptx"]) {
      const r = await call("kontor_create", { file });
      expect(r.isError, file).toBe(true);
      expect(r.data.error.code).toBe("path_outside_workspace");
    }
    symlinkSync(outside, join(root, "link"));
    const r = await call("kontor_create", { file: "link/x.pptx" });
    expect(r.data.error.code).toBe("path_outside_workspace");
    expect(existsSync(join(outside, "x.pptx"))).toBe(false);
    // out paths go through the same resolver
    await call("kontor_create", { file: "a.pptx" });
    const o = await call("kontor_apply", { file: "a.pptx", out: "../b.pptx", ops: [{ op: "slide.add" }] });
    expect(o.data.error.code).toBe("path_outside_workspace");
  });

  it("rejects picture paths in operations that leave the root; data: URIs pass", async () => {
    const outside = mkdtempSync(join(tmpdir(), "kontor-outside-"));
    const pic = join(outside, "secret.png");
    writeFileSync(pic, Buffer.from(png(4, 4).split(",")[1]!, "base64"));
    const rel = relative(root, pic);
    const { call } = await connect();
    await call("kontor_create", { file: "d.pptx" });
    await call("kontor_create", { file: "d.docx" });
    const before = readFileSync(join(root, "d.pptx"));
    const attempts: [string, Record<string, unknown>[]][] = [
      ["d.pptx", [{ op: "slide.add" }, { op: "shape.addImage", src: pic, x: 0, y: 0, w: 100, h: 100 }]],
      ["d.pptx", [{ op: "slide.add" }, { op: "shape.addImage", src: "../../secret.png", x: 0, y: 0, w: 100, h: 100 }]],
      ["d.pptx", [{ op: "slide.add" }, { op: "slide.setBackground", slide: 1, background: { image: pic } }]],
      ["d.pptx", [{ op: "slide.add", layout: "image-left", content: { title: "A picture", image: { src: pic } } }]],
      ["d.pptx", [{ op: "slide.add", layout: "image-row", content: { title: "Pictures", images: [{ image: pic }, { image: pic }, { image: pic }] } }]],
      ["d.docx", [{ op: "image.add", src: pic, alt: "x" }]],
      // strings the loaders read as paths although they look like URLs or data URIs
      ["d.pptx", [{ op: "slide.add" }, { op: "shape.addImage", src: `https://x/../../${rel}`, x: 0, y: 0, w: 100, h: 100 }]],
      ["d.pptx", [{ op: "slide.add" }, { op: "shape.addImage", src: `data:x/../../${rel}`, x: 0, y: 0, w: 100, h: 100 }]],
      ["d.docx", [{ op: "image.add", src: `DATA:,/../../${rel}`, alt: "x" }]],
      // a picture path under an unexpected key (e.g. template content)
      ["d.docx", [{ op: "doc.create", template: "report", content: { cover: { src: pic } } }]],
      ["d.pptx", [{ op: "slide.add", notes: "x", content: { logo: pic } }]],
    ];
    for (const [file, ops] of attempts) {
      const r = await call("kontor_apply", { file, ops });
      expect(r.isError, JSON.stringify(ops)).toBe(true);
      expect(r.data.error.code).toBe("path_outside_workspace");
    }
    expect(readFileSync(join(root, "d.pptx")).equals(before)).toBe(true);
    const ok = await call("kontor_apply", { file: "d.pptx", ops: [{ op: "slide.add" }, { op: "shape.addImage", id: "pic", src: png(8, 8), x: 0, y: 0, w: 100, h: 100 }] });
    expect(ok.isError).toBe(false);
    // A picture inside the workspace is fine.
    writeFileSync(join(root, "in.png"), Buffer.from(png(4, 4).split(",")[1]!, "base64"));
    const inside = await call("kontor_apply", { file: "d.docx", ops: [{ op: "image.add", src: "in.png", alt: "A square" }] });
    expect(inside.isError).toBe(false);
  });
});

describe("describe", () => {
  it("lists names first and full schemas only on request", async () => {
    const { call } = await connect();
    const ops = await call("kontor_describe", { topic: "ops" });
    expect(ops.data.items.some((o: { op: string }) => o.op === "shape.setText")).toBe(true);
    expect(ops.data.items[0]).not.toHaveProperty("args");
    expect(JSON.stringify(ops.data).length).toBeLessThan(8000);
    const one = await call("kontor_describe", { topic: "ops", names: ["shape.setText"] });
    expect(one.data.items[0].args.properties).toHaveProperty("id");
    const bad = await call("kontor_describe", { topic: "ops", names: ["shape.nope"] });
    expect(bad.data.error.code).toBe("unknown_name");
    for (const [topic, type] of [["layouts", "pptx"], ["templates", "docx"], ["templates", "xlsx"], ["themes", "pptx"], ["rules", "pptx"], ["rules", "xlsx"], ["ops", "slides"], ["ops", "docx"]] as const) {
      const r = await call("kontor_describe", { topic, type });
      expect(r.isError, `${topic}/${type}`).toBe(false);
      expect(r.data.items.length).toBeGreaterThan(0);
    }
    expect((await call("kontor_describe", { topic: "layouts", type: "docx" })).data.error.code).toBe("invalid_args");
  });

  it("lists the story templates for pptx only", async () => {
    const { call } = await connect();
    const r = await call("kontor_describe", { topic: "storylines", type: "pptx" });
    expect(r.isError).toBe(false);
    const names = JSON.stringify(r.data.items);
    for (const n of ["pitch", "decision", "status-report", "lesson", "research-findings", "product-launch", "project-review", "story"]) {
      expect(names, n).toContain(n);
    }
    expect((await call("kontor_describe", { topic: "storylines", type: "docx" })).data.error.code).toBe("invalid_args");
  });
});

describe("preview", () => {
  it("returns PNG images from an injected converter", async () => {
    const seen: unknown[] = [];
    const fake: PreviewConverter = {
      async render(input, o) {
        seen.push({ name: input.name, ...o });
        return { pageCount: 3, pages: o.pages.map((page) => ({ page, png: new Uint8Array(Buffer.from(png(2, 2).split(",")[1]!, "base64")) })) };
      },
    };
    const { call } = await connect({ converter: fake });
    await call("kontor_create", { file: "p.pptx", outline: OUTLINE });
    const r = await call("kontor_preview", { file: "p.pptx", pages: [1, 2] });
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({ pageCount: 3, rendered: [1, 2] });
    expect(r.content.filter((c) => c.type === "image" && c.mimeType === "image/png")).toHaveLength(2);
    expect(seen[0]).toMatchObject({ name: "p.pptx", pages: [1, 2], dpi: 50 });
    expect((await call("kontor_preview", { file: "p.pptx", pages: [1, 2, 3, 4, 5] })).isError).toBe(true);
  });

  it("gives a clear error without a converter or without LibreOffice", async () => {
    const { call } = await connect();
    await call("kontor_create", { file: "p.pptx" });
    const none = await call("kontor_preview", { file: "p.pptx" });
    expect(none.data.error.code).toBe("preview_unavailable");
    const missing = await connect({ converter: libreOfficeConverter({ soffice: "kontor-no-such-soffice" }) });
    const r = await missing.call("kontor_preview", { file: "p.pptx" });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe("preview_unavailable");
    expect(r.data.error.hint).toMatch(/LibreOffice/);
  });
});

describe("export", () => {
  it("writes a PDF into the workspace through the converter", async () => {
    const pdf = new Uint8Array(Buffer.from("%PDF-1.4\n<< /Type /Page >>\n%%EOF"));
    const fake: PreviewConverter = { render: async () => ({ pageCount: 0, pages: [] }), pdf: async (input) => (input.name === "r.docx" ? pdf : new Uint8Array()) };
    const { call } = await connect({ converter: fake });
    await call("kontor_create", { file: "r.docx" });
    const r = await call("kontor_export", { file: "r.docx" });
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({ out: "r.pdf", pageCount: 1 });
    expect(readFileSync(join(root, "r.pdf"))).toEqual(Buffer.from(pdf));
    const sub = await call("kontor_export", { file: "r.docx", out: "pdf/report.pdf" });
    expect(sub.data.out).toBe(join("pdf", "report.pdf"));
    expect(existsSync(join(root, "pdf/report.pdf"))).toBe(true);
  });

  it("refuses paths outside the workspace, non-PDF outputs and a missing converter (negative)", async () => {
    const fake: PreviewConverter = { render: async () => ({ pageCount: 0, pages: [] }), pdf: async () => new Uint8Array(Buffer.from("%PDF-1.4")) };
    const { call } = await connect({ converter: fake });
    await call("kontor_create", { file: "r.docx" });
    expect((await call("kontor_export", { file: "r.docx", out: "../r.pdf" })).data.error.code).toBe("path_outside_workspace");
    expect((await call("kontor_export", { file: "r.docx", out: "r.txt" })).data.error.code).toBe("invalid_out");
    expect(existsSync(join(root, "r.txt"))).toBe(false);
    const none = await connect();
    await none.call("kontor_create", { file: "r.docx" });
    expect((await none.call("kontor_export", { file: "r.docx" })).data.error.code).toBe("export_unavailable");
  });
});

describe("google tools (mocked fetch)", () => {
  it("exports into the workspace only", async () => {
    const mock = new MockFetch().on("GET", /files\/f1\/export/, () => new Response(new Uint8Array([37, 80, 68, 70])));
    const g = new GoogleClient({ getAccessToken: async () => "token", fetch: mock.fetch });
    const { call } = await connect({ google: g });
    const r = await call("kontor_google_export", { fileId: "f1", format: "pdf", file: "out.pdf" });
    expect(r.isError).toBe(false);
    expect([...readFileSync(join(root, "out.pdf"))]).toEqual([37, 80, 68, 70]);
    const bad = await call("kontor_google_export", { fileId: "f1", format: "pdf", file: "../out.pdf" });
    expect(bad.data.error.code).toBe("path_outside_workspace");
    const wrong = await call("kontor_google_export", { fileId: "f1", format: "pdf", file: "out.docx" });
    expect(wrong.data.error.code).toBe("invalid_out");
  });

  it("converts with kt: id mapping and returns the link", async () => {
    const mock = new MockFetch()
      .on("POST", /upload\/drive\/v3\/files/, () => ({ id: "s1", name: "x", mimeType: "application/vnd.google-apps.presentation", webViewLink: "https://docs.google.com/presentation/d/s1/edit" }))
      .on("GET", /presentations\/s1/, () => ({ presentationId: "s1", pageSize: { width: { magnitude: 9144000, unit: "EMU" }, height: { magnitude: 5143500, unit: "EMU" } }, slides: [] }))
      .on("POST", /presentations\/s1:batchUpdate/, () => ({ replies: [] }))
      .on("GET", /drive\/v3\/files\/s1/, () => ({ id: "s1", appProperties: {} }))
      .on("PATCH", /files\/s1/, () => ({ id: "s1" }));
    const g = new GoogleClient({ getAccessToken: async () => "token", fetch: mock.fetch });
    const { call } = await connect({ google: g });
    await call("kontor_create", { file: "c.pptx", outline: OUTLINE });
    const r = await call("kontor_google_convert", { file: "c.pptx" });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    expect(r.data).toMatchObject({ fileId: "s1", kind: "slides", link: "https://docs.google.com/presentation/d/s1/edit" });
    expect(r.data.ids).toHaveProperty("unmatched");
  });

  it("apply with no ops returns the inspect view of the Google file", async () => {
    const mock = new MockFetch()
      .on("GET", /presentations\/s1/, () => ({ presentationId: "s1", pageSize: { width: { magnitude: 9144000, unit: "EMU" }, height: { magnitude: 5143500, unit: "EMU" } }, slides: [] }))
      .on("GET", /drive\/v3\/files\/s1/, () => ({ id: "s1", appProperties: {} }));
    const g = new GoogleClient({ getAccessToken: async () => "token", fetch: mock.fetch });
    const { call } = await connect({ google: g });
    const r = await call("kontor_google_apply", { fileId: "s1", kind: "slides", ops: [] });
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    expect(r.data.inspect).toBeTruthy();
    expect(mock.batches()).toHaveLength(0);
  });
});

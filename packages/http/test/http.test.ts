import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createKontorTools } from "@kontor/mcp/tools";
import { createKontorHttpServer } from "../src/index.js";

const TOKEN = "test-token-0123456789abcdef";
let root: string;
let server: Server;
let base: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "kontor-http-"));
  server = createKontorHttpServer({ root, token: TOKEN, images: { offline: true }, google: false, converter: null, maxBodyBytes: 64 * 1024 });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((ok) => server.close(() => ok())));

const post = (name: string, body: unknown, token = TOKEN) =>
  fetch(`${base}/tools/${name}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("http adapter", () => {
  it("refuses to start without a proper token", () => {
    expect(() => createKontorHttpServer({ root, token: "" })).toThrow(/token/);
    expect(() => createKontorHttpServer({ root, token: "short" })).toThrow(/16/);
  });

  it("needs the bearer token everywhere except /health", async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/tools`)).status).toBe(401);
    expect((await fetch(`${base}/tools`, { headers: { Authorization: "Bearer wrong-token-0123456789" } })).status).toBe(401);
    expect((await post("kontor_create", { file: "a.pptx" }, "nope")).status).toBe(401);
    expect(existsSync(join(root, "a.pptx"))).toBe(false);
  });

  it("lists the same tools as the MCP surface, with JSON Schemas", async () => {
    const r = await fetch(`${base}/tools`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    const body = (await r.json()) as { instructions: string; tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] };
    const names = createKontorTools({ root, google: false, env: {} }).map((t) => t.name);
    expect(body.tools.map((t) => t.name)).toEqual(names);
    expect(body.tools.find((t) => t.name === "kontor_apply")!.inputSchema.properties).toHaveProperty("ops");
    expect(body.instructions).toMatch(/kontor_lint/);
  });

  it("exports a PDF over HTTP through the injected converter", async () => {
    const pdf = new Uint8Array(Buffer.from("%PDF-1.4\n<< /Type /Page >>\n%%EOF"));
    const srv = createKontorHttpServer({ root, token: TOKEN, images: { offline: true }, google: false, converter: { render: async () => ({ pageCount: 0, pages: [] }), pdf: async () => pdf } });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/tools/`;
    const call = (name: string, body: unknown) => fetch(url + name, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) });
    try {
      expect((await call("kontor_create", { file: "r.docx" })).status).toBe(200);
      const r = await call("kontor_export", { file: "r.docx", out: "out/r.pdf" });
      expect(r.status).toBe(200);
      expect(((await r.json()) as { result: { pageCount: number } }).result.pageCount).toBe(1);
      expect(existsSync(join(root, "out/r.pdf"))).toBe(true);
      // The default test server has no converter: a clear 422, nothing written.
      const none = await post("kontor_export", { file: "r.docx", out: "none.pdf" });
      expect(none.status).toBe(422);
      expect(existsSync(join(root, "none.pdf"))).toBe(false);
    } finally {
      await new Promise<void>((ok) => srv.close(() => ok()));
    }
  });

  it("runs tools and maps outcomes to status codes", async () => {
    const created = await post("kontor_create", { file: "a.pptx", theme: "swiss" });
    expect(created.status).toBe(200);
    expect(((await created.json()) as { ok: boolean }).ok).toBe(true);

    const applied = await post("kontor_apply", { file: "a.pptx", ops: [{ op: "slide.add", layout: "title", content: { title: "Revenue grew 12% in 2026" } }] });
    expect(applied.status).toBe(200);
    const failed = await post("kontor_apply", { file: "a.pptx", ops: [{ op: "shape.setText", id: "kt:nope", text: "x" }] });
    expect(failed.status).toBe(422);
    expect(((await failed.json()) as { result: { error: { code: string } } }).result.error.code).toBeTruthy();

    expect((await post("kontor_inspect", {})).status).toBe(400);
    expect((await post("kontor_nope", {})).status).toBe(404);
    expect((await post("kontor_inspect", "{not json")).status).toBe(400);
    const outside = await post("kontor_inspect", { file: "../x.pptx" });
    expect(outside.status).toBe(422);
    expect(((await outside.json()) as { error: { code: string } }).error.code).toBe("path_outside_workspace");
    expect((await fetch(`${base}/tools/kontor_inspect`, { headers: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(405);
  });

  it("limits the body size", async () => {
    const r = await post("kontor_apply", { file: "a.pptx", ops: [{ op: "slide.add", pad: "x".repeat(100 * 1024) }] });
    expect(r.status).toBe(413);
  });
});

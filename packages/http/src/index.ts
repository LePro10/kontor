/**
 * Kontor tools as JSON over HTTP (node:http, no framework) for hosts that do not speak MCP,
 * e.g. a web app calling Kontor as a service. Same tools, schemas and results as the MCP server.
 *
 *   GET  /health                 -> { ok: true }                         (no token)
 *   GET  /tools                  -> { instructions, tools: [{ name, title, description, inputSchema }] }
 *   POST /tools/<name>  {args}   -> 200 { ok: true, result, images? } | 422 { ok: false, result | error }
 *                                   400 invalid arguments, 404 unknown tool, 500 internal error
 * Every route except /health needs `Authorization: Bearer <token>`.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { KontorError } from "@kontor/core";
import { callTool, createKontorTools, KONTOR_INSTRUCTIONS, toolJsonSchema, type KontorToolsOptions } from "@kontor/mcp/tools";

export interface KontorHttpOptions extends KontorToolsOptions {
  /** Shared secret for `Authorization: Bearer <token>` (at least 16 characters). */
  token: string;
  /** Largest accepted request body in bytes (default 25 MB; data: URIs of pictures make bodies big). */
  maxBodyBytes?: number;
}

const digest = (s: string) => createHash("sha256").update(s).digest();

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text), "Cache-Control": "no-store" });
  res.end(text);
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((ok, fail) => {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > limit) return fail(new HttpError(413, "body_too_large", `request body over ${limit} bytes`));
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (tooLarge) return; // keep draining so the 413 response can still be sent
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        fail(new HttpError(413, "body_too_large", `request body over ${limit} bytes`));
      } else chunks.push(c);
    });
    req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
    req.on("error", fail);
  });
}

/** Create the HTTP server (not listening yet). Throws without a usable token. */
export function createKontorHttpServer(options: KontorHttpOptions): Server {
  if (!options.token || options.token.length < 16) {
    throw new KontorError("http_no_token", "the HTTP server needs a token of at least 16 characters", "Set KONTOR_HTTP_TOKEN, e.g. to the output of `openssl rand -hex 24`.");
  }
  const expected = digest(options.token);
  const limit = options.maxBodyBytes ?? 25 * 1024 * 1024;
  const tools = createKontorTools(options);
  const listing = { instructions: KONTOR_INSTRUCTIONS, tools: tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: toolJsonSchema(t) })) };

  const authorized = (req: IncomingMessage): boolean => {
    const h = req.headers.authorization ?? "";
    const m = /^Bearer\s+(.+)$/i.exec(h);
    return !!m && timingSafeEqual(digest(m[1]!.trim()), expected);
  };

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/health") return send(res, 200, { ok: true });
      if (!authorized(req)) return send(res, 401, { ok: false, error: { code: "unauthorized", message: "missing or wrong bearer token" } });
      if (url.pathname === "/tools") {
        if (req.method !== "GET") throw new HttpError(405, "method_not_allowed", "use GET /tools");
        return send(res, 200, listing);
      }
      const m = /^\/tools\/([\w-]+)$/.exec(url.pathname);
      if (!m) throw new HttpError(404, "not_found", "routes: GET /tools, POST /tools/<name>");
      if (req.method !== "POST") throw new HttpError(405, "method_not_allowed", `use POST /tools/${m[1]}`);
      const raw = await readBody(req, limit);
      let args: unknown = {};
      if (raw.trim()) {
        try {
          args = JSON.parse(raw);
        } catch (e) {
          throw new HttpError(400, "invalid_json", `body is not valid JSON: ${(e as Error).message}`);
        }
      }
      const out = await callTool(tools, m[1]!, args);
      switch (out.status) {
        case "ok":
          return send(res, 200, { ok: true, result: out.data, ...(out.images?.length ? { images: out.images } : {}) });
        case "failed":
          return send(res, 422, { ok: false, result: out.data });
        case "invalid":
          return send(res, 400, { ok: false, error: out.error });
        case "not_found":
          return send(res, 404, { ok: false, error: out.error });
        default:
          return send(res, out.error.code === "internal_error" ? 500 : 422, { ok: false, error: out.error });
      }
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { ok: false, error: { code: e.code, message: e.message } });
      return send(res, 500, { ok: false, error: { code: "internal_error", message: (e as Error)?.message ?? String(e) } });
    }
  });
}

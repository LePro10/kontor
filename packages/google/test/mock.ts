/** Offline fetch mock: routes by method + URL pattern (last registered wins), records every request with secrets redacted. */
import { GoogleClient } from "../src/http.js";

export interface Recorded {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
}

type Handler = (req: Recorded) => unknown | Response | Promise<unknown | Response>;

const SECRET_FIELDS = ["assertion", "refresh_token", "client_secret", "code", "code_verifier", "access_token"];

function redactForm(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(text)) out[k] = SECRET_FIELDS.includes(k) ? "<redacted>" : v;
  return out;
}

export class MockFetch {
  calls: Recorded[] = [];
  /** Unredacted form bodies (only for assertions that need the real value). */
  rawForms: Record<string, string>[] = [];
  private routes: { method: string; pattern: RegExp; handler: Handler }[] = [];

  on(method: string, pattern: RegExp, handler: Handler): this {
    this.routes.push({ method, pattern, handler });
    return this;
  }

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? "GET";
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init.headers as Record<string, string>) ?? {})) headers[k] = k.toLowerCase() === "authorization" ? "<redacted>" : v;
    let body: unknown;
    const raw = init.body;
    if (typeof raw === "string") {
      const type = Object.entries(headers).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
      if (type.includes("json")) body = JSON.parse(raw);
      else if (type.includes("x-www-form-urlencoded")) {
        body = redactForm(raw);
        this.rawForms.push(Object.fromEntries(new URLSearchParams(raw)));
      } else body = raw;
    } else if (raw instanceof Uint8Array) body = { bytes: raw.byteLength, text: Buffer.from(raw).toString("latin1") };
    const req: Recorded = { method, url: input, headers, ...(body !== undefined ? { body } : {}) };
    this.calls.push(req);
    const route = [...this.routes].reverse().find((r) => r.method === method && r.pattern.test(input));
    if (!route) return new Response(JSON.stringify({ error: { message: `no mock for ${method} ${input}` } }), { status: 404 });
    const result = await route.handler(req);
    if (result instanceof Response) return result;
    return new Response(result === undefined ? "" : JSON.stringify(result), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  /** Bodies of all batchUpdate calls. */
  batches(): unknown[] {
    return this.calls.filter((c) => c.url.includes(":batchUpdate")).map((c) => c.body);
  }
}

export function mockClient(mock: MockFetch): GoogleClient {
  return new GoogleClient({ getAccessToken: async () => "test-token", fetch: mock.fetch });
}

import { KontorError } from "@kontor/core";

/** Options shared by all network providers. */
export interface ProviderOptions {
  fetch?: typeof fetch;
  /** Defaults to a generic client string; never put user or project details here. */
  userAgent?: string;
  /** Per request, default 15000. */
  timeoutMs?: number;
  /** Largest response body accepted, default 25 MB. */
  maxBytes?: number;
}

/** Neutral by default; set `userAgent` (and for Unsplash `appName`) to the name of your application before going public. */
export const DEFAULT_USER_AGENT = "image-search-client/0.1";

/**
 * Thin fetch wrapper with timeout and size limit. Errors name the provider and the HTTP status only:
 * never the URL (it may carry a key in the query string) and never headers.
 */
export class Http {
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;

  constructor(
    readonly provider: string,
    options: ProviderOptions = {},
  ) {
    this.fetchFn = options.fetch ?? ((...args) => fetch(...args));
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.maxBytes = options.maxBytes ?? 25 * 1024 * 1024;
  }

  /** GET and return the body bytes; null for HTTP 404 when `allow404` is set. */
  async getBytes(
    url: string,
    init: { headers?: Record<string, string>; signal?: AbortSignal | undefined; allow404?: boolean } = {},
  ): Promise<Uint8Array | null> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await this.fetchFn(url, { headers: { "User-Agent": this.userAgent, ...init.headers }, signal });
    } catch {
      throw new KontorError(
        "provider_network_error",
        `${this.provider}: request failed (${timeout.aborted ? "timeout" : init.signal?.aborted ? "aborted" : "network error"})`,
      );
    }
    if (res.status === 404 && init.allow404) return null;
    if (!res.ok) {
      throw new KontorError("provider_http_error", `${this.provider}: HTTP ${res.status}`, hintFor(res.status));
    }
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > this.maxBytes) throw this.tooLarge();
    try {
      return await this.readBody(res);
    } catch (e) {
      if (e instanceof KontorError) throw e;
      throw new KontorError("provider_network_error", `${this.provider}: reading the response failed`);
    }
  }

  async getJson<T>(
    url: string,
    init: { headers?: Record<string, string>; signal?: AbortSignal | undefined; allow404?: boolean } = {},
  ): Promise<T | null> {
    const bytes = await this.getBytes(url, { ...init, headers: { Accept: "application/json", ...init.headers } });
    if (!bytes) return null;
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as T;
    } catch {
      throw new KontorError("provider_bad_response", `${this.provider}: response is not valid JSON`);
    }
  }

  private tooLarge(): KontorError {
    return new KontorError("provider_response_too_large", `${this.provider}: response larger than ${this.maxBytes} bytes`);
  }

  private async readBody(res: Response): Promise<Uint8Array> {
    if (!res.body) return new Uint8Array(await res.arrayBuffer());
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > this.maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw this.tooLarge();
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.byteLength;
    }
    return out;
  }
}

function hintFor(status: number): string | undefined {
  if (status === 401 || status === 403) return "Check the API key for this provider.";
  if (status === 429) return "Rate limit reached; try another provider or wait.";
  return undefined;
}

/** Licence ids are lowercase tokens joined by "-", e.g. "by-nc-sa". */
export function licenseTokens(id: string): string[] {
  return id.toLowerCase().split(/[-\s]+/);
}

/** Never keep NonCommercial or NoDerivatives; keep ShareAlike only on request. */
export function licenseAllowed(id: string, allowShareAlike: boolean | undefined): boolean {
  const t = licenseTokens(id);
  if (t.includes("nc") || t.includes("nd")) return false;
  if (t.includes("sa") && !allowShareAlike) return false;
  return true;
}

export function clampCount(count: number | undefined, factor = 3, max = 50): number {
  return Math.max(1, Math.min(max, Math.round((count ?? 8) * factor)));
}

export function stripHtml(html: string | undefined): string {
  if (!html) return "";
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

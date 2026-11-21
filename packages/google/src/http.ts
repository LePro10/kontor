/**
 * Minimal REST client for the Google APIs: plain `fetch`, injectable auth, agent-readable errors.
 * Tokens never appear in errors or logs.
 */
import { KontorError } from "@kontor/core";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface GoogleClientOptions {
  /** Returns a valid OAuth access token. Called before every request; cache inside (the auth helpers do). */
  getAccessToken(): Promise<string>;
  /** Defaults to globalThis.fetch. Tests inject a mock. */
  fetch?: FetchLike;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | string[] | undefined>;
  /** JSON body (sent as application/json). */
  json?: unknown;
  /** Raw body; takes precedence over json. */
  body?: BodyInit;
  headers?: Record<string, string>;
  /** Return the raw Response instead of parsed JSON. */
  raw?: boolean;
}

export const API = {
  drive: "https://www.googleapis.com/drive/v3",
  driveUpload: "https://www.googleapis.com/upload/drive/v3",
  slides: "https://slides.googleapis.com/v1",
  docs: "https://docs.googleapis.com/v1",
  sheets: "https://sheets.googleapis.com/v4",
} as const;

function withQuery(url: string, query?: RequestOptions["query"]): string {
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (Array.isArray(v)) for (const item of v) params.append(k, item);
    else if (v !== undefined) params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}${url.includes("?") ? "&" : "?"}${qs}` : url;
}

/** Pull Google's error message out of a response body without echoing request details. */
async function errorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const body = JSON.parse(text) as { error?: { message?: string; status?: string } | string; error_description?: string };
      if (typeof body.error === "object" && body.error?.message) return `${body.error.status ? body.error.status + ": " : ""}${body.error.message}`;
      if (typeof body.error === "string") return body.error_description ? `${body.error}: ${body.error_description}` : body.error;
    } catch {
      /* not JSON */
    }
    return text.slice(0, 300) || res.statusText;
  } catch {
    return res.statusText;
  }
}

function hintFor(status: number): string | undefined {
  if (status === 401) return "The access token was rejected. Check the credentials or re-run the OAuth flow.";
  if (status === 403) return "Missing permission or scope. With drive.file, Kontor only sees files it created or that were opened with it.";
  if (status === 404) return "File not found - or not visible with the granted scope (drive.file).";
  if (status === 429) return "Rate limited. Retry later with backoff.";
  return undefined;
}

export class GoogleClient {
  private readonly token: () => Promise<string>;
  private readonly doFetch: FetchLike;

  constructor(options: GoogleClientOptions) {
    this.token = options.getAccessToken;
    const f = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!f) throw new KontorError("no_fetch", "No fetch implementation available", "Use Node >= 20 or pass options.fetch.");
    this.doFetch = f;
  }

  async request<T = unknown>(method: string, url: string, options: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = { ...options.headers, Authorization: `Bearer ${await this.token()}` };
    let body = options.body;
    if (body === undefined && options.json !== undefined) {
      body = JSON.stringify(options.json);
      headers["Content-Type"] = "application/json; charset=UTF-8";
    }
    const res = await this.doFetch(withQuery(url, options.query), { method, headers, ...(body !== undefined ? { body } : {}) });
    if (!res.ok) {
      const where = url.replace(/^https:\/\/[^/]+/, "").split("?")[0];
      throw new KontorError(`google_http_${res.status}`, `${method} ${where} failed (${res.status}): ${await errorMessage(res)}`, hintFor(res.status));
    }
    if (options.raw) return res as T;
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  get<T = unknown>(url: string, options?: RequestOptions): Promise<T> {
    return this.request<T>("GET", url, options);
  }

  post<T = unknown>(url: string, json: unknown, options: RequestOptions = {}): Promise<T> {
    return this.request<T>("POST", url, { ...options, json });
  }
}

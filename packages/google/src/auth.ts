/**
 * Auth helpers. Everything Kontor needs is `getAccessToken(): Promise<string>`; these build one from
 * a service account key (JWT signed with node:crypto) or from the OAuth installed-app flow
 * (loopback redirect + PKCE, refresh token stored in a local file outside the repo).
 *
 * Rule: tokens, keys and secrets are never logged, never put into error messages and only ever
 * written to the token file the user configured.
 */
import { createHash, randomBytes, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { KontorError } from "@kontor/core";
import type { FetchLike } from "./http.js";

export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

/** Narrowest useful scope: Kontor only sees files it created or the user opened with it. */
export const DEFAULT_SCOPES = ["https://www.googleapis.com/auth/drive.file"];

export interface TokenProvider {
  getAccessToken(): Promise<string>;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

const b64url = (data: Buffer | string): string => Buffer.from(data).toString("base64url");

async function postForm(fetchFn: FetchLike, url: string, form: Record<string, string>): Promise<TokenResponse> {
  const res = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
  let body: TokenResponse = {};
  try {
    body = (await res.json()) as TokenResponse;
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok || !body.access_token) {
    // Only Google's error code/description - never the request form (it holds secrets).
    const reason = body.error ? `${body.error}${body.error_description ? ": " + body.error_description : ""}` : `HTTP ${res.status}`;
    throw new KontorError("google_auth_failed", `Token request failed: ${reason}`, "Check client id/secret, the service account key or re-run the OAuth flow.");
  }
  return body;
}

/** Caches an access token until shortly before it expires. */
function cached(fetchToken: () => Promise<TokenResponse>, now: () => number): TokenProvider {
  let token: string | undefined;
  let expires = 0;
  let pending: Promise<string> | undefined;
  return {
    async getAccessToken() {
      if (token && now() < expires - 60_000) return token;
      pending ??= fetchToken()
        .then((r) => {
          token = r.access_token!;
          expires = now() + (r.expires_in ?? 3600) * 1000;
          return token;
        })
        .finally(() => (pending = undefined));
      return pending;
    },
  };
}

// ── service account ──

export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface ServiceAccountOptions {
  /** Parsed key JSON, or a path to the key file. */
  key: ServiceAccountKey | string;
  scopes?: string[];
  /** Impersonate this user (domain-wide delegation). */
  subject?: string;
  fetch?: FetchLike;
  /** Milliseconds since epoch; injectable for tests. */
  now?: () => number;
}

/** The signed JWT assertion (exported for tests). */
export function serviceAccountAssertion(key: ServiceAccountKey, scopes: string[], issuedAtSec: number, subject?: string): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims: Record<string, unknown> = { iss: key.client_email, scope: scopes.join(" "), aud: key.token_uri ?? TOKEN_URL, iat: issuedAtSec, exp: issuedAtSec + 3600 };
  if (subject) claims.sub = subject;
  const body = `${header}.${b64url(JSON.stringify(claims))}`;
  const signature = sign("sha256", Buffer.from(body), key.private_key);
  return `${body}.${b64url(signature)}`;
}

export function serviceAccount(options: ServiceAccountOptions): TokenProvider {
  const key: ServiceAccountKey = typeof options.key === "string" ? (JSON.parse(readFileSync(options.key, "utf8")) as ServiceAccountKey) : options.key;
  if (!key.client_email || !key.private_key) throw new KontorError("google_bad_key", "Service account key needs client_email and private_key");
  const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike);
  const now = options.now ?? Date.now;
  const scopes = options.scopes ?? DEFAULT_SCOPES;
  return cached(
    () =>
      postForm(fetchFn, key.token_uri ?? TOKEN_URL, {
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: serviceAccountAssertion(key, scopes, Math.floor(now() / 1000), options.subject),
      }),
    now,
  );
}

// ── installed app (desktop OAuth client) ──

export interface OAuthClient {
  clientId: string;
  /** Desktop clients have a "secret" that Google still requires; it is not confidential, but keep it out of the repo. */
  clientSecret: string;
}

interface StoredToken {
  refresh_token: string;
  scope?: string;
}

export function readTokenFile(path: string): StoredToken | undefined {
  if (!existsSync(path)) return undefined;
  const data = JSON.parse(readFileSync(path, "utf8")) as Partial<StoredToken>;
  return data.refresh_token ? (data as StoredToken) : undefined;
}

/** Writes the refresh token with mode 0600. The path comes from the user (e.g. KONTOR_GOOGLE_TOKEN_FILE). */
export function writeTokenFile(path: string, token: StoredToken): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(token, null, 2) + "\n", { mode: 0o600 });
  chmodSync(path, 0o600);
}

export interface InstalledAppOptions extends OAuthClient {
  /** File holding the refresh token (outside the repo). */
  tokenFile: string;
  fetch?: FetchLike;
  now?: () => number;
}

/** Access tokens from a stored refresh token. Run `authorizeInstalledApp` once to create it. */
export function installedApp(options: InstalledAppOptions): TokenProvider {
  const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike);
  return cached(async () => {
    const stored = readTokenFile(options.tokenFile);
    if (!stored) throw new KontorError("google_no_refresh_token", "No refresh token stored", "Run the OAuth flow once (examples/google-auth.ts) - see docs/google-setup.md.");
    return postForm(fetchFn, TOKEN_URL, { grant_type: "refresh_token", refresh_token: stored.refresh_token, client_id: options.clientId, client_secret: options.clientSecret });
  }, options.now ?? Date.now);
}

export interface AuthorizeOptions extends InstalledAppOptions {
  scopes?: string[];
  /** Opens the consent URL. Default: print it to stderr (the URL holds no secret). */
  openUrl?(url: string): void | Promise<void>;
  /** Loopback port; 0 (default) picks a free one. */
  port?: number;
  /** Give up after this many milliseconds (default 5 minutes). */
  timeoutMs?: number;
}

/**
 * One-time consent: starts a loopback server on 127.0.0.1, sends the user to Google, receives the
 * code, exchanges it (PKCE) and stores the refresh token in `tokenFile`. Returns a token provider.
 */
export async function authorizeInstalledApp(options: AuthorizeOptions): Promise<TokenProvider> {
  const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike);
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(16));

  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const redirectUri = `http://127.0.0.1:${port}`;

  try {
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new KontorError("google_auth_timeout", "No answer from the browser in time")), options.timeoutMs ?? 300_000);
      server.on("request", (req, res) => {
        const url = new URL(req.url ?? "/", redirectUri);
        const got = url.searchParams;
        if (!got.has("code") && !got.has("error")) {
          res.writeHead(404).end();
          return;
        }
        const ok = got.get("state") === state && got.has("code");
        res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(ok ? "<p>Kontor ist verbunden. Du kannst dieses Fenster schließen.</p>" : "<p>Anmeldung fehlgeschlagen.</p>");
        clearTimeout(timer);
        if (got.get("state") !== state) reject(new KontorError("google_auth_state", "OAuth state mismatch - request rejected"));
        else if (got.has("error")) reject(new KontorError("google_auth_denied", `Consent not given: ${got.get("error")}`));
        else resolve(got.get("code")!);
      });
      const authUrl = new URL(AUTH_URL);
      const params: Record<string, string> = {
        client_id: options.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: (options.scopes ?? DEFAULT_SCOPES).join(" "),
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        access_type: "offline",
        prompt: "consent",
      };
      for (const [k, v] of Object.entries(params)) authUrl.searchParams.set(k, v);
      const open = options.openUrl ?? ((u: string) => void process.stderr.write(`Open this URL to connect Kontor with Google:\n${u}\n`));
      Promise.resolve(open(authUrl.toString())).catch(reject);
    });

    const token = await postForm(fetchFn, TOKEN_URL, {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      client_id: options.clientId,
      client_secret: options.clientSecret,
    });
    if (!token.refresh_token) throw new KontorError("google_no_refresh_token", "Google returned no refresh token", "Revoke the app's access in the Google account and run the flow again (prompt=consent).");
    writeTokenFile(options.tokenFile, { refresh_token: token.refresh_token, ...(token.scope ? { scope: token.scope } : {}) });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  return installedApp(options);
}

// ── environment ──

/** Load `.env` into process.env if it exists (Node's built-in parser). Existing variables win. */
export function loadDotEnv(path = ".env"): void {
  if (!existsSync(path)) return;
  const loader = (process as { loadEnvFile?: (p: string) => void }).loadEnvFile;
  if (loader) loader(path);
}

/** True when the KONTOR_GOOGLE_* variables for one of the auth helpers are present. */
export function hasGoogleEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!(env.KONTOR_GOOGLE_SERVICE_ACCOUNT_FILE || (env.KONTOR_GOOGLE_CLIENT_ID && env.KONTOR_GOOGLE_CLIENT_SECRET && env.KONTOR_GOOGLE_TOKEN_FILE));
}

/**
 * Token provider from KONTOR_GOOGLE_* variables:
 * - KONTOR_GOOGLE_SERVICE_ACCOUNT_FILE (+ optional KONTOR_GOOGLE_SUBJECT), or
 * - KONTOR_GOOGLE_CLIENT_ID, KONTOR_GOOGLE_CLIENT_SECRET, KONTOR_GOOGLE_TOKEN_FILE.
 * KONTOR_GOOGLE_SCOPES (space separated) overrides the default drive.file scope.
 */
export function authFromEnv(env: NodeJS.ProcessEnv = process.env, fetch?: FetchLike): TokenProvider {
  const scopes = env.KONTOR_GOOGLE_SCOPES?.split(/\s+/).filter(Boolean);
  if (env.KONTOR_GOOGLE_SERVICE_ACCOUNT_FILE) {
    return serviceAccount({ key: env.KONTOR_GOOGLE_SERVICE_ACCOUNT_FILE, ...(scopes ? { scopes } : {}), ...(env.KONTOR_GOOGLE_SUBJECT ? { subject: env.KONTOR_GOOGLE_SUBJECT } : {}), ...(fetch ? { fetch } : {}) });
  }
  const { KONTOR_GOOGLE_CLIENT_ID: clientId, KONTOR_GOOGLE_CLIENT_SECRET: clientSecret, KONTOR_GOOGLE_TOKEN_FILE: tokenFile } = env;
  if (clientId && clientSecret && tokenFile) return installedApp({ clientId, clientSecret, tokenFile, ...(fetch ? { fetch } : {}) });
  throw new KontorError("google_no_env", "No Google credentials configured", "Set KONTOR_GOOGLE_SERVICE_ACCOUNT_FILE or KONTOR_GOOGLE_CLIENT_ID/_SECRET/_TOKEN_FILE in .env (see docs/google-setup.md).");
}

import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { authFromEnv, authorizeInstalledApp, hasGoogleEnv, installedApp, serviceAccount, serviceAccountAssertion } from "../src/auth.js";
import { GoogleClient } from "../src/http.js";
import { MockFetch } from "./mock.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = { client_email: "kontor@example.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
const tmp = () => mkdtempSync(join(tmpdir(), "kontor-google-"));

describe("service account", () => {
  it("signs a verifiable RS256 JWT with the right claims", () => {
    const jwt = serviceAccountAssertion(key, ["https://www.googleapis.com/auth/drive.file"], 1_700_000_000, "user@example.com");
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(c!, "base64url").toString())).toEqual({
      iss: key.client_email,
      scope: "https://www.googleapis.com/auth/drive.file",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_700_000_000,
      exp: 1_700_003_600,
      sub: "user@example.com",
    });
    expect(verify("sha256", Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s!, "base64url"))).toBe(true);
  });

  it("exchanges the assertion once and caches until shortly before expiry", async () => {
    let now = 1_700_000_000_000;
    let n = 0;
    const mock = new MockFetch().on("POST", /oauth2\.googleapis\.com\/token/, () => ({ access_token: `tok${++n}`, expires_in: 3600 }));
    const auth = serviceAccount({ key, fetch: mock.fetch, now: () => now });
    expect(await auth.getAccessToken()).toBe("tok1");
    now += 3_000_000;
    expect(await auth.getAccessToken()).toBe("tok1");
    now += 560_000; // within the last minute
    expect(await auth.getAccessToken()).toBe("tok2");
    expect(mock.calls[0]!.body).toEqual({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: "<redacted>" });
  });

  it("reports token errors without echoing secrets", async () => {
    const mock = new MockFetch().on("POST", /token/, () => new Response(JSON.stringify({ error: "invalid_grant", error_description: "Invalid JWT" }), { status: 400 }));
    const err = await serviceAccount({ key, fetch: mock.fetch }).getAccessToken().catch((e) => e);
    expect(err.code).toBe("google_auth_failed");
    expect(err.message).toContain("invalid_grant");
    expect(err.message).not.toContain("PRIVATE KEY");
    expect(err.message).not.toContain(mock.rawForms[0]!.assertion!.slice(0, 20));
  });
});

describe("installed app", () => {
  it("runs the loopback flow with PKCE and stores the refresh token with mode 0600", async () => {
    const tokenFile = join(tmp(), "nested", "token.json");
    const mock = new MockFetch().on("POST", /token/, () => ({ access_token: "acc", refresh_token: "ref-1", expires_in: 3600, scope: "https://www.googleapis.com/auth/drive.file" }));
    let seen: URL | undefined;
    const auth = await authorizeInstalledApp({
      clientId: "cid",
      clientSecret: "csecret",
      tokenFile,
      fetch: mock.fetch,
      openUrl: async (url) => {
        seen = new URL(url);
        const redirect = seen.searchParams.get("redirect_uri")!;
        // The "browser": Google redirects back to the loopback server.
        const res = await fetch(`${redirect}/?code=auth-code&state=${seen.searchParams.get("state")}`);
        expect(res.status).toBe(200);
      },
    });
    expect(seen!.origin + seen!.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(seen!.searchParams.get("code_challenge_method")).toBe("S256");
    expect(seen!.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/drive.file");
    expect(seen!.searchParams.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const exchange = mock.rawForms[0]!;
    expect(exchange.grant_type).toBe("authorization_code");
    expect(exchange.code).toBe("auth-code");
    expect(exchange.code_verifier!.length).toBeGreaterThan(40);
    expect(JSON.parse(readFileSync(tokenFile, "utf8")).refresh_token).toBe("ref-1");
    expect(statSync(tokenFile).mode & 0o777).toBe(0o600);

    mock.on("POST", /token/, () => ({ access_token: "fresh", expires_in: 3600 }));
    expect(await auth.getAccessToken()).toBe("fresh");
    expect(mock.rawForms.at(-1)!.grant_type).toBe("refresh_token");
  });

  it("rejects a wrong state", async () => {
    const err = await authorizeInstalledApp({
      clientId: "cid",
      clientSecret: "s",
      tokenFile: join(tmp(), "t.json"),
      fetch: new MockFetch().fetch,
      openUrl: async (url) => {
        const redirect = new URL(url).searchParams.get("redirect_uri")!;
        await fetch(`${redirect}/?code=x&state=forged`);
      },
    }).catch((e) => e);
    expect(err.code).toBe("google_auth_state");
  });

  it("refreshes from the token file and complains when there is none", async () => {
    const dir = tmp();
    const file = join(dir, "token.json");
    const mock = new MockFetch().on("POST", /token/, () => ({ access_token: "a1", expires_in: 3600 }));
    const missing = await installedApp({ clientId: "c", clientSecret: "s", tokenFile: file, fetch: mock.fetch }).getAccessToken().catch((e) => e);
    expect(missing.code).toBe("google_no_refresh_token");
    writeFileSync(file, JSON.stringify({ refresh_token: "r" }));
    expect(await installedApp({ clientId: "c", clientSecret: "s", tokenFile: file, fetch: mock.fetch }).getAccessToken()).toBe("a1");
    expect(mock.calls[0]!.body).toEqual({ grant_type: "refresh_token", refresh_token: "<redacted>", client_id: "c", client_secret: "<redacted>" });
  });

  it("picks the auth helper from KONTOR_GOOGLE_* variables", () => {
    expect(hasGoogleEnv({})).toBe(false);
    expect(hasGoogleEnv({ KONTOR_GOOGLE_CLIENT_ID: "c", KONTOR_GOOGLE_CLIENT_SECRET: "s", KONTOR_GOOGLE_TOKEN_FILE: "/x" })).toBe(true);
    expect(() => authFromEnv({})).toThrow(/No Google credentials/);
  });
});

describe("client", () => {
  it("sends the bearer token and turns API errors into KontorErrors without the token", async () => {
    const mock = new MockFetch().on("GET", /files\/missing/, () => new Response(JSON.stringify({ error: { status: "NOT_FOUND", message: "File not found: missing." } }), { status: 404 }));
    let seenAuth = "";
    const client = new GoogleClient({
      getAccessToken: async () => "secret-token",
      fetch: async (url, init) => {
        seenAuth = (init?.headers as Record<string, string>).Authorization!;
        return mock.fetch(url, init);
      },
    });
    const err = await client.get("https://www.googleapis.com/drive/v3/files/missing?fields=id").catch((e) => e);
    expect(seenAuth).toBe("Bearer secret-token");
    expect(err.code).toBe("google_http_404");
    expect(err.message).toBe("GET /drive/v3/files/missing failed (404): NOT_FOUND: File not found: missing.");
    expect(err.message).not.toContain("secret-token");
    expect(err.hint).toContain("drive.file");
  });
});

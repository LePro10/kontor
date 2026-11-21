/**
 * One-time OAuth consent for a desktop client. Stores the refresh token in the file named by
 * KONTOR_GOOGLE_TOKEN_FILE (outside the repo, mode 0600). Nothing secret is printed.
 *
 * Run: npx tsc -b && node examples/dist/google-auth.js
 * Needs KONTOR_GOOGLE_CLIENT_ID, KONTOR_GOOGLE_CLIENT_SECRET, KONTOR_GOOGLE_TOKEN_FILE in .env.
 */
import * as google from "@kontor/google";

google.loadDotEnv();
const { KONTOR_GOOGLE_CLIENT_ID: clientId, KONTOR_GOOGLE_CLIENT_SECRET: clientSecret, KONTOR_GOOGLE_TOKEN_FILE: tokenFile, KONTOR_GOOGLE_SCOPES: scopes } = process.env;
if (!clientId || !clientSecret || !tokenFile) {
  console.error("Set KONTOR_GOOGLE_CLIENT_ID, KONTOR_GOOGLE_CLIENT_SECRET and KONTOR_GOOGLE_TOKEN_FILE (see docs/google-setup.md).");
  process.exit(1);
}

const auth = await google.authorizeInstalledApp({ clientId, clientSecret, tokenFile, ...(scopes ? { scopes: scopes.split(/\s+/) } : {}) });
const client = new google.GoogleClient(auth);
const about = await client.get<{ user?: { emailAddress?: string } }>("https://www.googleapis.com/drive/v3/about", { query: { fields: "user(emailAddress)" } }).catch(() => ({ user: undefined }));
console.log(`Connected${about.user?.emailAddress ? ` as ${about.user.emailAddress}` : ""}. Refresh token stored in ${tokenFile}.`);

#!/usr/bin/env node
/**
 * kontor-http - Kontor tools over HTTP.
 * Environment: KONTOR_HTTP_TOKEN (required), KONTOR_HTTP_PORT (default 8787),
 * KONTOR_HTTP_HOST (default 127.0.0.1), KONTOR_ROOT (default: current directory).
 */
import { createKontorHttpServer } from "./index.js";

try {
  const root = process.env.KONTOR_ROOT ?? process.cwd();
  const server = createKontorHttpServer({ root, token: process.env.KONTOR_HTTP_TOKEN ?? "" });
  const port = Number(process.env.KONTOR_HTTP_PORT ?? 8787);
  const host = process.env.KONTOR_HTTP_HOST ?? "127.0.0.1";
  server.listen(port, host, () => process.stderr.write(`kontor-http: http://${host}:${port} (workspace ${root})\n`));
} catch (e) {
  process.stderr.write(`kontor-http: ${(e as Error).message}\n`);
  process.exit(2);
}

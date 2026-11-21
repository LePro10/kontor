#!/usr/bin/env node
/**
 * kontor-mcp - MCP server over stdio.
 *   kontor-mcp [--root <dir>] [--offline] [--no-preview]
 * Root default: $KONTOR_ROOT or the current directory. stdout carries only protocol messages;
 * diagnostics go to stderr.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createKontorMcpServer } from "./server.js";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const value = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

try {
  const root = value("--root") ?? process.env.KONTOR_ROOT ?? process.cwd();
  const server = createKontorMcpServer({
    root,
    ...(flag("--offline") ? { images: { offline: true } } : {}),
    ...(flag("--no-preview") ? { converter: null } : {}),
  });
  await server.connect(new StdioServerTransport());
  process.stderr.write(`kontor-mcp: serving workspace ${root}\n`);
} catch (e) {
  process.stderr.write(`kontor-mcp: ${(e as Error).message}\n`);
  process.exit(2);
}

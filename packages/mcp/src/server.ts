/**
 * MCP adapter: registers the Kontor tool surface on an McpServer. The SDK validates arguments with
 * the zod schemas; this file only maps tool outputs to MCP results.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createKontorTools, errorBody, KONTOR_INSTRUCTIONS, type KontorTool, type KontorToolsOptions, type ToolOutput } from "./tools.js";

export const SERVER_NAME = "kontor";
export const SERVER_VERSION = "0.1.0";

export function toCallResult(out: ToolOutput): CallToolResult {
  const content: CallToolResult["content"] = [{ type: "text", text: JSON.stringify(out.data) }];
  for (const img of out.images ?? []) content.push({ type: "image", data: img.data, mimeType: img.mimeType });
  return out.isError ? { content, isError: true } : { content };
}

/** Register the given tools on an existing McpServer (for hosts that add their own tools). */
export function registerKontorTools(server: McpServer, tools: readonly KontorTool[]): void {
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: tool.schema as never, annotations: tool.annotations },
      (async (args: unknown) => {
        try {
          return toCallResult(await tool.run(args));
        } catch (e) {
          return { content: [{ type: "text", text: JSON.stringify({ error: errorBody(e) }) }], isError: true };
        }
      }) as never,
    );
  }
}

/** A ready MCP server with all Kontor tools and the workflow instructions. Connect it to a transport. */
export function createKontorMcpServer(options: KontorToolsOptions): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: KONTOR_INSTRUCTIONS });
  registerKontorTools(server, createKontorTools(options));
  return server;
}

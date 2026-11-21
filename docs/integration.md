# Integrating Kontor into a TypeScript agent

How to give an agent Kontor's tools, in three ways:

1. as a library, inside your own process;
2. over MCP;
3. over HTTP.

The examples are generic and assume a framework that defines tools with zod.
This page is in English, like `agent-guide.md`. The rest of `docs/` is German.

All three ways expose the same tool surface: `kontor_create`, `kontor_apply`, `kontor_inspect`, `kontor_lint`,
`kontor_preview`, `kontor_export` (PDF) and `kontor_describe`. The `kontor_google_*` tools are added when Google credentials are configured.
The tool descriptions stay short. The workflow is in `agent-guide.md`; put its snippet into your system prompt.

## 1. Library: the tool surface with zod schemas

`@kontor/mcp/tools` does not import the MCP SDK (the package still installs it). It returns plain objects:

- `name`, `title`, `description`
- `schema` (a zod 4 object)
- `annotations`
- `run(args)`, which returns `Promise<{ data, isError?, images? }>`

```ts
import { createKontorTools, errorBody } from "@kontor/mcp/tools";

const kontor = createKontorTools({
  root: "/srv/agent-workspace",   // every path is resolved inside this directory
  // converter: null,             // no previews; or inject your own (see below)
  // google: false,               // no Google tools even if KONTOR_GOOGLE_* is set
  // images: { offline: true },   // no picture providers (Openverse/Commons) for decks
});

// Wrap each tool for your framework. `defineTool` stands for your framework's helper
// (name/description/parameters/execute in some form).
export const officeTools = kontor.map((t) =>
  defineTool({
    name: t.name,
    description: t.description,
    parameters: t.schema,
    async execute(args) {
      try {
        const out = await t.run(t.schema.parse(args));
        // out.images holds base64 PNGs from kontor_preview; pass them on if your model takes images.
        return out.isError ? { error: true, ...out.data } : out.data;
      } catch (e) {
        return { error: errorBody(e) }; // { code, message, hint }
      }
    },
  }),
);
```

You can also skip the per-tool wrapper and call by name. `callTool` validates the arguments and never throws:

```ts
import { callTool } from "@kontor/mcp/tools";

const outcome = await callTool(kontor, "kontor_lint", { file: "q1.pptx" });
// outcome.status: "ok" | "failed" | "invalid" | "not_found" | "error"
```

Notes:

- **Workspace:** paths in arguments and file references inside operations (`src`, `image`) must stay inside
  `root`. `..`, absolute paths outside it and symlinks that lead out are refused. Use one root per user or tenant.
- **Plain JSON Schema:** if your framework needs it, use `toolJsonSchema(tool)`.
- **Preview and PDF converter** (`@kontor/render`, shared with the CLI `kontor export <file> --pdf`):
  `kontor_preview` and `kontor_export` use LibreOffice (+ pdftoppm for PNGs) by default. With
  `KONTOR_CONVERTER_URL` set (e.g. `http://gotenberg:3000`) they post the file to a Gotenberg-compatible service
  instead (`POST /forms/libreoffice/convert`, field `files`). Or inject your own:

  ```ts
  import { httpConverter, type PreviewConverter } from "@kontor/render";
  createKontorTools({ root, converter: httpConverter({ url: "http://gotenberg:3000", headers: { Authorization: "…" } }) });
  // or any object with render({ name, data }, { pages, dpi }) -> { pageCount, pages } and optional pdf({ name, data }) -> bytes
  ```

### Lower level: operations without files

If your documents live in a database or object store rather than on disk, use the format packages directly.
Every operation has a zod schema, and `execute()` runs a batch atomically.

```ts
import { z } from "zod";
import { Deck, execute, lintDeck, inspectDeck, pptxOps } from "@kontor/pptx";

const applyToDeck = defineTool({
  name: "deck_apply",
  description: "Apply Kontor operations to the current deck. Address shapes by kt: ids from deck_inspect.",
  parameters: z.object({ ops: z.array(pptxOps.operationSchema()) }),
  async execute({ ops }, ctx) {
    const deck = ctx.deckBytes ? Deck.open(ctx.deckBytes) : Deck.empty();
    const result = execute(deck, ops);                      // atomic: nothing changes on failure
    if (!result.ok) return { error: result.error };         // { index, op, code, message, hint }
    ctx.deckBytes = deck.save();                            // store wherever you keep files
    return { results: result.results, lint: lintDeck(deck).filter((f) => f.severity !== "info") };
  },
});
```

- **Documents and workbooks:** `@kontor/docx` (`Document`, `execute`, `lintDocument`, `inspectDocument`, `docxOps`)
  and `@kontor/xlsx` (`Workbook`, `execute`, `lintWorkbook`, `inspectWorkbook`, `xlsxOps`) work the same way.
- **Pictures:** for `{ provider, id }` pictures, `image.search` and icons, call `executeAsync` from `@kontor/pptx`
  with providers from `@kontor/images`.
- **Operation catalogue:** `pptxOps.describe()` returns the full catalogue as JSON Schema. It is large, so serve it
  on demand (as `kontor_describe` does) and keep it out of the tool schema.
- **Topics of `kontor_describe`:** `ops`, `layouts`, `templates`, `themes`, `rules` and `storylines` (templates for
  `deck.storyline`). New deck ops: `deck.storyline`, `deck.morphStory`, `deck.morphAccordion`. `deck.create` and
  `doc.create` accept `theme: "auto"` with `topic` (decks also `tone`, `purpose`, `dark`).

## 2. MCP

Start the server over stdio. The workspace root comes from `--root`, then `$KONTOR_ROOT`, then the current directory:

```sh
pnpm build
node packages/mcp/dist/bin.js --root ./workspace            # options: --offline, --no-preview
```

Host configuration, for example in a desktop client's MCP settings:

```json
{ "mcpServers": { "kontor": { "command": "node", "args": ["/path/to/kontor/packages/mcp/dist/bin.js", "--root", "/path/to/workspace"] } } }
```

From your own TypeScript code, use the official SDK client:

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "my-agent", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["packages/mcp/dist/bin.js", "--root", "./workspace"] }));
const { tools } = await client.listTools();                 // hand these to your model
const instructions = client.getInstructions();              // short workflow; add it to the system prompt
const r = await client.callTool({ name: "kontor_inspect", arguments: { file: "q1.pptx", outline: true } });
```

- **Embedding the server:** `createKontorMcpServer(options)` returns an `McpServer` you can connect to any transport.
  `registerKontorTools(server, tools)` adds the tools to a server you already have.
- **Errors:** they come back as `isError` results with `{ error: { code, message, hint } }`. A rejected batch also
  carries `results` and `error.index`.

## 3. HTTP

The HTTP server is for hosts that do not speak MCP, for example a web app's server code calling Kontor as a service.
It uses `node:http` without a framework, needs a bearer token and binds to 127.0.0.1 by default.

```sh
KONTOR_HTTP_TOKEN=$(openssl rand -hex 24) KONTOR_ROOT=./workspace node packages/http/dist/bin.js
# KONTOR_HTTP_PORT (default 8787), KONTOR_HTTP_HOST (default 127.0.0.1)
```

| Route | Result |
| --- | --- |
| `GET /health` | `{ ok: true }` (no token) |
| `GET /tools` | `{ instructions, tools: [{ name, title, description, inputSchema }] }` (JSON Schema) |
| `POST /tools/<name>` with the arguments as JSON | `200 { ok: true, result, images? }` |

Error responses from `POST /tools/<name>`:

- `422 { ok: false, result }` when a batch was rejected
- `422 { ok: false, error }` for a tool error such as `path_outside_workspace`
- `400` for invalid arguments or JSON
- `401`, `404`, `413` and `500` as usual

Call it from server-side code only, and keep the token in the server environment:

```ts
async function kontor(tool: string, args: unknown) {
  const res = await fetch(`${process.env.KONTOR_URL}/tools/${tool}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.KONTOR_HTTP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  return res.json();
}

// Tool definitions for the model: fetch GET /tools once and pass name/description/inputSchema through,
// or reuse the zod schemas from @kontor/mcp/tools if Kontor is installed in the same project.
```

For a programmatic server, `createKontorHttpServer({ root, token, maxBodyBytes })` returns a `node:http` server
that is not yet listening.

## Security checklist

- **One workspace root per tenant.** Kontor never reads or writes outside it, and this includes pictures
  referenced by operations.
- **Credentials stay on the server.** The tools never return environment values, API keys or Google tokens.
  Google uses the `KONTOR_GOOGLE_*` variables (`docs/google-setup.md`).
- **HTTP is protected only by the token.** Use TLS through a reverse proxy if the server is reachable from other
  machines.

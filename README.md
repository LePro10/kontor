# Kontor

An office backend for AI agents. Kontor creates, reads and edits `.pptx`, `.docx` and `.xlsx` files through
a small set of validated JSON operations, so an agent never has to hand-write OOXML or drive a GUI.
Google Slides, Docs and Sheets are supported through the same operations.

## Principles

- **The file is the source of truth.** There is no shadow model. Kontor patches the OOXML in place; parts,
  attributes and elements it does not know are kept, and untouched parts stay byte-identical.
- **Operations address stable ids.** Every shape, block or cell range an agent creates carries a `kt:` id
  (for example `kt:cover.title`). Ids survive edits, reordering and re-opening, so operations do not depend on
  positions or indices.
- **Every change is an operation.** Each operation has a zod schema (exported as JSON Schema), runs through
  `execute()`, and batches are atomic: if one operation fails, nothing is written. Errors carry hints.
- **Lint instead of looking.** Rule-based checks (overflow, contrast, density, overlap, broken formulas,
  missing alt text, ...) give an agent feedback without rendering. `--target google` adds a compatibility
  check for what Google's conversion loses.
- **Designed output.** Themes, type scales and layout archetypes are built in, so the defaults look
  intentional rather than generated.

## Quickstart: CLI

Requires Node 20+ and pnpm.

```sh
pnpm install && pnpm build
alias kontor="node $PWD/packages/cli/dist/bin.js"

cat > ops.json <<'JSON'
[
  { "op": "deck.create", "theme": "editorial", "title": "Review" },
  { "op": "slide.add", "layout": "title", "key": "cover",
    "content": { "title": "Quarterly review", "subtitle": "Numbers and next steps" } }
]
JSON

kontor apply deck.pptx ops.json --lint        # creates the file, prints ids and lint findings
kontor inspect deck.pptx --titles             # compact view an agent can read
echo '[{"op":"shape.setText","id":"kt:cover.title","text":"Annual review"}]' | kontor apply deck.pptx -
kontor lint deck.pptx --target google --text  # includes Google compatibility findings
kontor describe ops                           # operation catalogue with JSON Schemas
kontor describe ops --type docx               # also: --type xlsx
```

Themes include `editorial`, `swiss`, `pop`, `noir`, `atelier` and `campus`. `deck.create` and `doc.create` accept
`theme: "auto"` plus a `topic`; a keyword heuristic then picks the theme.
`deck.morphStory` builds a Morph deck from items, scenes (cover, lineup, spotlight, bars, cards, statement, closing)
and a look (bold, minimal, cinematic) in the theme's colours; see `examples/build-morph-story.ts`
(`pnpm demo:story` in `examples/`). `deck.outline` works from 8 story templates (`kontor describe storylines --type pptx`).

The file extension picks the package. Exit codes: 0 ok, 1 failed batch or lint errors, 2 usage or I/O problem.

## Quickstart: library

```ts
import { Deck, execute, lintDeck, inspectDeck } from "@kontor/pptx";

const deck = Deck.empty();
const result = execute(deck, [
  { op: "deck.create", theme: "swiss", title: "Hello" },
  { op: "slide.add", layout: "bullets", key: "plan", content: { title: "Plan", bullets: ["Ship", "Measure"] } },
]);
if (!result.ok) throw new Error(result.error?.message);
console.log(lintDeck(deck));
// writeFileSync("hello.pptx", deck.save());
```

`@kontor/docx` and `@kontor/xlsx` expose the same shape (`Document`/`Workbook`, `execute`, `lint*`, `inspect*`).
Demos that build complete decks, documents and workbooks from JSON only: `examples/` (`pnpm --filter @kontor/examples demo:pptx|demo:docx|demo:xlsx`).

## Quickstart: MCP and HTTP

```sh
pnpm install && pnpm build
node packages/mcp/dist/bin.js --root ./workspace        # MCP over stdio (--offline, --no-preview)
KONTOR_HTTP_TOKEN=$(openssl rand -hex 24) KONTOR_ROOT=./workspace node packages/http/dist/bin.js   # JSON over HTTP, 127.0.0.1:8787
```

MCP host configuration: `{ "mcpServers": { "kontor": { "command": "node", "args": ["<repo>/packages/mcp/dist/bin.js", "--root", "<workspace>"] } } }`.
Both expose the same small tool surface: `kontor_create`, `kontor_apply`, `kontor_inspect`, `kontor_lint`,
`kontor_preview` (LibreOffice), `kontor_export` (PDF), `kontor_describe`, plus `kontor_google_*` when Google credentials are set.
All file paths stay inside the workspace root.
Recommended workflow and a system-prompt snippet: [`docs/agent-guide.md`](docs/agent-guide.md).
Embedding in your own agent (zod tools, MCP client, HTTP): [`docs/integration.md`](docs/integration.md).

## Packages

| Package | What it does |
| --- | --- |
| `@kontor/opc` | Read and write OPC/zip packages, preserve unknown parts byte-for-byte |
| `@kontor/core` | Operation framework, themes, type scales, lint framework, shared chart writer |
| `@kontor/pptx` | Presentations: layouts, rich text, charts, tables, images, animation, morph, lint |
| `@kontor/docx` | Word documents: styles, lists, tables, comments, tracked changes, fields, templates, lint |
| `@kontor/xlsx` | Workbooks: formulas with a built-in evaluator, styles, charts, validation, archetypes, lint |
| `@kontor/images` | Picture providers (Openverse, Wikimedia Commons, optional Unsplash/Pexels) with cache and credits |
| `@kontor/google` | Google Slides/Docs/Sheets: Drive conversion, native `batchUpdate` sessions, `kt:` id mapping, lint profile |
| `kontor` (`packages/cli`) | Command line: `apply`, `lint`, `inspect`, `describe` |
| `@kontor/mcp` | MCP server (stdio) and the transport-neutral tool surface (`@kontor/mcp/tools`: zod schemas + `run`) |
| `@kontor/http` | The same tools as JSON over HTTP (`node:http`, bearer token) |

Also in the repo: `tools/validate` (XSD-based OOXML validator: `node tools/validate/validate.mjs -q file`),
`tools/preview` (LibreOffice-based preview images), `docs/` (architecture, status, Google setup and compatibility; German).

## Status and limitations

Early (0.1, not published). Be skeptical until the verification below is done.

- All packages are implemented and unit-tested (`pnpm test`), and the demo files pass XSD validation.
- **Nothing has been verified in a real application yet** (PowerPoint, Word, Excel, Google). Open each demo in the
  target app before relying on it. Animations and morph in particular count as working only after that.
  Morph has so far not been played in PowerPoint (only structure checks and LibreOffice still images).
- **The Google integration has never run against the real API.** It is tested with mocked `fetch` only; request shapes
  may need small fixes. See `docs/google-setup.md` and `docs/google-compat.md`.
- Google conversion loses features (e.g. some image effects, motion paths, content controls); `kt:` id mapping after
  conversion is best-effort.
- Core packages are pure TypeScript with no native dependencies. Rendering for previews needs LibreOffice.
- Per-feature state (`impl` / `xsd` / `app`) is tracked honestly in `docs/STATUS.md`.

## License

Apache-2.0

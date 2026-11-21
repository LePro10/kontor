/**
 * Schema validation of real output with tools/validate (ECMA-376 XSDs + structure checks).
 * The schemas are downloaded once (tools/validate/fetch-schemas.sh) and are not in the repo;
 * without them the documents are still built and reopened, only the XSD step is skipped.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Document, TEMPLATES, execute, listBlocks } from "../src/index.js";
import { run } from "./helpers.js";
import { sinkOps } from "./sink.js";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const OUT = `${ROOT}.tmp/docx`;
const VALIDATOR = `${ROOT}tools/validate/validate.mjs`;
const hasSchemas = existsSync(`${ROOT}tools/validate/schemas/all.xsd`);

interface Verdict {
  ok: boolean;
  summary: { structuralIssues: number };
  parts: { part: string; status: string; errors: unknown[] }[];
}

function validate(file: string): Verdict {
  try {
    return JSON.parse(execFileSync("node", [VALIDATOR, file, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 })) as Verdict;
  } catch (e) {
    return JSON.parse((e as { stdout: string }).stdout) as Verdict; // exit code 1 = invalid, the report is still on stdout
  }
}

const failures = (v: Verdict) => v.parts.filter((p) => p.status !== "ok" && p.errors.length > 0).map((p) => `${p.part}: ${JSON.stringify(p.errors).slice(0, 600)}`);

/**
 * Save, reopen and validate. `baseline` is the file the document was opened from: a part that was
 * already invalid there (python-docx's default template has one) is not held against Kontor.
 */
function check(name: string, doc: Document, baseline?: string): void {
  const bytes = doc.save();
  expect(listBlocks(Document.open(bytes)).length).toBe(listBlocks(doc).length);
  if (!hasSchemas) return;
  mkdirSync(OUT, { recursive: true });
  const file = `${OUT}/${name}.docx`;
  writeFileSync(file, bytes);
  const verdict = validate(file);
  const known = baseline ? new Set(validate(baseline).parts.filter((p) => p.status !== "ok" && p.errors.length > 0).map((p) => p.part)) : new Set<string>();
  expect(failures(verdict).filter((f) => !known.has(f.slice(0, f.indexOf(": ")))), `${name}.docx`).toEqual([]);
  expect(verdict.summary.structuralIssues).toBe(0);
}

describe.skipIf(!hasSchemas)("XSD validation is available", () => {
  it("uses tools/validate", () => expect(existsSync(VALIDATOR)).toBe(true));
});

describe("generated documents are valid WordprocessingML", () => {
  for (const theme of ["editorial", "swiss", "midnight", "terra"]) {
    it(`every operation in one document (${theme})`, () => {
      const doc = Document.empty();
      const r = execute(doc, sinkOps(theme, theme === "terra" ? "de-DE" : "en-GB"));
      expect(r.error?.message ?? "ok").toBe("ok");
      check(`sink-${theme}`, doc);
    });
  }

  it("after accepting and after rejecting all tracked changes", () => {
    for (const action of ["accept", "reject"]) {
      const doc = Document.empty();
      run(doc, [...sinkOps(), { op: `revision.${action}`, all: true }, { op: "comment.remove", all: true }, { op: "doc.setTheme", theme: "terra" }, { op: "heading.setNumbering" }]);
      check(`sink-${action}`, doc);
    }
  });

  for (const t of TEMPLATES) {
    it(`template ${t.name} (all variants)`, () => {
      for (const variant of t.variants.keys()) {
        const doc = Document.empty();
        run(doc, [{ op: "doc.create", lang: variant ? "en-US" : "de-DE", theme: variant ? "swiss" : "editorial", template: t.name, variant }]);
        check(`template-${t.name}-${variant}`, doc);
      }
    });
  }

  for (const name of ["default.docx", "office-comments-ac.docx"]) {
    it(`Kontor structures added to ${name}`, () => {
      const source = `${ROOT}tools/validate/test/fixtures/${name}`;
      const doc = Document.open(new Uint8Array(readFileSync(source)));
      run(doc, [
        { op: "heading.add", text: "Added chapter", id: "added" },
        { op: "paragraph.add", id: "p", text: "Text with a footnote[^The note.], an endnote[^x] and a [link](https://example.org)." },
        { op: "endnote.add", id: "p", text: "An endnote." },
        { op: "list.add", kind: "number", items: ["One", { text: "Two", items: ["Nested"] }] },
        { op: "table.add", rows: [["Key", "Value"], ["a", "1"]], caption: "Added table" },
        { op: "comment.add", id: "p", text: "footnote", comment: "Checked." },
        { op: "revision.insert", id: "p", text: " (suggested)", afterText: "link" },
        { op: "revision.delete", id: "p", text: "Text with" },
        { op: "toc.add", before: "kt:added" },
        { op: "section.add", orientation: "landscape", header: { left: "{title}", right: "{page}" }, footerFirst: "First" },
        { op: "paragraph.add", text: "On the landscape page." },
        { op: "doc.setTheme", theme: "swiss" },
        { op: "heading.setNumbering" },
      ]);
      check(`foreign-${name.replace(".docx", "")}`, doc, source);
    });
  }
});

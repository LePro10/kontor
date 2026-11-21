import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deck } from "@kontor/pptx";
import { main, mainAsync, type CliIo } from "../src/index.js";
import type { PreviewConverter } from "@kontor/render";

function cli(args: string[], cwd: string, stdin = ""): { code: number; out: string; err: string; json: () => any } {
  let out = "";
  let err = "";
  const io: CliIo = { out: (t) => (out += t + "\n"), err: (t) => (err += t + "\n"), cwd, stdin: () => stdin };
  const code = main(args, io);
  return { code, out, err, json: () => JSON.parse(out) };
}

const CREATE = [
  { op: "deck.create", theme: "editorial", title: "CLI" },
  { op: "slide.add", layout: "title", key: "cover", content: { title: "Quarterly review", subtitle: "Numbers and next steps" } },
  { op: "slide.add", layout: "bullets", key: "plan", content: { title: "Plan", bullets: ["Ship", "Measure", "Repeat"] } },
];

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "kontor-cli-"));
  writeFileSync(join(dir, "create.json"), JSON.stringify(CREATE));
  return dir;
}

describe("kontor apply", () => {
  it("creates a deck when the file does not exist and reports ids", () => {
    const dir = workspace();
    const r = cli(["apply", "deck.pptx", "create.json"], dir);
    expect(r.code).toBe(0);
    const report = r.json();
    expect(report).toMatchObject({ ok: true, created: true, written: true, slides: 2 });
    expect(report.results[1].result.ids).toContain("kt:cover.title");
    const deck = Deck.open(readFileSync(join(dir, "deck.pptx")));
    expect(deck.slides()).toHaveLength(2);
  });

  it("patches an existing deck in place and leaves untouched parts byte-identical", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const before = Deck.open(readFileSync(join(dir, "deck.pptx"))).package;
    const r = cli(["apply", "deck.pptx", "-"], dir, JSON.stringify([{ op: "shape.setText", id: "kt:cover.title", text: "Annual review" }]));
    expect(r.code).toBe(0);
    expect(r.json().created).toBe(false);
    const after = Deck.open(readFileSync(join(dir, "deck.pptx")));
    expect(after.resolveShape({ id: "cover.title" }).shape.el.textContent).toContain("Annual review");
    for (const part of before.partNames()) {
      if (part === "/ppt/slides/slide1.xml") continue;
      expect(Buffer.from(after.package.getBytes(part)).equals(Buffer.from(before.getBytes(part))), part).toBe(true);
    }
  });

  it("writes to -o and keeps the source file unchanged", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const original = readFileSync(join(dir, "deck.pptx"));
    writeFileSync(join(dir, "edit.json"), JSON.stringify({ ops: [{ op: "slide.remove", slide: 2 }] }));
    const r = cli(["apply", "deck.pptx", "edit.json", "-o", "out.pptx", "--lint"], dir);
    expect(r.code).toBe(0);
    expect(r.json().lint.errors).toBe(0);
    expect(readFileSync(join(dir, "deck.pptx")).equals(original)).toBe(true);
    expect(Deck.open(readFileSync(join(dir, "out.pptx"))).slides()).toHaveLength(1);
  });

  it("fails with a precise error, exit code 1, and writes nothing", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const original = readFileSync(join(dir, "deck.pptx"));
    const r = cli(["apply", "deck.pptx", "-"], dir, JSON.stringify([{ op: "slide.remove", slide: 2 }, { op: "shape.setText", id: "kt:cover.titel", text: "x" }]));
    expect(r.code).toBe(1);
    const report = r.json();
    expect(report.written).toBe(false);
    expect(report.error.index).toBe(1);
    expect(report.error.message).toContain("kt:cover.titel not found");
    expect(report.error.message).toContain("kt:cover.title");
    expect(readFileSync(join(dir, "deck.pptx")).equals(original)).toBe(true);
  });

  it("rejects bad input with exit code 2", () => {
    const dir = workspace();
    writeFileSync(join(dir, "broken.json"), "{ not json");
    writeFileSync(join(dir, "nodeck.json"), JSON.stringify([]));
    expect(cli(["apply", "deck.pptx", "broken.json"], dir).err).toContain("not valid JSON");
    expect(cli(["apply", "deck.pptx", "missing.json"], dir).code).toBe(2);
    const empty = cli(["apply", "new.pptx", "nodeck.json"], dir);
    expect(empty.code).toBe(2);
    expect(empty.err).toContain("deck.create");
    expect(existsSync(join(dir, "new.pptx"))).toBe(false);
    expect(cli(["apply", "deck.pptx"], dir).code).toBe(2);
    expect(cli(["apply", "deck.pptx", "create.json", "--frobnicate"], dir).err).toContain("unknown option --frobnicate");
  });
});

describe("kontor lint", () => {
  it("prints findings as JSON and exits 1 when there are errors", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const clean = cli(["lint", "deck.pptx"], dir);
    expect(clean.code).toBe(0);
    expect(clean.json().errors).toBe(0);

    const long = "This sentence is far too long for a text box that is only one line high. ".repeat(6);
    cli(["apply", "deck.pptx", "-"], dir, JSON.stringify([{ op: "shape.addText", slide: 1, id: "tiny", x: 40, y: 400, w: 200, h: 20, text: long }]));
    const bad = cli(["lint", "deck.pptx"], dir);
    expect(bad.code).toBe(1);
    const finding = bad.json().findings.find((f: any) => f.rule === "text-overflow");
    expect(finding).toMatchObject({ severity: "error", target: "kt:tiny", slide: 1 });
    expect(finding.fix).toBeTruthy();

    expect(cli(["lint", "deck.pptx", "--disable", "text-overflow,text-density"], dir).json().findings.some((f: any) => f.rule === "text-overflow")).toBe(false);
    const text = cli(["lint", "deck.pptx", "--text"], dir);
    expect(text.out).toContain("text-overflow kt:tiny");
    expect(text.out).toMatch(/\d+ error\(s\)/);
  });

  it("reports a missing or unsupported file", () => {
    const dir = workspace();
    expect(cli(["lint", "nope.pptx"], dir).err).toContain("file not found");
    writeFileSync(join(dir, "a.odt"), "x");
    expect(cli(["lint", "a.odt"], dir).err).toContain("unsupported file type");
    writeFileSync(join(dir, "broken.pptx"), "this is not a zip");
    const r = cli(["inspect", "broken.pptx"], dir);
    expect(r.code).toBe(2);
    expect(r.err).toContain("cannot open");
  });
});

describe("kontor inspect / describe", () => {
  it("shows slides, shapes, ids and text", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const all = cli(["inspect", "deck.pptx"], dir).json();
    expect(all.slideCount).toBe(2);
    expect(all.theme.name).toBe("editorial");
    const title = all.slides[0].shapes.find((s: any) => s.id === "kt:cover.title");
    expect(title.text).toBe("Quarterly review");
    expect(title.box.w).toBeGreaterThan(100);
    const one = cli(["inspect", "deck.pptx", "--slides", "2", "--max-text", "3"], dir).json();
    expect(one.slides).toHaveLength(1);
    expect(one.slides[0].index).toBe(2);
    expect(cli(["inspect", "deck.pptx", "--slides", "x"], dir).code).toBe(2);
  });

  it("describes operations, layouts and themes", () => {
    const dir = workspace();
    const ops = cli(["describe", "ops"], dir).json();
    expect(ops.map((o: any) => o.op)).toEqual(expect.arrayContaining(["deck.create", "slide.add", "shape.setText", "anim.add", "chart.add"]));
    expect(ops[0].args.type).toBe("object");
    expect(cli(["describe", "layouts"], dir).json().map((l: any) => l.layout)).toContain("kpi");
    expect(cli(["describe", "themes"], dir).json().map((t: any) => t.name)).toEqual(expect.arrayContaining(["editorial", "swiss", "midnight", "terra"]));
    const lines = cli(["describe", "storylines", "--type", "pptx"], dir).json();
    expect(lines.map((l: any) => l.name)).toEqual(expect.arrayContaining(["pitch", "decision", "story"]));
    expect(lines[0].sections[0].slides[0].question).toMatch(/\?$/);
    expect(cli(["describe", "nothing"], dir).code).toBe(2);
    expect(cli(["help"], dir).out).toContain("kontor apply");
    expect(cli(["bogus"], dir).err).toContain('unknown command "bogus"');
  });
});

describe("kontor inspect --titles", () => {
  it("prints the slide titles in order, one per line", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const r = cli(["inspect", "deck.pptx", "--titles"], dir);
    expect(r.code).toBe(0);
    const lines = r.out.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Quarterly review");
    expect(lines[1]).toContain("Plan");
    expect(lines[0]).toMatch(/^\s*1\s/);
    expect(lines[1]).toMatch(/^\s*2\s/);
    // plain text, not the JSON dump of the full inspect
    expect(() => JSON.parse(r.out)).toThrow();
  });

  it("--slides narrows the list (negative: other slides are absent)", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const r = cli(["inspect", "deck.pptx", "--titles", "--slides", "2"], dir);
    expect(r.out).toContain("Plan");
    expect(r.out).not.toContain("Quarterly review");
  });
});

describe("kontor apply (mainAsync) --offline", () => {
  async function cliAsync(args: string[], cwd: string): Promise<{ code: number; out: string; err: string }> {
    let out = "";
    let err = "";
    const io: CliIo = { out: (t) => (out += t + "\n"), err: (t) => (err += t + "\n"), cwd, stdin: () => "", env: {} };
    const code = await mainAsync(args, io);
    return { code, out, err };
  }
  const picture = [
    { op: "deck.create", theme: "swiss", title: "Offline" },
    { op: "slide.add", layout: "image-left", key: "pic", content: { title: "The harbour grew", body: "More cranes.", image: { provider: "openverse", id: "abc" } } },
  ];

  it("a { provider, id } picture fails cleanly: non-zero exit, no URL, nothing written", async () => {
    const dir = workspace();
    writeFileSync(join(dir, "pic.json"), JSON.stringify(picture));
    const r = await cliAsync(["apply", "deck.pptx", "pic.json", "--offline", "--cache", join(dir, "cache")], dir);
    expect(r.code).toBe(1);
    const report = JSON.parse(r.out);
    expect(report).toMatchObject({ ok: false, written: false, error: { code: "no_image_provider", index: 1 } });
    expect(r.out + r.err).not.toMatch(/http/i);
    expect(existsSync(join(dir, "deck.pptx"))).toBe(false);
  });

  it("ops without pictures still apply offline (negative)", async () => {
    const dir = workspace();
    const r = await cliAsync(["apply", "deck.pptx", "create.json", "--offline"], dir);
    expect(r.code).toBe(0);
    expect(Deck.open(readFileSync(join(dir, "deck.pptx"))).slides()).toHaveLength(2);
  });

  it("a named icon without network fails cleanly in the sync main() with needs_async", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const r = cli(["apply", "deck.pptx", "-"], dir, JSON.stringify([{ op: "shape.addIcon", slide: 1, name: "truck", x: 40, y: 40, w: 32 }]));
    expect(r.code).toBe(1);
    expect(r.json().error.code).toBe("needs_async");
  });
});

describe("kontor with .docx and .xlsx", () => {
  const DOC = [{ op: "doc.create", title: "Memo" }, { op: "heading.add", text: "Hello", level: 1 }, { op: "paragraph.add", text: "Body text." }];
  const BOOK = [{ op: "workbook.create", theme: "swiss", title: "Book" }, { op: "archetype.apply", name: "budget" }];

  it("creates, inspects and lints a docx", () => {
    const dir = workspace();
    writeFileSync(join(dir, "doc.json"), JSON.stringify(DOC));
    const a = cli(["apply", "memo.docx", "doc.json"], dir);
    expect(a.json()).toMatchObject({ ok: true, created: true, written: true });
    expect(a.json().slides).toBeUndefined();
    expect(cli(["inspect", "memo.docx"], dir).json().title).toBe("Memo");
    expect(cli(["lint", "memo.docx"], dir).json()).toHaveProperty("findings");
  });

  it("creates, inspects and lints an xlsx", () => {
    const dir = workspace();
    writeFileSync(join(dir, "book.json"), JSON.stringify(BOOK));
    expect(cli(["apply", "book.xlsx", "book.json"], dir).json()).toMatchObject({ ok: true, created: true, written: true });
    expect(cli(["inspect", "book.xlsx"], dir).out.length).toBeGreaterThan(20);
    expect(cli(["lint", "book.xlsx"], dir).json()).toHaveProperty("findings");
  });

  it("names the right first operation when a non-pptx file is not created", () => {
    const dir = workspace();
    writeFileSync(join(dir, "x.json"), "[]");
    expect(cli(["apply", "new.xlsx", "x.json"], dir).err).toContain("workbook.create");
  });

  it("rejects unknown extensions", () => {
    const dir = workspace();
    writeFileSync(join(dir, "a.txt"), "x");
    const r = cli(["inspect", "a.txt"], dir);
    expect(r.code).toBe(2);
    expect(r.err).toContain(".docx");
  });

  it("describes docx and xlsx operations", () => {
    const dir = workspace();
    expect(JSON.stringify(cli(["describe", "ops", "--type", "docx"], dir).json())).toContain("doc.create");
    expect(JSON.stringify(cli(["describe", "ops", "--type", "xlsx"], dir).json())).toContain("workbook.create");
    expect(cli(["describe", "--type", "odt"], dir).code).toBe(2);
  });
});

describe("kontor lint --target google", () => {
  it("adds google/* findings for every file type and rejects other targets", () => {
    const dir = workspace();
    cli(["apply", "deck.pptx", "create.json"], dir);
    const plain = cli(["lint", "deck.pptx"], dir).json();
    const g = cli(["lint", "deck.pptx", "--target", "google"], dir).json();
    expect(g.findings.length).toBeGreaterThanOrEqual(plain.findings.length);
    expect(g.findings.every((f: { rule: string }) => typeof f.rule === "string")).toBe(true);
    writeFileSync(join(dir, "doc.json"), JSON.stringify([{ op: "doc.create", title: "M" }, { op: "paragraph.add", text: "x" }]));
    cli(["apply", "m.docx", "doc.json"], dir);
    expect(cli(["lint", "m.docx", "--target", "google"], dir).code).toBeLessThan(2);
    expect(cli(["lint", "deck.pptx", "--target", "word"], dir).code).toBe(2);
  });
});

describe("kontor export --pdf", () => {
  const PDF = new Uint8Array(Buffer.from("%PDF-1.4\n<< /Type /Page >> << /Type /Page >>\n%%EOF"));
  async function run(args: string[], cwd: string, converter?: PreviewConverter) {
    let out = "";
    let err = "";
    const io: CliIo = { out: (t) => (out += t + "\n"), err: (t) => (err += t + "\n"), cwd, stdin: () => "", ...(converter ? { converter } : {}) };
    const code = await mainAsync(args, io);
    return { code, out, err };
  }

  it("writes the PDF next to the file, or to -o", async () => {
    const dir = workspace();
    expect(main(["apply", "deck.pptx", "create.json"], { out: () => {}, err: () => {}, cwd: dir, stdin: () => "" })).toBe(0);
    const names: string[] = [];
    const fake: PreviewConverter = { render: async () => ({ pageCount: 0, pages: [] }), pdf: async (i) => (names.push(i.name), PDF) };
    const r = await run(["export", "deck.pptx", "--pdf"], dir, fake);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, pages: 2 });
    expect(readFileSync(join(dir, "deck.pdf"))).toEqual(Buffer.from(PDF));
    expect((await run(["export", "deck.pptx", "--pdf", "-o", "print.pdf"], dir, fake)).code).toBe(0);
    expect(existsSync(join(dir, "print.pdf"))).toBe(true);
    expect(names).toEqual(["deck.pptx", "deck.pptx"]);
  });

  it("rejects bad input and reports converter failures (negative)", async () => {
    const dir = workspace();
    const fake: PreviewConverter = { render: async () => ({ pageCount: 0, pages: [] }), pdf: async () => new Uint8Array([1, 2]) };
    expect((await run(["export", "missing.docx", "--pdf"], dir, fake)).code).toBe(2);
    expect((await run(["export", "create.json", "--pdf"], dir, fake)).code).toBe(2);
    expect(main(["apply", "deck.pptx", "create.json"], { out: () => {}, err: () => {}, cwd: dir, stdin: () => "" })).toBe(0);
    expect((await run(["export", "deck.pptx"], dir, fake)).code).toBe(2); // --pdf is required
    expect((await run(["export", "deck.pptx", "--pdf", "-o", "x.png"], dir, fake)).code).toBe(2);
    const bad = await run(["export", "deck.pptx", "--pdf"], dir, fake);
    expect(bad.code).toBe(1);
    expect(JSON.parse(bad.out).error.code).toBe("export_failed");
    expect(existsSync(join(dir, "deck.pdf"))).toBe(false);
    expect(main(["export", "deck.pptx", "--pdf"], { out: () => {}, err: () => {}, cwd: dir, stdin: () => "" })).toBe(2);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encodeJpeg, encodePng, type Raster } from "@kontor/images";
import { Deck, deckMetrics, lintDeck, viewShapes } from "../src/index.js";
import { slideSignature } from "../src/signature.js";
import { deckWith, run } from "./helpers.js";

// ── builders ─────────────────────────────────────────────────────────────────

type Op = Record<string, unknown>;

const titleOp = (title: string, extra: Op = {}): Op => ({ op: "shape.addText", placeholder: "title", text: title, x: 56, y: 60, w: 848, h: 60, size: 32, ...extra });
const textOp = (text: string, extra: Op = {}): Op => ({ op: "shape.addText", text, x: 56, y: 200, w: 500, h: 40, size: 20, ...extra });
/** A free slide with a title placeholder and extra shapes. */
const slide = (title: string, extra: Op[] = [], add: Op = {}): Op[] => [{ op: "slide.add", ...add }, titleOp(title), ...extra];
const make = (slides: Op[][], create: Op = {}): Deck => deckWith(slides.flat(), create);
const hits = (deck: Deck, rule: string, rules?: Record<string, Record<string, unknown>>) => lintDeck(deck, { only: [rule], ...(rules ? { rules } : {}) }).filter((f) => f.rule === rule);
const sev = (deck: Deck, rule: string, severity: string) => hits(deck, rule).filter((f) => f.severity === severity);

const raster = (w: number, h: number, pixel: (x: number, y: number) => [number, number, number]): Raster => {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
};
const uri = (bytes: Uint8Array, mime = "image/png") => `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
/** A smooth gradient: no content. */
const gradientPng = () => uri(encodePng(raster(96, 64, (x) => [40 + x, 60 + x, 120])));
/** Deterministic noise with structure: has content. */
const noisyJpeg = (base = 128) => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 90 - 45;
  return uri(encodeJpeg(raster(96, 64, (x, y) => [base + rnd() + ((x >> 3) & 1) * 30, base + rnd() - ((y >> 3) & 1) * 30, base + rnd()]), 95), "image/jpeg");
};
const flatPng = (rgb: [number, number, number]) => uri(encodePng(raster(48, 32, () => rgb)));
const pictureOp = (src: string, extra: Op = {}): Op => ({ op: "shape.addImage", src, x: 560, y: 160, w: 360, h: 240, ...extra });

const fiveTexts = (): Op[][] => [1, 2, 3, 4, 5].map((i) => slide(`Revenue grew in region ${i} this year`, [textOp("Body text.")]));

// ── V1 labels ────────────────────────────────────────────────────────────────

const kicker = (text: string, extra: Op = {}): Op => textOp(text, { x: 56, y: 28, w: 300, h: 20, size: 10.5, upper: true, tracking: 1.2, ...extra });

describe("kicker-overuse", () => {
  it("warns when many slides have a label and errors for slide-type words", () => {
    const deck = make([slide("Revenue grew in the south", [kicker("Timeline")]), slide("Costs fell in the north", [kicker("Highlights of Q3")]), slide("Plain slide without label")]);
    expect(sev(deck, "kicker-overuse", "warning")).toHaveLength(1);
    const errors = sev(deck, "kicker-overuse", "error");
    expect(errors.map((f) => f.slide)).toEqual([1]);
  });

  it("ignores trackers over three slides, status fields top right and unlabelled decks", () => {
    const tracked = make([1, 2, 3, 4].map((i) => slide(`Revenue grew in region ${i}`, [kicker("Chapter one")])));
    expect(hits(tracked, "kicker-overuse")).toEqual([]);
    const status = make([slide("Revenue grew in the south", [kicker("Draft", { x: 760, w: 140 })]), slide("Costs fell in the north")]);
    expect(hits(status, "kicker-overuse")).toEqual([]);
    expect(hits(make([slide("Revenue grew in the south")]), "kicker-overuse")).toEqual([]);
  });

  it("does not count lower-case captions without tracking", () => {
    const deck = make([slide("Revenue grew in the south", [textOp("Before: four ways", { x: 56, y: 28, w: 300, h: 20, size: 12 })])]);
    expect(hits(deck, "kicker-overuse")).toEqual([]);
  });
});

describe("kicker-ignored", () => {
  it("reports one info for a slide built with the deprecated kicker field", () => {
    const deck = deckWith([{ op: "slide.add", layout: "bullets", key: "a", content: { title: "Revenue grew in every region", bullets: ["One", "Two"], kicker: "Thesis" } }, { op: "slide.add", layout: "bullets", key: "b", content: { title: "Costs fell in every region", bullets: ["One", "Two"] } }]);
    const f = hits(deck, "kicker-ignored");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ slide: 1, severity: "info" });
    expect(f[0]!.fix).toContain("status");
  });
  it("is quiet without the field", () => {
    expect(hits(deckWith([{ op: "slide.add", layout: "bullets", content: { title: "Revenue grew in every region", bullets: ["One"] } }]), "kicker-ignored")).toEqual([]);
  });
});

describe("accent-phrase-overuse", () => {
  const two = (a: string, b: string): Op[] => [{ op: "slide.add" }, titleOp(undefined as never, { text: [{ runs: [a, { text: b, color: "#C0392B" }] }] })];
  it("warns from the second two-colored title, or above 40 % colored", () => {
    const deck = make([two("Revenue grew ", "faster than plan this year"), two("Costs fell ", "again")]);
    expect(hits(deck, "accent-phrase-overuse").map((f) => f.slide)).toEqual([2]);
    // One title with more than 40 % colored text warns on its own.
    expect(hits(make([[{ op: "slide.add" }, titleOp(undefined as never, { text: [{ runs: [{ text: "Revenue grew ", color: "#222222" }, { text: "faster than plan", color: "#C0392B" }] }] })]]), "accent-phrase-overuse")).toHaveLength(1);
  });
  it("accepts one small accent and one-color titles", () => {
    const deck = make([two("Revenue grew faster than planned in ", "Q3"), slide("Costs fell again in every region")]);
    expect(hits(deck, "accent-phrase-overuse")).toEqual([]);
  });
});

describe("kpi-row", () => {
  const big = (size = 60): Op[] => ["41 %", "3.2 M", "12"].map((t, i) => textOp(t, { x: 56 + i * 300, y: 200, w: 260, h: 90, size }));
  it("hints on the first row, warns on the second and when the source is missing", () => {
    const deck = make([slide("Three numbers", big()), slide("Three more", [...big(), textOp("Source: finance, Q3 2026", { y: 480, size: 12 })])]);
    const f = hits(deck, "kpi-row");
    expect(f.filter((x) => x.slide === 1).map((x) => x.severity).sort()).toEqual(["info", "warning"]);
    expect(f.filter((x) => x.slide === 2).map((x) => x.severity)).toEqual(["warning"]);
  });
  it("ignores small numbers and a single big number", () => {
    expect(hits(make([slide("Small", big(30))]), "kpi-row")).toEqual([]);
    expect(hits(make([slide("One", [textOp("41 %", { size: 96, h: 120 })])]), "kpi-row")).toEqual([]);
  });
});

const line = (y: number, width = 0.5): Op => ({ op: "shape.addShape", geometry: "line", from: { x: 56, y }, to: { x: 400, y }, line: { color: "#888888", width } });

describe("decor-lines", () => {
  it("warns for two hairlines on a slide", () => {
    expect(hits(make([slide("Revenue grew", [line(150), line(300)])]), "decor-lines").filter((f) => f.slide === 1)).toHaveLength(1);
    expect(hits(make([slide("Revenue grew", [line(150)])]), "decor-lines").filter((f) => f.slide === 1)).toEqual([]);
  });
  it("accepts 2 pt lines and a column head rule", () => {
    expect(hits(make([slide("Revenue grew", [line(150, 2), line(300, 3)])]), "decor-lines")).toEqual([]);
    const head = make([slide("Comparison", [textOp("Before", { x: 56, y: 150, h: 24 }), line(186), textOp("Four tools", { x: 56, y: 194, h: 24 }), textOp("After", { x: 480, y: 150, h: 24 }), { ...line(186), from: { x: 480, y: 186 }, to: { x: 800, y: 186 } }, textOp("One tool", { x: 480, y: 194, h: 24 })])]);
    expect(hits(head, "decor-lines")).toEqual([]);
  });
});

describe("card-grid", () => {
  const cards = (gap = 20, w = 200): Op[] => [0, 1, 2].map((i) => ({ op: "shape.addShape", x: 56 + i * (w + gap), y: 180, w, h: 160, fill: "#E8EEF5" }));
  it("hints on the first and second slide, warns from the third", () => {
    const deck = make([1, 2, 3].map((i) => slide(`Cards ${i}`, cards())));
    expect(hits(deck, "card-grid").map((f) => f.severity)).toEqual(["info", "info", "warning"]);
  });
  it("accepts unequal boxes and cards linked by connector lines", () => {
    const uneven = make([slide("Uneven", [{ op: "shape.addShape", x: 56, y: 180, w: 200, h: 160, fill: "#E8EEF5" }, { op: "shape.addShape", x: 300, y: 180, w: 300, h: 160, fill: "#E8EEF5" }, { op: "shape.addShape", x: 640, y: 180, w: 120, h: 160, fill: "#E8EEF5" }])]);
    expect(hits(uneven, "card-grid")).toEqual([]);
    const chain = make([slide("Chain", [...cards(), ...[0, 1].map((i) => ({ op: "shape.addShape", geometry: "line", from: { x: 256 + i * 220, y: 260 }, to: { x: 276 + i * 220, y: 260 }, line: { color: "#333333", width: 2 } }))])]);
    expect(hits(chain, "card-grid")).toEqual([]);
  });
});

describe("type-scale", () => {
  const sizes = (list: number[]): Op[] => list.map((s, i) => textOp("Twenty characters!!".padEnd(40, "x"), { size: s, y: 130 + i * 38, h: 36, w: 800 }));
  it("warns above 7 sizes in a present deck, not above 7 in a read deck", () => {
    const eight = [12, 14, 16, 18, 20, 24, 28, 32];
    expect(hits(make([slide("Many sizes", sizes(eight))]), "type-scale")).toHaveLength(1);
    const read = make([slide("Many sizes", sizes(eight))], { mode: "read" });
    expect(hits(read, "type-scale")).toEqual([]);
    expect(hits(make([slide("Many sizes", sizes([12, 14, 16, 18, 20, 24, 28, 32, 36]))], { mode: "read" }), "type-scale")).toHaveLength(1);
  });
  it("is configurable and ignores a single chapter numeral", () => {
    expect(hits(make([slide("Few", sizes([14, 18, 24]))]), "type-scale")).toEqual([]);
    expect(hits(make([slide("Few", sizes([14, 18, 24]))]), "type-scale", { "type-scale": { maxSizes: 2 } })).toHaveLength(1);
    const numeral = make([slide("Few", [...sizes([14, 18, 24, 28, 32, 36, 40]), textOp("02", { size: 120, h: 140 })])]);
    expect(hits(numeral, "type-scale")).toEqual([]);
  });
});

describe("layout-monotony and rhythm share the signature of the archetypes", () => {
  const same = (n: number): Op[][] => Array.from({ length: n }, (_, i) => slide(`Revenue grew in region ${i}`, [textOp("Body text.")]));
  it("warns on the 4th slide in a row with one signature; the rule uses slideSignature().key", () => {
    const deck = make(same(5));
    const keys = deck.slides().map((s) => slideSignature(s).key);
    expect(new Set(keys).size).toBe(1);
    const f = hits(deck, "layout-monotony");
    expect(f.map((x) => x.slide)).toContain(4);
    expect(f.find((x) => x.slide === 4)!.message).toContain(keys[0]);
    // A different signature breaks the run: a slide with a table is another kind.
    const mixed = make([...same(3), slide("Table", [{ op: "table.add", rows: [["A", "B"], ["1", "2"]], x: 56, y: 160, w: 500, h: 100 }]), ...same(2)]);
    const k = mixed.slides().map((s) => slideSignature(s).key);
    expect(k[3]).not.toBe(k[0]);
    expect(hits(mixed, "layout-monotony").filter((x) => x.slide !== undefined)).toEqual([]);
  });
  it("accepts a varied deck", () => {
    expect(hits(make(same(3)), "layout-monotony")).toEqual([]);
  });
  it("rhythm warns in present decks (info in read) for 7 content slides without a breather", () => {
    const deck = make(same(8));
    const f = hits(deck, "rhythm");
    expect(f.some((x) => x.slide === 7 && x.severity === "warning")).toBe(true);
    expect(hits(make(same(8), { mode: "read" }), "rhythm").every((x) => x.severity === "info")).toBe(true);
  });
  it("rhythm is quiet with breathers", () => {
    const ops: Op[][] = [];
    for (let i = 0; i < 3; i++) {
      ops.push(...same(2).map((s, k) => slide(`Distinct claim number ${i}${k} in this deck`, [textOp("Body text.")])));
      ops.push([{ op: "slide.add", layout: "section", content: { title: `Chapter ${i}` } }]);
    }
    const f = hits(make(ops), "rhythm");
    expect(f.filter((x) => x.slide !== undefined)).toEqual([]);
  });
});

// ── texts ────────────────────────────────────────────────────────────────────

describe("title-claim", () => {
  it("present: warns under 3 words, hints for verbless titles, accepts claims and questions", () => {
    const deck = make([slide("Overview"), slide("Stage times, before and after"), slide("What ships today"), slide("Revenue grew 12 percent"), slide("Why do we stay?")]);
    const f = hits(deck, "title-claim");
    expect(f.map((x) => [x.slide, x.severity])).toEqual([[1, "warning"], [2, "info"]]);
  });
  it("read: warns under 6 words or without a verb; skips statements and section titles", () => {
    const deck = make([slide("Revenue grew fast"), slide("The quarter in three figures for all regions"), slide("Revenue in the south grew faster than planned this year"), [{ op: "slide.add", layout: "statement", content: { statement: "Small." } }], [{ op: "slide.add", layout: "section", content: { title: "Chapter" } }]], { mode: "read" });
    expect(hits(deck, "title-claim").map((x) => [x.slide, x.severity])).toEqual([[1, "warning"], [2, "warning"]]);
  });
  it("knows German verbs", () => {
    const deck = make([slide("Der Umsatz stieg im Süden um zwölf Prozent")], { mode: "read" });
    expect(hits(deck, "title-claim")).toEqual([]);
  });
});

describe("title-pattern", () => {
  it("hints from the second hit", () => {
    const deck = make([slide("Three rules for removing things"), slide("Faster deploys, quieter nights"), slide("Revenue grew in the south")]);
    const f = hits(deck, "title-pattern");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ slide: 2, severity: "info" });
  });
  it("is quiet for one hit and for sentences", () => {
    expect(hits(make([slide("Three rules for removing things"), slide("Revenue grew in the south")]), "title-pattern")).toEqual([]);
  });
});

describe("title-lines", () => {
  it("warns for a title of three lines", () => {
    const long = "Revenue in the southern regions grew faster than planned because every team shipped its work earlier than the quarter before";
    const deck = make([[{ op: "slide.add" }, titleOp(long, { w: 420, h: 200, size: 36 })]]);
    expect(hits(deck, "title-lines")).toHaveLength(1);
  });
  it("accepts a short title", () => {
    expect(hits(make([slide("Revenue grew in the south")]), "title-lines")).toEqual([]);
  });
});

describe("closing-cliche", () => {
  it("hints when the last slide says Questions? or Danke", () => {
    expect(hits(make([slide("Revenue grew in the south"), slide("Questions?")]), "closing-cliche")).toHaveLength(1);
    expect(hits(make([slide("Danke für Ihre Aufmerksamkeit")]), "closing-cliche")).toHaveLength(1);
  });
  it("accepts a closing with a message", () => {
    expect(hits(make([slide("Questions?"), slide("Sign the order by Friday to keep the price")]), "closing-cliche")).toEqual([]);
  });
});

describe("missing-source", () => {
  const chart = (): Op => ({ op: "chart.add", type: "column", categories: ["A", "B"], series: [{ name: "S", values: [3, 5] }], x: 56, y: 140, w: 600, h: 300 });
  it("info in present decks, warning in read decks", () => {
    expect(hits(make([slide("Revenue grew in the south", [chart()])]), "missing-source").map((f) => f.severity)).toEqual(["info"]);
    expect(hits(make([slide("Revenue grew in the south", [chart()])], { mode: "read" }), "missing-source").map((f) => f.severity)).toEqual(["warning"]);
  });
  it("accepts a source line", () => {
    expect(hits(make([slide("Revenue grew in the south", [chart(), textOp("Source: finance, Q3 2026", { y: 480, size: 12 })])]), "missing-source")).toEqual([]);
  });
});

describe("stock-phrases (extended)", () => {
  it("finds German phrases, staccato triples, comma-triple titles and unspaced dashes in titles", () => {
    const deck = make([
      slide("Eine ganzheitliche Lösung für alle", [textOp("Unser maßgeschneiderter Ansatz.")]),
      slide("Questions, objections, things we should not remove", [textOp("Open a deck. Change one thing. Diff the file.")]),
      slide("AI is in the planning room—but it is not ready"),
    ]);
    const f = hits(deck, "stock-phrases");
    expect(f.some((x) => x.slide === 1 && x.severity === "warning")).toBe(true);
    expect(f.some((x) => x.slide === 2 && x.severity === "info" && /staccato/.test(x.message))).toBe(true);
    expect(f.some((x) => x.slide === 2 && x.severity === "info" && /list of three/.test(x.message))).toBe(true);
    expect(f.some((x) => x.slide === 3 && /dash/.test(x.message))).toBe(true);
  });
  it("accepts normal sentences, number ranges and spaced dashes", () => {
    const deck = make([slide("Revenue 2020–2024 grew by a third", [textOp("We opened two offices. Both are profitable and growing.")]), slide("Revenue grew – and costs fell")]);
    expect(hits(deck, "stock-phrases")).toEqual([]);
  });
});

describe("title-placeholder", () => {
  it("warns for a slide whose title is a free text box", () => {
    const deck = make([[{ op: "slide.add" }, textOp("Revenue grew in the south", { size: 32, y: 60 })]]);
    expect(hits(deck, "title-placeholder").map((f) => f.severity)).toEqual(["warning"]);
  });
  it("is quiet with a title placeholder", () => {
    expect(hits(make([slide("Revenue grew in the south")]), "title-placeholder")).toEqual([]);
  });
});

describe("archetype-bingo", () => {
  const bingo = (): Op[][] => [
    [{ op: "slide.add", layout: "kpi", content: { title: "Numbers that matter this year", items: [{ value: "41 %", label: "a" }, { value: "3.2 M", label: "b" }, { value: "12", label: "c" }], source: "Source: finance" } }],
    [{ op: "slide.add", layout: "timeline", content: { title: "Releases over the year", items: [{ label: "Q1", title: "A" }, { label: "Q2", title: "B" }, { label: "Q3", title: "C" }], source: "Source: plan" } }],
    [{ op: "slide.add", layout: "quote", content: { quote: "It simply works for us every day.", author: "A customer" } }],
    [{ op: "slide.add", layout: "closing", content: { title: "Thank you" } }],
  ];
  it("hints for a short deck with four of the five stock types", () => {
    expect(hits(deckWith(bingo().flat()), "archetype-bingo")).toHaveLength(1);
  });
  it("is quiet for two types", () => {
    expect(hits(deckWith(bingo().slice(0, 2).flat()), "archetype-bingo")).toEqual([]);
  });
});

describe("evidence-ratio", () => {
  it("warns when under 20 % of the content slides show evidence", () => {
    expect(hits(make(fiveTexts()), "evidence-ratio")).toHaveLength(1);
  });
  it("accepts decks with charts or tables; a placeholder picture does not count", () => {
    const withTables = make(fiveTexts().map((s, i) => (i < 3 ? [...s, { op: "table.add", rows: [["A", "B"], ["1", "2"]], x: 56, y: 280, w: 400, h: 100 }] : s)));
    expect(hits(withTables, "evidence-ratio")).toEqual([]);
    const gradient = make(fiveTexts().map((s) => [...s, pictureOp(gradientPng())]));
    expect(hits(gradient, "evidence-ratio")).toHaveLength(1);
    const photos = make(fiveTexts().map((s, i) => (i < 2 ? [...s, pictureOp(noisyJpeg(), { x: 100 + i * 150 })] : s)));
    expect(hits(photos, "evidence-ratio")).toEqual([]);
  });
});

// ── structure and fonts ──────────────────────────────────────────────────────

describe("color-count", () => {
  it("warns above 2 colorful hues on one slide", () => {
    const deck = make([slide("Revenue grew in the south", [textOp("Red", { color: "#C0392B" }), textOp("Green", { color: "#1E8449", y: 250 }), textOp("Blue", { color: "#1F4FD8", y: 300 })])]);
    expect(hits(deck, "color-count")).toHaveLength(1);
  });
  it("accepts one accent in several tints plus greys", () => {
    const deck = make([slide("Revenue grew in the south", [textOp("Red", { color: "#C0392B" }), textOp("Light red", { color: "#E6A199", y: 250 }), textOp("Grey", { color: "#555555", y: 300 })])]);
    expect(hits(deck, "color-count")).toEqual([]);
  });
});

describe("font-target", () => {
  it("warns for a Microsoft cloud font in a portable deck", () => {
    const deck = make([slide("Revenue grew in the south", [textOp("Hello", { font: "Aptos" })])]);
    expect(hits(deck, "font-target")).toHaveLength(1);
  });
  it("accepts portable fonts, and cloud fonts in a microsoft deck", () => {
    expect(hits(make([slide("Revenue grew in the south", [textOp("Hello", { font: "Arial" })])]), "font-target")).toEqual([]);
    expect(hits(make([slide("Revenue grew in the south", [textOp("Hello", { font: "Aptos" })])], { theme: { base: "swiss", target: "microsoft" } }), "font-target")).toEqual([]);
  });
});

describe("ghost-unresolved", () => {
  it("is an error for every placeholder left by deck.outline", () => {
    const deck = deckWith([{ op: "deck.outline", message: "Switching saves money", title: "Switching saves money", sections: [{ claim: "Costs fall", slides: [{ claim: "Costs fell by a third in the first year" }, { claim: "Support tickets halved" }] }] }]);
    const f = hits(deck, "ghost-unresolved");
    expect(f).toHaveLength(2);
    expect(f.every((x) => x.severity === "error")).toBe(true);
  });
  it("is quiet for a normal deck", () => {
    expect(hits(make([slide("Revenue grew in the south")]), "ghost-unresolved")).toEqual([]);
  });
});

// ── mode-aware limits and the extended old rules ─────────────────────────────

describe("min-font-size and text-density by mode", () => {
  const body = (size: number, y = 200): Op => textOp("Small text", { size, y });
  it("present 14 pt, read 10 pt, footer zone 11 / 8 pt", () => {
    expect(hits(make([slide("Revenue grew", [body(12)])]), "min-font-size")).toHaveLength(1);
    expect(hits(make([slide("Revenue grew", [body(12)])], { mode: "read" }), "min-font-size")).toEqual([]);
    expect(hits(make([slide("Revenue grew", [body(9)])], { mode: "read" }), "min-font-size")).toHaveLength(1);
    expect(hits(make([slide("Revenue grew", [body(11, 500)])]), "min-font-size")).toEqual([]);
    expect(hits(make([slide("Revenue grew", [body(10, 500)])]), "min-font-size")).toHaveLength(1);
    expect(hits(make([slide("Revenue grew", [body(8, 500)])], { mode: "read" }), "min-font-size")).toEqual([]);
  });
  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
  it("text-density: present above 60 words, read above 260; note-size text and footers do not count", () => {
    const text = (n: number, extra: Op = {}) => textOp(words(n), { w: 800, h: 300, ...extra });
    expect(sev(make([slide("Revenue grew", [text(65)])]), "text-density", "warning")).toHaveLength(1);
    expect(sev(make([slide("Revenue grew", [text(65)])], { mode: "read" }), "text-density", "warning")).toEqual([]);
    expect(sev(make([slide("Revenue grew", [text(270)])], { mode: "read" }), "text-density", "warning")).toHaveLength(1);
    expect(sev(make([slide("Revenue grew", [text(65, { size: 11 })])]), "text-density", "warning")).toEqual([]);
    expect(sev(make([slide("Revenue grew", [text(65, { y: 480, h: 40 })])]), "text-density", "warning")).toEqual([]);
  });
});

describe("contrast on pictures", () => {
  const onPicture = (pic: string, extra: Op[] = [], color = "#FFFFFF"): Deck => make([slide("Title", [pictureOp(pic, { x: 0, y: 0, w: 960, h: 540 }), ...extra, textOp("Caption on the picture", { x: 100, y: 300, w: 400, h: 40, size: 24, color })])]);
  const light = () => uri(encodePng(raster(64, 48, (x, y) => [215 + ((x * 7 + y * 3) % 30), 215 + ((x * 3 + y * 5) % 30), 215])));
  const dark = () => uri(encodePng(raster(64, 48, (x, y) => [20 + ((x * 7 + y * 3) % 20), 20, 25 + ((x + y) % 20)])));
  it("flags white text on a bright picture and accepts it on a dark one", () => {
    expect(hits(onPicture(light()), "contrast").some((f) => /Caption|kt:/.test(f.message))).toBe(true);
    expect(hits(onPicture(dark()), "contrast")).toEqual([]);
  });
  it("a dark scrim between picture and text fixes it", () => {
    const scrim: Op = { op: "shape.addShape", x: 0, y: 260, w: 960, h: 200, fill: { color: "#000000", alpha: 0.85 } };
    expect(hits(onPicture(light(), [scrim]), "contrast")).toEqual([]);
  });
  it("exempts the quiet chapter numeral of a section slide", () => {
    const deck = deckWith([{ op: "slide.add", layout: "section", content: { title: "Chapter two", number: "02" } }]);
    expect(hits(deck, "contrast").filter((f) => /number/.test(f.target ?? ""))).toEqual([]);
  });
});

describe("off-slide for pictures", () => {
  it("tolerates a bleed of up to 40 % and warns beyond", () => {
    const bleed = make([slide("Revenue grew", [pictureOp(noisyJpeg(), { x: 700, y: 100, w: 360, h: 240 })])]);
    expect(hits(bleed, "off-slide")).toEqual([]);
    const far = make([slide("Revenue grew", [pictureOp(noisyJpeg(), { x: 800, y: 100, w: 360, h: 240 })])]);
    expect(hits(far, "off-slide")).toHaveLength(1);
  });
});

// ── pictures and icons ───────────────────────────────────────────────────────

describe("placeholder-image", () => {
  it("is an error for a gradient and accepts a structured picture", () => {
    const f = hits(make([slide("Revenue grew", [pictureOp(gradientPng())])]), "placeholder-image");
    expect(f).toHaveLength(1);
    expect(f[0]!.severity).toBe("error");
    expect(hits(make([slide("Revenue grew", [pictureOp(noisyJpeg())])]), "placeholder-image")).toEqual([]);
  });
});

describe("image-layout-monotony", () => {
  it("warns when more than 3 slides carry the picture in the same place", () => {
    const deck = make([1, 2, 3, 4].map((i) => slide(`Revenue grew ${i}`, [pictureOp(noisyJpeg())])));
    expect(hits(deck, "image-layout-monotony")).toHaveLength(1);
  });
  it("accepts varying positions", () => {
    const deck = make([1, 2, 3, 4].map((i) => slide(`Revenue grew ${i}`, [pictureOp(noisyJpeg(), { x: 40 + i * 150 })])));
    expect(hits(deck, "image-layout-monotony")).toEqual([]);
  });
});

describe("image-attribution", () => {
  const withCredit = (inNotes: boolean) => {
    const deck = make([slide("Revenue grew", [pictureOp(noisyJpeg())]), slide("Other")]);
    const pic = viewShapes(deck.slide(1)).find((v) => v.image)!;
    deck.setCredit(pic.image!.part, { text: "Photo by A. Writer on Example", license: "CC BY 4.0", attributionRequired: true });
    if (inNotes) run(deck, [{ op: "slide.setNotes", slide: 1, text: "Photo by A. Writer on Example" }]);
    return deck;
  };
  it("warns when the credit appears nowhere", () => {
    expect(hits(withCredit(false), "image-attribution")).toHaveLength(1);
  });
  it("accepts a credit in the notes or on a slide", () => {
    expect(hits(withCredit(true), "image-attribution")).toEqual([]);
    const deck = withCredit(false);
    run(deck, [{ op: "shape.addText", slide: 2, text: "Photo by A. Writer on Example", x: 56, y: 400, w: 500, h: 30, size: 14 }]);
    expect(hits(deck, "image-attribution")).toEqual([]);
  });
});

describe("icon-overuse", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5v14"/></svg>';
  const icon = (x: number, y: number): Op => ({ op: "shape.addIcon", svg, x, y, w: 32 });
  it("warns when more than 30 % of the slides carry icons, and hints for two icon rows", () => {
    const deck = make([slide("One", [icon(60, 200), icon(140, 200)]), slide("Two", [icon(60, 200)]), slide("Three", [icon(60, 200), icon(140, 200), icon(60, 300), icon(140, 300)]), slide("Four"), slide("Five")]);
    expect(sev(deck, "icon-overuse", "warning")).toHaveLength(1);
    expect(sev(deck, "icon-overuse", "info").map((f) => f.slide)).toEqual([3]);
  });
  it("accepts a deck with few icons", () => {
    const deck = make([slide("One", [icon(60, 200), icon(140, 200)]), slide("Two"), slide("Three"), slide("Four"), slide("Five")]);
    expect(hits(deck, "icon-overuse")).toEqual([]);
  });
});

// ── animation and transitions ────────────────────────────────────────────────

const animated = (effects: Op[], n = 1): Op[][] => Array.from({ length: n }, (_, i) => slide(`Revenue grew ${i}`, [textOp("A", { id: `a${i}` }), ...effects.map((e) => ({ op: "anim.add", id: `kt:a${i}`, ...e }))]));

describe("anim rules", () => {
  it("anim-uniform: warns when over 80 % of more than 8 effects are the same fade", () => {
    const deck = make(animated([{ effect: "fade" }, { effect: "fade", trigger: "withPrevious" }, { effect: "fade", trigger: "withPrevious" }], 4));
    expect(hits(deck, "anim-uniform")).toHaveLength(1);
    expect(hits(make(animated([{ effect: "fade" }, { effect: "fade", trigger: "withPrevious" }], 3)), "anim-uniform")).toEqual([]);
    expect(hits(make(animated([{ effect: "fade" }, { effect: "fly", trigger: "withPrevious" }, { effect: "wipe", trigger: "withPrevious" }], 4)), "anim-uniform")).toEqual([]);
  });
  it("anim-easing: hints for moving effects without decel", () => {
    expect(hits(make(animated([{ effect: "fly", direction: "left" }])), "anim-easing")).toHaveLength(1);
    expect(hits(make(animated([{ effect: "path" }])), "anim-easing")).toEqual([]);
  });
  it("anim-clicks: warns above 2 clicks per slide, quiet for automatic effects; every click in read decks", () => {
    expect(hits(make(animated([{ effect: "fade" }, { effect: "fade" }, { effect: "fade" }])), "anim-clicks").length).toBeGreaterThan(0);
    expect(hits(make(animated([{ effect: "fade", trigger: "withPrevious" }, { effect: "fade", trigger: "afterPrevious" }])), "anim-clicks")).toEqual([]);
    const readDeck = make(animated([{ effect: "fade" }]), { mode: "read" });
    expect(hits(readDeck, "anim-clicks").every((f) => f.severity === "warning")).toBe(true);
    expect(hits(readDeck, "anim-clicks")).toHaveLength(1);
  });
  it("anim-timing: hints for many durations and for slow appearances", () => {
    const f = hits(make(animated([{ effect: "fade", duration: 400 }, { effect: "fade", duration: 450, trigger: "withPrevious" }, { effect: "fade", duration: 600, trigger: "withPrevious" }, { effect: "fade", duration: 1200, trigger: "withPrevious" }])), "anim-timing");
    expect(f.length).toBeGreaterThanOrEqual(2);
    expect(hits(make(animated([{ effect: "fade", duration: 500 }, { effect: "fade", duration: 500, trigger: "withPrevious" }])), "anim-timing")).toEqual([]);
  });
  it("anim-gimmick: hints for spin and for odd transitions", () => {
    expect(hits(make(animated([{ effect: "spin" }])), "anim-gimmick")).toHaveLength(1);
    expect(hits(make(animated([{ effect: "fade" }])), "anim-gimmick")).toEqual([]);
  });
  it("anim-read: hints for appearances in read decks only", () => {
    expect(hits(make(animated([{ effect: "fade" }]), { mode: "read" }), "anim-read")).toHaveLength(1);
    expect(hits(make(animated([{ effect: "fade" }])), "anim-read")).toEqual([]);
  });
});

describe("transition-mix", () => {
  const tr = (type: string): Op => ({ op: "slide.setTransition", type });
  it("warns for two types besides morph and cut", () => {
    const deck = make([slide("A claim of ours"), [...slide("B claim of ours"), tr("fade")], [...slide("C claim of ours"), tr("push")]]);
    expect(hits(deck, "transition-mix")).toHaveLength(1);
  });
  it("accepts fade with morph and cut", () => {
    const deck = make([slide("A claim of ours"), [...slide("B claim of ours"), tr("fade")], [...slide("C claim of ours"), tr("morph")], [...slide("D claim of ours"), tr("cut")]]);
    expect(hits(deck, "transition-mix")).toEqual([]);
  });
});

describe("morph-start-state", () => {
  const bars = (heights: number[]): Op[] => heights.map((h, i) => ({ op: "shape.addShape", morphKey: `bar${i}`, x: 100 + i * 120, y: 460 - h, w: 80, h, fill: "#1F4FD8" }));
  it("warns when the bars of the start state are almost invisible", () => {
    const deck = make([slide("Before the change", bars([4, 4, 4, 4])), [...slide("After the change", bars([200, 300, 250, 280])), { op: "slide.setTransition", type: "morph" }]]);
    expect(hits(deck, "morph-start-state").map((f) => f.slide)).toEqual([1]);
  });
  it("accepts a readable start state", () => {
    const deck = make([slide("Before the change", bars([150, 160, 170, 180])), [...slide("After the change", bars([200, 300, 250, 280])), { op: "slide.setTransition", type: "morph" }]]);
    expect(hits(deck, "morph-start-state")).toEqual([]);
  });
});

// ── the four audited decks ───────────────────────────────────────────────────

const FIXTURES = ["editorial", "swiss", "midnight", "terra"] as const;
const open = (name: string) => Deck.open(readFileSync(new URL(`./fixtures/phase1/demo-${name}.pptx`, import.meta.url)));
const decks = Object.fromEntries(FIXTURES.map((n) => [n, open(n)])) as Record<(typeof FIXTURES)[number], Deck>;
const findings = Object.fromEntries(FIXTURES.map((n) => [n, lintDeck(decks[n])])) as Record<(typeof FIXTURES)[number], ReturnType<typeof lintDeck>>;
const metrics = Object.fromEntries(FIXTURES.map((n) => [n, deckMetrics(decks[n])])) as Record<(typeof FIXTURES)[number], ReturnType<typeof deckMetrics>>;
const count = (n: (typeof FIXTURES)[number], rule: string) => findings[n].filter((f) => f.rule === rule).length;
const sum = (pick: (m: (typeof metrics)[(typeof FIXTURES)[number]]) => number) => FIXTURES.reduce((s, n) => s + pick(metrics[n]), 0);

describe("the four phase 1 demo decks report the audited findings", () => {
  it("labels: kicker-overuse fires in each deck", () => {
    for (const n of FIXTURES) expect(count(n, "kicker-overuse"), n).toBeGreaterThan(0);
    // The audit counted 31 shapes named .kicker. 30 are rendered labels (capitals, tracked); the 31st
    // (demo-swiss slide 6) is a lower-case 12.5 pt caption, which is not a label by definition.
    expect(metrics.editorial.labelSlides).toBe(8);
    expect(metrics.midnight.labelSlides).toBe(10);
    expect(metrics.swiss.labelSlides).toBe(8);
    expect(metrics.terra.labelSlides).toBe(4);
    let named = 0;
    for (const n of FIXTURES) for (const s of decks[n].slides()) if (viewShapes(s).some((v) => v.ref.id?.endsWith(".kicker"))) named++;
    expect(named).toBe(31);
  });
  it("animation: 64 of 68 effects are fade without motion, 30 wait for a click", () => {
    expect(sum((m) => m.effects)).toBe(68);
    expect(sum((m) => m.fadeOnly)).toBeGreaterThanOrEqual(64);
    expect(sum((m) => m.clickEffects)).toBeGreaterThanOrEqual(30);
    expect(sum((m) => m.motionWithDecel)).toBe(0);
    for (const n of FIXTURES) {
      expect(count(n, "anim-uniform"), n).toBe(1);
    }
    // Clicks are spread thinly in editorial (8 on 8 slides); swiss and midnight break the limits.
    expect(count("swiss", "anim-clicks")).toBeGreaterThan(0);
    expect(count("midnight", "anim-clicks")).toBeGreaterThan(0);
  });
  it("structure: 45 slides without a title placeholder", () => {
    expect(sum((m) => m.slides)).toBe(45);
    expect(sum((m) => m.titleFindings)).toBe(45);
    expect(FIXTURES.reduce((s, n) => s + count(n, "title-placeholder"), 0)).toBe(45);
  });
  it("transitions: editorial and swiss mix types, midnight and terra do not", () => {
    expect(count("editorial", "transition-mix")).toBe(1);
    expect(count("swiss", "transition-mix")).toBe(1);
    expect(count("midnight", "transition-mix")).toBe(0);
    expect(count("terra", "transition-mix")).toBe(0);
  });
  it("type-scale fires for editorial; pictures are placeholders; kpi-row everywhere; closing-cliche in three", () => {
    expect(count("editorial", "type-scale")).toBe(1);
    expect(metrics.editorial.fontSizes.length).toBeGreaterThan(7);
    expect(FIXTURES.reduce((s, n) => s + count(n, "placeholder-image"), 0)).toBe(8);
    for (const n of FIXTURES) expect(count(n, "kpi-row"), n).toBeGreaterThan(0);
    expect(FIXTURES.filter((n) => count(n, "closing-cliche") > 0)).toEqual(["editorial", "midnight", "terra"]);
  });
  it("evidence is scarce and the morph of demo-swiss starts from nearly empty bars", () => {
    for (const n of FIXTURES) expect(count(n, "evidence-ratio"), n).toBe(1);
    expect(findings.swiss.some((f) => f.rule === "morph-start-state" && f.slide === 6)).toBe(true);
  });
});

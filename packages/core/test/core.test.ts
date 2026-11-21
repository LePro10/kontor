import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  KontorError, OpRegistry, contrastRatio, countWords, defineOp, deriveTheme, execute, findStockPhrases, getTheme, gridColumns,
  hashSeed, layoutRuns, listThemes, measureText, metricsQuality, mix, naturalLineHeight, normalizeHex, ptToEmu, runLint,
  seededRandom, startsWithEmoji, textWidthPt, type LintRule,
} from "../src/index.js";

class Doc {
  items: string[] = [];
  snapshot() {
    return [...this.items];
  }
  restore(s: unknown) {
    this.items = s as string[];
  }
}

const registry = new OpRegistry<Doc>().register(
  defineOp({
    name: "item.add",
    description: "Add an item",
    schema: z.strictObject({ id: z.string(), loud: z.boolean().default(false) }),
    apply(ctx, a) {
      if (ctx.doc.items.includes(a.id)) throw new KontorError("duplicate_id", `id ${a.id} already exists`, "Pick another id.");
      if (a.loud) ctx.warn("loud items are discouraged");
      ctx.doc.items.push(a.id);
      return { count: ctx.doc.items.length };
    },
  }),
  defineOp({
    name: "item.remove",
    description: "Remove an item",
    schema: z.strictObject({ id: z.string() }),
    apply(ctx, a) {
      const i = ctx.doc.items.indexOf(a.id);
      if (i < 0) throw new KontorError("not_found", `id ${a.id} not found; existing ids: ${ctx.doc.items.join(", ")}`);
      ctx.doc.items.splice(i, 1);
    },
  }),
);

describe("execute", () => {
  it("applies operations in order and collects results and warnings", () => {
    const doc = new Doc();
    const res = execute(doc, [{ op: "item.add", id: "a" }, { op: "item.add", id: "b", loud: true }, { op: "item.remove", id: "a" }], registry);
    expect(res.ok).toBe(true);
    expect(doc.items).toEqual(["b"]);
    expect(res.results).toEqual([{ index: 0, op: "item.add", result: { count: 1 } }, { index: 1, op: "item.add", result: { count: 2 } }, { index: 2, op: "item.remove" }]);
    expect(res.warnings).toEqual([{ index: 1, op: "item.add", message: "loud items are discouraged" }]);
  });

  it("rolls back the whole batch and explains the failure", () => {
    const doc = new Doc();
    doc.items = ["x"];
    const res = execute(doc, [{ op: "item.add", id: "a" }, { op: "item.remove", id: "nope" }], registry);
    expect(res.ok).toBe(false);
    expect(doc.items).toEqual(["x"]);
    expect(res.error).toMatchObject({ index: 1, op: "item.remove", code: "not_found" });
    expect(res.error!.message).toBe("op[1] item.remove: id nope not found; existing ids: x, a");
    expect(res.error!.hint).toContain("rolled back");
  });

  it("keeps earlier operations when atomic is off", () => {
    const doc = new Doc();
    const res = execute(doc, [{ op: "item.add", id: "a" }, { op: "item.add", id: "a" }], registry, { atomic: false });
    expect(res.ok).toBe(false);
    expect(doc.items).toEqual(["a"]);
    expect(res.results).toHaveLength(1);
    expect(res.error).toMatchObject({ code: "duplicate_id", hint: "Pick another id." });
  });

  it("reports schema violations, unknown keys and unknown ops precisely", () => {
    const doc = new Doc();
    const bad = execute(doc, [{ op: "item.add", id: 5 }], registry);
    expect(bad.error).toMatchObject({ code: "invalid_args" });
    expect(bad.error!.message).toMatch(/^op\[0\] item\.add: id: /);
    expect(execute(doc, [{ op: "item.add", id: "a", colour: "red" }], registry).error!.message).toMatch(/colour/);
    const unknown = execute(doc, [{ op: "item.explode" }], registry);
    expect(unknown.error).toMatchObject({ code: "unknown_op" });
    expect(unknown.error!.hint).toContain("item.add");
    expect(execute(doc, [42], registry).error).toMatchObject({ code: "invalid_op" });
    expect(execute(doc, "nope" as unknown as unknown[], registry).error).toMatchObject({ code: "invalid_batch" });
  });

  it("describes operations as JSON Schema", () => {
    const d = registry.describe();
    expect(d.map((x) => x.op)).toEqual(["item.add", "item.remove"]);
    expect(d[0]!.args).toMatchObject({ type: "object", properties: { id: { type: "string" } } });
    expect(registry.operationSchema().safeParse({ op: "item.add", id: "q" }).success).toBe(true);
  });
});

describe("font metrics", () => {
  it("measures heavy display faces on the safe side of the real font", () => {
    // Real widths (Arial Black / Impact TTF via Pillow): "243 Erdtage" at 80 pt = 529 pt; "Erde" at 88 pt = 220 pt.
    expect(textWidthPt("243 Erdtage", "Arial Black", 80)).toBeGreaterThanOrEqual(529);
    expect(textWidthPt("243 Erdtage", "Arial Black", 80)).toBeLessThan(529 * 1.06);
    expect(textWidthPt("Erde", "Arial Black", 88)).toBeGreaterThanOrEqual(220);
    expect(textWidthPt("Erde", "Impact", 88)).toBeLessThan(textWidthPt("Erde", "Arial Black", 88));
    expect(naturalLineHeight("Arial Black")).toBeCloseTo(1.41, 2);
    expect(metricsQuality("Arial Black")).toBe("approximate");
  });

  it("matches known advance widths of the metric-compatible fonts", () => {
    // Arial: H=1479, e=1139, l=455, o=1139, space=569, W=1933, r=682, d=1139 (units per 2048 em)
    const units = 1479 + 1139 + 455 + 455 + 1139 + 569 + 1933 + 1139 + 682 + 455 + 1139;
    expect(textWidthPt("Hello World", "Arial", 10)).toBeCloseTo((units / 2048) * 10, 5);
    expect(textWidthPt("Hello World", { family: "Arial", bold: true }, 10)).toBeGreaterThan(textWidthPt("Hello World", "Arial", 10));
    expect(textWidthPt("Hello", "Calibri", 20)).toBeLessThan(textWidthPt("Hello", "Georgia", 20));
    expect(textWidthPt("ab", "Arial", 10, 2) - textWidthPt("ab", "Arial", 10)).toBeCloseTo(4, 5);
    expect(metricsQuality("Georgia")).toBe("exact");
    expect(metricsQuality("Comic Sans MS")).toBe("approximate");
    expect(naturalLineHeight("Calibri")).toBeCloseTo(1.22, 2);
    expect(naturalLineHeight("Arial")).toBeCloseTo(1.15, 2);
  });

  it("wraps words, honours explicit breaks and reports height", () => {
    const one = measureText("Hello World", "Arial", 10, ptToEmu(100));
    expect(one.lines).toEqual(["Hello World"]);
    expect(one.heightEmu / 12700).toBeCloseTo(11.5, 1);
    const two = measureText("Hello World", "Arial", 10, ptToEmu(40));
    expect(two.lines).toEqual(["Hello", "World"]);
    expect(two.heightEmu / 12700).toBeCloseTo(23, 1);
    expect(two.widthEmu).toBeLessThanOrEqual(ptToEmu(40));
    expect(measureText("a\n\nb", "Arial", 10, ptToEmu(100)).lineCount).toBe(3);
    expect(measureText("well-known fact", "Arial", 10, ptToEmu(30)).lines).toEqual(["well-", "known", "fact"]);
    const spaced = measureText("Hello World", "Arial", 10, ptToEmu(100), { lineHeight: 1.5 });
    expect(spaced.heightEmu / 12700).toBeCloseTo(17.25, 1);
    expect(measureText("x", "Wingdings", 10, ptToEmu(100)).exact).toBe(false);
  });

  it("splits words that are longer than the line", () => {
    const m = measureText("Donaudampfschifffahrtsgesellschaft", "Arial", 20, ptToEmu(120));
    expect(m.lineCount).toBeGreaterThan(2);
    expect(m.lines.join("")).toBe("Donaudampfschifffahrtsgesellschaft");
    expect(m.widthEmu).toBeLessThanOrEqual(ptToEmu(120));
  });

  it("lays out mixed runs using the tallest run per line", () => {
    const lines = layoutRuns([{ text: "Big ", family: "Arial", sizePt: 40 }, { text: "and small text that wraps", family: "Arial", sizePt: 10 }], 150);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]!.heightPt).toBeCloseTo(46, 1);
    expect(lines[lines.length - 1]!.heightPt).toBeCloseTo(11.5, 1);
  });
});

describe("themes", () => {
  it("ships at least four distinct themes with readable role colors", () => {
    const themes = listThemes();
    expect(themes.length).toBeGreaterThanOrEqual(4);
    // editorial-paper shares its fonts with editorial and several themes share a white page, so only require variety
    expect(new Set(themes.map((t) => t.name)).size).toBe(themes.length);
    expect(new Set(themes.map((t) => `${t.fonts.heading}/${t.fonts.body}`)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(themes.map((t) => t.colors.bg)).size).toBeGreaterThanOrEqual(4);
    for (const t of themes) {
      expect(contrastRatio(t.colors.text, t.colors.bg), `${t.name} text`).toBeGreaterThan(12);
      expect(contrastRatio(t.colors.muted, t.colors.bg), `${t.name} muted`).toBeGreaterThan(4.5);
      expect(contrastRatio(t.colors.muted, t.colors.surface), `${t.name} muted/surface`).toBeGreaterThan(4.5);
      expect(contrastRatio(t.colors.accent1, t.colors.bg), `${t.name} accent`).toBeGreaterThan(4.5);
      for (const f of [t.fonts.heading, t.fonts.body]) expect(metricsQuality(f), `${t.name} ${f}`).toBe("exact");
      expect(t.dark).toBe(contrastRatio(t.colors.bg, "#000000") < contrastRatio(t.colors.bg, "#FFFFFF"));
    }
  });

  it("derives brand variants and grid boxes, and seeds are deterministic", () => {
    const brand = deriveTheme(getTheme("swiss")!, { colors: { accent1: "#0055FF" } });
    expect(brand.colors.accent1).toBe("#0055FF");
    expect(brand.colors.text).toBe("#111111");
    const g = getTheme("swiss")!.grid;
    const { marginX, gutter } = g;
    expect(marginX).toBe(64);
    const full = gridColumns(g, 960, 1, 12);
    expect(full).toEqual({ x: marginX, w: 960 - 2 * marginX });
    const half = gridColumns(g, 960, 7, 6);
    expect(half.x + half.w).toBeCloseTo(960 - marginX, 6);
    expect(gridColumns(g, 960, 1, 6).w).toBeCloseTo((960 - 2 * marginX - gutter) / 2, 6);
    const a = seededRandom(hashSeed("deck", 3));
    const b = seededRandom(hashSeed("deck", 3));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seededRandom(1)()).not.toBe(seededRandom(2)());
  });
});

describe("color and text quality helpers", () => {
  it("computes WCAG contrast", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 1);
    expect(normalizeHex("#abc")).toBe("AABBCC");
    expect(normalizeHex("zzz")).toBeNull();
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("808080");
  });

  it("finds stock phrases and emoji bullets", () => {
    expect(findStockPhrases("Let's delve into how to unlock the power of AI")).toEqual(["delve", "unlock the power"]);
    expect(findStockPhrases("In today's fast-paced world, speed matters")).toHaveLength(1);
    expect(findStockPhrases("Revenue grew 12 % in Q3")).toEqual([]);
    expect(startsWithEmoji("🚀 Launch faster")).toBe(true);
    expect(startsWithEmoji("3 reasons")).toBe(false);
    expect(startsWithEmoji("Launch 🚀")).toBe(false);
    expect(countWords("Revenue grew 12 % in Q3 – that's it.")).toBe(7);
  });

  it("runs lint rules with filters and sorts by slide and severity", () => {
    const rules: LintRule<string[]>[] = [
      { name: "no-b", description: "", check: (doc, report) => doc.forEach((s, i) => s === "b" && report({ severity: "warning", slide: i + 1, message: "b found" })) },
      { name: "no-a", description: "", check: (doc, report) => doc.forEach((s, i) => s === "a" && report({ severity: "error", slide: i + 1, message: "a found", fix: "remove a" })) },
    ];
    const all = runLint(["b", "a", "b"], rules);
    expect(all.map((f) => `${f.slide}:${f.rule}`)).toEqual(["1:no-b", "2:no-a", "3:no-b"]);
    expect(runLint(["b", "a"], rules, { disable: ["no-b"] })).toHaveLength(1);
    expect(runLint(["b", "a"], rules, { only: ["no-b"] })[0]).toMatchObject({ rule: "no-b", severity: "warning" });
  });
});

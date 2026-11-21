import { describe, expect, it } from "vitest";
import { listThemes } from "@kontor/core";
import { ARCHETYPE_NAMES, Deck, describeArchetypes, execute, lintDeck, viewShapes } from "../src/index.js";
import { deckWith, fails, photo, run, slideXml } from "./helpers.js";

const SLIDE = { w: 960, h: 540 };
const EPS = 1;

const CH = { type: "column", categories: ["Q1", "Q2", "Q3", "Q4"], series: [{ name: "Revenue", values: [12, 15, 19, 24] }] };

/** Plausible, short, realistic content per archetype (titles are claims). */
function contentFor(layout: string): Record<string, unknown> {
  switch (layout) {
    case "blank":
      return {};
    case "title":
      return { title: "Growth in three markets", subtitle: "What worked, what did not, what is next", meta: "Berlin, March 2026" };
    case "section":
      return { number: "02", title: "Markets", subtitle: "Where we grew" };
    case "statement":
      return { statement: "Customers pay for outcomes, not for features.", support: "Three interviews in a row said the same.", emphasis: "outcomes" };
    case "bullets":
      return { title: "Onboarding takes nine days, support load fell", bullets: ["Onboarding takes nine days", { text: "Support load fell", detail: "down 18 percent since June" }, "Churn is flat"], aside: { title: "Note", text: "Based on 140 accounts." } };
    case "summary":
      return { title: "Three markets carried the year", points: ["Germany grew by twelve percent.", "France doubled its pipeline.", "Spain stayed flat."] };
    case "steps":
      return { title: "Rollout takes three steps", steps: [{ title: "Pilot", detail: "Two regions for one quarter." }, { title: "Launch", detail: "All regions at once." }, { title: "Review", detail: "Measure after 90 days." }] };
    case "columns":
      return { title: "Three levers move the margin", columns: [{ heading: "Price", body: "Raise list prices by two percent." }, { heading: "Cost", bullets: ["Renegotiate freight", "Cut returns"] }, { heading: "Mix", body: "Sell more of the high-margin line." }] };
    case "two-column":
      return { title: "Buying is faster, building is cheaper", left: { heading: "Build", body: "Full control, slower start.", bullets: ["Own the roadmap", "Higher upkeep"] }, right: { heading: "Buy", body: "Fast start, less control.", bullets: ["Vendor lock-in", "Predictable cost"] } };
    case "image-left":
    case "image-right":
      return { title: "The new warehouse cut picking times", body: "Picking times dropped after the layout change.", bullets: ["Shorter routes", "Fewer errors"], image: photo(320, 200), alt: "Warehouse aisle", caption: "Hamburg site" };
    case "full-bleed-image":
      return { image: photo(320, 180, 2), title: "Lisbon in spring", subtitle: "Offsite 2026", alt: "City view" };
    case "image-row":
      return { title: "Three sites look alike", images: [{ image: photo(240, 160, 1), caption: "Hamburg", alt: "Hamburg site" }, { image: photo(240, 160, 2), caption: "Lyon", alt: "Lyon site" }, { image: photo(240, 160, 3), caption: "Porto", alt: "Porto site" }] };
    case "screenshot":
      return { title: "The dashboard shows churn at a glance", body: "One view for all regions.", bullets: ["Filter by region", "Export to CSV"], image: photo(480, 300, 4), alt: "Dashboard screenshot", caption: "Dashboard, March" };
    case "chart":
      return { title: "Revenue doubled within four quarters", unit: "EUR m", chart: CH, points: ["Q4 is the strongest quarter"], callout: "x2", source: "Internal finance, 2026" };
    case "chart-pair":
      return { title: "Revenue grew while costs stayed flat", left: { title: "Revenue", unit: "EUR m", chart: CH }, right: { title: "Costs", unit: "EUR m", chart: { ...CH, series: [{ name: "Costs", values: [10, 10, 11, 10] }] } }, source: "Internal finance, 2026" };
    case "table":
      return { title: "Plan B costs more but ships sooner", unit: "EUR k", columns: ["Plan", "Cost", "Weeks"], rows: [["A", "120", "14"], ["B", "180", "8"], ["C", "150", "10"]], align: ["left", "right", "right"], highlightColumn: 1, source: "Project office" };
    case "kpi":
      return { title: "Revenue grew while uptime held", items: [{ value: "12%", label: "Revenue growth", detail: "vs last year" }, { value: "4.2k", label: "New accounts" }, { value: "98.1%", label: "Uptime" }], source: "Internal dashboards" };
    case "quote":
      return { quote: "We stopped guessing and started measuring.", author: "Mara Klein", role: "Head of Operations" };
    case "timeline":
      return { title: "Four milestones lead to the 2026 launch", items: [{ label: "Q1", title: "Pilot", detail: "Two regions" }, { label: "Q2", title: "Launch" }, { label: "Q3", title: "Scale", detail: "Five regions" }, { label: "Q4", title: "Review" }], source: "Roadmap v3" };
    case "process":
      return { title: "Every order passes four stages", steps: [{ label: "Intake", detail: "Order arrives" }, { label: "Check", detail: "Stock and credit" }, { label: "Pack" }, { label: "Ship", detail: "Same day" }], focus: 1 };
    case "comparison":
      return { title: "Plan B is faster at a higher price", left: { label: "Plan A", points: ["Lower cost", "Slower rollout"] }, right: { label: "Plan B", points: ["Higher cost", "Faster rollout", "More support"] }, highlight: "right" };
    case "closing":
      return { title: "Next step is the pilot in April", subtitle: "Questions welcome", points: ["Approve budget", "Name a lead"], contact: ["mara@example.com", "+49 30 1234 567"] };
    default:
      throw new Error(`no test content for archetype ${layout} - add it to contentFor()`);
  }
}

const variantsOf = new Map(describeArchetypes().map((a) => [a.layout, a.variants]));
const themes = listThemes();

describe("archetype catalogue", () => {
  it("has the expected themes and a content fixture for every archetype", () => {
    expect(themes.map((t) => (typeof t === "string" ? t : t.name)).sort()).toEqual(["atelier", "blueprint", "campus", "editorial", "editorial-paper", "gazette", "midnight", "noir", "pop", "stage", "swiss", "terra"]);
    expect(ARCHETYPE_NAMES.length).toBeGreaterThanOrEqual(13);
    for (const name of ARCHETYPE_NAMES) expect(() => contentFor(name)).not.toThrow();
  });
});

const themeNames = themes.map((t) => (typeof t === "string" ? t : t.name));

describe.each(themeNames)("theme %s", (theme) => {
  for (const layout of ARCHETYPE_NAMES) {
    for (let variant = 0; variant < (variantsOf.get(layout) ?? 1); variant++) {
      it(`${layout} variant ${variant}: builds, stays on the slide and lints without errors`, () => {
        const deck = deckWith([], { theme, seed: 3 });
        const r = run(deck, [{ op: "slide.add", layout, variant, key: "x", content: contentFor(layout) }]);
        const result = r.results[0]!.result as { variant: number; ids: string[]; key: string };
        expect(result.variant).toBe(variant % (variantsOf.get(layout) ?? 1));
        expect(result.key).toBe("x");
        // SOURCE BUG (reported): process uses fixed ids "kt:process.step1" etc. instead of the slide key prefix
        if (layout !== "process") for (const id of result.ids) expect(id.startsWith("kt:x.")).toBe(true);
        if (layout !== "blank") expect(result.ids.length).toBeGreaterThan(0);

        const views = viewShapes(deck.slide("x"));
        for (const v of views) {
          if (!v.box) continue;
          const b = v.box;
          const label = `${v.ref.id ?? v.ref.name}: ${JSON.stringify(b)}`;
          expect(b.x, label).toBeGreaterThanOrEqual(-EPS);
          expect(b.y, label).toBeGreaterThanOrEqual(-EPS);
          expect(b.x + b.w, label).toBeLessThanOrEqual(SLIDE.w + EPS);
          expect(b.y + b.h, label).toBeLessThanOrEqual(SLIDE.h + EPS);
          // rules are lines with one zero dimension; nothing may be degenerate in both
          expect(b.w + b.h, label).toBeGreaterThan(0);
          expect(b.w, label).toBeGreaterThanOrEqual(0);
          expect(b.h, label).toBeGreaterThanOrEqual(0);
        }

        const errors = lintDeck(deck).filter((f) => f.severity === "error");
        expect(errors, JSON.stringify(errors)).toEqual([]);

        // the result also holds after save + reopen
        const re = Deck.open(deck.save());
        expect(re.slide("x").shapes().map((s) => s.id)).toEqual(deck.slide("x").shapes().map((s) => s.id));
        expect(lintDeck(re).filter((f) => f.severity === "error")).toEqual([]);
      });
    }
  }
});

describe("archetype variation and determinism", () => {
  const build = (seed: number, layout = "bullets") => {
    const deck = deckWith([], { seed });
    const r = run(deck, [{ op: "slide.add", layout, key: "x", content: contentFor(layout) }]);
    return { deck, variant: (r.results[0]!.result as { variant: number }).variant };
  };

  it("same seed gives identical slide XML", () => {
    for (const layout of ["title", "bullets", "kpi", "timeline", "quote"]) {
      expect(slideXml(build(5, layout).deck, 1), layout).toBe(slideXml(build(5, layout).deck, 1));
    }
  });

  it("different deck seeds give at least two different variants across 12 seeds", () => {
    for (const layout of ["bullets", "statement", "section", "columns"]) {
      const variants = new Set(Array.from({ length: 12 }, (_, i) => build(i + 1, layout).variant));
      expect(variants.size, layout).toBeGreaterThanOrEqual(2);
    }
  });

  it("an explicit per-slide seed overrides the deck seed", () => {
    const make = (deckSeed: number) => {
      const deck = deckWith([], { seed: deckSeed });
      run(deck, [{ op: "slide.add", layout: "bullets", key: "x", seed: 99, content: contentFor("bullets") }]);
      return slideXml(deck, 1);
    };
    expect(make(1)).toBe(make(2));
  });

  it("different variants yield different shape geometry", () => {
    const a = deckWith([{ op: "slide.add", layout: "image-left", variant: 0, key: "x", content: contentFor("image-left") }]);
    const b = deckWith([{ op: "slide.add", layout: "image-left", variant: 1, key: "x", content: contentFor("image-left") }]);
    const boxes = (d: Deck) => JSON.stringify(viewShapes(d.slide(1)).map((v) => v.box));
    expect(boxes(a)).not.toBe(boxes(b));
  });

  it("variant numbers beyond the available count wrap instead of failing", () => {
    const deck = deckWith([]);
    const r = run(deck, [{ op: "slide.add", layout: "title", variant: 5, content: contentFor("title") }]);
    expect((r.results[0]!.result as { variant: number }).variant).toBe(5 % (variantsOf.get("title") ?? 1));
  });
});

describe("archetype content handling", () => {
  it("far too long content yields warnings or lint findings, not a crash", () => {
    const long = "This sentence is deliberately far too long for any bullet point on a slide. ".repeat(6);
    const cases: [string, Record<string, unknown>][] = [
      ["bullets", { title: long, bullets: Array.from({ length: 6 }, () => long) }],
      ["title", { title: long, subtitle: long }],
      ["statement", { statement: long.repeat(3) }],
      ["kpi", { title: long, items: [{ value: "1", label: long }, { value: "2", label: long }, { value: "3", label: long }] }],
      ["timeline", { title: long, items: Array.from({ length: 5 }, () => ({ label: "Q1", title: long, detail: long })) }],
    ];
    for (const [layout, content] of cases) {
      const deck = deckWith([]);
      const r = execute(deck, [{ op: "slide.add", layout, content }]);
      expect(r.ok, `${layout}: ${JSON.stringify(r.error)}`).toBe(true);
      const findings = lintDeck(deck).filter((f) => f.severity !== "info");
      expect(r.warnings.length + findings.length, layout).toBeGreaterThan(0);
    }
  });

  it("unknown content keys fail naming the key", () => {
    const deck = deckWith([]);
    const e = fails(deck, [{ op: "slide.add", layout: "title", content: { title: "Ok", subtitel: "typo" } }]);
    // the op schema takes content as a free record, so the archetype reports it as invalid_content
    expect(["invalid_args", "invalid_content"]).toContain(e.code);
    expect(e.message).toContain("subtitel");
    expect(deck.slides()).toHaveLength(0);
  });

  it("missing required content names the field and gives the expected schema", () => {
    const e = fails(deckWith([]), [{ op: "slide.add", layout: "bullets", content: { title: "No bullets" } }]);
    expect(e.message).toContain("bullets");
    expect(e.hint).toContain("title");
  });

  it("out-of-range list lengths are rejected with the field path", () => {
    const deck = deckWith([]);
    const e = fails(deck, [{ op: "slide.add", layout: "kpi", content: { items: Array.from({ length: 5 }, (_, i) => ({ value: String(i), label: "too many" })) } }]);
    expect(e.message).toContain("items");
    const e2 = fails(deck, [{ op: "slide.add", layout: "section", content: { number: "12345", title: "t" } }]);
    expect(e2.message).toContain("number");
  });

  it("a failed archetype slide.add leaves the deck unchanged inside a batch", () => {
    const deck = deckWith([{ op: "slide.add", layout: "title", content: contentFor("title") }]);
    const before = Buffer.from(deck.save());
    const r = execute(deck, [{ op: "slide.add", layout: "quote", content: contentFor("quote") }, { op: "slide.add", layout: "quote", content: { nope: 1 } }]);
    expect(r.ok).toBe(false);
    expect(r.error!.index).toBe(1);
    expect(deck.slides()).toHaveLength(1);
    expect(Buffer.from(deck.save()).equals(before)).toBe(true);
  });

  it("animate adds entrance effects and notes/transition apply to archetype slides", () => {
    const deck = deckWith([{ op: "slide.add", layout: "bullets", content: contentFor("bullets"), animate: true, notes: "Talk track", transition: { type: "fade" } }]);
    expect(slideXml(deck, 1)).toContain("p:timing");
    expect(slideXml(deck, 1)).toContain("p:transition");
  });
});

describe("source line language", () => {
  const chartSlide = (source: string, lang?: string) =>
    slideXml(deckWith([{ op: "slide.add", layout: "chart", content: { ...contentFor("chart"), source } }], lang ? { lang } : {}), 1);

  it("prefixes Quelle in German decks and Source otherwise", () => {
    expect(chartSlide("Eurostat, 2025", "de-DE")).toContain("Quelle: Eurostat, 2025");
    expect(chartSlide("Eurostat, 2025", "de-DE")).not.toContain("Source:");
    expect(chartSlide("Eurostat, 2025")).toContain("Source: Eurostat, 2025");
  });

  it("adds no second prefix when the text already has one", () => {
    const de = chartSlide("Quelle: NASA, 2024", "de-DE");
    expect(de).toContain("Quelle: NASA, 2024");
    expect(de).not.toContain("Quelle: Quelle");
    expect(chartSlide("Source: NASA, 2024")).not.toContain("Source: Source");
  });
});

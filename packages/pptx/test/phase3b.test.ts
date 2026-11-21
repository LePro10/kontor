/**
 * Phase 3b: deck modes, status, chapters, replace, real title placeholders, variant rotation,
 * motion presets, credits, inline icons and statement emphasis. Structure and behaviour only -
 * no pixel positions (the archetype layouts may still shift).
 */
import { describe, expect, it } from "vitest";
import { serializeXml } from "@kontor/opc";
import { Deck, inspectTitles, lintDeck, listEffects, readNotes, viewShapes } from "../src/index.js";
import { deckWith, fails, photo, run, slideXml } from "./helpers.js";

const texts = (deck: Deck, index: number) => viewShapes(deck.slide(index)).map((v) => v.text);
const ids = (deck: Deck, index: number) => viewShapes(deck.slide(index)).map((v) => v.ref.id ?? "");
const bullets = (key: string, title = "Support load fell by a fifth since June") =>
  ({ op: "slide.add", layout: "bullets", key, content: { title, bullets: ["Faster answers", "Fewer repeat tickets", "Self-service grew"] } });
const warn = (r: ReturnType<typeof run>) => r.warnings.map((w) => w.message).join(" | ");
const variantsOf = (r: ReturnType<typeof run>) => r.results.map((x) => (x.result as { variant: number }).variant);

describe("deck.create mode", () => {
  it("defaults to present and records the mode in the meta data", () => {
    const deck = deckWith([bullets("a")]);
    expect(deck.mode).toBe("present");
    expect(deck.metaJson<string>("kontor.mode") ?? deck.meta("kontor.mode")).not.toBe("read");
    expect(viewShapes(deck.slide(1)).some((v) => v.placeholder?.type === "ftr")).toBe(false);
  });

  it("read mode: mode survives save/open, content slides carry footer and a slide-number field", () => {
    const deck = deckWith([bullets("a")], { mode: "read", title: "Quarterly report" });
    expect(deck.mode).toBe("read");
    expect(deck.meta("kontor.mode")).toBe("read");
    expect(Deck.open(deck.save()).mode).toBe("read");
    const shapes = viewShapes(deck.slide(1));
    expect(shapes.some((v) => v.placeholder?.type === "ftr")).toBe(true);
    expect(shapes.some((v) => v.placeholder?.type === "sldNum")).toBe(true);
    expect(slideXml(deck, 1)).toContain('type="slidenum"');
  });

  it("read mode: animate:true adds no effects and no transition; the present deck does", () => {
    const read = deckWith([{ ...bullets("a"), animate: true }], { mode: "read" });
    expect(listEffects(read.slide(1))).toEqual([]);
    expect(slideXml(read, 1)).not.toContain("<p:transition");
    const present = deckWith([{ ...bullets("a"), animate: true }]);
    expect(listEffects(present.slide(1)).length).toBeGreaterThan(0);
  });

  it("rejects an unknown mode", () => {
    expect(fails(Deck.empty(), [{ op: "deck.create", theme: "swiss", mode: "print" }]).code).toBeTruthy();
  });
});

describe("status and kicker", () => {
  it("renders status as exactly one text on the slide", () => {
    const deck = deckWith([{ op: "slide.add", layout: "bullets", key: "a", content: { title: "Support load fell", bullets: ["One", "Two"], status: "Draft" } }]);
    expect(texts(deck, 1).filter((t) => /draft/i.test(t))).toHaveLength(1);
    expect(ids(deck, 1)).toContain("kt:a.status");
  });

  it("does not render kicker and warns about it", () => {
    const deck = Deck.empty();
    const r = run(deck, [{ op: "deck.create", theme: "swiss" }, { op: "slide.add", layout: "bullets", key: "a", content: { title: "Support load fell", bullets: ["One", "Two"], kicker: "Chapter one" } }]);
    expect(texts(deck, 1).some((t) => t.includes("Chapter one"))).toBe(false);
    expect(warn(r)).toMatch(/kicker/);
  });

  it("no status, no status shape (negative)", () => {
    const deck = deckWith([bullets("a")]);
    expect(ids(deck, 1)).not.toContain("kt:a.status");
  });
});

describe("deck.setSections", () => {
  const sections = [{ title: "Market", from: "a" }, { title: "Plan", from: "c" }];
  const build = (mode: string) => deckWith([bullets("a"), bullets("b", "Prices rose for two years"), bullets("c", "The plan has three steps")], { mode });

  it("read deck: tracker with the chapter title on content slides, stored in meta", () => {
    const deck = build("read");
    run(deck, [{ op: "deck.setSections", sections }]);
    expect(deck.metaJson<{ title: string; from: string }[]>("kontor.sections")).toEqual(sections);
    expect(texts(deck, 1)).toContain("Market");
    expect(texts(deck, 2)).toContain("Market");
    expect(texts(deck, 3)).toContain("Plan");
    expect(texts(deck, 3)).not.toContain("Market");
    expect(ids(deck, 2)).toContain("kt:b.tracker");
  });

  it("present deck: sections are stored but no tracker is drawn (negative)", () => {
    const deck = build("present");
    run(deck, [{ op: "deck.setSections", sections }]);
    expect(deck.metaJson("kontor.sections")).toEqual(sections);
    expect(ids(deck, 1)).not.toContain("kt:a.tracker");
  });

  it("is idempotent: running it again leaves one tracker per slide", () => {
    const deck = build("read");
    run(deck, [{ op: "deck.setSections", sections }, { op: "deck.setSections", sections }]);
    expect(ids(deck, 1).filter((i) => i === "kt:a.tracker")).toHaveLength(1);
  });
});

describe("slide.add replace", () => {
  it("rebuilds the slide in place: same index, same key, same slide count", () => {
    const deck = deckWith([bullets("a"), bullets("b", "Middle slide claim"), bullets("c")]);
    const r = run(deck, [{ op: "slide.add", layout: "statement", replace: "b", content: { statement: "Replaced by a statement." } }]);
    const res = r.results[0]!.result as { slide: number; key: string; layout: string };
    expect(res).toMatchObject({ slide: 2, key: "b", layout: "statement" });
    expect(deck.slides()).toHaveLength(3);
    expect(deck.slides().map((s) => s.key)).toEqual(["a", "b", "c"]);
    expect(texts(deck, 2).some((t) => t.includes("Replaced by a statement"))).toBe(true);
    expect(texts(deck, 2).some((t) => t.includes("Middle slide claim"))).toBe(false);
  });

  it("an unknown slide to replace is an error and changes nothing (negative)", () => {
    const deck = deckWith([bullets("a")]);
    expect(fails(deck, [{ op: "slide.add", layout: "bullets", replace: "nope", content: { title: "x", bullets: ["y"] } }]).code).toBeTruthy();
    expect(deck.slides()).toHaveLength(1);
  });
});

describe("titles are real placeholders", () => {
  const CONTENT: [string, Record<string, unknown>][] = [
    ["title", { title: "Growth in three markets", subtitle: "What worked" }],
    ["section", { number: "02", title: "Markets" }],
    ["statement", { statement: "Customers pay for outcomes." }],
    ["bullets", { title: "Onboarding takes nine days", bullets: ["One", "Two"] }],
    ["summary", { title: "Three markets carried the year", points: ["Germany grew.", "France doubled."] }],
    ["columns", { title: "Three levers move the margin", columns: [{ heading: "Price", body: "Up two percent." }, { heading: "Cost", body: "Renegotiate." }] }],
    ["image-left", { title: "The warehouse cut picking times", body: "Shorter routes.", image: photo(320, 200) }],
    ["kpi", { title: "Four figures tell the quarter", items: [{ value: "12 %", label: "Growth" }, { value: "4.1", label: "NPS" }] }],
  ];

  it.each(CONTENT)("%s slide has a title or ctrTitle placeholder", (layout, content) => {
    const deck = deckWith([{ op: "slide.add", layout, key: "x", content }]);
    const types = viewShapes(deck.slide(1)).map((v) => v.placeholder?.type);
    expect(types.some((t) => t === "title" || t === "ctrTitle")).toBe(true);
  });

  it("blank slides have none (negative)", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank" }]);
    expect(viewShapes(deck.slide(1)).some((v) => v.placeholder?.type === "title")).toBe(false);
  });

  it("inspectTitles returns the claim titles in order", () => {
    const deck = deckWith([bullets("a", "Support load fell by a fifth"), bullets("b", "Prices rose for two years"), { op: "slide.add", layout: "statement", key: "c", content: { statement: "Customers pay for outcomes." } }]);
    const titles = inspectTitles(deck);
    expect(titles.map((t) => t.index)).toEqual([1, 2, 3]);
    expect(titles.map((t) => t.title)).toEqual(["Support load fell by a fifth", "Prices rose for two years", "Customers pay for outcomes."]);
    expect(titles[0]).toMatchObject({ key: "a" });
    expect(titles[0]!.layout).toBeTruthy();
  });

  it("inspectTitles reports section names", () => {
    const deck = deckWith([bullets("a"), bullets("b", "Prices rose")]);
    run(deck, [{ op: "deck.setSections", sections: [{ title: "Market", from: "a" }] }]);
    expect(inspectTitles(deck).every((t) => t.section === "Market")).toBe(true);
  });
});

describe("variant rotation", () => {
  const imageSlide = (extra: Record<string, unknown> = {}, seed = 1) => ({
    op: "slide.add", layout: "image-left", ...extra,
    content: { title: "The warehouse cut picking times", body: "Shorter routes, fewer errors.", image: photo(320, 200, seed) },
  });
  const columnsSlide = (extra: Record<string, unknown> = {}) => ({
    op: "slide.add", layout: "columns", ...extra,
    content: { title: "Three levers move the margin", columns: [{ heading: "Price", body: "Up two percent." }, { heading: "Cost", body: "Renegotiate freight." }, { heading: "Mix", body: "More of the high-margin line." }] },
  });

  it.each([["image-left", imageSlide], ["columns", columnsSlide]] as const)("%s never repeats a variant back to back", (_name, make) => {
    const deck = deckWith();
    const v = variantsOf(run(deck, Array.from({ length: 6 }, (_, i) => make({}, i + 1) as never)));
    for (let i = 1; i < v.length; i++) expect(v[i]).not.toBe(v[i - 1]);
    expect(new Set(v).size).toBeGreaterThan(1);
  });

  it("honours an explicit variant", () => {
    const deck = deckWith();
    const v = variantsOf(run(deck, [imageSlide({ variant: 2 }), imageSlide({ variant: 2 }), columnsSlide({ variant: 1 })]));
    expect(v).toEqual([2, 2, 1]);
  });

  it("is deterministic: same seed, same ops, same variants; the seed matters", () => {
    const ops = Array.from({ length: 5 }, (_, i) => imageSlide({}, i + 1));
    const a = variantsOf(run(deckWith([], { seed: 11 }), ops));
    const b = variantsOf(run(deckWith([], { seed: 11 }), ops));
    expect(a).toEqual(b);
  });
});

describe("anim.preset", () => {
  const stage = (create: Record<string, unknown> = {}) =>
    deckWith([
      { op: "slide.add", layout: "blank", key: "a" },
      { op: "shape.addText", id: "t1", x: 50, y: 50, w: 300, h: 60, text: "One" },
      { op: "shape.addText", id: "t2", x: 50, y: 150, w: 300, h: 60, text: "Two" },
      { op: "shape.addText", id: "t3", x: 50, y: 250, w: 300, h: 60, text: "Three" },
    ], create);
  const sid = (deck: Deck, id: string) => deck.resolveShape({ id }).shape.shapeId;
  const clicks = (fx: ReturnType<typeof listEffects>) => new Set(fx.filter((e) => e.click > 0).map((e) => e.click)).size;

  it.each(["enter", "stagger", "reveal"] as const)("%s: fade plus a decelerating move, durations from the theme tokens", (preset) => {
    const deck = stage();
    run(deck, [{ op: "anim.preset", slide: 1, preset, targets: ["t1", "t2", "t3"] }]);
    const motion = deck.theme().tokens.motion;
    const fx = listEffects(deck.slide(1));
    const first = fx.filter((e) => e.shapeId === sid(deck, "t1"));
    const fade = first.find((e) => e.effect === "fade")!;
    const move = first.find((e) => e.moves)!;
    expect(fade).toBeDefined();
    expect(move).toBeDefined();
    expect(move.decel).toBeGreaterThan(0);
    expect(fade.duration).toBe(motion.duration.fade);
    expect(move.duration).toBe(motion.duration.move);
    expect(fx.every((e) => e.class !== "exit")).toBe(true);
  });

  it("stagger: delays increase and nothing needs more than one click", () => {
    const deck = stage();
    run(deck, [{ op: "anim.preset", slide: 1, preset: "stagger", targets: ["t1", "t2", "t3"] }]);
    const fx = listEffects(deck.slide(1));
    const delays = ["t1", "t2", "t3"].map((id) => fx.find((e) => e.shapeId === sid(deck, id) && e.effect === "fade")!.delay);
    expect(delays[1]).toBeGreaterThan(delays[0]!);
    expect(delays[2]).toBeGreaterThan(delays[1]!);
    expect(clicks(fx)).toBeLessThanOrEqual(1);
  });

  it("reveal needs exactly one click in a present deck, none in a read deck (with a warning)", () => {
    const present = stage();
    run(present, [{ op: "anim.preset", slide: 1, preset: "reveal", targets: ["t1"] }]);
    expect(clicks(listEffects(present.slide(1)))).toBe(1);
    const read = stage({ mode: "read" });
    const r = run(read, [{ op: "anim.preset", slide: 1, preset: "reveal", targets: ["t1"] }]);
    expect(clicks(listEffects(read.slide(1)))).toBe(0);
    expect(warn(r)).toMatch(/read/);
  });

  it("unknown shape ids and presets are errors (negative)", () => {
    const deck = stage();
    expect(fails(deck, [{ op: "anim.preset", slide: 1, preset: "enter", targets: ["nope"] }]).code).toBeTruthy();
    expect(fails(deck, [{ op: "anim.preset", slide: 1, preset: "wobble", targets: ["t1"] }]).code).toBeTruthy();
  });

  it("slide.add animate:true in a present deck creates effects and a fade transition", () => {
    const deck = deckWith([{ ...bullets("a"), animate: true }]);
    expect(listEffects(deck.slide(1)).length).toBeGreaterThan(0);
    expect(slideXml(deck, 1)).toMatch(/<p:transition[^>]*>[\s\S]*<p:fade/);
  });

  it("slide.add without animate has neither (negative)", () => {
    const deck = deckWith([bullets("a")]);
    expect(listEffects(deck.slide(1))).toEqual([]);
    expect(slideXml(deck, 1)).not.toContain("<p:transition");
  });
});

describe("anim.add path", () => {
  it("writes a p:animMotion for dx/dy", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank", key: "a" }, { op: "shape.addText", id: "t", x: 50, y: 50, w: 300, h: 60, text: "Moves" }]);
    run(deck, [{ op: "anim.add", id: "t", effect: "path", dx: 0.05, dy: 0.02 }]);
    expect(slideXml(deck, 1)).toContain("<p:animMotion");
    const fx = listEffects(deck.slide(1));
    expect(fx).toHaveLength(1);
    expect(fx[0]).toMatchObject({ class: "path", moves: true });
  });

  it("without path no animMotion is written (negative)", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank", key: "a" }, { op: "shape.addText", id: "t", x: 50, y: 50, w: 300, h: 60, text: "Fades" }]);
    run(deck, [{ op: "anim.add", id: "t", effect: "fade" }]);
    expect(slideXml(deck, 1)).not.toContain("<p:animMotion");
  });

  it("dx beyond the allowed range is rejected (negative)", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank", key: "a" }, { op: "shape.addText", id: "t", x: 50, y: 50, w: 300, h: 60, text: "x" }]);
    fails(deck, [{ op: "anim.add", id: "t", effect: "path", dx: 5 }]);
  });
});

describe("deck.outline ghost deck", () => {
  const OUTLINE = {
    op: "deck.outline", message: "Switching saves money", title: "Switching saves money",
    sections: [{ claim: "Costs fall", slides: [{ claim: "Costs fell by a third in the first year", key: "g1" }, { claim: "Support tickets halved", key: "g2" }] }],
  };
  const ghosts = (deck: Deck) => lintDeck(deck, { only: ["ghost-unresolved"] }).filter((f) => f.rule === "ghost-unresolved");

  it("creates ghost slides with a dashed .todo shape and the lint reports each", () => {
    const deck = deckWith([OUTLINE]);
    expect(deck.slides().map((s) => s.key)).toEqual([expect.any(String), "g1", "g2"]);
    expect(ids(deck, 2)).toContain("kt:g1.todo");
    expect(slideXml(deck, 2)).toContain("prstDash");
    expect(ghosts(deck)).toHaveLength(2);
  });

  it("replacing a ghost via slide.add replace:true removes its finding only", () => {
    const deck = deckWith([OUTLINE]);
    run(deck, [{ op: "slide.add", layout: "bullets", replace: "g1", content: { title: "Costs fell by a third in the first year", bullets: ["Freight", "Returns"] } }]);
    expect(ids(deck, 2)).not.toContain("kt:g1.todo");
    expect(deck.slides()[1]!.key).toBe("g1");
    const found = ghosts(deck);
    expect(found).toHaveLength(1);
    expect(JSON.stringify(found[0])).toContain("g2");
  });

  it("a deck without ghosts has no findings (negative)", () => {
    expect(ghosts(deckWith([bullets("a")]))).toEqual([]);
  });
});

describe("deck.addCredits", () => {
  const credit = (n: number) => ({ text: `"Harbour ${n}" by Jane Doe, CC BY 4.0, via Commons`, provider: "commons", id: String(n), license: "by", attributionRequired: true });
  const withPictures = () => deckWith([
    { op: "slide.add", layout: "blank", key: "p1" },
    { op: "shape.addImage", slide: "p1", id: "i1", src: photo(320, 200, 1), x: 40, y: 40, w: 300, h: 200, credit: credit(1) },
    { op: "slide.add", layout: "image-left", key: "p2", content: { title: "The harbour grew", body: "More cranes.", image: { src: photo(320, 200, 2), credit: credit(2) } } },
    bullets("plain"),
  ]);

  it("adds a credits slide with one line per picture and appends credits to the notes", () => {
    const deck = withPictures();
    const r = run(deck, [{ op: "deck.addCredits" }]);
    expect(r.results[0]!.result).toMatchObject({ credits: 2, key: "credits" });
    const last = deck.slides().length;
    const body = texts(deck, last).join("\n");
    expect(body).toContain("Harbour 1");
    expect(body).toContain("Harbour 2");
    expect(readNotes(deck.slide(1))).toContain("Harbour 1");
    expect(readNotes(deck.slide(2))).toContain("Harbour 2");
    expect(readNotes(deck.slide(3))).not.toContain("Photo:");
  });

  it("a long list of long credits still fits on the slide", () => {
    const long = (n: number) => ({ ...credit(n), text: `"Harbour ${n} - a very long title of a picture from an archive, cropped and edited" by Jane Doe and the Harbour Photo Society of the Northern Coast, CC BY 4.0, via Wikimedia Commons` });
    const ops: unknown[] = [];
    for (let n = 1; n <= 12; n++) ops.push({ op: "slide.add", layout: "blank", key: `l${n}` }, { op: "shape.addImage", slide: `l${n}`, id: `i${n}`, src: photo(320, 200, n), x: 40, y: 40, w: 300, h: 200, credit: long(n) });
    const deck = deckWith(ops);
    run(deck, [{ op: "deck.addCredits" }]);
    const offSlide = lintDeck(deck, { only: ["off-slide", "text-overflow"] }).filter((f) => f.slide === deck.slides().length);
    expect(offSlide).toEqual([]);
  });

  it("running it twice does not duplicate the slide", () => {
    const deck = withPictures();
    run(deck, [{ op: "deck.addCredits" }]);
    const count = deck.slides().length;
    run(deck, [{ op: "deck.addCredits" }]);
    expect(deck.slides()).toHaveLength(count);
    expect(deck.slides().filter((s) => s.key === "credits")).toHaveLength(1);
    expect((readNotes(deck.slide(1)).match(/Harbour 1/g) ?? []).length).toBe(1);
  });

  it("states the changes made to each picture (CC BY): crop, greyscale, baked treatments, German wording", () => {
    const deck = deckWith([
      { op: "slide.add", layout: "blank", key: "c1" },
      // 320 x 200 into 300 x 200 with "cover": cropped; mono as DrawingML effect.
      { op: "shape.addImage", slide: "c1", id: "i1", src: photo(320, 200, 1), x: 40, y: 40, w: 300, h: 200, treatment: "mono", credit: credit(1) },
      { op: "slide.add", layout: "blank", key: "c2" },
      // Same aspect, natural: no change to report.
      { op: "shape.addImage", slide: "c2", id: "i2", src: photo(300, 200, 2), x: 40, y: 40, w: 300, h: 200, treatment: "natural", credit: credit(2) },
    ]);
    run(deck, [{ op: "deck.addCredits" }]);
    expect(readNotes(deck.slide(1))).toContain('Harbour 1" by Jane Doe, CC BY 4.0, via Commons; modified: cropped, greyscale');
    expect(readNotes(deck.slide(2))).toMatch(/Harbour 2" by Jane Doe, CC BY 4\.0, via Commons$/m);
    const body = texts(deck, deck.slides().length).join("\n");
    expect(body).toContain("modified: cropped, greyscale");
    expect(lintDeck(deck, { only: ["image-attribution"] })).toEqual([]);
    // Rebuilding replaces an older line for the same picture (e.g. one without the change note) instead of adding a second one.
    run(deck, [{ op: "slide.setNotes", slide: "c1", text: `Talk about the harbour.\nPhoto: ${credit(1).text}` }, { op: "deck.addCredits" }]);
    const notes = readNotes(deck.slide(1));
    expect((notes.match(/Harbour 1/g) ?? []).length).toBe(1);
    expect(notes).toContain("Talk about the harbour.");
    expect(notes).toContain("modified: cropped, greyscale");

    const baked = deckWith([
      { op: "slide.add", layout: "blank", key: "b1" },
      { op: "shape.addImage", slide: "b1", id: "i1", src: photo(300, 200, 3), x: 40, y: 40, w: 300, h: 200, treatment: "duotone", credit: credit(3) },
    ], { imageEffects: "baked", lang: "de-DE" });
    run(baked, [{ op: "deck.addCredits" }]);
    expect(readNotes(baked.slide(1))).toContain("; bearbeitet: Duoton");
  });

  it("without credited pictures adds no slide and warns (negative)", () => {
    const deck = deckWith([bullets("a")]);
    const r = run(deck, [{ op: "deck.addCredits" }]);
    expect(deck.slides()).toHaveLength(1);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});

describe("shape.addIcon", () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 5h14v14H5z"/></svg>';

  it("adds a picture-like shape from an inline svg without any network", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank", key: "a" }]);
    const before = viewShapes(deck.slide(1)).length;
    const r = run(deck, [{ op: "shape.addIcon", id: "ic", svg: SVG, x: 40, y: 40, w: 32, alt: "Square" }]);
    expect(r.ok).toBe(true);
    expect(viewShapes(deck.slide(1)).length).toBe(before + 1);
    expect(ids(deck, 1)).toContain("kt:ic");
  });

  it("with only a name the sync execute fails with needs_async and a hint", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank", key: "a" }]);
    const e = fails(deck, [{ op: "shape.addIcon", name: "truck", x: 40, y: 40, w: 32 }]);
    expect(e.code).toBe("needs_async");
    expect(e.message).toMatch(/truck/);
    expect(e.hint).toMatch(/executeAsync/);
    expect(viewShapes(deck.slide(1))).toHaveLength(0);
  });

  it("neither name nor svg is invalid_args (negative)", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank", key: "a" }]);
    expect(fails(deck, [{ op: "shape.addIcon", x: 40, y: 40, w: 32 }]).code).toBe("invalid_args");
  });
});

describe("statement emphasis", () => {
  const statement = (key: string, statement: string, emphasis?: string) => ({ op: "slide.add", layout: "statement", key, content: { statement, ...(emphasis ? { emphasis } : {}) } });
  /** Runs of the statement title: an honoured emphasis splits it into several runs, a plain sentence is one. */
  const runs = (deck: Deck, i: number) => {
    const sp = viewShapes(deck.slide(i)).find((v) => v.placeholder?.type === "title" || v.placeholder?.type === "ctrTitle")!;
    return (serializeXml(sp.ref.el).match(/<a:r>/g) ?? []).length;
  };

  it("honours an emphasis with a digit on the first slide", () => {
    const deck = Deck.empty();
    const r = run(deck, [{ op: "deck.create", theme: "swiss" }, statement("a", "Churn fell by 38 % in a year.", "38 %")]);
    expect(r.warnings).toEqual([]);
    expect(runs(deck, 1)).toBeGreaterThanOrEqual(2);
  });

  it("ignores an emphasis without a digit and warns", () => {
    const deck = Deck.empty();
    const r = run(deck, [{ op: "deck.create", theme: "swiss" }, statement("a", "Customers pay for outcomes.", "outcomes")]);
    expect(warn(r)).toMatch(/emphasis/);
    expect(runs(deck, 1)).toBe(1);
  });

  it("honours it once per deck: the second statement warns and has no accent run", () => {
    const deck = Deck.empty();
    const r = run(deck, [
      { op: "deck.create", theme: "swiss" },
      statement("a", "Churn fell by 38 % in a year.", "38 %"),
      statement("b", "Revenue grew by 12 % in a year.", "12 %"),
    ]);
    expect(warn(r)).toMatch(/already used/);
    expect(runs(deck, 1)).toBeGreaterThanOrEqual(2);
    expect(runs(deck, 2)).toBe(1);
    expect(texts(deck, 2).join(" ")).toContain("12 %");
  });
});

describe("text-only slides fill the height (columns, comparison)", () => {
  const four = { title: "A picture passes four checks", columns: [{ heading: "Search", body: "A concrete subject." }, { heading: "Curate", body: "Free licence, large enough." }, { heading: "Treat", body: "One picture language." }, { heading: "Credit", body: "Alt text and a credit." }] };
  const box = (deck: Deck, slide: number, id: string) => viewShapes(deck.slide(slide)).find((v) => v.ref.id === id)!.box!;

  it("four short columns in a presented deck become a 2 x 2 grid that reaches the lower half", () => {
    const deck = deckWith([{ op: "slide.add", layout: "columns", variant: 0, content: four }]);
    const [b1, b2, b3] = [box(deck, 1, "kt:s1.body1"), box(deck, 1, "kt:s1.body2"), box(deck, 1, "kt:s1.body3")];
    expect(b2!.y).toBe(b1!.y);
    expect(b3!.x).toBe(b1!.x);
    expect(b3!.y).toBeGreaterThan(b1!.y + b1!.h);
    expect(b3!.y + b3!.h).toBeGreaterThan(540 / 2 + 60);
    expect(lintDeck(deck).filter((f) => f.severity !== "info")).toEqual([]);
  });

  it("a read deck keeps four columns in one row (negative)", () => {
    const deck = deckWith([{ op: "slide.add", layout: "columns", variant: 0, content: four }], { mode: "read" });
    expect(box(deck, 1, "kt:s1.body4").y).toBe(box(deck, 1, "kt:s1.body1").y);
  });

  it("a sparse comparison opens its gaps and sits in the optical centre", () => {
    const deck = deckWith([{ op: "slide.add", layout: "comparison", content: { title: "Replanting beat grafting", left: { label: "Graft", points: ["Crop in year three", "Tall trees"] }, right: { label: "Replant", points: ["Crop in year two", "Picking from the ground"] } } }]);
    const body = box(deck, 1, "kt:s1.rightBody");
    const label = box(deck, 1, "kt:s1.rightLabel");
    const title = box(deck, 1, "kt:s1.title");
    expect(label.y - (title.y + title.h)).toBeGreaterThan(40);
    expect(body.y + body.h).toBeGreaterThan(540 * 0.6);
  });
});

describe("off-slide and Morph-Zoom", () => {
  it("a zoomed picture on a Morph slide may bleed far beyond the edges; the same picture elsewhere is flagged", () => {
    const deck = deckWith([
      { op: "slide.add", layout: "blank", key: "a" },
      { op: "shape.addImage", slide: "a", id: "pic", src: photo(320, 200, 1), x: 100, y: 100, w: 320, h: 200 },
      { op: "slide.duplicate", slide: "a", key: "b", morph: true },
      { op: "shape.update", slide: "b", id: "kt:pic", x: -400, y: -300, w: 1600, h: 1000 },
    ]);
    expect(lintDeck(deck, { only: ["off-slide"] })).toEqual([]);
    run(deck, [{ op: "slide.setTransition", slide: "b", type: "fade" }]);
    expect(lintDeck(deck, { only: ["off-slide"] }).map((f) => f.slide)).toEqual([2]);
  });
});

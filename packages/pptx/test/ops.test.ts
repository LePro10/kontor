import { describe, expect, it } from "vitest";
import { attr, child, children, descendants, fragmentOne, select, selectOne } from "@kontor/opc";
import { Deck, execute, listEffects, readNotes, readTable, readTransition, viewShapes, inspectDeck } from "../src/index.js";
import { deckWith, fails, png, reopen, run, slideXml } from "./helpers.js";

/** Resolved view of one shape by stable id (slide 1 unless given). */
function view(deck: Deck, id: string, slide: number | string = 1) {
  const v = viewShapes(deck.slide(slide)).find((s) => s.ref.id === (id.startsWith("kt:") ? id : `kt:${id}`));
  if (!v) throw new Error(`no shape ${id}`);
  return v;
}
const near = (a: number | undefined, b: number, eps = 0.05) => expect(Math.abs((a ?? NaN) - b)).toBeLessThan(eps);
const names = (deck: Deck, slide: number | string = 1) => deck.slide(slide).shapes().map((s) => s.name);
const themeXml = (deck: Deck) => new TextDecoder().decode(deck.package.getBytes(deck.theme().themePart));
const slideCount = (deck: Deck) => deck.slides().length;

/** Insert a shape that carries no "kt:" name, like one made in PowerPoint. */
function injectForeign(deck: Deck, name: string, id: number): void {
  const slide = deck.slide(1);
  const root = slide.edit();
  const el = fragmentOne(
    root.ownerDocument!,
    `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
      `<p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="1270000" y="2540000"/><a:ext cx="5080000" cy="1270000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
      `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Foreign text</a:t></a:r></a:p></p:txBody></p:sp>`,
  );
  slide.spTree.appendChild(el);
}

describe("deck.create / deck.setTheme", () => {
  it("writes theme colors and fonts into the theme part", () => {
    const deck = deckWith([], { theme: { base: "swiss", colors: { accent1: "#123456" }, fonts: { heading: "Georgia", body: "Verdana" } } });
    const xml = themeXml(deck);
    expect(xml).toContain("123456");
    expect(xml).toContain('typeface="Georgia"');
    expect(xml).toContain('typeface="Verdana"');
    expect(deck.theme().tokens.fonts.heading).toBe("Georgia");
    const re = reopen(deck);
    expect(themeXml(re)).toContain("123456");
    expect(re.theme().tokens.fonts.body).toBe("Verdana");
  });

  it("applies title, author and a named theme", () => {
    const deck = deckWith([], { theme: "midnight", title: "Quarterly", author: "Ada" });
    expect(deck.theme().tokens.name).toBe("midnight");
    expect(reopen(deck).theme().tokens.name).toBe("midnight");
  });

  it("fails on a second deck.create with a hint towards deck.setTheme", () => {
    const deck = deckWith();
    const e = fails(deck, [{ op: "deck.create", theme: "terra" }]);
    expect(e.code).toBe("deck_exists");
    expect(e.hint).toContain("deck.setTheme");
  });

  it("rejects an unknown theme naming the valid ones", () => {
    const e = fails(Deck.empty(), [{ op: "deck.create", theme: "neon" }]);
    expect(e.message + (e.hint ?? "")).toMatch(/neon/);
    expect(e.message + (e.hint ?? "")).toMatch(/swiss/);
  });

  it("deck.setTheme rewrites the theme part and keeps slide XML untouched", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "t", text: "Hi", x: 40, y: 40, w: 300, h: 60, color: "accent1" }]);
    const re = reopen(deck);
    const before = slideXml(re, 1);
    const themeBefore = themeXml(re);
    const r = run(re, [{ op: "deck.setTheme", theme: "terra" }]);
    expect(r.warnings.length).toBeGreaterThan(0); // existing slides keep their sizes
    expect(themeXml(re)).not.toBe(themeBefore);
    expect(re.theme().tokens.name).toBe("terra");
    expect(re.package.isDirty(re.slide(1).part)).toBe(false);
    expect(slideXml(re, 1)).toBe(before);
    expect(reopen(re).theme().tokens.name).toBe("terra");
  });

  it("deck.setTheme accepts overrides", () => {
    const deck = deckWith();
    run(deck, [{ op: "deck.setTheme", theme: { base: "editorial", colors: { accent2: "#ABCDEF" } } }]);
    expect(themeXml(deck)).toContain("ABCDEF");
  });
});

describe("slide.add / remove / move / duplicate", () => {
  it("adds blank slides with auto keys, an explicit key and a position", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "slide.add", key: "mid" }, { op: "slide.add", key: "first", position: 1 }]);
    expect(deck.slides().map((s) => s.key)).toEqual(["first", "s1", "mid"]);
    expect(reopen(deck).slides().map((s) => s.key)).toEqual(["first", "s1", "mid"]);
  });

  it("adds a slide with a layout and ids prefixed by the slide key", () => {
    const deck = deckWith([{ op: "slide.add", layout: "title", key: "cover", content: { title: "Hello", subtitle: "World" } }]);
    const ids = deck.slide("cover").shapes().map((s) => s.id);
    expect(ids).toContain("kt:cover.title");
    expect(view(deck, "cover.title", "cover").text).toBe("Hello");
    expect(view(reopen(deck), "cover.title", "cover").text).toBe("Hello");
  });

  it("rejects an unknown layout and lists the available ones", () => {
    const e = fails(deckWith(), [{ op: "slide.add", layout: "carousel" }]);
    expect(e.code).toBe("unknown_layout");
    expect(e.message).toContain("bullets");
  });

  it("slide.add applies notes, background and transition in one go", () => {
    const deck = deckWith([{ op: "slide.add", notes: "Say hi", background: "#112233", transition: { type: "fade" } }]);
    expect(readNotes(deck.slide(1))).toBe("Say hi");
    expect(readTransition(deck.slide(1))?.type).toBe("fade");
    expect(slideXml(deck, 1)).toContain("112233");
  });

  it("removes a slide with its part, rels, notes and content-type entry", () => {
    const deck = deckWith([{ op: "slide.add", key: "a" }, { op: "slide.add", key: "b", notes: "gone soon" }, { op: "slide.add", key: "c" }]);
    const pkg = deck.package;
    const slidePart = deck.slide("b").part;
    const notesPart = pkg.relTarget(slidePart, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide")!;
    expect(pkg.hasPart(notesPart)).toBe(true);
    const sldIdsBefore = select(deck.presRoot(), "p:sldIdLst/p:sldId").length;
    run(deck, [{ op: "slide.remove", slide: "b" }]);
    expect(deck.slides().map((s) => s.key)).toEqual(["a", "c"]);
    expect(select(deck.presRoot(), "p:sldIdLst/p:sldId").length).toBe(sldIdsBefore - 1);
    expect(pkg.hasPart(slidePart)).toBe(false);
    expect(pkg.hasPart(notesPart)).toBe(false);
    expect(pkg.getRels(slidePart)).toHaveLength(0);
    const contentTypes = (d: Deck) => new TextDecoder().decode(d.package.getBytes("/[Content_Types].xml"));
    expect(contentTypes(deck)).not.toContain(slidePart);
    expect(contentTypes(deck)).not.toContain(notesPart);
    expect(contentTypes(deck)).toContain("/ppt/slides/slide1.xml");
    expect(pkg.getRels(deck.presPart).some((r) => r.partName === slidePart)).toBe(false);
    const re = reopen(deck);
    expect(re.slides().map((s) => s.key)).toEqual(["a", "c"]);
    expect(re.package.partNames()).not.toContain(slidePart);
  });

  it("slide.remove reports unknown slides with the existing keys", () => {
    const deck = deckWith([{ op: "slide.add", key: "a" }]);
    const e = fails(deck, [{ op: "slide.remove", slide: "zzz" }]);
    expect(e.code).toBe("slide_not_found");
    expect(e.message).toContain("a");
    expect(fails(deck, [{ op: "slide.remove", slide: 5 }]).message).toContain("1 slide");
  });

  it("moves a slide and keeps the order after reopen", () => {
    const deck = deckWith([{ op: "slide.add", key: "a" }, { op: "slide.add", key: "b" }, { op: "slide.add", key: "c" }]);
    const r = run(deck, [{ op: "slide.move", slide: "c", to: 1 }]);
    expect((r.results[0]!.result as { slide: number }).slide).toBe(1);
    expect(deck.slides().map((s) => s.key)).toEqual(["c", "a", "b"]);
    expect(reopen(deck).slides().map((s) => s.key)).toEqual(["c", "a", "b"]);
    expect(fails(deck, [{ op: "slide.move", slide: 1, to: 9 }]).code).toBe("invalid_position");
  });

  it("duplicates a slide with a new key and copied shapes", () => {
    const deck = deckWith([
      { op: "slide.add", key: "orig" },
      { op: "shape.addText", id: "t", text: "Copy me", x: 40, y: 40, w: 300, h: 60 },
      { op: "slide.setNotes", text: "n" },
    ]);
    run(deck, [{ op: "slide.duplicate", slide: "orig" }]);
    expect(deck.slides()).toHaveLength(2);
    const [a, b] = deck.slides();
    expect(b!.key).not.toBe(a!.key);
    expect(b!.key).toBeTruthy();
    expect(view(deck, "t", 2).text).toBe("Copy me");
    expect(b!.part).not.toBe(a!.part);
    const re = reopen(deck);
    expect(view(re, "t", 2).text).toBe("Copy me");
    expect(re.slides()).toHaveLength(2);
  });

  it("duplicate with morph names shapes !!kt: on both slides and adds a morph transition", () => {
    const deck = deckWith([
      { op: "slide.add", key: "orig" },
      { op: "shape.addText", id: "t", text: "Move me", x: 40, y: 40, w: 300, h: 60 },
    ]);
    run(deck, [{ op: "slide.duplicate", slide: "orig", key: "copy", morph: true }]);
    expect(names(deck, "orig")).toContain("!!kt:t");
    expect(names(deck, "copy")).toContain("!!kt:t");
    expect(readTransition(deck.slide("copy"))?.type).toBe("morph");
    // addressing by plain id still works and is ambiguous across slides until narrowed
    expect(fails(deck, [{ op: "shape.update", id: "t", dx: 10 }]).code).toBe("ambiguous_id");
    run(deck, [{ op: "shape.update", id: "t", slide: "copy", dx: 100 }]);
    expect(reopen(deck).slide("copy").shapes()[0]!.morph).toBe(true);
  });

  it("duplicate with an explicit position and a duplicate key error", () => {
    const deck = deckWith([{ op: "slide.add", key: "a" }, { op: "slide.add", key: "b" }]);
    run(deck, [{ op: "slide.duplicate", slide: "b", position: 1, key: "b2" }]);
    expect(deck.slides().map((s) => s.key)).toEqual(["b2", "a", "b"]);
    const e = fails(deck, [{ op: "slide.duplicate", slide: "a", key: "a" }]);
    expect(e.message).toMatch(/a/);
  });
});

describe("slide.setBackground / setNotes / setTransition", () => {
  const bg = (deck: Deck, i = 1) => select(deck.slide(i).root, "p:cSld/p:bg");

  it("sets a theme role, a hex color and inherits again", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "slide.setBackground", background: "accent1" }]);
    expect(bg(deck)).toHaveLength(1);
    expect(slideXml(deck, 1)).toContain("accent1");
    run(deck, [{ op: "slide.setBackground", background: "#0A0B0C" }]);
    expect(slideXml(reopen(deck), 1)).toContain("0A0B0C");
    expect(bg(deck)).toHaveLength(1);
    run(deck, [{ op: "slide.setBackground", background: "inherit" }]);
    expect(bg(deck)).toHaveLength(0);
  });

  it("sets an image background, cropped rather than stretched, and stores the image part", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "slide.setBackground", background: { image: png(160, 90) } }]);
    const x = slideXml(deck, 1);
    expect(x).toContain("a:blipFill");
    const rel = deck.package.getRels(deck.slide(1).part).find((r) => r.partName?.startsWith("/ppt/media/"));
    expect(rel).toBeTruthy();
    const re = reopen(deck);
    expect(select(re.slide(1).root, "p:cSld/p:bg//a:blip")).toHaveLength(1);
    // a wide image on a 16:9 slide needs a crop when it is not 16:9
    const tall = deckWith([{ op: "slide.add" }, { op: "slide.setBackground", background: { image: png(100, 100) } }]);
    expect(slideXml(tall, 1)).toContain("srcRect");
  });

  it("rejects an invalid color naming the field", () => {
    const e = fails(deckWith([{ op: "slide.add" }]), [{ op: "slide.setBackground", background: "chartreuse" }]);
    expect(e.code).toBe("invalid_args");
    expect(e.message).toContain("background");
  });

  it("sets notes, replaces them on a second call and survives reopen", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "slide.setNotes", text: "First\nSecond" }]);
    expect(readNotes(deck.slide(1))).toBe("First\nSecond");
    run(deck, [{ op: "slide.setNotes", text: "Replaced" }]);
    expect(readNotes(deck.slide(1))).toBe("Replaced");
    expect(readNotes(reopen(deck).slide(1))).toBe("Replaced");
    expect(deck.package.partNames().filter((p) => p.startsWith("/ppt/notesSlides/") && p.endsWith(".xml"))).toHaveLength(1);
  });

  it("sets fade, push and wipe transitions with direction and duration", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "slide.add" }, { op: "slide.add" }]);
    run(deck, [
      { op: "slide.setTransition", slide: 1, type: "fade", duration: 600 },
      { op: "slide.setTransition", slide: 2, type: "push", direction: "right", duration: 900 },
      { op: "slide.setTransition", slide: 3, type: "wipe", direction: "up" },
    ]);
    const re = reopen(deck);
    expect(readTransition(re.slide(1))).toMatchObject({ type: "fade", duration: 600 });
    expect(readTransition(re.slide(2))).toMatchObject({ type: "push", direction: "right", duration: 900 });
    expect(readTransition(re.slide(3))).toMatchObject({ type: "wipe", direction: "up" });
  });

  it("removes a transition with type none", () => {
    const deck = deckWith([{ op: "slide.add", transition: { type: "fade" } }]);
    expect(readTransition(deck.slide(1))).not.toBeNull();
    run(deck, [{ op: "slide.setTransition", type: "none" }]);
    expect(readTransition(deck.slide(1))).toBeNull();
    expect(slideXml(deck, 1)).not.toContain("transition");
  });

  it("warns when a morph transition has no pairs", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "slide.add" }]);
    const r = run(deck, [{ op: "slide.setTransition", slide: 2, type: "morph" }]);
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(readTransition(deck.slide(2))?.type).toBe("morph");
  });
});

describe("shape.addText", () => {
  it("adds a plain string with position and resolved box", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "t", text: "Plain", x: 50, y: 60, w: 400, h: 80 }]);
    const v = view(deck, "t");
    expect(v.text).toBe("Plain");
    expect(v.type).toBe("text");
    expect(v.box).toMatchObject({ x: 50, y: 60, w: 400, h: 80 });
    expect(selectOne(deck.slide(1).root, "p:cSld/p:spTree/p:sp/p:nvSpPr/p:cNvPr")!.getAttribute("name")).toBe("kt:t");
    const re = reopen(deck);
    expect(view(re, "t").text).toBe("Plain");
    expect(view(re, "t").box).toMatchObject({ x: 50, y: 60, w: 400, h: 80 });
  });

  it("accepts the id with or without the kt: prefix and generates ids when omitted", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "kt:a", text: "A", x: 0, y: 0, w: 100, h: 30 }, { op: "shape.addText", text: "B", x: 0, y: 40, w: 100, h: 30 }]);
    const ids = deck.slide(1).shapes().map((s) => s.id);
    expect(ids[0]).toBe("kt:a");
    expect(ids[1]).toMatch(/^kt:/);
    expect(ids[1]).not.toBe("kt:a");
  });

  it("splits newlines into paragraphs and takes paragraph arrays with levels", () => {
    const deck = deckWith([
      { op: "slide.add" },
      { op: "shape.addText", id: "a", text: "One\nTwo", x: 40, y: 40, w: 400, h: 100 },
      { op: "shape.addText", id: "b", x: 40, y: 200, w: 400, h: 200, text: ["Top", { text: "Nested", level: 1 }, { text: "Deep", level: 2 }] },
    ]);
    expect(view(deck, "a").paragraphs.map((p) => p.text)).toEqual(["One", "Two"]);
    const b = view(reopen(deck), "b");
    expect(b.paragraphs.map((p) => p.level)).toEqual([0, 1, 2]);
    expect(b.paragraphs.map((p) => p.text)).toEqual(["Top", "Nested", "Deep"]);
  });

  it("turns inline markup into runs and an external hyperlink relationship", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "m", x: 40, y: 40, w: 600, h: 60, text: "Plain **bold** and *italic* with [a link](https://example.com/x)" }]);
    const check = (d: Deck) => {
      const para = view(d, "m").paragraphs[0]!;
      expect(para.text).toBe("Plain bold and italic with a link");
      const bold = para.runs.find((r) => r.text === "bold")!;
      const italic = para.runs.find((r) => r.text === "italic")!;
      const link = para.runs.find((r) => r.text === "a link")!;
      expect(bold.bold).toBe(true);
      expect(bold.italic).toBe(false);
      expect(italic.italic).toBe(true);
      expect(italic.bold).toBe(false);
      expect(link.link).toBe("https://example.com/x");
      expect(para.runs.find((r) => r.text.startsWith("Plain"))!.bold).toBe(false);
      const rel = d.package.getRels(d.slide(1).part).find((r) => r.target.includes("example.com"));
      expect(rel).toBeTruthy();
      expect(rel!.external).toBe(true);
      expect(slideXml(d, 1)).not.toContain("**");
    };
    check(deck);
    check(reopen(deck));
  });

  it("writes bullets as a:buChar and numbered lists as a:buAutoNum", () => {
    const deck = deckWith([
      { op: "slide.add" },
      { op: "shape.addText", id: "b", text: ["One", "Two"], bullets: true, x: 40, y: 40, w: 400, h: 100 },
      { op: "shape.addText", id: "n", text: ["First", "Second"], bullets: "number", x: 40, y: 200, w: 400, h: 100 },
      { op: "shape.addText", id: "c", text: [{ text: "Custom", bullet: "–" }, "Plain"], x: 40, y: 340, w: 400, h: 100 },
    ]);
    const x = slideXml(deck, 1);
    expect(x).toContain("<a:buChar");
    expect(x).toContain("<a:buAutoNum");
    expect(x).toContain('type="arabicPeriod"');
    const re = reopen(deck);
    expect(view(re, "b").paragraphs.every((p) => p.bullet)).toBe(true);
    expect(view(re, "n").paragraphs.every((p) => p.bullet)).toBe(true);
    const custom = view(re, "c").paragraphs;
    expect(custom.map((p) => p.bullet)).toEqual([true, false]);
    const customShape = re.slide(1).shapes().find((s) => s.id === "kt:c")!;
    expect(descendants(customShape.el, "a:buChar")[0]?.getAttribute("char")).toBe("–");
  });

  it("applies style defaults and run properties", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "s", text: "Big", style: "display", color: "accent1", x: 40, y: 40, w: 800, h: 150 }]);
    const run0 = view(deck, "s").paragraphs[0]!.runs[0]!;
    expect(run0.size).toBeGreaterThan(40);
    expect(run0.color).toBe(deck.schemeColor("accent1"));
  });

  it("reports invalid args with the field name and unknown ids with existing ones", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "t", text: "x", x: 0, y: 0, w: 100, h: 30 }]);
    const e = fails(deck, [{ op: "shape.addText", text: "x", x: 0, y: 0, w: -5, h: 30 }]);
    expect(e.code).toBe("invalid_args");
    expect(e.message).toContain("w");
    const e2 = fails(deck, [{ op: "shape.addText", x: 0, y: 0, w: 5, h: 30 }]);
    expect(e2.message).toContain("text");
    const e3 = fails(deck, [{ op: "shape.addText", text: "x", x: 0, y: 0, w: 5, h: 30, colour: "red" }]);
    expect(e3.message).toContain("colour");
    const e4 = fails(deck, [{ op: "shape.setText", id: "nope", text: "x" }]);
    expect(e4.code).toBe("shape_not_found");
    expect(e4.message).toContain("kt:t");
  });
});

describe("shape.addShape", () => {
  it("adds several preset geometries with fill, outline and text", () => {
    const geoms = ["rect", "ellipse", "triangle", "star5", "rightArrow", "hexagon", "diamond"];
    const deck = deckWith([
      { op: "slide.add" },
      ...geoms.map((g, i) => ({ op: "shape.addShape", id: g, geometry: g, x: 20 + i * 120, y: 100, w: 100, h: 100, fill: "accent1", line: { color: "text", width: 2 } })),
    ]);
    const re = reopen(deck);
    for (const g of geoms) {
      const v = view(re, g);
      expect(v.geometry).toBe(g);
      expect(v.type).toBe("shape");
      expect(v.hasLine).toBe(true);
      expect(v.fill).toMatchObject({ type: "solid" });
    }
    expect(slideXml(re, 1)).toContain('w="25400"'); // 2 pt outline
  });

  it("uses a literal hex fill and an alpha fill", () => {
    const deck = deckWith([
      { op: "slide.add" },
      { op: "shape.addShape", id: "a", x: 0, y: 0, w: 50, h: 50, fill: "#FF8800" },
      { op: "shape.addShape", id: "b", x: 60, y: 0, w: 50, h: 50, fill: { color: "#000000", alpha: 0.5 } },
    ]);
    expect(view(deck, "a").fill).toMatchObject({ type: "solid", hex: "FF8800" });
    expect(view(deck, "b").fill).toMatchObject({ type: "solid", alpha: 0.5 });
  });

  it("radius turns a rect into a roundRect with the matching adjustment", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addShape", id: "r", x: 0, y: 0, w: 200, h: 100, radius: 20, fill: "surface" }]);
    const re = reopen(deck);
    expect(view(re, "r").geometry).toBe("roundRect");
    expect(slideXml(re, 1)).toContain("val 20000"); // 20 / min(200,100) = 0.2
  });

  it("adds a line / connector from two points with arrow heads", () => {
    const deck = deckWith([
      { op: "slide.add" },
      { op: "shape.addShape", id: "l", geometry: "line", from: { x: 100, y: 100 }, to: { x: 300, y: 250 }, line: { color: "accent1", width: 3, tail: "triangle" } },
    ]);
    const re = reopen(deck);
    const v = view(re, "l");
    expect(v.type).toBe("line");
    expect(v.box).toMatchObject({ x: 100, y: 100, w: 200, h: 150 });
    expect(slideXml(re, 1)).toContain("a:tailEnd");
  });

  it("holds text inside a shape and rejects an unknown geometry", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addShape", id: "c", geometry: "ellipse", x: 0, y: 0, w: 200, h: 200, text: "Hi", fill: "accent1", color: "bg" }]);
    expect(view(deck, "c").text).toBe("Hi");
    const e = fails(deck, [{ op: "shape.addShape", geometry: "blob", x: 0, y: 0, w: 5, h: 5 }]);
    expect(e.code).toBe("invalid_args");
    expect(e.message).toContain("geometry");
    expect(fails(deck, [{ op: "shape.addShape", geometry: "line", x: 0, w: 5 }]).code).toBe("invalid_box");
  });
});

describe("shape.addImage", () => {
  const srcRect = (deck: Deck, id: string) => {
    const pic = deck.slide(1).shapes().find((s) => s.id === `kt:${id}`)!;
    const r = select(pic.el, "p:blipFill/a:srcRect")[0];
    return r ? { l: Number(r.getAttribute("l") ?? 0), t: Number(r.getAttribute("t") ?? 0), r: Number(r.getAttribute("r") ?? 0), b: Number(r.getAttribute("b") ?? 0) } : null;
  };

  it("cover crops a wide image symmetrically and keeps the box", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addImage", id: "p", src: png(400, 100), x: 100, y: 100, w: 200, h: 200, fit: "cover" }]);
    const crop = srcRect(deck, "p")!;
    expect(crop.l).toBe(37500);
    expect(crop.r).toBe(37500);
    expect(crop.t).toBe(0);
    expect(crop.b).toBe(0);
    const v = view(reopen(deck), "p");
    expect(v.type).toBe("image");
    expect(v.box).toMatchObject({ x: 100, y: 100, w: 200, h: 200 });
    // visible part of the image has the aspect ratio of the frame
    const c = v.image!.crop;
    near((v.image!.width * (1 - c.l - c.r)) / (v.image!.height * (1 - c.t - c.b)), 1, 0.001);
  });

  it("cover crops a tall image vertically and honours a focus point", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addImage", id: "p", src: png(100, 400), x: 0, y: 0, w: 200, h: 200, focus: { x: 0.5, y: 0 } }]);
    const crop = srcRect(deck, "p")!;
    expect(crop.t).toBe(0);
    expect(crop.b).toBe(75000);
  });

  it("contain keeps the whole image inside the box with its own aspect ratio", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addImage", id: "p", src: png(400, 100), x: 100, y: 100, w: 200, h: 200, fit: "contain" }]);
    const v = view(reopen(deck), "p");
    expect(srcRect(deck, "p")).toBeNull();
    const b = v.box!;
    near(b.w / b.h, 4, 0.01);
    expect(b.x).toBeGreaterThanOrEqual(100 - 0.01);
    expect(b.y).toBeGreaterThanOrEqual(100 - 0.01);
    expect(b.x + b.w).toBeLessThanOrEqual(300.01);
    expect(b.y + b.h).toBeLessThanOrEqual(300.01);
    near(b.w, 200);
    near(b.y + b.h / 2, 200); // centred
  });

  it("stores an identical image once", () => {
    const img = png(32, 32, [1, 2, 3]);
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addImage", id: "a", src: img, x: 0, y: 0, w: 100, h: 100 }, { op: "shape.addImage", id: "b", src: img, x: 120, y: 0, w: 100, h: 100 }]);
    const media = (d: Deck) => d.package.partNames().filter((p) => p.startsWith("/ppt/media/"));
    expect(media(deck)).toHaveLength(1);
    expect(media(reopen(deck))).toHaveLength(1);
    expect(run(deck, [{ op: "shape.addImage", id: "c", src: png(32, 32, [9, 9, 9]), x: 0, y: 200, w: 50, h: 50 }]).ok).toBe(true);
    expect(media(deck)).toHaveLength(2);
  });

  it("supports ellipse geometry and opacity, and fails clearly for a missing file", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addImage", id: "p", src: png(50, 50), x: 0, y: 0, w: 100, h: 100, geometry: "ellipse", opacity: 0.5 }]);
    expect(view(deck, "p").geometry).toBe("ellipse");
    expect(slideXml(deck, 1)).toContain("alphaModFix");
    const e = fails(deck, [{ op: "shape.addImage", src: "/no/such/file.png", x: 0, y: 0, w: 10, h: 10 }]);
    expect(e.message).toMatch(/file\.png|no such|not found|read/i);
  });
});

describe("shape.setText", () => {
  it("keeps the first run's formatting when only the text changes", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "t", text: "Old", size: 31, color: "accent2", bold: true, x: 40, y: 40, w: 600, h: 80 }]);
    run(deck, [{ op: "shape.setText", id: "t", text: "New text" }]);
    const re = reopen(deck);
    const r = view(re, "t").paragraphs[0]!.runs[0]!;
    expect(r.text).toBe("New text");
    expect(r.size).toBe(31);
    expect(r.bold).toBe(true);
    expect(r.color).toBe(deck.schemeColor("accent2"));
    expect(view(re, "t").box).toMatchObject({ x: 40, y: 40, w: 600, h: 80 });
  });

  it("lets explicit props override and supports multiple paragraphs", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "t", text: "Old", size: 31, bold: true, x: 40, y: 40, w: 600, h: 200 }]);
    run(deck, [{ op: "shape.setText", id: "t", text: "A\nB", size: 20, bold: false }]);
    const ps = view(deck, "t").paragraphs;
    expect(ps.map((p) => p.text)).toEqual(["A", "B"]);
    expect(ps[0]!.runs[0]).toMatchObject({ size: 20, bold: false });
  });

  it("replaces a hyperlink and prunes the unused relationship", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "t", text: "[x](https://example.com/one)", x: 0, y: 0, w: 300, h: 40 }]);
    const links = (d: Deck) => d.package.getRels(d.slide(1).part).filter((r) => r.external);
    expect(links(deck)).toHaveLength(1);
    run(deck, [{ op: "shape.setText", id: "t", text: "no link" }]);
    expect(links(deck)).toHaveLength(0);
  });

  it("refuses tables and pictures with a helpful error", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "table.add", id: "tb", x: 0, y: 0, w: 300, h: 100, rows: [["a"]] }, { op: "shape.addImage", id: "im", src: png(8, 8), x: 0, y: 200, w: 50, h: 50 }]);
    const e = fails(deck, [{ op: "shape.setText", id: "tb", text: "x" }]);
    expect(e.code).toBe("no_text");
    expect(e.hint).toContain("table.setCell");
    expect(fails(deck, [{ op: "shape.setText", id: "im", text: "x" }]).code).toBe("no_text");
  });
});

describe("shape.update", () => {
  const base = () => deckWith([{ op: "slide.add" }, { op: "shape.addShape", id: "a", x: 100, y: 100, w: 200, h: 100, fill: "accent1" }, { op: "shape.addShape", id: "b", x: 400, y: 100, w: 50, h: 50, fill: "accent2" }]);

  it("changes x/y/w/h independently", () => {
    const deck = base();
    run(deck, [{ op: "shape.update", id: "a", x: 10, w: 333 }]);
    expect(view(reopen(deck), "a").box).toMatchObject({ x: 10, y: 100, w: 333, h: 100 });
    run(deck, [{ op: "shape.update", id: "a", y: 20, h: 44 }]);
    expect(view(deck, "a").box).toMatchObject({ x: 10, y: 20, w: 333, h: 44 });
  });

  it("moves relatively with dx / dy", () => {
    const deck = base();
    run(deck, [{ op: "shape.update", id: "a", dx: 25, dy: -10 }]);
    expect(view(reopen(deck), "a").box).toMatchObject({ x: 125, y: 90, w: 200, h: 100 });
  });

  it("sets rotation", () => {
    const deck = base();
    run(deck, [{ op: "shape.update", id: "a", rotation: 30 }]);
    expect(view(reopen(deck), "a").rotation).toBe(30);
    expect(slideXml(deck, 1)).toContain('rot="1800000"');
  });

  it("changes fill, line and shadow", () => {
    const deck = base();
    run(deck, [{ op: "shape.update", id: "a", fill: "#00FF00", line: { color: "#FF0000", width: 4 }, shadow: { blur: 8, distance: 4 } }]);
    const re = reopen(deck);
    expect(view(re, "a").fill).toMatchObject({ hex: "00FF00" });
    expect(view(re, "a").hasLine).toBe(true);
    expect(slideXml(re, 1)).toContain("a:outerShdw");
    run(re, [{ op: "shape.update", id: "a", line: "none", shadow: "none", fill: "none" }]);
    expect(view(re, "a").hasLine).toBe(false);
    expect(slideXml(re, 1)).not.toContain("a:outerShdw");
    expect(view(re, "a").fill?.type ?? "none").toBe("none");
  });

  it("reorders to front and back", () => {
    const deck = base();
    run(deck, [{ op: "shape.update", id: "a", order: "front" }]);
    expect(deck.slide(1).shapes().map((s) => s.id)).toEqual(["kt:b", "kt:a"]);
    run(deck, [{ op: "shape.update", id: "a", order: "back" }]);
    expect(reopen(deck).slide(1).shapes().map((s) => s.id)).toEqual(["kt:a", "kt:b"]);
  });

  it("renames with newId and sets / clears a morph key", () => {
    const deck = base();
    run(deck, [{ op: "shape.update", id: "a", newId: "hero" }]);
    expect(names(deck)).toContain("kt:hero");
    expect(fails(deck, [{ op: "shape.update", id: "a", dx: 1 }]).code).toBe("shape_not_found");
    run(deck, [{ op: "shape.update", id: "hero", morphKey: "m1" }]);
    expect(names(reopen(deck))).toContain("!!kt:m1");
    run(deck, [{ op: "shape.update", id: "m1", morphKey: false }]);
    expect(names(deck)).toContain("kt:m1");
    expect(names(deck).some((n) => n.startsWith("!!"))).toBe(false);
  });

  it("refuses a newId that is already taken", () => {
    const deck = base();
    const e = fails(deck, [{ op: "shape.update", id: "a", newId: "b" }]);
    expect(e.message).toMatch(/b/);
  });

  it("lists existing ids for an unknown id and rejects an empty target", () => {
    const deck = base();
    const e = fails(deck, [{ op: "shape.update", id: "ghost", dx: 1 }]);
    expect(e.code).toBe("shape_not_found");
    expect(e.message).toContain("kt:a");
    expect(e.message).toContain("kt:b");
    expect(e.hint).toBeTruthy();
    expect(fails(deck, [{ op: "shape.update", dx: 1 }]).code).toBe("invalid_target");
    expect(fails(deck, [{ op: "shape.update", id: "a", shapeId: 3 }]).code).toBeTruthy();
  });

  it("rejects invalid values naming the field", () => {
    const e = fails(base(), [{ op: "shape.update", id: "a", w: 0 }]);
    expect(e.code).toBe("invalid_args");
    expect(e.message).toContain("w");
  });
});

describe("shape.remove", () => {
  it("removes the shape and its animations", () => {
    const deck = deckWith([
      { op: "slide.add" },
      { op: "shape.addText", id: "a", text: "A", x: 0, y: 0, w: 100, h: 30 },
      { op: "shape.addText", id: "b", text: "B", x: 0, y: 50, w: 100, h: 30 },
      { op: "anim.add", id: "a", effect: "fade" },
      { op: "anim.add", id: "b", effect: "fade" },
    ]);
    expect(listEffects(deck.slide(1))).toHaveLength(2);
    const r = run(deck, [{ op: "shape.remove", id: "a" }]);
    expect((r.results[0]!.result as { removedAnimations: number }).removedAnimations).toBe(1);
    const re = reopen(deck);
    expect(re.slide(1).shapes().map((s) => s.id)).toEqual(["kt:b"]);
    const fx = listEffects(re.slide(1));
    expect(fx).toHaveLength(1);
    expect(fx[0]!.shapeId).toBe(re.slide(1).shapes()[0]!.shapeId);
  });

  it("removes an image part that only that shape used, but keeps a shared one", () => {
    const shared = png(20, 20, [5, 5, 5]);
    const deck = deckWith([
      { op: "slide.add" },
      { op: "shape.addImage", id: "solo", src: png(20, 20, [9, 0, 0]), x: 0, y: 0, w: 50, h: 50 },
      { op: "shape.addImage", id: "s1", src: shared, x: 100, y: 0, w: 50, h: 50 },
      { op: "shape.addImage", id: "s2", src: shared, x: 200, y: 0, w: 50, h: 50 },
    ]);
    const media = (d: Deck) => d.package.partNames().filter((p) => p.startsWith("/ppt/media/"));
    expect(media(deck)).toHaveLength(2);
    run(deck, [{ op: "shape.remove", id: "solo" }]);
    expect(media(deck)).toHaveLength(1);
    run(deck, [{ op: "shape.remove", id: "s1" }]);
    expect(media(deck)).toHaveLength(1); // s2 still uses it
    run(deck, [{ op: "shape.remove", id: "s2" }]);
    expect(media(reopen(deck))).toHaveLength(0);
  });

  it("fails for an unknown id listing existing ones", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "a", text: "A", x: 0, y: 0, w: 100, h: 30 }]);
    const e = fails(deck, [{ op: "shape.remove", id: "zzz" }]);
    expect(e.message).toContain("kt:a");
  });
});

describe("shape.group / shape.ungroup", () => {
  const setup = () =>
    deckWith([
      { op: "slide.add" },
      { op: "shape.addShape", id: "a", x: 100, y: 120, w: 80, h: 60, fill: "accent1" },
      { op: "shape.addShape", id: "b", x: 300, y: 250, w: 120, h: 90, fill: "accent2" },
      { op: "shape.addShape", id: "c", x: 600, y: 50, w: 40, h: 40, fill: "accent3" },
    ]);

  it("groups shapes without moving them and ungroups them again", () => {
    const deck = setup();
    run(deck, [{ op: "shape.group", ids: ["a", "b"], id: "grp" }]);
    const re = reopen(deck);
    const g = view(re, "grp");
    expect(g.type).toBe("group");
    expect(g.box).toMatchObject({ x: 100, y: 120, w: 320, h: 220 });
    expect(view(re, "a").box).toMatchObject({ x: 100, y: 120, w: 80, h: 60 });
    expect(view(re, "b").box).toMatchObject({ x: 300, y: 250, w: 120, h: 90 });
    expect(view(re, "a").ref.depth).toBe(1);
    expect(re.slide(1).shapes().filter((s) => s.depth === 0).map((s) => s.id).sort()).toEqual(["kt:c", "kt:grp"]);
    const r = run(re, [{ op: "shape.ungroup", id: "grp" }]);
    expect((r.results[0]!.result as { ids: string[] }).ids.sort()).toEqual(["kt:a", "kt:b"]);
    expect(re.slide(1).shapes().some((s) => s.kind === "grpSp")).toBe(false);
    expect(view(re, "a").box).toMatchObject({ x: 100, y: 120, w: 80, h: 60 });
    expect(view(re, "b").box).toMatchObject({ x: 300, y: 250, w: 120, h: 90 });
    expect(view(re, "a").ref.depth).toBe(0);
  });

  it("moving a group moves its members visually; ungroup after the move keeps the new positions", () => {
    const deck = setup();
    run(deck, [{ op: "shape.group", ids: ["a", "b"], id: "grp" }, { op: "shape.update", id: "grp", dx: 50, dy: 10 }]);
    expect(view(deck, "a").box).toMatchObject({ x: 150, y: 130 });
    run(deck, [{ op: "shape.ungroup", id: "grp" }]);
    const re = reopen(deck);
    expect(view(re, "a").box).toMatchObject({ x: 150, y: 130, w: 80, h: 60 });
    expect(view(re, "b").box).toMatchObject({ x: 350, y: 260, w: 120, h: 90 });
  });

  it("removing a group drops its members' animations", () => {
    const deck = setup();
    run(deck, [{ op: "anim.add", id: "a", effect: "fade" }, { op: "shape.group", ids: ["a", "b"], id: "grp" }]);
    expect(listEffects(deck.slide(1))).toHaveLength(0);
  });

  it("warns when grouping animated shapes and rejects unknown members", () => {
    const deck = setup();
    run(deck, [{ op: "anim.add", id: "a", effect: "fade" }]);
    const r = run(deck, [{ op: "shape.group", ids: ["a", "b"] }]);
    expect(r.warnings.length).toBeGreaterThan(0);
    const e = fails(deck, [{ op: "shape.group", ids: ["c", "nope"] }]);
    expect(e.code).toBe("shape_not_found");
    expect(fails(deck, [{ op: "shape.group", ids: ["c"] }]).code).toBe("invalid_args");
  });
});

describe("shape.align / shape.distribute", () => {
  const three = () =>
    deckWith([
      { op: "slide.add" },
      { op: "shape.addShape", id: "a", x: 100, y: 100, w: 50, h: 40 },
      { op: "shape.addShape", id: "b", x: 300, y: 200, w: 100, h: 60 },
      { op: "shape.addShape", id: "c", x: 700, y: 400, w: 80, h: 80 },
    ]);
  const boxOf = (d: Deck, id: string) => view(d, id).box!;

  it.each([
    ["left", (b: { x: number; w: number }) => b.x, 100],
    ["right", (b: { x: number; w: number }) => b.x + b.w, 780],
    ["center", (b: { x: number; w: number }) => b.x + b.w / 2, 440],
  ] as const)("aligns %s to the selection", (edge, probe, expected) => {
    const deck = three();
    run(deck, [{ op: "shape.align", ids: ["a", "b", "c"], edge }]);
    const re = reopen(deck);
    for (const id of ["a", "b", "c"]) near(probe(boxOf(re, id)), expected, 0.01);
  });

  it.each([
    ["top", (b: { y: number; h: number }) => b.y, 100],
    ["bottom", (b: { y: number; h: number }) => b.y + b.h, 480],
    ["middle", (b: { y: number; h: number }) => b.y + b.h / 2, 290],
  ] as const)("aligns %s to the selection", (edge, probe, expected) => {
    const deck = three();
    run(deck, [{ op: "shape.align", ids: ["a", "b", "c"], edge }]);
    for (const id of ["a", "b", "c"]) near(probe(boxOf(reopen(deck), id)), expected, 0.01);
  });

  it("aligns relative to the slide and the theme margins", () => {
    const deck = three();
    run(deck, [{ op: "shape.align", ids: ["a"], edge: "center", relativeTo: "slide" }]);
    near(boxOf(deck, "a").x + boxOf(deck, "a").w / 2, 480);
    run(deck, [{ op: "shape.align", ids: ["b"], edge: "left", relativeTo: "margins" }]);
    const m = deck.theme().tokens.grid.marginX;
    near(boxOf(deck, "b").x, m);
    run(deck, [{ op: "shape.align", ids: ["c"], edge: "bottom", relativeTo: "slide" }]);
    near(boxOf(deck, "c").y + boxOf(deck, "c").h, 540);
  });

  it("distributes horizontally with equal gaps and fixed outer shapes", () => {
    const deck = three();
    run(deck, [{ op: "shape.distribute", ids: ["a", "b", "c"], axis: "horizontal" }]);
    const re = reopen(deck);
    const [a, b, c] = ["a", "b", "c"].map((id) => boxOf(re, id));
    near(a!.x, 100);
    near(c!.x + c!.w, 780);
    near(b!.x - (a!.x + a!.w), c!.x - (b!.x + b!.w), 0.01);
    near(b!.x - (a!.x + a!.w), (680 - 230) / 2, 0.01);
  });

  it("distributes vertically and with a fixed gap", () => {
    const deck = three();
    run(deck, [{ op: "shape.distribute", ids: ["c", "a", "b"], axis: "vertical" }]);
    const [a, b, c] = ["a", "b", "c"].map((id) => boxOf(deck, id));
    near(a!.y, 100);
    near(c!.y + c!.h, 480);
    near(b!.y - (a!.y + a!.h), c!.y - (b!.y + b!.h), 0.01);
    run(deck, [{ op: "shape.distribute", ids: ["a", "b", "c"], axis: "horizontal", gap: 10 }]);
    const [a2, b2, c2] = ["a", "b", "c"].map((id) => boxOf(reopen(deck), id));
    near(b2!.x - (a2!.x + a2!.w), 10, 0.01);
    near(c2!.x - (b2!.x + b2!.w), 10, 0.01);
  });

  it("rejects distribute with fewer than three shapes and align with unknown ids", () => {
    const deck = three();
    const e = fails(deck, [{ op: "shape.distribute", ids: ["a", "b"], axis: "horizontal" }]);
    expect(e.code).toBe("invalid_args");
    expect(e.message).toContain("ids");
    const e2 = fails(deck, [{ op: "shape.align", ids: ["a", "x9"], edge: "left" }]);
    expect(e2.code).toBe("shape_not_found");
    expect(e2.message).toContain("kt:a");
    expect(fails(deck, [{ op: "shape.align", ids: ["a"], edge: "sideways" }]).message).toContain("edge");
  });
});

describe("table.add / table.setCell", () => {
  it("adds a table with header row and reads it back after reopen", () => {
    const deck = deckWith([
      { op: "slide.add" },
      { op: "table.add", id: "t", x: 40, y: 100, w: 600, h: 200, rows: [["Name", "Qty"], ["Apples", "3"], ["Pears", "12"]], align: ["left", "right"], striped: true },
    ]);
    const re = reopen(deck);
    const shape = re.slide(1).shapes().find((s) => s.id === "kt:t")!;
    expect(readTable(shape)).toEqual([["Name", "Qty"], ["Apples", "3"], ["Pears", "12"]]);
    const v = view(re, "t");
    expect(v.type).toBe("table");
    expect(v.box).toMatchObject({ x: 40, y: 100, w: 600 });
    expect(slideXml(re, 1)).toContain("a:tbl");
  });

  it("setCell changes text and fill of one cell only", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "table.add", id: "t", x: 40, y: 100, w: 600, h: 200, rows: [["A", "B"], ["C", "D"]] }]);
    run(deck, [{ op: "table.setCell", id: "t", row: 2, col: 2, text: "Changed", fill: "#FFEE00", bold: true }]);
    const re = reopen(deck);
    const shape = re.slide(1).shapes().find((s) => s.id === "kt:t")!;
    expect(readTable(shape)).toEqual([["A", "B"], ["C", "Changed"]]);
    expect(slideXml(re, 1)).toContain("FFEE00");
    expect(descendants(shape.el, "a:tcPr").some((pr) => child(pr, "a:solidFill"))).toBe(true);
  });

  it("reports out-of-range cells and non-table targets", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "table.add", id: "t", x: 40, y: 100, w: 600, h: 200, rows: [["A", "B"]] }, { op: "shape.addText", id: "x", text: "x", x: 0, y: 0, w: 50, h: 20 }]);
    const e = fails(deck, [{ op: "table.setCell", id: "t", row: 5, col: 1, text: "z" }]);
    expect(e.message).toMatch(/row|cell/i);
    expect(fails(deck, [{ op: "table.setCell", id: "x", row: 1, col: 1, text: "z" }]).message).toMatch(/table/i);
    expect(fails(deck, [{ op: "table.add", x: 0, y: 0, w: 10, h: 10, rows: [] }]).message).toContain("rows");
  });
});

describe("anim.add / anim.clear", () => {
  const base = () =>
    deckWith([
      { op: "slide.add" },
      { op: "shape.addText", id: "a", text: "One\nTwo", x: 40, y: 40, w: 300, h: 80 },
      { op: "shape.addShape", id: "b", x: 400, y: 40, w: 80, h: 80 },
    ]);

  it("adds effects in order, creates p:timing and survives reopen", () => {
    const deck = base();
    expect(selectOne(deck.slide(1).root, "p:timing")).toBeNull();
    run(deck, [{ op: "anim.add", id: "a", effect: "fade", duration: 400 }, { op: "anim.add", id: "b", effect: "fly", direction: "left", trigger: "afterPrevious" }, { op: "anim.add", id: "b", effect: "pulse" }]);
    const re = reopen(deck);
    expect(selectOne(re.slide(1).root, "p:timing")).not.toBeNull();
    const fx = listEffects(re.slide(1));
    expect(fx.map((f) => f.effect)).toEqual(["fade", "fly", "pulse"]);
    expect(fx.map((f) => f.class)).toEqual(["entrance", "entrance", "emphasis"]);
    expect(fx[0]!.trigger).toBe("onClick");
    expect(fx[1]!.trigger).toBe("afterPrevious");
    expect(fx[0]!.duration).toBe(400);
    const a = re.slide(1).shapes().find((s) => s.id === "kt:a")!;
    expect(fx[0]!.shapeId).toBe(a.shapeId);
  });

  it("can animate by paragraph", () => {
    const deck = base();
    run(deck, [{ op: "anim.add", id: "a", effect: "appear", byParagraph: true }]);
    const fx = listEffects(deck.slide(1));
    expect(fx.map((f) => f.paragraph)).toEqual([0, 1]);
  });

  it("clears the effects of one shape or of the whole slide", () => {
    const deck = base();
    run(deck, [{ op: "anim.add", id: "a", effect: "fade" }, { op: "anim.add", id: "b", effect: "zoom" }]);
    const r = run(deck, [{ op: "anim.clear", id: "a" }]);
    expect((r.results[0]!.result as { removed: number }).removed).toBe(1);
    expect(listEffects(deck.slide(1)).map((f) => f.effect)).toEqual(["zoom"]);
    run(deck, [{ op: "anim.clear", slide: 1 }]);
    expect(listEffects(reopen(deck).slide(1))).toHaveLength(0);
  });

  it("reports errors: unknown effect, unknown id, clear without a target", () => {
    const deck = base();
    const e = fails(deck, [{ op: "anim.add", id: "a", effect: "explode" }]);
    expect(e.code).toBe("invalid_args");
    expect(e.message).toContain("effect");
    expect(fails(deck, [{ op: "anim.add", id: "zz", effect: "fade" }]).message).toContain("kt:a");
    expect(fails(deck, [{ op: "anim.clear" }]).code).toBe("invalid_target");
  });
});

describe("addressing foreign shapes (no kt: name)", () => {
  it("addresses a foreign shape by slide + shapeId and by its plain name", () => {
    const deck = deckWith([{ op: "slide.add" }, { op: "shape.addText", id: "own", text: "mine", x: 0, y: 0, w: 100, h: 30 }]);
    injectForeign(deck, "Title 7", 42);
    const re = reopen(deck);
    const foreign = re.slide(1).shapes().find((s) => s.shapeId === 42)!;
    expect(foreign.id).toBeNull();
    expect(foreign.name).toBe("Title 7");

    run(re, [{ op: "shape.update", slide: 1, shapeId: 42, x: 200, y: 210 }]);
    expect(viewShapes(re.slide(1)).find((v) => v.ref.shapeId === 42)!.box).toMatchObject({ x: 200, y: 210, w: 400, h: 100 });

    run(re, [{ op: "shape.setText", id: "Title 7", text: "Edited via name" }]);
    expect(viewShapes(re.slide(1)).find((v) => v.ref.shapeId === 42)!.text).toBe("Edited via name");

    run(re, [{ op: "anim.add", slide: 1, shapeId: 42, effect: "fade" }]);
    expect(listEffects(re.slide(1))[0]!.shapeId).toBe(42);

    const again = reopen(re);
    expect(viewShapes(again.slide(1)).find((v) => v.ref.shapeId === 42)!.text).toBe("Edited via name");
    run(again, [{ op: "shape.remove", slide: 1, shapeId: 42 }]);
    expect(again.slide(1).shapes().map((s) => s.id)).toEqual(["kt:own"]);
  });

  it("can give a foreign shape a stable id with newId", () => {
    const deck = deckWith([{ op: "slide.add" }]);
    injectForeign(deck, "Body", 9);
    run(deck, [{ op: "shape.update", id: "Body", newId: "body" }]);
    expect(deck.slide(1).shapes()[0]!.id).toBe("kt:body");
  });

  it("explains how to address unknown shapeIds and shapeId without slide", () => {
    const deck = deckWith([{ op: "slide.add" }]);
    injectForeign(deck, "Body", 9);
    const e = fails(deck, [{ op: "shape.update", slide: 1, shapeId: 77, x: 1 }]);
    expect(e.code).toBe("shape_not_found");
    expect(e.message).toContain("9");
    expect(e.message).toContain("Body");
    const e2 = fails(deck, [{ op: "shape.update", shapeId: 9, x: 1 }]);
    expect(e2.code).toBe("invalid_target");
    expect(e2.message).toContain("slide");
  });

  it("shows foreign shapes in inspect with their numeric id", () => {
    const deck = deckWith([{ op: "slide.add" }]);
    injectForeign(deck, "Body", 9);
    expect(JSON.stringify(inspectDeck(deck))).toContain('"Body"');
  });
});

describe("batch semantics", () => {
  it("lists known ops for an unknown op", () => {
    const e = fails(deckWith(), [{ op: "slide.explode" }]);
    expect(e.code).toBe("unknown_op");
    expect(e.index).toBe(0);
    expect(e.hint).toContain("slide.add");
    expect(e.hint).toContain("anim.clear");
    expect(e.hint).toContain("chart.add");
  });

  it("registers all 35 operations", async () => {
    const { pptxOps } = await import("../src/index.js");
    expect(pptxOps.names()).toHaveLength(35);
    for (const n of ["anim.preset", "deck.setSections", "deck.outline", "deck.addCredits", "image.search", "shape.addIcon", "deck.morphStory", "deck.storyline", "deck.morphAccordion"]) expect(pptxOps.names()).toContain(n);
  });

  it("rolls back the whole batch atomically when a later op fails", () => {
    const deck = deckWith([{ op: "slide.add", key: "a" }, { op: "shape.addText", id: "t", text: "keep", x: 0, y: 0, w: 100, h: 30 }]);
    const re = reopen(deck);
    const before = re.save();
    const r = execute(re, [
      { op: "slide.add", key: "b" },
      { op: "shape.addText", id: "new", text: "x", x: 0, y: 0, w: 10, h: 10 },
      { op: "shape.update", id: "t", dx: 99 },
      { op: "shape.remove", id: "missing" },
    ]);
    expect(r.ok).toBe(false);
    expect(r.error!.index).toBe(3);
    expect(r.error!.op).toBe("shape.remove");
    expect(r.error!.hint).toContain("rolled back");
    expect(slideCount(re)).toBe(1);
    expect(re.slide(1).shapes().map((s) => s.id)).toEqual(["kt:t"]);
    expect(view(re, "t").box).toMatchObject({ x: 0 });
    expect(Buffer.from(re.save()).equals(Buffer.from(before))).toBe(true);
  });

  it("reports the failing op index for invalid args and applies nothing", () => {
    const deck = deckWith([{ op: "slide.add" }]);
    const r = execute(deck, [{ op: "shape.addText", text: "ok", x: 0, y: 0, w: 10, h: 10 }, { op: "slide.move", slide: 1, to: "first" }]);
    expect(r.ok).toBe(false);
    expect(r.error!.index).toBe(1);
    expect(r.error!.message).toContain("to");
    expect(deck.slide(1).shapes()).toHaveLength(0);
  });

  it("returns ambiguous_id when a Morph pair shares an id across slides", () => {
    const deck = deckWith([
      { op: "slide.add", key: "a" },
      { op: "shape.addText", id: "t", morphKey: "t", text: "x", x: 0, y: 0, w: 100, h: 30 },
      { op: "slide.duplicate", slide: "a", key: "b" },
    ]);
    const e = fails(deck, [{ op: "shape.remove", id: "t" }]);
    expect(e.code).toBe("ambiguous_id");
    expect(e.message).toMatch(/1, 2/);
    expect(e.hint).toContain("slide");
    run(deck, [{ op: "shape.remove", id: "t", slide: "b" }]);
    expect(deck.slide("a").shapes()).toHaveLength(1);
    expect(attr(deck.slide("b").spTree, "x") ?? null).toBeNull();
    expect(child(deck.slide("b").spTree, "p:sp")).toBeNull();
    expect(children(deck.slide("b").spTree, "p:sp")).toHaveLength(0);
  });
});

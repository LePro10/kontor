/**
 * Acceptance test of the central promise: the file is the truth.
 * A deck is created, then changed "by a person" with raw XML edits Kontor knows nothing about
 * (a foreign shape, an unknown p:extLst, a custom part). One operation by id must change exactly
 * the addressed text and leave everything else as it was - other parts byte for byte.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OpcPackage } from "@kontor/opc";
import { Deck, execute, lintDeck } from "../src/index.js";
import { deckWith, run } from "./helpers.js";

const text = (pkg: OpcPackage, part: string) => new TextDecoder().decode(pkg.getBytes(part));
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

const FOREIGN_SHAPE =
  `<p:sp><p:nvSpPr><p:cNvPr id="77" name="Rounded Rectangle 76" descr="Tom &amp; Anna's &quot;box&quot;" title="hand-made"><a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}"><a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{6B1C0A6E-1111-4222-8333-0123456789AB}"/></a:ext></a:extLst></p:cNvPr><p:cNvSpPr/><p:nvPr><p:custDataLst><p:tags r:id="rIdHuman1"/></p:custDataLst></p:nvPr></p:nvSpPr>` +
  `<p:spPr><a:xfrm rot="900000" flipH="1"><a:off x="7000000" y="4000000"/><a:ext cx="1500000" cy="900000"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 31234"/></a:avLst></a:prstGeom><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FF00AA"><a:lumMod val="75000"/></a:srgbClr></a:gs><a:gs pos="100000"><a:schemeClr val="accent2"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:ln w="38100" cmpd="dbl"><a:solidFill><a:srgbClr val="123456"/></a:solidFill><a:prstDash val="sysDashDot"/></a:ln><a:effectLst><a:glow rad="63500"><a:srgbClr val="00FF00"><a:alpha val="40000"/></a:srgbClr></a:glow></a:effectLst><a:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></a:scene3d><a:sp3d><a:bevelT w="63500" h="25400"/></a:sp3d></p:spPr>` +
  `<p:txBody><a:bodyPr vert="vert270" wrap="none" lIns="12345" anchor="b"><a:prstTxWarp prst="textArchUp"><a:avLst/></a:prstTxWarp><a:spAutoFit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="dist"/><a:r><a:rPr lang="de-CH" sz="1350" u="wavyHeavy" strike="dblStrike" baseline="30000" dirty="0" err="1"><a:highlight><a:srgbClr val="FFFF00"/></a:highlight><a:latin typeface="Comic Sans MS" panose="030F0702030302020204"/></a:rPr><a:t xml:space="preserve">  Hand-made &lt;text&gt; &amp; more  </a:t></a:r><a:fld id="{B5F0B2E1-0000-4AAA-8BBB-CCCCCCCCCCCC}" type="slidenum"><a:rPr lang="de-CH"/><a:t>‹#›</a:t></a:fld><a:endParaRPr lang="de-CH" dirty="0"/></a:p></p:txBody></p:sp>`;

const FOREIGN_PIC_PLACEHOLDER = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="78" name="Straight Arrow Connector 77"/><p:cNvCxnSpPr><a:stCxn id="77" idx="1"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="100" y="200"/><a:ext cx="300" cy="0"/></a:xfrm><a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln><a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>`;

const SLIDE_EXT =
  `<p:extLst><p:ext uri="{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}"><p14:creationId xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" val="4242424242"/></p:ext>` +
  `<p:ext uri="{DEADBEEF-0000-4000-8000-000000000001}"><vendor:state xmlns:vendor="urn:example:vendor:2031" mode="draft"><vendor:note xml:space="preserve"> keep  me </vendor:note><!-- vendor comment --><vendor:empty/></vendor:state></p:ext></p:extLst>`;

const CUSTOM_XML = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\r\n<inv:inventory xmlns:inv="urn:example:inventory" version='2'>\r\n\t<inv:item sku="A&amp;B">Äpfel &lt;rot&gt;</inv:item>\r\n  <!-- single quotes, CRLF and tabs must survive -->\r\n</inv:inventory>\r\n`;
const CUSTOM_BIN = Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + 11) % 256);

function buildDeck(): Uint8Array {
  return deckWith(
    [
      { op: "slide.add", layout: "blank", key: "one" },
      { op: "shape.addText", id: "title", x: 64, y: 60, w: 700, h: 80, text: "Original **title**", style: "h1", color: "accent1" },
      { op: "shape.addShape", id: "box", geometry: "rect", x: 64, y: 200, w: 200, h: 120, fill: "surface", text: "Box" },
      { op: "slide.add", layout: "bullets", key: "two", content: { title: "Second slide", bullets: ["First point", "Second point"] }, notes: "Speaker notes stay", animate: true },
      { op: "slide.add", layout: "blank", key: "three", transition: { type: "morph" } },
      { op: "shape.addText", morphKey: "hero", slide: 3, x: 64, y: 60, w: 500, h: 80, text: "Morph me", style: "h2" },
    ],
    { theme: "editorial", title: "Round trip" },
  ).save();
}

/** What a person (or another tool) does to the file between two agent calls - no Kontor code involved. */
function humanEdit(bytes: Uint8Array): Uint8Array {
  const pkg = OpcPackage.open(bytes);
  for (const part of ["/ppt/slides/slide1.xml", "/ppt/slides/slide2.xml"]) {
    let xml = text(pkg, part);
    expect(xml).toContain("</p:spTree>");
    xml = xml.replace("</p:spTree>", `${FOREIGN_SHAPE}${FOREIGN_PIC_PLACEHOLDER}</p:spTree>`);
    // p:extLst is the last child of p:sld (after p:timing if there is one).
    xml = xml.replace("</p:sld>", `${SLIDE_EXT}</p:sld>`);
    pkg.setBytes(part, new TextEncoder().encode(xml));
  }
  pkg.addPart("/customXml/item1.xml", new TextEncoder().encode(CUSTOM_XML), "application/xml");
  pkg.addPart("/ppt/vendor/state.bin", CUSTOM_BIN, "application/vnd.example.vendor-state");
  pkg.addRel("/ppt/presentation.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml", "/customXml/item1.xml");
  pkg.addRel("/ppt/slides/slide1.xml", "urn:example:vendor:relationship", "/ppt/vendor/state.bin", { id: "rIdHuman1" });
  return pkg.save();
}

/** The XML of one top-level shape, cut out of the slide part text by its cNvPr name. */
function shapeText(slideXml: string, name: string): string {
  const at = slideXml.indexOf(`name="${name}"`);
  expect(at, `shape ${name} present`).toBeGreaterThan(-1);
  const start = slideXml.lastIndexOf("<p:sp>", at);
  const end = slideXml.indexOf("</p:sp>", at) + "</p:sp>".length;
  return slideXml.slice(start, end);
}

describe("round trip: create -> human edit -> patch by id", () => {
  const created = buildDeck();
  const edited = humanEdit(created);
  const before = OpcPackage.open(edited);

  it("opening and saving without any operation changes no part", () => {
    const deck = Deck.open(edited);
    // Reading (inspect, lint, lookups) builds DOMs but must not mark anything as modified.
    lintDeck(deck);
    deck.resolveShape({ id: "kt:title" });
    const after = OpcPackage.open(deck.save());
    expect(after.partNames().sort()).toEqual(before.partNames().sort());
    for (const part of before.partNames()) expect(same(after.getBytes(part), before.getBytes(part)), part).toBe(true);
  });

  it("shape.setText on kt:title changes only that text; foreign shape, extLst and custom parts are untouched", () => {
    const deck = Deck.open(edited);
    const result = run(deck, [{ op: "shape.setText", id: "kt:title", text: "A *new* title" }]);
    expect(result.warnings).toEqual([]);
    const after = OpcPackage.open(deck.save());

    // 1. Same set of parts; every part except the one slide is byte-identical.
    expect(after.partNames().sort()).toEqual(before.partNames().sort());
    const changed = before.partNames().filter((p) => !same(after.getBytes(p), before.getBytes(p)));
    expect(changed).toEqual(["/ppt/slides/slide1.xml"]);
    expect(same(after.getBytes("/customXml/item1.xml"), new TextEncoder().encode(CUSTOM_XML))).toBe(true);
    expect(same(after.getBytes("/ppt/vendor/state.bin"), CUSTOM_BIN)).toBe(true);
    expect(after.contentTypeOf("/ppt/vendor/state.bin")).toBe("application/vnd.example.vendor-state");
    expect(after.getRel("/ppt/slides/slide1.xml", "rIdHuman1")?.partName).toBe("/ppt/vendor/state.bin");

    // 2. Inside the changed slide: the foreign content is still there, character for character.
    const was = text(before, "/ppt/slides/slide1.xml");
    const now = text(after, "/ppt/slides/slide1.xml");
    expect(now).toContain(FOREIGN_SHAPE);
    expect(now).toContain(FOREIGN_PIC_PLACEHOLDER);
    expect(now).toContain(SLIDE_EXT);
    expect(now.endsWith(`${SLIDE_EXT}</p:sld>`)).toBe(true);

    // 3. Strongest form: outside the title shape the part did not change at all.
    const titleWas = shapeText(was, "kt:title");
    const titleNow = shapeText(now, "kt:title");
    expect(titleNow).not.toBe(titleWas);
    expect(now.replace(titleNow, "<TITLE/>")).toBe(was.replace(titleWas, "<TITLE/>"));

    // 4. The text itself: new content, old formatting (size, theme color, heading font) inherited.
    expect(titleNow).toContain("<a:t>A </a:t>");
    expect(titleNow).toMatch(/<a:rPr[^>]* i="1"[^>]*>.*<a:t>new<\/a:t>/);
    expect(titleNow).not.toContain("Original");
    const rPr = (xml: string) => /<a:rPr[^>]*>/.exec(xml)![0];
    expect(/ sz="\d+"/.exec(rPr(titleNow))![0]).toBe(/ sz="\d+"/.exec(rPr(titleWas))![0]);
    expect(titleNow).toContain('<a:schemeClr val="accent1"/>');
    // Geometry and everything else of the shape besides a:p is unchanged.
    const strip = (xml: string) => xml.replace(/<a:p>.*<\/a:p>/s, "<a:p/>");
    expect(strip(titleNow)).toBe(strip(titleWas));
  });

  it("a second save after the patch is stable (no drift on repeated round trips)", () => {
    const deck = Deck.open(edited);
    run(deck, [{ op: "shape.setText", id: "title", text: "A *new* title" }]);
    const once = deck.save();
    const twice = Deck.open(once).save();
    const a = OpcPackage.open(once);
    const b = OpcPackage.open(twice);
    for (const part of a.partNames()) expect(same(a.getBytes(part), b.getBytes(part)), part).toBe(true);
  });

  it("the foreign shape is addressable by slide + shapeId and by its plain name, and keeps its unknown XML when edited", () => {
    const deck = Deck.open(edited);
    run(deck, [
      { op: "shape.setText", slide: 1, shapeId: 77, text: "Changed by id" },
      { op: "shape.update", slide: 2, id: "Rounded Rectangle 76", x: 100, y: 100 },
    ]);
    const after = OpcPackage.open(deck.save());
    const s1 = text(after, "/ppt/slides/slide1.xml");
    const shape = shapeText(s1, "Rounded Rectangle 76");
    expect(shape).toContain("<a:t>Changed by id</a:t>");
    // Unknown and exotic markup of the foreign shape survives an edit of its text ...
    for (const keep of ['<a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{6B1C0A6E-1111-4222-8333-0123456789AB}"/>', '<p:tags r:id="rIdHuman1"/>', '<a:prstTxWarp prst="textArchUp">', '<a:sp3d><a:bevelT w="63500" h="25400"/></a:sp3d>', `descr="Tom &amp; Anna's &quot;box&quot;"`, 'u="wavyHeavy"', '<a:latin typeface="Comic Sans MS" panose="030F0702030302020204"/>']) {
      expect(shape, keep).toContain(keep);
    }
    // ... and of its geometry on the other slide: rotation and flip stay, only the offset moved.
    const s2 = text(after, "/ppt/slides/slide2.xml");
    expect(shapeText(s2, "Rounded Rectangle 76")).toContain('<a:xfrm rot="900000" flipH="1"><a:off x="1270000" y="1270000"/><a:ext cx="1500000" cy="900000"/></a:xfrm>');
    expect(s2).toContain(SLIDE_EXT);
    expect(same(after.getBytes("/ppt/slides/slide3.xml"), before.getBytes("/ppt/slides/slide3.xml"))).toBe(true);
  });

  it("structural operations elsewhere keep the human additions and the untouched slides byte-identical", () => {
    const deck = Deck.open(edited);
    run(deck, [
      { op: "slide.add", layout: "statement", key: "four", content: { statement: "One more thing." } },
      { op: "slide.move", slide: "four", to: 2 },
      { op: "shape.setText", id: "kt:hero", text: "Morphed" },
      { op: "anim.add", id: "kt:two.title", effect: "fade" },
    ]);
    const after = OpcPackage.open(deck.save());
    expect(same(after.getBytes("/ppt/slides/slide1.xml"), before.getBytes("/ppt/slides/slide1.xml"))).toBe(true);
    expect(same(after.getBytes("/customXml/item1.xml"), before.getBytes("/customXml/item1.xml"))).toBe(true);
    for (const part of before.partNames().filter((p) => /theme|slideMaster|slideLayout|notesSlide|docProps|vendor/.test(p))) {
      // The deck's own custom properties record the slide registry (kontor.slides), which gains the new slide "four"; nothing else changes.
      if (part === "/docProps/custom.xml") {
        const strip = (s: string) => s.replace(/<property [^>]*name="kontor.slides">.*?<\/property>/, "");
        expect(strip(text(after, part))).toBe(strip(text(before, part)));
        expect(text(after, part)).toContain(`"four":`);
        continue;
      }
      expect(same(after.getBytes(part), before.getBytes(part)), part).toBe(true);
    }
    // Slide 2 got an animation: timing changed, but the human extLst is still the last child and the foreign shape is intact.
    const s2 = text(after, "/ppt/slides/slide2.xml");
    expect(s2).toContain(FOREIGN_SHAPE);
    expect(s2.endsWith(`</p:timing>${SLIDE_EXT}</p:sld>`)).toBe(true);
    // The morph shape keeps its !! name after a text change.
    expect(text(after, "/ppt/slides/slide3.xml")).toContain('name="!!kt:hero"');
    expect(after.relsByType("/ppt/presentation.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml")).toHaveLength(1);
    const reopened = Deck.open(after.save());
    expect(reopened.slides().map((s) => s.key)).toEqual(["one", "four", "two", "three"]);
  });

  it("a failed batch leaves the human-edited file exactly as it was", () => {
    const deck = Deck.open(edited);
    const r = execute(deck, [{ op: "shape.setText", id: "kt:title", text: "x" }, { op: "shape.remove", id: "kt:does-not-exist" }]);
    expect(r.ok).toBe(false);
    expect(r.error!.message).toContain("kt:does-not-exist not found; existing ids:");
    const after = OpcPackage.open(deck.save());
    for (const part of before.partNames()) expect(same(after.getBytes(part), before.getBytes(part)), part).toBe(true);
  });
});

// Real PowerPoint-authored decks (research corpus, not part of the repository). Skipped when absent.
const FIXTURES = fileURLToPath(new URL("../../../.tmp/research/fixtures/poi", import.meta.url));
const real = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((f) => f.endsWith(".pptx")).sort().slice(0, 40) : [];

describe.skipIf(real.length === 0)("round trip on PowerPoint-authored files", () => {
  it(`opens, inspects and re-saves ${real.length} real decks without changing a byte of any part`, () => {
    let checked = 0;
    for (const file of real) {
      const bytes = readFileSync(`${FIXTURES}/${file}`);
      let deck: Deck;
      try {
        deck = Deck.open(bytes);
      } catch {
        continue; // deliberately broken corpus files (encrypted, truncated)
      }
      const source = OpcPackage.open(bytes);
      try {
        lintDeck(deck);
      } catch (e) {
        throw new Error(`lint crashed on ${file}: ${(e as Error).message}`);
      }
      const after = OpcPackage.open(deck.save());
      for (const part of source.partNames()) expect(same(after.getBytes(part), source.getBytes(part)), `${file} ${part}`).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(real.length / 2);
  });

  it("patches one text in a real deck and changes exactly one slide part", () => {
    let patched = 0;
    for (const file of real) {
      const bytes = readFileSync(`${FIXTURES}/${file}`);
      let deck: Deck;
      try {
        deck = Deck.open(bytes);
      } catch {
        continue;
      }
      const slide = deck.slides()[0];
      const target = slide?.shapes().find((s) => s.kind === "sp" && s.el.getElementsByTagName("a:t").length > 0);
      if (!slide || !target) continue;
      const source = OpcPackage.open(bytes);
      run(deck, [{ op: "shape.setText", slide: 1, shapeId: target.shapeId, text: "Patched by Kontor" }]);
      const after = OpcPackage.open(deck.save());
      const changed = source.partNames().filter((p) => !same(after.getBytes(p), source.getBytes(p)));
      expect(changed, file).toEqual([slide.part]);
      expect(text(after, slide.part)).toContain("Patched by Kontor");
      if (++patched >= 12) break;
    }
    expect(patched).toBeGreaterThan(3);
  });
});

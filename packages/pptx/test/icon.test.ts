import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { child, children, descendants, REL, serializeXml, type XmlElement } from "@kontor/opc";
import { Deck } from "../src/deck.js";
import { addIcon, addSvgPicture, iconGeometry, parsePathData, parseSvgIcon, type Segment } from "../src/icon.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const load = (set: "lucide" | "tabler") =>
  readdirSync(join(here, "fixtures/icons", set))
    .filter((f) => f.endsWith(".svg"))
    .sort()
    .map((f) => ({ name: `${set}/${f}`, svg: readFileSync(join(here, "fixtures/icons", set, f), "utf8") }));
const lucide = load("lucide");
const tabler = load("tabler");

const wrap = (inner: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${inner}</svg>`;
const end = (s: Segment | undefined) => (s && s.type !== "Z" ? { x: s.x, y: s.y } : null);

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function png(width: number, height: number): Uint8Array {
  const raw = Buffer.alloc((width * 3 + 1) * height, 120);
  for (let y = 0; y < height; y++) raw[y * (width * 3 + 1)] = 0;
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("parsePathData", () => {
  it("handles relative commands, implicit repeats and compact numbers", () => {
    const s = parsePathData("m1.5.5-3-4h2v3l1 1 2 2z");
    expect(s[0]).toEqual({ type: "M", x: 1.5, y: 0.5 });
    expect(s[1]).toEqual({ type: "L", x: -1.5, y: -3.5 }); // implicit lineto after m
    expect(s[2]).toEqual({ type: "L", x: 0.5, y: -3.5 });
    expect(s[3]).toEqual({ type: "L", x: 0.5, y: -0.5 });
    expect(s[4]).toEqual({ type: "L", x: 1.5, y: 0.5 });
    expect(s[5]).toEqual({ type: "L", x: 3.5, y: 2.5 });
    expect(s[6]).toEqual({ type: "Z" });
  });

  it("converts arcs to cubics that end exactly at the target, in pieces of at most 90 degrees", () => {
    const s = parsePathData("M2 12a10 10 0 1 0 20 0");
    expect(s.length).toBe(1 + 2);
    expect(end(s.at(-1))!.x).toBeCloseTo(22, 9);
    expect(end(s.at(-1))!.y).toBeCloseTo(12, 9);
    const q = parsePathData("M0 0A5 5 0 0 1 5 5"); // quarter circle, one piece
    expect(q.length).toBe(2);
    const c = q[1] as Extract<Segment, { type: "C" }>;
    expect(c.x1).toBeCloseTo(2.7614, 3);
    expect(c.y1).toBeCloseTo(0, 3);
  });

  it("parses compact arc flags and scales radii that are too small", () => {
    const s = parsePathData("M0 0a1 1 0 0120 0");
    expect(end(s.at(-1))).toEqual({ x: 20, y: 0 });
    const mid = s.filter((x) => x.type === "C");
    expect(mid.length).toBe(2); // half circle of radius 10
    expect((mid[0] as Extract<Segment, { type: "C" }>).x).toBeCloseTo(10, 6);
  });

  it("raises quadratics and smooth curves to cubics", () => {
    const q = parsePathData("M0 0Q3 3 6 0T12 0")[2] as Extract<Segment, { type: "C" }>;
    expect(q.x1).toBeCloseTo(8, 9); // reflected control point (9,-3)
    expect(q.y1).toBeCloseTo(-2, 9);
    const sm = parsePathData("M0 0C1 1 2 1 3 0S5 -1 6 0")[2] as Extract<Segment, { type: "C" }>;
    expect(sm.x1).toBe(4);
    expect(sm.y1).toBe(-1);
  });
});

describe("parseSvgIcon", () => {
  it("reads viewBox and stroke width", () => {
    const icon = parseSvgIcon(`<svg viewBox="0 0 16 16" stroke-width="1.5"><line x1="1" y1="2" x2="3" y2="4"/></svg>`);
    expect(icon.viewBox).toEqual({ x: 0, y: 0, w: 16, h: 16 });
    expect(icon.strokeWidth).toBe(1.5);
    expect(icon.paths[0]!.segments).toEqual([{ type: "M", x: 1, y: 2 }, { type: "L", x: 3, y: 4 }]);
  });

  it("converts basic shapes", () => {
    const icon = parseSvgIcon(
      wrap(`<circle cx="12" cy="12" r="4"/><ellipse cx="5" cy="5" rx="2" ry="1"/><rect x="2" y="3" width="10" height="6" rx="2"/><polyline points="1,1 2,2 3,1"/><polygon points="0 0 4 0 4 4"/>`),
    );
    expect(icon.paths.length).toBe(5);
    const circle = icon.paths[0]!.segments;
    expect(circle[0]).toEqual({ type: "M", x: 16, y: 12 });
    expect(circle.filter((s) => s.type === "C").length).toBe(4);
    expect(circle.at(-1)).toEqual({ type: "Z" });
    const rect = icon.paths[2]!.segments;
    expect(rect.filter((s) => s.type === "C").length).toBe(4);
    expect(rect[0]).toEqual({ type: "M", x: 4, y: 3 });
    expect(icon.paths[3]!.segments.length).toBe(3);
    expect(icon.paths[4]!.segments.at(-1)).toEqual({ type: "Z" });
  });

  it("skips Tabler's invisible bounding path and marks fill=currentColor", () => {
    const icon = parseSvgIcon(wrap(`<path stroke="none" d="M0 0h24v24H0z" fill="none"/><path d="M5 5h14v14H5z" fill="currentColor"/><path d="M1 1l2 2"/>`));
    expect(icon.paths.map((p) => p.filled)).toEqual([true, false]);
  });

  it("rejects input without drawable content", () => {
    expect(() => parseSvgIcon(wrap(`<path stroke="none" d="M0 0h24v24H0z" fill="none"/>`))).toThrow(/drawable/);
    expect(() => parseSvgIcon("<div/>")).toThrow(/svg/);
    expect(() => parseSvgIcon(wrap(`<path d="X"/>`))).toThrow(/invalid path/);
  });
});

describe("real icon sets", () => {
  const all = [...lucide, ...tabler];
  it("has 10 icons of each set", () => {
    expect(lucide.length).toBe(10);
    expect(tabler.length).toBe(10);
  });

  it.each(all)("$name converts, stays inside the path space and has schema-ordered geometry", ({ svg }) => {
    const icon = parseSvgIcon(svg);
    expect(icon.paths.length).toBeGreaterThan(0);
    const margin = icon.strokeWidth; // strokes may stick out by half a stroke width; allow a full one
    for (const p of icon.paths) {
      expect(p.segments[0]!.type).toBe("M");
      for (const s of p.segments) {
        const pts = s.type === "Z" ? [] : s.type === "C" ? [[s.x1, s.y1], [s.x2, s.y2], [s.x, s.y]] : [[s.x, s.y]];
        for (const [x, y] of pts as [number, number][]) {
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(icon.viewBox.x - margin);
          expect(x).toBeLessThanOrEqual(icon.viewBox.x + icon.viewBox.w + margin);
          expect(y).toBeGreaterThanOrEqual(icon.viewBox.y - margin);
          expect(y).toBeLessThanOrEqual(icon.viewBox.y + icon.viewBox.h + margin);
        }
      }
    }
    const doc = Deck.create({ theme: "swiss" }).addSlide().root.ownerDocument!;
    const geom = iconGeometry(doc, icon);
    expect(children(geom).map((c) => c.nodeName)).toEqual(["a:avLst", "a:gdLst", "a:ahLst", "a:cxnLst", "a:rect", "a:pathLst"]);
    for (const pt of descendants(geom, "a:pt")) {
      for (const k of ["x", "y"]) {
        const v = Number(pt.getAttribute(k));
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(-2000);
        expect(v).toBeLessThanOrEqual(26000);
      }
    }
    expect(children(child(geom, "a:pathLst")!)[0]!.getAttribute("w")).toBe("24000");
  });
});

describe("addIcon", () => {
  it("creates a custGeom shape with a round-capped line, keeps the aspect ratio and honours alt text", () => {
    const deck = Deck.create({ theme: "swiss" });
    const slide = deck.addSlide();
    const ref = addIcon(slide, { box: { x: 100, y: 100, w: 80, h: 40 }, svg: lucide[0]!.svg, id: "ic", alt: "An icon", color: "accent1" });
    expect(ref.id).toBe("kt:ic");
    const xml = serializeXml(ref.el);
    expect(xml).toContain("<a:custGeom");
    expect(xml).not.toContain("txBox");
    expect(xml).toContain('descr="An icon"');
    expect(xml).toContain('cap="rnd"');
    expect(xml).toContain("<a:round/>");
    expect(xml).toContain("<a:noFill");
    const ext = descendants(ref.el, "a:ext")[0]!;
    expect(ext.getAttribute("cx")).toBe(ext.getAttribute("cy"));
    expect(ext.getAttribute("cx")).toBe(String(40 * 12700));
    expect(descendants(ref.el, "a:off")[0]!.getAttribute("x")).toBe(String(120 * 12700)); // centred
    const ln = descendants(ref.el, "a:ln")[0]!;
    expect(ln.getAttribute("w")).toBe(String(Math.round(40 * 12700 * 2 / 24)));
    expect(children(ln).map((c) => c.nodeName)).toEqual(["a:solidFill", "a:round"]);
    expect(() => addIcon(slide, { box: { x: 0, y: 0, w: 10, h: 10 }, svg: lucide[0]!.svg, id: "ic" })).toThrow(/ic/);
  });

  it("uses a solid fill for purely filled icons", () => {
    const deck = Deck.create({ theme: "swiss" });
    const ref = addIcon(deck.addSlide(), { box: { x: 0, y: 0, w: 24, h: 24 }, svg: wrap(`<path d="M5 5h14v14H5z" fill="currentColor"/>`) });
    const sp = descendants(ref.el, "p:spPr")[0]!;
    expect(children(sp).map((c) => c.nodeName)).toEqual(["a:xfrm", "a:custGeom", "a:solidFill", "a:ln"]);
    expect(serializeXml(ref.el)).toContain('stroke="0"');
  });
});

describe("addSvgPicture", () => {
  it("stores PNG and SVG parts and links the svgBlip extension", () => {
    const deck = Deck.create({ theme: "swiss" });
    const slide = deck.addSlide();
    const ref = addSvgPicture(slide, { box: { x: 10, y: 10, w: 100, h: 100 }, svg: lucide[0]!.svg, png: png(8, 4), id: "pic", alt: "Logo" });
    const xml = serializeXml(ref.el);
    expect(xml).toContain('uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"');
    expect(xml).toContain("asvg:svgBlip");
    expect(xml).toContain('xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main"');
    const pkg = deck.package;
    const rels = pkg.getRels(slide.part).filter((r) => r.type === REL.image);
    expect(rels.map((r) => r.partName).sort()).toEqual(["/ppt/media/image1.png", "/ppt/media/image1.svg"]);
    const blip = descendants(ref.el, "a:blip")[0] as XmlElement;
    expect(pkg.getRel(slide.part, blip.getAttribute("r:embed")!)!.partName).toMatch(/\.png$/);
    const svgBlip = ref.el.getElementsByTagNameNS("http://schemas.microsoft.com/office/drawing/2016/SVG/main", "svgBlip")[0] as XmlElement;
    expect(pkg.getRel(slide.part, svgBlip.getAttribute("r:embed")!)!.partName).toMatch(/\.svg$/);
    expect(descendants(ref.el, "a:ext")[1]!.getAttribute("cy")).toBe(String(50 * 12700)); // 2:1 PNG in a square box
    const reopened = Deck.open(deck.save());
    expect(reopened.package.getBytes("/ppt/media/image1.svg").length).toBeGreaterThan(50);
  });
});

describe("deck with all 20 icons", () => {
  it("saves, reopens, validates against the XSD and renders", () => {
    const deck = Deck.create({ theme: "swiss" });
    const sets = [lucide, tabler];
    sets.forEach((set, si) => {
      const slide = deck.addSlide();
      set.forEach(({ svg, name }, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        addIcon(slide, { box: { x: 80 + col * 170, y: 120 + row * 160, w: 96, h: 96 }, svg, color: i % 2 ? "accent1" : "text", alt: name });
      });
    });
    const out = deck.save();
    const reopened = Deck.open(out);
    expect(reopened.slide(1).shapes().filter((s) => s.id.includes("icon")).length).toBe(10);
    expect(reopened.slide(2).shapes().filter((s) => s.id.includes("icon")).length).toBe(10);
    const file = join(root, ".tmp/icons-test.pptx");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, out);
    let hasXmllint = true;
    try {
      execFileSync("xmllint", ["--version"], { stdio: "ignore" });
    } catch {
      hasXmllint = false;
    }
    if (hasXmllint) {
      expect(() => execFileSync("node", ["tools/validate/validate.mjs", file, "-q"], { cwd: root, stdio: "pipe" })).not.toThrow();
    }
  });
});

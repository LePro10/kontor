import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  OpcPackage, NS, REL, attr, child, children, descendants, fragmentOne, h, insertInOrder, parseXml, relativeTarget,
  relsPartName, resolveTarget, select, selectOne, serializeXml, textOf,
} from "../src/index.js";

const TRICKY_SLIDE =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  `<p:sld xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}" xmlns:mc="${NS.mc}" mc:Ignorable="p14">` +
  '<p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Line&#xA;break &amp; &quot;quotes&quot;" descr="a&#x9;tab"/></p:nvSpPr>' +
  '<p:txBody><a:p><a:r><a:t xml:space="preserve">  two  spaces &lt;tag&gt; </a:t></a:r></a:p></p:txBody></p:sp></p:spTree>' +
  '<p:extLst><p:ext uri="{X}"><foo:bar xmlns:foo="urn:foo" foo:baz="1"><foo:inner/></foo:bar></p:ext></p:extLst></p:cSld>' +
  '<mc:AlternateContent><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">' +
  '<p:transition p14:dur="700"><p:fade/></p:transition></mc:Choice><mc:Fallback><p:transition><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>' +
  "</p:sld>";

function fixture(): Uint8Array {
  return zipSync({
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(`<?xml version="1.0"?><Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${REL.officeDocument}" Target="ppt/presentation.xml"/></Relationships>`),
    "ppt/presentation.xml": strToU8(`<p:presentation xmlns:p="${NS.p}"/>`),
    "ppt/slides/slide1.xml": strToU8(TRICKY_SLIDE),
    "ppt/slides/_rels/slide1.xml.rels": strToU8(`<Relationships xmlns="${NS.rel}"><Relationship Id="rId7" Type="${REL.slideLayout}" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId9" Type="${REL.hyperlink}" Target="https://example.com/a?b=1&amp;c=2" TargetMode="External"/></Relationships>`),
    "customXml/item1.xml": strToU8("<custom>\n  <weird attr='single'/>\n</custom>\n"),
    "ppt/media/image1.bin": new Uint8Array([0, 1, 2, 255, 254]),
  });
}

describe("OpcPackage", () => {
  it("writes untouched parts byte-identically, even after reading them as DOM", () => {
    const src = fixture();
    const before = unzipSync(src);
    const pkg = OpcPackage.open(src);
    for (const name of pkg.partNames()) if (/\.(xml|rels)$/.test(name)) pkg.getXml(name);
    pkg.getRels("/ppt/slides/slide1.xml");
    pkg.contentTypeOf("/ppt/slides/slide1.xml");
    const after = unzipSync(pkg.save());
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    for (const [name, bytes] of Object.entries(before)) expect(after[name], name).toEqual(bytes);
  });

  it("re-serializes only modified parts and keeps tricky XML semantically intact", () => {
    const src = fixture();
    const before = unzipSync(src);
    const pkg = OpcPackage.open(src);
    const doc = pkg.editXml("/ppt/slides/slide1.xml");
    selectOne(doc, "p:sld/p:cSld/p:spTree/p:sp/p:nvSpPr/p:cNvPr")!.setAttribute("id", "3");
    const after = unzipSync(pkg.save());
    for (const name of Object.keys(before)) {
      if (name === "ppt/slides/slide1.xml") continue;
      expect(after[name], name).toEqual(before[name]);
    }
    const text = strFromU8(after["ppt/slides/slide1.xml"]!);
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true);
    const re = parseXml(text);
    const nv = selectOne(re, "p:sld/p:cSld/p:spTree/p:sp/p:nvSpPr/p:cNvPr")!;
    expect(nv.getAttribute("id")).toBe("3");
    expect(nv.getAttribute("name")).toBe('Line\nbreak & "quotes"');
    expect(nv.getAttribute("descr")).toBe("a\ttab");
    const t = selectOne(re, "p:sld//a:t")!;
    expect(textOf(t)).toBe("  two  spaces <tag> ");
    expect(attr(t, "xml:space")).toBe("preserve");
    // foreign extension with its own namespace survives
    expect(text).toContain('<foo:bar xmlns:foo="urn:foo" foo:baz="1"><foo:inner/></foo:bar>');
    // markup-compatibility wrapper and attributes survive
    expect(text).toContain('mc:Ignorable="p14"');
    expect(text).toContain('<mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14"><p:transition p14:dur="700">');
    // no namespace declarations were duplicated onto descendants
    expect(text.match(/xmlns:a=/g)!.length).toBe(1);
  });

  it("manages parts, content types and relationships", () => {
    const pkg = OpcPackage.open(fixture());
    expect(pkg.contentTypeOf("/ppt/slides/slide1.xml")).toContain("slide+xml");
    expect(pkg.contentTypeOf("/customXml/item1.xml")).toBe("application/xml");
    const rels = pkg.getRels("/ppt/slides/slide1.xml");
    expect(rels.map((r) => r.id)).toEqual(["rId7", "rId9"]);
    expect(rels[0]!.partName).toBe("/ppt/slideLayouts/slideLayout1.xml");
    expect(rels[1]).toMatchObject({ external: true, partName: null, target: "https://example.com/a?b=1&c=2" });

    const name = pkg.nextPartName("/ppt/slides/slide%d.xml");
    expect(name).toBe("/ppt/slides/slide2.xml");
    pkg.addPart(name, `<p:sld xmlns:p="${NS.p}"/>`, "application/vnd.openxmlformats-officedocument.presentationml.slide+xml");
    const id = pkg.addRel("/ppt/presentation.xml", REL.slide, name);
    expect(id).toBe("rId1");
    expect(pkg.getRel("/ppt/presentation.xml", id)!.target).toBe("slides/slide2.xml");
    expect(pkg.addRel("/ppt/slides/slide1.xml", REL.image, "/ppt/media/image1.bin")).toBe("rId10");
    expect(pkg.getRel("/ppt/slides/slide1.xml", "rId10")!.target).toBe("../media/image1.bin");
    expect(pkg.inboundRels(name).map((r) => r.source)).toEqual(["/ppt/presentation.xml"]);

    pkg.addPart("/ppt/media/image2.png", new Uint8Array([1, 2, 3]), "image/png", { asDefault: true });
    expect(pkg.contentTypeOf("/ppt/media/image2.png")).toBe("image/png");

    const reopened = OpcPackage.open(pkg.save());
    expect(reopened.contentTypeOf("/ppt/slides/slide2.xml")).toContain("slide+xml");
    expect(reopened.contentTypeOf("/ppt/media/image9.png")).toBe("image/png");
    expect(reopened.getRels("/ppt/presentation.xml")).toHaveLength(1);

    reopened.removeRel("/ppt/presentation.xml", "rId1");
    reopened.removePart(name);
    expect(reopened.hasPart(name)).toBe(false);
    expect(reopened.contentTypeOf(name)).toBe("application/xml"); // only the Default is left
    expect(reopened.getRels("/ppt/presentation.xml")).toHaveLength(0);
  });

  it("snapshot/restore rolls back edits, added parts and relationships", () => {
    const pkg = OpcPackage.open(fixture());
    const snap = pkg.snapshot();
    pkg.editXml("/ppt/slides/slide1.xml").documentElement!.setAttribute("show", "0");
    pkg.addPart("/ppt/new.xml", "<x/>", "application/xml");
    pkg.addRel("/", REL.coreProps, "/docProps/core.xml");
    pkg.restore(snap);
    expect(pkg.hasPart("/ppt/new.xml")).toBe(false);
    expect(pkg.getRels("/")).toHaveLength(1);
    expect(pkg.getXml("/ppt/slides/slide1.xml").documentElement!.hasAttribute("show")).toBe(false);
    const before = unzipSync(fixture());
    const after = unzipSync(pkg.save());
    for (const [name, bytes] of Object.entries(before)) expect(after[name], name).toEqual(bytes);
  });

  it("rejects non-packages with a clear error", () => {
    expect(() => OpcPackage.open(new Uint8Array([1, 2, 3]))).toThrow(/Not a valid zip/);
    expect(() => OpcPackage.open(zipSync({ "a.txt": strToU8("x") }))).toThrow(/Content_Types/);
  });
});

describe("path helpers", () => {
  it("resolves and relativizes targets", () => {
    expect(relsPartName("/")).toBe("/_rels/.rels");
    expect(relsPartName("/ppt/slides/slide1.xml")).toBe("/ppt/slides/_rels/slide1.xml.rels");
    expect(resolveTarget("/ppt/slides/slide1.xml", "../media/image1.png")).toBe("/ppt/media/image1.png");
    expect(resolveTarget("/", "ppt/presentation.xml")).toBe("/ppt/presentation.xml");
    expect(resolveTarget("/ppt/presentation.xml", "/docProps/app.xml")).toBe("/docProps/app.xml");
    expect(relativeTarget("/ppt/slides/slide1.xml", "/ppt/media/image1.png")).toBe("../media/image1.png");
    expect(relativeTarget("/ppt/presentation.xml", "/ppt/slides/slide1.xml")).toBe("slides/slide1.xml");
    expect(relativeTarget("/", "/ppt/presentation.xml")).toBe("ppt/presentation.xml");
    expect(relativeTarget("/ppt/slides/slide1.xml", "/ppt/slides/slide2.xml")).toBe("slide2.xml");
  });
});

describe("xml helpers", () => {
  const doc = parseXml(TRICKY_SLIDE);
  it("selects by namespace-aware paths", () => {
    expect(select(doc, "p:sld/p:cSld/p:spTree/p:sp")).toHaveLength(1);
    expect(select(doc, "//a:t")).toHaveLength(1);
    expect(select(doc, "p:sld//p:cNvPr[@id='2']")).toHaveLength(1);
    expect(select(doc, "p:sld//p:cNvPr[@id='9']")).toHaveLength(0);
    expect(select(doc, "p:sld//p:cNvPr[@descr]")).toHaveLength(1);
    expect(descendants(doc, "p:transition")).toHaveLength(2);
    expect(child(doc.documentElement!, "p:cSld")).not.toBeNull();
  });

  it("builds elements and inserts them in schema order without redundant xmlns", () => {
    const d = parseXml(`<p:sld xmlns:a="${NS.a}" xmlns:p="${NS.p}"><p:cSld/><p:extLst/></p:sld>`);
    const root = d.documentElement!;
    const order = ["p:cSld", "p:clrMapOvr", "p:transition", "p:timing", "p:extLst"];
    insertInOrder(root, h(d, "p:timing"), order);
    insertInOrder(root, h(d, "p:clrMapOvr", null, h(d, "a:masterClrMapping")), order);
    insertInOrder(root, fragmentOne(d, '<p:transition spd="slow"><p:fade/></p:transition>'), order);
    expect(children(root).map((e) => e.nodeName)).toEqual(["p:cSld", "p:clrMapOvr", "p:transition", "p:timing", "p:extLst"]);
    const out = serializeXml(d);
    expect(out.match(/xmlns:p=/g)!.length).toBe(1);
    expect(out.match(/xmlns:a=/g)!.length).toBe(1);
    const link = h(d, "a:hlinkClick", { "r:id": "rId3" });
    expect(serializeXml(link)).toContain(`xmlns:r="${NS.r}"`);
    expect(attr(link, "r:id")).toBe("rId3");
  });
});

/**
 * The file is the truth: a document that a person changed in Word in between is opened, patched
 * and saved - and everything Kontor did not touch stays as it was. Other parts byte for byte,
 * and inside the main part the foreign markup character for character.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { OpcPackage } from "@kontor/opc";
import { Document, inspectDocument, lintDocument, listBlocks, listComments, resolveBlock, visibleText } from "../src/index.js";
import { docWith, png, run } from "./helpers.js";

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../tools/validate/test/fixtures/${name}`, import.meta.url))));
const MAIN = "/word/document.xml";
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

/** What Word leaves behind that Kontor has never heard of. */
const FOREIGN_PARAGRAPH =
  '<w:p w14:paraId="1A2B3C4D" w14:textId="77777777" w:rsidR="00F00F00" w:rsidRDefault="00F00F00" w:rsidP="00C0FFEE">' +
  '<w:pPr><w:framePr w:w="2880" w:hSpace="141" w:wrap="around" w:vAnchor="text" w:hAnchor="page" w:x="1418" w:y="1"/><w:rPr><w:lang w:val="fr-FR"/></w:rPr></w:pPr>' +
  '<mc:AlternateContent><mc:Choice Requires="w14"><w:r><w:t xml:space="preserve"> choice &amp; "quoted" </w:t></w:r></mc:Choice><mc:Fallback><w:r><w:t>fallback</w:t></w:r></mc:Fallback></mc:AlternateContent>' +
  '<w:proofErr w:type="spellStart"/><w:r w:rsidRPr="00AA00AA"><w:rPr><w14:ligatures w14:val="standard"/></w:rPr><w:t>Ünïcödé — &lt;tag&gt; 你好</w:t></w:r><w:proofErr w:type="spellEnd"/>' +
  '<w:smartTag w:uri="urn:example" w:element="thing"><w:r><w:t>smart</w:t></w:r></w:smartTag></w:p>';
const CUSTOM_XML = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<b:Sources xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"  SelectedStyle="\\APA.XSL"><!-- kept --></b:Sources>\n';

function kontorDocument(): Uint8Array {
  return docWith([
    { op: "section.update", footer: { center: "{page}" } },
    { op: "heading.add", text: "Report", id: "h" },
    { op: "paragraph.add", id: "lead", text: "The lead paragraph with a note.[^A footnote.]" },
    { op: "list.add", id: "points", kind: "number", items: ["One", "Two"] },
    { op: "table.add", id: "data", rows: [["Key", "Value"], ["a", "1"]] },
    { op: "image.add", src: png(20, 10), alt: "A picture", id: "pic" },
    { op: "paragraph.add", id: "tail", text: "The tail paragraph." },
  ]).save();
}

/** Simulate a person working on the file in Word between two agent calls. */
function humanEdit(bytes: Uint8Array): Uint8Array {
  const pkg = OpcPackage.open(bytes);
  let xml = dec(pkg.getBytes(MAIN));
  // Word stamps revision ids on existing paragraphs and adds a paragraph of its own.
  xml = xml.replace("<w:t>The tail paragraph.</w:t>", '<w:t xml:space="preserve">The tail paragraph, </w:t></w:r><w:r w:rsidR="00B0B0B0"><w:rPr><w:i/></w:rPr><w:t>edited by hand.</w:t>');
  const at = xml.lastIndexOf("<w:sectPr");
  xml = xml.slice(0, at) + FOREIGN_PARAGRAPH + xml.slice(at);
  pkg.setBytes(MAIN, new TextEncoder().encode(xml));
  pkg.addPart("/customXml/item1.xml", CUSTOM_XML, "application/xml");
  pkg.addRel(MAIN, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml", "../customXml/item1.xml");
  pkg.addPart("/word/webSettings.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<w:webSettings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:optimizeForBrowser/></w:webSettings>', "application/vnd.openxmlformats-officedocument.wordprocessingml.webSettings+xml");
  pkg.addRel(MAIN, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/webSettings", "webSettings.xml");
  return pkg.save();
}

function changedParts(before: Uint8Array, after: Uint8Array): { changed: string[]; added: string[]; removed: string[] } {
  const a = OpcPackage.open(before);
  const b = OpcPackage.open(after);
  const names = new Set(a.partNames());
  return {
    changed: a.partNames().filter((n) => b.hasPart(n) && Buffer.compare(a.getBytes(n), b.getBytes(n)) !== 0),
    added: b.partNames().filter((n) => !names.has(n)),
    removed: a.partNames().filter((n) => !b.hasPart(n)),
  };
}

describe("round trip of a Kontor document that was edited by hand", () => {
  const edited = humanEdit(kontorDocument());

  it("opening and saving without a change keeps every part byte-identical", () => {
    const doc = Document.open(edited);
    inspectDocument(doc);
    lintDocument(doc);
    expect(changedParts(edited, doc.save())).toEqual({ changed: [], added: [], removed: [] });
  });

  it("paragraph.setText on kt:lead changes only that paragraph; the hand-made markup survives character for character", () => {
    const doc = Document.open(edited);
    expect(listBlocks(doc).map((b) => b.id).filter(Boolean)).toEqual(["kt:h", "kt:lead", "kt:points", "kt:data", "kt:pic", "kt:tail"]);
    expect(visibleText(resolveBlock(doc, "kt:tail").el).trim()).toBe("The tail paragraph, edited by hand.");
    run(doc, [{ op: "paragraph.setText", id: "lead", text: "A new lead, **shorter**." }]);
    const saved = doc.save();
    const diff = changedParts(edited, saved);
    // The footnote went with the old text, so the footnotes part changed too - nothing else did.
    expect(diff).toEqual({ changed: [MAIN, "/word/footnotes.xml"], added: [], removed: [] });
    const before = dec(OpcPackage.open(edited).getBytes(MAIN));
    const after = dec(OpcPackage.open(saved).getBytes(MAIN));
    expect(after).toContain(FOREIGN_PARAGRAPH);
    expect(after).toContain('<w:r w:rsidR="00B0B0B0"><w:rPr><w:i/></w:rPr><w:t>edited by hand.</w:t>');
    // Everything outside the one content control is the same string as before.
    const cut = (xml: string) => {
      const from = xml.lastIndexOf("<w:sdt>", xml.indexOf('<w:tag w:val="kt:lead"/>'));
      const to = xml.indexOf("</w:sdt>", from) + "</w:sdt>".length;
      expect(from).toBeGreaterThan(0);
      return xml.slice(0, from) + xml.slice(to);
    };
    expect(cut(after)).toBe(cut(before));
    expect(OpcPackage.open(saved).getBytes("/customXml/item1.xml")).toEqual(OpcPackage.open(edited).getBytes("/customXml/item1.xml"));
  });

  it("structural operations elsewhere leave the hand-made paragraph and the unknown parts alone", () => {
    const doc = Document.open(edited);
    run(doc, [
      { op: "heading.add", text: "Appendix", id: "appendix" },
      { op: "list.add", items: ["More"], endOf: "kt:appendix" },
      { op: "table.addRow", id: "data", cells: ["b", "2"] },
      { op: "comment.add", id: "tail", text: "edited by hand", comment: "Who?" },
      { op: "revision.delete", id: "tail", text: "The tail" },
      { op: "paragraph.move", id: "points", after: "kt:data" },
      { op: "section.update", header: "Draft" },
    ]);
    const saved = doc.save();
    const diff = changedParts(edited, saved);
    expect(diff.removed).toEqual([]);
    expect(diff.changed).not.toContain("/word/styles.xml");
    expect(diff.changed).not.toContain("/word/theme/theme1.xml");
    expect(diff.changed).not.toContain("/customXml/item1.xml");
    expect(diff.changed).not.toContain("/word/webSettings.xml");
    expect(diff.changed).not.toContain("/word/footnotes.xml");
    expect(dec(OpcPackage.open(saved).getBytes(MAIN))).toContain(FOREIGN_PARAGRAPH);
    const again = Document.open(saved);
    expect(listComments(again)).toHaveLength(1);
    expect(listBlocks(again).map((b) => b.id).filter(Boolean)).toEqual(["kt:h", "kt:lead", "kt:data", "kt:points", "kt:pic", "kt:tail", "kt:appendix"]);
  });
});

describe("documents written by Word", () => {
  for (const name of ["default.docx", "office-comments-ac.docx"]) {
    const bytes = fixture(name);

    it(`${name}: open, inspect, lint and save changes no byte of any part`, () => {
      const doc = Document.open(bytes);
      expect((inspectDocument(doc) as { blockCount: number }).blockCount).toBe(listBlocks(doc).length);
      lintDocument(doc);
      expect(changedParts(bytes, doc.save())).toEqual({ changed: [], added: [], removed: [] });
    });

    it(`${name}: one added paragraph changes the main part only, and only by that paragraph`, () => {
      const doc = Document.open(bytes);
      const main = doc.mainPart;
      run(doc, [{ op: "paragraph.add", text: "Added by Kontor: ä & <b>" }]);
      const saved = doc.save();
      expect(changedParts(bytes, saved)).toEqual({ changed: [main], added: [], removed: [] });
      const before = dec(OpcPackage.open(bytes).getBytes(main));
      const after = dec(OpcPackage.open(saved).getBytes(main));
      const added = /<w:p><w:r><w:t>Added by Kontor: ä &amp; &lt;b><\/w:t><\/w:r><\/w:p>|<w:p><w:r><w:t>Added by Kontor: ä &amp; &lt;b&gt;<\/w:t><\/w:r><\/w:p>/.exec(after);
      expect(added, "the new paragraph is plain markup").not.toBeNull();
      // Compared from the root element on: the serializer normalises the line break after the XML
      // declaration, drops white space after the root, and writes the character reference of a
      // line feed in an attribute as &#10; where Word wrote &#xA; (same character, VML gfxdata).
      const root = (xml: string) => xml.slice(xml.indexOf("<w:document"), xml.lastIndexOf("</w:document>")).replaceAll("&#xA;", "&#10;");
      expect(root(after.replace(added![0], ""))).toBe(root(before));
    });

    it(`${name}: Kontor structures can be added to a foreign document`, () => {
      const doc = Document.open(bytes);
      const blocks = listBlocks(doc).length;
      const comments = listComments(doc).length;
      run(doc, [
        { op: "heading.add", text: "Added chapter", id: "added" },
        { op: "paragraph.add", id: "p", text: "Text with a footnote[^The note.] and a [link](https://example.org)." },
        { op: "list.add", kind: "number", items: ["One", "Two"] },
        { op: "table.add", rows: [["Key", "Value"], ["a", "1"]], caption: "Added table" },
        { op: "comment.add", id: "p", text: "footnote", comment: "Checked." },
        { op: "revision.insert", id: "p", text: " (suggested)", afterText: "link" },
        { op: "toc.add", before: "kt:added" },
      ]);
      const again = Document.open(doc.save());
      expect(listBlocks(again).length).toBeGreaterThan(blocks + 4);
      expect(listComments(again)).toHaveLength(comments + 1);
      // Comment ids must not collide with the ones Word wrote.
      const ids = listComments(again).map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(resolveBlock(again, "kt:added").level).toBe(1);
    });
  }
});

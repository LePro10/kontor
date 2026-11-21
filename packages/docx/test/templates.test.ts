/** Templates are recipes of ordinary operations: same seed, same document; ids for every part. */
import { describe, expect, it } from "vitest";
import { attr, child, children, descendants } from "@kontor/opc";
import { DIN, Document, TEMPLATES, TEMPLATE_NAMES, describeTemplates, docxOps, execute, inspectDocument, lintDocument, listBlocks, listSections, resolveBlock, templateOps, visibleText } from "../src/index.js";
import { bodyXml, docWith, fails, partText, run } from "./helpers.js";

const make = (template: string, content: Record<string, unknown> = {}, create: Record<string, unknown> = {}) => docWith([], { lang: "de-DE", template, content, ...create });
const ids = (doc: Document) => listBlocks(doc).map((b) => b.id).filter(Boolean);
const textOf = (doc: Document, ref: string) => visibleText(resolveBlock(doc, ref).el).trim();

describe("templates", () => {
  it("cover the seven document types, each with a description, variants, ids and a content schema", () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual(["memo", "report", "letter", "proposal", "invoice", "meeting-notes", "cv", "one-pager", "briefing"]);
    expect(TEMPLATE_NAMES).toContain("offer");
    for (const t of describeTemplates()) {
      expect(t.variants.length).toBeGreaterThanOrEqual(2);
      expect(Object.keys(t.ids).length).toBeGreaterThan(2);
      expect((t.content as { type: string }).type).toBe("object");
    }
  });

  for (const t of TEMPLATES) {
    for (const variant of t.variants.keys()) {
      it(`${t.name}, variant ${variant}: builds without content, leaves its ids, and only placeholders remain for lint`, () => {
        const doc = make(t.name, {}, { variant });
        const found = new Set(descendants(doc.root(), "w:tag").map((el) => attr(el, "w:val")));
        const optional = /only when given/;
        for (const [id, what] of Object.entries(t.ids)) if (!optional.test(what) && id !== "kt:reference" && id !== "kt:date") expect(found.has(id), `${t.name} should leave ${id}`).toBe(true);
        expect(lintDocument(doc).filter((f) => f.rule !== "placeholder")).toEqual([]);
        expect(lintDocument(doc, { only: ["placeholder"] }).length).toBeGreaterThan(0);
        // Reopened, the ids are still there.
        expect(ids(Document.open(doc.save()))).toEqual(ids(doc));
      });
    }
  }

  it("the recipe is plain operations that validate against the public schemas", () => {
    const doc = docWith([], { lang: "en-GB" });
    for (const t of TEMPLATES) {
      const recipe = templateOps(doc, t.name, {});
      expect(recipe.ops.length).toBeGreaterThan(2);
      for (const { op, ...args } of recipe.ops) {
        const def = docxOps.get(op);
        expect(def, op).toBeDefined();
        expect(def!.schema.safeParse(args).success, `${t.name}: ${op}`).toBe(true);
      }
    }
  });

  it("the seed picks the variant: same seed, same document; variant can be forced", () => {
    const content = { title: "Bericht", date: "1. Mai 2026" };
    const a = make("report", content, { seed: 11 });
    const b = make("report", content, { seed: 11 });
    expect(bodyXml(a)).toBe(bodyXml(b));
    const variants = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((seed) => templateOps(docWith([], { seed }), "report", content).variant));
    expect([...variants].sort()).toEqual([0, 1]);
    expect(bodyXml(make("report", content, { variant: 0 }))).not.toBe(bodyXml(make("report", content, { variant: 1 })));
    expect(fails(Document.empty(), [{ op: "doc.create", template: "report", variant: 9 }]).code).toBe("invalid_args");
  });

  it("content errors name the field; unknown fields are refused", () => {
    const err = fails(Document.empty(), [{ op: "doc.create", template: "letter", content: { subjekt: "x" } }]);
    expect(err.code).toBe("invalid_content");
    expect(err.message + err.hint).toMatch(/subject/);
    expect(fails(docWith([{ op: "paragraph.add", text: "x" }]), [{ op: "template.apply", template: "memo" }]).code).toBe("document_not_empty");
    // template.apply fills a document that was created without one.
    const later = docWith([{ op: "template.apply", template: "memo", content: { subject: "Later" }, variant: 0 }]);
    expect(ids(later)).toEqual(["kt:title", "kt:meta", "kt:body"]);
  });

  it("report: cover without page number, contents, numbered chapters, footnotes", () => {
    const doc = make("report", {
      title: "Jahresbericht",
      author: "A. Muster",
      date: "1. Mai 2026",
      summary: ["Kurz gesagt."],
      sections: [{ heading: "Lage", body: ["Text mit Fußnote.[^Quelle.]", { type: "table", rows: [["a", "b"], ["1", "2"]] }] }, { heading: "Details", level: 2 }, { heading: "Ausblick", id: "ausblick" }],
    });
    const sections = listSections(doc);
    expect(sections).toHaveLength(2);
    const cover = descendants(doc.root(), "w:sectPr").find((s) => s.parentNode !== doc.body())!;
    // The break paragraph is a direct child of the body, not inside the tagged date block before it.
    expect(cover.parentNode!.parentNode!.parentNode).toBe(doc.body());
    expect(children(cover, "w:footerReference")).toHaveLength(0);
    const main = children(doc.body(), "w:sectPr")[0]!;
    expect(attr(child(main, "w:pgNumType")!, "w:start")).toBe("1");
    const view = inspectDocument(doc) as { outline: { text: string; path: string }[]; footnotes: unknown[]; blocks: { type: string; entries?: number }[] };
    expect(view.outline.map((h) => h.text)).toEqual(["Zusammenfassung", "Lage", "Details", "Ausblick"]);
    expect(view.blocks.find((b) => b.type === "toc")!.entries).toBe(4);
    expect(view.footnotes).toHaveLength(1);
    expect(partText(doc, "/word/styles.xml")).toMatch(/w:styleId="Heading1">.*?<w:numPr>/s);
    expect(textOf(doc, "kt:title")).toBe("Jahresbericht");
    expect(lintDocument(doc)).toEqual([]);
    // The template result is ordinary content: it can be extended like any document.
    run(doc, [{ op: "paragraph.add", text: "Nachtrag.", endOf: "kt:ausblick" }, { op: "toc.update" }]);
  });

  it("letter: DIN 5008 geometry and all parts addressable", () => {
    const doc = make("letter", {
      sender: { name: "Muster GmbH", lines: ["Weg 1", "12345 Ort"], contact: "Muster GmbH · HRB 1" },
      recipient: ["Frau", "Erika Beispiel", "Gasse 2", "54321 Stadt"],
      place: "Ort",
      date: "2. Mai 2026",
      subject: "Ihre Anfrage",
      body: ["Erster Absatz.", "Zweiter Absatz."],
      signature: { name: "Max Muster", role: "Leitung" },
      enclosures: ["Preisliste"],
    });
    const s = listSections(doc)[0]!;
    expect(s.textWidth).toBeCloseTo(s.page.w - DIN.marginLeft - DIN.marginRight, 0);
    expect(textOf(doc, "kt:recipient")).toBe("Frau\nErika Beispiel\nGasse 2\n54321 Stadt");
    expect(textOf(doc, "kt:date")).toBe("Ort, 2. Mai 2026");
    expect(textOf(doc, "kt:subject")).toBe("Ihre Anfrage");
    expect(textOf(doc, "kt:body/p2")).toBe("Zweiter Absatz.");
    expect(textOf(doc, "kt:signature")).toBe("Max Muster\nLeitung");
    expect(textOf(doc, "kt:enclosures")).toContain("Preisliste");
    // The return address line starts at 45 mm from the top edge: margin + sender block + space before.
    const spacing = descendants(resolveBlock(doc, "kt:return-address").el, "w:spacing")[0]!;
    expect(Number(attr(spacing, "w:before")) / 20).toBeGreaterThan(20);
    expect(Number(attr(spacing, "w:before")) / 20).toBeLessThan(DIN.addressTop - DIN.marginTop);
    const first = children(doc.body(), "w:sectPr")[0]!;
    expect(child(first, "w:titlePg")).not.toBeNull();
    expect(lintDocument(doc)).toEqual([]);
    run(doc, [{ op: "paragraph.setText", id: "subject", text: "Ihre Anfrage vom 28. April" }, { op: "paragraph.add", text: "Dritter Absatz.", endOf: "kt:body" }]);
    expect(textOf(doc, "kt:body/p3")).toBe("Dritter Absatz.");
    // A reference line replaces the date line.
    const ref = make("letter", { reference: { "Ihr Zeichen": "AB-1" }, date: "2. Mai 2026" });
    expect(ids(ref)).toContain("kt:reference");
    expect(ids(ref)).not.toContain("kt:date");
  });

  it("offer and invoice: totals are computed and formatted for the language", () => {
    const items = [{ description: "Beratung", quantity: 2.5, unit: "Std.", unitPrice: 120 }, { description: "Material", unitPrice: 49.9 }];
    const offer = make("offer", { number: "A-7", items });
    const cells = (inspectDocument(offer) as { blocks: { id?: string; rows?: string[][] }[] }).blocks.find((b) => b.id === "kt:items")!.rows!;
    expect(cells[0]).toEqual(["Pos.", "Beschreibung", "Menge", "Einzelpreis", "Betrag"]);
    expect(cells[1]![2]).toBe("2,5 Std.");
    expect(cells.at(-3)!.at(-1)!.replace(/\s/g, " ")).toBe("349,90 €");
    expect(cells.at(-2)!.at(-1)!.replace(/\s/g, " ")).toBe("66,48 €");
    expect(cells.at(-1)!.at(-1)!.replace(/\s/g, " ")).toBe("416,38 €");
    expect(textOf(offer, "kt:subject")).toBe("Angebot A-7");
    const invoice = docWith([], { lang: "en-US", template: "invoice", content: { number: "77", items, taxRate: 0 } });
    const rows = (inspectDocument(invoice) as { blocks: { id?: string; rows?: string[][] }[] }).blocks.find((b) => b.id === "kt:items")!.rows!;
    expect(rows.at(-1)!.at(-1)).toBe("$349.90");
    expect(rows).toHaveLength(4);
    expect(textOf(invoice, "kt:subject")).toBe("Invoice 77");
  });

  it("memo, meeting notes and cv hold their content under stable ids", () => {
    const memo = make("memo", { to: "Alle", from: "Leitung", subject: "Umzug", body: ["Text."] }, { variant: 1 });
    expect(textOf(memo, "kt:meta/p1")).toBe("An\tAlle");
    expect(textOf(memo, "kt:body/p1")).toBe("Text.");
    const notes = make("meeting-notes", { title: "Runde", attendees: ["A", "B"], topics: [{ title: "Stand", notes: ["Läuft."], decisions: ["Weiter so."] }], actions: [{ task: "Plan schicken", owner: "A", due: "1.6." }] });
    expect(textOf(notes, "kt:topic-1")).toBe("Stand");
    run(notes, [{ op: "table.addRow", id: "actions", cells: ["Raum buchen", "B", "3.6."] }]);
    expect((inspectDocument(notes) as { blocks: { id?: string; rows?: string[][] }[] }).blocks.find((b) => b.id === "kt:actions")!.rows).toHaveLength(3);
    const cv = make("cv", { name: "N. N.", experience: [{ title: "Leitung", organization: "Firma", period: "2020 – heute", points: ["Team aufgebaut."] }] }, { variant: 0 });
    expect(textOf(cv, "kt:name")).toBe("N. N.");
    expect(bodyXml(cv)).toContain('<w:tab w:val="right"');
    expect(execute(cv, [{ op: "paragraph.add", text: "Weitere Station.", endOf: "kt:experience" }]).ok).toBe(true);
  });

  it("letter: information block, form A and fold marks", () => {
    const doc = make("letter", { form: "A", info: { "Ihr Zeichen": "AB-12" }, date: "2. Mai 2026", subject: "Ihre Anfrage", recipient: ["Erika Beispiel"] });
    expect(ids(doc)).toContain("kt:info");
    expect(ids(doc)).not.toContain("kt:date");
    const info = resolveBlock(doc, "kt:info").content;
    expect(info.map((p) => visibleText(p))).toEqual(["Ihr Zeichen\tAB-12", "Datum\t2. Mai 2026"]);
    // Framed at 125 mm from the left and 32 mm from the top (form A), measured in twips.
    const frame = descendants(info[0]!, "w:framePr")[0]!;
    expect(Math.round(Number(attr(frame, "w:x")) / 56.7)).toBe(125);
    expect(Math.round(Number(attr(frame, "w:y")) / 56.7)).toBe(32);
    // Fold marks at 87 and 192 mm and the punch mark at 148.5 mm in the first-page header.
    const header = [...doc.package.partNames()].filter((n) => /header\d+\.xml$/.test(n)).map((n) => doc.package.getXml(n).documentElement!);
    const marks = header.flatMap((h) => descendants(h, "w:framePr")).map((f) => Math.round(Number(attr(f, "w:y")) / 56.7));
    expect(marks.sort((a, b) => a - b)).toEqual([87, 148, 192]);
    expect(lintDocument(doc).filter((f) => f.rule !== "placeholder")).toEqual([]);
  });

  it("report: cover photo on the page, footer with short title, lead paragraph", () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DAwMDAAAAN/AH/0wDgXwAAAABJRU5ErkJggg==";
    const doc = make("report", { title: "Jahresbericht", shortTitle: "Bericht 2026", cover: { src: png, alt: "Foto" }, summary: ["Kurz und klar."], sections: [{ heading: "Eins", body: ["Text."] }] });
    const anchor = descendants(doc.root(), "wp:anchor")[0]!;
    expect(attr(anchor, "behindDoc")).toBe("1");
    expect(descendants(anchor, "a:srcRect")).toHaveLength(1);
    const lead = listBlocks(doc).find((b) => visibleText(b.el).trim() === "Kurz und klar.")!;
    expect(attr(descendants(lead.el, "w:pStyle")[0]!, "w:val")).toBe("Lead");
    expect([...doc.package.partNames()].some((n) => /footer\d+\.xml$/.test(n) && partText(doc, n).includes("Bericht 2026"))).toBe(true);
    // CC BY: the cover is cropped, so the credit says so - once, also when the author already wrote it.
    const credited = make("report", { title: "Jahresbericht", cover: { src: png, alt: "Foto", credit: "Foto: A. Muster, CC BY 4.0" } });
    expect(bodyXml(credited)).toContain("Foto: A. Muster, CC BY 4.0, zugeschnitten");
    const already = make("report", { title: "Jahresbericht", cover: { src: png, alt: "Foto", credit: "Foto: A. Muster, CC BY 4.0, bearbeitet" } });
    expect(bodyXml(already)).not.toContain("zugeschnitten");
  });

  it("letters keep DIN spacing (kontor.kind) after save, reopen and doc.setTheme", async () => {
    const doc = make("letter", { subject: "Ihre Anfrage", body: ["Text."] });
    expect(doc.kind).toBe("letter");
    expect(doc.tokens().body.lineHeight).toBe(1);
    const again = Document.open(await doc.save());
    expect(again.kind).toBe("letter");
    run(again, [{ op: "doc.setTheme", theme: "editorial" }]);
    expect(again.kind).toBe("letter");
    expect(again.tokens().body.lineHeight).toBe(1);
    expect(make("memo", { subject: "x" }).tokens().body.lineHeight).toBeGreaterThan(1);
  });
});

describe("one-pager and briefing", () => {
  const onePager = { title: "LED spart Strom", lead: "Ein Satz.", points: [{ heading: "Eins", text: "Text eins." }, { heading: "Zwei", text: "Text zwei." }, { heading: "Drei", text: "Text drei." }], figures: { rows: [["Leuchten", "48"]], source: "Beispielzahlen" }, contact: "Vorstand", date: "1.1.2027" };
  const briefing = { title: "LED einführen", author: "Vorstand", recommendation: ["Tauschen."], situation: ["Alt."], options: [{ option: "A", pro: "gut", con: "teuer", cost: "1 €" }, { option: "B", pro: "billig", con: "schwach", cost: "0 €" }], risks: ["Verzug."], steps: [{ task: "Angebote", owner: "Kasse", due: "1.2." }] };
  for (const theme of ["atelier", "campus", "auto"]) {
    for (const variant of [0, 1]) {
      it(`one-pager, ${theme}, variant ${variant}: content in reading order under stable ids, clean lint`, () => {
        const doc = make("one-pager", onePager, { theme, variant, topic: "LED" });
        expect(textOf(doc, "kt:title")).toBe("LED spart Strom");
        expect(textOf(doc, "kt:lead")).toBe("Ein Satz.");
        for (const id of ["kt:point-1", "kt:point-3", "kt:figures", "kt:source"]) expect(ids(doc)).toContain(id);
        const text = listBlocks(doc).map((b) => visibleText(b.el)).join("\n");
        expect(text.indexOf("Eins")).toBeLessThan(text.indexOf("Zwei"));
        expect(text.indexOf("Zwei")).toBeLessThan(text.indexOf("Drei"));
        expect(textOf(doc, "kt:source")).toContain("Beispielzahlen");
        expect([...doc.package.partNames()].some((n) => /footer\d+\.xml$/.test(n) && partText(doc, n).includes("Vorstand"))).toBe(true);
        expect(lintDocument(doc).filter((f) => f.severity !== "info")).toEqual([]);
      });
      it(`briefing, ${theme}, variant ${variant}: recommendation first, tables for options and steps, clean lint`, () => {
        const doc = make("briefing", briefing, { theme, variant, topic: "LED" });
        for (const id of ["kt:title", "kt:meta", "kt:recommendation", "kt:situation", "kt:options", "kt:risks", "kt:steps"]) expect(ids(doc)).toContain(id);
        const blocks = (inspectDocument(doc) as { blocks: { id?: string; rows?: string[][] }[] }).blocks;
        expect(blocks.find((b) => b.id === "kt:options")!.rows).toHaveLength(3);
        expect(blocks.find((b) => b.id === "kt:steps")!.rows).toHaveLength(2);
        const text = listBlocks(doc).map((b) => visibleText(b.el)).join("\n");
        expect(text.indexOf("Tauschen.")).toBeLessThan(text.indexOf("Alt."));
        expect(lintDocument(doc).filter((f) => f.severity !== "info")).toEqual([]);
      });
    }
  }
});

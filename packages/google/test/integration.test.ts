/**
 * Real API run. Skipped unless KONTOR_GOOGLE_* credentials are configured (see docs/google-setup.md).
 * Creates temporary files with the drive.file scope and deletes them afterwards.
 * Never prints tokens; only file ids and inspect output.
 */
import { afterAll, describe, expect, it } from "vitest";
import { authFromEnv, hasGoogleEnv, loadDotEnv } from "../src/auth.js";
import { applyDocs, DocsSession, inspectGoogleDocument } from "../src/docs.js";
import { createEmpty, deleteFile, exportFile, uploadAndConvert } from "../src/drive.js";
import { GoogleClient } from "../src/http.js";
import { convertWithIds } from "../src/match.js";
import { applySheets, inspectSpreadsheet, SheetsSession } from "../src/sheets.js";
import { applySlides, inspectPresentation, SlidesSession } from "../src/slides.js";

loadDotEnv();
const enabled = hasGoogleEnv();
const created: string[] = [];

describe.skipIf(!enabled)("Google integration (real API)", () => {
  const client = enabled ? new GoogleClient(authFromEnv()) : (undefined as unknown as GoogleClient);
  const keep = <T extends { id: string }>(f: T) => (created.push(f.id), f);

  afterAll(async () => {
    if (process.env.KONTOR_GOOGLE_KEEP_FILES) return;
    for (const id of created) await deleteFile(client, id).catch(() => undefined);
  });

  it("docs: route B edits, inspect, export and re-import with kt: IDs", async () => {
    const file = keep(await createEmpty(client, "docs", "kontor-integration-doc"));
    const doc = await DocsSession.open(client, file.id);
    const r = await applyDocs(doc, [
      { op: "heading.add", text: "Kontor test", id: "kt:h1" },
      { op: "paragraph.add", text: "First paragraph", id: "kt:p1" },
      { op: "heading.add", text: "Middle heading", level: 2, after: "kt:h1", id: "kt:h2" },
      { op: "paragraph.setText", id: "kt:p1", text: "Replaced paragraph" },
    ]);
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    const inspected = inspectGoogleDocument(doc) as { blocks: { id?: string; text?: string }[] };
    expect(inspected.blocks.find((b) => b.id === "kt:p1")?.text).toBe("Replaced paragraph");
    expect(inspected.blocks.map((b) => b.text)).toEqual(["Kontor test", "Middle heading", "Replaced paragraph"]);
    const docx = await exportFile(client, file.id, "docx");
    expect(docx.byteLength).toBeGreaterThan(1000);
    expect((await exportFile(client, file.id, "pdf")).byteLength).toBeGreaterThan(500);
    const back = await convertWithIds(client, { name: "kontor-integration-roundtrip.docx", data: docx, sourceInspect: inspected });
    keep(back.file);
    expect(back.ids.mapped["kt:p1"]).toBe("kt:p1");
  });

  it("slides: create, add, inspect, persist the ID map", async () => {
    const file = keep(await createEmpty(client, "slides", "kontor-integration-slides"));
    const deck = await SlidesSession.open(client, file.id);
    const r = await applySlides(deck, [
      { op: "slide.add", id: "kt:s9" },
      { op: "shape.addText", slide: "kt:s9", id: "kt:claim.main", x: 40, y: 40, w: 500, h: 80, text: "Kontor was here", size: 28 },
      { op: "shape.update", id: "kt:claim.main", x: 60, fill: "#FFEECC" },
    ]);
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    const reopened = await SlidesSession.open(client, file.id);
    expect(reopened.element("kt:claim.main").objectId).toBe("kt:claim_main");
    const out = inspectPresentation(reopened) as { slides: { shapes: { id?: string; text?: string }[] }[] };
    expect(out.slides.flatMap((s) => s.shapes).find((s) => s.id === "kt:claim.main")?.text).toBe("Kontor was here");
    expect((await exportFile(client, file.id, "pptx")).byteLength).toBeGreaterThan(1000);
  });

  it("sheets: values, formulas, format, named range, inspect, xlsx round trip", async () => {
    const file = keep(await createEmpty(client, "sheets", "kontor-integration-sheet"));
    const sheet = await SheetsSession.open(client, file.id);
    const first = sheet.sheets[0]!.title;
    const r = await applySheets(sheet, [
      { op: "cells.set", at: `'${first}'!A1`, values: [["Item", "Value"], ["a", 2], ["b", 3], ["Sum", "=SUM(B2:B3)"]] },
      { op: "cells.format", range: `'${first}'!A1:B1`, bold: true, background: "#EEEEEE" },
      { op: "name.add", id: "kt:total", range: `'${first}'!B4` },
    ]);
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    const text = await inspectSpreadsheet(sheet);
    expect(text).toContain("5 {=SUM(B2:B3)}");
    expect(text).toContain("kt_total=");
    const xlsx = await exportFile(client, file.id, "xlsx");
    keep(await uploadAndConvert(client, { name: "kontor-integration-roundtrip.xlsx", data: xlsx }));
  });
});

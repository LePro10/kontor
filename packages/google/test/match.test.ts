import { describe, expect, it } from "vitest";
import { DocsSession } from "../src/docs.js";
import { convertWithIds, matchDocIds, matchSlideIds, parseWorkbookInspect, persistDocIds, persistSheetIds } from "../src/match.js";
import { SheetsSession } from "../src/sheets.js";
import { inspectPresentation, SlidesSession } from "../src/slides.js";
import { docFixture, presentationFixture, spreadsheetFixture } from "./fixtures.js";
import { MockFetch, mockClient } from "./mock.js";

/** What inspectDeck printed for the source .pptx (Kontor boxes in points, 13.33 in × 7.5 in). */
const deckInspect = {
  slideSize: { w: 960, h: 540 },
  slides: [
    {
      index: 1,
      key: "kt:s1",
      shapes: [
        { id: "kt:title", type: "text", box: { x: 80, y: 60, w: 800, h: 100 }, text: "Revenue grew 12 %" },
        { id: "kt:badge", type: "shape", box: { x: 101, y: 299, w: 199, h: 101 } },
        { id: "kt:photo", type: "image", box: { x: 700, y: 300, w: 200, h: 200 } },
        { id: "kt:chart", type: "chart", box: { x: 10, y: 10, w: 50, h: 50 } },
        { name: "Footer", type: "text", text: "no id" },
      ],
    },
    { index: 2, shapes: [] },
    { index: 3, key: "kt:s3", shapes: [{ id: "kt:lost", type: "text", text: "gone" }] },
  ],
};

function slidesMock(presentation = presentationFixture()) {
  return new MockFetch()
    .on("GET", /presentations\/p1$/, () => presentation)
    .on("GET", /drive\/v3\/files\/p1\?/, () => ({ id: "p1", appProperties: {} }))
    .on("PATCH", /drive\/v3\/files\/p1\?/, (req) => ({ id: "p1", appProperties: (req.body as { appProperties: Record<string, string> }).appProperties }));
}

describe("ID preservation after conversion", () => {
  it("matches slides by order, shapes by text then position", async () => {
    const session = await SlidesSession.open(mockClient(slidesMock()), "p1");
    const r = matchSlideIds(deckInspect, session, inspectPresentation(session));
    expect(r.mapped).toEqual({ "kt:s1": "g_s1", "kt:title": "g_title", "kt:badge": "g_box", "kt:photo": "g_img" });
    expect(r.unmatched.sort()).toEqual(["kt:chart", "kt:lost", "kt:s3"]);
    expect(r.ambiguous).toEqual([]);
  });

  it("leaves near-identical candidates unmapped", async () => {
    const p = presentationFixture() as any;
    const twin = structuredClone(p.slides[0].pageElements[2]);
    twin.objectId = "g_img2";
    twin.transform.translateX += 12700; // 1 pt to the right
    p.slides[0].pageElements.push(twin);
    const session = await SlidesSession.open(mockClient(slidesMock(p)), "p1");
    const r = matchSlideIds(deckInspect, session, inspectPresentation(session));
    expect(r.ambiguous).toEqual(["kt:photo"]);
    expect(r.mapped["kt:photo"]).toBeUndefined();
  });

  it("uploads, matches and stores the Slides map in appProperties (convertWithIds)", async () => {
    const mock = slidesMock().on("POST", /upload\/drive/, () => ({ id: "p1", name: "Deck", mimeType: "application/vnd.google-apps.presentation", webViewLink: "https://docs.google.com/presentation/d/p1/edit" }));
    const { file, ids } = await convertWithIds(mockClient(mock), { name: "Deck.pptx", data: new Uint8Array(4), sourceInspect: deckInspect });
    expect(file.kind).toBe("slides");
    expect(ids.unsaved).toEqual([]);
    expect(mock.calls.find((c) => c.method === "PATCH")!.body).toEqual({ appProperties: { kt0: "badge=g_box;photo=g_img;s1=g_s1;title=g_title" } });
    // Route B now resolves the kt: IDs.
    const again = await SlidesSession.open(mockClient(slidesMock().on("GET", /drive\/v3\/files\/p1\?/, () => ({ id: "p1", appProperties: { kt0: "badge=g_box;title=g_title" } }))), "p1");
    expect(again.element("kt:badge").objectId).toBe("g_box");
  });

  it("matches docs blocks in order and creates named ranges kt:<id>", async () => {
    const doc = docFixture();
    delete doc.namedRanges; // conversion drops content controls
    const source = {
      blocks: [
        { index: 1, id: "kt:intro", type: "heading", text: "Intro" },
        { index: 2, type: "paragraph", text: "Body text" },
        { index: 3, id: "kt:end", type: "paragraph", text: "End" },
        { index: 4, id: "kt:gone", type: "paragraph", text: "Not in the Google file" },
      ],
    };
    expect(matchDocIds(source, doc).spans).toEqual({ "kt:intro": { start: 1, end: 6 }, "kt:end": { start: 17, end: 20 } });
    const mock = new MockFetch().on("GET", /documents\/d1$/, () => doc).on("POST", /documents\/d1:batchUpdate/, () => ({ replies: [] }));
    const report = await persistDocIds(source, await DocsSession.open(mockClient(mock), "d1"));
    expect(report).toEqual({ mapped: { "kt:intro": "kt:intro", "kt:end": "kt:end" }, unmatched: ["kt:gone"], ambiguous: [], unsaved: [] });
    expect((mock.batches()[0] as { requests: unknown[] }).requests).toEqual([
      { createNamedRange: { name: "kt:intro", range: { startIndex: 1, endIndex: 6 } } },
      { createNamedRange: { name: "kt:end", range: { startIndex: 17, endIndex: 20 } } },
    ]);
  });

  it("restores workbook names and table names as named ranges in Sheets", async () => {
    const inspect = ["workbook: 1 sheet(s), theme default, locale de-DE", "names: Revenue=Data!$B$2:$B$4; TaxRate=0.19", "", "[1] Data: A1:B3", "  table Sales A1:B3: Month | Revenue", "  1: Month | Revenue"].join("\n");
    expect(parseWorkbookInspect(inspect).tables).toEqual([{ name: "Sales", sheet: "Data", range: "A1:B3" }]);
    const mock = new MockFetch().on("GET", /spreadsheets\/s1\?fields=/, () => spreadsheetFixture()).on("POST", /s1:batchUpdate/, () => ({ replies: [] }));
    const report = await persistSheetIds(inspect, await SheetsSession.open(mockClient(mock), "s1"));
    expect(report.mapped).toEqual({ Revenue: "Data!B2:B4", Sales: "Data!A1:B3" });
    expect(report.unmatched).toEqual(["TaxRate"]);
    expect((mock.batches()[0] as { requests: unknown[] }).requests).toEqual([{ addNamedRange: { namedRange: { name: "Sales", range: { sheetId: 0, startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 2 } } } }]);
  });
});

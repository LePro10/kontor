import { describe, expect, it } from "vitest";
import { execute } from "@kontor/core";
import { applyDocs, DocsSession, docsOps, inspectGoogleDocument } from "../src/docs.js";
import { docFixture, p } from "./fixtures.js";
import { MockFetch, mockClient } from "./mock.js";

function mockDocs(doc: Record<string, unknown> = docFixture()) {
  return new MockFetch().on("GET", /docs\.googleapis\.com\/v1\/documents\/d1$/, () => doc).on("POST", /documents\/d1:batchUpdate/, () => ({ replies: [] }));
}

const RESET = "bold,italic,underline,strikethrough,smallCaps,fontSize,weightedFontFamily,foregroundColor,backgroundColor,link,baselineOffset";

describe("docs (route B)", () => {
  it("tracks indices across inserts and replacements within one batch (hand-computed)", async () => {
    const mock = mockDocs();
    const session = await DocsSession.open(mockClient(mock), "d1");
    const result = await applyDocs(session, [
      { op: "paragraph.add", text: "New", after: "kt:intro", id: "kt:new" },
      { op: "heading.add", text: "Tail", level: 2 },
      { op: "paragraph.setText", id: "kt:body", text: "Body" },
      { op: "heading.add", text: "X", after: "kt:body", level: 3 },
    ]);
    expect(result.ok).toBe(true);
    const body = mock.batches()[0] as { requests: unknown[]; writeControl: unknown };
    expect(body.writeControl).toEqual({ requiredRevisionId: "r-7" });
    expect(body.requests).toEqual([
      // "New\n" at the start of "Body text": everything from 7 moves by 4.
      { insertText: { location: { index: 7 }, text: "New\n" } },
      { updateParagraphStyle: { range: { startIndex: 7, endIndex: 11 }, paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, fields: "namedStyleType" } },
      { updateTextStyle: { range: { startIndex: 7, endIndex: 10 }, textStyle: {}, fields: RESET } },
      { createNamedRange: { name: "kt:new", range: { startIndex: 7, endIndex: 10 } } },
      // "End\n" is now [21,25): split before its newline at 24.
      { insertText: { location: { index: 24 }, text: "\nTail" } },
      { updateParagraphStyle: { range: { startIndex: 25, endIndex: 30 }, paragraphStyle: { namedStyleType: "HEADING_2" }, fields: "namedStyleType" } },
      { updateTextStyle: { range: { startIndex: 25, endIndex: 29 }, textStyle: {}, fields: RESET } },
      // kt:body is [11,20) after the first insert; "Body" is 5 shorter.
      { replaceNamedRangeContent: { namedRangeName: "kt:body", text: "Body" } },
      // Its paragraph is now [11,16): the heading goes in at 16.
      { insertText: { location: { index: 16 }, text: "X\n" } },
      { updateParagraphStyle: { range: { startIndex: 16, endIndex: 18 }, paragraphStyle: { namedStyleType: "HEADING_3" }, fields: "namedStyleType" } },
      { updateTextStyle: { range: { startIndex: 16, endIndex: 17 }, textStyle: {}, fields: RESET } },
    ]);
  });

  it("fills an empty document without an extra blank paragraph", async () => {
    const empty = { documentId: "d1", body: { content: [{ endIndex: 1, sectionBreak: {} }, p(1, "\n")] } };
    const session = await DocsSession.open(mockClient(mockDocs(empty)), "d1");
    const r = execute(session, [{ op: "heading.add", text: "Hi", id: "kt:h" }, { op: "paragraph.add", text: "Two" }], docsOps);
    expect(r.ok).toBe(true);
    expect(session.requests.filter((q) => "insertText" in q)).toEqual([{ insertText: { location: { index: 1 }, text: "Hi" } }, { insertText: { location: { index: 3 }, text: "\nTwo" } }]);
    expect(session.ranges.get("kt:h")).toEqual([{ start: 1, end: 3 }]);
  });

  it("refuses index-based ops after a length-changing text.replace", async () => {
    const session = await DocsSession.open(mockClient(mockDocs()), "d1");
    const r = execute(session, [{ op: "text.replace", find: "Body", replace: "Main body" }, { op: "paragraph.add", text: "x" }], docsOps);
    expect(r.error).toMatchObject({ index: 1, code: "commit_first" });
    expect(session.requests).toHaveLength(0);
    const ok = execute(session, [{ op: "paragraph.add", text: "x" }, { op: "text.replace", find: "Body", replace: "Main body" }], docsOps);
    expect(ok.ok).toBe(true);
  });

  it("splits the host paragraph when a table follows it (text cannot go at a table start)", async () => {
    const doc = docFixture();
    const content = (doc.body as { content: unknown[] }).content;
    // Intro [1,7), table [7,20), End [20,24); kt:intro [1,6)
    content.splice(2, 2, { startIndex: 7, endIndex: 20, table: { rows: 1, columns: 1, tableRows: [] } }, p(20, "End\n"));
    delete (doc.namedRanges as Record<string, unknown>)["kt:body"];
    const session = await DocsSession.open(mockClient(mockDocs(doc)), "d1");
    const r = execute(session, [{ op: "paragraph.add", text: "Lead", after: "kt:intro", id: "kt:lead" }, { op: "paragraph.add", text: "Next", after: "kt:lead" }], docsOps);
    expect(r.ok).toBe(true);
    expect(session.requests.filter((q) => "insertText" in q || "createNamedRange" in q)).toEqual([
      { insertText: { location: { index: 6 }, text: "\nLead" } },
      { createNamedRange: { name: "kt:lead", range: { startIndex: 7, endIndex: 11 } } },
      // "Lead" [7,12) is followed by the table (now at 12): split again.
      { insertText: { location: { index: 11 }, text: "\nNext" } },
    ]);
    expect(session.ranges.get("kt:intro")).toEqual([{ start: 1, end: 6 }]);
  });

  it("drops a rejected batch, reloads and reports it as a failed result", async () => {
    let fail = true;
    const mock = new MockFetch()
      .on("GET", /documents\/d1$/, () => docFixture())
      .on("POST", /documents\/d1:batchUpdate/, () => (fail ? new Response(JSON.stringify({ error: { status: "FAILED_PRECONDITION", message: "The required revision ID does not match" } }), { status: 400 }) : { replies: [] }));
    const session = await DocsSession.open(mockClient(mock), "d1");
    const r = await applyDocs(session, [{ op: "paragraph.add", text: "New", after: "kt:intro", id: "kt:new" }]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatchObject({ op: "(commit)", code: "google_http_400" });
    expect(r.error!.message).toContain("required revision ID");
    expect(session.requests).toHaveLength(0);
    expect(session.ranges.has("kt:new")).toBe(false); // mirror rebuilt from the file
    fail = false;
    const again = await applyDocs(session, [{ op: "paragraph.setText", id: "kt:body", text: "Body" }]);
    expect(again.ok).toBe(true);
    expect((mock.batches().at(-1) as { requests: unknown[] }).requests).toEqual([{ replaceNamedRangeContent: { namedRangeName: "kt:body", text: "Body" } }]);
  });

  it("explains unknown IDs", async () => {
    const session = await DocsSession.open(mockClient(mockDocs()), "d1");
    const r = execute(session, [{ op: "paragraph.setText", id: "kt:missing", text: "x" }], docsOps);
    expect(r.error?.code).toBe("id_not_found");
    expect(r.error?.hint).toContain("kt:intro");
  });

  it("inspects in the shape of inspectDocument", async () => {
    const doc = docFixture();
    (doc.body as { content: unknown[] }).content.push(
      p(21, "First\n", "NORMAL_TEXT", { bullet: { listId: "L1" } }),
      p(27, "Second\n", "NORMAL_TEXT", { bullet: { listId: "L1", nestingLevel: 1 } }),
      { startIndex: 34, endIndex: 50, table: { rows: 1, columns: 2, tableRows: [{ tableCells: [{ content: [p(36, "A\n")] }, { content: [p(39, "B\n")] }] }] } },
    );
    const session = await DocsSession.open(mockClient(mockDocs(doc)), "d1");
    const out = inspectGoogleDocument(session) as any;
    expect(out.sections).toEqual([{ index: 1, page: { width: 595, height: 842 }, textWidth: 451 }]);
    expect(out.outline).toEqual([{ path: "1", level: 1, index: 1, id: "kt:intro", text: "Intro" }]);
    expect(out.blocks).toEqual([
      { index: 1, id: "kt:intro", path: "1", type: "heading", level: 1, text: "Intro" },
      { index: 2, id: "kt:body", path: "1/p1", type: "paragraph", text: "Body text" },
      { index: 3, path: "1/p2", type: "paragraph", text: "End" },
      { index: 4, path: "1/p3", type: "list", kind: "bullet", items: ["First", "  Second"] },
      { index: 5, path: "1/t1", type: "table", columns: 2, rows: [["A", "B"]] },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { applySlides, inspectPresentation, SlidesSession, slidesOps } from "../src/slides.js";
import { execute } from "@kontor/core";
import { presentationFixture } from "./fixtures.js";
import { MockFetch, mockClient } from "./mock.js";

function mockSlides(appProperties: Record<string, string> = {}) {
  const mock = new MockFetch()
    .on("GET", /slides\.googleapis\.com\/v1\/presentations\/p1$/, () => presentationFixture())
    .on("GET", /drive\/v3\/files\/p1\?/, () => ({ id: "p1", appProperties }))
    .on("PATCH", /drive\/v3\/files\/p1\?/, (req) => ({ id: "p1", appProperties: (req.body as { appProperties: Record<string, string> }).appProperties }))
    .on("POST", /presentations\/p1:batchUpdate/, () => ({ replies: [] }));
  return mock;
}

describe("slides (route B)", () => {
  it("inspects in the shape of inspectDeck, with kt: IDs from appProperties", async () => {
    const session = await SlidesSession.open(mockClient(mockSlides({ kt0: "title=g_title;s1=g_s1" })), "p1");
    const out = inspectPresentation(session) as any;
    expect(out.slideSize).toEqual({ w: 960, h: 540 });
    expect(out.slideCount).toBe(2);
    expect(out.slides[0]).toMatchObject({ index: 1, key: "kt:s1", layout: "Title slide", background: "#FFFFFF", notes: "Say hello" });
    expect(out.slides[0].shapes).toEqual([
      { id: "kt:title", shapeId: "g_title", type: "text", placeholder: "title", box: { x: 80, y: 60, w: 800, h: 100 }, text: "Revenue grew 12 %", font: { family: "Inter", size: 40, bold: true, color: "#1A1A1A" } },
      { shapeId: "g_box", type: "shape", box: { x: 100, y: 300, w: 200, h: 100 }, geometry: "round_rectangle", fill: "#FF0000" },
      { shapeId: "g_img", type: "image", box: { x: 700, y: 300, w: 200, h: 200 }, image: { url: "https://example.com/a.png" }, alt: "Team photo" },
    ]);
  });

  it("maps operations to one batchUpdate (snapshot) with revision guard and stores derived IDs", async () => {
    const mock = mockSlides({ kt0: "title=g_title" });
    const session = await SlidesSession.open(mockClient(mock), "p1");
    const result = await applySlides(session, [
      { op: "slide.add", id: "kt:s3", layout: "TITLE_ONLY" },
      { op: "shape.addText", slide: "kt:s3", id: "kt:s3.claim", x: 40, y: 40, w: 600, h: 80, text: "Margins up", size: 32, bold: true, color: "#112233", align: "center" },
      { op: "shape.addImage", slide: 1, id: "kt:logo", x: 10, y: 10, w: 50, h: 50, url: "https://example.com/logo.png", alt: "Logo" },
      { op: "shape.setText", id: "kt:title", text: "Revenue grew 14 %" },
      { op: "text.replace", find: "Q3", replace: "Q4", slides: [1] },
      { op: "shape.update", id: "g_box", x: 120, w: 300, fill: "#00FF00", line: { color: "#000000", width: 2 } },
      { op: "shape.addShape", slide: 2, geometry: "ELLIPSE", id: "kt:dot", x: 1, y: 2, w: 30, h: 30, fill: "none" },
    ]);
    expect(result.ok).toBe(true);
    const batches = mock.batches();
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchSnapshot();
    // kt:s3.claim → kt:s3_claim had to change, so the map is persisted.
    const patch = mock.calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ appProperties: { kt0: "s3.claim=kt:s3_claim;title=g_title" } });
  });

  it("is atomic: a failing op sends nothing and explains which IDs exist", async () => {
    const mock = mockSlides({ kt0: "title=g_title" });
    const session = await SlidesSession.open(mockClient(mock), "p1");
    const result = await applySlides(session, [
      { op: "slide.add", id: "kt:new" },
      { op: "shape.setText", id: "kt:nope", text: "x" },
    ]);
    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({ index: 1, code: "shape_not_found" });
    expect(result.error!.hint).toContain("kt:title");
    expect(mock.batches()).toHaveLength(0);
    expect(session.requests).toHaveLength(0);
    expect(session.slides).toEqual(["g_s1", "g_s2"]);
  });

  it("forgets ID mappings of a batch Google rejected", async () => {
    const mock = mockSlides({ kt0: "title=g_title" }).on("POST", /presentations\/p1:batchUpdate/, () => new Response(JSON.stringify({ error: { message: "Invalid requests[0]" } }), { status: 400 }));
    const session = await SlidesSession.open(mockClient(mock), "p1");
    const r = await applySlides(session, [{ op: "slide.add", id: "kt:s.new" }]);
    expect(r.error?.code).toBe("google_http_400");
    expect([...session.idMap.keys()]).toEqual(["kt:title"]);
    expect(mock.calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("validates arguments through the zod schemas and refuses duplicate IDs", async () => {
    const session = await SlidesSession.open(mockClient(mockSlides()), "p1");
    expect(execute(session, [{ op: "shape.addText", slide: 1, x: 0, y: 0, w: -1, h: 1, text: "x" }], slidesOps).error?.code).toBe("invalid_args");
    expect(execute(session, [{ op: "slide.add", id: "kt:a" }, { op: "slide.add", id: "kt:a" }], slidesOps).error?.code).toBe("duplicate_id");
    expect(slidesOps.names()).toEqual(["slide.add", "shape.addText", "shape.addShape", "shape.addImage", "shape.setText", "text.replace", "shape.update", "shape.remove"]);
  });
});

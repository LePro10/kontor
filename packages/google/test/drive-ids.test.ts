import { describe, expect, it } from "vitest";
import { exportFile, MULTIPART_LIMIT, uploadAndConvert } from "../src/drive.js";
import { APP_PROPERTY_BYTES, APP_PROPERTY_LIMIT, decodeIdMap, docsRangeName, encodeIdMap, objectIdFor, sheetsRangeName } from "../src/ids.js";
import { MockFetch, mockClient } from "./mock.js";

describe("drive (route A)", () => {
  it("uploads a pptx as multipart with the Slides target type and returns id and link", async () => {
    const mock = new MockFetch().on("POST", /upload\/drive\/v3\/files\?uploadType=multipart/, () => ({ id: "f1", name: "Deck", mimeType: "application/vnd.google-apps.presentation", webViewLink: "https://docs.google.com/presentation/d/f1/edit" }));
    const file = await uploadAndConvert(mockClient(mock), { name: "Deck.pptx", data: new Uint8Array([80, 75, 3, 4]), parents: ["folder"] });
    expect(file).toMatchObject({ id: "f1", kind: "slides", webViewLink: "https://docs.google.com/presentation/d/f1/edit" });
    const call = mock.calls[0]!;
    expect(call.headers.Authorization).toBe("<redacted>");
    expect(call.headers["Content-Type"]).toMatch(/^multipart\/related; boundary=kontor-[0-9a-f]{16}$/);
    const text = (call.body as { text: string }).text;
    const meta = JSON.parse(text.split("\r\n")[3]!);
    expect(meta).toEqual({ name: "Deck", mimeType: "application/vnd.google-apps.presentation", parents: ["folder"] });
    expect(text).toContain("Content-Type: application/vnd.openxmlformats-officedocument.presentationml.presentation\r\n\r\nPK\u0003\u0004");
  });

  it("derives docs/sheets targets and refuses unknown extensions", async () => {
    const mock = new MockFetch().on("POST", /upload/, () => ({ id: "x", name: "x", mimeType: "?" }));
    expect((await uploadAndConvert(mockClient(mock), { name: "a.docx", data: new Uint8Array(1) })).kind).toBe("docs");
    expect((await uploadAndConvert(mockClient(mock), { name: "a.xlsm", data: new Uint8Array(1) })).kind).toBe("sheets");
    await expect(uploadAndConvert(mockClient(mock), { name: "a.txt", data: new Uint8Array(1) })).rejects.toMatchObject({ code: "google_unknown_kind" });
  });

  it("switches to a resumable upload above 5 MB", async () => {
    const mock = new MockFetch()
      .on("POST", /uploadType=resumable/, () => new Response(null, { status: 200, headers: { Location: "https://www.googleapis.com/upload/drive/v3/files?upload_id=abc" } }))
      .on("PUT", /upload_id=abc/, () => ({ id: "big", name: "Big", mimeType: "application/vnd.google-apps.spreadsheet" }));
    const file = await uploadAndConvert(mockClient(mock), { name: "Big.xlsx", data: new Uint8Array(MULTIPART_LIMIT + 1) });
    expect(file.id).toBe("big");
    expect(mock.calls[0]!.headers["X-Upload-Content-Length"]).toBe(String(MULTIPART_LIMIT + 1));
    expect(mock.calls[0]!.body).toEqual({ name: "Big", mimeType: "application/vnd.google-apps.spreadsheet" });
    expect((mock.calls[1]!.body as { bytes: number }).bytes).toBe(MULTIPART_LIMIT + 1);
  });

  it("exports with the right MIME type", async () => {
    const mock = new MockFetch().on("GET", /files\/f1\/export/, () => new Response(new Uint8Array([1, 2, 3])));
    expect([...(await exportFile(mockClient(mock), "f1", "pdf"))]).toEqual([1, 2, 3]);
    expect(mock.calls[0]!.url).toBe("https://www.googleapis.com/drive/v3/files/f1/export?mimeType=application%2Fpdf");
  });
});

describe("ids", () => {
  it("derives valid objectIds and range names", () => {
    expect(objectIdFor("kt:title")).toBe("kt:title");
    expect(objectIdFor("kt:a")).toBe("kt:a_");
    expect(objectIdFor("kt:s2.body")).toBe("kt:s2_body");
    const long = objectIdFor("kt:" + "x".repeat(80));
    expect(long).toHaveLength(50);
    expect(long).toMatch(/^[A-Za-z0-9_][A-Za-z0-9_\-:]{4,49}$/);
    expect(sheetsRangeName("kt:sales.total")).toBe("kt_sales_total");
    expect(docsRangeName("intro")).toBe("kt:intro");
  });

  it("packs the Slides map into appProperties within Drive limits, round-trips and reports overflow", () => {
    const map: Record<string, string> = {};
    for (let i = 0; i < 40; i++) map[`kt:s${i}.title`] = `g2f3a1b2c3d_0_${i}`;
    const { properties, overflow } = encodeIdMap(map, { kt29: "old", other: "keep" });
    for (const [k, v] of Object.entries(properties)) if (v !== null) expect(Buffer.byteLength(k + v)).toBeLessThanOrEqual(APP_PROPERTY_BYTES);
    expect(overflow).toEqual([]);
    expect(properties.kt29).toBeNull(); // stale chunk deleted
    expect("other" in properties).toBe(false);
    expect(decodeIdMap(Object.fromEntries(Object.entries(properties).filter(([, v]) => v !== null)) as Record<string, string>)).toEqual(map);

    const huge: Record<string, string> = {};
    for (let i = 0; i < 400; i++) huge[`kt:element-${i}`] = `object-${i}-${"y".repeat(20)}`;
    const big = encodeIdMap(huge);
    expect(Object.keys(big.properties).length).toBe(APP_PROPERTY_LIMIT);
    expect(big.overflow.length).toBeGreaterThan(0);
    const decoded = decodeIdMap(big.properties as Record<string, string>);
    expect(Object.keys(decoded).length + big.overflow.length).toBe(400);
  });

  it("escapes separators inside IDs", () => {
    const map = { "kt:a;b=c": "obj%1" };
    expect(decodeIdMap(encodeIdMap(map).properties as Record<string, string>)).toEqual(map);
  });
});

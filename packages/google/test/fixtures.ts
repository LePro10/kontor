/** Google API responses (trimmed) shared by the tests. */
const EMU = 12700;
const emu = (pt: number) => ({ magnitude: pt * EMU, unit: "EMU" });

/** A converted presentation as Slides returns it (trimmed). */
export function presentationFixture(): Record<string, unknown> {
  return {
    presentationId: "p1",
    revisionId: "rev-1",
    title: "Quarterly",
    pageSize: { width: emu(960), height: emu(540) },
    layouts: [{ objectId: "lay1", layoutProperties: { name: "TITLE", displayName: "Title slide" } }],
    slides: [
      {
        objectId: "g_s1",
        slideProperties: {
          layoutObjectId: "lay1",
          notesPage: { notesProperties: { speakerNotesObjectId: "n1" }, pageElements: [{ objectId: "n1", shape: { text: { textElements: [{ textRun: { content: "Say hello\n" } }] } } }] },
        },
        pageProperties: { pageBackgroundFill: { solidFill: { color: { rgbColor: { red: 1, green: 1, blue: 1 } } } } },
        pageElements: [
          {
            objectId: "g_title",
            size: { width: emu(800), height: emu(100) },
            transform: { scaleX: 1, scaleY: 1, translateX: 80 * EMU, translateY: 60 * EMU, unit: "EMU" },
            shape: {
              shapeType: "TEXT_BOX",
              placeholder: { type: "TITLE" },
              text: { textElements: [{ paragraphMarker: {} }, { textRun: { content: "Revenue grew 12 %\n", style: { fontFamily: "Inter", fontSize: { magnitude: 40, unit: "PT" }, bold: true, foregroundColor: { opaqueColor: { rgbColor: { red: 0.1, green: 0.1, blue: 0.1 } } } } } }] },
            },
          },
          {
            objectId: "g_box",
            size: { width: emu(100), height: emu(50) },
            transform: { scaleX: 2, scaleY: 2, translateX: 100 * EMU, translateY: 300 * EMU, unit: "EMU" },
            shape: { shapeType: "ROUND_RECTANGLE", shapeProperties: { shapeBackgroundFill: { solidFill: { color: { rgbColor: { red: 1, green: 0, blue: 0 } }, alpha: 1 } } } },
          },
          { objectId: "g_img", size: { width: emu(200), height: emu(200) }, transform: { scaleX: 1, scaleY: 1, translateX: 700 * EMU, translateY: 300 * EMU, unit: "EMU" }, image: { sourceUrl: "https://example.com/a.png" }, description: "Team photo" },
        ],
      },
      { objectId: "g_s2", pageElements: [] },
    ],
  };
}

export const p = (start: number, text: string, style = "NORMAL_TEXT", extra: Record<string, unknown> = {}) => ({
  startIndex: start,
  endIndex: start + text.length,
  paragraph: { elements: [{ startIndex: start, endIndex: start + text.length, textRun: { content: text } }], paragraphStyle: { namedStyleType: style }, ...extra },
});

export function docFixture(): Record<string, unknown> {
  return {
    documentId: "d1",
    revisionId: "r-7",
    title: "Report",
    documentStyle: { pageSize: { width: { magnitude: 595.3, unit: "PT" }, height: { magnitude: 841.9, unit: "PT" } }, marginLeft: { magnitude: 72, unit: "PT" }, marginRight: { magnitude: 72, unit: "PT" } },
    body: { content: [{ endIndex: 1, sectionBreak: {} }, p(1, "Intro\n", "HEADING_1"), p(7, "Body text\n"), p(17, "End\n")] },
    namedRanges: {
      "kt:intro": { name: "kt:intro", namedRanges: [{ namedRangeId: "nr1", name: "kt:intro", ranges: [{ startIndex: 1, endIndex: 6 }] }] },
      "kt:body": { name: "kt:body", namedRanges: [{ namedRangeId: "nr2", name: "kt:body", ranges: [{ startIndex: 7, endIndex: 16 }] }] },
    },
  };
}

export function spreadsheetFixture(): Record<string, unknown> {
  return {
    spreadsheetId: "s1",
    properties: { title: "Budget", locale: "de_DE" },
    sheets: [
      { properties: { sheetId: 0, title: "Data", index: 0, gridProperties: { frozenRowCount: 1 } }, charts: [{ chartId: 5 }] },
      { properties: { sheetId: 42, title: "My Sheet", index: 1 } },
    ],
    namedRanges: [{ namedRangeId: "n1", name: "Revenue", range: { sheetId: 0, startRowIndex: 1, endRowIndex: 4, startColumnIndex: 1, endColumnIndex: 2 } }],
  };
}


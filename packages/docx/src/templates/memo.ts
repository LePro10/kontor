import { z } from "zod";
import { Body, bodyGroup, defineTemplate, metaBlock, ph, type Op } from "./shared.js";

export const memo = defineTemplate({
  name: "memo",
  description: "Internal memo: title, a head with to / from / date / subject, then the text.",
  variants: ["head as aligned label/value table", "head as tabbed lines"],
  schema: z.strictObject({
    title: z.string().optional().describe('Title line (default: the subject; without a subject "Memo" / "Aktennotiz")'),
    to: z.string().optional(),
    from: z.string().optional(),
    cc: z.string().optional(),
    date: z.string().optional().describe("Date as it should be printed (default: today)"),
    subject: z.string().optional(),
    body: Body.optional(),
  }),
  ids: {
    "kt:title": "Title: the subject (or the given title, or the word Memo when there is no subject)",
    "kt:meta": "Head: to, from, (cc,) date, and the subject when the title is not the subject - a table (variant 0: table.setCell row n, col 2) or tabbed lines (variant 1: kt:meta/p<n>)",
    "kt:body": "Text of the memo (group; append with endOf)",
  },
  build(t) {
    const c = t.content;
    const rows: [string, string][] = [
      [t.L("An", "To"), c.to ?? ph(t.L("Empfänger", "Recipient"))],
      [t.L("Von", "From"), c.from ?? ph(t.L("Absender", "Sender"))],
    ];
    if (c.cc) rows.push([t.L("Kopie", "Cc"), c.cc]);
    rows.push([t.L("Datum", "Date"), c.date ?? t.today]);
    // The subject is the title of a memo; the word "Memo" only stands in when there is none.
    const subjectIsTitle = c.title === undefined && c.subject !== undefined;
    if (!subjectIsTitle) rows.push([t.L("Betreff", "Subject"), c.subject ?? ph(t.L("Betreff", "Subject"))]);
    const ops: Op[] = [
      { op: "paragraph.add", id: "title", style: "Title", text: subjectIsTitle ? c.subject! : (c.title ?? t.L("Aktennotiz", "Memo")) },
      metaBlock(t, "meta", rows, t.variant === 0),
      bodyGroup("body", c.body, t.L("Text der Notiz", "Text of the memo")),
    ];
    return ops;
  },
});

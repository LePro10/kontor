import { z } from "zod";
import { defineTemplate, ph, type Op } from "./shared.js";

export const onePager = defineTemplate({
  name: "one-pager",
  aliases: ["factsheet", "handout"],
  description: "One-page handout or factsheet: the title as a statement, a lead sentence, three to five key points with a short heading and one or two sentences each, an optional small table of figures with its source, a footer with contact and date. Fits one A4 page.",
  variants: ["key points as small headings", "key points as run-in paragraphs"],
  schema: z.strictObject({
    title: z.string().optional().describe("The message as a sentence, not a topic word"),
    lead: z.string().optional().describe("One sentence that says what the reader takes away"),
    points: z.array(z.strictObject({ heading: z.string().min(1), text: z.string().min(1) })).max(5).optional().describe("Three to five key points"),
    figures: z.strictObject({ rows: z.array(z.tuple([z.string(), z.string()])).min(1).max(6), source: z.string().min(1) }).optional().describe("Small table of figures (label, value) with its source"),
    contact: z.string().optional().describe("Contact line for the footer"),
    date: z.string().optional().describe("Date as it should be printed (default: today)"),
  }),
  ids: {
    "kt:title": "Title: the message as a sentence",
    "kt:lead": "Lead sentence under the title",
    "kt:point-1": "First key point (kt:point-2 … for the others): a small heading (variant 0) or a run-in paragraph (variant 1)",
    "kt:figures": "Table of figures (only when given)",
    "kt:source": "Source line under the figures (only when given)",
  },
  build(t) {
    const c = t.content;
    const points = c.points && c.points.length > 0 ? c.points : [1, 2, 3].map((n) => ({ heading: ph(t.L(`Kernpunkt ${n}`, `Key point ${n}`)), text: ph(t.L("Ein bis zwei Sätze dazu", "One or two sentences on it")) }));
    const footer = [c.contact ?? ph(t.L("Kontakt", "Contact")), c.date ?? t.today].join(" · ");
    const ops: Op[] = [
      { op: "section.update", footer: { left: footer } },
      { op: "paragraph.add", id: "title", style: "Title", text: c.title ?? ph(t.L("Die Aussage als Satz", "The message as a sentence")) },
      { op: "paragraph.add", id: "lead", style: "Lead", text: c.lead ?? ph(t.L("Ein Satz, was der Leser mitnimmt", "One sentence on what the reader takes away")) },
    ];
    points.forEach((p, i) => {
      // Headings as ordinary ops (not a content group), so they keep their reading order.
      if (t.variant === 0) {
        ops.push({ op: "heading.add", level: 2, id: `point-${i + 1}`, text: p.heading });
        ops.push({ op: "paragraph.add", text: p.text });
      } else ops.push({ op: "paragraph.add", id: `point-${i + 1}`, text: [{ text: /[.:?!\]]$/.test(p.heading) ? `${p.heading} ` : `${p.heading}. `, style: "Strong" }, p.text] });
    });
    if (c.figures) {
      ops.push({ op: "table.add", id: "figures", header: true, widths: [0.62, 0.38], rows: [[t.L("Kennzahl", "Figure"), t.L("Wert", "Value")], ...c.figures.rows] });
      ops.push({ op: "paragraph.add", id: "source", style: "Caption", text: `${t.L("Quelle", "Source")}: ${c.figures.source}` });
    }
    return ops;
  },
});

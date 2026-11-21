import { z } from "zod";
import { Body, bodyGroup, defineTemplate, metaBlock, ph, type Op } from "./shared.js";

export const briefing = defineTemplate({
  name: "briefing",
  aliases: ["decision-paper"],
  description: "Decision paper on one or two pages: the recommendation first, then the situation, the options as a table (option, advantage, disadvantage, cost), risks, next steps with owner and date.",
  variants: ["date and author as a caption line", "date and author as tabbed lines"],
  schema: z.strictObject({
    title: z.string().optional().describe("The decision to be taken"),
    date: z.string().optional().describe("Date as it should be printed (default: today)"),
    author: z.string().optional(),
    recommendation: Body.optional().describe("The recommendation in one or two sentences"),
    situation: Body.optional(),
    options: z.array(z.strictObject({ option: z.string().min(1), pro: z.string().default(""), con: z.string().default(""), cost: z.string().default("") })).optional(),
    risks: Body.optional().describe("One paragraph per risk"),
    steps: z.array(z.strictObject({ task: z.string().min(1), owner: z.string().default(""), due: z.string().default("") })).optional(),
  }),
  ids: {
    "kt:title": "Title: the decision to be taken",
    "kt:meta": "Date and author - a caption line (variant 0) or tabbed lines (variant 1)",
    "kt:recommendation": "The recommendation (group)",
    "kt:situation": "The situation (group)",
    "kt:options": "Options: option, advantage, disadvantage, cost (add with table.addRow)",
    "kt:risks": "Risks (group)",
    "kt:steps": "Next steps: task, owner, due date (add with table.addRow)",
  },
  build(t) {
    const c = t.content;
    const meta = [c.date ?? t.today, c.author ?? ph(t.L("Verfasser", "Author"))].join(" · ");
    const options = c.options && c.options.length > 0 ? c.options : [1, 2].map((n) => ({ option: ph(t.L(`Option ${n}`, `Option ${n}`)), pro: "", con: "", cost: "" }));
    const steps = c.steps && c.steps.length > 0 ? c.steps : [{ task: ph(t.L("Schritt", "Step")), owner: "", due: "" }];
    const ops: Op[] = [
      { op: "paragraph.add", id: "title", style: "Title", text: c.title ?? ph(t.L("Zu treffende Entscheidung", "Decision to be taken")) },
      t.variant === 0 ? { op: "paragraph.add", id: "meta", style: "Caption", text: meta } : metaBlock(t, "meta", [[t.L("Datum", "Date"), c.date ?? t.today], [t.L("Verfasser", "Author"), c.author ?? ph(t.L("Name", "Name"))]], false),
      { op: "heading.add", level: 2, text: t.L("Empfehlung", "Recommendation") },
      bodyGroup("recommendation", c.recommendation, t.L("Die Empfehlung in ein bis zwei Sätzen", "The recommendation in one or two sentences")),
      { op: "heading.add", level: 2, text: t.L("Lage", "Situation") },
      bodyGroup("situation", c.situation, t.L("Ausgangslage", "Situation")),
      { op: "heading.add", level: 2, text: t.L("Optionen", "Options") },
      { op: "table.add", id: "options", header: true, widths: [0.22, 0.3, 0.3, 0.18], rows: [[t.L("Option", "Option"), t.L("Vorteil", "Advantage"), t.L("Nachteil", "Disadvantage"), t.L("Kosten", "Cost")], ...options.map((o) => [o.option, o.pro, o.con, o.cost])] },
      { op: "heading.add", level: 2, text: t.L("Risiken", "Risks") },
      bodyGroup("risks", c.risks, t.L("Risiken", "Risks")),
      { op: "heading.add", level: 2, text: t.L("Nächste Schritte", "Next steps") },
      { op: "table.add", id: "steps", header: true, widths: [0.56, 0.24, 0.2], rows: [[t.L("Schritt", "Step"), t.L("Verantwortlich", "Owner"), t.L("Termin", "Due")], ...steps.map((s) => [s.task, s.owner, s.due])] },
    ];
    return ops;
  },
});

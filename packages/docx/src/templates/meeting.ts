import { z } from "zod";
import { Body, blocks, defineTemplate, metaBlock, ph, type Op } from "./shared.js";

export const meetingNotes = defineTemplate({
  name: "meeting-notes",
  aliases: ["minutes"],
  description: "Meeting notes: title, data of the meeting, one heading per agenda item with notes and decisions, a table of action items, the next date.",
  variants: ["meeting data as aligned label/value table", "meeting data as tabbed lines"],
  schema: z.strictObject({
    title: z.string().optional(),
    date: z.string().optional().describe("Date (and time) as it should be printed (default: today)"),
    location: z.string().optional(),
    attendees: z.array(z.string()).optional(),
    absent: z.array(z.string()).optional(),
    recorder: z.string().optional().describe("Who took the notes"),
    topics: z.array(z.strictObject({ title: z.string().min(1), notes: Body.optional(), decisions: z.array(z.string()).optional() })).optional(),
    actions: z.array(z.strictObject({ task: z.string().min(1), owner: z.string().default(""), due: z.string().default("") })).optional(),
    next: z.string().optional().describe("Next meeting"),
  }),
  ids: {
    "kt:title": "Title of the meeting",
    "kt:meta": "Date, place, attendees, recorder - a table (variant 0) or tabbed lines (variant 1)",
    "kt:actions": "Action items: task, owner, due date (add with table.addRow)",
    "kt:next": "Next meeting (only when given)",
  },
  build(t) {
    const c = t.content;
    const rows: [string, string][] = [[t.L("Datum", "Date"), c.date ?? t.today]];
    if (c.location) rows.push([t.L("Ort", "Place"), c.location]);
    rows.push([t.L("Anwesend", "Present"), c.attendees?.join(", ") || ph(t.L("Namen", "Names"))]);
    if (c.absent && c.absent.length > 0) rows.push([t.L("Entschuldigt", "Apologies"), c.absent.join(", ")]);
    if (c.recorder) rows.push([t.L("Protokoll", "Notes by"), c.recorder]);
    const ops: Op[] = [{ op: "paragraph.add", id: "title", style: "Title", text: c.title ?? ph(t.L("Titel der Besprechung", "Meeting title")) }, metaBlock(t, "meta", rows, t.variant === 0)];
    const topics = c.topics && c.topics.length > 0 ? c.topics : [{ title: ph(t.L("Erster Punkt", "First item")), notes: undefined, decisions: undefined }];
    topics.forEach((topic, i) => {
      ops.push({ op: "heading.add", level: 2, text: topic.title, id: `topic-${i + 1}` });
      ops.push({ op: "content.add", blocks: blocks(topic.notes, t.L("Was besprochen wurde", "What was discussed")) });
      // Decisions as run-in lines, so they stay findable without becoming headings.
      for (const d of topic.decisions ?? []) ops.push({ op: "paragraph.add", text: [{ text: `${t.L("Beschluss", "Decision")}: `, style: "Strong" }, d] });
    });
    const actions = c.actions && c.actions.length > 0 ? c.actions : [{ task: ph(t.L("Aufgabe", "Task")), owner: "", due: "" }];
    ops.push({ op: "heading.add", level: 2, text: t.L("Aufgaben", "Action items") });
    ops.push({ op: "table.add", id: "actions", header: true, widths: [0.56, 0.24, 0.2], rows: [[t.L("Aufgabe", "Task"), t.L("Verantwortlich", "Owner"), t.L("Termin", "Due")], ...actions.map((a) => [a.task, a.owner, a.due])] });
    if (c.next) ops.push({ op: "paragraph.add", id: "next", text: [{ text: `${t.L("Nächster Termin", "Next meeting")}: `, style: "Strong" }, { text: c.next }] });
    return ops;
  },
});

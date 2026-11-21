import { z } from "zod";
import { defineTemplate, ph, type Op, type TemplateContext } from "./shared.js";

const Entry = z.strictObject({
  title: z.string().min(1).describe("Role or degree"),
  organization: z.string().optional().describe("Employer or school"),
  place: z.string().optional(),
  period: z.string().optional().describe('e.g. "2021 – heute"'),
  text: z.string().optional(),
  points: z.array(z.string()).optional().describe("Achievements as short bullet points"),
});
type EntryT = z.output<typeof Entry>;

function entry<C>(t: TemplateContext<C>, e: EntryT): Op[] {
  const where = [e.organization, e.place].filter(Boolean).join(", ");
  const head: unknown[] = [{ text: e.title, style: "Strong" }];
  if (where) head.push({ text: `, ${where}` });
  const ops: Op[] = [];
  const more = !!e.text || !!e.points?.length;
  if (t.variant === 0) {
    // Period at the right margin on the same line.
    if (e.period) head.push({ text: `\t${e.period}`, color: "muted" });
    ops.push({ op: "paragraph.add", text: head, tabs: [{ pos: "right" }], keepNext: more, spaceAfter: 2 });
  } else {
    // Period on its own line under the role.
    if (e.period) head.push({ break: "line" }, { text: e.period, color: "muted" });
    ops.push({ op: "paragraph.add", text: head, keepNext: more, spaceAfter: 2 });
  }
  if (e.text) ops.push({ op: "paragraph.add", text: e.text, ...(e.points?.length ? { spaceAfter: 2 } : {}) });
  if (e.points?.length) ops.push({ op: "list.add", items: e.points });
  return ops;
}

export const cv = defineTemplate({
  name: "cv",
  aliases: ["resume"],
  description: "Curriculum vitae: name, contact line, optional profile, experience and education as dated entries, skills.",
  variants: ["dates at the right margin", "dates on a second line"],
  schema: z.strictObject({
    name: z.string().optional(),
    headline: z.string().optional().describe("Profession or target role under the name"),
    contact: z.array(z.string()).optional().describe("E-mail, phone, city, links"),
    profile: z.string().optional().describe("Two or three sentences"),
    experience: z.array(Entry).optional(),
    education: z.array(Entry).optional(),
    skills: z.array(z.union([z.string(), z.strictObject({ label: z.string(), items: z.array(z.string()).min(1) })])).optional(),
    more: z.array(z.strictObject({ heading: z.string().min(1), entries: z.array(Entry).optional(), lines: z.array(z.string()).optional() })).optional().describe("Further sections: languages, publications, volunteering"),
  }),
  ids: {
    "kt:name": "Name",
    "kt:headline": "Profession under the name (only when given)",
    "kt:contact": "Contact line",
    "kt:profile": "Profile text (only when given)",
    "kt:experience": "Heading of the experience section (entries follow: endOf kt:experience appends)",
    "kt:education": "Heading of the education section",
    "kt:skills": "Skills (group, only when given)",
  },
  build(t) {
    const c = t.content;
    const ops: Op[] = [{ op: "paragraph.add", id: "name", style: "Title", text: c.name ?? ph(t.L("Vorname Nachname", "First name Last name")) }];
    if (c.headline) ops.push({ op: "paragraph.add", id: "headline", style: "Subtitle", text: c.headline, spaceAfter: 6 });
    ops.push({ op: "paragraph.add", id: "contact", text: (c.contact && c.contact.length > 0 ? c.contact : [ph("E-Mail"), ph(t.L("Telefon", "Phone")), ph(t.L("Ort", "City"))]).join("  ·  ") });
    if (c.profile) ops.push({ op: "paragraph.add", id: "profile", text: c.profile });
    const placeholder: EntryT = { title: ph(t.L("Position", "Role")), organization: ph(t.L("Organisation", "Organization")), period: ph(t.L("Zeitraum", "Period")) };
    ops.push({ op: "heading.add", level: 2, id: "experience", text: t.L("Berufserfahrung", "Experience") });
    for (const e of c.experience && c.experience.length > 0 ? c.experience : [placeholder]) ops.push(...entry(t, e));
    ops.push({ op: "heading.add", level: 2, id: "education", text: t.L("Ausbildung", "Education") });
    for (const e of c.education && c.education.length > 0 ? c.education : [{ ...placeholder, title: ph(t.L("Abschluss", "Degree")) }]) ops.push(...entry(t, e));
    if (c.skills && c.skills.length > 0) {
      ops.push({ op: "heading.add", level: 2, text: t.L("Kenntnisse", "Skills") });
      const plain = c.skills.filter((s): s is string => typeof s === "string");
      const labelled = c.skills.filter((s): s is { label: string; items: string[] } => typeof s !== "string");
      const blocks: unknown[] = labelled.map((s, i) => ({ type: "paragraph", text: [{ text: `${s.label}: `, style: "Strong" }, { text: s.items.join(", ") }], ...(i < labelled.length - 1 || plain.length ? { spaceAfter: 2 } : {}) }));
      if (plain.length) blocks.push({ type: "paragraph", text: [{ text: plain.join(", ") }] });
      ops.push({ op: "content.add", id: "skills", blocks });
    }
    for (const section of c.more ?? []) {
      ops.push({ op: "heading.add", level: 2, text: section.heading });
      for (const e of section.entries ?? []) ops.push(...entry(t, e));
      if (section.lines?.length) ops.push({ op: "list.add", items: section.lines });
    }
    return ops;
  },
});

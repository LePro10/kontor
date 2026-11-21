import { z } from "zod";
import { mm } from "../tokens.js";
import { Body, blocks, defineTemplate, ph, type Op } from "./shared.js";

const Section = z.strictObject({
  heading: z.string().min(1),
  level: z.number().int().min(1).max(4).default(1),
  id: z.string().optional().describe("Stable id for the heading"),
  body: Body.optional(),
});

const Cover = z.strictObject({
  src: z.string().min(1).describe("Image file path or data: URI (a photograph of the subject, not a decoration)"),
  alt: z.string().min(1).describe("What the picture shows"),
  credit: z.string().optional().describe('Picture credit printed on the cover, e.g. "Foto: A. Muster, CC BY-SA 4.0, Wikimedia Commons"; ", zugeschnitten" / ", cropped" is added unless the credit already names a change'),
  focusY: z.number().min(0).max(1).optional().describe("Which part of the picture stays when it is cropped: 0 top, 0.5 middle, 1 bottom"),
});

/** The lead paragraph (spec-documents.md, section 3) is short: at most about three lines at 13 pt. */
const LEAD_MAX = 260;

export const report = defineTemplate({
  name: "report",
  description:
    "Report after spec-documents.md: cover page (title at 60 mm, optional photograph over the lower half bleeding off the edges), table of contents, optional summary that opens with a lead paragraph, chapters. Margins 30 mm; footer with short title and page number; the cover has no header or footer and numbering starts at 1 after it.",
  variants: ["sender above the title", "sender below the title"],
  schema: z.strictObject({
    title: z.string().optional(),
    subtitle: z.string().optional(),
    author: z.string().optional(),
    organization: z.string().optional(),
    date: z.string().optional().describe("Date as it should be printed (default: today)"),
    shortTitle: z.string().optional().describe("Short title for the footer (default: the title)"),
    cover: Cover.optional().describe("Photograph on the cover, over the lower half of the page"),
    summary: Body.optional().describe("Summary before the first chapter; a short first paragraph (up to ~260 characters) is set as the lead"),
    sections: z.array(Section).optional().describe("Chapters and sub-chapters in reading order"),
    toc: z.boolean().default(true),
    tocLevels: z.number().int().min(1).max(4).default(2),
    headingNumbers: z.boolean().default(true).describe("Number the headings 1, 1.1, …"),
    chapterBreaks: z.boolean().default(false).describe("Start every level-1 chapter on a new page (long reports)"),
    runningHeader: z.boolean().default(false).describe("Title in the page header from the contents page on (default: empty header)"),
  }),
  ids: {
    "kt:title": "Title on the cover",
    "kt:subtitle": "Subtitle on the cover (only when given)",
    "kt:author": "Author and organization on the cover (only when given)",
    "kt:date": "Date on the cover (variant 0: with the organization in the line above the title)",
    "kt:toc": "Table of contents (refresh with toc.update)",
    "kt:summary": "Summary (group, only when given)",
  },
  build(t) {
    const c = t.content;
    const layout = t.tokens.layout;
    const margins = layout.reportMargins;
    const meta = t.tokens.para.Footer.size + 0.5;
    const title = c.title ?? ph(t.L("Titel des Berichts", "Report title"));
    // Without any content the template is a skeleton that shows every part as a placeholder;
    // with content, optional parts that were not given are left out.
    const skeleton = c.title === undefined && !c.sections?.length;
    const subtitle = c.subtitle ?? (skeleton ? ph(t.L("Untertitel", "Subtitle")) : undefined);
    // Variant 0 sets the organization and the date in a line above the title; variant 1 sets everything below it.
    const senderAbove = t.variant === 0;
    const author = (senderAbove ? [c.author] : [c.author, c.organization]).filter(Boolean).join(", ") || (skeleton ? ph(t.L("Autorin oder Autor", "Author")) : undefined);
    const date = c.date ?? t.today;
    // Sender, author, date and credit are set in the small muted Caption style (9 pt).
    const small = { style: "Caption", spaceAfter: 0 };

    const ops: Op[] = [{ op: "section.update", margins: { ...margins, header: mm(15), footer: mm(15) } }];
    // The title block starts at 60 mm from the top edge of the sheet (spec-documents.md, section 4).
    const titleGap = Math.max(0, layout.coverTitleTop - margins.top);
    // The cover title is larger than a document title on a first text page.
    const coverTitle = [{ text: title, size: layout.coverTitleSize }];
    if (senderAbove) {
      const top = [c.organization, date].filter(Boolean).join(" · ");
      ops.push({ op: "paragraph.add", id: "date", text: top, ...small, spaceBefore: 0, spaceAfter: Math.max(0, titleGap - meta * 1.3) });
      ops.push({ op: "paragraph.add", id: "title", style: "Title", text: coverTitle });
    } else {
      ops.push({ op: "paragraph.add", id: "title", style: "Title", text: coverTitle, spaceBefore: titleGap });
    }
    // The picture credit sits apart from the title block, small, on the upper edge of the photograph.
    // A frame binds to the paragraph after it, so it goes in early, well before the section break.
    if (c.cover?.credit) {
      const width = t.page.w - margins.left - margins.right;
      // The cover photo is always cropped to the lower half of the sheet; CC BY asks to indicate changes.
      const credit = /zugeschnitten|bearbeitet|cropped|modified/i.test(c.cover.credit) ? c.cover.credit : `${c.cover.credit}, ${t.L("zugeschnitten", "cropped")}`;
      ops.push({ op: "paragraph.add", text: [{ text: credit, size: Math.max(7, meta - 1.5) }], ...small, spaceBefore: 0, frame: { x: margins.left, y: t.page.h / 2 - 20, width, height: 18 } });
    }
    if (subtitle !== undefined) ops.push({ op: "paragraph.add", id: "subtitle", style: "Subtitle", text: subtitle });
    // Author in the text color, the date below it small and grey.
    if (author !== undefined) ops.push({ op: "paragraph.add", id: "author", text: author, spaceBefore: 28, spaceAfter: 0 });
    if (!senderAbove) ops.push({ op: "paragraph.add", id: "date", text: date, ...small, spaceBefore: author === undefined ? 28 : 2 });
    if (c.cover) {
      // The photograph covers the lower half of the sheet and bleeds off three edges.
      ops.push({
        op: "image.add",
        src: c.cover.src,
        alt: c.cover.alt,
        anchor: { id: "kt:title" },
        page: { x: 0, y: t.page.h / 2, width: t.page.w, height: t.page.h / 2, ...(c.cover.focusY !== undefined ? { focusY: c.cover.focusY } : {}) },
      });
    }
    const footerTitle = (c.shortTitle ?? title).replace(/[*`[\]]/g, "");
    ops.push(
      // Everything after the cover is a new section: page numbers start here.
      { op: "section.add", pageNumberStart: 1, footer: { left: footerTitle, right: "{page}" }, ...(c.runningHeader ? { header: { left: footerTitle } } : {}) },
    );
    if (c.toc) ops.push({ op: "toc.add", id: "toc", levels: c.tocLevels });
    // Contents and summary share a page; the chapters start on the next one. Without contents everything flows.
    let pending = false;
    const breakFor = () => {
      const b = pending || c.chapterBreaks;
      pending = false;
      return b ? { pageBreakBefore: true } : {};
    };
    if (c.summary && c.summary.length > 0) {
      ops.push({ op: "heading.add", text: t.L("Zusammenfassung", "Summary"), level: 1 });
      const list = blocks(c.summary, "");
      const lead = list[0];
      if (lead && lead.type === "paragraph" && !lead.style && typeof lead.text === "string" && lead.text.length <= LEAD_MAX) list[0] = { ...lead, style: "Lead" };
      ops.push({ op: "content.add", id: "summary", blocks: list });
      pending = c.toc;
    }
    const sections = c.sections && c.sections.length > 0 ? c.sections : [{ heading: ph(t.L("Erstes Kapitel", "First chapter")), level: 1, id: undefined, body: undefined }];
    for (const s of sections) {
      ops.push({ op: "heading.add", text: s.heading, level: s.level, ...(s.id ? { id: s.id } : {}), ...(s.level === 1 ? breakFor() : {}) });
      if (s.body?.length || skeleton) ops.push({ op: "content.add", blocks: blocks(s.body, t.L("Text des Kapitels", "Text of the chapter")) });
    }
    if (c.headingNumbers) ops.push({ op: "heading.setNumbering", on: true });
    if (c.toc) ops.push({ op: "toc.update" });
    return ops;
  },
});

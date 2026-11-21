/** Print setup and cell comments (notes with their VML shapes, and Office 365 threaded comments). */
import { KontorError } from "@kontor/core";
import { NS, esc, escAttr, textOf, xmlPart, type XmlElement } from "@kontor/opc";
import { z } from "zod";
import { cellName, parseRange, qualified, rectName } from "./addr.js";
import { cellArg, type Sheet } from "./sheet.js";
import { shiftHooks } from "./layout.js";
import { shiftSpan } from "./formula.js";
import { op } from "./opdef.js";
import { RangeArg, SheetArg } from "./schema.js";
import { SHEETPR_ORDER, WORKSHEET_ORDER, X, ensureKid, guid, insertOrdered, kid, kids, mk } from "./sml.js";
import { CT, XREL } from "./template.js";
import type { Workbook } from "./workbook.js";

// ── print ───────────────────────────────────────────────────────────────────

const HF = z.strictObject({ left: z.string().optional(), center: z.string().optional(), right: z.string().optional() });

/** "Page {page} of {pages}" -> Excel header/footer codes (&P, &N, &D, &T, &A, &F). */
export function headerFooterText(p: { left?: string | undefined; center?: string | undefined; right?: string | undefined }): string {
  const conv = (s: string) =>
    s
      .replace(/&/g, "&&")
      .replace(/\{page\}/g, "&P")
      .replace(/\{pages\}/g, "&N")
      .replace(/\{date\}/g, "&D")
      .replace(/\{time\}/g, "&T")
      .replace(/\{sheet\}/g, "&A")
      .replace(/\{file\}/g, "&F");
  return (p.left ? `&L${conv(p.left)}` : "") + (p.center ? `&C${conv(p.center)}` : "") + (p.right ? `&R${conv(p.right)}` : "");
}

const MARGINS = {
  normal: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
  narrow: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
  wide: { left: 1, right: 1, top: 1, bottom: 1, header: 0.5, footer: 0.5 },
};

export const pageOps = [
  op({
    name: "print.setup",
    description:
      'Page setup for printing/PDF: orientation, paper, fit to pages, print area, repeated title rows, header/footer (placeholders {page} {pages} {date} {sheet} {file}), margins, gridlines.',
    schema: z.strictObject({
      sheet: SheetArg,
      orientation: z.enum(["portrait", "landscape"]).optional(),
      paper: z.enum(["A4", "A3", "letter", "legal"]).optional(),
      fitToWidth: z.number().int().min(0).optional().describe("Pages wide (1 = fit all columns on one page width)"),
      fitToHeight: z.number().int().min(0).optional().describe("Pages tall; 0 = as many as needed"),
      scale: z.number().int().min(10).max(400).optional(),
      area: RangeArg.optional().describe("Print area"),
      titleRows: z.string().optional().describe('Rows repeated on every page, e.g. "1:2"'),
      titleColumns: z.string().optional().describe('Columns repeated on every page, e.g. "A:A"'),
      header: HF.optional(),
      footer: HF.optional(),
      margins: z.enum(["normal", "narrow", "wide"]).optional(),
      gridlines: z.boolean().optional(),
      center: z.boolean().optional().describe("Center horizontally on the page"),
    }),
    apply(ctx, a) {
      const book = ctx.doc;
      const sheet = book.sheet(a.sheet);
      const root = sheet.edit();
      const doc = sheet.doc;
      const pos = book.info(sheet.name).index - 1;
      if (a.gridlines !== undefined || a.center !== undefined) {
        const po = ensureKid(root, "printOptions", WORKSHEET_ORDER);
        if (a.gridlines !== undefined) a.gridlines ? po.setAttribute("gridLines", "1") : po.removeAttribute("gridLines");
        if (a.center !== undefined) a.center ? po.setAttribute("horizontalCentered", "1") : po.removeAttribute("horizontalCentered");
      }
      const pm = ensureKid(root, "pageMargins", WORKSHEET_ORDER);
      const m = MARGINS[a.margins ?? "normal"];
      if (a.margins || !pm.hasAttribute("left")) for (const [k, v] of Object.entries(m)) pm.setAttribute(k, String(v));
      const ps = ensureKid(root, "pageSetup", WORKSHEET_ORDER);
      if (a.paper) ps.setAttribute("paperSize", String({ letter: 1, legal: 5, A3: 8, A4: 9 }[a.paper]));
      if (a.orientation) ps.setAttribute("orientation", a.orientation);
      if (a.scale !== undefined) ps.setAttribute("scale", String(a.scale));
      const fit = a.fitToWidth !== undefined || a.fitToHeight !== undefined;
      if (fit) {
        ps.setAttribute("fitToWidth", String(a.fitToWidth ?? 1));
        ps.setAttribute("fitToHeight", String(a.fitToHeight ?? 0));
        const pr = ensureKid(root, "sheetPr", WORKSHEET_ORDER);
        const setup = kid(pr, "pageSetUpPr") ?? insertOrdered(pr, mk(doc, "pageSetUpPr"), SHEETPR_ORDER);
        setup.setAttribute("fitToPage", "1");
      }
      if (a.header || a.footer) {
        const hf = ensureKid(root, "headerFooter", WORKSHEET_ORDER);
        const set = (local: string, v: z.output<typeof HF> | undefined) => {
          if (!v) return;
          const old = kid(hf, local);
          const el = mk(doc, local, null, headerFooterText(v));
          if (old) hf.replaceChild(el, old);
          else insertOrdered(hf, el, ["oddHeader", "oddFooter", "evenHeader", "evenFooter", "firstHeader", "firstFooter"]);
        };
        set("oddHeader", a.header);
        set("oddFooter", a.footer);
      }
      if (a.area) {
        const { sheet: s, rect } = book.range(a.area, sheet.name);
        if (s.part !== sheet.part) throw new KontorError("invalid_args", "the print area must be on the same sheet");
        book.setDefinedName("_xlnm.Print_Area", qualified(sheet.name, rect, true), { localSheetId: pos });
      }
      if (a.titleRows || a.titleColumns) {
        const parts: string[] = [];
        if (a.titleColumns) parts.push(qualified(sheet.name, parseRange(a.titleColumns), true));
        if (a.titleRows) parts.push(qualified(sheet.name, parseRange(a.titleRows), true));
        book.setDefinedName("_xlnm.Print_Titles", parts.join(","), { localSheetId: pos });
      }
      return { sheet: sheet.name };
    },
  }),
];

// ── comments ────────────────────────────────────────────────────────────────

const VML_HEAD =
  `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">` +
  `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="%ID%"/></o:shapelayout>` +
  `<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>`;

function vmlShape(id: number, r: number, c: number): string {
  // Anchor: left col, dx, top row, dy, right col, dx, bottom row, dy (the note box next to the cell).
  const anchor = `${c + 1}, 15, ${Math.max(0, r - 1)}, 10, ${c + 3}, 15, ${r + 3}, 4`;
  return (
    `<v:shape id="_x0000_s${id}" type="#_x0000_t202" style="position:absolute;margin-left:80pt;margin-top:2pt;width:120pt;height:60pt;z-index:${id % 1000};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">` +
    `<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>` +
    `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${anchor}</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${r}</x:Row><x:Column>${c}</x:Column></x:ClientData></v:shape>`
  );
}

function commentsPart(book: Workbook, sheet: Sheet): string {
  const pkg = book.package;
  const existing = pkg.relTarget(sheet.part, XREL.comments);
  if (existing && pkg.hasPart(existing)) return existing;
  const part = pkg.nextPartName("/xl/comments%d.xml");
  pkg.addPart(part, xmlPart(`<comments xmlns="${X}"><authors/><commentList/></comments>`), CT.comments);
  pkg.addRel(sheet.part, XREL.comments, part);
  return part;
}

function vmlPart(book: Workbook, sheet: Sheet): string {
  const pkg = book.package;
  const root = sheet.root;
  const legacy = kid(root, "legacyDrawing");
  if (legacy) {
    const rel = pkg.getRel(sheet.part, legacy.getAttributeNS(NS.r, "id") ?? "");
    if (rel?.partName && pkg.hasPart(rel.partName)) return rel.partName;
  }
  const part = pkg.nextPartName("/xl/drawings/vmlDrawing%d.vml");
  const idmap = book.sheets().findIndex((s) => s.part === sheet.part) + 1;
  pkg.addPart(part, `${VML_HEAD.replace("%ID%", String(idmap))}</xml>`, CT.vml, { asDefault: true });
  const rId = pkg.addRel(sheet.part, XREL.vml, part);
  const el = mk(sheet.doc, "legacyDrawing");
  el.setAttributeNS(NS.r, "r:id", rId);
  insertOrdered(sheet.edit(), el, WORKSHEET_ORDER);
  return part;
}

function addNote(book: Workbook, sheet: Sheet, r: number, c: number, text: string, author: string): void {
  const pkg = book.package;
  const part = commentsPart(book, sheet);
  const doc = pkg.editXml(part);
  const root = doc.documentElement!;
  const authors = kid(root, "authors") ?? (root.insertBefore(mk(doc, "authors"), root.firstChild) as XmlElement);
  let authorId = kids(authors, "author").findIndex((a) => textOf(a) === author);
  if (authorId < 0) {
    authors.appendChild(mk(doc, "author", null, author));
    authorId = kids(authors, "author").length - 1;
  }
  const list = kid(root, "commentList") ?? (root.appendChild(mk(doc, "commentList")) as XmlElement);
  const ref = cellName(r, c);
  for (const old of kids(list as XmlElement, "comment")) if (old.getAttribute("ref") === ref) throw new KontorError("comment_exists", `${sheet.name}!${ref} already has a comment`);
  const run = (t: string, bold: boolean) => {
    const tEl = mk(doc, "t", null, t);
    tEl.setAttributeNS(NS.xml, "xml:space", "preserve");
    return mk(doc, "r", null, mk(doc, "rPr", null, bold ? mk(doc, "b") : null, mk(doc, "sz", { val: 9 }), mk(doc, "color", { indexed: 81 }), mk(doc, "rFont", { val: "Tahoma" }), mk(doc, "family", { val: 2 })), tEl);
  };
  const isThreaded = author.startsWith("tc=");
  const body = isThreaded ? [run(text, false)] : [run(`${author}:`, true), run(`\n${text}`, false)];
  const comment = mk(doc, "comment", { ref, authorId }, mk(doc, "text", null, body));
  // Comments are kept in reading order (row, then column) like Excel does.
  const after = kids(list as XmlElement, "comment").find((x) => {
    const p = cellArg(x.getAttribute("ref") ?? "A1");
    return p.row > r || (p.row === r && p.col > c);
  });
  list.insertBefore(comment, after ?? null);

  const vml = vmlPart(book, sheet);
  const textVml = new TextDecoder().decode(pkg.getBytes(vml));
  const ids = [...textVml.matchAll(/_x0000_s(\d+)/g)].map((m) => Number(m[1]));
  const idmap = Number(/data="(\d+)/.exec(textVml)?.[1] ?? 1);
  const id = Math.max(idmap * 1024, ...ids) + 1;
  pkg.setBytes(vml, new TextEncoder().encode(textVml.replace(/<\/xml>\s*$/, `${vmlShape(id, r, c)}</xml>`)));
}

const THREADED_NS = "http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments";

function addThreaded(book: Workbook, sheet: Sheet, r: number, c: number, text: string, author: string, date: string): void {
  const pkg = book.package;
  const wb = book.workbookPart;
  let persons = pkg.relTarget(wb, XREL.person);
  if (!persons || !pkg.hasPart(persons)) {
    persons = "/xl/persons/person.xml";
    pkg.addPart(persons, xmlPart(`<personList xmlns="${THREADED_NS}" xmlns:x="${X}"/>`), CT.persons);
    pkg.addRel(wb, XREL.person, persons);
  }
  let personXml = new TextDecoder().decode(pkg.getBytes(persons));
  let personId = new RegExp(`displayName="${escAttr(author).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}" id="(\\{[^"]+\\})"`).exec(personXml)?.[1];
  if (!personId) {
    personId = guid(`person|${author}`);
    const el = `<person displayName="${escAttr(author)}" id="${personId}" userId="${escAttr(author)}" providerId="None"/>`;
    personXml = personXml.includes("/>") && !personXml.includes("</personList>") ? personXml.replace(/\/>\s*$/, `>${el}</personList>`) : personXml.replace("</personList>", `${el}</personList>`);
    pkg.setBytes(persons, new TextEncoder().encode(personXml));
  }
  let part = pkg.relTarget(sheet.part, XREL.threadedComment);
  if (!part || !pkg.hasPart(part)) {
    part = pkg.nextPartName("/xl/threadedComments/threadedComment%d.xml");
    pkg.addPart(part, xmlPart(`<ThreadedComments xmlns="${THREADED_NS}" xmlns:x="${X}"></ThreadedComments>`), CT.threadedComments);
    pkg.addRel(sheet.part, XREL.threadedComment, part);
  }
  const ref = cellName(r, c);
  const id = guid(`tc|${sheet.part}|${ref}|${text}`);
  const xml = new TextDecoder().decode(pkg.getBytes(part));
  const el = `<threadedComment ref="${ref}" dT="${date}" personId="${personId}" id="${id}"><text>${esc(text)}</text></threadedComment>`;
  pkg.setBytes(part, new TextEncoder().encode(xml.replace("</ThreadedComments>", `${el}</ThreadedComments>`)));
  // Older Excel versions and other apps read the legacy note that Excel writes alongside.
  const legacy =
    "[Threaded comment]\n\nYour version of Excel allows you to read this threaded comment; however, any edits to it will get removed if the file is opened in a newer version of Excel. Learn more: https://go.microsoft.com/fwlink/?linkid=870924\n\nComment:\n    " +
    text;
  addNote(book, sheet, r, c, legacy, `tc=${id}`);
}

shiftHooks.push((book, sheet, axis, at, count) => {
  const pkg = book.package;
  const part = pkg.relTarget(sheet.part, XREL.comments);
  if (!part || !pkg.hasPart(part)) return;
  const root = pkg.editXml(part).documentElement!;
  const list = kid(root, "commentList");
  for (const cm of list ? kids(list, "comment") : []) {
    const p = cellArg(cm.getAttribute("ref") ?? "A1");
    const idx = axis === "row" ? p.row : p.col;
    const s = shiftSpan(idx, idx, at, count, Number.MAX_SAFE_INTEGER);
    if (!s) list!.removeChild(cm);
    else cm.setAttribute("ref", axis === "row" ? cellName(s[0], p.col) : cellName(p.row, s[0]));
  }
  const legacy = kid(sheet.root, "legacyDrawing");
  const vml = legacy ? pkg.getRel(sheet.part, legacy.getAttributeNS(NS.r, "id") ?? "")?.partName : null;
  if (vml && pkg.hasPart(vml)) {
    const tag = axis === "row" ? "Row" : "Column";
    const text = new TextDecoder().decode(pkg.getBytes(vml)).replace(new RegExp(`<x:${tag}>(\\d+)</x:${tag}>`, "g"), (m, n: string) => {
      const s = shiftSpan(Number(n), Number(n), at, count, Number.MAX_SAFE_INTEGER);
      return s ? `<x:${tag}>${s[0]}</x:${tag}>` : m;
    });
    pkg.setBytes(vml, new TextEncoder().encode(text));
  }
});

export const commentOps = [
  op({
    name: "comment.add",
    description: "Attach a note to a cell (shown on hover). threaded: true writes an Office 365 threaded comment (with the legacy note other apps read).",
    schema: z.strictObject({
      cell: z.string().min(1).describe('Cell, e.g. "B4" or "Data!B4"'),
      sheet: SheetArg,
      text: z.string().min(1).max(32000),
      author: z.string().min(1).default("Kontor"),
      threaded: z.boolean().default(false),
      date: z.string().optional().describe("ISO timestamp for threaded comments (default now)"),
    }),
    apply(ctx, a) {
      const { sheet, rect } = ctx.doc.range(a.cell, a.sheet);
      if (a.threaded) addThreaded(ctx.doc, sheet, rect.r1, rect.c1, a.text, a.author, a.date ?? new Date().toISOString().slice(0, 19) + ".00");
      else addNote(ctx.doc, sheet, rect.r1, rect.c1, a.text, a.author);
      return { sheet: sheet.name, cell: rectName(rect), threaded: a.threaded };
    },
  }),
];

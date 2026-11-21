/**
 * Business letter head after DIN 5008, form B, shared by letter, proposal and invoice:
 * sender, return address line, recipient in the window zone, then a date or reference line and
 * the subject. The geometry is the norm; fonts, sizes and colors come from the styles.
 */
import { naturalLineHeight } from "@kontor/core";
import { z } from "zod";
import { mm } from "../tokens.js";
import { lit, ph, type Op, type TemplateContext } from "./shared.js";

/**
 * DIN 5008 form B measures (points), from the sources in spec-documents.md, section 8. Values
 * marked "not norm-checked" come from one guide or our own choice; the standard itself was not
 * available.
 */
export const DIN = {
  marginLeft: mm(25),
  marginRight: mm(20),
  /** Not norm-checked: room for a three- to five-line sender block above the address field. */
  marginTop: mm(20),
  /** Not norm-checked (spec: "unterer Seitenrand nicht belegt"): ends the text 4 mm above a two-line footer at 279 mm. */
  marginBottom: mm(23),
  /** Distance of the footer (register, bank details) from the bottom edge; sample: 282 mm from the top. Not norm-checked. */
  footerDistance: mm(10),
  /** The first-page header only holds the fold marks; it must end above the top margin (form A: 10 mm). */
  headerDistance: mm(4),
  /** Top edge of the address field, measured from the top of the sheet. */
  addressTop: mm(45),
  /** Zone for the return address and delivery notes above the recipient. */
  returnZone: mm(17.7),
  /** Zone for the recipient address (six lines). */
  recipientZone: mm(27.3),
  /** Distance between the address field and the reference line / date. */
  afterAddress: mm(8.46),
  /** Information block: left edge, top edge, width (ends 10 mm before the sheet edge). */
  infoLeft: mm(125),
  infoTop: mm(50),
  infoWidth: mm(75),
} as const;

/** Form A: the letterhead is 27 mm instead of 45 mm high; everything below moves up by 18 mm. */
export const DIN_A = {
  ...DIN,
  /** Not norm-checked: the sender block has to fit into the 27 mm head. */
  marginTop: mm(10),
  addressTop: mm(27),
  infoTop: mm(32),
} as const;

export type DinForm = "A" | "B";
export const dinOf = (form: DinForm | undefined): typeof DIN => (form === "A" ? DIN_A : DIN);

export const Form = z.enum(["A", "B"]).default("B").describe("DIN 5008 form: B (45 mm letterhead, default) or A (27 mm letterhead, fold marks at 87 / 192 mm)");
export const Info = z
  .record(z.string(), z.string())
  .optional()
  .describe('Information block right of the address field (DIN 5008), e.g. { "Ihr Zeichen": "AB-12", "Telefon": "0911 123", "E-Mail": "…" }; the date is added as last line. Replaces the date line and the reference line.');

export const Sender = z.strictObject({
  name: z.string().min(1).describe("Person or company"),
  lines: z.array(z.string()).max(5).optional().describe("Address lines: street, postal code and city, phone, e-mail"),
  contact: z.string().optional().describe("Line for the footer of the first page: register, bank details, tax number"),
  returnAddress: z.string().optional().describe("One-line return address above the recipient (default: name and address lines)"),
});

export const Recipient = z.array(z.string()).max(6).describe("Address lines of the recipient: company, name, street, postal code and city, country");

export interface HeadInput {
  sender?: z.output<typeof Sender> | undefined;
  recipient?: string[] | undefined;
  place?: string | undefined;
  date?: string | undefined;
  /** Labelled reference line (DIN: "Bezugszeichenzeile"); the date becomes its last column. */
  reference?: Record<string, string> | undefined;
  /** Information block beside the address field; the date becomes its last line. */
  info?: Record<string, string> | undefined;
  form?: DinForm | undefined;
  subject: string;
}

export const HEAD_IDS = {
  "kt:sender": "Sender block at the top of the first page",
  "kt:return-address": "One-line return address above the recipient (window envelope)",
  "kt:recipient": "Recipient address, one line per line break",
  "kt:date": "Place and date (when there is no reference line)",
  "kt:reference": "Reference line: a table with labels in row 1 and values in row 2",
  "kt:info": "Information block beside the address field, only when given (content.info): one paragraph per line, the date last",
  "kt:subject": "Subject line",
} as const;

/**
 * Page setup and head of a business letter. `senderAlign` is the seeded variation: the sender
 * block right (classic letterhead) or left.
 */
export function letterHead<C>(t: TemplateContext<C>, input: HeadInput, senderAlign: "left" | "right"): Op[] {
  const { tokens, line } = t;
  const DIN = dinOf(input.form);
  const sender = input.sender ?? { name: ph(t.L("Absender", "Sender")), lines: [ph(t.L("Straße Nr.", "Street")), ph(t.L("PLZ Ort", "City"))] };
  const senderLines = [sender.name, ...(sender.lines ?? [])];
  const detail = sender.lines ?? [];
  const caption = tokens.para.Caption;
  const captionLine = caption.size * naturalLineHeight(tokens.fonts.body) * caption.lineHeight;
  const senderHeight = line + (detail.length ? 2 + detail.length * captionLine : 0);
  const recipient = input.recipient && input.recipient.length > 0 ? input.recipient : [ph(t.L("Firma", "Company")), ph(t.L("Name", "Name")), ph(t.L("Straße Nr.", "Street")), ph(t.L("PLZ Ort", "Postal code, city"))];
  const returnStyle = tokens.para.EnvelopeReturn;
  const returnLine = returnStyle.size * 1.2 * returnStyle.lineHeight;
  const date = input.date ?? t.today;

  const ops: Op[] = [
    {
      op: "section.update",
      margins: { left: DIN.marginLeft, right: DIN.marginRight, top: DIN.marginTop, bottom: DIN.marginBottom, header: DIN.headerDistance, footer: DIN.footerDistance },
      differentFirstPage: true,
      headerFirst: "",
      // Fold marks for a DIN long envelope and the punch mark, on the first page only.
      marks: input.form === "A" ? "din-a" : "din-b",
      footerFirst: sender.contact ? { center: sender.contact } : "",
      footer: { right: t.L("Seite {page} von {pages}", "Page {page} of {pages}") },
    },
    {
      // The sender as a set letterhead: the name in the accent color, address and contact small and grey.
      op: "content.add",
      id: "sender",
      blocks: [
        { type: "paragraph", text: [{ text: sender.name, style: "Strong", color: "accent1" }], align: senderAlign, spaceAfter: 0 },
        ...(detail.length ? [{ type: "paragraph", style: "Caption", text: detail.flatMap((l, i) => (i === 0 ? [{ text: l }] : [{ break: "line" }, { text: l }])), align: senderAlign, spaceBefore: 2, spaceAfter: 0 }] : []),
      ],
    },
    {
      op: "paragraph.add",
      id: "return-address",
      style: "envelope return",
      text: [{ text: sender.returnAddress ?? senderLines.join(" · ") }],
      // Puts the line on the top edge of the address field whatever the height of the sender block.
      spaceBefore: Math.max(0, DIN.addressTop - DIN.marginTop - senderHeight),
      spaceAfter: Math.max(0, DIN.returnZone - returnLine),
    },
    {
      op: "paragraph.add",
      id: "recipient",
      text: recipient.flatMap((l, i) => (i === 0 ? [{ text: l }] : [{ break: "line" }, { text: l }])),
     
      // Fills the recipient zone, so what follows starts at the same height for any address.
      spaceAfter: Math.max(0, DIN.recipientZone - recipient.length * line) + DIN.afterAddress,
    },
  ];

  if (input.info && Object.keys(input.info).length > 0) {
    // One framed block at the norm position; the text of the letter flows on underneath.
    const rows = [...Object.entries(input.info), [t.L("Datum", "Date"), date] as [string, string]];
    const frame = { x: DIN.infoLeft, y: DIN.infoTop, width: DIN.infoWidth };
    ops.push({
      op: "content.add",
      id: "info",
      // Inserted before the return address so the frame anchors on the first page, next to the address field.
      before: { id: "kt:return-address" },
      blocks: rows.map(([label, value], i) => ({
        type: "paragraph",
        style: "Caption",
        frame,
        text: [{ text: `${label}\t` }, { text: value, color: "text" }],
        tabs: [{ pos: mm(27) }],
        spaceBefore: 0,
        spaceAfter: i === rows.length - 2 ? 6 : 0,
      })),
    });
  } else if (input.reference && Object.keys(input.reference).length > 0) {
    const entries = [...Object.entries(input.reference), [t.L("Datum", "Date"), date] as [string, string]];
    ops.push({
      op: "table.add",
      id: "reference",
      style: "plain",
      header: false,
      widths: entries.map(() => 1 / entries.length),
      rows: [entries.map(([label]) => [{ text: label, color: "muted" }]), entries.map(([, value]) => [{ text: value }])],
    });
  } else {
    ops.push({ op: "paragraph.add", id: "date", text: [{ text: input.place ? `${input.place}, ${date}` : date }], align: "right", spaceAfter: 0 });
  }
  // DIN: the subject starts at 98.46 mm (form B), right after the address field when there is an
  // information block; two blank lines below the date or reference line otherwise. Two lines after it.
  const withInfo = !!input.info && Object.keys(input.info).length > 0;
  ops.push({ op: "paragraph.add", id: "subject", text: [{ text: input.subject, style: "Strong" }], spaceBefore: withInfo ? 0 : 2 * line, spaceAfter: line, keepNext: true });
  return ops;
}

/** Complimentary close, room for the signature, the typed name. */
export function letterClose<C>(t: TemplateContext<C>, closing: string | undefined, signature: { name: string; role?: string | undefined } | undefined): Op[] {
  const name = signature?.name ?? ph(t.L("Name", "Name"));
  return [
    { op: "paragraph.add", id: "closing", text: closing ?? t.L("Mit freundlichen Grüßen", "Yours sincerely,"), keepNext: true, spaceAfter: t.tokens.layout.signatureGap },
    { op: "paragraph.add", id: "signature", text: [{ text: name }, ...(signature?.role ? [{ break: "line" }, { text: signature.role }] : [])], align: "left" },
  ];
}

export function enclosures<C>(t: TemplateContext<C>, list: string[] | undefined): Op[] {
  if (!list || list.length === 0) return [];
  return [{ op: "paragraph.add", id: "enclosures", text: [{ text: t.L(list.length > 1 ? "Anlagen" : "Anlage", list.length > 1 ? "Enclosures" : "Enclosure"), style: "Strong" }, ...list.flatMap((l) => [{ break: "line" }, { text: l }])], spaceBefore: t.line }];
}

export { lit };

import { z } from "zod";
import { Form, HEAD_IDS, Info, letterClose, letterHead, Recipient, Sender } from "./letterhead.js";
import { Body, blocks, defineTemplate, keepLast, Item, itemTable, ph, type Op } from "./shared.js";

export const proposal = defineTemplate({
  name: "proposal",
  aliases: ["offer"],
  description: "Offer / quotation as a business letter: letter head, reference line with number and validity, opening text, priced items with totals, terms, close.",
  variants: ["sender block right", "sender block left"],
  schema: z.strictObject({
    form: Form,
    info: Info,
    sender: Sender.optional(),
    recipient: Recipient.optional(),
    number: z.string().optional().describe("Offer number"),
    date: z.string().optional(),
    validUntil: z.string().optional().describe("Date until which the offer holds"),
    customerNumber: z.string().optional(),
    subject: z.string().optional().describe('Default "Angebot <number>" / "Quotation <number>"'),
    salutation: z.string().optional(),
    intro: Body.optional().describe("Text before the items"),
    items: z.array(Item).optional(),
    currency: z.string().length(3).optional().describe("ISO code (default EUR for German, USD otherwise)"),
    taxRate: z.number().min(0).max(100).optional().describe("VAT in percent added to the net sum (default 19 for German, 0 otherwise)"),
    terms: z.array(z.string()).optional().describe("Conditions: delivery, payment, scope"),
    outro: Body.optional().describe("Text after the terms"),
    closing: z.string().optional(),
    signature: z.strictObject({ name: z.string(), role: z.string().optional() }).optional(),
  }),
  ids: {
    ...HEAD_IDS,
    "kt:salutation": "Salutation",
    "kt:intro": "Text before the items (group)",
    "kt:items": "Items table: header row, one row per item, total rows at the end",
    "kt:terms": "Conditions as a list (only when given)",
    "kt:outro": "Text after the terms (group)",
    "kt:closing": "Complimentary close",
    "kt:signature": "Typed name (and role)",
  },
  build(t) {
    const c = t.content;
    const number = c.number ?? ph(t.L("Nr.", "No."));
    const reference: Record<string, string> = { [t.L("Angebotsnummer", "Quotation no.")]: number };
    if (c.customerNumber) reference[t.L("Kundennummer", "Customer no.")] = c.customerNumber;
    reference[t.L("Gültig bis", "Valid until")] = c.validUntil ?? ph(t.L("Datum", "date"));
    const items = c.items && c.items.length > 0 ? c.items : [{ description: ph(t.L("Leistung", "Item")), quantity: 1, unitPrice: 0 }];
    const table = itemTable(t, "items", items, c.currency ?? (t.de ? "EUR" : "USD"), c.taxRate ?? (t.de ? 19 : 0));
    const ops: Op[] = [
      ...letterHead(t, { form: c.form, info: c.info, sender: c.sender, recipient: c.recipient, date: c.date, reference, subject: c.subject ?? `${t.L("Angebot", "Quotation")} ${number}` }, t.variant === 0 ? "right" : "left"),
      { op: "paragraph.add", id: "salutation", text: c.salutation ?? t.L("Sehr geehrte Damen und Herren,", "Dear Sir or Madam,") },
      { op: "content.add", id: "intro", blocks: blocks(c.intro, t.L("Einleitung: Bezug auf die Anfrage und was angeboten wird", "Opening: what was asked for and what is offered")) },
      ...table.ops,
    ];
    if (c.terms && c.terms.length > 0) {
      ops.push({ op: "paragraph.add", text: [{ text: t.L("Konditionen", "Terms"), style: "Strong" }], keepNext: true, spaceAfter: 2 });
      ops.push({ op: "list.add", id: "terms", items: c.terms });
    }
    ops.push({ op: "content.add", id: "outro", blocks: keepLast(blocks(c.outro, t.L("Schluss: nächster Schritt und Ansprechperson", "Closing: next step and contact person"))) });
    ops.push(...letterClose(t, c.closing, c.signature));
    return ops;
  },
});

import { z } from "zod";
import { Form, HEAD_IDS, Info, letterHead, Recipient, Sender } from "./letterhead.js";
import { Body, blocks, defineTemplate, Item, itemTable, ph, type Op } from "./shared.js";

export const invoice = defineTemplate({
  name: "invoice",
  description: "Invoice: letter head, reference line with invoice number and dates, priced items with net, VAT and total, payment terms. Company details go into the footer of the first page (sender.contact).",
  variants: ["sender block right", "sender block left"],
  schema: z.strictObject({
    form: Form,
    info: Info,
    sender: Sender.optional(),
    recipient: Recipient.optional(),
    number: z.string().optional().describe("Invoice number"),
    date: z.string().optional().describe("Invoice date (default: today)"),
    serviceDate: z.string().optional().describe("Date or period of the delivery or service"),
    customerNumber: z.string().optional(),
    subject: z.string().optional().describe('Default "Rechnung <number>" / "Invoice <number>"'),
    intro: Body.optional().describe("Text before the items"),
    items: z.array(Item).optional(),
    currency: z.string().length(3).optional().describe("ISO code (default EUR for German, USD otherwise)"),
    taxRate: z.number().min(0).max(100).optional().describe("VAT in percent added to the net sum (default 19 for German, 0 otherwise)"),
    payment: Body.optional().describe("Payment terms and bank details"),
  }),
  ids: {
    ...HEAD_IDS,
    "kt:intro": "Text before the items (group)",
    "kt:items": "Items table: header row, one row per item, total rows at the end",
    "kt:payment": "Payment terms (group)",
  },
  build(t) {
    const c = t.content;
    const number = c.number ?? ph(t.L("Nr.", "No."));
    const reference: Record<string, string> = { [t.L("Rechnungsnummer", "Invoice no.")]: number };
    if (c.customerNumber) reference[t.L("Kundennummer", "Customer no.")] = c.customerNumber;
    reference[t.L("Leistungsdatum", "Date of service")] = c.serviceDate ?? ph(t.L("Datum", "date"));
    const items = c.items && c.items.length > 0 ? c.items : [{ description: ph(t.L("Leistung", "Item")), quantity: 1, unitPrice: 0 }];
    const table = itemTable(t, "items", items, c.currency ?? (t.de ? "EUR" : "USD"), c.taxRate ?? (t.de ? 19 : 0));
    const ops: Op[] = [
      ...letterHead(t, { form: c.form, info: c.info, sender: c.sender, recipient: c.recipient, date: c.date, reference, subject: c.subject ?? `${t.L("Rechnung", "Invoice")} ${number}` }, t.variant === 0 ? "right" : "left"),
      { op: "content.add", id: "intro", blocks: blocks(c.intro, t.L("Was berechnet wird", "What is invoiced")) },
      ...table.ops,
      { op: "content.add", id: "payment", blocks: blocks(c.payment, t.L("Zahlungsziel und Bankverbindung", "Payment terms and bank details")) },
    ];
    return ops;
  },
});

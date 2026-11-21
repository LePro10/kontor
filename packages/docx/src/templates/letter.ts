import { z } from "zod";
import { enclosures, Form, HEAD_IDS, Info, letterClose, letterHead, Recipient, Sender } from "./letterhead.js";
import { Body, blocks, defineTemplate, keepLast, ph, type Op } from "./shared.js";

export const letter = defineTemplate({
  name: "letter",
  description: "Business letter after DIN 5008 (form B): the recipient sits in the window of a DIN long envelope, then date or reference line, subject, salutation, text, close and signature.",
  variants: ["sender block right", "sender block left"],
  schema: z.strictObject({
    form: Form,
    info: Info,
    sender: Sender.optional(),
    recipient: Recipient.optional(),
    place: z.string().optional().describe("Place in front of the date"),
    date: z.string().optional().describe("Date as it should be printed (default: today)"),
    reference: z.record(z.string(), z.string()).optional().describe('Reference line, e.g. { "Ihr Zeichen": "AB-12", "Unser Zeichen": "KT-7" }; the date is added as last column'),
    subject: z.string().optional(),
    salutation: z.string().optional(),
    body: Body.optional(),
    closing: z.string().optional(),
    signature: z.strictObject({ name: z.string(), role: z.string().optional() }).optional(),
    enclosures: z.array(z.string()).optional(),
  }),
  ids: {
    ...HEAD_IDS,
    "kt:salutation": "Salutation",
    "kt:body": "Text of the letter (group; append with endOf)",
    "kt:closing": "Complimentary close",
    "kt:signature": "Typed name (and role) under the signature",
    "kt:enclosures": "Enclosures (only when given)",
  },
  build(t) {
    const c = t.content;
    const ops: Op[] = [
      ...letterHead(t, { form: c.form, info: c.info, sender: c.sender, recipient: c.recipient, place: c.place, date: c.date, reference: c.reference, subject: c.subject ?? ph(t.L("Betreff", "Subject")) }, t.variant === 0 ? "right" : "left"),
      { op: "paragraph.add", id: "salutation", text: c.salutation ?? t.L("Sehr geehrte Damen und Herren,", "Dear Sir or Madam,") },
      { op: "content.add", id: "body", blocks: keepLast(blocks(c.body, t.L("Text des Briefs", "Text of the letter"))) },
      ...letterClose(t, c.closing, c.signature),
      ...enclosures(t, c.enclosures),
    ];
    return ops;
  },
});

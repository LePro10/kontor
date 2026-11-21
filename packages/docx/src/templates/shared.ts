/**
 * Building blocks for the document templates. A template is a recipe: a function that turns
 * content into a list of ordinary operations. It never touches XML itself, so everything a
 * template produces can also be produced (and later changed) by an agent with the same operations.
 *
 * Visual measures come from the document tokens (tokens.ts); the only numbers that live here and
 * in letterhead.ts are norms (DIN 5008 geometry) and derived values (multiples of the text line).
 */
import { naturalLineHeight } from "@kontor/core";
import { z } from "zod";
import type { DocTokens } from "../tokens.js";

/** One operation object as `execute()` takes it. */
export type Op = { op: string } & Record<string, unknown>;

/** Body content: plain strings become paragraphs; objects are content blocks as in content.add. */
export const Body = z
  .array(z.union([z.string(), z.looseObject({ type: z.string() })]))
  .describe('Paragraphs as strings (inline markup allowed), or content blocks: { type: "heading" | "paragraph" | "list" | "table" | "image", … } as in content.add');
export type BodyInput = z.infer<typeof Body>;

export interface TemplateContext<C> {
  content: C;
  lang: string;
  /** German labels and conventions. */
  de: boolean;
  /** Index into the template's variants (seeded, or forced by the caller). */
  variant: number;
  tokens: DocTokens;
  /** Width of the text column in points when the template starts. */
  textWidth: number;
  /** Size of the sheet in points. */
  page: { w: number; h: number };
  /** Distance from one body text line to the next, in points. */
  line: number;
  /** Today's date in the long form of the document language. */
  today: string;
  /** Pick the label for the document language. */
  L(de: string, en: string): string;
}

export interface TemplateDef<S extends z.ZodType = z.ZodType> {
  name: string;
  aliases?: readonly string[];
  description: string;
  /** What the seeded variants differ in; index = variant number. */
  variants: readonly string[];
  schema: S;
  /** Stable ids the template leaves behind, with what they hold. */
  ids: Record<string, string>;
  build(t: TemplateContext<z.output<S>>): Op[];
}

export const defineTemplate = <S extends z.ZodType>(def: TemplateDef<S>): TemplateDef<S> => def;

export function lineHeightPt(tokens: DocTokens): number {
  return tokens.body.size * naturalLineHeight(tokens.fonts.body) * tokens.body.lineHeight;
}

/** A visible placeholder for content that was not given; the lint rule "placeholder" finds leftovers. */
export const ph = (text: string): string => `[${text}]`;

export function blocks(body: BodyInput | undefined, placeholder: string): Record<string, unknown>[] {
  const list = body && body.length > 0 ? body : [ph(placeholder)];
  return list.map((b) => (typeof b === "string" ? { type: "paragraph", text: b } : b));
}

/** The last paragraph stays on the page of what follows (the complimentary close of a letter). */
export function keepLast(list: Record<string, unknown>[]): Record<string, unknown>[] {
  const last = list.at(-1);
  if (last && last.type === "paragraph" && last.keepNext === undefined) list[list.length - 1] = { ...last, keepNext: true };
  return list;
}

/** Body content as one tagged group, so it can be extended (endOf) and addressed ("kt:body/p2"). */
export function bodyGroup(id: string, body: BodyInput | undefined, placeholder: string, pos: Record<string, unknown> = {}): Op {
  return { op: "content.add", id, blocks: blocks(body, placeholder), ...pos };
}

/** Text that must be taken literally (names, numbers), protected from the inline markup. */
export const lit = (text: string): string => text.replace(/([*\[\]\\`{}])/g, "\\$1");

/**
 * A "label: value" block (memo head, meeting data). As a rule-less table the values align and
 * wrap cleanly; as tabbed lines it stays ordinary text.
 */
export function metaBlock<C>(t: TemplateContext<C>, id: string, rows: readonly (readonly [string, string])[], asTable: boolean): Op {
  const label = t.tokens.layout.labelColumn;
  if (asTable) {
    return { op: "table.add", id, style: "plain", header: false, widths: [label, t.textWidth - label], rows: rows.map(([l, v]) => [[{ text: l, color: "muted" }], v]) };
  }
  return {
    op: "content.add",
    id,
    blocks: rows.map(([l, v], i) => ({ type: "paragraph", text: [{ text: `${l}\t`, color: "muted" }, ...(v ? [v] : [])], indent: label, hanging: label, ...(i < rows.length - 1 ? { spaceAfter: 0 } : {}) })),
  };
}

export function formatDate(lang: string, date: Date): string {
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: "long" }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export interface Money {
  amount(value: number): string;
  quantity(value: number, unit?: string): string;
  percent(value: number): string;
}

export function money(lang: string, currency: string): Money {
  const cur = new Intl.NumberFormat(lang, { style: "currency", currency });
  const num = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  return {
    amount: (v) => cur.format(v),
    quantity: (v, unit) => (unit ? `${num.format(v)} ${unit}` : num.format(v)),
    percent: (v) => `${num.format(v)} %`,
  };
}

export const Item = z.strictObject({
  description: z.string().min(1),
  details: z.string().optional().describe("Second line under the description"),
  quantity: z.number().default(1),
  unit: z.string().optional().describe('e.g. "h", "Std.", "Stk."'),
  unitPrice: z.number().describe("Net price per unit"),
});

export interface Totals {
  net: number;
  tax: number;
  gross: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function totals(items: readonly z.output<typeof Item>[], taxRate: number): Totals {
  const net = round2(items.reduce((sum, i) => sum + round2(i.quantity * i.unitPrice), 0));
  const tax = round2((net * taxRate) / 100);
  return { net, tax, gross: round2(net + tax) };
}

/** The priced items as a table with the totals as its last rows, plus the merges for the total labels. */
export function itemTable<C>(t: TemplateContext<C>, id: string, items: readonly z.output<typeof Item>[], currency: string, taxRate: number): { ops: Op[]; totals: Totals } {
  const m = money(t.lang, currency);
  const sum = totals(items, taxRate);
  const rows: unknown[][] = [[t.L("Pos.", "No."), t.L("Beschreibung", "Description"), t.L("Menge", "Quantity"), t.L("Einzelpreis", "Unit price"), t.L("Betrag", "Amount")]];
  items.forEach((item, i) => {
    const description = item.details ? [{ text: item.description }, { break: "line" }, { text: item.details, color: "muted" }] : [{ text: item.description }];
    rows.push([String(i + 1), description, m.quantity(item.quantity, item.unit), m.amount(item.unitPrice), m.amount(round2(item.quantity * item.unitPrice))]);
  });
  const first = rows.length + 1;
  const total = (label: string, value: number, bold = false) => rows.push([{ text: [{ text: label }], align: "right", bold }, "", "", "", { text: [{ text: m.amount(value) }], bold }]);
  if (taxRate > 0) {
    total(t.L("Nettobetrag", "Subtotal"), sum.net);
    total(`${t.L("Umsatzsteuer", "VAT")} ${m.percent(taxRate)}`, sum.tax);
  }
  total(t.L("Gesamtbetrag", "Total"), sum.gross, true);
  const ops: Op[] = [{ op: "table.add", id, rows, header: true, total: true, widths: [0.08, 0.44, 0.15, 0.165, 0.165], align: ["left", "left", "right", "right", "right"] }];
  for (let r = first; r <= rows.length; r++) ops.push({ op: "table.mergeCells", id, row: r, col: 1, colSpan: 4 });
  return { ops, totals: sum };
}

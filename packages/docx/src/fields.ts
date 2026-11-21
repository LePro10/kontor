/**
 * Fields: PAGE, NUMPAGES, DATE, SEQ, REF … as real Word fields with a cached result, so the
 * document reads correctly in viewers that never recalculate (Word for the web, previews) and
 * updates itself in Word.
 */
import { h, type XmlDocument, type XmlElement, type XmlNode } from "@kontor/opc";

export type FieldType = "page" | "pages" | "sectionPages" | "date" | "title" | "author" | "filename";

/** Word date picture per language for a written-out date. */
export function defaultDatePicture(lang: string): string {
  const l = lang.toLowerCase();
  if (l.startsWith("de")) return "d. MMMM yyyy";
  if (l === "en-us" || l === "en-ca") return "MMMM d, yyyy";
  if (l.startsWith("es")) return "d 'de' MMMM 'de' yyyy";
  return "d MMMM yyyy";
}

/** Format a date with a Word date picture (d, dd, M, MM, MMM, MMMM, yy, yyyy and 'literal' text). */
export function formatDatePicture(date: Date, picture: string, lang: string): string {
  const month = (style: "long" | "short") => {
    try {
      return new Intl.DateTimeFormat(lang, { month: style, timeZone: "UTC" }).format(date);
    } catch {
      return new Intl.DateTimeFormat("en-US", { month: style, timeZone: "UTC" }).format(date);
    }
  };
  const d = date.getUTCDate();
  const m = date.getUTCMonth() + 1;
  const y = date.getUTCFullYear();
  return picture.replace(/'([^']*)'|d{1,2}|M{1,4}|y{2,4}/g, (token, literal: string | undefined) => {
    if (literal !== undefined) return literal;
    switch (token) {
      case "d": return String(d);
      case "dd": return String(d).padStart(2, "0");
      case "M": return String(m);
      case "MM": return String(m).padStart(2, "0");
      case "MMM": return month("short");
      case "MMMM": return month("long");
      case "yy": return String(y).slice(-2);
      default: return String(y);
    }
  });
}

export interface FieldContext {
  lang: string;
  title: string;
  author: string;
  /** Date used for the cached result of DATE fields. */
  now: Date;
}

/** Field code and cached result for one of the simple field types. */
export function fieldCode(type: FieldType, ctx: FieldContext, format?: string): { instr: string; cached: string } {
  switch (type) {
    case "page": return { instr: format ? `PAGE \\* ${format}` : "PAGE", cached: "1" };
    case "pages": return { instr: "NUMPAGES", cached: "1" };
    case "sectionPages": return { instr: "SECTIONPAGES", cached: "1" };
    case "title": return { instr: "TITLE", cached: ctx.title };
    case "author": return { instr: "AUTHOR", cached: ctx.author };
    case "filename": return { instr: "FILENAME", cached: "" };
    case "date": {
      const picture = format ?? defaultDatePicture(ctx.lang);
      return { instr: `DATE \\@ "${picture}"`, cached: formatDatePicture(ctx.now, picture, ctx.lang) };
    }
  }
}

const preserve = (text: string) => (/^\s|\s$|\s{2}/.test(text) ? { "xml:space": "preserve" } : null);

/** <w:fldSimple> with its cached result run. `rPr` is cloned into the result run. */
export function simpleField(xml: XmlDocument, instr: string, cached: string, rPr?: XmlElement | null): XmlElement {
  return h(xml, "w:fldSimple", { "w:instr": ` ${instr} ` }, h(xml, "w:r", null, rPr ? rPr.cloneNode(true) : null, h(xml, "w:t", preserve(cached), cached)));
}

/**
 * A complex field as a run sequence: begin, instruction, separate, result, end. Needed where the
 * result spans several paragraphs (TOC) or nests other fields; `dirty` asks Word to recalculate on open.
 */
export function complexFieldStart(xml: XmlDocument, instr: string, dirty = false): XmlElement[] {
  return [
    h(xml, "w:r", null, h(xml, "w:fldChar", { "w:fldCharType": "begin", "w:dirty": dirty ? "true" : undefined })),
    h(xml, "w:r", null, h(xml, "w:instrText", { "xml:space": "preserve" }, ` ${instr} `)),
    h(xml, "w:r", null, h(xml, "w:fldChar", { "w:fldCharType": "separate" })),
  ];
}

export function complexFieldEnd(xml: XmlDocument): XmlElement {
  return h(xml, "w:r", null, h(xml, "w:fldChar", { "w:fldCharType": "end" }));
}

export function complexField(xml: XmlDocument, instr: string, result: XmlNode[], dirty = false): XmlNode[] {
  return [...complexFieldStart(xml, instr, dirty), ...result, complexFieldEnd(xml)];
}

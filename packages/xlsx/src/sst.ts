/** Shared string table: lazy index, append-only (existing entries keep their positions). */
import { NS, textOf, type OpcPackage, type XmlElement } from "@kontor/opc";
import { kid, kids, mk } from "./sml.js";

/** Excel escapes characters XML 1.0 cannot carry as _xHHHH_ (and a literal "_x" prefix as _x005F_). */
export function encodeSpreadsheetText(text: string): string {
  return text.replace(/_x(?=[0-9A-Fa-f]{4}_)/g, "_x005F_x").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`);
}

export function decodeSpreadsheetText(text: string): string {
  return text.includes("_x") ? text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) : text;
}

/** Plain text of an <si> or <is> element (runs concatenated, phonetic hints skipped). */
export function richText(el: XmlElement): string {
  const t = kid(el, "t");
  if (t) return decodeSpreadsheetText(textOf(t));
  return kids(el, "r")
    .map((r) => {
      const rt = kid(r, "t");
      return rt ? decodeSpreadsheetText(textOf(rt)) : "";
    })
    .join("");
}

export class SharedStrings {
  private items: XmlElement[] | null = null;
  private lookup: Map<string, number> | null = null;

  constructor(
    private readonly pkg: OpcPackage,
    private readonly locate: (create: boolean) => string | null,
  ) {}

  invalidate(): void {
    this.items = null;
    this.lookup = null;
  }

  private load(): XmlElement[] {
    if (this.items) return this.items;
    const part = this.locate(false);
    this.items = part ? kids(this.pkg.getXml(part).documentElement!, "si") : [];
    return this.items;
  }

  get(index: number): string {
    const si = this.load()[index];
    return si ? richText(si) : "";
  }

  get size(): number {
    return this.load().length;
  }

  /** Index of `text`, appending a new entry if needed. */
  add(text: string): number {
    const items = this.load();
    if (!this.lookup) {
      this.lookup = new Map();
      items.forEach((si, i) => {
        // Only plain entries are reused; rich text keeps its formatting for the cells that use it.
        if (kid(si, "t") && !kid(si, "r")) {
          const s = richText(si);
          if (!this.lookup!.has(s)) this.lookup!.set(s, i);
        }
      });
    }
    const hit = this.lookup.get(text);
    if (hit !== undefined) return hit;
    const part = this.locate(true)!;
    const doc = this.pkg.editXml(part);
    const t = mk(doc, "t", null, encodeSpreadsheetText(text));
    if (/^\s|\s$|\n/.test(text)) t.setAttributeNS(NS.xml, "xml:space", "preserve");
    const si = mk(doc, "si", null, t);
    doc.documentElement!.appendChild(si);
    items.push(si);
    const index = items.length - 1;
    this.lookup.set(text, index);
    return index;
  }

  /** Refresh count/uniqueCount after edits (`count` = number of cells using the table). */
  updateCounts(uses: number): void {
    const part = this.locate(false);
    if (!part || !this.pkg.isDirty(part)) return;
    const root = this.pkg.getXml(part).documentElement!;
    root.setAttribute("count", String(uses));
    root.setAttribute("uniqueCount", String(kids(root, "si").length));
  }
}

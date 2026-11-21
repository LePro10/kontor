/** Footnotes and endnotes: the notes parts, note references and cleanup of notes that lost their reference. */
import { attr, child, children, descendants, h, insertInOrder, type XmlDocument, type XmlElement } from "@kontor/opc";
import { visibleText } from "./blocks.js";
import type { Document } from "./document.js";
import { ORDER } from "./order.js";
import { ensureStyle } from "./styles.js";
import { applyParaProps, buildRuns, makeRun, parseInline, type RunSpec } from "./text.js";

export type NoteKind = "footnote" | "endnote";

const PART = { footnote: "footnotes", endnote: "endnotes" } as const;
const TEXT_STYLE = { footnote: "FootnoteText", endnote: "EndnoteText" } as const;
const REF_STYLE = { footnote: "FootnoteReference", endnote: "EndnoteReference" } as const;

/** The notes part, created with its separators (and registered in settings.xml) on first use. */
function notesPart(doc: Document, kind: NoteKind): string {
  const existing = doc.related(PART[kind]);
  if (existing) return existing;
  const part = doc.related(PART[kind], true)!;
  const settings = doc.settings(true)!;
  const name = `w:${kind}Pr`;
  if (!child(settings, name)) {
    const xml = settings.ownerDocument!;
    insertInOrder(settings, h(xml, name, null, h(xml, `w:${kind}`, { "w:id": -1 }), h(xml, `w:${kind}`, { "w:id": 0 })), ORDER.settings);
  }
  return part;
}

/** Add a note and return its id. The text supports inline markup (but no nested notes). */
export function addNote(doc: Document, kind: NoteKind, text: string | readonly RunSpec[]): number {
  const part = notesPart(doc, kind);
  const xml = doc.package.editXml(part);
  const root = xml.documentElement!;
  let id = 0;
  for (const n of children(root, `w:${kind}`)) id = Math.max(id, Number(attr(n, "w:id")) || 0);
  id++;
  const env = { doc, part, xml, noNotes: true };
  const p = h(xml, "w:p");
  applyParaProps(doc, p, { style: TEXT_STYLE[kind] });
  p.appendChild(makeRun(xml, h(xml, "w:rPr", null, h(xml, "w:rStyle", { "w:val": ensureStyle(doc, REF_STYLE[kind], "character")! })), [h(xml, `w:${kind}Ref`)]));
  p.appendChild(makeRun(xml, null, [h(xml, "w:t", { "xml:space": "preserve" }, " ")]));
  for (const n of buildRuns(env, typeof text === "string" ? parseInline(text) : text)) p.appendChild(n);
  root.appendChild(h(xml, `w:${kind}`, { "w:id": id }, p));
  return id;
}

/** The run that marks a note in the body text. */
export function noteReferenceRun(doc: Document, xml: XmlDocument, kind: NoteKind, id: number): XmlElement {
  return makeRun(xml, h(xml, "w:rPr", null, h(xml, "w:rStyle", { "w:val": ensureStyle(doc, REF_STYLE[kind], "character")! })), [h(xml, `w:${kind}Reference`, { "w:id": id })]);
}

export interface NoteInfo {
  id: number;
  text: string;
}

export function listNotes(doc: Document, kind: NoteKind): NoteInfo[] {
  const part = doc.related(PART[kind]);
  if (!part) return [];
  const out: NoteInfo[] = [];
  for (const n of children(doc.package.getXml(part).documentElement!, `w:${kind}`)) {
    if (attr(n, "w:type")) continue; // separators
    out.push({ id: Number(attr(n, "w:id")), text: children(n, "w:p").map((p) => visibleText(p)).join("\n").trim() });
  }
  return out;
}

/** Ids of the notes referenced from the body, in reading order. */
export function referencedNotes(doc: Document, kind: NoteKind): number[] {
  return descendants(doc.root(), `w:${kind}Reference`).map((r) => Number(attr(r, "w:id")));
}

/** Drop notes whose reference no longer exists (after text was replaced or a block removed). */
export function pruneNotes(doc: Document): void {
  for (const kind of ["footnote", "endnote"] as const) {
    const part = doc.related(PART[kind]);
    if (!part) continue;
    const used = new Set(referencedNotes(doc, kind));
    const root = doc.package.getXml(part).documentElement!;
    const orphans = children(root, `w:${kind}`).filter((n) => !attr(n, "w:type") && !used.has(Number(attr(n, "w:id"))));
    if (orphans.length === 0) continue;
    const edit = doc.package.editXml(part).documentElement!;
    for (const n of orphans) edit.removeChild(n);
  }
}

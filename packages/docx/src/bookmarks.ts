/** Bookmarks and cross-references (REF / PAGEREF fields that point at them). */
import { KontorError } from "@kontor/core";
import { attr, children, descendants, h, is, type XmlDocument, type XmlElement } from "@kontor/opc";
import type { Document } from "./document.js";
import { simpleField } from "./fields.js";
import { WNS } from "./ns.js";
import { locateText } from "./ranges.js";

const NAME_RE = /^[\p{L}_][\p{L}\p{N}_]{0,39}$/u;

export function checkBookmarkName(name: string): void {
  if (!NAME_RE.test(name)) {
    throw new KontorError("invalid_bookmark", `invalid bookmark name "${name}"`, "Word allows letters, digits and underscores, starting with a letter, at most 40 characters.");
  }
}

/** Put a bookmark around a text range of a paragraph (or around all of its content). */
export function addBookmark(doc: Document, p: XmlElement, name: string, text?: string, occurrence = 1): void {
  if (doc.bookmarkNames().has(name)) throw new KontorError("duplicate_bookmark", `a bookmark named "${name}" already exists`);
  const xml = p.ownerDocument!;
  const id = doc.nextAnnotationId();
  const start = h(xml, "w:bookmarkStart", { "w:id": id, "w:name": name });
  const end = h(xml, "w:bookmarkEnd", { "w:id": id });
  const content = children(p).filter((c) => !is(c, "w:pPr"));
  if (text === undefined || content.length === 0) {
    // Whole paragraph: markers around all content, which also works for an empty paragraph.
    p.insertBefore(start, content[0] ?? null);
    p.appendChild(end);
    return;
  }
  const range = locateText(p, text, occurrence);
  const first = range.runs[0]!;
  const last = range.runs.at(-1)!;
  first.parentNode!.insertBefore(start, first);
  last.parentNode!.insertBefore(end, last.nextSibling);
}

/** A hidden bookmark around a paragraph's content for cross-references (reused when one exists). */
export function ensureHiddenBookmark(doc: Document, p: XmlElement, prefix: "_Ref" | "_Toc"): string {
  for (const b of children(p, "w:bookmarkStart")) {
    const name = attr(b, "w:name") ?? "";
    if (name.startsWith(prefix)) return name;
  }
  let max = 0;
  for (const name of doc.bookmarkNames()) {
    const m = new RegExp(`^${prefix}(\\d+)$`).exec(name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  const key = `next${prefix}`;
  const next = Math.max(max, (doc.cache.get(key) as number | undefined) ?? 0) + 1;
  doc.cache.set(key, next);
  const name = `${prefix}${String(next).padStart(9, "0")}`;
  const xml = p.ownerDocument!;
  const id = doc.nextAnnotationId();
  const content = children(p).filter((c) => !is(c, "w:pPr"));
  p.insertBefore(h(xml, "w:bookmarkStart", { "w:id": id, "w:name": name }), content[0] ?? null);
  p.appendChild(h(xml, "w:bookmarkEnd", { "w:id": id }));
  return name;
}

/** Text between the markers of a bookmark ("" when the bookmark does not exist). */
export function bookmarkText(doc: Document, name: string): string | null {
  let id: string | null = null;
  let text = "";
  for (const el of descendants(doc.root())) {
    if (el.namespaceURI !== WNS.w) continue;
    if (el.localName === "bookmarkStart" && attr(el, "w:name") === name) id = attr(el, "w:id");
    else if (id !== null && el.localName === "bookmarkEnd" && attr(el, "w:id") === id) return text;
    else if (id !== null && el.localName === "t") text += el.textContent ?? "";
  }
  return id === null ? null : text;
}

/** A REF or PAGEREF field that points at a bookmark; clicking it jumps there. */
export function crossRefField(doc: Document, xml: XmlDocument, bookmark: string, show: "text" | "page"): XmlElement {
  const target = bookmarkText(doc, bookmark);
  if (target === null) {
    throw new KontorError("bookmark_not_found", `no bookmark named "${bookmark}"; existing: ${[...doc.bookmarkNames()].filter((n) => !n.startsWith("_")).join(", ") || "(none)"}`, "Create it with bookmark.add, or reference a block with `to: { heading: … }`.");
  }
  if (show === "page") {
    const field = simpleField(xml, `PAGEREF ${bookmark} \\h`, "1");
    // The page is only known after layout: ask Word to recalculate when it opens the file.
    field.setAttributeNS(WNS.w, "w:dirty", "true");
    return field;
  }
  return simpleField(xml, `REF ${bookmark} \\h`, target);
}

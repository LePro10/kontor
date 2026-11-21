/** Comments: the comments part, range anchors in the body and cleanup when an anchor disappears. */
import { KontorError } from "@kontor/core";
import { attr, children, descendants, h, type XmlElement } from "@kontor/opc";
import { visibleText } from "./blocks.js";
import type { Document } from "./document.js";
import { WNS } from "./ns.js";
import { locateText } from "./ranges.js";
import { ensureStyle } from "./styles.js";
import { applyParaProps, buildRuns, makeRun, parseInline } from "./text.js";

export interface CommentArgs {
  comment: string;
  /** Text in the paragraph the comment is attached to; default: the whole paragraph. */
  text?: string | undefined;
  occurrence?: number | undefined;
  author?: string | undefined;
  initials?: string | undefined;
  date?: string | undefined;
}

export const isoNow = (): string => new Date().toISOString().replace(/\.\d+Z$/, "Z");

const initialsOf = (author: string): string =>
  author.split(/\s+/).filter(Boolean).map((w) => w[0]!.toUpperCase()).join("").slice(0, 3) || "K";

/** Attach a comment to a text range of a paragraph. Returns the comment id. */
export function addComment(doc: Document, p: XmlElement, a: CommentArgs): number {
  const range = locateText(p, a.text, a.occurrence ?? 1);
  const part = doc.related("comments", true)!;
  const xml = doc.package.editXml(part);
  const root = xml.documentElement!;
  let id = -1;
  for (const c of children(root, "w:comment")) id = Math.max(id, Number(attr(c, "w:id")) || 0);
  id++;
  const author = a.author ?? "Kontor";
  const refStyle = ensureStyle(doc, "CommentReference", "character")!;
  const para = h(xml, "w:p");
  applyParaProps(doc, para, { style: "CommentText" });
  para.appendChild(makeRun(xml, h(xml, "w:rPr", null, h(xml, "w:rStyle", { "w:val": refStyle })), [h(xml, "w:annotationRef")]));
  for (const n of buildRuns({ doc, part, xml, noNotes: true }, parseInline(a.comment))) para.appendChild(n);
  root.appendChild(h(xml, "w:comment", { "w:id": id, "w:author": author, "w:date": a.date ?? isoNow(), "w:initials": a.initials ?? initialsOf(author) }, para));

  const body = p.ownerDocument!;
  const first = range.runs[0]!;
  const last = range.runs.at(-1)!;
  first.parentNode!.insertBefore(h(body, "w:commentRangeStart", { "w:id": id }), first);
  const end = h(body, "w:commentRangeEnd", { "w:id": id });
  last.parentNode!.insertBefore(end, last.nextSibling);
  const ref = makeRun(body, h(body, "w:rPr", null, h(body, "w:rStyle", { "w:val": refStyle })), [h(body, "w:commentReference", { "w:id": id })]);
  end.parentNode!.insertBefore(ref, end.nextSibling);
  return id;
}

export interface CommentInfo {
  id: number;
  author: string;
  date: string;
  text: string;
  /** The commented text in the body ("" when the anchor is gone). */
  anchor: string;
}

/** Text between each comment's range markers, collected in one pass over the body. */
function anchorTexts(doc: Document): Map<number, string> {
  const out = new Map<number, string>();
  const open = new Set<number>();
  for (const el of descendants(doc.root())) {
    if (el.namespaceURI !== WNS.w) continue;
    const name = el.localName;
    if (name === "commentRangeStart") {
      const id = Number(attr(el, "w:id"));
      open.add(id);
      out.set(id, "");
    } else if (name === "commentRangeEnd") open.delete(Number(attr(el, "w:id")));
    else if (open.size && (name === "t" || name === "tab")) for (const id of open) out.set(id, out.get(id)! + (name === "t" ? (el.textContent ?? "") : "\t"));
  }
  return out;
}

export function listComments(doc: Document): CommentInfo[] {
  const part = doc.related("comments");
  if (!part) return [];
  const anchors = anchorTexts(doc);
  return children(doc.package.getXml(part).documentElement!, "w:comment").map((c) => {
    const id = Number(attr(c, "w:id"));
    return { id, author: attr(c, "w:author") ?? "", date: attr(c, "w:date") ?? "", text: children(c, "w:p").map((p) => visibleText(p)).join("\n").trim(), anchor: anchors.get(id) ?? "" };
  });
}

/** Remove comments by id (or all) together with their anchors. Returns the number removed. */
export function removeComments(doc: Document, ids: number[] | "all"): number {
  const part = doc.related("comments");
  if (!part) {
    if (ids === "all") return 0;
    throw new KontorError("comment_not_found", "the document has no comments");
  }
  const root = doc.package.editXml(part).documentElement!;
  const existing = children(root, "w:comment");
  const wanted = ids === "all" ? new Set(existing.map((c) => Number(attr(c, "w:id")))) : new Set(ids);
  if (ids !== "all") {
    const known = new Set(existing.map((c) => Number(attr(c, "w:id"))));
    const missing = ids.filter((i) => !known.has(i));
    if (missing.length) throw new KontorError("comment_not_found", `no comment with id ${missing.join(", ")}; existing ids: ${[...known].join(", ") || "(none)"}`);
  }
  for (const c of existing) if (wanted.has(Number(attr(c, "w:id")))) root.removeChild(c);
  const body = doc.root(true);
  for (const name of ["w:commentRangeStart", "w:commentRangeEnd", "w:commentReference"]) {
    for (const el of descendants(body, name)) {
      if (!wanted.has(Number(attr(el, "w:id")))) continue;
      // The reference sits in its own run; drop the run with it.
      const holder = name === "w:commentReference" && children(el.parentNode as XmlElement).every((c) => c === el || c.localName === "rPr") ? (el.parentNode as XmlElement) : el;
      holder.parentNode!.removeChild(holder);
    }
  }
  return wanted.size;
}

/** Drop comments whose reference no longer exists in the body (after a block was removed). */
export function pruneComments(doc: Document): void {
  const part = doc.related("comments");
  if (!part) return;
  const used = new Set(descendants(doc.root(), "w:commentReference").map((r) => Number(attr(r, "w:id"))));
  const orphans = children(doc.package.getXml(part).documentElement!, "w:comment").map((c) => Number(attr(c, "w:id"))).filter((id) => !used.has(id));
  if (orphans.length) removeComments(doc, orphans);
}

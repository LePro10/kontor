/**
 * Tracked changes: an agent proposes edits (w:ins / w:del with author and date) instead of
 * overwriting, and a person accepts or rejects them in Word. Accept and reject are implemented
 * here as well so an agent can settle changes after feedback.
 */
import { KontorError } from "@kontor/core";
import { attr, child, children, descendants, h, insertInOrder, is, type XmlElement, type XmlNode } from "@kontor/opc";
import { visibleText } from "./blocks.js";
import { isoNow } from "./comments.js";
import type { Document } from "./document.js";
import { WNS } from "./ns.js";
import { ORDER } from "./order.js";
import { locateText, runText } from "./ranges.js";
import { buildRuns, commonRunProps, ensurePPr, textRuns, type RunSpec, type TextEnv } from "./text.js";

export interface RevisionMeta {
  author?: string | undefined;
  date?: string | undefined;
}

function stamp(doc: Document, meta: RevisionMeta): Record<string, string | number> {
  return { "w:id": doc.nextAnnotationId(), "w:author": meta.author ?? "Kontor", "w:date": meta.date ?? isoNow() };
}

/** Mark the given runs as deleted: wrap each in w:del and turn its text into w:delText. */
export function markDeleted(doc: Document, runs: XmlElement[], meta: RevisionMeta): number[] {
  const ids: number[] = [];
  let open: { del: XmlElement; last: XmlElement } | null = null;
  for (const run of runs) {
    const xml = run.ownerDocument!;
    for (const t of children(run, "w:t")) {
      const d = h(xml, "w:delText", null, t.textContent ?? "");
      if (t.getAttribute("xml:space")) d.setAttribute("xml:space", "preserve");
      run.replaceChild(d, t);
    }
    for (const t of children(run, "w:instrText")) {
      const d = h(xml, "w:delInstrText", { "xml:space": "preserve" }, t.textContent ?? "");
      run.replaceChild(d, t);
    }
    // Neighbouring runs share one w:del, the way Word writes a deleted phrase.
    if (open && open.last.nextSibling === run && open.del.parentNode === run.parentNode) {
      open.del.appendChild(run);
      open.last = open.del;
      continue;
    }
    const attrs = stamp(doc, meta);
    ids.push(attrs["w:id"] as number);
    const del = h(xml, "w:del", attrs);
    run.parentNode!.insertBefore(del, run);
    del.appendChild(run);
    open = { del, last: del };
  }
  return ids;
}

/** Tracked deletion of a text range (or of the whole paragraph text). */
export function deleteText(doc: Document, p: XmlElement, meta: RevisionMeta, text?: string, occurrence = 1): { ids: number[]; text: string } {
  const range = locateText(p, text, occurrence);
  return { ids: markDeleted(doc, range.runs, meta), text: range.text };
}

/** Mark the paragraph mark itself as deleted or inserted (joins / splits paragraphs when accepted). */
export function markParagraphMark(doc: Document, p: XmlElement, kind: "ins" | "del", meta: RevisionMeta): number {
  const pPr = ensurePPr(p);
  const xml = p.ownerDocument!;
  let rPr = child(pPr, "w:rPr");
  if (!rPr) rPr = insertInOrder(pPr, h(xml, "w:rPr"), ORDER.pPr);
  const attrs = stamp(doc, meta);
  // CT_ParaRPr: ins, del, moveFrom, moveTo come before the run properties.
  rPr.insertBefore(h(xml, `w:${kind}`, attrs), rPr.firstChild);
  return attrs["w:id"] as number;
}

export interface InsertPoint {
  /** Insert after this text (n-th occurrence); default: at the end of the paragraph. */
  afterText?: string | undefined;
  occurrence?: number | undefined;
  at?: "start" | "end" | undefined;
}

/** Position inside a paragraph as parent + next sibling. */
export function inlinePoint(p: XmlElement, where: InsertPoint): { parent: XmlNode; before: XmlNode | null } {
  if (where.afterText !== undefined) {
    const range = locateText(p, where.afterText, where.occurrence ?? 1);
    const last = range.runs.at(-1)!;
    // Step out of a tracked deletion: new text never belongs inside w:del.
    let node: XmlElement = last;
    while (is(node.parentNode, "w:del")) node = node.parentNode;
    return { parent: node.parentNode!, before: node.nextSibling };
  }
  if (where.at === "start") {
    const first = children(p).find((c) => !is(c, "w:pPr")) ?? null;
    return { parent: p, before: first };
  }
  return { parent: p, before: null };
}

/** Tracked insertion of text into a paragraph. Formatting follows the paragraph's existing runs. */
export function insertText(doc: Document, env: TextEnv, p: XmlElement, specs: readonly RunSpec[], where: InsertPoint, meta: RevisionMeta): number {
  const xml = p.ownerDocument!;
  const point = inlinePoint(p, where);
  const attrs = stamp(doc, meta);
  const ins = h(xml, "w:ins", attrs, buildRuns({ ...env, xml, base: commonRunProps(p) }, specs));
  point.parent.insertBefore(ins, point.before);
  return attrs["w:id"] as number;
}

export interface RevisionInfo {
  id: number;
  type: "insert" | "delete" | "moveFrom" | "moveTo" | "format" | "paragraphInsert" | "paragraphDelete";
  author: string;
  date: string;
  text: string;
}

const CHANGE_TAGS: Record<string, RevisionInfo["type"]> = {
  ins: "insert", del: "delete", moveFrom: "moveFrom", moveTo: "moveTo", rPrChange: "format", pPrChange: "format", sectPrChange: "format", tblPrChange: "format",
  tcPrChange: "format", trPrChange: "format",
};

function deletedText(el: XmlElement): string {
  return descendants(el, "w:delText").map((t) => t.textContent ?? "").join("");
}

function revisionElements(doc: Document): { el: XmlElement; info: RevisionInfo }[] {
  const out: { el: XmlElement; info: RevisionInfo }[] = [];
  for (const el of descendants(doc.root())) {
    if (el.namespaceURI !== WNS.w) continue;
    let type = CHANGE_TAGS[el.localName ?? ""];
    if (!type || attr(el, "w:author") === null) continue;
    const mark = is(el.parentNode, "w:rPr") && is(el.parentNode!.parentNode, "w:pPr");
    const rowMark = is(el.parentNode, "w:trPr");
    if (mark) type = type === "insert" ? "paragraphInsert" : "paragraphDelete";
    const text = mark || rowMark ? "" : type === "delete" || type === "moveFrom" ? deletedText(el) : type === "format" ? "" : textOfRuns(el);
    out.push({ el, info: { id: Number(attr(el, "w:id")), type, author: attr(el, "w:author") ?? "", date: attr(el, "w:date") ?? "", text } });
  }
  return out;
}

function textOfRuns(el: XmlElement): string {
  return descendants(el, "w:r").filter((r) => !hasAncestor(r, "w:del", el)).map(runText).join("");
}

function hasAncestor(node: XmlElement, name: string, stop: XmlElement): boolean {
  for (let n = node.parentNode; n && n !== stop; n = n.parentNode) if (is(n, name)) return true;
  return false;
}

export function listRevisions(doc: Document): RevisionInfo[] {
  return revisionElements(doc).map((r) => r.info);
}

export interface RevisionFilter {
  ids?: number[] | undefined;
  author?: string | undefined;
}

function unwrap(el: XmlElement): void {
  const parent = el.parentNode!;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

function restoreDeleted(el: XmlElement): void {
  const xml = el.ownerDocument!;
  for (const d of descendants(el, "w:delText")) {
    const t = h(xml, "w:t", null, d.textContent ?? "");
    if (d.getAttribute("xml:space")) t.setAttribute("xml:space", "preserve");
    d.parentNode!.replaceChild(t, d);
  }
  for (const d of descendants(el, "w:delInstrText")) d.parentNode!.replaceChild(h(xml, "w:instrText", { "xml:space": "preserve" }, d.textContent ?? ""), d);
}

/** Join a paragraph with the one after it (what removing a paragraph mark means). */
function joinWithNext(p: XmlElement): void {
  let next = p.nextSibling;
  while (next && !is(next, "w:p")) next = next.nextSibling;
  const hasContent = children(p).some((c) => !is(c, "w:pPr"));
  if (!next || !is(next, "w:p")) {
    if (!hasContent && visibleText(p) === "") p.parentNode?.removeChild(p);
    return;
  }
  if (!hasContent) {
    p.parentNode!.removeChild(p);
    return;
  }
  // The joined paragraph takes the properties of the second one, as in Word.
  const own = child(p, "w:pPr");
  const theirs = child(next, "w:pPr");
  if (own) p.removeChild(own);
  if (theirs) p.insertBefore(theirs, p.firstChild);
  for (const c of children(next)) p.appendChild(c);
  next.parentNode!.removeChild(next);
}

/** Accept or reject tracked changes. Without a filter all changes are settled. Returns how many. */
export function settleRevisions(doc: Document, action: "accept" | "reject", filter: RevisionFilter = {}): number {
  doc.root(true);
  const all = revisionElements(doc);
  if (filter.ids) {
    const known = new Set(all.map((r) => r.info.id));
    const missing = filter.ids.filter((i) => !known.has(i));
    if (missing.length) throw new KontorError("revision_not_found", `no tracked change with id ${missing.join(", ")}; existing ids: ${[...known].join(", ") || "(none)"}`);
  }
  const chosen = all.filter((r) => (!filter.ids || filter.ids.includes(r.info.id)) && (filter.author === undefined || r.info.author === filter.author));
  // Inner changes first, so an unwrap never moves an element that is still to be handled.
  for (const { el, info } of chosen.reverse()) {
    if (!el.parentNode) continue;
    const keepContent = action === "accept" ? info.type === "insert" || info.type === "moveTo" : info.type === "delete" || info.type === "moveFrom";
    switch (info.type) {
      case "insert":
      case "moveTo":
      case "delete":
      case "moveFrom":
        if (is(el.parentNode, "w:trPr")) {
          // Tracked table row: the row stays or goes as a whole.
          const tr = el.parentNode!.parentNode as XmlElement;
          if (keepContent) el.parentNode!.removeChild(el);
          else tr.parentNode?.removeChild(tr);
        } else if (keepContent) {
          if (info.type === "delete" || info.type === "moveFrom") restoreDeleted(el);
          unwrap(el);
        } else el.parentNode!.removeChild(el);
        break;
      case "paragraphInsert":
      case "paragraphDelete": {
        const p = el.parentNode!.parentNode!.parentNode as XmlElement;
        const rPr = el.parentNode as XmlElement;
        rPr.removeChild(el);
        if (!rPr.firstChild) rPr.parentNode!.removeChild(rPr);
        const removeMark = (info.type === "paragraphInsert") !== (action === "accept");
        if (removeMark) joinWithNext(p);
        break;
      }
      case "format":
        if (action === "reject") {
          // The change element holds the previous properties: put them back.
          const holder = el.parentNode as XmlElement;
          const old = children(el)[0];
          const parent = holder.parentNode!;
          if (old && is(holder, "w:pPr")) {
            // Paragraph-mark formatting and a section break are not part of the tracked properties.
            for (const keep of ["w:rPr", "w:sectPr"]) {
              const k = child(holder, keep);
              if (k && !child(old, keep)) old.appendChild(k);
            }
          }
          if (old) parent.replaceChild(old, holder);
          else parent.removeChild(holder);
        } else el.parentNode!.removeChild(el);
        break;
    }
  }
  return chosen.length;
}

/** Runs of the paragraph that carry visible, non-deleted text - used to delete a whole paragraph's text. */
export function liveRuns(p: XmlElement): XmlElement[] {
  return textRuns(p).filter((r) => runText(r) !== "");
}

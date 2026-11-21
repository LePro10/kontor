/**
 * Text ranges inside a paragraph: find a piece of text across runs and split the runs at its
 * borders, so comments, tracked changes, bookmarks and notes can attach to exactly that text.
 */
import { KontorError } from "@kontor/core";
import { attr, child, children, h, is, type XmlElement } from "@kontor/opc";
import { visibleText } from "./blocks.js";
import { textRuns } from "./text.js";

const ONE_CHAR = new Set(["tab", "br", "cr", "noBreakHyphen"]);

function pieceLength(el: XmlElement): number {
  if (is(el, "w:t")) return (el.textContent ?? "").length;
  return ONE_CHAR.has(el.localName ?? "") ? 1 : 0;
}

/** Text of a run as the reader sees it (tabs and breaks count as one character). */
export function runText(run: XmlElement): string {
  let s = "";
  for (const c of children(run)) {
    if (is(c, "w:t")) s += c.textContent ?? "";
    else if (is(c, "w:tab")) s += "\t";
    else if (is(c, "w:br") || is(c, "w:cr")) s += "\n";
    else if (is(c, "w:noBreakHyphen")) s += "‑";
  }
  return s;
}

function setText(t: XmlElement, text: string): void {
  t.textContent = text;
  // Whitespace at a cut would be dropped by Word without this.
  if (/^\s|\s$|\s{2}/.test(text)) t.setAttribute("xml:space", "preserve");
}

/** Split a run after `offset` characters; returns the new right-hand run (inserted after the original). */
export function splitRun(run: XmlElement, offset: number): XmlElement {
  const xml = run.ownerDocument!;
  const right = h(xml, "w:r");
  for (const a of Array.from(run.attributes)) right.setAttributeNS(a.namespaceURI, a.name, a.value);
  const rPr = child(run, "w:rPr");
  if (rPr) right.appendChild(rPr.cloneNode(true));
  let seen = 0;
  for (const c of children(run)) {
    if (is(c, "w:rPr")) continue;
    const len = pieceLength(c);
    if (seen >= offset) right.appendChild(c);
    else if (seen + len > offset && is(c, "w:t")) {
      const text = c.textContent ?? "";
      const tail = c.cloneNode(false) as XmlElement;
      setText(c, text.slice(0, offset - seen));
      setText(tail, text.slice(offset - seen));
      right.appendChild(tail);
    }
    seen += len;
  }
  run.parentNode!.insertBefore(right, run.nextSibling);
  return right;
}

export interface TextRange {
  /** Runs that hold exactly the matched text, in reading order. */
  runs: XmlElement[];
  text: string;
}

/**
 * Locate `text` in a paragraph (the n-th occurrence) and isolate it into its own runs.
 * Without `text` the range is the whole paragraph text.
 */
export function locateText(p: XmlElement, text?: string, occurrence = 1): TextRange {
  let runs = textRuns(p).filter((r) => runText(r) !== "");
  if (text === undefined) {
    if (runs.length === 0) throw new KontorError("empty_paragraph", "the paragraph has no text to attach to");
    return { runs, text: runs.map(runText).join("") };
  }
  if (text === "") throw new KontorError("invalid_args", "the text to find must not be empty");
  const full = runs.map(runText).join("");
  let start = -1;
  for (let i = 0; i < occurrence; i++) {
    start = full.indexOf(text, start + 1);
    if (start < 0) break;
  }
  if (start < 0) {
    const shown = visibleText(p);
    const total = full.split(text).length - 1;
    throw new KontorError(
      "text_not_found",
      total > 0 ? `"${text}" occurs ${total} time(s) in the paragraph, not ${occurrence}` : `"${text}" does not occur in the paragraph "${shown.length > 120 ? shown.slice(0, 120) + "…" : shown}"`,
      "Quote the text exactly as it appears (it may not span a field or a deleted change).",
    );
  }
  const end = start + text.length;
  const out: XmlElement[] = [];
  let pos = 0;
  for (let i = 0; i < runs.length; i++) {
    let run = runs[i]!;
    const len = runText(run).length;
    const from = pos;
    const to = pos + len;
    pos = to;
    if (to <= start || from >= end) continue;
    if (from < start) run = splitRun(run, start - from);
    if (to > end) splitRun(run, end - Math.max(from, start));
    out.push(run);
  }
  runs = out;
  return { runs, text };
}

/** True when the run sits inside a tracked insertion. */
export function insideInsertion(run: XmlElement): boolean {
  for (let n = run.parentNode; n && !is(n, "w:p"); n = n.parentNode) if (is(n, "w:ins")) return true;
  return false;
}

export const revisionAuthor = (el: XmlElement): string => attr(el, "w:author") ?? "";

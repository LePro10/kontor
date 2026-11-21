/**
 * Document lint: the feedback loop for an agent. Rules look at the file as it is (not at the
 * operations that produced it), so they work on foreign documents too. A finding names the
 * block by id or path, so the agent can address it directly.
 */
import { contrastRatio, countWords, textWidthPt, findStockPhrases, runLint, startsWithEmoji, type Finding, type LintOptions, type LintRule, type Report } from "@kontor/core";
import { attr, child, descendants, is, type XmlElement } from "@kontor/opc";
import { blockText, listBlocks, visibleText, type Block } from "./blocks.js";
import type { Document } from "./document.js";
import { hasDirect, paragraphFormat, runFormat } from "./format.js";
import { listFacts } from "./lists.js";
import { runText } from "./ranges.js";
import { sectionAt } from "./sections.js";
import { findStyle, styleLabel } from "./styles.js";
import { tableRows } from "./table.js";
import { textRuns } from "./text.js";

interface Ctx {
  doc: Document;
  blocks: Block[];
}

const tgt = (b: Block) => ({ target: b.id ?? b.path });
const label = (b: Block) => `block ${b.index}${b.id ? ` (${b.id})` : ` (${b.path})`}`;
const excerpt = (text: string, max = 48) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max) + "…" : t;
};

function rule(name: string, description: string, check: (ctx: Ctx, report: Report) => void): LintRule<Document> {
  return { name, description, check: (doc, report) => check({ doc, blocks: listBlocks(doc) }, report) };
}

/** Paragraphs of a block that carry text, with their runs. */
function paragraphs(b: Block): XmlElement[] {
  return b.content.filter((c) => is(c, "w:p"));
}

const liveRuns = (p: XmlElement) => textRuns(p).filter((r) => runText(r).trim() !== "");

/** Style names that are titles or headings by intent, where bold or large type is expected. */
const DISPLAY_STYLE = /^(title|subtitle|heading|toc|caption)/i;

const directFormatting = rule("direct-formatting", "Text formatted by hand to look like a heading, or fonts and sizes set directly instead of through styles.", ({ doc, blocks }, report) => {
  const candidates: Block[] = [];
  let manual = 0;
  let firstManual: Block | null = null;
  blocks.forEach((b, i) => {
    if (b.kind !== "paragraph" || b.level > 0) return;
    const p = b.content[0]!;
    if (DISPLAY_STYLE.test(styleLabel(doc, b.styleId)) || listFacts(doc, p)) return;
    const runs = liveRuns(p);
    const text = visibleText(p).trim();
    if (runs.length === 0) return;
    const base = paragraphFormat(doc, p);
    const formats = runs.map((r) => runFormat(doc, p, r));
    const allBold = !base.bold && formats.every((f) => f.bold) && runs.every((r) => hasDirect(r, "w:b") || child(child(r, "w:rPr") ?? r, "w:rStyle"));
    const bigger = formats.every((f) => f.size >= base.size + 1.5);
    const short = text.length <= 90 && !/[.;,]$/.test(text);
    const next = blocks[i + 1];
    const beforeText = !!next && next.level === 0 && blockText(next).trim().length > text.length;
    if (short && ((allBold && bigger) || (bigger && formats.every((f) => f.size >= base.size + 3)))) {
      report({ ...tgt(b), severity: "warning", message: `${label(b)} "${excerpt(text)}" is formatted by hand (${allBold ? "bold, " : ""}${formats[0]!.size} pt) to look like a heading`, fix: "Make it a real heading: paragraph.update with level, then remove the direct formatting by setting the text again." });
      return;
    }
    if (short && allBold && beforeText) candidates.push(b);
    if (runs.every((r) => hasDirect(r, "w:sz") || hasDirect(r, "w:rFonts"))) {
      manual++;
      firstManual ??= b;
    }
  });
  // One bold line is a subject line or a lead-in; several of them are headings in disguise.
  if (candidates.length >= 2) {
    for (const b of candidates) report({ ...tgt(b), severity: "warning", message: `${label(b)} "${excerpt(blockText(b))}" is a bold line used as a heading`, fix: "Use a heading style (paragraph.update with level) so outline, navigation and table of contents work." });
  }
  if (manual >= 3 && firstManual) {
    report({ ...tgt(firstManual), severity: "info", message: `${manual} paragraphs set font or size directly instead of through a style (first: ${label(firstManual)})`, fix: "Apply a paragraph style (paragraph.update with style) and let the style carry font and size." });
  }
});

const headingOrder = rule("heading-order", "Heading levels that are skipped (Heading 1 followed by Heading 3) or empty headings.", ({ doc, blocks }, report) => {
  // A document title (style Title) stands for the first level: a short document may start at Heading 2.
  let prev = blocks.some((b) => b.kind === "paragraph" && /^title$/i.test(styleLabel(doc, b.styleId))) ? 1 : 0;
  for (const b of blocks) {
    if (b.level === 0) continue;
    const text = blockText(b).trim();
    if (!text) report({ ...tgt(b), severity: "warning", message: `${label(b)} is an empty heading`, fix: "Give it text or remove it with paragraph.remove." });
    if (b.level > prev + 1) {
      report({ ...tgt(b), severity: "warning", message: `${label(b)} "${excerpt(text)}" is Heading ${b.level} ${prev === 0 ? "but the document has no Heading 1 before it" : `directly after Heading ${prev}`}`, fix: `Use level ${prev + 1} (paragraph.update with level), or add the missing level above it.` });
    }
    prev = b.level;
  }
});

function isSpacer(doc: Document, b: Block): boolean {
  if (b.kind !== "paragraph" || b.level > 0) return false;
  const p = b.content[0]!;
  if (visibleText(p).trim() !== "") return false;
  if (descendants(p, "w:drawing").length || descendants(p, "w:br").some((x) => attr(x, "w:type")) || descendants(p, "w:sectPr").length) return false;
  if (descendants(p, "w:fldChar").length || descendants(p, "w:fldSimple").length || descendants(p, "w:pict").length || descendants(p, "w:object").length) return false;
  void doc;
  return true;
}

const emptyParagraphs = rule("empty-paragraph", "Empty paragraphs used to make space.", ({ doc, blocks }, report) => {
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (!isSpacer(doc, b)) continue;
    if (b.id) {
      report({ ...tgt(b), severity: "info", message: `${label(b)} is an empty placeholder`, fix: "Fill it with paragraph.setText or remove it with paragraph.remove." });
      continue;
    }
    let n = 1;
    while (i + n < blocks.length && isSpacer(doc, blocks[i + n]!) && !blocks[i + n]!.id) n++;
    // A single empty paragraph right after a table is how Word separates a table from what follows.
    const afterTable = i > 0 && blocks[i - 1]!.content.at(-1) && is(blocks[i - 1]!.content.at(-1)!, "w:tbl");
    if (!(n === 1 && afterTable)) {
      report({ ...tgt(b), severity: "warning", message: n > 1 ? `${n} empty paragraphs in a row from ${label(b)} are used as spacing` : `${label(b)} is an empty paragraph used as spacing`, fix: "Remove them (paragraph.remove) and use space before/after of the style, or pageBreak.add for a new page." });
    }
    i += n - 1;
  }
});

const BULLET = /^\s*[-\u2013\u2014*\u2022\u00B7\u25AA\u25CF\u25E6>]\s+\S/;
const HEADING_NUMBER = /^\s*(?:\d{1,2}(?:\.\d{1,2})*\.?|[IVX]{1,5}\.)\s+\S/;

interface Marker {
  kind: "number" | "letter" | "bullet";
  value: number;
}

/** A typed list marker at the start of a line: "1." "2)" "(3)" "a)" "b." or a dash or bullet character. */
function typedMarker(text: string): Marker | null {
  if (BULLET.test(text)) return { kind: "bullet", value: 0 };
  const m = /^\s*\(?(?:(\d{1,3})|([a-z]))[.)]\s+\S/.exec(text);
  if (!m) return null;
  return m[1] !== undefined ? { kind: "number", value: Number(m[1]) } : { kind: "letter", value: m[2]!.charCodeAt(0) };
}

const manualNumbering = rule("manual-numbering", "List markers or heading numbers typed as text instead of real lists and numbering.", ({ doc, blocks }, report) => {
  const markerOf = (b: Block | undefined): Marker | null => {
    if (!b || b.kind !== "paragraph" || b.level > 0 || listFacts(doc, b.content[0]!)) return null;
    return typedMarker(visibleText(b.content[0]!));
  };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.kind !== "paragraph") continue;
    const text = visibleText(b.content[0]!);
    if (b.level > 0) {
      if (HEADING_NUMBER.test(text)) report({ ...tgt(b), severity: "warning", message: `${label(b)} "${excerpt(text)}" has its number typed into the heading text`, fix: "Remove the number from the text and turn on heading.setNumbering." });
      continue;
    }
    const first = markerOf(b);
    if (!first) continue;
    // "1. Mai 2026" or "A. Muster" alone are ordinary text: numbers and letters only count as a
    // list when the next line carries on the sequence. A typed bullet is always one.
    let n = 1;
    let prev = first;
    for (let next = markerOf(blocks[i + n]); next; next = markerOf(blocks[i + n])) {
      const follows = next.kind === "bullet" ? prev.kind === "bullet" || n > 1 : next.kind === prev.kind && next.value === prev.value + 1;
      if (!follows && !(prev.kind !== "bullet" && next.kind === "bullet" && n > 1)) break;
      prev = next;
      n++;
    }
    if (n >= 2 || first.kind === "bullet") {
      report({ ...tgt(b), severity: "warning", message: n > 1 ? `${n} paragraphs from ${label(b)} are a list typed by hand ("${excerpt(text, 24)}")` : `${label(b)} "${excerpt(text, 32)}" starts with a typed list marker`, fix: "Replace them with list.add (kind bullet or number) - real lists renumber and indent themselves." });
    }
    i += n - 1;
  }
});

const tableHeader = rule("table-header", "Tables without a header row that repeats on every page.", ({ doc, blocks }, report) => {
  for (const b of blocks) {
    const tbl = b.content.find((c) => is(c, "w:tbl"));
    if (!tbl || b.kind === "toc") continue;
    const rows = tableRows(tbl);
    const tblPr = child(tbl, "w:tblPr");
    const style = tblPr ? child(tblPr, "w:tblStyle") : null;
    const plain = findStyle(doc, "KontorPlain", "table");
    if (style && plain && attr(style, "w:val") === plain.id) continue; // layout table
    if (rows.length < 3) continue;
    const trPr = child(rows[0]!, "w:trPr");
    if (trPr && child(trPr, "w:tblHeader")) continue;
    report({ ...tgt(b), severity: "warning", message: `the table in ${label(b)} (${rows.length} rows) has no header row`, fix: 'Mark the first row as header (table.add with header: true) so it is styled and repeats after a page break; use style "plain" for layout tables.' });
  }
});

const imageAlt = rule("image-alt", "Pictures without alternative text.", ({ doc, blocks }, report) => {
  void doc;
  for (const b of blocks) {
    for (const c of b.content) {
      for (const d of descendants(c, "wp:docPr")) {
        if ((d.getAttribute("descr") ?? "").trim() || (d.getAttribute("title") ?? "").trim()) continue;
        report({ ...tgt(b), severity: "warning", message: `the picture "${d.getAttribute("name") ?? ""}" in ${label(b)} has no alt text`, fix: "Add the picture again with `alt` describing what it shows." });
      }
    }
  }
});

const LONG_WORDS = 160;

const longParagraphs = rule("long-paragraph", "Paragraphs that are too long to read comfortably.", ({ blocks }, report) => {
  for (const b of blocks) {
    if (b.kind === "table" || b.kind === "toc") continue;
    for (const p of paragraphs(b)) {
      const words = countWords(visibleText(p));
      if (words > LONG_WORDS) report({ ...tgt(b), severity: "warning", message: `${label(b)} has ${words} words in one paragraph ("${excerpt(visibleText(p))}")`, fix: "Split it at a change of thought (about 60-120 words per paragraph), or turn an enumeration into a list." });
    }
  }
});

const stockPhrases = rule("stock-phrases", "Phrases and habits that make a text read as machine-written.", ({ blocks }, report) => {
  for (const b of blocks) {
    if (b.kind === "toc") continue;
    const text = blockText(b);
    const hits = findStockPhrases(text);
    if (hits.length) report({ ...tgt(b), severity: "warning", message: `${label(b)} contains stock phrasing: ${hits.map((h) => `"${h}"`).join(", ")}`, fix: "Say the concrete thing instead: a number, a name, a verb." });
    if (paragraphs(b).filter((p) => startsWithEmoji(visibleText(p))).length >= 2) {
      report({ ...tgt(b), severity: "warning", message: `${label(b)} uses emoji as bullets`, fix: "Use a real list (list.add) and let the words carry the meaning." });
    }
  }
  // Emoji-led paragraphs in a row are the same habit outside of a group.
  let run = 0;
  for (const b of blocks) {
    const emoji = b.kind === "paragraph" && startsWithEmoji(blockText(b));
    run = emoji ? run + 1 : 0;
    if (run === 2) report({ ...tgt(b), severity: "warning", message: `paragraphs around ${label(b)} start with emoji`, fix: "Use a real list (list.add) or plain headings." });
  }
});

/** Background behind a paragraph: cell shading, paragraph shading, or the white page. */
function backgroundOf(p: XmlElement): string {
  const shade = (holder: XmlElement | null, pr: string): string | null => {
    const props = holder ? child(holder, pr) : null;
    const shd = props ? child(props, "w:shd") : null;
    const fill = shd ? attr(shd, "w:fill") : null;
    return fill && /^[0-9a-fA-F]{6}$/.test(fill) ? fill : null;
  };
  const own = shade(p, "w:pPr");
  if (own) return own;
  for (let n = p.parentNode; n; n = n.parentNode) if (is(n, "w:tc")) return shade(n, "w:tcPr") ?? "FFFFFF";
  return "FFFFFF";
}

const contrast = rule("contrast", "Text whose color does not stand out enough from its background (WCAG).", ({ doc, blocks }, report) => {
  for (const b of blocks) {
    if (b.kind === "toc") continue;
    const all = b.content.flatMap((c) => (is(c, "w:p") ? [c] : descendants(c, "w:p")));
    let worst: { ratio: number; color: string; bg: string; text: string; need: number } | null = null;
    for (const p of all) {
      const bg = backgroundOf(p);
      for (const r of liveRuns(p)) {
        const f = runFormat(doc, p, r);
        const color = f.color ?? "000000";
        const ratio = contrastRatio(color, bg);
        const need = f.size >= 18 || (f.bold && f.size >= 14) ? 3 : 4.5;
        if (ratio < need && (!worst || ratio < worst.ratio)) worst = { ratio, color, bg, text: runText(r), need };
      }
    }
    if (worst) {
      report({ ...tgt(b), severity: worst.ratio < 3 ? "error" : "warning", message: `${label(b)}: text "${excerpt(worst.text, 32)}" in #${worst.color} on #${worst.bg} has a contrast of ${worst.ratio.toFixed(1)}:1 (needs ${worst.need}:1)`, fix: "Use the theme's text color, or a darker shade for colored text on a white page." });
    }
  }
});

const tocFresh = rule("toc-stale", "A table of contents whose entries no longer match the headings.", ({ blocks }, report) => {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  for (const b of blocks) {
    if (b.kind !== "toc") continue;
    const instr = descendants(b.el, "w:instrText").map((t) => t.textContent ?? "").join("");
    const levels = Number(/\\o\s+"1-(\d)"/.exec(instr)?.[1] ?? 3);
    const want = blocks.filter((h) => h.level > 0 && h.level <= levels).map((h) => norm(blockText(h))).filter(Boolean);
    const have = descendants(b.el, "w:hyperlink").map((l) => norm(visibleText(l).replace(/\t.*$/, "")));
    if (want.length !== have.length || want.some((w, i) => !have[i]!.startsWith(w))) {
      report({ ...tgt(b), severity: "info", message: `the table of contents lists ${have.length} entries but the document has ${want.length} matching headings`, fix: "Run toc.update (Word also refreshes it when the file is opened)." });
    }
  }
});


// ── document anti-slop (docs/design/spec-documents.md, section 10) ─────────

/** Body paragraphs: text outside tables, not a heading, title, caption, header or contents entry. */
function bodyParagraphs(doc: Document, blocks: Block[]): XmlElement[] {
  const out: XmlElement[] = [];
  for (const b of blocks) {
    if (b.kind === "table" || b.kind === "toc" || b.level > 0) continue;
    for (const p of paragraphs(b)) {
      if (!visibleText(p).trim()) continue;
      const style = styleLabel(doc, child(child(p, "w:pPr") ?? p, "w:pStyle") ? attr(child(child(p, "w:pPr")!, "w:pStyle")!, "w:val") : null);
      if (DISPLAY_STYLE.test(style) || /envelope|header|footer/i.test(style)) continue;
      if (descendants(p, "w:framePr").length) continue;
      out.push(p);
    }
  }
  return out;
}

/** Words that name the kind of section rather than say something (pptx: kicker-overuse). */
const GENERIC_LABEL = /^(overview|summary|introduction|background|key takeaways?|takeaways?|insights?|highlights?|next steps?|conclusion|agenda|timeline|outcome|method|details?|überblick|zusammenfassung|einleitung|hintergrund|kernaussagen?|erkenntnisse|fazit|ausblick|nächste schritte)$/i;

const kickerOveruse = rule("kicker-overuse", "Short all-caps labels above headings (a kicker on every section).", ({ doc, blocks }, report) => {
  const hits: Block[] = [];
  for (let i = 0; i + 1 < blocks.length; i++) {
    const b = blocks[i]!;
    const next = blocks[i + 1]!;
    if (b.kind !== "paragraph" || b.level > 0) continue;
    const nextStyle = styleLabel(doc, next.styleId);
    if (next.level === 0 && !/^title/i.test(nextStyle)) continue;
    const text = blockText(b).trim();
    const letters = text.replace(/[^\p{L}]/gu, "");
    if (letters.length < 3 || text.length > 40 || countWords(text) > 5 || letters !== letters.toUpperCase()) continue;
    hits.push(b);
    if (GENERIC_LABEL.test(text.toLowerCase())) report({ ...tgt(b), severity: "warning", message: `${label(b)} "${excerpt(text)}" is a label that only names the kind of section`, fix: "Remove it; the heading says what the section is about." });
  }
  if (hits.length >= 2) report({ ...tgt(hits[0]!), severity: "warning", message: `${hits.length} headings have an all-caps label above them (first: ${label(hits[0]!)})`, fix: "Remove the labels; keep one only where it tracks a running chapter or a status." });
});

const decorLines = rule("decor-lines", "Rules drawn under headings or around paragraphs as decoration.", ({ doc, blocks }, report) => {
  const ruled: Block[] = [];
  for (const b of blocks) {
    if (b.kind === "table" || b.kind === "toc") continue;
    for (const p of paragraphs(b)) {
      if (descendants(p, "w:framePr").length) continue;
      const pBdr = child(child(p, "w:pPr") ?? p, "w:pBdr");
      const sides = pBdr ? ["w:top", "w:bottom"].filter((n) => { const e = child(pBdr, n); return e && attr(e, "w:val") !== "nil" && attr(e, "w:val") !== "none"; }) : [];
      if (sides.length) { ruled.push(b); break; }
    }
  }
  // Styles can carry the rule too (a heading style with a bottom border).
  for (const level of [1, 2, 3]) {
    const st = findStyle(doc, `heading ${level}`);
    const pBdr = st ? child(child(st.el, "w:pPr") ?? st.el, "w:pBdr") : null;
    if (pBdr && child(pBdr, "w:bottom")) report({ severity: "warning", message: `the style Heading ${level} draws a rule under every heading`, fix: "Remove the paragraph border from the heading style; space separates sections." });
  }
  if (ruled.length >= 2) report({ ...tgt(ruled[0]!), severity: "warning", message: `${ruled.length} paragraphs draw a rule above or below themselves (first: ${label(ruled[0]!)})`, fix: "Remove the paragraph borders; use space or a heading instead of lines." });
});

const bulletRatio = rule("bullet-ratio", "More list items than paragraphs; bold lead-ins with a colon on every item.", ({ doc, blocks }, report) => {
  const body = bodyParagraphs(doc, blocks);
  const items = body.filter((p) => listFacts(doc, p) !== null);
  if (body.length >= 6 && items.length / body.length > 0.5) {
    report({ severity: "warning", message: `${items.length} of ${body.length} text paragraphs are list items`, fix: "Write the reasoning as paragraphs; keep lists for things that really are parallel (steps, items, dates)." });
  }
  // A bold phrase and a colon in front of every item ("**Speed:** …"), counted per list (numbering id).
  const lists = new Map<number, XmlElement[]>();
  for (const p of items) {
    const id = listFacts(doc, p)!.numId;
    lists.set(id, [...(lists.get(id) ?? []), p]);
  }
  const boldLead = (p: XmlElement): boolean => {
    const runs = liveRuns(p);
    if (!runs[0] || !runFormat(doc, p, runs[0]).bold) return false;
    let text = "";
    for (const r of runs) {
      if (!runFormat(doc, p, r).bold) break;
      text += runText(r);
    }
    return /[:.]\s*$/.test(text.trim()) && countWords(text) <= 6 && visibleText(p).trim().length > text.trim().length + 3;
  };
  for (const ps of lists.values()) {
    if (ps.length < 3) continue;
    const lead = ps.filter(boldLead);
    if (lead.length >= 3 && lead.length / ps.length >= 0.75) {
      const b = blocks.find((x) => x.content.includes(lead[0]!));
      report({ ...(b ? tgt(b) : {}), severity: "warning", message: `${lead.length} of ${ps.length} items of a list start with a bold lead-in ("${excerpt(visibleText(lead[0]!), 32)}")`, fix: "Drop the bold lead-ins and let each item be one plain sentence, or turn the items into short paragraphs under subheadings." });
    }
  }
});

const headingLevels = rule("heading-levels", "More than three heading levels.", ({ blocks }, report) => {
  const deep = blocks.find((b) => b.level > 3);
  if (deep) report({ ...tgt(deep), severity: "warning", message: `${label(deep)} is a heading of level ${deep.level}; documents read best with at most three levels`, fix: "Merge the level into its parent, or make it a run-in bold sentence of the paragraph." });
});

/** Average characters per line of the body text; spec-documents.md: around 80, readable up to about 95. */
const LINE_MAX = 95;
const LINE_MIN = 35;

const lineLength = rule("line-length", "Lines of body text that are too long (or too short) to read comfortably.", ({ doc, blocks }, report) => {
  const body = bodyParagraphs(doc, blocks).filter((p) => !p.parentNode || !is(p.parentNode as XmlElement, "w:tc"));
  const sample = body.map((p) => visibleText(p)).join(" ").slice(0, 3000);
  if (sample.length < 400) return;
  const p = body[0]!;
  const f = paragraphFormat(doc, p);
  const font = f.font ?? doc.tokens().fonts.body;
  const perChar = textWidthPt(sample, font, f.size) / sample.length;
  const column = sectionAt(doc, p).columnWidth;
  const chars = Math.round(column / perChar);
  if (chars > LINE_MAX) report({ severity: "warning", message: `body lines hold about ${chars} characters (${f.size} pt ${font} in a ${Math.round(column / (72 / 25.4))} mm column)`, fix: "Widen the margins, set the text a little larger, or use two columns; about 65-90 characters per line read best." });
  else if (chars < LINE_MIN) report({ severity: "info", message: `body lines hold only about ${chars} characters`, fix: "Narrow columns break words and sentences into fragments; use fewer columns or smaller type." });
});

const tableBorders = rule("table-borders", "Tables with vertical rules, a frame around every cell, or banded fills.", ({ doc, blocks }, report) => {
  const vertical = (el: XmlElement | null) => !!el && ["w:insideV", "w:left", "w:right", "w:start", "w:end"].some((n) => { const e = child(el, n); return !!e && !["nil", "none"].includes(attr(e, "w:val") ?? ""); });
  for (const b of blocks) {
    if (b.kind !== "table") continue;
    const tbl = b.content.find((c) => is(c, "w:tbl")) ?? b.el;
    const tblPr = child(tbl, "w:tblPr");
    const styleVal = tblPr ? attr(child(tblPr, "w:tblStyle") ?? tblPr, "w:val") : null;
    const style = styleVal ? [...descendants(doc.stylesPart() ? doc.package.getXml(doc.stylesPart()!).documentElement! : tbl, "w:style")].find((s) => attr(s, "w:styleId") === styleVal) : undefined;
    if (style && /plain/i.test(styleLabel(doc, styleVal))) continue;
    const fromStyle = style ? vertical(child(child(style, "w:tblPr") ?? style, "w:tblBorders")) : false;
    const own = tblPr ? vertical(child(tblPr, "w:tblBorders")) : false;
    const cells = descendants(tbl, "w:tc");
    const cellRules = cells.filter((c) => vertical(child(child(c, "w:tcPr") ?? c, "w:tcBorders"))).length;
    if (fromStyle || own || (cells.length >= 4 && cellRules / cells.length > 0.5)) {
      report({ ...tgt(b), severity: "warning", message: `the table in ${label(b)} has vertical rules`, fix: 'Use table style "rules": horizontal rules only; alignment separates the columns.' });
      continue;
    }
    // Banded rows: every other body row filled.
    const rows = descendants(tbl, "w:tr").slice(1);
    const filled = rows.map((r) => descendants(r, "w:shd").some((s) => { const f = attr(s, "w:fill"); return !!f && f !== "auto" && f.toUpperCase() !== "FFFFFF"; }));
    const alternating = filled.length >= 4 && filled.every((f, i) => f === filled[i % 2]) && filled[0] !== filled[1];
    if (alternating) report({ ...tgt(b), severity: "info", message: `the table in ${label(b)} fills every other row`, fix: "Drop the zebra fill; light rules between rows guide the eye without the color." });
  }
});

const PLACEHOLDER = /\[\p{L}[^\[\]\n\d]{1,59}\]/gu;

const placeholders = rule("placeholder", "Template placeholders such as [Betreff] that were never filled.", ({ blocks }, report) => {
  for (const b of blocks) {
    if (b.kind === "toc") continue;
    // Citations and editorial marks ([12], [Smith 2020], [sic], [...]) are not placeholders.
    const hits = (blockText(b).match(PLACEHOLDER) ?? []).filter((h) => !/^\[(sic|ebd\.?|ibid\.?|et al\.?|Anm\..*|note.*)\]$/i.test(h));
    if (hits.length) report({ ...tgt(b), severity: "warning", message: `${label(b)} still contains ${hits.length > 1 ? "placeholders" : "a placeholder"}: ${[...new Set(hits)].slice(0, 4).join(", ")}`, fix: "Replace it (paragraph.setText, table.setCell) or remove the block." });
  }
});

export const DOCX_LINT_RULES: readonly LintRule<Document>[] = [directFormatting, headingOrder, emptyParagraphs, manualNumbering, tableHeader, imageAlt, longParagraphs, stockPhrases, kickerOveruse, decorLines, bulletRatio, headingLevels, lineLength, tableBorders, contrast, placeholders, tocFresh];

/** Check a document and return findings sorted by severity. */
export function lintDocument(doc: Document, options?: LintOptions): Finding[] {
  return runLint(doc, DOCX_LINT_RULES, options);
}

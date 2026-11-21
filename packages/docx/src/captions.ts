/** Captions with a SEQ field ("Figure 1: …"), so Word numbers them and can build lists of figures and tables. */
import { attr, descendants, h, type XmlElement } from "@kontor/opc";
import type { Document } from "./document.js";
import { simpleField } from "./fields.js";
import { applyParaProps, buildRuns, colorAttrMap, envFor, makeRun, parseInline, textNodes } from "./text.js";

export type CaptionKind = "figure" | "table";

const LABELS: Record<string, Record<CaptionKind, string>> = {
  en: { figure: "Figure", table: "Table" },
  de: { figure: "Abbildung", table: "Tabelle" },
  fr: { figure: "Figure", table: "Tableau" },
  es: { figure: "Figura", table: "Tabla" },
  it: { figure: "Figura", table: "Tabella" },
  nl: { figure: "Figuur", table: "Tabel" },
};

export function captionLabel(doc: Document, kind: CaptionKind): string {
  return (LABELS[doc.lang.slice(0, 2).toLowerCase()] ?? LABELS.en!)[kind];
}

/** "<Label> <n>: text" in the Caption style. The number is a SEQ field named after the label. */
export function captionParagraph(doc: Document, kind: CaptionKind, text: string): XmlElement {
  const env = envFor(doc);
  const { xml } = env;
  const label = captionLabel(doc, kind);
  const p = h(xml, "w:p");
  // A table caption stands above its table and must not be separated from it.
  // The Caption style is spaced for a caption below a figure; above a table the spaces swap.
  const style = doc.tokens().para.Caption;
  applyParaProps(doc, p, kind === "table" ? { style: "Caption", keepNext: true, spaceBefore: style.after, spaceAfter: style.before } : { style: "Caption" });
  // The label "Figure 3:" is set bold so the eye finds the number (spec-documents.md, section 3),
  // in the theme's accent: the one place where the brand color marks the structure of a report.
  const accent = colorAttrMap(doc, "accent1");
  const strong = () => h(xml, "w:rPr", null, h(xml, "w:b"), h(xml, "w:bCs"), h(xml, "w:color", accent));
  p.appendChild(makeRun(xml, strong(), textNodes(xml, `${label} `)));
  p.appendChild(simpleField(xml, `SEQ ${label} \\* ARABIC`, "1", strong()));
  p.appendChild(makeRun(xml, strong(), textNodes(xml, ":")));
  p.appendChild(makeRun(xml, null, textNodes(xml, " ")));
  for (const n of buildRuns(env, parseInline(text))) p.appendChild(n);
  return p;
}

/** Rewrite the cached numbers of all SEQ fields in document order (Word does the same on update). */
export function renumberCaptions(doc: Document): void {
  const counters = new Map<string, number>();
  for (const f of descendants(doc.root(), "w:fldSimple")) {
    const m = /^\s*SEQ\s+(\S+)/.exec(attr(f, "w:instr") ?? "");
    if (!m) continue;
    const n = (counters.get(m[1]!) ?? 0) + 1;
    counters.set(m[1]!, n);
    const t = descendants(f, "w:t")[0];
    if (t && t.textContent !== String(n)) t.textContent = String(n);
  }
}

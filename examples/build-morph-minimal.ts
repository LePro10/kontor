/**
 * Builds out/morph-rams.pptx - the minimalist counterpart to morph-planeten: paper, black type, one
 * orange accent and a single geometric object that changes its form from thesis to thesis (Morph
 * between preset geometries). The thesis text morphs by word: "Gutes Design" stays, the rest moves.
 *
 * Text: Dieter Rams, "Zehn Thesen für gutes Design" (Prestel 2017), wording as in the German Wikipedia
 * article "Dieter Rams" (retrieved 2026-11-21). No pictures, so no credits slide.
 *
 * Run: pnpm build && node examples/dist/build-morph-minimal.js
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Deck, executeAsync, inspectTitles, lintDeck } from "@kontor/pptx";

type Op = Record<string, unknown>;

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}

const PAPER = "#F2F0EB";
const INK = "#141414";
const MUTED = "#66645F";
const ORANGE = "#E4572E";
const SOURCE = "Dieter Rams, Zehn Thesen für gutes Design";

interface Form { geometry: string; x: number; y: number; w: number; h: number; rotation?: number; fill: string | { color: string; alpha: number } | "none"; line?: { color: string; width: number } | "none" }
interface Thesis { lead: string; word: string; size: number; form: Form; detail?: boolean }

// The object lives right of the text; its centre stays near (730, 280) so the eye rests on one spot.
const C = { x: 730, y: 280 };
const at = (w: number, h: number) => ({ x: C.x - w / 2, y: C.y - h / 2, w, h });

const THESES: Thesis[] = [
  { lead: "Gutes Design ist", word: "innovativ.", size: 80, form: { geometry: "ellipse", ...at(260, 260), fill: ORANGE } },
  { lead: "Gutes Design macht ein Produkt", word: "brauchbar.", size: 80, form: { geometry: "roundRect", ...at(300, 120), fill: INK } },
  { lead: "Gutes Design ist", word: "ästhetisch.", size: 80, form: { geometry: "ellipse", ...at(300, 300), fill: "none", line: { color: INK, width: 2 } } },
  { lead: "Gutes Design macht ein Produkt", word: "verständlich.", size: 72, form: { geometry: "rightArrow", ...at(300, 160), fill: INK } },
  { lead: "Gutes Design ist", word: "unaufdringlich.", size: 64, form: { geometry: "ellipse", ...at(28, 28), fill: MUTED } },
  { lead: "Gutes Design ist", word: "ehrlich.", size: 80, form: { geometry: "rect", ...at(220, 220), fill: INK } },
  { lead: "Gutes Design ist", word: "langlebig.", size: 80, form: { geometry: "rect", ...at(380, 36), fill: INK } },
  { lead: "Gutes Design ist", word: "konsequent bis ins letzte Detail.", size: 56, form: { geometry: "rect", ...at(260, 260), fill: "none", line: { color: INK, width: 2 } }, detail: true },
  { lead: "Gutes Design ist", word: "umweltfreundlich.", size: 56, form: { geometry: "blockArc", ...at(260, 260), rotation: 30, fill: ORANGE } },
  { lead: "Gutes Design ist", word: "so wenig Design wie möglich.", size: 56, form: { geometry: "ellipse", ...at(12, 12), fill: ORANGE } },
];

const TEXT_BOX = { x: 72, y: 150, w: 520, h: 260 };

function text(lead: string, word: string, size: number) {
  return [
    { runs: [{ text: lead, size: 28, color: MUTED }], spaceAfter: 10 },
    { runs: [{ text: word, size, bold: true, color: INK }], lineHeight: 0.95 },
  ];
}

function slide(key: string, opts: { counter: string; lead: string; word: string; size: number; form: Form; detail: boolean; note: string; morph: boolean }): Op[] {
  const on = { slide: key };
  const { geometry, fill, line, ...box } = opts.form;
  // The detail square sits on the corner of the outline square on thesis 8; elsewhere it hides in the centre of the form.
  const detail = opts.detail ? { x: C.x + 130 - 9, y: C.y - 130 - 9, w: 18, h: 18 } : { x: C.x - 1, y: C.y - 1, w: 2, h: 2 };
  return [
    { op: "slide.add", key, layout: "blank", content: {}, background: PAPER, notes: opts.note },
    { op: "shape.addShape", ...on, id: "form", morphKey: "form", geometry, ...box, fill, line: line ?? "none" },
    { op: "shape.addShape", ...on, id: "detail", morphKey: "detail", geometry: "rect", ...detail, fill: opts.detail ? ORANGE : { color: ORANGE, alpha: 0 }, line: "none" },
    { op: "shape.addText", ...on, id: "counter", morphKey: "counter", text: opts.counter, x: 72, y: 64, w: 200, h: 22, size: 14, bold: true, color: INK, font: "Arial", inset: 0, autofit: "none" },
    { op: "shape.addText", ...on, id: "thesis", morphKey: "thesis", placeholder: "title", text: text(opts.lead, opts.word, opts.size), ...TEXT_BOX, font: "Arial", inset: 0, autofit: "none", valign: "top" },
    { op: "shape.addText", ...on, id: `${key}.source`, text: SOURCE, x: 72, y: 488, w: 400, h: 18, size: 11, color: MUTED, font: "Arial", inset: 0, autofit: "none" },
    ...(opts.morph ? [{ op: "slide.setTransition", ...on, type: "morph", morphBy: "word", duration: 1000 }] : []),
  ];
}

const ops: Op[] = [
  { op: "deck.create", theme: { base: "swiss", colors: { bg: PAPER, text: INK, muted: MUTED, accent1: ORANGE }, fonts: { heading: "Arial", body: "Arial" }, target: "portable" }, title: "Zehn Thesen für gutes Design", author: "Kontor", lang: "de-DE", mode: "present" },
  ...slide("start", { counter: "Dieter Rams", lead: "Zehn Thesen für", word: "gutes Design.", size: 80, form: { geometry: "ellipse", ...at(330, 330), x: C.x + 40 - 165, fill: ORANGE }, detail: false, note: "Zehn Sätze, eine Form. Sie ändert sich mit jeder These.", morph: false }),
  ...THESES.flatMap((t, i) => slide(`these-${i + 1}`, { counter: `${String(i + 1).padStart(2, "0")}/10`, lead: t.lead, word: t.word, size: t.size, form: t.form, detail: !!t.detail, note: `These ${i + 1} von 10. Kurz stehen lassen, dann weiter.`, morph: true })),
];

const root = repoRoot();
const deck = Deck.empty();
const result = await executeAsync(deck, ops, {});
if (!result.ok) throw new Error(`${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
const findings = lintDeck(deck);
const file = resolve(root, "out/morph-rams.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
console.log(`${file}: ${deck.slides().length} slides, ${findings.length} lint finding(s)`);
for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);

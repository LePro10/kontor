/**
 * Builds out/storyline-lesson-tageslaenge.pptx: the adaptive path without Morph.
 * Storyline template ("lesson") -> theme chosen automatically -> ghost deck (deck.outline) ->
 * every ghost slide replaced by an archetype that fits its kind of evidence.
 *
 * Facts: NASA Planetary Fact Sheet, retrieved 21.11.2026 (the same facts as build-morph-story.ts).
 * No pictures and no network: executeAsync runs without an image provider.
 *
 * Run: pnpm build && node examples/dist/build-storyline-deck.js
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Deck, executeAsync, inspectTitles, lintDeck, storylineOutline } from "@kontor/pptx";

type Json = Record<string, unknown>;

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}
const root = repoRoot();
const NASA = "NASA Planetary Fact Sheet, abgerufen am 21.11.2026";

// ── the argument: one answer per storyline question ─────────────────────────
// Order follows getStoryline("lesson"); the optional "misconception" slide is left out.

const outline = storylineOutline("lesson", {
  message: "Wie lang ein Tag dauert, hängt von der Drehung und vom Umlauf eines Planeten ab.",
  title: "Ein Tag dauert nicht überall 24 Stunden",
  meta: "Schulreferat Astronomie",
  sections: [
    {
      claim: "Die Tage der Planeten sind sehr verschieden lang.",
      title: "Tage sind verschieden lang",
      slides: ["Auf dem Merkur dauert ein Tag 176 Erdtage, auf dem Jupiter 9,9 Stunden", "Am Ende könnt ihr erklären, warum Tage verschieden lang sind"],
    },
    {
      claim: "Ein Tag ist nicht dasselbe wie eine Drehung.",
      title: "Ein Tag ist keine Drehung",
      slides: ["Ein Tag ist nicht dasselbe wie eine Drehung", "Die Venus dreht sich rückwärts, deshalb geht die Sonne alle 117 Erdtage auf"],
    },
    {
      claim: "Die Tageslänge hängt von Drehung und Umlauf ab.",
      title: "Der Umlauf zählt mit",
      slides: ["Die Tageslänge hängt von Drehung und Umlauf ab", "Auf Merkur und Venus dauert ein Tag viel länger als auf Erde, Mars und Jupiter", undefined],
    },
    {
      claim: "Eine Frage zeigt, ob ihr es verstanden habt.",
      title: "Ihr könnt es selbst prüfen",
      slides: ["Eine Frage zeigt, ob ihr den Unterschied verstanden habt", "Am längsten dauert ein Tag auf dem Merkur: 176 Erdtage"],
    },
    {
      claim: "Der 24-Stunden-Tag ist eine Eigenschaft der Erde.",
      title: "24 Stunden gelten nur für die Erde",
      slides: ["Der 24-Stunden-Tag ist eine Eigenschaft der Erde, kein Naturgesetz"],
    },
  ],
});

// Give every ghost slide a stable key so slide.add { replace } can address it.
const keys = ["question", "promise", "idea-1", "example-1", "idea-2", "example-2", "check", "answer", "takeaway"];
let k = 0;
for (const sec of outline.sections as { slides: Json[] }[]) for (const s of sec.slides) s.key = keys[k++];

// ── filling: one archetype per kind of evidence ─────────────────────────────

const fill = (replace: string, layout: string, content: Json): Json => ({ op: "slide.add", replace, layout, content });

const fills: Json[] = [
  // evidence "image": no picture available, so a statement carries the surprising contrast
  fill("question", "statement", {
    statement: "Auf dem Merkur dauert ein Tag 176 Erdtage, auf dem Jupiter 9,9 Stunden",
    support: "Gemeint ist die Länge eines Tages von Sonnenaufgang bis Sonnenaufgang.",
  }),
  // evidence "text": the path of the lesson as a chain (with five auto dividers, more text slides would push type F above the 40 % rhythm limit)
  fill("promise", "process", {
    title: "Am Ende könnt ihr erklären, warum Tage verschieden lang sind",
    steps: [
      { label: "Drehung", detail: "Die Venus dreht sich in 243 Erdtagen einmal, rückwärts" },
      { label: "Umlauf", detail: "Ein Merkurjahr dauert 88 Erdtage, ein Merkurtag zwei Merkurjahre" },
      { label: "Vergleich", detail: "Fünf Planeten: von 9,9 Stunden bis 176 Erdtage" },
    ],
  }),
  // evidence "diagram": a chain of boxes and arrows
  fill("idea-1", "process", {
    title: "Ein Tag ist nicht dasselbe wie eine Drehung",
    steps: [
      { label: "Drehung", detail: "Eine Drehung der Venus um sich selbst dauert 243 Erdtage" },
      { label: "Umlauf", detail: "Ein Venusjahr dauert 225 Erdtage" },
      { label: "Tag", detail: "Die Sonne geht auf der Venus alle 117 Erdtage auf" },
    ],
  }),
  // evidence "image": no picture available, so the Venus figures as a chart
  fill("example-1", "chart", {
    title: "Die Venus dreht sich rückwärts, deshalb geht die Sonne alle 117 Erdtage auf",
    unit: "Venus, in Erdtagen",
    chart: {
      type: "bar",
      categories: ["Eine Drehung", "Ein Venusjahr", "Ein Tag"],
      series: [{ name: "Venus", values: [243, 225, 117] }],
      highlight: { category: "Ein Tag" },
      labels: true,
    },
    points: ["Eine Drehung dauert länger als ein Venusjahr.", "Weil sich die Venus rückwärts dreht, geht die Sonne trotzdem alle 117 Erdtage auf."],
    source: NASA,
  }),
  fill("idea-2", "process", {
    title: "Die Tageslänge hängt von Drehung und Umlauf ab",
    steps: [
      { label: "Tag", detail: "Ein Tag auf dem Merkur dauert 176 Erdtage" },
      { label: "Jahr", detail: "Ein Merkurjahr dauert 88 Erdtage" },
      { label: "Ergebnis", detail: "Ein Merkurtag dauert zwei Merkurjahre" },
    ],
  }),
  fill("example-2", "chart", {
    title: "Auf Merkur und Venus dauert ein Tag viel länger als auf Erde, Mars und Jupiter",
    unit: "Länge eines Tages von Sonnenaufgang bis Sonnenaufgang, in Erdtagen",
    chart: {
      type: "column",
      categories: ["Merkur", "Venus", "Erde", "Mars", "Jupiter"],
      series: [{ name: "Tageslänge", values: [176, 117, 1, 1.03, 0.41] }],
      highlight: { category: "Merkur" },
      labels: true,
    },
    points: [
      "Ein Marstag heißt Sol und ist etwa 40 Minuten länger als ein Erdtag.",
      "Jupiter ist elfmal so breit wie die Erde und dreht sich in knapp zehn Stunden einmal um sich selbst.",
    ],
    source: NASA,
  }),
  // the question with three clues; every row carries a fact (a statement here would push text slides above the 40 % rhythm limit)
  fill("check", "table", {
    title: "Auf welchem der fünf Planeten dauert ein Tag am längsten?",
    unit: "Drei Hinweise: Drehung und Umlauf",
    columns: ["Planet", "Hinweis"],
    rows: [["Merkur", "Ein Merkurjahr dauert 88 Erdtage"], ["Venus", "Eine Drehung dauert 243 Erdtage, rückwärts"], ["Jupiter", "Eine Drehung dauert knapp zehn Stunden"]],
    source: NASA,
  }),
  fill("answer", "table", {
    title: "Am längsten dauert ein Tag auf dem Merkur: 176 Erdtage",
    unit: "Länge eines Tages von Sonnenaufgang bis Sonnenaufgang",
    columns: ["Planet", "Tageslänge"],
    rows: [["Merkur", "176 Erdtage"], ["Venus", "117 Erdtage"], ["Erde", "24 Stunden"], ["Mars", "24,7 Stunden"], ["Jupiter", "9,9 Stunden"]],
    source: NASA,
  }),
  // evidence "quote": the takeaway closes the lesson
  fill("takeaway", "closing", {
    title: "Der 24-Stunden-Tag ist eine Eigenschaft der Erde, kein Naturgesetz",
  }),
];

// ── build ───────────────────────────────────────────────────────────────────

const deck = Deck.empty();
const ops: Json[] = [
  {
    op: "deck.create",
    theme: "auto",
    topic: "Schulreferat Astronomie: Wie lang dauert ein Tag auf anderen Planeten?",
    purpose: "lesson",
    title: "Ein Tag dauert nicht überall 24 Stunden",
    author: "Kontor",
    lang: "de-DE",
    mode: "present",
  },
  { op: "deck.outline", ...outline },
  ...fills,
];
const result = await executeAsync(deck, ops, {});
if (!result.ok) {
  console.error(`storyline deck: ${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
  process.exit(1);
}
for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
const findings = lintDeck(deck);
const file = resolve(root, "out", "storyline-lesson-tageslaenge.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
console.log(`${file} (theme ${deck.theme().tokens.name}): ${deck.slides().length} slides, ${findings.length} lint finding(s)`);
for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);
if (findings.some((f) => f.severity !== "info")) process.exitCode = 1;

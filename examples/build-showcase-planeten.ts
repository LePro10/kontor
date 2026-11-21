/**
 * Builds out/showcase-planeten.pptx: the bright counterpart of build-showcase.ts. One deck in the
 * theme "pop" that chains deck.morphStory, deck.morphCarousel, deck.morphTimeline and deck.morphStory.
 * Inside a part the slides are joined by Morph; the parts are joined by a plain fade.
 *
 * Facts, pictures and sentences are the checked ones of build-morph-story.ts and build-morph-deck.ts
 * (NASA Planetary Fact Sheet). No new facts here.
 *
 * Run: pnpm build && node examples/dist/build-showcase-planeten.js   (KONTOR_OFFLINE=1: cache only)
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getTheme } from "@kontor/core";
import { ImageCache, commons } from "@kontor/images";
import { Deck, executeAsync, inspectTitles, lintDeck } from "@kontor/pptx";

type Json = Record<string, unknown>;

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}
const root = repoRoot();
const cache = new ImageCache(resolve(root, ".tmp/images-cache"));
const images = process.env.KONTOR_OFFLINE ? [] : [commons()];
const wc = (id: string) => ({ provider: "commons", id });
const theme = getTheme("pop") ? "pop" : "swiss";

const NASA = "NASA Planetary Fact Sheet, abgerufen am 21.11.2026";

interface Planet { id: string; label: string; days: number; dayLabel: string; headline: string; text: string; picture: string; alt: string; shape: "cutout" | "circle" }
// Sorted from the shortest to the longest day (sunrise to sunrise).
const PLANETS: Planet[] = [
  { id: "jupiter", label: "Jupiter", days: 0.41, dayLabel: "9,9 Std.", headline: "Der größte hat den kürzesten Tag", text: "Jupiter ist elfmal so breit wie die Erde und dreht sich trotzdem in knapp zehn Stunden einmal um sich selbst.", picture: "11683290", alt: "Jupiter mit dem Großen Roten Fleck", shape: "cutout" },
  { id: "erde", label: "Erde", days: 1, dayLabel: "24 Std.", headline: "Die Erde ist unser Maßstab", text: "Unser Maßstab: 24 Stunden von Mittag bis Mittag.", picture: "10548723", alt: "Die Erde, fotografiert von der Besatzung von Apollo 17", shape: "cutout" },
  { id: "mars", label: "Mars", days: 1.03, dayLabel: "24,7 Std.", headline: "Ein Marstag heißt Sol", text: "Ein Marstag heißt Sol. Er ist nur etwa 40 Minuten länger als unser Tag.", picture: "162407400", alt: "Der Mars, Darstellung mit transparentem Hintergrund", shape: "cutout" },
  { id: "venus", label: "Venus", days: 117, dayLabel: "117 Tage", headline: "Die Venus dreht sich rückwärts", text: "Die Venus dreht sich extrem langsam, und zwar rückwärts.", picture: "63393150", alt: "Globus der Venus", shape: "cutout" },
  { id: "merkur", label: "Merkur", days: 176, dayLabel: "176 Tage", headline: "Ein Merkurtag dauert zwei Merkurjahre", text: "Auf dem Merkur vergehen zwei Jahre, bis die Sonne wieder aufgeht.", picture: "39103243", alt: "Merkur in verstärkten Farben, Aufnahme der Sonde MESSENGER", shape: "circle" },
];

// A fresh list per op: executeAsync resolves the picture references in place.
const items = () => PLANETS.map((p) => ({ id: p.id, label: p.label, value: p.days, valueLabel: p.dayLabel, text: p.text, image: wc(p.picture), alt: p.alt, imageShape: p.shape }));

const ops: Json[] = [
  { op: "deck.create", theme, title: "Wie lang dauert ein Tag?", author: "Kontor", lang: "de-DE", mode: "present" },

  // 1 - the stage: cover, line-up, two planets in the spotlight
  {
    op: "deck.morphStory", look: "bold", language: "de", keyPrefix: "a", credits: false, items: items(),
    scenes: [
      { kind: "cover", title: "Wie lang dauert ein Tag?", subtitle: "Fünf Planeten. Ihre Tage sind sehr verschieden.", hero: "erde", notes: "Gleich stehen alle fünf nebeneinander." },
      { kind: "lineup", title: "Fünf Planeten, fünf Tageslängen", text: "Länge eines Tages von Sonnenaufgang bis Sonnenaufgang." },
      { kind: "spotlight", item: "erde", title: "Die Erde ist unser Maßstab", text: "Daran messen wir hier alle anderen Tage.", fact: { value: "24 Std.", label: "von Mittag bis Mittag" } },
      { kind: "spotlight", item: "venus", title: "Die Venus dreht sich rückwärts", text: "Eine Drehung dauert länger als ein ganzes Venusjahr. Weil sie rückwärts dreht, geht die Sonne trotzdem alle 117 Tage auf.", fact: { value: "243 Erdtage", label: "braucht die Venus für eine einzige Drehung um sich selbst" } },
    ],
  },

  // 2 - the carousel: one planet after the other moves into the middle
  { op: "deck.morphCarousel", keyPrefix: "car", credits: false, title: "Jeder Planet hat seinen eigenen Tag", cards: PLANETS.map((p) => ({ id: p.id, label: p.label, text: p.text, image: wc(p.picture), alt: p.alt })) },
  { op: "slide.setTransition", slide: "car-01", type: "fade" },

  // 3 - the track: from the shortest to the longest day
  { op: "deck.morphTimeline", keyPrefix: "tl", title: "Vom kürzesten zum längsten Tag", stations: PLANETS.map((p) => ({ id: p.id, when: p.dayLabel, label: p.headline, text: p.text })) },
  { op: "slide.setTransition", slide: "tl-01", type: "fade" },

  // 4 - the end: Mercury, the day lengths as bars, the last sentence
  {
    op: "deck.morphStory", look: "bold", language: "de", keyPrefix: "z", credits: false, items: items(),
    scenes: [
      { kind: "spotlight", item: "merkur", title: "Auf dem Merkur dauert ein Tag länger als ein Jahr", text: "Ein Tag auf dem Merkur dauert 176 Erdtage, ein Merkurjahr nur 88.", fact: { value: "2 Jahre", label: "bis die Sonne wieder aufgeht" } },
      { kind: "bars", title: "Ein Tag: zehn Stunden bis zwei Jahre", unit: "Erdtage", source: NASA, highlight: "merkur", notes: "Länge eines Tages von Sonnenaufgang bis Sonnenaufgang, in Erdtagen." },
      { kind: "closing", title: "Unser 24-Stunden-Tag ist eine Eigenschaft der Erde", text: "Kein Naturgesetz." },
    ],
  },
  { op: "slide.setTransition", slide: "z-01", type: "fade" },

  { op: "deck.addCredits" },
];

const deck = Deck.empty();
const result = await executeAsync(deck, ops, { images, cache });
if (!result.ok) {
  console.error(`showcase: ${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
  process.exit(1);
}
for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
const findings = lintDeck(deck);
const file = resolve(root, "out/showcase-planeten.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
const count = (s: string) => findings.filter((f) => f.severity === s).length;
console.log(`${file} (${theme}): ${deck.slides().length} slides, lint: ${count("error")} error(s), ${count("warning")} warning(s), ${count("info")} info`);
for (const f of findings) if (f.severity !== "info") console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);

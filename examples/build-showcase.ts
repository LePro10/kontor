/**
 * Builds out/showcase-abtauchen.pptx: one deck that uses every Morph op of Kontor in a row
 * (deck.morphStory, deck.morphTimeline, deck.morphGallery, deck.morphAccordion, deck.morphStory).
 * Inside a part the slides are joined by Morph; the parts are joined by a plain fade.
 *
 * Facts, pictures and sentences are the checked ones of build-morph-story.ts and
 * build-morph-cinematic.ts (NOAA, MBARI). No new facts here.
 *
 * Run: pnpm build && node examples/dist/build-showcase.js   (KONTOR_OFFLINE=1: cache only)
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
const theme = getTheme("noir") ? "noir" : "midnight";

const NOAA = "NOAA Ocean Service, NOAA Ocean Exploration, MBARI (abgerufen am 21.11.2026)";

interface Station { id: string; label: string; detail: string; depth: number; depthLabel: string; headline: string; text: string; picture: string; alt: string }
const STATIONS: Station[] = [
  { id: "sonne", label: "Sonnenlichtzone", detail: "bis 200 m", depth: 200, depthLabel: "200 m", headline: "Hier endet das Licht für Pflanzen", text: "Unterhalb von 200 Metern reicht das Licht nicht mehr für Photosynthese.", picture: "109676311", alt: "Suppenschildkröte im flachen, hellen Wasser" },
  { id: "daemmerung", label: "Dämmerungszone", detail: "bis 1.000 m", depth: 1000, depthLabel: "1.000 m", headline: "Danach kommt kein Sonnenlicht mehr an", text: "Messbar ist Licht bis etwa 1.000 Meter. Darunter ist es völlig dunkel.", picture: "168211689", alt: "Staatsqualle (Siphonophore) vor Puerto Rico, Aufnahme der NOAA" },
  { id: "tiefsee", label: "Tiefsee", detail: "4.000 m", depth: 4000, depthLabel: "4.000 m", headline: "Auch hier lebt noch etwas", text: "Dumbo-Kraken wurden noch in 4.000 Metern Tiefe gefunden.", picture: "58606603", alt: "Dumbo-Krake, Aufnahme von NOAA Okeanos Explorer" },
  { id: "grund", label: "Challengertief", detail: "10.935 m", depth: 10935, depthLabel: "10.935 m", headline: "1960 kamen zwei Menschen hier an", text: "Jacques Piccard und Don Walsh erreichten am 23. Januar 1960 mit dem Tauchboot Trieste den Grund.", picture: "209622", alt: "Das Tauchboot Trieste" },
];

// A fresh list per op: executeAsync resolves the picture references in place.
const items = () => STATIONS.map((s) => ({ id: s.id, label: s.label, detail: s.detail, value: s.depth, valueLabel: s.depthLabel, text: s.text, image: wc(s.picture), alt: s.alt, imageShape: "card" }));
const ids = STATIONS.map((s) => s.id);

const ops: Json[] = [
  { op: "deck.create", theme, title: "Elf Kilometer nach unten", author: "Kontor", lang: "de-DE", mode: "present" },

  // 1 - the stage: cover, line-up, the focus frame walks over the cards
  {
    op: "deck.morphStory", look: "cinematic", language: "de", keyPrefix: "a", credits: false, items: items(),
    scenes: [
      { kind: "cover", title: "Elf Kilometer nach unten", subtitle: "Abtauchen bis zum tiefsten Punkt der Meere. Wir fahren hinunter.", hero: "sonne", notes: "Start an der Oberfläche." },
      { kind: "lineup", title: "Vier Stationen auf dem Weg nach unten" },
      { kind: "cards", title: "Vier Stationen auf dem Weg nach unten", focus: ids },
    ],
  },

  // 2 - the track: one station after the other
  { op: "deck.morphTimeline", keyPrefix: "tl", title: "Elf Kilometer bis zum tiefsten Punkt der Meere", stations: STATIONS.map((s) => ({ id: s.id, when: s.depthLabel, label: s.headline, text: s.text })) },
  { op: "slide.setTransition", slide: "tl-01", type: "fade" },

  // 3 - the camera: every picture once in full
  { op: "deck.morphGallery", keyPrefix: "gal", credits: false, title: "Abtauchen bis zum tiefsten Punkt der Meere", pictures: STATIONS.map((s) => ({ id: s.id, image: wc(s.picture), alt: s.alt, caption: s.text })) },
  { op: "slide.setTransition", slide: "gal-01", type: "fade" },

  // 4 - the accordion: the same four stations to read
  { op: "deck.morphAccordion", keyPrefix: "acc", credits: false, title: "Die ganze Strecke auf einen Blick", panels: STATIONS.map((s) => ({ id: s.id, label: s.label, text: s.text, image: wc(s.picture), alt: s.alt })) },
  { op: "slide.setTransition", slide: "acc-01", type: "fade" },

  // 5 - the end: the deepest point, the depths as bars, the last sentence
  {
    op: "deck.morphStory", look: "cinematic", language: "de", keyPrefix: "z", credits: false, items: items(),
    scenes: [
      { kind: "spotlight", item: "grund", title: "1960 kamen zwei Menschen hier an", fact: { value: "10.935 m", label: "Challengertief" } },
      { kind: "bars", title: "Elf Kilometer Wasser, fast alles davon dunkel", unit: "m", source: NOAA, highlight: "grund" },
      { kind: "closing", title: "Elf Kilometer Wasser, fast alles davon dunkel" },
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
const file = resolve(root, "out/showcase-abtauchen.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
const count = (s: string) => findings.filter((f) => f.severity === s).length;
console.log(`${file} (${theme}): ${deck.slides().length} slides, lint: ${count("error")} error(s), ${count("warning")} warning(s), ${count("info")} info`);
for (const f of findings) if (f.severity !== "info") console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);

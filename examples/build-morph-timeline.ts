/**
 * Builds out/story-abtauchen-zeitleiste.pptx with the Morph timeline (op `deck.morphTimeline`):
 * one track, four stations of the dive, the view travels from station to station.
 *
 * The facts and headings are the ones of build-morph-story.ts and build-morph-cinematic.ts (NOAA, MBARI; checked there). No new facts here.
 *
 * Run: pnpm build && node examples/dist/build-morph-timeline.js
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getTheme } from "@kontor/core";
import { Deck, execute, inspectTitles, lintDeck } from "@kontor/pptx";

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}
const root = repoRoot();
const theme = getTheme("noir") ? "noir" : "midnight";

const ops = [
  { op: "deck.create", theme, title: "Abtauchen", author: "Kontor", lang: "de-DE", mode: "present" },
  {
    op: "deck.morphTimeline",
    title: "Vier Stationen auf dem Weg nach unten",
    stations: [
      { id: "sonne", when: "200 m", label: "Hier endet das Licht für Pflanzen", text: "Unterhalb von 200 Metern reicht das Licht nicht mehr für Photosynthese." },
      { id: "daemmerung", when: "1.000 m", label: "Danach kommt kein Sonnenlicht mehr an", text: "Messbar ist Licht bis etwa 1.000 Meter. Darunter ist es völlig dunkel." },
      { id: "tiefsee", when: "4.000 m", label: "Auch hier lebt noch etwas", text: "Dumbo-Kraken wurden noch in 4.000 Metern Tiefe gefunden." },
      { id: "grund", when: "10.935 m", label: "1960 kamen zwei Menschen hier an", text: "Jacques Piccard und Don Walsh erreichten am 23. Januar 1960 mit dem Tauchboot Trieste den Grund." },
    ],
  },
];

const deck = Deck.empty();
const result = execute(deck, ops);
if (!result.ok) throw new Error(`${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
const findings = lintDeck(deck);
const file = resolve(root, "out/story-abtauchen-zeitleiste.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
console.log(`${file} (${theme}): ${deck.slides().length} slides, ${findings.length} lint finding(s)`);
for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);

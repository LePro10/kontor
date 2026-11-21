/**
 * Builds out/story-abtauchen-akkordeon.pptx with the op `deck.morphAccordion`: four stations of a
 * dive as bars that open one after the other. Facts and pictures are the checked ones of
 * build-morph-story.ts (NOAA, MBARI; see build-morph-cinematic.ts). No new facts here.
 *
 * Run: pnpm build && node examples/dist/build-morph-accordion.js   (KONTOR_OFFLINE=1: cache only)
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getTheme } from "@kontor/core";
import { ImageCache, commons } from "@kontor/images";
import { Deck, executeAsync, inspectTitles, lintDeck } from "@kontor/pptx";

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}
const root = repoRoot();
const cache = new ImageCache(resolve(root, ".tmp/images-cache"));
const images = process.env.KONTOR_OFFLINE ? [] : [commons()];
const wc = (id: string) => ({ provider: "commons", id });

const accordion = {
  op: "deck.morphAccordion",
  title: "Vier Stationen auf dem Weg nach unten",
  panels: [
    { id: "sonne", label: "Sonnenlichtzone", text: "Unterhalb von 200 Metern reicht das Licht nicht mehr für Photosynthese.", image: wc("109676311"), alt: "Suppenschildkröte im flachen, hellen Wasser" },
    { id: "daemmerung", label: "Dämmerungszone", text: "Messbar ist Licht bis etwa 1.000 Meter. Darunter ist es völlig dunkel.", image: wc("168211689"), alt: "Staatsqualle (Siphonophore) vor Puerto Rico, Aufnahme der NOAA" },
    { id: "tiefsee", label: "Tiefsee", text: "Dumbo-Kraken wurden noch in 4.000 Metern Tiefe gefunden.", image: wc("58606603"), alt: "Dumbo-Krake, Aufnahme von NOAA Okeanos Explorer" },
    { id: "grund", label: "Challengertief", text: "Jacques Piccard und Don Walsh erreichten am 23. Januar 1960 mit dem Tauchboot Trieste den Grund.", image: wc("209622"), alt: "Das Tauchboot Trieste" },
  ],
};

const theme = ["noir", "midnight"].find((n) => getTheme(n)) ?? "midnight";
const deck = Deck.empty();
const result = await executeAsync(deck, [{ op: "deck.create", theme, title: "Abtauchen", author: "Kontor", lang: "de-DE", mode: "present" }, accordion], { images, cache });
if (!result.ok) throw new Error(`${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
const findings = lintDeck(deck);
const file = resolve(root, "out/story-abtauchen-akkordeon.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
console.log(`${file} (${theme}): ${deck.slides().length} slides, ${findings.length} lint finding(s)`);
for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);

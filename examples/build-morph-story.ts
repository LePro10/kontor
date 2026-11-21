/**
 * Builds the story-*.pptx decks in out/ with the Morph story engine (op `deck.morphStory`).
 * The point of this script: one description of a story, any theme. The planets story is built in
 * three themes and looks; two more topics show the engine without figures and without pictures.
 *
 * All facts are taken from the hand-built showcase scripts, where they were checked against
 * their sources (NASA Planetary Fact Sheet; Dieter Rams; NOAA, MBARI). No new facts here.
 *
 * Run: pnpm build && node examples/dist/build-morph-story.js   (KONTOR_OFFLINE=1: cache only)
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
/** First registered theme of the list, so the script also runs on a build without the newer themes. */
const theme = (...names: string[]) => names.find((n) => getTheme(n)) ?? "swiss";

// ── story 1: planets (figures and pictures) ─────────────────────────────────

const NASA = "NASA Planetary Fact Sheet, abgerufen am 21.11.2026";
const planets = (look: "bold" | "minimal" | "cinematic", withPictures: boolean): Json => {
  const pic = (id: string, alt: string, shape: "cutout" | "circle" = "cutout") => (withPictures ? { image: wc(id), alt, imageShape: shape } : {});
  return {
    op: "deck.morphStory",
    look,
    language: "de",
    items: [
      { id: "merkur", label: "Merkur", value: 176, valueLabel: "176 Tage", text: "Auf dem Merkur vergehen zwei Jahre, bis die Sonne wieder aufgeht.", ...pic("39103243", "Merkur in verstärkten Farben, Aufnahme der Sonde MESSENGER", "circle") },
      { id: "venus", label: "Venus", value: 117, valueLabel: "117 Tage", text: "Die Venus dreht sich extrem langsam, und zwar rückwärts.", ...pic("63393150", "Globus der Venus") },
      { id: "erde", label: "Erde", value: 1, valueLabel: "24 Std.", text: "Daran messen wir hier alle anderen Tage.", ...pic("10548723", "Die Erde, fotografiert von der Besatzung von Apollo 17") },
      { id: "mars", label: "Mars", value: 1.03, valueLabel: "24,7 Std.", text: "Ein Marstag heißt Sol. Er ist nur etwa 40 Minuten länger als unser Tag.", ...pic("162407400", "Der Mars, Darstellung mit transparentem Hintergrund") },
      { id: "jupiter", label: "Jupiter", value: 0.41, valueLabel: "9,9 Std.", text: "Jupiter ist elfmal so breit wie die Erde und dreht sich trotzdem in knapp zehn Stunden einmal um sich selbst.", ...pic("11683290", "Jupiter mit dem Großen Roten Fleck") },
    ],
    scenes: [
      { kind: "cover", title: "Wie lang dauert ein Tag?", subtitle: "Fünf Planeten. Ihre Tage sind sehr verschieden.", hero: "erde", notes: "Gleich stehen alle fünf nebeneinander." },
      { kind: "lineup", title: "Fünf Planeten, fünf Tageslängen", text: "Länge eines Tages von Sonnenaufgang bis Sonnenaufgang.", notes: "Alle fünf Planeten in einer Reihe. Gleich fliegen wir zur Erde." },
      { kind: "spotlight", item: "erde", title: "Die Erde ist unser Maßstab", fact: { value: "24 Std.", label: "von Mittag bis Mittag" }, notes: "Unser Maßstab: 24 Stunden von Mittag bis Mittag." },
      { kind: "spotlight", item: "jupiter", title: "Der größte der fünf hat den kürzesten Tag", fact: { value: "9,9 Std.", label: "dauert ein Tag auf dem Jupiter" }, notes: "Jupiter ist elfmal so breit wie die Erde und dreht sich trotzdem in knapp zehn Stunden einmal um sich selbst." },
      { kind: "spotlight", item: "venus", title: "Die Venus dreht sich rückwärts", fact: { value: "243 Erdtage", label: "braucht die Venus für eine einzige Drehung um sich selbst" }, text: "Eine Drehung dauert länger als ein ganzes Venusjahr. Weil sie rückwärts dreht, geht die Sonne trotzdem alle 117 Tage auf.", notes: "243 zu 225 Erdtagen: Die Drehung dauert 108 Prozent eines Venusjahres." },
      { kind: "spotlight", item: "merkur", title: "Auf dem Merkur dauert ein Tag länger als ein Jahr", text: "Ein Tag auf dem Merkur dauert 176 Erdtage, ein Merkurjahr nur 88.", fact: { value: "2 Jahre", label: "bis die Sonne wieder aufgeht" }, notes: "Ein Tag auf dem Merkur: 176 Erdtage. Ein Merkurjahr: 88 Erdtage." },
      { kind: "bars", title: "Ein Tag: zehn Stunden bis zwei Jahre", unit: "Erdtage", source: NASA, highlight: "merkur", notes: "Länge eines Tages von Sonnenaufgang bis Sonnenaufgang, in Erdtagen." },
      { kind: "closing", title: "Unser 24-Stunden-Tag ist eine Eigenschaft der Erde", text: "Kein Naturgesetz.", notes: "Unser 24-Stunden-Tag ist eine Eigenschaft der Erde, kein Naturgesetz." },
    ],
  };
};

// ── story 2: Rams (no pictures, no figures) ─────────────────────────────────

const rams: Json = {
  op: "deck.morphStory",
  look: "minimal",
  language: "de",
  items: [
    { id: "innovativ", label: "innovativ" },
    { id: "brauchbar", label: "brauchbar" },
    { id: "aesthetisch", label: "ästhetisch" },
    { id: "verstaendlich", label: "verständlich" },
    { id: "ehrlich", label: "ehrlich" },
    { id: "langlebig", label: "langlebig" },
  ],
  scenes: [
    { kind: "cover", title: "Zehn Thesen für gutes Design", subtitle: "Dieter Rams" },
    { kind: "lineup", title: "Sechs der zehn Thesen", text: "Dieter Rams, Zehn Thesen für gutes Design" },
    { kind: "spotlight", item: "innovativ", title: "Gutes Design ist innovativ." },
    { kind: "spotlight", item: "brauchbar", title: "Gutes Design macht ein Produkt brauchbar." },
    { kind: "spotlight", item: "verstaendlich", title: "Gutes Design macht ein Produkt verständlich." },
    { kind: "spotlight", item: "ehrlich", title: "Gutes Design ist ehrlich." },
    { kind: "spotlight", item: "langlebig", title: "Gutes Design ist langlebig." },
    { kind: "statement", text: "Gutes Design ist so wenig Design wie möglich.", emphasis: "so wenig Design wie möglich" },
    { kind: "closing", title: "Zehn Thesen für gutes Design", text: "Dieter Rams" },
  ],
};

// ── story 3: the dive (pictures, depths as figures) ─────────────────────────

const NOAA = "NOAA Ocean Service, NOAA Ocean Exploration, MBARI (abgerufen am 21.11.2026)";
const dive: Json = {
  op: "deck.morphStory",
  look: "cinematic",
  language: "de",
  items: [
    { id: "sonne", label: "Sonnenlichtzone", detail: "bis 200 m", value: 200, valueLabel: "200 m", text: "Unterhalb von 200 Metern reicht das Licht nicht mehr für Photosynthese.", image: wc("109676311"), alt: "Suppenschildkröte im flachen, hellen Wasser", imageShape: "card" },
    { id: "daemmerung", label: "Dämmerungszone", detail: "bis 1.000 m", value: 1000, valueLabel: "1.000 m", text: "Messbar ist Licht bis etwa 1.000 Meter. Darunter ist es völlig dunkel.", image: wc("168211689"), alt: "Staatsqualle (Siphonophore) vor Puerto Rico, Aufnahme der NOAA", imageShape: "card" },
    { id: "tiefsee", label: "Tiefsee", detail: "4.000 m", value: 4000, valueLabel: "4.000 m", text: "Dumbo-Kraken wurden noch in 4.000 Metern Tiefe gefunden.", image: wc("58606603"), alt: "Dumbo-Krake, Aufnahme von NOAA Okeanos Explorer", imageShape: "card" },
    { id: "grund", label: "Challengertief", detail: "10.935 m", value: 10935, valueLabel: "10.935 m", text: "Jacques Piccard und Don Walsh erreichten am 23. Januar 1960 mit dem Tauchboot Trieste den Grund.", image: wc("209622"), alt: "Das Tauchboot Trieste", imageShape: "card" },
  ],
  scenes: [
    { kind: "cover", title: "Elf Kilometer nach unten", subtitle: "Abtauchen bis zum tiefsten Punkt der Meere. Wir fahren hinunter.", hero: "sonne" },
    { kind: "lineup", title: "Vier Stationen auf dem Weg nach unten" },
    { kind: "cards", title: "Vier Stationen auf dem Weg nach unten", focus: ["sonne", "daemmerung", "tiefsee", "grund"] },
    { kind: "spotlight", item: "grund", title: "1960 kamen zwei Menschen hier an", fact: { value: "10.935 m", label: "Challengertief" } },
    { kind: "bars", title: "Elf Kilometer Wasser, fast alles davon dunkel", unit: "m", source: NOAA, highlight: "grund" },
    { kind: "closing", title: "Elf Kilometer Wasser, fast alles davon dunkel" },
  ],
};

// ── build ───────────────────────────────────────────────────────────────────

interface Build { file: string; theme: string; title: string; story: Json }
const builds: Build[] = [
  { file: "story-planeten-pop.pptx", theme: theme("pop", "swiss"), title: "Wie lang dauert ein Tag?", story: planets("bold", true) },
  { file: "story-planeten-noir.pptx", theme: theme("noir", "midnight"), title: "Wie lang dauert ein Tag?", story: planets("cinematic", true) },
  { file: "story-planeten-swiss.pptx", theme: "swiss", title: "Wie lang dauert ein Tag?", story: planets("minimal", false) },
  { file: "story-rams-atelier.pptx", theme: theme("atelier", "editorial"), title: "Zehn Thesen für gutes Design", story: rams },
  { file: "story-abtauchen-noir.pptx", theme: theme("noir", "stage"), title: "Abtauchen", story: dive },
];

const only = process.argv[2];
let bad = 0;
for (const b of builds) {
  if (only && !b.file.includes(only)) continue;
  const deck = Deck.empty();
  const ops: Json[] = [{ op: "deck.create", theme: b.theme, title: b.title, author: "Kontor", lang: "de-DE", mode: "present" }, b.story];
  const result = await executeAsync(deck, ops, { images, cache });
  if (!result.ok) {
    bad++;
    console.error(`${b.file}: ${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
    continue;
  }
  for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
  const findings = lintDeck(deck);
  const file = resolve(root, "out", b.file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, deck.save());
  console.log(`${file} (${b.theme}): ${deck.slides().length} slides, ${findings.length} lint finding(s)`);
  for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
  for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);
}
if (bad) process.exitCode = 1;

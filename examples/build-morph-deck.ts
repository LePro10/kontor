/**
 * Builds out/morph-planeten.pptx - a showcase deck in the style of the "viral Morph slides"
 * (diagonal colour band behind a cut-out object, a data slide where the object is the chart,
 * dark character cards where one card is in focus). Original subject, real pictures (NASA, public
 * domain, via Wikimedia Commons; the Mars picture is a CC0 upload without a named mission), real figures
 * (NASA Planetary Fact Sheet; probe facts checked on science.nasa.gov/mission/*, 2026-11-21).
 *
 * Every slide states the full position of every moving object. A shape that is not visible on a
 * slide but visible on a neighbour is parked just off the slide, so Morph flies it in or out
 * instead of fading it. Shapes are always added in the same order, so the z-order stays stable.
 *
 * Run: pnpm build && node examples/dist/build-morph-deck.js
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ImageCache, commons } from "@kontor/images";
import { Deck, executeAsync, inspectTitles, lintDeck } from "@kontor/pptx";

type Op = Record<string, unknown>;
interface Box { x: number; y: number; w: number; h: number; rotation?: number }

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}
const root = repoRoot();
const cache = new ImageCache(resolve(root, ".tmp/images-cache"));
const images = process.env.KONTOR_OFFLINE ? [] : [commons()];
const wc = (id: string) => ({ provider: "commons", id });

// ── look ────────────────────────────────────────────────────────────────────

const INK = "#0A0A0C";
const WHITE = "#FFFFFF";
const DISPLAY = "Arial Black";
const SOURCE = "Quelle: NASA Planetary Fact Sheet, abgerufen am 21.11.2026";

const COLOR = { erde: "#2563EB", mars: "#C2410C", jupiter: "#D6A15A", venus: "#E9C46A", merkur: "#7C8595", crew: "#0E1630" };

// ── objects that move ───────────────────────────────────────────────────────

type Planet = "merkur" | "venus" | "erde" | "mars" | "jupiter";
const PLANETS: Planet[] = ["merkur", "venus", "erde", "mars", "jupiter"];
const PICTURE: Record<Planet, { src: unknown; alt: string; geometry?: string }> = {
  merkur: { src: wc("39103243"), alt: "Merkur in verstärkten Farben, Aufnahme der Sonde MESSENGER", geometry: "ellipse" },
  venus: { src: wc("63393150"), alt: "Globus der Venus" },
  erde: { src: wc("10548723"), alt: "Die Erde, fotografiert von der Besatzung von Apollo 17" },
  mars: { src: wc("162407400"), alt: "Der Mars, Darstellung mit transparentem Hintergrund" },
  jupiter: { src: wc("11683290"), alt: "Jupiter mit dem Großen Roten Fleck" },
};

// Line-up to scale: real diameters in km (NASA fact sheet), Jupiter's disc drawn 310 pt wide.
const DIAMETER: Record<Planet, number> = { merkur: 4879, venus: 12104, erde: 12756, mars: 6792, jupiter: 142984 };
const LINE_Y = 310;
const LINE_X: Record<Planet, number> = { merkur: 120, venus: 205, erde: 300, mars: 392, jupiter: 720 };
// Share of the picture width that the planet's disc fills (measured on the cached files), so the discs - not the frames - are to scale.
const DISC: Record<Planet, number> = { merkur: 0.975, venus: 0.901, erde: 0.958, mars: 0.939, jupiter: 0.871 };
function lineup(p: Planet): Box {
  const d = ((DIAMETER[p] / DIAMETER.jupiter) * 310) / DISC[p];
  return { x: LINE_X[p] - d / 2, y: LINE_Y - d / 2, w: d, h: d };
}
const sq = (x: number, y: number, d: number): Box => ({ x, y, w: d, h: d });

// Scene 1 hero spot and the exits on both sides.
const HERO = sq(520, 36, 360);
const BIG = sq(500, 16, 390);
const OFF_LEFT = (b: Box): Box => ({ ...b, x: -b.w - 60 });
const OFF_RIGHT = (b: Box): Box => ({ ...b, x: 960 + 60 });
const OFF_BELOW = (b: Box): Box => ({ ...b, y: 540 + 60 });

// Scene 2: the planet sits half over the left edge.
const SIDE = sq(-175, 20, 500);

// The colour band: one rectangle that is a thin orbit line, a diagonal band, a side panel and finally the whole background.
const band = (rotation: number, h: number): Box => ({ x: 480 - 700, y: 270 - h / 2, w: 1400, h, rotation });
const PANEL: Box = { x: 0, y: 0, w: 330, h: 540, rotation: 0 };
const FULL: Box = { x: 0, y: 0, w: 960, h: 540, rotation: 0 };
const LINE: Box = { x: 0, y: LINE_Y - 1, w: 960, h: 2, rotation: 0 };

// Scene 2 bars: 243 Erdtage = 480 pt.
const BAR_X = 400;
const barW = (days: number) => (days / 243) * 480;

// Scene 3 cards.
type Probe = "messenger" | "magellan" | "viking" | "juno";
const PROBES: Probe[] = ["messenger", "magellan", "viking", "juno"];
const PROBE: Record<Probe, { src: unknown; alt: string; name: string; when: string; text: string }> = {
  messenger: { src: wc("12792216"), alt: "Die Sonde MESSENGER am Merkur, künstlerische Darstellung der NASA", name: "MESSENGER", when: "Merkur, 2011 bis 2015", text: "Die erste Sonde, die den Merkur umkreiste. Sie hat ihn vollständig kartiert." },
  magellan: { src: wc("328737"), alt: "Magellan wird 1989 aus der Ladebucht der Raumfähre Atlantis ausgesetzt", name: "Magellan", when: "Venus, 1990 bis 1994", text: "Sah mit Radar durch die geschlossene Wolkendecke und kartierte 98 Prozent der Oberfläche der Venus." },
  viking: { src: wc("16402470"), alt: "Der Viking-Lander, Darstellung der NASA", name: "Viking 1", when: "Mars, 1976 bis 1982", text: "Der Lander funkte mehr als sechs Jahre lang Bilder von der Marsoberfläche zur Erde." },
  juno: { src: wc("12595607"), alt: "Die Sonde Juno vor Jupiter, künstlerische Darstellung der NASA", name: "Juno", when: "Jupiter, Ankunft 2016", text: "Die erste Sonde, die über beide Pole des Jupiter flog. Sie vermisst sein Inneres." },
};
const CARD = { y: 140, w: 112, h: 270, active: { w: 196, h: 330 }, gap: 14, x0: 56 };
function cards(active: Probe): Record<Probe, Box> {
  const out = {} as Record<Probe, Box>;
  let x = CARD.x0;
  for (const p of PROBES) {
    const on = p === active;
    const w = on ? CARD.active.w : CARD.w;
    const h = on ? CARD.active.h : CARD.h;
    out[p] = { x, y: on ? CARD.y - 30 : CARD.y, w, h };
    x += w + CARD.gap;
  }
  return out;
}
const CARDS_BELOW = (p: Probe): Box => OFF_BELOW(cards("messenger")[p]);

// ── one slide = one state ───────────────────────────────────────────────────

interface Text { id: string; text: string; box: Box; size: number; font?: string; color?: string; align?: string; title?: boolean; morph?: boolean; bold?: boolean; lineHeight?: number }
interface State {
  key: string;
  bg?: string;
  band: Box & { color: string; alpha?: number };
  planets: Partial<Record<Planet, Box>>;
  bars?: { a: Box; b: Box; color: string };
  probes?: { boxes: Record<Probe, Box>; active?: Probe };
  texts: Text[];
  morph?: number;
  notes: string;
}

function slideOps(s: State): Op[] {
  const ops: Op[] = [{ op: "slide.add", key: s.key, layout: "blank", content: {}, background: s.bg ?? INK, notes: s.notes }];
  const on = { slide: s.key };
  const { color, alpha, ...bandBox } = s.band;
  ops.push({ op: "shape.addShape", ...on, id: "band", morphKey: "band", geometry: "rect", ...bandBox, fill: alpha === undefined ? color : { color, alpha }, line: "none" });
  if (s.bars) {
    ops.push({ op: "shape.addShape", ...on, id: "bar-a", morphKey: "bar-a", geometry: "rect", ...s.bars.a, fill: s.bars.color, line: "none" });
    ops.push({ op: "shape.addShape", ...on, id: "bar-b", morphKey: "bar-b", geometry: "rect", ...s.bars.b, fill: { color: WHITE, alpha: 0.35 }, line: "none" });
  }
  if (s.probes) {
    for (const p of PROBES) {
      const b = s.probes.boxes[p];
      ops.push({ op: "shape.addImage", ...on, id: `card-${p}`, morphKey: `card-${p}`, src: PROBE[p].src, alt: PROBE[p].alt, ...b, fit: "cover", geometry: "roundRect", radius: 14, treatment: "natural" });
      ops.push({ op: "shape.addShape", ...on, id: `dim-${p}`, morphKey: `dim-${p}`, geometry: "roundRect", radius: 14, ...b, fill: { color: COLOR.crew, alpha: p === s.probes.active ? 0 : 0.6 }, line: "none" });
    }
    const a = s.probes.active;
    const fb = a ? s.probes.boxes[a] : OFF_BELOW(s.probes.boxes.messenger);
    ops.push({ op: "shape.addShape", ...on, id: "focus", morphKey: "focus", geometry: "roundRect", radius: 16, x: fb.x - 5, y: fb.y - 5, w: fb.w + 10, h: fb.h + 10, fill: "none", line: { color: WHITE, width: 2.5 } });
  }
  for (const p of PLANETS) {
    const b = s.planets[p];
    if (!b) continue;
    const pic = PICTURE[p];
    ops.push({ op: "shape.addImage", ...on, id: `planet-${p}`, morphKey: `planet-${p}`, src: pic.src, alt: pic.alt, ...b, fit: "cover", treatment: "natural", ...(pic.geometry ? { geometry: pic.geometry } : {}) });
  }
  for (const t of s.texts) {
    ops.push({
      op: "shape.addText", ...on, ...(t.morph ? { id: `text-${t.id}`, morphKey: `text-${t.id}` } : { id: `${s.key}.${t.id}` }), ...(t.title ? { placeholder: "title" } : {}),
      text: t.text, ...t.box, size: t.size, font: t.font ?? "Arial", color: t.color ?? WHITE, align: t.align ?? "left", bold: t.bold ?? false,
      lineHeight: t.lineHeight ?? (t.font === DISPLAY ? 1 : 1.1), inset: 0, autofit: "none", valign: "top",
    });
  }
  if (s.morph) ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: s.morph });
  return ops;
}

// ── the slides ──────────────────────────────────────────────────────────────

const name = (text: string, color = WHITE): Text => ({ id: "name", text, box: { x: 56, y: 34, w: 520, h: 128 }, size: 88, font: DISPLAY, color, title: true, morph: true });
const heroStat = (stat: string, line: string): Text[] => [
  { id: "stat", text: stat, box: { x: 500, y: 408, w: 404, h: 64 }, size: 44, font: DISPLAY, align: "right", morph: true },
  { id: "line", text: line, box: { x: 500, y: 474, w: 404, h: 24 }, size: 16, align: "right", color: "#C9CDD6" },
  { id: "source", text: SOURCE, box: { x: 500, y: 502, w: 404, h: 18 }, size: 11, align: "right", color: "#8A8F99" },
];
const sideText = (title: string, stat: string, line: string): Text[] => [
  { id: "name", text: title, box: { x: 400, y: 40, w: 504, h: 64 }, size: 44, font: DISPLAY, title: true, morph: true },
  { id: "stat", text: stat, box: { x: 400, y: 108, w: 504, h: 104 }, size: 72, font: DISPLAY, morph: true },
  { id: "line", text: line, box: { x: 400, y: 218, w: 480, h: 84 }, size: 18, color: "#C9CDD6", lineHeight: 1.2 },
  { id: "source", text: SOURCE, box: { x: 400, y: 502, w: 504, h: 18 }, size: 11, color: "#8A8F99" },
];
const barLabels = (a: string, b: string): Text[] => [
  { id: "bar-a-label", text: a, box: { x: BAR_X, y: 318, w: 480, h: 22 }, size: 15, bold: true, morph: true },
  { id: "bar-b-label", text: b, box: { x: BAR_X, y: 398, w: 480, h: 22 }, size: 15, bold: true, morph: true },
];
const bars = (a: number, b: number, color: string) => ({ a: { x: BAR_X, y: 344, w: a, h: 34 }, b: { x: BAR_X, y: 424, w: b, h: 34 }, color });

const ALL_LINEUP = Object.fromEntries(PLANETS.map((p) => [p, lineup(p)])) as Record<Planet, Box>;

const lineupLabels = (labels: Record<Planet, string>, prefix: string): Text[] =>
  PLANETS.map((p) => {
    const b = lineup(p);
    const cx = b.x + b.w / 2;
    const y = p === "jupiter" ? b.y + b.h + 2 : LINE_Y + 34;
    return { id: `${prefix}-${p}`, text: labels[p], box: { x: cx - 60, y, w: 120, h: 40 }, size: 14, align: "center", color: "#C9CDD6", lineHeight: 1.15 };
  });

const states: State[] = [
  {
    key: "start",
    band: { ...LINE, color: WHITE, alpha: 0.18 },
    planets: ALL_LINEUP,
    texts: [
      { id: "name", text: "Wie lang dauert ein Tag?", box: { x: 56, y: 40, w: 848, h: 80 }, size: 54, font: DISPLAY, title: true, morph: true },
      { id: "sub", text: "Fünf Planeten, maßstabsgetreu nebeneinander. Ihre Tage sind es nicht.", box: { x: 56, y: 118, w: 470, h: 50 }, size: 18, color: "#C9CDD6" },
      ...lineupLabels({ merkur: "Merkur", venus: "Venus", erde: "Erde", mars: "Mars", jupiter: "Jupiter" }, "label"),
    ],
    notes: "Alle fünf Planeten im richtigen Größenverhältnis. Gleich fliegen wir zur Erde.",
  },
  {
    key: "erde",
    band: { ...band(-30, 300), color: COLOR.erde },
    planets: { merkur: OFF_LEFT(lineup("merkur")), venus: OFF_LEFT(lineup("venus")), erde: HERO, mars: OFF_RIGHT(lineup("mars")), jupiter: OFF_RIGHT(lineup("jupiter")) },
    texts: [name("Erde"), ...heroStat("24 Stunden", "dauert ein Tag, von Mittag bis Mittag.")],
    morph: 1600,
    notes: "Unser Maßstab: 24 Stunden von Mittag bis Mittag.",
  },
  {
    key: "mars",
    band: { ...band(-24, 320), color: COLOR.mars },
    planets: { erde: OFF_LEFT(HERO), mars: HERO, jupiter: OFF_RIGHT(BIG) },
    texts: [name("Mars"), ...heroStat("24,7 Stunden", "Fast wie bei uns, nur rund 40 Minuten länger.")],
    morph: 1500,
    notes: "Ein Marstag heißt Sol. Er ist nur etwa 40 Minuten länger als unser Tag.",
  },
  {
    key: "jupiter",
    band: { ...band(-36, 280), color: COLOR.jupiter },
    planets: { mars: OFF_LEFT(HERO), jupiter: BIG, venus: OFF_LEFT(SIDE) },
    texts: [name("Jupiter"), ...heroStat("9,9 Stunden", "Der größte Planet dreht sich am schnellsten.")],
    morph: 1500,
    notes: "Jupiter ist elfmal so breit wie die Erde und dreht sich trotzdem in knapp zehn Stunden einmal um sich selbst.",
  },
  {
    key: "venus",
    band: { ...PANEL, color: COLOR.venus },
    planets: { jupiter: OFF_RIGHT(BIG), venus: SIDE },
    bars: bars(barW(243), barW(1), COLOR.venus),
    texts: [
      ...sideText("Venus", "243 Erdtage", "So lange braucht die Venus für eine einzige Drehung um sich selbst."),
      ...barLabels("Eine Drehung der Venus: 243 Erdtage", "Eine Drehung der Erde: 1 Tag"),
    ],
    morph: 1600,
    notes: "Die Venus dreht sich extrem langsam, und zwar rückwärts.",
  },
  {
    key: "venus-jahr",
    band: { ...PANEL, color: COLOR.venus },
    planets: { venus: SIDE, merkur: OFF_BELOW(SIDE) },
    bars: bars(barW(243), barW(224.7), COLOR.venus),
    texts: [
      ...sideText("Venus", "108 %", "Eine Drehung dauert länger als ein ganzes Venusjahr. Weil sie rückwärts dreht, geht die Sonne trotzdem alle 117 Tage auf."),
      ...barLabels("Eine Drehung der Venus: 243 Erdtage", "Ein Venusjahr: 225 Erdtage"),
    ],
    morph: 1200,
    notes: "243 zu 225 Erdtagen: Die Drehung dauert 108 Prozent eines Venusjahres.",
  },
  {
    key: "merkur",
    band: { ...PANEL, color: COLOR.merkur },
    planets: { venus: { ...SIDE, x: -SIDE.w - 60, y: -200 }, merkur: SIDE },
    bars: bars(barW(175.9), barW(88), COLOR.merkur),
    probes: { boxes: Object.fromEntries(PROBES.map((p) => [p, CARDS_BELOW(p)])) as Record<Probe, Box> },
    texts: [
      ...sideText("Merkur", "2 Jahre", "dauert ein Tag auf dem Merkur, von Sonnenaufgang bis Sonnenaufgang."),
      ...barLabels("Ein Tag auf dem Merkur: 176 Erdtage", "Ein Merkurjahr: 88 Erdtage"),
    ],
    morph: 1500,
    notes: "Auf dem Merkur vergehen zwei Jahre, bis die Sonne wieder aufgeht.",
  },
  ...PROBES.map((p, i): State => ({
    key: `sonde-${p}`,
    bg: COLOR.crew,
    band: { ...FULL, color: COLOR.crew },
    planets: i === 0 ? { merkur: OFF_LEFT(SIDE) } : {},
    probes: { boxes: cards(p), active: p },
    texts: [
      { id: "name", text: "Wer schon dort war", box: { x: 56, y: 38, w: 600, h: 60 }, size: 40, font: DISPLAY, title: true, morph: true },
      { id: "probe", text: PROBE[p].name, box: { x: 640, y: 148, w: 264, h: 48 }, size: 32, font: DISPLAY },
      { id: "when", text: PROBE[p].when, box: { x: 640, y: 198, w: 264, h: 24 }, size: 16, bold: true, color: COLOR.venus },
      { id: "text", text: PROBE[p].text, box: { x: 640, y: 232, w: 264, h: 110 }, size: 16, color: "#C9CDD6", lineHeight: 1.25 },
      { id: "credit", text: "Bilder: NASA", box: { x: 56, y: 502, w: 300, h: 18 }, size: 11, color: "#8A8F99" },
    ],
    morph: i === 0 ? 1600 : 1000,
    notes: `${PROBE[p].name}: ${PROBE[p].text}`,
  })),
  {
    key: "ende",
    band: { ...LINE, color: WHITE, alpha: 0.18 },
    planets: ALL_LINEUP,
    probes: { boxes: Object.fromEntries(PROBES.map((p) => [p, CARDS_BELOW(p)])) as Record<Probe, Box> },
    texts: [
      { id: "name", text: "Ein Tag: zehn Stunden bis zwei Jahre", box: { x: 56, y: 44, w: 848, h: 60 }, size: 40, font: DISPLAY, title: true, morph: true },
      { id: "sub", text: "Länge eines Tages von Sonnenaufgang bis Sonnenaufgang.", box: { x: 56, y: 110, w: 470, h: 50 }, size: 18, color: "#C9CDD6" },
      ...lineupLabels({ merkur: "Merkur\n176 Tage", venus: "Venus\n117 Tage", erde: "Erde\n24 Std.", mars: "Mars\n24,7 Std.", jupiter: "Jupiter\n9,9 Std." }, "day"),
      { id: "source", text: SOURCE, box: { x: 56, y: 502, w: 600, h: 18 }, size: 11, color: "#8A8F99" },
    ],
    morph: 1600,
    notes: "Unser 24-Stunden-Tag ist eine Eigenschaft der Erde, kein Naturgesetz.",
  },
];

// The last probe slide parks the line-up below the slide so the planets rise into place on "ende".
const lastProbe = states.find((s) => s.key === "sonde-juno")!;
lastProbe.planets = Object.fromEntries(PLANETS.map((p) => [p, OFF_BELOW(lineup(p))]));

const ops: Op[] = [
  { op: "deck.create", theme: { base: "midnight", colors: { bg: INK, text: WHITE, accent1: COLOR.venus }, fonts: { heading: DISPLAY, body: "Arial" }, imageTreatment: "natural", target: "microsoft" }, title: "Wie lang dauert ein Tag?", author: "Kontor", lang: "de-DE", mode: "present" },
  ...states.flatMap(slideOps),
  { op: "deck.addCredits" },
];

// ── run ─────────────────────────────────────────────────────────────────────

const deck = Deck.empty();
const result = await executeAsync(deck, ops, { images, cache });
if (!result.ok) throw new Error(`${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""} at op ${JSON.stringify(result.error).slice(0, 300)}`);
for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
const findings = lintDeck(deck);
const file = resolve(root, "out/morph-planeten-v2.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
console.log(`${file}: ${deck.slides().length} slides, ${findings.length} lint finding(s)`);
for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);

/**
 * Builds the demo decks into ./out - one per theme, each made only of JSON operations that an
 * agent could send. Pictures are real: they come from Openverse and Wikimedia Commons (no key
 * needed), are pinned by { provider, id } and cached under .tmp/images-cache, so a second run
 * needs no network. Run: pnpm build && pnpm --filter @kontor/examples demo
 *
 * The organisations and their figures are invented (each deck says so where figures appear);
 * the stage deck quotes one published study, the midnight deck measures this repository.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ImageCache, commons, openverse } from "@kontor/images";
import { Deck, PPTX_LINT_RULES, deckMetrics, executeAsync, inspectTitles, lintDeck } from "@kontor/pptx";

type Op = Record<string, unknown>;
type Content = Record<string, unknown>;

/** Repository root = the nearest parent directory that holds pnpm-workspace.yaml. */
function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}

const root = repoRoot();
const outDir = resolve(root, "out");
const cache = new ImageCache(resolve(root, ".tmp/images-cache"));
// Keyless providers only. KONTOR_OFFLINE=1 builds from the cache alone.
const images = process.env.KONTOR_OFFLINE ? [] : [openverse(), commons()];

const ov = (id: string) => ({ provider: "openverse", id });
const wc = (id: string) => ({ provider: "commons", id });
const slide = (key: string, layout: string, content: Content, extra: Op = {}): Op => ({ op: "slide.add", key, layout, content, animate: true, ...extra });

interface Built {
  name: string;
  deck: Deck;
  warnings: number;
  errors: number;
}

async function build(name: string, ops: Op[]): Promise<Built> {
  const deck = Deck.empty();
  const result = await executeAsync(deck, ops, { images, cache });
  if (!result.ok) throw new Error(`${name}: ${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
  for (const w of result.warnings) console.warn(`  op warning ${name} op[${w.index}] ${w.op}: ${w.message}`);
  const findings = lintDeck(deck);
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  const file = resolve(outDir, `${name}.pptx`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, deck.save());
  console.log(`${file}: ${deck.slides().length} slides, lint: ${errors} error(s), ${warnings} warning(s), ${findings.length - errors - warnings} note(s)`);
  for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
  if (process.env.KONTOR_TITLES) for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);
  return { name, deck, warnings: warnings + result.warnings.length, errors };
}

// ── Deck 1: terra, present - a farm reports on a replanted orchard ───────────

const ORCHARD_SOURCE = "Hof Lindau harvest records, 2021–2025 (illustrative figures)";
const years = ["2021", "2022", "2023", "2024", "2025"];

const terra: Op[] = [
  { op: "deck.create", theme: "terra", title: "Harvest report 2025", author: "Hof Lindau", seed: 4 },
  slide("title", "title", {
    title: "Replanting paid for itself in four seasons",
    subtitle: "Harvest report 2025, south slope",
    meta: "Hof Lindau · November 2025 · illustrative figures",
    image: { ...wc("49374404"), alt: "Apple harvest under hail nets: a picking crew with crates beside a row of low trees" },
  }),
  slide("yield", "chart", {
    title: "Yield per hectare rose by a third after replanting",
    unit: "Tonnes of apples per hectare, south slope",
    chart: { type: "column", categories: years, series: [{ name: "Yield", values: [31, 33, 29, 38, 44] }], highlight: { category: "2025" }, labels: true },
    source: ORCHARD_SOURCE,
  }),
  slide("dense", "statement", {
    statement: "Dense rows carry more fruit than the old trees ever did",
    support: "The replanting moved the slope from 800 to 2,400 trees per hectare.",
  }),
  slide("rows", "image-right", {
    title: "Pickers reach every apple from the ground",
    body: "Rows stand three metres apart and the trees stay below 3.5 metres. Crates wait in the row, so nobody carries fruit or climbs a ladder.",
    image: { ...ov("3c7bffd3-0f0f-429d-bd21-ac0d7e096709"), alt: "Apple crates lined up between two rows of low apple trees" },
  }),
  slide("slopes", "chart", {
    title: "Only the replanted slope gained",
    unit: "Tonnes of apples per hectare",
    chart: { type: "line", categories: years, series: [{ name: "South slope, replanted", values: [31, 33, 29, 38, 44] }, { name: "North slope, old trees", values: [30, 31, 30, 32, 31] }], highlight: { series: "South slope, replanted" } },
    points: ["Both slopes had the same weather and the same crew", "The dip in 2023 is the first season on young trees"],
    source: ORCHARD_SOURCE,
  }),
  slide("measures", "table", {
    title: "Every measure moved in the right direction",
    columns: ["Measure", "2021", "2023", "2025"],
    rows: [["Yield, tonnes per hectare", "31", "29", "44"], ["Picking time, hours per tonne", "21", "22", "12"], ["Water, cubic metres per tonne", "68", "61", "47"], ["Share of class I fruit", "71 %", "74 %", "86 %"]],
    colWidths: [2.2, 1, 1, 1],
    highlightColumn: 4,
    source: ORCHARD_SOURCE,
  }),
  slide("colour", "image-left", {
    title: "Low trees let the crew pick by colour, not by date",
    body: "Every apple is within reach, so the crew passes each row three times and takes only ripe fruit. That lifted the share of class I fruit from 71 to 86 per cent.",
    image: { ...wc("181536602"), alt: "Ripe red apples on a branch" },
  }),
  // Morph-Zoom (docs/design/motion.md): the framed photo grows into a full-slide close-up; the claim
  // fades in once the camera move has almost settled. Slide 7 stays complete on its own (print, PDF).
  { op: "slide.duplicate", slide: "colour", key: "apples", morph: true, morphDuration: 1500 },
  { op: "shape.update", slide: "apples", id: "kt:colour.image", x: -91, y: -228, w: 1140, h: 873.6 },
  { op: "shape.remove", slide: "apples", id: "kt:colour.body" },
  { op: "shape.remove", slide: "apples", id: "kt:colour.title" },
  { op: "shape.addShape", slide: "apples", id: "apples.scrim", x: 0, y: 216, w: 960, h: 324, fill: { gradient: { angle: 90, stops: [{ pos: 0, color: "#000000", alpha: 0 }, { pos: 0.55, color: "#000000", alpha: 0.55 }, { pos: 1, color: "#000000", alpha: 0.8 }] } } },
  { op: "shape.addText", slide: "apples", id: "apples.title", placeholder: "title", text: "Picked ripe, 86 per cent of the crop is now class I fruit", x: 64, y: 356, w: 700, h: 96, color: "#FFFFFF", valign: "bottom" },
  { op: "shape.addText", slide: "apples", id: "apples.caption", text: "Share of class I fruit, south slope: 71 % in 2021, 86 % in 2025", x: 64, y: 462, w: 700, h: 34, style: "body", color: "#FFFFFF" },
  { op: "anim.preset", slide: "apples", preset: "morph-zoom", targets: ["kt:apples.title", "kt:apples.caption"] },
  slide("choice", "comparison", {
    title: "Replanting beat grafting onto the old trees",
    left: { label: "Graft onto old trees", points: ["First crop in year three", "Trees stay five metres tall", "Row spacing unchanged"] },
    right: { label: "Replant on dwarf rootstock", points: ["First crop in year two", "Picking from the ground", "Three times the trees per hectare"] },
  }),
  slide("winters", "timeline", {
    title: "The work took three winters and never stopped a harvest",
    items: [
      { label: "Winter 2022", title: "Plot A cleared and planted", detail: "4 hectares" },
      { label: "Winter 2023", title: "Plot B, with drip lines", detail: "4 hectares" },
      { label: "Winter 2024", title: "Plot C, with hail nets", detail: "4 hectares" },
      { label: "Autumn 2025", title: "First full crop on all plots" },
    ],
  }),
  slide("north", "full-bleed-image", {
    title: "The north slope still needs ladders",
    subtitle: "It is next: planting starts in March 2026",
    image: { ...wc("92515860"), alt: "A tall old apple tree full of red apples against the sky" },
  }),
  slide("next", "closing", {
    title: "Replant the north slope in 2026",
    points: ["Order 9,600 trees by the end of January", "Book the planting crew for March"],
    contact: ["Hof Lindau", "hof-lindau.example"],
  }),
  { op: "deck.addCredits" },
];

// ── Deck 2: swiss, present - a port authority reviews shore power ────────────

const PORT_SOURCE = "Nordhafen Port Authority, berth log 2025 (illustrative figures)";

const swiss: Op[] = [
  { op: "deck.create", theme: "swiss", title: "Shore power, first-year review", author: "Nordhafen Port Authority", seed: 2 },
  slide("title", "title", {
    title: "Shore power cut emissions at berth by two thirds",
    subtitle: "First-year review of berths 3 and 4",
    meta: "Nordhafen Port Authority · January 2026 · illustrative figures",
    image: { ...wc("113544559"), alt: "A container ship under quay cranes" },
  }),
  slide("night", "full-bleed-image", {
    title: "A ship at berth keeps its engines running all night",
    subtitle: "Cooling, pumps and crew quarters need power for the whole call",
    image: { ...wc("18367655"), alt: "A container ship at night at a brightly lit quay" },
  }),
  // Morph-Zoom (docs/design/motion.md): the camera moves into the lit crew quarters of the ship; the
  // new claim fades in once the move has almost settled and leads into the chart on the next slide.
  { op: "slide.duplicate", slide: "night", key: "engines", morph: true, morphDuration: 1500 },
  { op: "shape.update", slide: "engines", id: "kt:night.image", x: -739, y: -273, w: 2112, h: 1188 },
  { op: "shape.update", slide: "engines", id: "kt:night.title", newId: "kt:engines.title", morphKey: false },
  { op: "shape.update", slide: "engines", id: "kt:night.subtitle", newId: "kt:engines.subtitle", morphKey: false },
  { op: "shape.setText", slide: "engines", id: "kt:engines.title", text: "Its diesel generators emit 62 tonnes of CO₂ per call" },
  { op: "shape.setText", slide: "engines", id: "kt:engines.subtitle", text: "Average call at berths 3 and 4 in 2025 without shore power" },
  { op: "anim.preset", slide: "engines", preset: "morph-zoom", targets: ["kt:engines.title", "kt:engines.subtitle"] },
  slide("percall", "chart", {
    title: "Plugging in cuts emissions per call by two thirds",
    unit: "Tonnes of CO₂ per ship call from on-board power, average of 2025",
    chart: { type: "column", categories: ["Auxiliary engines", "Shore power, grid mix", "Shore power, wind contract"], series: [{ name: "CO₂ per call", values: [62, 21, 4] }], highlight: { category: "Shore power, grid mix" }, labels: true },
    source: PORT_SOURCE,
  }),
  slide("lines", "image-left", {
    title: "Connecting takes less time than mooring",
    body: "The cable reel stands on the quay. Two dock workers plug it in while the gangway is still being set.",
    image: { ...wc("167442983"), alt: "Bow of a container ship with mooring lines at the quay" },
  }),
  slide("steps", "process", {
    title: "A ship is on shore power 40 minutes after mooring",
    steps: [
      { label: "Moor" },
      { label: "Connect cable" },
      { label: "Synchronise", detail: "Ship and quay grid are matched in about ten minutes. Only then do the auxiliary engines stop, so the ship is never without power." },
      { label: "Engines off" },
    ],
    focus: 3,
  }),
  slide("uptake", "chart", {
    title: "Every second call now plugs in",
    unit: "Share of calls at berths 3 and 4 that used shore power, %",
    chart: { type: "line", categories: ["Q1 2025", "Q2 2025", "Q3 2025", "Q4 2025"], series: [{ name: "Calls on shore power", values: [12, 27, 41, 53] }], labels: true },
    points: ["Two shipping lines fitted their vessels in spring", "The berth-fee discount started in the third quarter"],
    source: PORT_SOURCE,
  }),
  slide("where", "section", { title: "Six more berths lie along the same quay" }),
  slide("berths", "table", {
    title: "Berths 5 to 8 pay back fastest",
    columns: ["Berths", "Calls per year", "Ships ready to plug in", "Investment", "Payback"],
    rows: [["5 and 6", "410", "58 %", "€ 6.2 m", "7 years"], ["7 and 8", "380", "51 %", "€ 6.4 m", "8 years"], ["9 and 10", "190", "22 %", "€ 7.1 m", "19 years"]],
    colWidths: [1, 1, 1.4, 1, 1],
    source: PORT_SOURCE,
  }),
  slide("quay", "image-right", {
    title: "One substation can feed all four berths",
    body: "Berths 5 to 8 share a straight stretch of quay. A single substation behind the crane rails reaches every connection point. Mobile generator barges would need no quay works, but they still burn fuel and serve one ship each.",
    image: { ...wc("92484218"), alt: "Aerial view of a container quay with ships and cranes" },
  }),
  slide("next", "closing", {
    title: "Equip berths 5 to 8 by 2027",
    points: ["Tender the quay substation in March", "Agree the discount with the two largest lines"],
    contact: ["Nordhafen Port Authority", "port-nordhafen.example"],
  }),
  { op: "deck.addCredits" },
];

// ── Deck 3: editorial, read - a city department evaluates a bus-lane pilot ───

const BUS_SOURCE = "City of Havelstadt, vehicle location data and counts, 2024 and 2025 (illustrative figures)";
const quarters = ["Q1", "Q2", "Q3", "Q4"];

const editorial: Op[] = [
  { op: "deck.create", theme: "editorial", mode: "read", title: "Bus lanes on Ringstraße: evaluation of the pilot", author: "City of Havelstadt, Mobility Department", seed: 3 },
  {
    op: "deck.setSections",
    sections: [{ title: "Results", from: "time" }, { title: "Side effects", from: "cars" }, { title: "Recommendation", from: "design" }],
  },
  slide("title", "title", {
    title: "Bus lanes on Ringstraße made line 22 a third faster",
    subtitle: "Evaluation of the twelve-month pilot",
    meta: "City of Havelstadt · Mobility Department · February 2026 · illustrative figures",
    image: { ...wc("152789120"), alt: "A city bus drives on a red centre-running bus lane" },
  }),
  slide("summary", "summary", {
    title: "The pilot met its targets and should become permanent",
    points: [
      "Peak travel time on the corridor fell from 31 to 21 minutes, and buses became markedly more punctual.",
      "Weekday boardings on line 22 rose by 18 per cent within the year.",
      "Car journeys take about two minutes longer, less than the forecast of four.",
      "We recommend converting the painted lanes into a permanent centre-running bus lane by December 2027.",
    ],
  }),
  slide("time", "chart", {
    title: "Travel time fell at every time of day, most in the peaks",
    unit: "Median travel time of line 22 between Nordring and Hauptbahnhof, minutes",
    chart: {
      type: "column",
      categories: ["Morning peak", "Midday", "Evening peak", "Late evening"],
      series: [{ name: "Before, autumn 2024", values: [31, 24, 33, 19] }, { name: "With bus lanes, autumn 2025", values: [21, 20, 22, 18] }],
      highlight: { series: "With bus lanes, autumn 2025" },
      labels: true,
    },
    points: [
      "The gain is largest where congestion was worst: ten minutes in the morning peak, eleven in the evening.",
      "Late in the evening the lanes change little, because buses were not held up before.",
      "The timetable can be run with two vehicles fewer, which frees them for a denser service.",
    ],
    source: BUS_SOURCE,
  }),
  slide("reliable", "chart-pair", {
    title: "Buses became more reliable, and passengers followed",
    left: { title: "Late departures", unit: "Departures more than two minutes late, %", chart: { type: "line", categories: quarters, series: [{ name: "2024", values: [29, 31, 28, 30] }, { name: "2025", values: [22, 16, 12, 11] }], highlight: { series: "2025" } } },
    right: { title: "Demand", unit: "Weekday boardings on line 22, change against the same quarter of 2024, %", chart: { type: "column", categories: quarters, series: [{ name: "2025 against 2024", values: [4.6, 9.8, 17.6, 18.1] }], labels: true, numberFormat: "0.0" } },
    source: BUS_SOURCE,
  }),
  slide("targets", "table", {
    title: "All four targets of the council resolution were met",
    columns: ["Target of resolution 2024/117", "Required", "Measured", "Met"],
    rows: [
      ["Peak travel time, Nordring to Hauptbahnhof", "25 min or less", "21 to 22 min", "Yes"],
      ["Departures less than two minutes late", "85 %", "89 %", "Yes"],
      ["Additional car travel time on the corridor", "4 min or less", "2 min", "Yes"],
      ["Collisions with injuries on the corridor", "No increase", "14, before 17", "Yes"],
    ],
    colWidths: [2.6, 1.1, 1.1, 0.6],
    align: ["left", "left", "left", "left"],
    source: BUS_SOURCE,
  }),
  slide("cars", "chart", {
    title: "Car journeys take two minutes longer, half of what was forecast",
    unit: "Median car travel time on the corridor in the evening peak, minutes",
    chart: { type: "bar", categories: ["Before the pilot", "Forecast with bus lanes", "Measured with bus lanes"], series: [{ name: "Car travel time", values: [17, 21, 19] }], highlight: { category: "Measured with bus lanes" }, labels: true },
    points: [
      "About one car trip in nine moved to parallel streets or to other times of day.",
      "Traffic on Parkallee rose by six per cent; no other street by more than three.",
    ],
    source: BUS_SOURCE,
  }),
  slide("rescue", "image-left", {
    title: "Emergency vehicles use the lane, so response times improved",
    body: "Ambulances and fire engines may drive on the bus lane. On Ringstraße their median run to Hauptbahnhof shortened by about a minute and a half, because the lane stays clear when the general lanes are full.\nThe picture shows the same arrangement on Columbus Avenue in Boston, the model for the pilot.",
    image: { ...wc("152789121"), alt: "An ambulance drives on a red centre-running bus lane" },
    caption: "Reference: Columbus Avenue, Boston",
  }),
  slide("objections", "columns", {
    title: "Three objections from the consultation were tested against the data",
    columns: [
      { heading: "Deliveries", body: "Shops feared for their deliveries. Loading bays in the side streets were used 40 per cent more; no shop reported a missed delivery to the hotline." },
      { heading: "Parking", body: "62 kerbside spaces were removed. Occupancy of the two car parks on the corridor rose from 71 to 78 per cent, well below capacity." },
      { heading: "Cycling", body: "Cyclists share the lane off-peak. Counts rose by 9 per cent; two near-misses were reported, both at the Marktplatz stop." },
    ],
  }),
  slide("design", "comparison", {
    title: "A permanent centre lane serves better than the painted kerb lane",
    left: { label: "Keep the painted kerb lane", points: ["Blocked by stopping vehicles about 30 times a day", "Bus stops stay on narrow pavements", "No building works"] },
    right: { label: "Build a centre-running lane", points: ["Cannot be blocked by parking or deliveries", "Platforms with level boarding at all nine stops", "Works in two summers, one direction at a time"] },
  }),
  slide("night", "image-right", {
    title: "Red surfacing keeps the lane clear without enforcement staff",
    body: "On the pilot section with red surfacing, cameras recorded 70 per cent fewer cars in the bus lane than on the section with white markings only. The permanent lane should be surfaced in red throughout.",
    image: { ...wc("127667484"), alt: "A red bus lane marked ONLY BUS on a city street at night" },
    caption: "Reference: red bus lane at night",
  }),
  slide("schedule", "timeline", {
    title: "The conversion can be finished before the timetable change in 2027",
    items: [
      { label: "April 2026", title: "Council decision", detail: "On this report" },
      { label: "Autumn 2026", title: "Design and tender", detail: "Nine stops, two junctions" },
      { label: "Summer 2027", title: "Construction", detail: "One direction at a time" },
      { label: "December 2027", title: "Opening", detail: "With the new timetable" },
    ],
  }),
  slide("ask", "closing", {
    title: "Make the bus lanes on Ringstraße permanent",
    points: ["Resolve the conversion to a centre-running lane in April 2026", "Release 4.8 million euros of planning and building funds"],
    contact: ["City of Havelstadt, Mobility Department", "mobility@havelstadt.example"],
  }),
  { op: "deck.addCredits" },
];

// ── Deck 4: stage, present - a talk on the fading night sky ─────────────────

// One published result carries the talk: Kyba et al., Science 379 (2023), from Globe at Night observations.
const SKY_SOURCE = "Kyba et al., Science 379 (2023): Globe at Night observations 2011–2022";
const skyYears = ["2011", "2012", "2013", "2014", "2015", "2016", "2017", "2018", "2019", "2020", "2021", "2022"];
const skyIndex = skyYears.map((_, i) => Math.round(100 * Math.pow(1.096, i)));

const stage: Op[] = [
  { op: "deck.create", theme: "stage", title: "The night sky is fading", seed: 1 },
  slide("title", "title", {
    title: "The night sky is fading, and it is cheap to bring back",
    meta: "An evening talk on light pollution",
    image: { ...wc("161509680"), alt: "The Milky Way above the silhouettes of two Joshua trees" },
  }),
  slide("stars", "statement", {
    statement: "A child born under 250 stars will see 100 at eighteen",
    support: "That is what the measured trend means for one childhood.",
  }),
  slide("trend", "chart", {
    title: "The sky grew 9.6 % brighter every year",
    unit: "Brightness of the night sky as seen by eye, index 2011 = 100, computed from the average yearly increase",
    chart: { type: "line", categories: skyYears, series: [{ name: "Sky brightness", values: skyIndex }] },
    source: SKY_SOURCE,
  }),
  slide("orbit", "full-bleed-image", {
    title: "From orbit, wasted light draws a map",
    image: { ...wc("23047894"), alt: "City lights of the United States at night, seen from space" },
  }),
  slide("cities", "image-right", {
    title: "Every bright dot is light that missed the ground",
    body: "Chicago from the International Space Station. A lamp that lights only the street is hard to see from above.",
    image: { ...wc("199768335"), alt: "Chicago at night from the International Space Station" },
    focus: { x: 0.8, y: 0.7 },
  }, { variant: 0 }),
  slide("park", "image-left", {
    title: "Even over a park, the horizon glows",
    body: "The Milky Way over Boney Mountain, California. The light at the bottom is not dawn.",
    image: { ...wc("162382532"), alt: "The Milky Way above a mountain ridge with a bright glow on the horizon" },
  }),
  slide("rules", "steps", {
    title: "Good light follows a few plain rules",
    steps: [
      { title: "Light only what needs it", detail: "Useful, and aimed at the ground" },
      { title: "No brighter than necessary", detail: "Most streets are lit far above need" },
      { title: "Only when someone is there", detail: "Timers and motion sensors" },
      { title: "Warm colours", detail: "Less blue light scatters less" },
    ],
  }),
  slide("choice", "comparison", {
    title: "A shielded lamp lights the street and spares the sky",
    left: { label: "Globe lamp", points: ["Half the light goes up or sideways", "Glare in the eyes of drivers", "Bright white"] },
    right: { label: "Shielded lamp", points: ["All light lands on the street", "Same visibility with less power", "Warm white, dimmed after midnight"] },
  }),
  slide("next", "closing", {
    title: "Ask your town which lamps it buys next",
    contact: ["Rules after the Five Principles for Responsible Outdoor Lighting (DarkSky, IES)"],
  }),
  { op: "deck.addCredits" },
];

// ── Deck 5: midnight, present - what changed in this very library ────────────

/** Screenshots of slides rendered from the decks of the first and of this release (examples/assets). */
const shot = (file: string) => resolve(root, "examples/assets", file);

function midnight(after: { name: string; deck: Deck }[]): Op[] {
  const m = after.map((b) => deckMetrics(b.deck));
  const total = (pick: (x: ReturnType<typeof deckMetrics>) => number) => m.reduce((n, x) => n + pick(x), 0);
  const pct = (part: number, whole: number) => (whole ? Math.round((100 * part) / whole) : 0);
  const now = {
    labels: pct(total((x) => x.labelSlides), total((x) => x.slides)),
    fades: pct(total((x) => x.fadeOnly), total((x) => x.effects)),
    clicks: pct(total((x) => x.clickEffects), total((x) => x.effects)),
    placeholders: pct(total((x) => x.slides - x.titleFindings), total((x) => x.slides)),
  };
  const AUDIT = "Audit of the four demo decks of release 0.1 (docs/design/anti-slop.md) and lint of the decks built by this script";
  return [
    { op: "deck.create", theme: "midnight", title: "Kontor 0.2", seed: 5 },
    slide("title", "title", { title: "Decks that no longer look generated", subtitle: "What changed in Kontor 0.2", meta: "Release notes · November 2026" }),
    slide("before", "screenshot", {
      title: "Our first decks carried a label above 31 of 45 titles",
      body: "\"Outcome\", \"Timeline\", \"Thesis\": the label named the kind of slide and said nothing. Below it, three big numbers and a thin rule.",
      image: { src: shot("before-kpi.png"), alt: "Slide of the first release: a label, three large figures, thin rules" },
      caption: "demo-editorial, release 0.1",
    }),
    slide("audit", "table", {
      title: "We counted the tells in our own files before fixing them",
      columns: ["Tell", "Release 0.1", "Share"],
      rows: [
        ["Slides with a label above the title", "31 of 45", "69 %"],
        ["Animations that are a plain fade", "64 of 68", "94 %"],
        ["Animations that wait for a click", "30 of 68", "44 %"],
        ["Slides with their title in a placeholder", "0 of 45", "0 %"],
        ["Pictures that show something", "0 of 8", "0 %"],
      ],
      colWidths: [2.4, 1, 0.8],
      source: "Audit of the four demo decks of release 0.1, docs/design/anti-slop.md",
    }),
    slide("lint", "statement", { statement: "The lint now reports what a designer would notice", support: `${PPTX_LINT_RULES.length} rules, from labels and card grids to click counts and missing sources.` }),
    slide("after", "screenshot", {
      title: "A slide now states its point and shows the evidence",
      body: "The title is a sentence. One value carries the accent color. Unit and source stand where a reader expects them.",
      image: { src: shot("after-chart.png"), alt: "Slide of this release: a claim as title, a column chart with one highlighted value, a source line" },
      caption: "demo-terra, this release",
    }, { variant: 1 }),
    slide("numbers", "chart", {
      title: `Labels are gone; plain fades fell from 94 to ${now.fades} per cent`,
      unit: "Share of slides or animations in the demo decks, %",
      chart: {
        type: "column",
        categories: ["Label above the title", "Plain fade", "Waits for a click"],
        series: [{ name: "Release 0.1", values: [69, 94, 44] }, { name: "Release 0.2", values: [now.labels, now.fades, now.clicks] }],
        highlight: { series: "Release 0.2" },
        labels: true,
      },
      source: AUDIT,
    }),
    slide("pictures", "columns", {
      title: "A picture passes four checks before it lands on a slide",
      columns: [
        { heading: "Search", body: "For a concrete subject: a quay crane, not \"innovation\"." },
        { heading: "Curate", body: "Free licence, large enough, no stock clichés, no gradients." },
        { heading: "Treat", body: "One picture language per deck: natural, mono or duotone." },
        { heading: "Credit", body: "Alt text, a credit in the notes and a credits slide." },
      ],
    }),
    slide("themes", "image-row", {
      title: "The same operations built three more decks",
      format: "wide",
      images: [
        { image: { src: shot("after-terra.png"), alt: "Title slide of the terra demo deck" }, caption: "terra" },
        { image: { src: shot("after-swiss.png"), alt: "Title slide of the swiss demo deck" }, caption: "swiss, pictures in mono" },
        { image: { src: shot("after-stage.png"), alt: "Title slide of the stage demo deck" }, caption: "stage" },
      ],
    }),
    slide("motion", "comparison", {
      title: "Motion comes as recipes, not as single effects",
      left: { label: "Release 0.1", points: ["One fade per shape", "Nearly every second effect waits for a click", "Five different durations"] },
      right: { label: "Release 0.2", points: ["Fade with a short, braking move", "Staggered by 100 ms, at most one click", "Durations from the theme: 500 to 700 ms"] },
    }),
    slide("next", "closing", {
      title: "Next: open the decks in PowerPoint and Google Slides",
      points: ["Check motion and Morph where LibreOffice cannot show them", `Titles in placeholders: ${now.placeholders} % of slides, to be confirmed in the outline view`],
    }),
  ];
}

// ── run ─────────────────────────────────────────────────────────────────────

const only = process.argv.slice(2);
const want = (name: string) => only.length === 0 || only.includes(name);
const built: Built[] = [];
for (const [name, ops] of [["demo-terra", terra], ["demo-swiss", swiss], ["demo-editorial", editorial], ["demo-stage", stage]] as const) {
  if (want(name) || want("demo-midnight")) built.push(await build(name, ops));
}
if (want("demo-midnight")) {
  const missing = ["before-kpi.png", "after-chart.png", "after-terra.png", "after-swiss.png", "after-stage.png"].filter((f) => !existsSync(shot(f)));
  if (missing.length) console.warn(`demo-midnight skipped: screenshots missing in examples/assets (${missing.join(", ")}); render them with examples/make-screenshots.sh`);
  else built.push(await build("demo-midnight", midnight(built)));
}

// Numbers for docs/design/review-3b.md, computed from the files just written.
const report = built.map((b) => ({ deck: b.name, mode: b.deck.mode, lintErrors: b.errors, lintWarnings: b.warnings, ...deckMetrics(b.deck) }));
writeFileSync(resolve(outDir, "demo-metrics.json"), JSON.stringify(report, null, 2));
if (built.some((b) => b.errors > 0 || b.warnings > 0)) {
  console.error("demo decks must build without lint errors and warnings");
  process.exitCode = 1;
}

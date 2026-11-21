/**
 * Builds out/morph-abtauchen.pptx - the cinematic one: a dive from the surface to the deepest point.
 * Mechanics (docs/design/motion.md, morph-stage):
 *  - one tall water canvas (gradient) scrolls up like a camera going down, and at the end shrinks
 *    into a column that shows the whole dive at once;
 *  - marine snow in two layers that move at different speeds (parallax);
 *  - a porthole whose content changes; the deep-sea jellyfish first sits in the dark (opacity), then is lit
 *    and the camera moves in (shape.update zoom/focus/opacity).
 * Pictures: NOAA and US Navy NHHC (public domain) and one CC0 photo via Wikimedia Commons. Figures: NOAA, MBARI;
 * the Trieste dive (23 January 1960, Piccard and Walsh): US Navy DANFS as cited by Wikipedia "Trieste (bathyscaphe)".
 *
 * Run: pnpm build && node examples/dist/build-morph-cinematic.js
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { seededRandom } from "@kontor/core";
import { ImageCache, commons } from "@kontor/images";
import { Deck, executeAsync, inspectTitles, lintDeck } from "@kontor/pptx";

type Op = Record<string, unknown>;

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}
const root = repoRoot();
const cache = new ImageCache(resolve(root, ".tmp/images-cache"));
const images = process.env.KONTOR_OFFLINE ? [] : [commons()];
const wc = (id: string) => ({ provider: "commons", id });

const W = 960;
const H = 540;
const DISPLAY = "Arial Black";
const SCREENS = 7;

// Depth (m) -> canvas position in screens. Not linear: every zone gets room.
const KNOTS: [number, number][] = [[0, 0], [200, 1], [1000, 2], [4000, 4], [6000, 5], [11000, 7]];
function D(depth: number): number {
  for (let i = 1; i < KNOTS.length; i++) {
    const [d0, s0] = KNOTS[i - 1]!;
    const [d1, s1] = KNOTS[i]!;
    if (depth <= d1) return s0 + ((depth - d0) / (d1 - d0)) * (s1 - s0);
  }
  return SCREENS;
}
// The depth line sits at the top edge of the view, so the darker water below carries the text.
const camera = (depth: number) => Math.min(Math.max(D(depth), 0), SCREENS - 1);

const WATER = [
  { pos: 0, color: "#9ADCF5" },
  { pos: D(200) / SCREENS, color: "#2A7FB8" },
  { pos: D(1000) / SCREENS, color: "#0B3966" },
  { pos: D(4000) / SCREENS, color: "#03111F" },
  { pos: D(6000) / SCREENS, color: "#01070D" },
  { pos: 1, color: "#000000" },
];

interface Scene {
  key: string;
  depth: number;
  depthLabel: string;
  zone: string;
  title: string;
  body: string;
  ink: string;
  photo?: { id: string; src: unknown; alt: string; opacity?: number; zoom?: number; focus?: { x: number; y: number } };
  notes: string;
}

const FOOT = "Quellen: NOAA Ocean Service, NOAA Ocean Exploration, MBARI (abgerufen am 21.11.2026)";
// Zone limits beyond 1.000 m are not stated on the NOAA pages we checked, so the deck names no further limits.

const SCENES: Scene[] = [
  { key: "oberflaeche", depth: 0, depthLabel: "0 m", zone: "Oberfläche", title: "Abtauchen", body: "Elf Kilometer bis zum tiefsten Punkt der Meere. Wir fahren hinunter.", ink: "#06223D", notes: "Start an der Oberfläche." },
  { key: "sonne", depth: 200, depthLabel: "200 m", zone: "Sonnenlichtzone", title: "Hier endet das Licht für Pflanzen", body: "Unterhalb von 200 Metern reicht das Licht nicht mehr für Photosynthese.", ink: "#FFFFFF", photo: { id: "turtle", src: wc("109676311"), alt: "Suppenschildkröte im flachen, hellen Wasser" }, notes: "Sonnenlichtzone." },
  { key: "daemmerung", depth: 1000, depthLabel: "1.000 m", zone: "Dämmerungszone", title: "Danach kommt kein Sonnenlicht mehr an", body: "Messbar ist Licht bis etwa 1.000 Meter. Darunter ist es völlig dunkel.", ink: "#FFFFFF", photo: { id: "siphonophore", src: wc("168211689"), alt: "Staatsqualle (Siphonophore) vor Puerto Rico, Aufnahme der NOAA" }, notes: "Dämmerungszone." },
  { key: "dunkel", depth: 2000, depthLabel: "2.000 m", zone: "Mitternachtszone", title: "Völlige Dunkelheit", body: "Hier unten sieht man nichts. Oder doch?", ink: "#FFFFFF", photo: { id: "glow", src: wc("168212869"), alt: "Kronenqualle der Gattung Atolla vor Puerto Rico, Aufnahme der NOAA", opacity: 0.1 }, notes: "Pause. Erst dann weiter." },
  { key: "koeder", depth: 2500, depthLabel: "2.500 m", zone: "Mitternachtszone", title: "Licht machen die Tiere selbst", body: "Drei Viertel der Tiere bis 4.000 Meter Tiefe leuchten selbst (MBARI, Monterey Bay). Im Bild: eine Kronenqualle der Gattung Atolla.", ink: "#FFFFFF", photo: { id: "glow", src: wc("168212869"), alt: "Kronenqualle der Gattung Atolla vor Puerto Rico, Aufnahme der NOAA", zoom: 2.2, focus: { x: 0.6, y: 0.42 } }, notes: "Biolumineszenz." },
  { key: "ebene", depth: 4000, depthLabel: "4.000 m", zone: "Tiefsee", title: "Auch hier lebt noch etwas", body: "Dumbo-Kraken wurden noch in 4.000 Metern Tiefe gefunden.", ink: "#FFFFFF", photo: { id: "dumbo", src: wc("58606603"), alt: "Dumbo-Krake, Aufnahme von NOAA Okeanos Explorer", focus: { x: 0.72, y: 0.62 } }, notes: "Abyssal." },
  { key: "grund", depth: 10935, depthLabel: "10.935 m", zone: "Challengertief", title: "1960 kamen zwei Menschen hier an", body: "Jacques Piccard und Don Walsh erreichten am 23. Januar 1960 mit dem Tauchboot Trieste den Grund.", ink: "#FFFFFF", photo: { id: "trieste", src: wc("209622"), alt: "Das Tauchboot Trieste" }, notes: "Der tiefste Punkt." },
];

// ── layout ──────────────────────────────────────────────────────────────────

const PORT = { cx: 700, cy: 280, d: 320 };
const portBox = { x: PORT.cx - PORT.d / 2, y: PORT.cy - PORT.d / 2, w: PORT.d, h: PORT.d };
const ringBox = { x: portBox.x - 10, y: portBox.y - 10, w: PORT.d + 20, h: PORT.d + 20 };
const below = <T extends { y: number }>(b: T): T => ({ ...b, y: H + 40 });

// Marine snow: two layers in canvas space; the front layer moves 1.6 times as far (parallax).
interface Flake { id: string; x: number; y: number; d: number; speed: number; alpha: number }
const rnd = seededRandom(11);
const flakes: Flake[] = [];
for (const [layer, count, speed, dMin, dMax, alpha] of [["a", 60, 1, 2, 4, 0.55], ["b", 36, 1.6, 4, 7, 0.35]] as const) {
  for (let i = 0; i < count; i++) {
    flakes.push({ id: `snow-${layer}${i}`, x: 20 + rnd() * (W - 40), y: H * 0.6 + rnd() * (SCREENS * H * speed), d: dMin + rnd() * (dMax - dMin), speed, alpha });
  }
}
const flakeY = (f: Flake, cam: number) => f.y - cam * H * f.speed;
const onSlide = (y: number, d: number) => y + d > 0 && y < H;

// ── slides ──────────────────────────────────────────────────────────────────

function sceneOps(i: number): Op[] {
  const s = SCENES[i]!;
  const on = { slide: s.key };
  const cam = camera(s.depth);
  const ops: Op[] = [
    { op: "slide.add", key: s.key, layout: "blank", content: {}, background: "#000000", notes: s.notes },
    { op: "shape.addShape", ...on, id: "water", morphKey: "water", geometry: "rect", x: 0, y: -cam * H, w: W, h: SCREENS * H, fill: { gradient: { angle: 90, stops: WATER } }, line: "none" },
  ];
  // Flakes: on this slide if visible here or on a neighbour (then parked just outside, so Morph moves them).
  const cams = [i > 0 ? camera(SCENES[i - 1]!.depth) : null, cam, i < SCENES.length - 1 ? camera(SCENES[i + 1]!.depth) : null];
  for (const f of flakes) {
    if (!cams.some((c) => c !== null && onSlide(flakeY(f, c), f.d))) continue;
    ops.push({ op: "shape.addShape", ...on, id: f.id, morphKey: f.id, geometry: "ellipse", x: f.x, y: flakeY(f, cam), w: f.d, h: f.d, fill: { color: "#FFFFFF", alpha: f.alpha }, line: "none" });
  }
  // Porthole: photos sit under the ring; only the anglerfish is a Morph pair (dark -> lit -> camera in).
  for (const sc of SCENES) {
    if (!sc.photo) continue;
    const here = s.photo?.id === sc.photo.id;
    const neighbourHas = [SCENES[i - 1], SCENES[i + 1]].some((n) => n?.photo?.id === sc.photo!.id);
    if (!here && !(sc.photo.id === "glow" && neighbourHas)) continue;
    if (sc !== s && here) continue; // one shape per photo id per slide
    const p = here ? s.photo! : sc.photo;
    if (!here && sc !== SCENES.find((x) => x.photo?.id === p.id)) continue;
    const box = here ? portBox : below(portBox);
    // zoom on addImage embeds enough pixels for the close-up; opacity goes through shape.update.
    ops.push({ op: "shape.addImage", ...on, id: `photo-${p.id}`, ...(p.id === "glow" ? { morphKey: `photo-${p.id}` } : {}), src: p.src, alt: p.alt, ...box, geometry: "ellipse", fit: "cover", treatment: "natural", ...(here && p.zoom ? { zoom: p.zoom } : {}), ...(here && p.focus ? { focus: p.focus } : {}) });
    if (here && p.opacity !== undefined) ops.push({ op: "shape.update", ...on, id: `kt:photo-${p.id}`, opacity: p.opacity });
  }
  const ring = s.photo ? ringBox : i === 0 ? below(ringBox) : ringBox;
  ops.push({ op: "shape.addShape", ...on, id: "ring", morphKey: "ring", geometry: "ellipse", ...ring, fill: "none", line: { color: "#B8C4CE", width: 12 } });
  const t = (id: string, text: string, box: Record<string, number>, size: number, extra: Op = {}) =>
    ({ op: "shape.addText", ...on, id: `${s.key}.${id}`, text, ...box, size, color: s.ink, font: "Arial", inset: 0, autofit: "none", valign: "top", lineHeight: 1.15, ...extra });
  ops.push(
    { ...t("depth", s.depthLabel, { x: 72, y: 40, w: 520, h: 84 }, 56, { font: DISPLAY, lineHeight: 1 }), id: "depth", morphKey: "depth" },
    { ...t("zone", s.zone, { x: 72, y: 132, w: 420, h: 24 }, 16, { bold: true }), id: "zone", morphKey: "zone" },
    i === 0 ? t("title", s.title, { x: 72, y: 280, w: 600, h: 118 }, 80, { font: DISPLAY, placeholder: "title", lineHeight: 1 }) : t("title", s.title, { x: 72, y: 290, w: 440, h: 92 }, 30, { font: DISPLAY, placeholder: "title", lineHeight: 1 }),
    i === 0 ? t("body", s.body, { x: 72, y: 412, w: 460, h: 60 }, 18) : t("body", s.body, { x: 72, y: 394, w: 440, h: 100 }, 17),
    ...(i === 0 ? [] : [t("source", s.key === "grund" ? "Quellen: NOAA Ocean Service; Trieste: US Navy (DANFS), über Wikipedia (abgerufen am 21.11.2026)" : FOOT, { x: 72, y: 504, w: 600, h: 18 }, 11)]),
  );
  if (i > 0) ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: s.key === "koeder" ? 2000 : 1600 });
  return ops;
}

// Last slide: the canvas shrinks into a column, the whole dive at once.
function overviewOps(): Op[] {
  const on = { slide: "ueberblick" };
  const col = { x: 600, y: 36, w: 120, h: 468 };
  const last = SCENES[SCENES.length - 1]!;
  const ops: Op[] = [
    { op: "slide.add", key: "ueberblick", layout: "blank", content: {}, background: "#000000", notes: "Die ganze Strecke auf einen Blick." },
    { op: "shape.addShape", ...on, id: "water", morphKey: "water", geometry: "rect", ...col, fill: { gradient: { angle: 90, stops: WATER } }, line: "none" },
    { op: "shape.addShape", ...on, id: "ring", morphKey: "ring", geometry: "ellipse", ...below(ringBox), fill: "none", line: { color: "#B8C4CE", width: 12 } },
    { op: "shape.addText", ...on, id: "depth", morphKey: "depth", text: last.depthLabel, x: 72, y: 40, w: 520, h: 84, size: 56, lineHeight: 1, font: DISPLAY, color: "#FFFFFF", inset: 0, autofit: "none" },
    { op: "shape.addText", ...on, id: "zone", morphKey: "zone", text: "Die ganze Strecke, nicht maßstäblich", x: 72, y: 132, w: 420, h: 24, size: 16, bold: true, color: "#FFFFFF", inset: 0, autofit: "none" },
    { op: "shape.addText", ...on, id: "ueberblick.title", placeholder: "title", text: "Elf Kilometer Wasser, fast alles davon dunkel", x: 72, y: 290, w: 440, h: 92, size: 30, font: DISPLAY, color: "#FFFFFF", inset: 0, autofit: "none", lineHeight: 1 },
    { op: "shape.addText", ...on, id: "ueberblick.source", text: FOOT, x: 72, y: 504, w: 500, h: 18, size: 11, color: "#FFFFFF", font: "Arial", inset: 0, autofit: "none" },
  ];
  for (const [depth, label] of [[0, "0 m"], [200, "200 m"], [1000, "1.000 m"], [4000, "4.000 m"], [10935, last.depthLabel]] as const) {
    const y = col.y + (D(depth) / SCREENS) * col.h;
    ops.push(
      { op: "shape.addText", ...on, id: `label-${depth}`, text: label, x: col.x - 150, y: y - 11, w: 134, h: 22, size: 14, align: "right", color: "#FFFFFF", font: "Arial", inset: 0, autofit: "none" },
    );
  }
  ops.push({ op: "slide.setTransition", ...on, type: "morph", morphBy: "object", duration: 2000 });
  return ops;
}

const ops: Op[] = [
  { op: "deck.create", theme: { base: "midnight", colors: { bg: "#000000", text: "#FFFFFF", accent1: "#2F8FCB" }, fonts: { heading: DISPLAY, body: "Arial" }, imageTreatment: "natural", target: "microsoft" }, title: "Abtauchen", author: "Kontor", lang: "de-DE", mode: "present" },
  ...SCENES.flatMap((_, i) => sceneOps(i)),
  ...overviewOps(),
  { op: "deck.addCredits" },
];

const deck = Deck.empty();
const result = await executeAsync(deck, ops, { images, cache });
if (!result.ok) throw new Error(`${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
for (const w of result.warnings) console.warn(`  op warning op[${w.index}] ${w.op}: ${w.message}`);
const findings = lintDeck(deck);
const file = resolve(root, "out/morph-abtauchen.pptx");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, deck.save());
console.log(`${file}: ${deck.slides().length} slides, ${findings.length} lint finding(s)`);
for (const f of findings) console.log(`  [${f.severity}] slide ${f.slide ?? "-"} ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
for (const t of inspectTitles(deck)) console.log(`    ${String(t.index).padStart(2)}  ${t.title ?? "(no title)"}`);

#!/usr/bin/env node
/**
 * gen-font-metrics.mjs
 *
 * Generates per-family JSON advance-width tables used for text measurement
 * (no font rendering at runtime). Plain Node ESM, no dependencies: a minimal
 * TrueType reader (head, hhea, hmtx, maxp, cmap formats 4 and 12, OS/2).
 *
 * Usage:
 *   node packages/core/scripts/gen-font-metrics.mjs <fontsDir> <outDir>
 *   e.g. node packages/core/scripts/gen-font-metrics.mjs .tmp/fonts packages/core/src/metrics/data
 *
 * <fontsDir>/<family-dir>/<File>-{Regular,Bold,Italic,BoldItalic}.ttf must exist for
 * carlito, liberation-sans, liberation-serif, gelasio, caladea.
 *
 * Font sources (static TTFs, all licensed under SIL OFL 1.1; the emitted widths
 * are measurements of the fonts, not font software):
 *   Carlito (Calibri):          https://github.com/google/fonts/tree/main/ofl/carlito
 *   Caladea (Cambria):          https://github.com/google/fonts/tree/main/ofl/caladea
 *   Liberation Sans (Arial) /
 *   Liberation Serif (Times New Roman):
 *                               https://github.com/liberationfonts/liberation-fonts (release 2.1.5 ttf tarball)
 *   Gelasio (Georgia):          https://github.com/SorkinType/Gelasio/tree/main/fonts/ttf
 *                               (static instances; google/fonts only ships a variable font)
 */
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FAMILIES = [
  { dir: 'carlito', file: 'Carlito', family: 'Carlito', substituteFor: 'Calibri', out: 'carlito.json' },
  { dir: 'liberation-sans', file: 'LiberationSans', family: 'Liberation Sans', substituteFor: 'Arial', out: 'liberation-sans.json' },
  { dir: 'liberation-serif', file: 'LiberationSerif', family: 'Liberation Serif', substituteFor: 'Times New Roman', out: 'liberation-serif.json' },
  { dir: 'gelasio', file: 'Gelasio', family: 'Gelasio', substituteFor: 'Georgia', out: 'gelasio.json' },
  { dir: 'caladea', file: 'Caladea', family: 'Caladea', substituteFor: 'Cambria', out: 'caladea.json' },
];
const STYLES = { regular: 'Regular', bold: 'Bold', italic: 'Italic', boldItalic: 'BoldItalic' };

// Code point sets to cover, as inclusive [from, to] pairs.
const WANTED = [
  [0x20, 0x7e], [0xa0, 0x17f], [0x2010, 0x2026], [0x2030, 0x2030], [0x2032, 0x2033],
  [0x2039, 0x203a], [0x20ac, 0x20ac], [0x2122, 0x2122], [0x2190, 0x2193], [0x2212, 0x2212],
  [0x2022, 0x2022], [0x25a0, 0x25a0], [0x25cf, 0x25cf],
];

function readTables(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let base = 0;
  if (dv.getUint32(0) === 0x74746366) base = dv.getUint32(12); // ttc: first font
  const n = dv.getUint16(base + 4);
  const tables = {};
  for (let i = 0; i < n; i++) {
    const o = base + 12 + i * 16;
    const tag = String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
    tables[tag] = { offset: dv.getUint32(o + 8), length: dv.getUint32(o + 12) };
  }
  return { dv, tables };
}

function parseCmap(dv, off) {
  const nSub = dv.getUint16(off + 2);
  let best = null;
  for (let i = 0; i < nSub; i++) {
    const pid = dv.getUint16(off + 4 + i * 8);
    const eid = dv.getUint16(off + 6 + i * 8);
    const so = off + dv.getUint32(off + 8 + i * 8);
    const fmt = dv.getUint16(so);
    if (fmt !== 4 && fmt !== 12) continue;
    const unicode = (pid === 3 && (eid === 1 || eid === 10)) || pid === 0;
    if (!unicode) continue;
    const score = (fmt === 12 ? 2 : 0) + (pid === 3 ? 1 : 0);
    if (!best || score > best.score) best = { score, so, fmt };
  }
  if (!best) throw new Error('no usable unicode cmap');
  const map = new Map();
  const { so, fmt } = best;
  if (fmt === 12) {
    const ng = dv.getUint32(so + 12);
    for (let g = 0; g < ng; g++) {
      const o = so + 16 + g * 12;
      const s = dv.getUint32(o), e = dv.getUint32(o + 4), gid = dv.getUint32(o + 8);
      for (let c = s; c <= e; c++) map.set(c, gid + (c - s));
    }
  } else {
    const segX2 = dv.getUint16(so + 6);
    const seg = segX2 / 2;
    const endO = so + 14, startO = endO + segX2 + 2, deltaO = startO + segX2, rangeO = deltaO + segX2;
    for (let i = 0; i < seg; i++) {
      const end = dv.getUint16(endO + i * 2), start = dv.getUint16(startO + i * 2);
      const delta = dv.getInt16(deltaO + i * 2), ro = dv.getUint16(rangeO + i * 2);
      if (start === 0xffff) continue;
      for (let c = start; c <= end; c++) {
        let gid;
        if (ro === 0) gid = (c + delta) & 0xffff;
        else {
          const p = rangeO + i * 2 + ro + (c - start) * 2;
          if (p + 2 > dv.byteLength) continue;
          gid = dv.getUint16(p);
          if (gid !== 0) gid = (gid + delta) & 0xffff;
        }
        if (gid !== 0) map.set(c, gid);
      }
    }
  }
  return map;
}

function parseFont(path) {
  const buf = readFileSync(path);
  const { dv, tables: t } = readTables(buf);
  for (const k of ['head', 'hhea', 'hmtx', 'maxp', 'cmap']) if (!t[k]) throw new Error(`${path}: missing ${k}`);
  const unitsPerEm = dv.getUint16(t.head.offset + 18);
  const ascender = dv.getInt16(t.hhea.offset + 4);
  const descender = dv.getInt16(t.hhea.offset + 6);
  const lineGap = dv.getInt16(t.hhea.offset + 8);
  const numHMetrics = dv.getUint16(t.hhea.offset + 34);
  const numGlyphs = dv.getUint16(t.maxp.offset + 4);
  const advance = (gid) => {
    if (gid >= numGlyphs) return 0;
    const i = gid < numHMetrics ? gid : numHMetrics - 1;
    return dv.getUint16(t.hmtx.offset + i * 4);
  };
  const cmap = parseCmap(dv, t.cmap.offset);

  let winAscent = 0, winDescent = 0, typoAscender = 0, typoDescender = 0, typoLineGap = 0, xHeight = 0, capHeight = 0;
  if (t['OS/2']) {
    const o = t['OS/2'].offset;
    const version = dv.getUint16(o);
    typoAscender = dv.getInt16(o + 68);
    typoDescender = dv.getInt16(o + 70);
    typoLineGap = dv.getInt16(o + 72);
    winAscent = dv.getUint16(o + 74);
    winDescent = dv.getUint16(o + 76);
    if (version >= 2 && t['OS/2'].length >= 90) {
      xHeight = dv.getInt16(o + 86);
      capHeight = dv.getInt16(o + 88);
    }
  }

  const adv = (cp) => (cmap.has(cp) ? advance(cmap.get(cp)) : undefined);
  let sum = 0;
  for (let c = 0x61; c <= 0x7a; c++) sum += adv(c) ?? 0;
  const avgWidth = Math.round(sum / 26);

  const ranges = [];
  let cur = null, last = -2;
  for (const [from, to] of WANTED) {
    for (let c = from; c <= to; c++) {
      const w = adv(c);
      if (w === undefined) { cur = null; continue; }
      if (cur && c === last + 1) cur[1].push(w);
      else { cur = [c, [w]]; ranges.push(cur); }
      last = c;
    }
    // Do not merge across wanted blocks unless contiguous (handled by c === last + 1).
  }
  return { unitsPerEm, ascender, descender, lineGap, winAscent, winDescent, typoAscender, typoDescender, typoLineGap, xHeight, capHeight, avgWidth, ranges };
}

function measure(style, text) {
  const m = new Map();
  for (const [s, ws] of style.ranges) ws.forEach((w, i) => m.set(s + i, w));
  let sum = 0;
  for (const ch of text) sum += m.get(ch.codePointAt(0)) ?? 0;
  return (sum / style.unitsPerEm) * 10;
}

const [fontsDir, outDir] = process.argv.slice(2);
if (!fontsDir || !outDir) {
  console.error('usage: node gen-font-metrics.mjs <fontsDir> <outDir>');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

for (const f of FAMILIES) {
  const styles = {};
  for (const [key, suffix] of Object.entries(STYLES)) {
    styles[key] = parseFont(join(fontsDir, f.dir, `${f.file}-${suffix}.ttf`));
  }
  const lines = Object.entries(styles).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  const json =
    `{\n  "family": ${JSON.stringify(f.family)},\n  "substituteFor": ${JSON.stringify(f.substituteFor)},\n` +
    `  "license": "OFL-1.1",\n  "styles": {\n${lines.join(',\n')}\n  }\n}\n`;
  JSON.parse(json); // validate
  const p = join(outDir, f.out);
  writeFileSync(p, json);
  const parts = Object.entries(styles).map(([k, v]) => `${k}=${measure(v, 'Hello World').toFixed(2)}pt`);
  console.log(`${f.out} (${statSync(p).size} B) "Hello World"@10pt: ${parts.join(' ')}`);
}

#!/usr/bin/env node
/**
 * Cross-check Kontor's cached formula results against LibreOffice.
 * LibreOffice shows cached <v> values as they are, so a copy without caches is converted to CSV
 * (all sheets) and LibreOffice's own results are compared with the caches Kontor wrote.
 * Usage: node packages/xlsx/scripts/lo-verify.mjs book.xlsx [--verbose]
 * Needs a build (npx tsc -b) and soffice on PATH.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Workbook, cellName } from "../dist/index.js";

const file = process.argv[2];
const verbose = process.argv.includes("--verbose");
if (!file) {
  console.error("usage: lo-verify.mjs book.xlsx [--verbose]");
  process.exit(2);
}
const book = Workbook.open(readFileSync(file));
const expected = [];
for (const info of book.sheets()) {
  let sheet;
  try {
    sheet = book.sheet(info.index);
  } catch {
    continue;
  }
  for (const { row, col, el } of sheet.cells()) {
    const f = [...Array.from(el.childNodes)].find((n) => n.localName === "f");
    if (!f) continue;
    const d = sheet.readEl(el, row, col);
    expected.push({ sheet: info.name, row, col, formula: d.formula, value: d.value, kind: d.kind });
    const v = [...Array.from(el.childNodes)].find((n) => n.localName === "v");
    if (v) el.removeChild(v);
    el.removeAttribute("t");
  }
  sheet.edit();
}
const dir = mkdtempSync(join(tmpdir(), "kontor-lo-"));
const stripped = join(dir, "stripped.xlsx");
writeFileSync(stripped, book.package.save());
execFileSync("soffice", ["-env:UserInstallation=file://" + join(dir, "profile"), "--headless", "--convert-to", "csv:Text - txt - csv (StarCalc):44,34,76,1,,1033,false,true,false,false,false,-1", "--outdir", dir, stripped], { stdio: "pipe" });
const parse = (text) => {
  const rows = [];
  let row = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cur += '"'), i++;
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") row.push(cur), (cur = "");
    else if (ch === "\n") row.push(cur), rows.push(row), (row = []), (cur = "");
    else if (ch !== "\r") cur += ch;
  }
  if (cur || row.length) row.push(cur), rows.push(row);
  return rows;
};
const csv = new Map();
for (const f of readdirSync(dir)) if (f.endsWith(".csv")) csv.set(f.replace(/^stripped-/, "").replace(/\.csv$/, ""), parse(readFileSync(join(dir, f), "utf8")));
if (csv.size === 1 && book.sheets().length === 1) csv.set(book.sheets()[0].name, [...csv.values()][0]);
let ok = 0;
let bad = 0;
let uncached = 0;
for (const e of expected) {
  const grid = csv.get(e.sheet);
  const lo = grid?.[e.row]?.[e.col] ?? "";
  const where = `${e.sheet}!${cellName(e.row, e.col)}`;
  if (e.kind === "empty") {
    uncached++;
    if (verbose) console.log(`no cache  ${where}  =${e.formula}  LibreOffice: ${lo}`);
    continue;
  }
  let same;
  // LibreOffice writes percentages and dates as shown; turn them back into numbers.
  let loNum = Number(lo);
  const pct = /^(-?[\d.]+(?:E[-+]?\d+)?)%$/i.exec(lo);
  if (pct) loNum = Number(pct[1]) / 100;
  const date = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(lo);
  if (date) loNum = Date.UTC(+date[3], +date[1] - 1, +date[2], +(date[4] ?? 0), +(date[5] ?? 0), +(date[6] ?? 0)) / 86400000 + 25569;
  if (typeof e.value === "number") same = lo !== "" && Math.abs(loNum - e.value) <= 1e-6 * Math.max(1, Math.abs(e.value));
  else if (typeof e.value === "boolean") same = lo.toUpperCase() === String(e.value).toUpperCase();
  else same = lo === String(e.value);
  if (same) ok++;
  else {
    bad++;
    console.log(`MISMATCH  ${where}  =${e.formula}  Kontor: ${JSON.stringify(e.value)}  LibreOffice: ${JSON.stringify(lo)}`);
  }
}
console.log(`${basename(file)}: ${expected.length} formulas, ${ok} match LibreOffice, ${bad} mismatch, ${uncached} without cache`);
process.exit(bad ? 1 : 0);

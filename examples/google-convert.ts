/**
 * Route A with kt: IDs: lint a Kontor file for Google, upload it with conversion, map the kt: IDs
 * onto the Google file and export a PDF next to it.
 *
 * Run: npx tsc -b && node examples/dist/google-convert.js out/demo-stage.pptx
 * Without KONTOR_GOOGLE_* variables (see docs/google-setup.md) only the offline lint runs.
 */
import * as google from "@kontor/google";
import { Deck, inspectDeck } from "@kontor/pptx";
import { Document, inspectDocument } from "@kontor/docx";
import { Workbook, inspectWorkbook } from "@kontor/xlsx";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";


const path = process.argv[2];
if (!path) {
  console.error("Usage: node examples/dist/google-convert.js <file.pptx|docx|xlsx>");
  process.exit(1);
}
const data = new Uint8Array(readFileSync(path));
const ext = path.toLowerCase().split(".").pop();

let inspect: unknown;
if (ext === "pptx") {
  inspect = inspectDeck(Deck.open(data));
} else if (ext === "docx") {
  inspect = inspectDocument(Document.open(data));
} else {
  inspect = inspectWorkbook(Workbook.open(data));
}

const findings = google.lintForGoogle(inspect, google.scanOoxmlFeatures(data));
console.log(`Google lint for ${basename(path)}: ${findings.length} finding(s)`);
for (const f of findings) console.log(`  ${f.severity.padEnd(7)} ${f.rule}${f.slide ? ` (slide ${f.slide})` : ""}: ${f.message}`);

google.loadDotEnv();
if (!google.hasGoogleEnv()) {
  console.log("\nNo KONTOR_GOOGLE_* credentials - skipping the upload (see docs/google-setup.md).");
  process.exit(0);
}

const client = new google.GoogleClient(google.authFromEnv());
const { file, ids } = await google.convertWithIds(client, { name: basename(path), data, sourceInspect: inspect });
console.log(`\nConverted to Google ${file.kind}: ${file.webViewLink ?? file.id}`);
console.log(`kt: IDs mapped ${Object.keys(ids.mapped).length}, unmatched ${ids.unmatched.length}, ambiguous ${ids.ambiguous.length}, unsaved ${ids.unsaved.length}`);
if (ids.unmatched.length) console.log(`  unmatched: ${ids.unmatched.join(", ")}`);
if (ids.ambiguous.length) console.log(`  ambiguous: ${ids.ambiguous.join(", ")}`);

const pdf = await google.exportFile(client, file.id, "pdf");
const target = new URL(`../../out/google-${basename(path).replace(/\.\w+$/, "")}.pdf`, import.meta.url);
writeFileSync(target, pdf);
console.log(`PDF export: ${target.pathname}`);

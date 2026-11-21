#!/usr/bin/env node
// OOXML validator: XSD validation (ECMA-376 Transitional + Microsoft extension schemas) via xmllint,
// plus structural package checks. Usage: validate.mjs <file.pptx|docx|xlsx> [--json] [-q] [--max-errors N] [--keep]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseXml, serialize, walk } from './lib/xml.mjs';
import { NS_MC, resolveMc } from './lib/mc.mjs';
import { checkStructure } from './lib/structure.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); return i >= 0; };
const json = flag('--json'); const quiet = flag('-q'); const keep = flag('--keep');
let maxErrors = 8;
{ const i = args.indexOf('--max-errors'); if (i >= 0) { maxErrors = Number(args[i + 1]); args.splice(i, 2); } }
const file = args[0];
if (!file || args.length > 1) { console.error('usage: validate.mjs <file.pptx|docx|xlsx> [--json] [-q] [--max-errors N] [--keep]'); process.exit(2); }
if (!fs.existsSync(file)) { console.error(`no such file: ${file}`); process.exit(2); }
const allXsd = path.join(here, 'schemas/all.xsd');
if (!fs.existsSync(allXsd)) { console.error('schemas missing: run tools/validate/fetch-schemas.sh first'); process.exit(2); }
if (spawnSync('xmllint', ['--version']).error) { console.error('xmllint not found (libxml2)'); process.exit(2); }

// ---- namespaces
const targetNs = (f) => fs.readFileSync(f, 'utf8').match(/targetNamespace="([^"]+)"/)?.[1];
const ecmaDir = path.join(here, 'schemas/ecma');
const coreNs = new Set(fs.readdirSync(ecmaDir).filter((f) => f.endsWith('.xsd')).map((f) => targetNs(path.join(ecmaDir, f))));
for (const n of ['http://www.w3.org/XML/1998/namespace', 'http://www.w3.org/2000/xmlns/',
  'http://schemas.openxmlformats.org/package/2006/relationships', 'http://schemas.openxmlformats.org/package/2006/content-types',
  'http://schemas.openxmlformats.org/package/2006/metadata/core-properties', 'http://purl.org/dc/elements/1.1/',
  'http://purl.org/dc/terms/', 'http://purl.org/dc/dcmitype/']) coreNs.add(n);
const allNs = new Set([...fs.readFileSync(allXsd, 'utf8').matchAll(/namespace="([^"]+)"/g)].map((m) => m[1]));
const knownNs = new Set([...allNs].filter((n) => !coreNs.has(n)));
const PREFIX = { 'http://www.w3.org/XML/1998/namespace': 'xml', 'http://schemas.openxmlformats.org/presentationml/2006/main': 'p', 'http://schemas.openxmlformats.org/drawingml/2006/main': 'a',
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main': 'w', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main': 'x',
  'http://schemas.openxmlformats.org/drawingml/2006/chart': 'c', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships': 'r',
  'http://schemas.microsoft.com/office/powerpoint/2010/main': 'p14', 'http://schemas.microsoft.com/office/powerpoint/2012/main': 'p15',
  'http://schemas.microsoft.com/office/powerpoint/2015/09/main': 'p159', 'http://schemas.microsoft.com/office/drawing/2010/main': 'a14',
  'http://schemas.microsoft.com/office/word/2010/wordml': 'w14', 'http://schemas.microsoft.com/office/word/2012/wordml': 'w15',
  'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main': 'x14', 'http://schemas.openxmlformats.org/package/2006/relationships': 'rel',
  'http://schemas.openxmlformats.org/package/2006/content-types': 'ct', 'http://schemas.openxmlformats.org/officeDocument/2006/sharedTypes': 's' };
const short = (msg) => msg.replace(/\{([^}]+)\}/g, (_, ns) => (PREFIX[ns] ?? ns.split('/').slice(-2).join('/')) + ':').replace(/:(?=[A-Za-z_])/g, ':').replace(/([a-z0-9]+):([A-Za-z_])/gi, '$1:$2');

// ---- unpack
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kontor-validate-'));
const pkgDir = path.join(work, 'pkg'); fs.mkdirSync(pkgDir);
const un = spawnSync('unzip', ['-qq', '-o', path.resolve(file), '-d', pkgDir], { encoding: 'utf8' });
if (un.status !== 0 && un.status !== 1) { console.error(`cannot unzip ${file}: ${(un.stderr || un.stdout).trim()}`); process.exit(2); }
const parts = new Map();
(function scan(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) scan(p);
    else { const name = '/' + path.relative(pkgDir, p).split(path.sep).join('/'); parts.set(name.toLowerCase(), { name, abs: p }); }
  }
})(pkgDir);
const read = (name) => fs.readFileSync(parts.get(name.toLowerCase()).abs, 'utf8');
const resolveOpts = { coreNs, knownNs };
const fallbackCache = new Map();
const fallbackTree = (name) => {
  if (!fallbackCache.has(name)) { const r = parseXml(read(name)); resolveMc(r, 'fallback', resolveOpts); fallbackCache.set(name, r); }
  return fallbackCache.get(name);
};

// ---- structure
const { issues: structural, contentTypeOf } = checkStructure({ parts, read, resolved: fallbackTree });

// ---- schema validation
const kindOf = (ct) => {
  if (/relationships\+xml$/.test(ct)) return 'rels';
  const t = ct.replace(/\+xml$/, '').split('/').pop().split('.');
  let k = t.pop();
  if (k === 'main') { k = t.pop(); }
  return k;
};
const results = []; // {part, kind, status:'ok'|'fail'|'skip', variant errors}
const jobs = []; // {part, variant, tmp, text}
let n = 0;
for (const { name } of [...parts.values()].sort((a, b) => a.name.localeCompare(b.name))) {
  if (name === '/[Content_Types].xml' || name.toLowerCase().endsWith('.rels') || /\.xml$/i.test(name) || /\+xml$/.test(contentTypeOf(name) ?? '')) {
    const isRels = name.toLowerCase().endsWith('.rels');
    const ct = name === '/[Content_Types].xml' ? 'application/vnd.openxmlformats-package.content-types+xml'
      : isRels ? 'application/vnd.openxmlformats-package.relationships+xml' : (contentTypeOf(name) ?? '');
    const kind = name === '/[Content_Types].xml' ? 'content-types' : kindOf(ct);
    const res = { part: name, kind, status: 'ok', errors: [] };
    results.push(res);
    let root;
    try { root = parseXml(read(name)); } catch (e) { res.status = 'fail'; res.errors.push({ variant: 'raw', line: 0, message: 'not well-formed: ' + e.message }); continue; }
    if (!(coreNs.has(root.ns) || allNs.has(root.ns))) { res.status = 'skip'; res.reason = `no schema for root namespace ${root.ns || '(none)'}`; continue; }
    if (!/\+xml$/.test(ct)) {
      res.status = 'skip'; res.reason = `content type ${ct || '(none)'}`;
      if (allNs.has(root.ns) && ct && !name.startsWith('/customXml/')) structural.push({ part: name, check: 'content-type', message: `root element is in OOXML namespace ${root.ns}, but the content type is ${ct}` });
      continue;
    }
    if (/vmlDrawing|inkml/i.test(ct)) { res.status = 'skip'; res.reason = 'legacy content type'; continue; }
    const variants = ['fallback'];
    const hasAlt = [...walk(root)].some((e) => e.ns === NS_MC && e.local === 'AlternateContent');
    if (hasAlt) variants.push('choice');
    for (const variant of variants) {
      const r = parseXml(read(name));
      const stats = resolveMc(r, variant, resolveOpts);
      res.stripped = (res.stripped ?? 0) + stats.strippedAttrs;
      const text = serialize(r);
      const tmp = path.join(work, `p${++n}.xml`);
      fs.writeFileSync(tmp, text);
      jobs.push({ res, variant, tmp, lines: text.split('\n') });
    }
  } else results.push({ part: name, kind: '-', status: 'skip', reason: 'not XML', errors: [] });
}

// Deviations from the transitional XSD that PowerPoint itself writes and reads.
// a:buSzPct: the schema wants "50%", PowerPoint writes thousandths of a percent (val="50000", 25000..400000).
function acceptedDeviation(message, line) {
  if (/buSzPct/.test(message) && /attribute 'val'/.test(message) && /pattern/.test(message)) {
    const v = /<a:buSzPct val="(\d+)"/.exec(line);
    return !!v && Number(v[1]) >= 25000 && Number(v[1]) <= 400000;
  }
  return false;
}

const byTmp = new Map(jobs.map((j) => [j.tmp, j]));
for (let i = 0; i < jobs.length; i += 80) {
  const chunk = jobs.slice(i, i + 80);
  const r = spawnSync('xmllint', ['--noout', '--nonet', '--schema', allXsd, ...chunk.map((j) => j.tmp)], { encoding: 'utf8', maxBuffer: 1 << 28 });
  for (const line of r.stderr.split('\n')) {
    const m = line.match(/^(.+?\.xml):(\d+): (?:element [^:]*: )?(?:Schemas validity|parser|Schemas parser) error : (.*)$/);
    if (m && byTmp.has(m[1])) {
      const j = byTmp.get(m[1]);
      const ctx = (j.lines[Number(m[2]) - 1] ?? '').trim().slice(0, 110);
      if (acceptedDeviation(m[3], j.lines[Number(m[2]) - 1] ?? '')) { j.res.accepted = (j.res.accepted ?? 0) + 1; continue; }
      j.res.status = 'fail';
      j.res.errors.push({ variant: j.variant, line: Number(m[2]), message: short(m[3]).slice(0, 300), context: ctx });
    } else if (/failed to load|WXS schema .* failed to compile|Schemas parser error/.test(line) && !m) {
      console.error('xmllint: ' + line.slice(0, 300));
    }
  }
}

// ---- report
const failedParts = results.filter((r) => r.status === 'fail');
const summary = {
  file, parts: results.length, validated: results.filter((r) => r.status !== 'skip').length, ok: results.filter((r) => r.status === 'ok').length,
  failed: failedParts.length, skipped: results.filter((r) => r.status === 'skip').length, structuralIssues: structural.length,
  schemaCoverage: { extensionNamespaces: knownNs.size },
};
const ok = failedParts.length === 0 && structural.length === 0;
if (json) {
  console.log(JSON.stringify({ ok, summary, parts: results.map((r) => ({ part: r.part, kind: r.kind, status: r.status, reason: r.reason, strippedExtAttrs: r.stripped, errors: r.errors })), structural }, null, 1));
} else {
  for (const r of results) {
    if (r.status === 'ok') { if (!quiet) console.log(`OK    ${r.part}  [${r.kind}]`); continue; }
    if (r.status === 'skip') { if (!quiet) console.log(`SKIP  ${r.part}  (${r.reason})`); continue; }
    console.log(`FAIL  ${r.part}  [${r.kind}]  ${r.errors.length} error(s)`);
    for (const e of r.errors.slice(0, maxErrors)) {
      console.log(`      ${e.variant === 'choice' ? '[mc:Choice] ' : ''}line ${e.line}: ${e.message}`);
      if (e.context) console.log(`        ${e.context}`);
    }
    if (r.errors.length > maxErrors) console.log(`      ... ${r.errors.length - maxErrors} more`);
  }
  for (const s of structural) console.log(`STRUCT ${s.check}  ${s.part}: ${s.message}`);
  console.log(`\n${ok ? 'VALID' : 'INVALID'}: ${summary.validated} parts checked, ${summary.ok} ok, ${summary.failed} failed, ${summary.skipped} skipped; ${structural.length} structural issue(s)`);
}
if (keep) console.error(`work dir kept: ${work}`); else fs.rmSync(work, { recursive: true, force: true });
process.exit(ok ? 0 : 1);

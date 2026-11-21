// Post-processes the downloaded XSDs and generates schemas/all.xsd (one wrapper importing everything).
// Extension schemas that libxml2 cannot compile are dropped and listed in schemas/skipped.txt.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), 'schemas');
const ECMA_NS_PREFIXES = [
  'http://schemas.openxmlformats.org/drawingml/2006/', 'http://schemas.openxmlformats.org/presentationml/2006/',
  'http://schemas.openxmlformats.org/spreadsheetml/2006/', 'http://schemas.openxmlformats.org/wordprocessingml/2006/',
  'http://schemas.openxmlformats.org/officeDocument/2006/', 'urn:schemas-microsoft-com:',
];
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.xsd') ? [path.join(d, e.name)] : []);

const nsOf = (file) => fs.readFileSync(file, 'utf8').match(/targetNamespace="([^"]+)"/)?.[1];

// 1. strip schemaLocation from imports/includes that point to docx4j's private copies of ECMA schemas
const extFiles = walk(path.join(root, 'ext'));
for (const f of extFiles) {
  let s = fs.readFileSync(f, 'utf8');
  s = s.replace(/<(xsd|xs):(import|include)\b[^>]*>/g, (tag) => {
    const loc = tag.match(/schemaLocation="([^"]+)"/)?.[1];
    if (!loc) return tag;
    const ns = tag.match(/namespace="([^"]+)"/)?.[1];
    const target = path.resolve(path.dirname(f), loc);
    const isEcma = ns && (ECMA_NS_PREFIXES.some((p) => ns.startsWith(p)) || ns === XML_NS);
    if (isEcma || !fs.existsSync(target)) return tag.replace(/\s*schemaLocation="[^"]+"/, '');
    return tag;
  });
  fs.writeFileSync(f, s);
}

// 1b. docx4j's schemas use ECMA 2nd-edition type placement (e.g. a:ST_Guid, w:ST_OnOff). In the 5th edition these
// live in the sharedTypes namespace, so add thin aliases to the ECMA files (idempotent). Also libxml2 rejects
// facets on the union a:ST_Percentage, so restrict the integer member instead.
const S_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/sharedTypes';
const COMPAT = {
  'dml-main.xsd': { ST_Guid: 's:ST_Guid', ST_TextLanguageID: 'xsd:string' },
  'wml.xsd': { ST_HexColorRGB: 's:ST_HexColorRGB', ST_OnOff: 's:ST_OnOff', ST_String: 's:ST_String', ST_UnsignedDecimalNumber: 's:ST_UnsignedDecimalNumber' },
  'sml.xsd': { ST_Guid: 's:ST_Guid', ST_Xstring: 's:ST_Xstring' },
};
for (const [file, types] of Object.entries(COMPAT)) {
  const p = path.join(root, 'ecma', file);
  let s = fs.readFileSync(p, 'utf8');
  if (s.includes('kontor-compat')) continue;
  const add = Object.entries(types).map(([n, b]) =>
    `  <xsd:simpleType name="${n}" xmlns:s="${S_NS}"><xsd:restriction base="${b}"/></xsd:simpleType>`).join('\n');
  s = s.replace(/<\/xsd:schema>\s*$/, `  <!-- kontor-compat: aliases for MS extension schemas -->\n${add}\n</xsd:schema>\n`);
  fs.writeFileSync(p, s);
}
for (const f of extFiles) {
  const s = fs.readFileSync(f, 'utf8');
  const fixed = s.replaceAll('base="a:ST_Percentage"', 'base="a:ST_PercentageDecimal"')
    .replaceAll('w:BooleanDefaultTrue', 'w:CT_OnOff') // 2nd-ed name of CT_OnOff
    .replace(/\b(type|ref|base)="([^"]*?)\s+"/g, '$1="$2"'); // stray trailing blanks in QNames
  if (fixed !== s) fs.writeFileSync(f, fixed);
}

// 2. the xml: namespace (xml:space, xml:lang) is imported without location by ECMA schemas
const xmlXsd = path.join(root, 'ext/wml/xml.xsd');
const ecmaFiles = walk(path.join(root, 'ecma')).sort();
const imp = (f) => `  <xs:import namespace="${nsOf(f)}" schemaLocation="${path.relative(root, f)}"/>`;
const wrap = (files) => `<?xml version="1.0"?>\n<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">\n${files.map(imp).join('\n')}\n</xs:schema>\n`;

const base = [...(fs.existsSync(xmlXsd) ? [xmlXsd] : []), ...ecmaFiles];
const compiles = (files) => {
  const tmp = path.join(root, '_probe.xsd');
  fs.writeFileSync(tmp, wrap(files));
  const r = spawnSync('xmllint', ['--noout', '--schema', tmp, path.join(root, '_probe.xml')], { encoding: 'utf8' });
  fs.rmSync(tmp);
  const out = r.stderr + r.stdout;
  return { ok: !/failed to compile|Schemas parser error|WXS schema .* failed/.test(out), out };
};
fs.writeFileSync(path.join(root, '_probe.xml'), '<probe/>');

// 3. add extension schemas one by one, keep only those that still compile
const kept = [];
const skipped = [];
if (!compiles(base).ok) { console.error('ECMA base schemas do not compile:\n' + compiles(base).out.slice(0, 2000)); process.exit(1); }
const nsOwner = new Map();
// larger files first: a namespace split over several files is merged into its biggest file via xsd:include
const bySize = (a, b) => fs.statSync(b).size - fs.statSync(a).size || a.localeCompare(b);
let pending = extFiles.filter((x) => x !== xmlXsd && nsOf(x)).sort(bySize);
const reasons = new Map();
// repeat until a pass adds nothing: a schema may depend on one that sorts later
for (let progress = true; progress && pending.length;) {
  progress = false;
  const retry = [];
  for (const f of pending) {
    const ns = nsOf(f);
    if (nsOwner.has(ns)) {
      const owner = nsOwner.get(ns);
      const orig = fs.readFileSync(owner, 'utf8');
      const inc = `  <xsd:include schemaLocation="${path.relative(path.dirname(owner), f)}"/>\n`;
      fs.writeFileSync(owner, orig.replace(/(<xsd:schema\b[^>]*>)/, `$1\n${inc}`));
      const r = compiles([...base, ...kept]);
      if (r.ok) { progress = true; continue; }
      fs.writeFileSync(owner, orig);
      reasons.set(f, 'include into ' + path.basename(owner) + ' failed: ' + (r.out.split('\n').find((l) => /error/i.test(l)) ?? ''));
      retry.push(f);
      continue;
    }
    const r = compiles([...base, ...kept, f]);
    if (r.ok) { kept.push(f); nsOwner.set(ns, f); progress = true; }
    else { reasons.set(f, r.out.split('\n').find((l) => /error/i.test(l)) ?? ''); retry.push(f); }
  }
  pending = retry;
}
for (const f of pending) skipped.push(`${path.relative(root, f)}  ${reasons.get(f).replaceAll(root + '/', '').slice(0, 220)}`);
fs.rmSync(path.join(root, '_probe.xml'));
fs.writeFileSync(path.join(root, 'all.xsd'), wrap([...base, ...kept]));
fs.writeFileSync(path.join(root, 'skipped.txt'), skipped.join('\n') + '\n');
console.log(`all.xsd: ${base.length} base + ${kept.length} extension schemas; skipped ${skipped.length} (see schemas/skipped.txt)`);

#!/usr/bin/env node
// Self-test: known-good real Office files must validate; mutated/broken copies must fail with the expected message.
// Run: node tools/validate/test/selftest.mjs   (needs schemas: tools/validate/fetch-schemas.sh)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname);
const fx = (n) => path.join(here, 'fixtures', n);
const validate = path.join(here, '..', 'validate.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kontor-selftest-'));
let failures = 0;

const run = (file) => {
  const r = spawnSync('node', [validate, file, '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  let j = null; try { j = JSON.parse(r.stdout); } catch { /* keep null */ }
  return { code: r.status, json: j, text: r.stdout + r.stderr };
};
const messages = (j) => [...j.parts.flatMap((p) => p.errors.map((e) => `${p.part}: ${e.variant}: ${e.message}`)), ...j.structural.map((s) => `${s.check}: ${s.part}: ${s.message}`)].join('\n');
const check = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '\n      ' + detail}`); if (!cond) failures++; };

/** Copy `src` to a new zip with text edits {part: (text) => text}; asserts each edit changed something. */
function mutate(src, name, edits, { remove = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'm-'));
  spawnSync('unzip', ['-qq', '-o', src, '-d', dir]);
  for (const [part, fn] of Object.entries(edits)) {
    const p = path.join(dir, part); const t = fs.readFileSync(p, 'utf8'); const u = fn(t);
    if (u === t) throw new Error(`mutation ${name}/${part} changed nothing`);
    fs.writeFileSync(p, u);
  }
  for (const r of remove) fs.rmSync(path.join(dir, r));
  const out = path.join(tmp, name);
  spawnSync('zip', ['-qr', '-X', out, '.'], { cwd: dir });
  return out;
}
const expectFail = (name, file, re) => {
  const r = run(file);
  const m = r.json ? messages(r.json) : r.text;
  check(`${name} -> exit 1 and /${re.source}/`, r.code === 1 && re.test(m), `exit=${r.code}\n${m.slice(0, 600)}`);
};

// ---- positives: real files written by PowerPoint/Word/Excel (see fixtures/NOTICE.md)
for (const f of ['default.pptx', 'office-text-effects.pptx', 'office-animation-chart.pptx', 'office-ext-emptyslide.pptx', 'office-comments-ac.docx', 'office-ext-bing.xlsx', 'office-worksheets.xlsx']) {
  const r = run(fx(f));
  check(`valid: ${f}`, r.code === 0, r.json ? messages(r.json).slice(0, 600) : r.text.slice(0, 600));
}

// ---- hand-built minimal docx (valid), then broken variants of it
const mini = path.join(tmp, 'mini-src'); fs.mkdirSync(path.join(mini, '_rels'), { recursive: true }); fs.mkdirSync(path.join(mini, 'word'));
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
fs.writeFileSync(path.join(mini, '[Content_Types].xml'), '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
fs.writeFileSync(path.join(mini, '_rels/.rels'), '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
fs.writeFileSync(path.join(mini, 'word/document.xml'), `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`);
const miniZip = path.join(tmp, 'mini.docx');
spawnSync('zip', ['-qr', '-X', miniZip, '.'], { cwd: mini });
check('valid: hand-built minimal docx', run(miniZip).code === 0, run(miniZip).text.slice(0, 400));
expectFail('minimal docx, unknown element', mutate(miniZip, 'mini-bad-el.docx', { 'word/document.xml': (t) => t.replace('<w:r>', '<w:bogus/><w:r>') }), /bogus/);
expectFail('minimal docx, rel target missing', mutate(miniZip, 'mini-bad-rel.docx', { '_rels/.rels': (t) => t.replace('word/document.xml', 'word/nope.xml') }), /rel-target.*nope\.xml/);
expectFail('minimal docx, no content type', mutate(miniZip, 'mini-bad-ct.docx', { '[Content_Types].xml': (t) => t.replace(/<Override[^>]*\/>/, '') }), /document\.xml/);
expectFail('minimal docx, not well-formed', mutate(miniZip, 'mini-bad-xml.docx', { 'word/document.xml': (t) => t.replace('</w:body>', '') }), /not well-formed/);

// ---- known quirk in the python-docx template: w:zoom without the required w:percent (a real schema finding)
expectFail('python-docx template: w:zoom lacks percent', fx('default.docx'), /w:zoom.*percent/);

// ---- mutations of real PowerPoint files
const tx = fx('office-text-effects.pptx');
expectFail('slide: invalid attribute value', mutate(tx, 'bad-attr.pptx', { 'ppt/slides/slide1.xml': (t) => t.replace(/(<a:off x=")[^"]*"/, '$1abc"') }), /slide1\.xml: fallback: .*(off|x).*abc/s);
expectFail('slide: duplicate shape id', mutate(tx, 'dup-id.pptx', { 'ppt/slides/slide1.xml': (t) => { let n = 0; return t.replace(/(<p:cNvPr id=")(\d+)"/g, (m, a, id) => (++n === 3 ? `${a}1"` : m)); } }), /shape-id.*slide1\.xml.*used 2 times/);
expectFail('slide: relationship target missing', mutate(tx, 'bad-target.pptx', { 'ppt/slides/_rels/slide1.xml.rels': (t) => t.replace(/Target="[^"]*slideLayout\d+\.xml"/, 'Target="../slideLayouts/slideLayout99.xml"') }), /rel-target.*slideLayout99/);
expectFail('presentation: dangling r:id', mutate(tx, 'bad-rid.pptx', { 'ppt/presentation.xml': (t) => t.replace(/(<p:sldId [^>]*r:id=")[^"]*"/, '$1rId999"') }), /r:id.*rId999/);
expectFail('animation: spid points to no shape', mutate(fx('office-animation-chart.pptx'), 'bad-spid.pptx', { 'ppt/slides/slide1.xml': (t) => t.replace(/spid="6"/, 'spid="77"') }), /timing-spid.*77/);
expectFail('p14 extension schema is applied (creationId)', mutate(fx('office-ext-emptyslide.pptx'), 'bad-p14.pptx', { 'ppt/slides/slide1.xml': (t) => t.replace(/(<p14:creationId [^>]*val=")\d+"/, '$1notanumber"') }), /p14:creationId|notanumber/);
expectFail('mc:Choice branch is validated too', mutate(fx('office-ext-emptyslide.pptx'), 'bad-choice.pptx', { 'ppt/slideMasters/slideMaster1.xml': (t) => t.replace(/(<mc:Choice[^>]*>\s*<p:oleObj[^>]*imgW=")\d+"/, '$1abc"') }), /choice: .*abc/);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} self-test(s) FAILED` : '\nall self-tests passed');
process.exit(failures ? 1 : 0);

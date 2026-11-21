// Minimal namespace-aware XML parser/serializer (no dependencies). Enough for OOXML parts, which are
// machine-written, well-formed XML. Text and attribute values are kept raw (still entity-escaped) so that
// serialization round-trips without re-escaping.
const NS_XMLNS = 'http://www.w3.org/2000/xmlns/';
export const NS_XML = 'http://www.w3.org/XML/1998/namespace';

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
  });
}

/** @returns {{name,prefix,local,ns,attrs:{name,prefix,local,ns,value}[],children:any[],parent:any,scope:Map}} */
export function parseXml(src) {
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  let i = 0;
  let root = null;
  let cur = null;
  const n = src.length;
  const err = (m) => { throw new Error(`XML parse error at offset ${i}: ${m}`); };
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i && cur) cur.children.push({ text: src.slice(i, lt) });
    i = lt;
    if (src.startsWith('<?', i)) { const e = src.indexOf('?>', i); if (e < 0) err('unterminated PI'); i = e + 2; continue; }
    if (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i); if (e < 0) err('unterminated comment'); i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i); if (e < 0) err('unterminated CDATA');
      const raw = src.slice(i + 9, e).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (cur) cur.children.push({ text: raw });
      i = e + 3; continue;
    }
    if (src.startsWith('<!', i)) { const e = src.indexOf('>', i); i = e + 1; continue; } // DOCTYPE (no internal subset support)
    if (src[i + 1] === '/') {
      const e = src.indexOf('>', i); if (e < 0) err('unterminated end tag');
      if (!cur) err('unexpected end tag');
      if (src.slice(i + 2, e).trim() !== cur.name) err(`end tag </${src.slice(i + 2, e).trim()}> does not match <${cur.name}>`);
      cur = cur.parent; i = e + 1; continue;
    }
    // start tag: find end honoring quotes
    let j = i + 1; let q = null;
    for (; j < n; j++) {
      const c = src[j];
      if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') break;
    }
    if (j >= n) err('unterminated start tag');
    let body = src.slice(i + 1, j);
    const selfClose = body.endsWith('/');
    if (selfClose) body = body.slice(0, -1);
    const nm = body.match(/^[^\s/>]+/); if (!nm) err('bad tag');
    const name = nm[0];
    const attrs = [];
    const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    re.lastIndex = nm[0].length;
    let m;
    while ((m = re.exec(body))) {
      const raw = m[2] !== undefined ? m[2] : m[3].replace(/"/g, '&quot;');
      attrs.push({ name: m[1], value: raw });
    }
    const scope = new Map(cur ? cur.scope : [['xml', NS_XML]]);
    for (const a of attrs) {
      if (a.name === 'xmlns') scope.set('', a.value);
      else if (a.name.startsWith('xmlns:')) scope.set(a.name.slice(6), a.value);
    }
    const split = (qn) => { const k = qn.indexOf(':'); return k < 0 ? ['', qn] : [qn.slice(0, k), qn.slice(k + 1)]; };
    const [prefix, local] = split(name);
    const el = { name, prefix, local, ns: scope.get(prefix) ?? '', attrs, children: [], parent: cur, scope };
    for (const a of attrs) {
      const [p, l] = split(a.name);
      a.prefix = p; a.local = l;
      a.ns = a.name === 'xmlns' || p === 'xmlns' ? NS_XMLNS : p ? (scope.get(p) ?? '') : '';
    }
    if (cur) cur.children.push(el); else if (root) err('multiple roots'); else root = el;
    if (!selfClose) cur = el;
    i = j + 1;
  }
  if (!root) throw new Error('XML parse error: no root element');
  if (cur) throw new Error(`XML parse error: <${cur.name}> is not closed`);
  return root;
}

export const attr = (el, local, ns = '') => el.attrs.find((a) => a.local === local && a.ns === ns)?.value;
export const elements = (el) => el.children.filter((c) => c.name !== undefined);
export function* walk(el) { yield el; for (const c of el.children) if (c.name !== undefined) yield* walk(c); }

/** Serializes with every element start on its own line, so validator line numbers point at elements. */
export function serialize(root) {
  const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'];
  const rec = (el) => {
    let s = '\n<' + el.name;
    for (const a of el.attrs) s += ` ${a.name}="${a.value}"`;
    if (!el.children.length) { out.push(s + '/>'); return; }
    out.push(s + '>');
    for (const c of el.children) { if (c.name !== undefined) rec(c); else out.push(c.text); }
    out.push('</' + el.name + '>');
  };
  rec(root);
  return out.join('') + '\n';
}

// Structural checks a schema cannot express: relationships, content types, shape ids, r:id and spid references.
import path from 'node:path';
import { attr, decodeEntities, parseXml, walk } from './xml.mjs';

export const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const REL_PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT_PKG = 'http://schemas.openxmlformats.org/package/2006/content-types';
const SHAPE_PARTS = /^\/ppt\/(slides|slideLayouts|slideMasters|notesSlides|handoutMasters|notesMasters)\/[^/]+\.xml$/i;

const norm = (p) => p.replace(/\\/g, '/');
export const relsPathFor = (part) => { const d = path.posix.dirname(part); return `${d === '/' ? '' : d}/_rels/${path.posix.basename(part)}.rels`; };

/** @param pkg {parts: Map<lowerName, {name}>, read: (name)=>string, resolved: (name)=>root (MC-resolved fallback view)} part names start with '/' */
export function checkStructure(pkg) {
  const issues = []; // {part, check, message}
  const add = (part, check, message) => issues.push({ part, check, message });
  const has = (name) => pkg.parts.has(name.toLowerCase());

  // --- [Content_Types].xml
  const ctName = '/[Content_Types].xml';
  const defaults = new Map(); const overrides = new Map();
  if (!has(ctName)) add(ctName, 'content-types', 'missing [Content_Types].xml');
  else {
    const ct = parseXml(pkg.read(ctName));
    if (ct.ns !== CT_PKG) add(ctName, 'content-types', 'root is not {content-types}Types');
    for (const e of walk(ct)) {
      if (e.local === 'Default') defaults.set((attr(e, 'Extension') ?? '').toLowerCase(), attr(e, 'ContentType'));
      if (e.local === 'Override') {
        const pn = attr(e, 'PartName') ?? '';
        if (overrides.has(pn.toLowerCase())) add(ctName, 'content-types', `duplicate Override for ${pn}`);
        overrides.set(pn.toLowerCase(), attr(e, 'ContentType'));
        if (!has(pn)) add(ctName, 'content-types', `Override points to missing part ${pn}`);
      }
    }
  }
  const contentTypeOf = (name) => {
    const o = overrides.get(name.toLowerCase());
    if (o) return o;
    const ext = path.posix.basename(name).split('.').pop().toLowerCase();
    return defaults.get(ext);
  };
  for (const { name } of pkg.parts.values()) {
    if (name === ctName) continue;
    if (!contentTypeOf(name)) add(name, 'content-type', 'part has no content type (no Override, no Default for its extension)');
  }

  // --- relationships: collect ids per source part, check targets
  const relIds = new Map(); // source part (lower) -> Set(Id)
  for (const { name } of pkg.parts.values()) {
    if (!name.toLowerCase().endsWith('.rels')) continue;
    let root;
    try { root = parseXml(pkg.read(name)); } catch (e) { add(name, 'rels', 'not well-formed: ' + e.message); continue; }
    const m = name.match(/^(.*)\/_rels\/(.*)\.rels$/i);
    if (!m) { add(name, 'rels', 'relationships part outside a _rels folder'); continue; }
    const srcPart = m[2] === '' ? '/' : `${m[1]}/${m[2]}`;
    const baseDir = path.posix.dirname(srcPart);
    const ids = new Set();
    for (const r of walk(root)) {
      if (r.local !== 'Relationship' || r.ns !== REL_PKG) continue;
      const id = attr(r, 'Id'); const target = attr(r, 'Target'); const mode = attr(r, 'TargetMode');
      if (ids.has(id)) add(name, 'rels', `duplicate relationship Id ${id}`);
      ids.add(id);
      if (mode === 'External' || target === undefined) continue;
      let t = decodeEntities(target);
      t = t.split('#')[0];
      let abs;
      try { abs = decodeURIComponent(t); } catch { abs = t; }
      abs = norm(abs.startsWith('/') ? abs : path.posix.join(baseDir, abs));
      if (!has(abs)) add(name, 'rel-target', `${id} -> ${target}: target part does not exist`);
    }
    relIds.set(srcPart.toLowerCase(), ids);
  }

  // --- per-part checks on the raw (unresolved) XML: r:id references, shape ids, animation spids
  for (const { name } of pkg.parts.values()) {
    const ctype = contentTypeOf(name) ?? '';
    if (!/\+xml$/.test(ctype) || name.toLowerCase().endsWith('.rels') || name === ctName) continue;
    let root;
    try { root = parseXml(pkg.read(name)); } catch (e) { add(name, 'xml', 'not well-formed: ' + e.message); continue; }
    const ids = relIds.get(name.toLowerCase()) ?? new Set();
    const used = [];
    const shapeIds = new Map(); // id -> count
    const spids = [];
    let inTiming = 0;
    const rec = (el) => {
      for (const a of el.attrs) if (a.ns === NS_R && a.value !== '') used.push([a.local, a.value]); // r:blip="" means unset
      if (el.ns === NS_P && el.local === 'cNvPr') {
        const id = attr(el, 'id');
        if (id !== undefined) shapeIds.set(id, (shapeIds.get(id) ?? 0) + 1);
      }
      const timing = el.ns === NS_P && el.local === 'timing';
      if (timing) inTiming++;
      if (inTiming) { const sp = attr(el, 'spid'); if (sp !== undefined) spids.push(sp); }
      for (const c of el.children) if (c.name !== undefined) rec(c);
      if (timing) inTiming--;
    };
    rec(root);
    for (const [local, v] of used) if (!ids.has(v)) add(name, 'r:id', `r:${local}="${v}" has no matching relationship in ${relsPathFor(name)}`);
    if (SHAPE_PARTS.test(name)) {
      // Choice/Fallback copies legitimately repeat ids, so duplicates are judged on the MC-resolved fallback view.
      const dup = new Map();
      for (const e of walk(pkg.resolved(name))) {
        if (e.ns === NS_P && e.local === 'cNvPr') { const id = attr(e, 'id'); dup.set(id, (dup.get(id) ?? 0) + 1); }
      }
      for (const [id, c] of dup) if (c > 1) add(name, 'shape-id', `shape id ${id} used ${c} times`);
      for (const sp of new Set(spids)) if (!shapeIds.has(sp)) add(name, 'timing-spid', `p:timing references spid ${sp}, no shape with that id`);
    }
  }
  return { issues, contentTypeOf };
}

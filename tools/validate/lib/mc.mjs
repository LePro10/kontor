// Markup Compatibility (ECMA-376 Part 3) preprocessing, the way a consumer that understands the Microsoft
// extension namespaces sees a part:
//  - mc:AlternateContent is replaced by one branch: "fallback" (Fallback children) or "choice"
//    (first mc:Choice whose Requires namespaces are all known to us, else Fallback).
//  - mc:Ignorable / mc:MustUnderstand etc. are dropped.
//  - Attributes in extension namespaces are removed (ECMA content models do not declare them; Office ignores
//    or understands them, either way they are not schema-checkable against the base schemas).
//  - Elements in extension namespaces survive only where the base schema has a wildcard (a:ext/p:ext/...,
//    a:graphicData) or below another extension element, so they are validated against the MS schemas there.
//    Elsewhere they are removed, as an Office version that does not know them would do.
import { elements } from './xml.mjs';

export const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const WILDCARD_HOSTS = new Set(['ext', 'graphicData']);

export function resolveMc(root, mode, { coreNs, knownNs }) {
  const stats = { alternateContent: 0, strippedAttrs: 0, strippedElements: new Map() };
  const isCore = (ns) => coreNs.has(ns);

  const pickBranch = (ac) => {
    const kids = elements(ac);
    const fallback = kids.find((k) => k.ns === NS_MC && k.local === 'Fallback');
    if (mode === 'choice') {
      for (const ch of kids.filter((k) => k.ns === NS_MC && k.local === 'Choice')) {
        const req = (ch.attrs.find((a) => a.local === 'Requires' && a.ns === '')?.value ?? '').split(/\s+/).filter(Boolean);
        if (req.every((p) => knownNs.has(ch.scope.get(p)) || isCore(ch.scope.get(p)))) return ch;
      }
    }
    return fallback;
  };

  const process = (el, host) => {
    el.attrs = el.attrs.filter((a) => {
      if (a.name === 'xmlns' || a.name.startsWith('xmlns:') || a.ns === '' || isCore(a.ns)) {
        // Office writes xml:space on elements whose ECMA type does not declare it (e.g. x:t); it is always legal
        return !(a.prefix === 'xml' && a.local === 'space');
      }
      stats.strippedAttrs++;
      return false;
    });
    const out = [];
    const visit = (kids, parent) => {
      for (const c of kids) {
        if (c.name === undefined) { out.push(c); continue; }
        if (c.ns === NS_MC && c.local === 'AlternateContent') {
          stats.alternateContent++;
          const br = pickBranch(c);
          if (br) { for (const k of br.children) k.parent = el; visit(br.children, parent); }
          continue;
        }
        if (!isCore(c.ns) && !(WILDCARD_HOSTS.has(parent.local) || !isCore(parent.ns))) {
          stats.strippedElements.set(c.name, (stats.strippedElements.get(c.name) ?? 0) + 1);
          continue;
        }
        out.push(c);
        process(c, c);
      }
    };
    visit(el.children, el);
    el.children = out;
  };
  process(root, root);
  return stats;
}

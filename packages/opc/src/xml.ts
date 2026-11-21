/**
 * Thin XML helpers on top of @xmldom/xmldom: parse/serialize, a tiny path selector and
 * schema-order aware insertion. Deliberately small - no XPath engine.
 */
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import type { Document as XDocument, Element as XElement, Node as XNode } from "@xmldom/xmldom";
import { NS } from "./ns.js";

export type XmlDocument = XDocument;
export type XmlElement = XElement;
export type XmlNode = XNode;

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

export function parseXml(text: string): XmlDocument {
  const parser = new DOMParser({
    onError: (level, message) => {
      if (level !== "warning") throw new Error(`XML parse error: ${message}`);
    },
  });
  return parser.parseFromString(text, "text/xml");
}

export function serializeXml(node: XmlNode): string {
  return new XMLSerializer().serializeToString(node);
}

const decoder8 = new TextDecoder("utf-8");

export function decodeXmlBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return decoder8.decode(bytes.subarray(3));
  return decoder8.decode(bytes);
}

export function encodeXml(doc: XmlDocument): Uint8Array {
  let text = serializeXml(doc);
  // We always write UTF-8; keep the declaration honest if the source said otherwise.
  text = text.replace(/^(<\?xml[^>]*encoding=)(["'])(?!UTF-8)[^"']*\2/i, '$1"UTF-8"');
  return new TextEncoder().encode(text);
}

export function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escAttr(text: string): string {
  return esc(text).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;").replace(/\t/g, "&#9;");
}

/** Extra prefixes can be registered by format packages (keeps this module format-agnostic). */
const prefixes: Record<string, string> = { ...NS };

export function registerNamespace(prefix: string, uri: string): void {
  prefixes[prefix] = uri;
  wrapperOpen = null;
  qnCache.clear();
}

export interface QName {
  ns: string | null;
  local: string;
}

const qnCache = new Map<string, QName>();

/** Resolve "p:sp" to namespace URI + local name using the known prefix table. */
export function qn(name: string): QName {
  let q = qnCache.get(name);
  if (q) return q;
  const i = name.indexOf(":");
  if (i < 0) q = { ns: null, local: name };
  else {
    const uri = prefixes[name.slice(0, i)];
    if (!uri) throw new Error(`Unknown namespace prefix in "${name}"`);
    q = { ns: uri, local: name.slice(i + 1) };
  }
  qnCache.set(name, q);
  return q;
}

export function isElement(node: XmlNode | null | undefined): node is XmlElement {
  return !!node && node.nodeType === ELEMENT_NODE;
}

/** True if the element matches a prefixed name such as "p:sp" (compared by namespace URI). */
export function is(node: XmlElement, name: string): boolean;
export function is(node: XmlNode | null | undefined, name: string): node is XmlElement;
export function is(node: XmlNode | null | undefined, name: string): boolean {
  if (!isElement(node)) return false;
  if (name === "*") return true;
  const q = qn(name);
  return node.localName === q.local && (q.ns === null ? !node.namespaceURI : node.namespaceURI === q.ns);
}

export function children(el: XmlElement | XmlDocument, name = "*"): XmlElement[] {
  const out: XmlElement[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) if (is(n, name)) out.push(n);
  return out;
}

export function child(el: XmlElement | XmlDocument, name: string): XmlElement | null {
  for (let n = el.firstChild; n; n = n.nextSibling) if (is(n, name)) return n;
  return null;
}

export function descendants(el: XmlElement | XmlDocument, name = "*"): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (node: XmlNode) => {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (isElement(n)) {
        if (is(n, name)) out.push(n);
        walk(n);
      }
    }
  };
  walk(el);
  return out;
}

/**
 * Minimal path selector. Steps are separated by "/", "//" selects descendants, "*" matches any
 * element, and a step may carry one attribute test: `p:cNvPr[@name='kt:title']` or `[@id]`.
 * Example: select(sld, "p:cSld/p:spTree//p:cNvPr[@id='4']").
 */
export function select(ctx: XmlElement | XmlDocument, path: string): XmlElement[] {
  let current: (XmlElement | XmlDocument)[] = [ctx];
  const steps = path.split("/");
  let deep = false;
  for (const raw of steps) {
    if (raw === "") {
      deep = true;
      continue;
    }
    const m = /^([^\[]+)(?:\[@([\w:.-]+)(?:=(['"])(.*)\3)?\])?$/.exec(raw);
    if (!m) throw new Error(`Unsupported selector step "${raw}"`);
    const name = m[1]!;
    const attrName = m[2];
    const attrValue = m[4];
    const next: XmlElement[] = [];
    for (const c of current) {
      for (const e of deep ? descendants(c, name) : children(c, name)) {
        if (attrName !== undefined) {
          const v = attr(e, attrName);
          if (v === null || (m[3] !== undefined && v !== attrValue)) continue;
        }
        next.push(e);
      }
    }
    current = next;
    deep = false;
  }
  return current as XmlElement[];
}

export function selectOne(ctx: XmlElement | XmlDocument, path: string): XmlElement | null {
  return select(ctx, path)[0] ?? null;
}

/** Read an attribute; prefixed names ("r:id") are resolved by namespace. */
export function attr(el: XmlElement, name: string): string | null {
  const i = name.indexOf(":");
  if (i < 0) return el.hasAttribute(name) ? el.getAttribute(name) : null;
  const q = qn(name);
  return el.hasAttributeNS(q.ns, q.local) ? el.getAttributeNS(q.ns, q.local) : null;
}

export type AttrValue = string | number | boolean | null | undefined;

/** Set attributes; `null` removes, `undefined` leaves untouched, booleans become "1"/"0". */
export function setAttrs(el: XmlElement, attrs: Record<string, AttrValue>): XmlElement {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined) continue;
    const i = name.indexOf(":");
    if (value === null) {
      if (i < 0) el.removeAttribute(name);
      else {
        const q = qn(name);
        el.removeAttributeNS(q.ns, q.local);
      }
      continue;
    }
    const text = typeof value === "boolean" ? (value ? "1" : "0") : String(value);
    if (i < 0) el.setAttribute(name, text);
    else if (name.startsWith("xmlns:")) el.setAttributeNS(NS.xmlns, name, text);
    else el.setAttributeNS(qn(name).ns, name, text);
  }
  return el;
}

export type HChild = XmlNode | string | null | undefined | false | HChild[];

/** Hyperscript-style element builder: h(doc, "a:t", null, "text"). */
export function h(doc: XmlDocument, name: string, attrs?: Record<string, AttrValue> | null, ...kids: HChild[]): XmlElement {
  const q = qn(name);
  const el = q.ns ? doc.createElementNS(q.ns, name) : doc.createElement(name);
  if (attrs) setAttrs(el, attrs);
  const add = (k: HChild) => {
    if (k === null || k === undefined || k === false) return;
    if (Array.isArray(k)) k.forEach(add);
    else if (typeof k === "string") el.appendChild(doc.createTextNode(k));
    else el.appendChild(k.ownerDocument === doc ? k : doc.importNode(k, true));
  };
  kids.forEach(add);
  return el;
}

let wrapperOpen: string | null = null; // cached wrapper start tag, reset when prefixes change

/** Parse an XML fragment (using the known prefixes) and import its top-level elements into `doc`. */
export function fragment(doc: XmlDocument, xml: string): XmlElement[] {
  wrapperOpen ??= "<kt-root " + Object.entries(prefixes).filter(([p]) => p !== "xml" && p !== "xmlns").map(([p, u]) => `xmlns:${p}="${u}"`).join(" ") + ">";
  const parsed = parseXml(wrapperOpen + xml + "</kt-root>");
  return children(parsed.documentElement!).map((e) => doc.importNode(e, true) as XmlElement);
}

export function fragmentOne(doc: XmlDocument, xml: string): XmlElement {
  const list = fragment(doc, xml);
  if (list.length !== 1) throw new Error(`Expected exactly one root element in fragment, got ${list.length}`);
  return list[0]!;
}

/** appendChild with a useful return type (xmldom returns the base Node type). */
export function append<T extends XmlNode>(parent: XmlNode, node: T): T {
  parent.appendChild(node);
  return node;
}

export function remove(node: XmlNode): void {
  node.parentNode?.removeChild(node);
}

export function textOf(el: XmlElement): string {
  let s = "";
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === TEXT_NODE || n.nodeType === 4) s += n.nodeValue ?? "";
    else if (isElement(n)) s += textOf(n);
  }
  return s;
}

function orderIndex(el: XmlElement, order: readonly string[]): number {
  for (let i = 0; i < order.length; i++) if (is(el, order[i]!)) return i;
  return -1;
}

/**
 * Insert `node` among the children of `parent` so that the XSD sequence `order` is respected.
 * Children not listed in `order` (unknown extensions) are left where they are; the new node goes
 * before the first existing child that the schema places after it.
 */
export function insertInOrder<T extends XmlElement>(parent: XmlElement, node: T, order: readonly string[]): T {
  const idx = orderIndex(node, order);
  if (idx < 0) {
    parent.appendChild(node);
    return node;
  }
  for (const c of children(parent)) {
    const ci = orderIndex(c, order);
    if (ci > idx) {
      parent.insertBefore(node, c);
      return node;
    }
  }
  parent.appendChild(node);
  return node;
}

/** Return the named child, creating it at its schema position if missing. */
export function ensureChild(parent: XmlElement, name: string, order: readonly string[]): XmlElement {
  const existing = child(parent, name);
  if (existing) return existing;
  return insertInOrder(parent, h(parent.ownerDocument!, name), order);
}

/** Replace all children matching any of `names` with `node` (or just remove them when node is null). */
export function replaceChoice(parent: XmlElement, names: readonly string[], node: XmlElement | null, order: readonly string[]): void {
  for (const c of children(parent)) if (names.some((n) => is(c, n))) parent.removeChild(c);
  if (node) insertInOrder(parent, node, order);
}

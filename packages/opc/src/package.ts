/**
 * OPC package model (ECMA-376 Part 2) on top of a zip archive.
 *
 * Core guarantee: a part that nobody modified is written back byte-for-byte. Reading a part as
 * DOM (`getXml`) never marks it dirty; only `setXml`/`setBytes`/`addPart` and the relationship
 * and content-type mutators do.
 */
import { unzipSync, zipSync, type Zippable } from "fflate";
import { NS } from "./ns.js";
import { children, decodeXmlBytes, encodeXml, parseXml, setAttrs, type XmlDocument, type XmlElement } from "./xml.js";

export const CONTENT_TYPES_PART = "/[Content_Types].xml";

export interface Relationship {
  id: string;
  type: string;
  /** Target exactly as written in the .rels file. */
  target: string;
  external: boolean;
  /** Absolute part name for internal targets, null for external ones. */
  partName: string | null;
}

interface PartEntry {
  bytes: Uint8Array | null;
  dom: XmlDocument | null;
  dirty: boolean;
}

export interface PackageSnapshot {
  parts: Map<string, Uint8Array>;
  dirty: Set<string>;
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
// Fixed timestamp keeps output deterministic (same ops -> same bytes).
const ZIP_MTIME = new Date(2000, 0, 1, 0, 0, 0);
const STORED_EXT = /\.(png|jpe?g|gif|mp4|m4a|mp3|wmv|zip|xlsx|docx|pptx)$/i;

function normalize(name: string): string {
  return name.startsWith("/") ? name : "/" + name;
}

function dirOf(partName: string): string {
  return partName.slice(0, partName.lastIndexOf("/") + 1);
}

/** Name of the relationships part that belongs to `source` ("/" = package root). */
export function relsPartName(source: string): string {
  if (source === "/") return "/_rels/.rels";
  const dir = dirOf(source);
  return `${dir}_rels/${source.slice(dir.length)}.rels`;
}

/** Resolve a relationship target relative to its source part into an absolute part name. */
export function resolveTarget(source: string, target: string): string {
  if (target.startsWith("/")) return target;
  const stack = (source === "/" ? "/" : dirOf(source)).split("/").filter(Boolean);
  for (const seg of target.split("/")) {
    if (seg === "..") stack.pop();
    else if (seg !== "." && seg !== "") stack.push(seg);
  }
  return "/" + stack.join("/");
}

/** Express an absolute part name relative to the directory of `source`, the way Office writes it. */
export function relativeTarget(source: string, partName: string): string {
  const from = (source === "/" ? "/" : dirOf(source)).split("/").filter(Boolean);
  const to = partName.split("/").filter(Boolean);
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  return [...from.slice(i).map(() => ".."), ...to.slice(i)].join("/");
}

export class OpcPackage {
  private parts = new Map<string, PartEntry>();

  /** Create an empty package (only an empty content-types part). */
  static create(): OpcPackage {
    const pkg = new OpcPackage();
    pkg.parts.set(CONTENT_TYPES_PART, {
      bytes: new TextEncoder().encode(
        `${XML_DECL}\n<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`,
      ),
      dom: null,
      dirty: true,
    });
    return pkg;
  }

  static open(data: Uint8Array): OpcPackage {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(data);
    } catch (e) {
      throw new Error(`Not a valid zip/OOXML package: ${(e as Error).message}`);
    }
    const pkg = new OpcPackage();
    for (const [name, bytes] of Object.entries(files)) {
      if (name.endsWith("/")) continue; // directory entry
      pkg.parts.set(normalize(name), { bytes, dom: null, dirty: false });
    }
    if (!pkg.parts.has(CONTENT_TYPES_PART)) throw new Error("Not an OPC package: [Content_Types].xml is missing");
    return pkg;
  }

  // ── parts ────────────────────────────────────────────────────────────────

  /** All part names (including .rels parts), excluding [Content_Types].xml. */
  partNames(): string[] {
    return [...this.parts.keys()].filter((n) => n !== CONTENT_TYPES_PART);
  }

  hasPart(name: string): boolean {
    return this.parts.has(normalize(name));
  }

  isDirty(name: string): boolean {
    return this.parts.get(normalize(name))?.dirty ?? false;
  }

  private entry(name: string): PartEntry {
    const e = this.parts.get(normalize(name));
    if (!e) throw new Error(`Part not found: ${name}`);
    return e;
  }

  getBytes(name: string): Uint8Array {
    const e = this.entry(name);
    if (e.dirty && e.dom) e.bytes = encodeXml(e.dom);
    return e.bytes!;
  }

  /** Parsed DOM of an XML part. Cached; reading does not mark the part as modified. */
  getXml(name: string): XmlDocument {
    const e = this.entry(name);
    if (!e.dom) e.dom = parseXml(decodeXmlBytes(e.bytes!));
    return e.dom;
  }

  /** Declare that the DOM of `name` was (or is about to be) modified; optionally replace it. */
  setXml(name: string, doc?: XmlDocument): XmlDocument {
    const e = this.entry(name);
    if (doc) e.dom = doc;
    else if (!e.dom) e.dom = parseXml(decodeXmlBytes(e.bytes!));
    e.dirty = true;
    return e.dom!;
  }

  /** Shorthand: DOM for editing (marks the part dirty). */
  editXml(name: string): XmlDocument {
    return this.setXml(name);
  }

  setBytes(name: string, bytes: Uint8Array): void {
    const e = this.entry(name);
    e.bytes = bytes;
    e.dom = null;
    e.dirty = true;
  }

  /**
   * Add a part. `contentType` registers an Override unless a matching Default for the file
   * extension already exists. Pass `{ asDefault: true }` for media types (png, jpeg, ...).
   */
  addPart(name: string, data: Uint8Array | string, contentType?: string, opts: { asDefault?: boolean } = {}): string {
    const partName = normalize(name);
    if (this.parts.has(partName)) throw new Error(`Part already exists: ${partName}`);
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    this.parts.set(partName, { bytes, dom: null, dirty: true });
    if (contentType) this.setContentType(partName, contentType, opts.asDefault ?? false);
    return partName;
  }

  /** Remove a part together with its own .rels part and content-type Override. Inbound relationships are the caller's job. */
  removePart(name: string): void {
    const partName = normalize(name);
    if (!this.parts.delete(partName)) return;
    this.parts.delete(relsPartName(partName));
    const types = this.getXml(CONTENT_TYPES_PART).documentElement!;
    for (const o of children(types, "ct:Override")) {
      if (o.getAttribute("PartName") === partName) {
        types.removeChild(o);
        this.setXml(CONTENT_TYPES_PART);
      }
    }
  }

  /** Smallest unused name for a numbered pattern, e.g. nextPartName("/ppt/slides/slide%d.xml"). */
  nextPartName(pattern: string): string {
    for (let i = 1; ; i++) {
      const name = pattern.replace("%d", String(i));
      if (!this.parts.has(name)) return name;
    }
  }

  // ── content types ────────────────────────────────────────────────────────

  contentTypeOf(name: string): string | null {
    const partName = normalize(name);
    const types = this.getXml(CONTENT_TYPES_PART).documentElement!;
    const lower = partName.toLowerCase();
    for (const o of children(types, "ct:Override")) {
      if ((o.getAttribute("PartName") ?? "").toLowerCase() === lower) return o.getAttribute("ContentType");
    }
    const ext = lower.slice(lower.lastIndexOf(".") + 1);
    for (const d of children(types, "ct:Default")) {
      if ((d.getAttribute("Extension") ?? "").toLowerCase() === ext) return d.getAttribute("ContentType");
    }
    return null;
  }

  setContentType(name: string, contentType: string, asDefault = false): void {
    const partName = normalize(name);
    if (this.contentTypeOf(partName) === contentType) return;
    const doc = this.setXml(CONTENT_TYPES_PART);
    const types = doc.documentElement!;
    if (asDefault) {
      const ext = partName.slice(partName.lastIndexOf(".") + 1);
      const hasDefault = children(types, "ct:Default").some((d) => (d.getAttribute("Extension") ?? "").toLowerCase() === ext.toLowerCase());
      if (!hasDefault) {
        // Defaults go before Overrides (schema order is free, but Office groups them that way).
        const el = doc.createElementNS(NS.ct, "Default");
        setAttrs(el, { Extension: ext, ContentType: contentType });
        types.insertBefore(el, children(types, "ct:Override")[0] ?? null);
        return;
      }
    }
    for (const o of children(types, "ct:Override")) if (o.getAttribute("PartName") === partName) types.removeChild(o);
    const el = doc.createElementNS(NS.ct, "Override");
    setAttrs(el, { PartName: partName, ContentType: contentType });
    types.appendChild(el);
  }

  /** Part names whose content type matches. */
  partsByContentType(contentType: string): string[] {
    return this.partNames().filter((n) => !n.endsWith(".rels") && this.contentTypeOf(n) === contentType);
  }

  // ── relationships ────────────────────────────────────────────────────────

  getRels(source: string): Relationship[] {
    const relsName = relsPartName(source);
    if (!this.parts.has(relsName)) return [];
    const root = this.getXml(relsName).documentElement!;
    return children(root, "rel:Relationship").map((el) => this.toRel(source, el));
  }

  private toRel(source: string, el: XmlElement): Relationship {
    const target = el.getAttribute("Target") ?? "";
    const external = el.getAttribute("TargetMode") === "External";
    return {
      id: el.getAttribute("Id") ?? "",
      type: el.getAttribute("Type") ?? "",
      target,
      external,
      partName: external ? null : resolveTarget(source, target),
    };
  }

  getRel(source: string, id: string): Relationship | null {
    return this.getRels(source).find((r) => r.id === id) ?? null;
  }

  relsByType(source: string, type: string): Relationship[] {
    return this.getRels(source).filter((r) => r.type === type);
  }

  /** Follow a relationship by type and return the first target part name, if any. */
  relTarget(source: string, type: string): string | null {
    return this.relsByType(source, type)[0]?.partName ?? null;
  }

  /**
   * Add a relationship and return its id. `target` is an absolute part name for internal
   * relationships (stored relative, like Office does) or a URL when `external` is set.
   */
  addRel(source: string, type: string, target: string, opts: { external?: boolean; id?: string } = {}): string {
    const relsName = relsPartName(source);
    if (!this.parts.has(relsName)) {
      this.parts.set(relsName, {
        bytes: new TextEncoder().encode(`${XML_DECL}\n<Relationships xmlns="${NS.rel}"/>`),
        dom: null,
        dirty: true,
      });
    }
    const doc = this.setXml(relsName);
    const root = doc.documentElement!;
    const existing = children(root, "rel:Relationship");
    let id = opts.id;
    if (!id) {
      let max = 0;
      for (const r of existing) {
        const m = /^rId(\d+)$/.exec(r.getAttribute("Id") ?? "");
        if (m) max = Math.max(max, Number(m[1]));
      }
      id = `rId${max + 1}`;
    } else if (existing.some((r) => r.getAttribute("Id") === id)) {
      throw new Error(`Relationship id ${id} already exists in ${relsName}`);
    }
    const el = doc.createElementNS(NS.rel, "Relationship");
    setAttrs(el, {
      Id: id,
      Type: type,
      Target: opts.external ? target : relativeTarget(source, normalize(target)),
      TargetMode: opts.external ? "External" : undefined,
    });
    root.appendChild(el);
    return id;
  }

  removeRel(source: string, id: string): boolean {
    const relsName = relsPartName(source);
    if (!this.parts.has(relsName)) return false;
    const root = this.getXml(relsName).documentElement!;
    for (const r of children(root, "rel:Relationship")) {
      if (r.getAttribute("Id") === id) {
        root.removeChild(r);
        this.setXml(relsName);
        return true;
      }
    }
    return false;
  }

  /** All relationships in the package that point at `partName`. */
  inboundRels(partName: string): { source: string; rel: Relationship }[] {
    const target = normalize(partName);
    const out: { source: string; rel: Relationship }[] = [];
    for (const name of this.partNames()) {
      const m = /^(.*\/)_rels\/([^/]*)\.rels$/.exec(name);
      if (!m) continue;
      const source = m[2] === "" ? "/" : m[1]! + m[2]!;
      for (const rel of this.getRels(source)) if (rel.partName === target) out.push({ source, rel });
    }
    return out;
  }

  // ── persistence ──────────────────────────────────────────────────────────

  /** Serialize the package. Untouched parts keep their exact bytes. */
  save(): Uint8Array {
    const zip: Zippable = {};
    const put = (name: string) => {
      const bytes = this.getBytes(name);
      zip[name.slice(1)] = [bytes, { level: STORED_EXT.test(name) ? 0 : 6, mtime: ZIP_MTIME }];
    };
    put(CONTENT_TYPES_PART); // conventionally the first entry
    for (const name of this.parts.keys()) if (name !== CONTENT_TYPES_PART) put(name);
    return zipSync(zip);
  }

  /** Cheap copy of the current state, used by execute() to roll back failed operation batches. */
  snapshot(): PackageSnapshot {
    const parts = new Map<string, Uint8Array>();
    const dirty = new Set<string>();
    for (const [name, e] of this.parts) {
      parts.set(name, this.getBytes(name));
      if (e.dirty) dirty.add(name);
    }
    return { parts, dirty };
  }

  restore(snap: PackageSnapshot): void {
    const next = new Map<string, PartEntry>();
    for (const [name, bytes] of snap.parts) {
      const cur = this.parts.get(name);
      // A DOM is only reusable if the part was not touched since the snapshot.
      const reusable = cur && cur.bytes === bytes && !cur.dirty;
      next.set(name, { bytes, dom: reusable ? cur.dom : null, dirty: snap.dirty.has(name) });
    }
    this.parts = next;
  }
}

/** Build a small XML part string with declaration. */
export function xmlPart(body: string): string {
  return `${XML_DECL}\n${body}`;
}


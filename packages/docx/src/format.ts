/**
 * Effective formatting: what a run looks like after document defaults, paragraph style chain,
 * character style and direct formatting are layered - the lint needs this to judge a file as a
 * reader sees it, whatever tool wrote it.
 */
import { normalizeHex } from "@kontor/core";
import { attr, child, children, selectOne, type XmlElement } from "@kontor/opc";
import { paragraphStyleId } from "./blocks.js";
import type { Document } from "./document.js";
import { styleTable } from "./styles.js";

export interface RunFormat {
  bold: boolean;
  italic: boolean;
  /** Font size in points. */
  size: number;
  /** RRGGBB, or null for automatic. */
  color: string | null;
  font: string | null;
}

const isOn = (el: XmlElement): boolean => !["0", "false", "off"].includes(attr(el, "w:val") ?? "1");

function layer(base: RunFormat, rPr: XmlElement | null, fonts: { major: string | null; minor: string | null }): RunFormat {
  if (!rPr) return base;
  const out = { ...base };
  for (const c of children(rPr)) {
    switch (c.localName) {
      case "b": out.bold = isOn(c); break;
      case "i": out.italic = isOn(c); break;
      case "sz": out.size = (Number(attr(c, "w:val")) || out.size * 2) / 2; break;
      case "color": {
        const v = attr(c, "w:val");
        out.color = v && v !== "auto" ? normalizeHex(v) : null;
        break;
      }
      case "rFonts": {
        const theme = attr(c, "w:asciiTheme");
        out.font = (theme ? (theme.startsWith("major") ? fonts.major : fonts.minor) : null) ?? attr(c, "w:ascii") ?? attr(c, "w:hAnsi") ?? out.font;
        break;
      }
    }
  }
  return out;
}

interface Resolver {
  defaults: RunFormat;
  fonts: { major: string | null; minor: string | null };
  byStyle: Map<string, RunFormat>;
}

function resolver(doc: Document): Resolver {
  const cached = doc.cache.get("format") as Resolver | undefined;
  if (cached) return cached;
  const { theme } = doc.theme();
  const fonts = doc.themePart ? { major: theme.fonts.heading, minor: theme.fonts.body } : { major: null, minor: null };
  let defaults: RunFormat = { bold: false, italic: false, size: 10, color: null, font: null };
  const part = doc.stylesPart();
  if (part) defaults = layer(defaults, selectOne(doc.package.getXml(part).documentElement!, "w:docDefaults/w:rPrDefault/w:rPr"), fonts);
  const r: Resolver = { defaults, fonts, byStyle: new Map() };
  doc.cache.set("format", r);
  return r;
}

/** Run format a style contributes, on top of `base`, following basedOn (root first). */
function styleFormat(doc: Document, styleId: string | null, base: RunFormat, r: Resolver): RunFormat {
  if (!styleId) return base;
  const table = styleTable(doc);
  const chain: XmlElement[] = [];
  const seen = new Set<string>();
  for (let s = table.get(styleId); s && !seen.has(s.id); s = s.basedOn ? table.get(s.basedOn) : undefined) {
    seen.add(s.id);
    chain.unshift(s.el);
  }
  let out = base;
  for (const el of chain) out = layer(out, child(el, "w:rPr"), r.fonts);
  return out;
}

/** Format of the paragraph's style (what text without direct formatting gets). */
export function paragraphFormat(doc: Document, p: XmlElement): RunFormat {
  const r = resolver(doc);
  const styleId = paragraphStyleId(p) ?? [...styleTable(doc).values()].find((s) => s.type === "paragraph" && attr(s.el, "w:default") === "1")?.id ?? null;
  const key = styleId ?? "";
  let f = r.byStyle.get(key);
  if (!f) {
    f = styleFormat(doc, styleId, r.defaults, r);
    r.byStyle.set(key, f);
  }
  return f;
}

/** Effective format of one run. */
export function runFormat(doc: Document, p: XmlElement, run: XmlElement): RunFormat {
  const r = resolver(doc);
  let f = paragraphFormat(doc, p);
  const rPr = child(run, "w:rPr");
  const rStyle = rPr ? child(rPr, "w:rStyle") : null;
  if (rStyle) f = styleFormat(doc, attr(rStyle, "w:val"), f, r);
  return layer(f, rPr, r.fonts);
}

/** True when the run sets this property itself instead of inheriting it from a style. */
export function hasDirect(run: XmlElement, name: string): boolean {
  const rPr = child(run, "w:rPr");
  const el = rPr ? child(rPr, name) : null;
  return !!el && isOn(el);
}

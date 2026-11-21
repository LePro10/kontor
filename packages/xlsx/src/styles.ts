/**
 * styles.xml management. Formats are applied as patches on top of a cell's current xf; fonts,
 * fills, borders, number formats, cell xfs and dxfs are de-duplicated, so formatting a million
 * cells the same way adds one xf. Existing entries are never rewritten, only appended to.
 */
import { KontorError, normalizeHex } from "@kontor/core";
import type { OpcPackage, XmlDocument, XmlElement } from "@kontor/opc";
import { ROLE_THEME_INDEX, type BookDesign } from "./design.js";
import { BORDER_ORDER, DXF_ORDER, STYLESHEET_ORDER, XF_ORDER, canonical, ensureKid, insertOrdered, kid, kids, mk } from "./sml.js";

export type ColorInput = string | { color: string; tint?: number | undefined };
export type BorderStyle = "none" | "thin" | "medium" | "thick" | "dashed" | "dotted" | "double" | "hair" | "mediumDashed" | "dashDot";
export type BorderSideInput = BorderStyle | { style: BorderStyle; color?: ColorInput | undefined };

export interface FontPatch {
  bold?: boolean | undefined;
  italic?: boolean | undefined;
  underline?: boolean | "single" | "double" | undefined;
  strike?: boolean | undefined;
  size?: number | undefined;
  color?: ColorInput | undefined;
  name?: string | undefined;
}

export interface AlignPatch {
  horizontal?: "general" | "left" | "center" | "right" | "fill" | "justify" | "centerContinuous" | undefined;
  vertical?: "top" | "center" | "bottom" | "justify" | undefined;
  wrap?: boolean | undefined;
  indent?: number | undefined;
  rotation?: number | undefined;
  shrink?: boolean | undefined;
}

export interface SidesPatch {
  left?: BorderSideInput | undefined;
  right?: BorderSideInput | undefined;
  top?: BorderSideInput | undefined;
  bottom?: BorderSideInput | undefined;
}

export interface FormatPatch {
  numberFormat?: string | undefined;
  font?: FontPatch | undefined;
  /** Solid fill color, or "none" to remove the fill. */
  fill?: ColorInput | "none" | undefined;
  border?: SidesPatch | undefined;
  align?: AlignPatch | undefined;
  /** Named cell style applied first (resets the other formatting, like in Excel). */
  style?: string | undefined;
  /** Lock state for sheet protection. */
  locked?: boolean | undefined;
}

const BUILTIN_FORMATS: Record<number, string> = {
  0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??",
  14: "mm-dd-yy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "m/d/yy h:mm",
  37: "#,##0 ;(#,##0)", 38: "#,##0 ;[Red](#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;[Red](#,##0.00)", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mmss.0", 48: "##0.0E+0", 49: "@",
};
/** Built-in ids whose code does not depend on the reader's locale; others are written as custom formats. */
const STABLE_BUILTIN = new Map<string, number>([["General", 0], ["0", 1], ["0.00", 2], ["#,##0", 3], ["#,##0.00", 4], ["0%", 9], ["0.00%", 10], ["0.00E+00", 11], ["@", 49]]);

/** True when a number format shows dates or times. */
export function isDateFormat(code: string): boolean {
  const stripped = code.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[(?!h\]|m\]|s\])[^\]]*\]/gi, "");
  return /[dmyhs]/i.test(stripped) && !/^general$/i.test(stripped.trim());
}

/** Built-in cell styles that Excel knows by id; their look comes from this file. */
const BUILTIN_STYLE_IDS: Record<string, number> = { Normal: 0, Note: 10, Title: 15, "Heading 1": 16, "Heading 2": 17, "Heading 3": 18, "Heading 4": 19, Input: 20, Output: 21, Calculation: 22, Total: 25 };

export const NAMED_STYLES = ["Input", "Calculation", "Output", "Header", "Total", "Note", "Title"] as const;
export type NamedStyle = (typeof NAMED_STYLES)[number];

export interface FontInfo {
  name: string;
  size: number;
  bold: boolean;
  italic: boolean;
}

export class Styles {
  private index: Map<string, Map<string, number>> | null = null;

  constructor(
    private readonly pkg: OpcPackage,
    readonly part: string,
    private readonly design: () => BookDesign | null,
  ) {}

  get doc(): XmlDocument {
    return this.pkg.getXml(this.part);
  }

  get root(): XmlElement {
    return this.doc.documentElement!;
  }

  private edit(): XmlElement {
    return this.pkg.editXml(this.part).documentElement!;
  }

  /** Drop the de-duplication caches (after a rollback). */
  invalidate(): void {
    this.index = null;
  }

  private section(local: (typeof STYLESHEET_ORDER)[number], create = false): XmlElement | null {
    const existing = kid(this.root, local);
    if (existing || !create) return existing;
    return ensureKid(this.edit(), local, STYLESHEET_ORDER);
  }

  private list(local: (typeof STYLESHEET_ORDER)[number], item: string): XmlElement[] {
    const s = this.section(local);
    return s ? kids(s, item) : [];
  }

  private keys(local: (typeof STYLESHEET_ORDER)[number], item: string): Map<string, number> {
    this.index ??= new Map();
    const id = `${local}/${item}`;
    let m = this.index.get(id);
    if (!m) {
      m = new Map();
      this.list(local, item).forEach((el, i) => {
        const k = canonical(el);
        if (!m!.has(k)) m!.set(k, i);
      });
      this.index.set(id, m);
    }
    return m;
  }

  /** Add `el` to a collection unless an equal entry exists; returns its index. */
  private intern(local: (typeof STYLESHEET_ORDER)[number], item: string, el: XmlElement): number {
    const keys = this.keys(local, item);
    const key = canonical(el);
    const hit = keys.get(key);
    if (hit !== undefined) return hit;
    const s = this.section(local, true)!;
    this.edit();
    const i = kids(s, item).length;
    s.appendChild(el);
    s.setAttribute("count", String(i + 1));
    keys.set(key, i);
    return i;
  }

  // ── reading ──────────────────────────────────────────────────────────────

  xfCount(): number {
    return this.list("cellXfs", "xf").length;
  }

  xf(index: number): XmlElement | null {
    return this.list("cellXfs", "xf")[index] ?? null;
  }

  numFmtCode(xfIndex: number): string {
    const xf = this.xf(xfIndex);
    const id = Number(xf?.getAttribute("numFmtId") ?? 0);
    return this.formatCode(id);
  }

  formatCode(id: number): string {
    for (const f of this.list("numFmts", "numFmt")) if (Number(f.getAttribute("numFmtId")) === id) return f.getAttribute("formatCode") ?? "General";
    return BUILTIN_FORMATS[id] ?? "General";
  }

  isDate(xfIndex: number): boolean {
    const xf = this.xf(xfIndex);
    const id = Number(xf?.getAttribute("numFmtId") ?? 0);
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    return id >= 164 ? isDateFormat(this.formatCode(id)) : false;
  }

  font(xfIndex: number): FontInfo {
    const xf = this.xf(xfIndex);
    const f = this.list("fonts", "font")[Number(xf?.getAttribute("fontId") ?? 0)] ?? this.list("fonts", "font")[0];
    const val = (n: string) => (f ? kid(f, n)?.getAttribute("val") ?? null : null);
    const has = (n: string) => !!f && !!kid(f, n) && kid(f, n)!.getAttribute("val") !== "0" && kid(f, n)!.getAttribute("val") !== "false";
    let name = val("name") ?? "Calibri";
    const scheme = val("scheme");
    const d = this.design();
    if (scheme && d) name = scheme === "major" ? d.headingFont : d.font;
    return { name, size: Number(val("sz") ?? 11), bold: has("b"), italic: has("i") };
  }

  /** Solid fill color of a cell format as a comparable key (rgb or theme+tint), or null. */
  fillKey(xfIndex: number): string | null {
    const xf = this.xf(xfIndex);
    const fill = this.list("fills", "fill")[Number(xf?.getAttribute("fillId") ?? 0)];
    const pf = fill ? kid(fill, "patternFill") : null;
    if (!pf || (pf.getAttribute("patternType") ?? "none") === "none") return fill && kid(fill, "gradientFill") ? "gradient" : null;
    const fg = kid(pf, "fgColor");
    if (!fg) return "pattern";
    return fg.getAttribute("rgb") ?? `theme${fg.getAttribute("theme")}:${fg.getAttribute("tint") ?? 0}` + (fg.getAttribute("indexed") ? `i${fg.getAttribute("indexed")}` : "");
  }

  /** Name of the named cell style an xf is based on. */
  styleName(xfIndex: number): string | null {
    const xfId = Number(this.xf(xfIndex)?.getAttribute("xfId") ?? 0);
    for (const s of this.list("cellStyles", "cellStyle")) if (Number(s.getAttribute("xfId")) === xfId) return s.getAttribute("name");
    return null;
  }

  // ── building blocks ──────────────────────────────────────────────────────

  colorEl(tag: string, input: ColorInput): XmlElement {
    const doc = this.doc;
    const { color, tint } = typeof input === "string" ? { color: input, tint: undefined } : input;
    const role = ROLE_THEME_INDEX[color];
    const attrs: Record<string, string | number | undefined> = {};
    if (role !== undefined) attrs.theme = role;
    else {
      const hex = normalizeHex(color);
      if (!hex) throw new KontorError("invalid_color", `"${color}" is not a color`, "Use #RRGGBB or a theme role: text, muted, surface, accent1, accent2, accent3, white.");
      attrs.rgb = `FF${hex.replace("#", "").toUpperCase()}`;
    }
    if (tint !== undefined && tint !== 0) attrs.tint = String(Math.max(-1, Math.min(1, tint)));
    return mk(doc, tag, attrs);
  }

  numFmtId(code: string): number {
    const stable = STABLE_BUILTIN.get(code);
    if (stable !== undefined) return stable;
    const fmts = this.list("numFmts", "numFmt");
    for (const f of fmts) if (f.getAttribute("formatCode") === code) return Number(f.getAttribute("numFmtId"));
    const id = Math.max(163, ...fmts.map((f) => Number(f.getAttribute("numFmtId")) || 0)) + 1;
    const s = this.section("numFmts", true)!;
    this.edit();
    s.appendChild(mk(this.doc, "numFmt", { numFmtId: id, formatCode: code }));
    s.setAttribute("count", String(kids(s, "numFmt").length));
    return id;
  }

  private patchFont(base: XmlElement | null, p: FontPatch): XmlElement {
    const doc = this.doc;
    const f = base ? (doc.importNode(base, true) as XmlElement) : mk(doc, "font");
    const set = (local: string, el: XmlElement | null) => {
      const old = kid(f, local);
      if (old) {
        if (el) f.replaceChild(el, old);
        else f.removeChild(old);
      } else if (el) f.appendChild(el);
    };
    if (p.bold !== undefined) set("b", p.bold ? mk(doc, "b") : null);
    if (p.italic !== undefined) set("i", p.italic ? mk(doc, "i") : null);
    if (p.strike !== undefined) set("strike", p.strike ? mk(doc, "strike") : null);
    if (p.underline !== undefined) set("u", p.underline ? mk(doc, "u", p.underline === "double" ? { val: "double" } : null) : null);
    if (p.size !== undefined) set("sz", mk(doc, "sz", { val: p.size }));
    if (p.color !== undefined) set("color", this.colorEl("color", p.color));
    if (p.name !== undefined) {
      set("name", mk(doc, "name", { val: p.name }));
      set("scheme", null);
      set("family", mk(doc, "family", { val: 2 }));
    }
    // Excel writes the children in a fixed order; keep it for tidy files.
    const order = ["b", "i", "strike", "condense", "extend", "outline", "shadow", "u", "vertAlign", "sz", "color", "name", "family", "charset", "scheme"];
    const els: XmlElement[] = [];
    for (let n = f.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) els.push(n as XmlElement);
    els.sort((a, b) => order.indexOf(a.localName!) - order.indexOf(b.localName!));
    for (const el of els) f.appendChild(el);
    return f;
  }

  private fillEl(input: ColorInput | "none"): XmlElement {
    const doc = this.doc;
    if (input === "none") return mk(doc, "fill", null, mk(doc, "patternFill", { patternType: "none" }));
    return mk(doc, "fill", null, mk(doc, "patternFill", { patternType: "solid" }, this.colorEl("fgColor", input), mk(doc, "bgColor", { indexed: 64 })));
  }

  private patchBorder(base: XmlElement | null, p: SidesPatch): XmlElement {
    const doc = this.doc;
    const b = base ? (doc.importNode(base, true) as XmlElement) : mk(doc, "border");
    for (const side of ["left", "right", "top", "bottom"] as const) {
      const v = p[side];
      if (v === undefined) continue;
      const { style, color } = typeof v === "string" ? { style: v, color: undefined } : v;
      const el = style === "none" ? mk(doc, side) : mk(doc, side, { style }, this.colorEl("color", color ?? this.design()?.line ?? "#A6A6A6"));
      const old = kid(b, side);
      if (old) b.replaceChild(el, old);
      else insertOrdered(b, el, BORDER_ORDER);
    }
    for (const side of ["left", "right", "top", "bottom", "diagonal"] as const) if (!kid(b, side)) insertOrdered(b, mk(doc, side), BORDER_ORDER);
    return b;
  }

  // ── cell formats ─────────────────────────────────────────────────────────

  /** The xf index of `base` with `patch` applied (de-duplicated). */
  apply(base: number, patch: FormatPatch): number {
    const doc = this.doc;
    const xfs = this.list("cellXfs", "xf");
    let src = xfs[base] ?? xfs[0] ?? null;
    let xf: XmlElement = src ? (doc.importNode(src, true) as XmlElement) : mk(doc, "xf", { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0, xfId: 0 });
    if (patch.style) {
      const styleXf = this.namedStyleXf(patch.style);
      const sx = this.list("cellStyleXfs", "xf")[styleXf]!;
      const prev = xf;
      xf = doc.importNode(sx, true) as XmlElement;
      xf.setAttribute("xfId", String(styleXf));
      // A style that does not define a number format or alignment keeps the cell's own (dates stay dates).
      const keepNumber = sx.getAttribute("applyNumberFormat") !== "1";
      const keepAlign = !kid(sx, "alignment");
      for (const a of ["applyNumberFormat", "applyFont", "applyFill", "applyBorder", "applyAlignment", "applyProtection"]) xf.removeAttribute(a);
      for (const a of ["numFmtId", "fontId", "fillId", "borderId"]) if (!xf.hasAttribute(a)) xf.setAttribute(a, "0");
      if (keepNumber && prev.getAttribute("numFmtId") && prev.getAttribute("numFmtId") !== "0") {
        xf.setAttribute("numFmtId", prev.getAttribute("numFmtId")!);
        xf.setAttribute("applyNumberFormat", "1");
      }
      const prevAlign = kid(prev, "alignment");
      if (keepAlign && prevAlign) {
        insertOrdered(xf, prevAlign.cloneNode(true) as XmlElement, XF_ORDER);
        xf.setAttribute("applyAlignment", "1");
      }
      src = xf;
    }
    const flag = (name: string) => xf.setAttribute(name, "1");
    if (patch.numberFormat !== undefined) {
      xf.setAttribute("numFmtId", String(this.numFmtId(patch.numberFormat)));
      flag("applyNumberFormat");
    }
    if (patch.font) {
      const fonts = this.list("fonts", "font");
      const baseFont = fonts[Number(xf.getAttribute("fontId") ?? 0)] ?? null;
      xf.setAttribute("fontId", String(this.intern("fonts", "font", this.patchFont(baseFont, patch.font))));
      flag("applyFont");
    }
    if (patch.fill !== undefined) {
      xf.setAttribute("fillId", String(patch.fill === "none" ? 0 : this.intern("fills", "fill", this.fillEl(patch.fill))));
      flag("applyFill");
    }
    if (patch.border) {
      const borders = this.list("borders", "border");
      const baseBorder = borders[Number(xf.getAttribute("borderId") ?? 0)] ?? null;
      xf.setAttribute("borderId", String(this.intern("borders", "border", this.patchBorder(baseBorder, patch.border))));
      flag("applyBorder");
    }
    if (patch.align) {
      const a = kid(xf, "alignment") ?? insertOrdered(xf, mk(doc, "alignment"), XF_ORDER);
      const p = patch.align;
      const set = (n: string, v: string | number | boolean | undefined, dflt?: string) => {
        if (v === undefined) return;
        const text = typeof v === "boolean" ? (v ? "1" : "0") : String(v);
        if (text === dflt || (typeof v === "boolean" && !v)) a.removeAttribute(n);
        else a.setAttribute(n, text);
      };
      set("horizontal", p.horizontal, "general");
      set("vertical", p.vertical, "bottom");
      set("wrapText", p.wrap);
      set("indent", p.indent, "0");
      set("textRotation", p.rotation, "0");
      set("shrinkToFit", p.shrink);
      if (a.attributes.length === 0) xf.removeChild(a);
      else flag("applyAlignment");
    }
    if (patch.locked !== undefined) {
      const pr = kid(xf, "protection") ?? insertOrdered(xf, mk(doc, "protection"), XF_ORDER);
      pr.setAttribute("locked", patch.locked ? "1" : "0");
      flag("applyProtection");
    }
    return this.intern("cellXfs", "xf", xf);
  }

  /** Differential format for conditional formatting. */
  dxf(patch: Omit<FormatPatch, "style" | "locked">): number {
    const doc = this.doc;
    const d = mk(doc, "dxf");
    if (patch.font) {
      const f = this.patchFont(null, patch.font);
      insertOrdered(d, f, DXF_ORDER);
    }
    if (patch.numberFormat !== undefined) insertOrdered(d, mk(doc, "numFmt", { numFmtId: this.numFmtId(patch.numberFormat), formatCode: patch.numberFormat }), DXF_ORDER);
    if (patch.fill !== undefined && patch.fill !== "none") {
      // In a dxf the solid fill color is the background color.
      const c = this.colorEl("bgColor", patch.fill);
      insertOrdered(d, mk(doc, "fill", null, mk(doc, "patternFill", { patternType: "solid" }, c)), DXF_ORDER);
    }
    if (patch.border) {
      const b = this.patchBorder(null, patch.border);
      insertOrdered(d, b, DXF_ORDER);
    }
    if (patch.align) {
      const a = mk(doc, "alignment");
      if (patch.align.horizontal) a.setAttribute("horizontal", patch.align.horizontal);
      if (patch.align.wrap) a.setAttribute("wrapText", "1");
      insertOrdered(d, a, DXF_ORDER);
    }
    return this.intern("dxfs", "dxf", d);
  }

  // ── named cell styles ────────────────────────────────────────────────────

  styleNames(): string[] {
    return this.list("cellStyles", "cellStyle").map((s) => s.getAttribute("name") ?? "");
  }

  /** cellStyleXfs index of a named style; Kontor's styles are created on first use. */
  namedStyleXf(name: string): number {
    for (const s of this.list("cellStyles", "cellStyle")) if ((s.getAttribute("name") ?? "").toLowerCase() === name.toLowerCase()) return Number(s.getAttribute("xfId") ?? 0);
    const def = this.styleDefinition(name);
    if (!def) throw new KontorError("unknown_style", `unknown cell style "${name}"`, `Kontor styles: ${NAMED_STYLES.join(", ")}. Styles in this file: ${this.styleNames().join(", ") || "(none)"}`);
    return this.addNamedStyle(name, def);
  }

  private addNamedStyle(name: string, def: FormatPatch): number {
    const doc = this.doc;
    const sx = mk(doc, "xf", { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 });
    if (def.numberFormat) {
      sx.setAttribute("numFmtId", String(this.numFmtId(def.numberFormat)));
      sx.setAttribute("applyNumberFormat", "1");
    }
    if (def.font) {
      const fonts = this.list("fonts", "font");
      sx.setAttribute("fontId", String(this.intern("fonts", "font", this.patchFont(fonts[0] ?? null, def.font))));
      sx.setAttribute("applyFont", "1");
    }
    if (def.fill && def.fill !== "none") {
      sx.setAttribute("fillId", String(this.intern("fills", "fill", this.fillEl(def.fill))));
      sx.setAttribute("applyFill", "1");
    }
    if (def.border) {
      sx.setAttribute("borderId", String(this.intern("borders", "border", this.patchBorder(null, def.border))));
      sx.setAttribute("applyBorder", "1");
    }
    if (def.align) {
      const a = mk(doc, "alignment");
      if (def.align.horizontal) a.setAttribute("horizontal", def.align.horizontal);
      if (def.align.vertical) a.setAttribute("vertical", def.align.vertical);
      if (def.align.wrap) a.setAttribute("wrapText", "1");
      sx.appendChild(a);
      sx.setAttribute("applyAlignment", "1");
    }
    const xfs = this.section("cellStyleXfs", true)!;
    this.edit();
    const index = kids(xfs, "xf").length;
    xfs.appendChild(sx);
    xfs.setAttribute("count", String(index + 1));
    this.index?.delete("cellStyleXfs/xf");
    const styles = this.section("cellStyles", true)!;
    const builtin = BUILTIN_STYLE_IDS[name];
    styles.appendChild(mk(doc, "cellStyle", { name, xfId: index, builtinId: builtin, customBuiltin: builtin !== undefined && builtin !== 0 ? 1 : undefined }));
    styles.setAttribute("count", String(kids(styles, "cellStyle").length));
    return index;
  }

  /** Kontor's theme-based look of the named styles. */
  private styleDefinition(name: string): FormatPatch | null {
    const d = this.design();
    const line = d?.line ?? "#A6A6A6";
    const key = NAMED_STYLES.find((n) => n.toLowerCase() === name.toLowerCase());
    switch (key) {
      case "Input":
        return { font: { color: d?.inputInk ?? "#1F4FA8" }, fill: d?.inputFill ?? "#EEF2FB", border: { left: { style: "thin", color: line }, right: { style: "thin", color: line }, top: { style: "thin", color: line }, bottom: { style: "thin", color: line } } };
      case "Calculation":
        return { font: { color: "text" } };
      case "Output":
        return { font: { bold: true, color: "text" }, fill: "surface", border: { bottom: { style: "thin", color: d?.accent1 ?? "accent1" } } };
      case "Header":
        return { font: { bold: true, color: "text" }, fill: "surface", border: { bottom: { style: "thin", color: d?.ink ?? "text" } }, align: { vertical: "center", wrap: true } };
      case "Total":
        return { font: { bold: true, color: "text" }, border: { top: { style: "thin", color: d?.ink ?? "text" }, bottom: { style: "double", color: d?.ink ?? "text" } } };
      case "Note":
        return { font: { italic: true, color: "muted" } };
      case "Title":
        return { font: { bold: true, size: (d?.size ?? 11) + 7, color: "text", name: d?.headingFont ?? "Calibri" } };
      default:
        return null;
    }
  }

  /** Create all Kontor named styles (new workbooks show them in the style gallery). */
  ensureAllNamedStyles(): void {
    for (const n of NAMED_STYLES) this.namedStyleXf(n);
  }
}

/** styles.xml of a new workbook: one theme-linked body font, the two mandatory fills. */
export function baseStylesXml(design: BookDesign): string {
  const X = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="${X}">` +
    `<fonts count="1"><font><sz val="${design.size}"/><color theme="1"/><name val="${design.font}"/><family val="2"/><scheme val="minor"/></font></fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`
  );
}

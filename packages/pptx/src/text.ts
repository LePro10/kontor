/**
 * Rich text: normalize agent input, write DrawingML paragraphs, read them back and measure them.
 *
 * Two modes matter:
 *  - new text: every run gets explicit properties resolved from the theme's type scale;
 *  - replacing text in an existing shape: formatting is inherited from what is already there
 *    and only explicitly given properties are changed, so edits stay local.
 */
import { layoutRuns, metricsQuality, ptToEmu, type AnyTextStyleName, type MeasureRun, type TextStyle, type Theme } from "@kontor/core";
import { REL, attr, child, children, h, insertInOrder, is, replaceChoice, setAttrs, textOf, type XmlDocument, type XmlElement } from "@kontor/opc";
import { colorEl, readColorEl } from "./color.js";
import type { Deck, Slide } from "./deck.js";
import { FILLS, ORDER } from "./order.js";
import type { ParagraphInput, RunInput, TextInput } from "./schema.js";

export interface RunProps {
  size?: number | undefined;
  font?: string | undefined;
  bold?: boolean | undefined;
  italic?: boolean | undefined;
  underline?: boolean | undefined;
  strike?: boolean | undefined;
  color?: string | undefined;
  tracking?: number | undefined;
  upper?: boolean | undefined;
  link?: string | undefined;
  baseline?: "super" | "sub" | undefined;
}

export interface ParaProps {
  align?: "left" | "center" | "right" | "justify" | undefined;
  lineHeight?: number | undefined;
  spaceBefore?: number | undefined;
  spaceAfter?: number | undefined;
  level?: number | undefined;
  bullet?: boolean | "number" | string | undefined;
  /** Color of the bullet glyph or number (default accent1). */
  bulletColor?: string | undefined;
}

export interface SpecRun {
  text: string;
  props: RunProps;
}

export interface SpecPara {
  runs: SpecRun[];
  para: ParaProps;
  /** Run defaults for this paragraph (already merged with shape-level defaults). */
  run: RunProps;
}

export type TextDefaults = RunProps & ParaProps & { style?: AnyTextStyleName | undefined; bullets?: boolean | "number" | undefined };

const RUN_KEYS = ["size", "font", "bold", "italic", "underline", "strike", "color", "tracking", "upper"] as const;
const PARA_KEYS = ["align", "lineHeight", "spaceBefore", "spaceAfter", "bulletColor"] as const;

function pick<T extends object, K extends keyof T>(src: T, keys: readonly K[]): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {};
  for (const k of keys) if (src[k] !== undefined) out[k] = src[k];
  return out;
}

export function tokenToProps(token: TextStyle): RunProps & ParaProps {
  return {
    size: token.size,
    font: token.font,
    bold: token.bold ?? false,
    italic: token.italic ?? false,
    color: token.color,
    tracking: token.tracking ?? 0,
    upper: token.upper ?? false,
    lineHeight: token.lineHeight,
  };
}

const INLINE = /\\([*\[\]\\])|\*\*(\S(?:[\s\S]*?\S)?)\*\*|\*(\S(?:[\s\S]*?\S)?)\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/** Tiny inline markup: **bold**, *italic*, [label](url); backslash escapes the markers. */
export function parseInline(text: string): SpecRun[] {
  const runs: SpecRun[] = [];
  const push = (t: string, props: RunProps = {}) => {
    if (!t) return;
    const last = runs[runs.length - 1];
    if (last && Object.keys(last.props).length === 0 && Object.keys(props).length === 0) last.text += t;
    else runs.push({ text: t, props });
  };
  let pos = 0;
  for (const m of text.matchAll(INLINE)) {
    push(text.slice(pos, m.index));
    if (m[1] !== undefined) push(m[1]);
    else if (m[2] !== undefined) push(m[2], { bold: true });
    else if (m[3] !== undefined) push(m[3], { italic: true });
    else push(m[4]!, { link: m[5]! });
    pos = m.index + m[0].length;
  }
  push(text.slice(pos));
  return runs;
}

function specRuns(input: RunInput[]): SpecRun[] {
  return input.map((r) => {
    if (typeof r === "string") return { text: r, props: {} };
    const { text, ...props } = r;
    return { text, props };
  });
}

/**
 * Turn agent input into paragraph specs. `defaults` are shape-level settings. In "full" mode the
 * theme's body style fills every gap so all properties are explicit (new text); in "inherit"
 * mode only what the caller specified is kept and the rest comes from the existing formatting.
 */
export function toSpec(input: TextInput, defaults: TextDefaults, theme: Theme, mode: "full" | "inherit" = "full"): SpecPara[] {
  const paras: ParagraphInput[] = typeof input === "string" ? input.split("\n") : input;
  const baseStyle = defaults.style ?? (mode === "full" ? "body" : undefined);
  const shapeToken = baseStyle ? tokenToProps(theme.type[baseStyle]) : {};
  const shapeRun: RunProps = { ...pick(shapeToken, RUN_KEYS), ...pick(defaults, RUN_KEYS) };
  const shapePara: ParaProps = { ...pick(shapeToken, PARA_KEYS), ...pick(defaults, PARA_KEYS) };
  if (defaults.bullets !== undefined) shapePara.bullet = defaults.bullets;

  return paras.map((p) => {
    if (typeof p === "string") return { runs: parseInline(p), para: { ...shapePara }, run: { ...shapeRun } };
    const token = p.style ? tokenToProps(theme.type[p.style]) : {};
    const run: RunProps = { ...shapeRun, ...pick(token, RUN_KEYS), ...pick(p, RUN_KEYS) };
    const para: ParaProps = { ...shapePara, ...pick(token, PARA_KEYS), ...pick(p, PARA_KEYS) };
    if (p.level !== undefined) para.level = p.level;
    if (p.bullet !== undefined) para.bullet = p.bullet;
    const runs = p.runs ? specRuns(p.runs) : parseInline(p.text ?? "");
    return { runs, para, run };
  });
}

export interface TextEnv {
  deck: Deck;
  /** Needed to register hyperlink relationships. */
  slide: Slide;
}

function fontRef(font: string): string {
  return font === "heading" ? "+mj-lt" : font === "body" ? "+mn-lt" : font;
}

function applyRunProps(rPr: XmlElement, props: RunProps, env: TextEnv): void {
  const doc = rPr.ownerDocument!;
  // "Off" values are only written when they override something inherited; otherwise they are noise.
  const flag = <T>(name: string, value: boolean | number | undefined, on: T, off: T): T | undefined =>
    value === undefined || (!value && !rPr.hasAttribute(name)) ? undefined : value ? on : off;
  setAttrs(rPr, {
    sz: props.size !== undefined ? Math.round(props.size * 100) : undefined,
    b: flag("b", props.bold, "1", "0"),
    i: flag("i", props.italic, "1", "0"),
    u: flag("u", props.underline, "sng", "none"),
    strike: flag("strike", props.strike, "sngStrike", "noStrike"),
    spc: flag("spc", props.tracking, String(Math.round((props.tracking ?? 0) * 100)), "0"),
    cap: flag("cap", props.upper, "all", "none"),
    baseline: props.baseline === undefined ? undefined : props.baseline === "super" ? 30000 : -25000,
  });
  if (props.color !== undefined) replaceChoice(rPr, FILLS, h(doc, "a:solidFill", null, colorEl(doc, props.color)), ORDER.rPr);
  if (props.font !== undefined) {
    const face = fontRef(props.font);
    const themed = face.startsWith("+");
    replaceChoice(rPr, ["a:latin"], h(doc, "a:latin", { typeface: face }), ORDER.rPr);
    replaceChoice(rPr, ["a:ea"], themed ? h(doc, "a:ea", { typeface: face.replace("-lt", "-ea") }) : null, ORDER.rPr);
    replaceChoice(rPr, ["a:cs"], h(doc, "a:cs", { typeface: themed ? face.replace("-lt", "-cs") : face }), ORDER.rPr);
  }
  if (props.link !== undefined) {
    const relId = env.deck.package.addRel(env.slide.part, REL.hyperlink, props.link, { external: true });
    replaceChoice(rPr, ["a:hlinkClick"], h(doc, "a:hlinkClick", { "r:id": relId }), ORDER.rPr);
  }
}

function bulletIndent(size: number, numbered: boolean): number {
  return Math.round(size * (numbered ? 1.55 : 1.05) * 2) / 2;
}

function applyParaProps(pPr: XmlElement, para: ParaProps, size: number | undefined, theme: Theme, first: boolean): void {
  const doc = pPr.ownerDocument!;
  if (para.align !== undefined) setAttrs(pPr, { algn: { left: "l", center: "ctr", right: "r", justify: "just" }[para.align] });
  if (para.level !== undefined) setAttrs(pPr, { lvl: para.level || null });
  if (para.lineHeight !== undefined) {
    replaceChoice(pPr, ["a:lnSpc"], h(doc, "a:lnSpc", null, h(doc, "a:spcPct", { val: Math.round(para.lineHeight * 100000) })), ORDER.pPr);
  }
  // PowerPoint ignores space-before on the first paragraph of a text body; do not pretend otherwise.
  if (para.spaceBefore !== undefined) {
    replaceChoice(pPr, ["a:spcBef"], first ? null : h(doc, "a:spcBef", null, h(doc, "a:spcPts", { val: Math.round(para.spaceBefore * 100) })), ORDER.pPr);
  }
  if (para.spaceAfter !== undefined) {
    replaceChoice(pPr, ["a:spcAft"], h(doc, "a:spcAft", null, h(doc, "a:spcPts", { val: Math.round(para.spaceAfter * 100) })), ORDER.pPr);
  }
  if (para.bullet !== undefined || para.level !== undefined) {
    const level = para.level ?? Number(pPr.getAttribute("lvl") ?? 0);
    const sz = size ?? 18;
    const bulletNames = ["a:buClrTx", "a:buClr", "a:buSzTx", "a:buSzPct", "a:buSzPts", "a:buFontTx", "a:buFont", "a:buNone", "a:buAutoNum", "a:buChar", "a:buBlip"];
    if (para.bullet !== undefined) {
      for (const c of children(pPr)) if (bulletNames.some((n) => is(c, n))) pPr.removeChild(c);
      if (para.bullet === false) {
        insertInOrder(pPr, h(doc, "a:buNone"), ORDER.pPr);
        setAttrs(pPr, { marL: ptToEmu(level * bulletIndent(sz, false)), indent: 0 });
      } else {
        const numbered = para.bullet === "number";
        const step = bulletIndent(sz, numbered);
        setAttrs(pPr, { marL: ptToEmu((level + 1) * step), indent: -ptToEmu(step) });
        insertInOrder(pPr, h(doc, "a:buClr", null, colorEl(doc, para.bulletColor ?? "accent1")), ORDER.pPr);
        const char = para.bullet === true ? theme.style.bullet : (para.bullet as string);
        if (!numbered && para.bullet === true && theme.style.bulletSize !== 1) {
          insertInOrder(pPr, h(doc, "a:buSzPct", { val: Math.round(theme.style.bulletSize * 100000) }), ORDER.pPr);
        }
        insertInOrder(pPr, h(doc, "a:buFont", { typeface: numbered ? "+mj-lt" : "Arial" }), ORDER.pPr);
        insertInOrder(pPr, numbered ? h(doc, "a:buAutoNum", { type: "arabicPeriod" }) : h(doc, "a:buChar", { char }), ORDER.pPr);
      }
    } else if (!child(pPr, "a:buChar") && !child(pPr, "a:buAutoNum")) {
      setAttrs(pPr, { marL: ptToEmu(level * bulletIndent(sz, false)), indent: 0 });
    }
  }
}

export interface ParaTemplate {
  pPr: XmlElement | null;
  rPr: XmlElement | null;
}

/** Build a:p elements. `templates(i)` supplies formatting to inherit for paragraph i (inherit mode). */
export function buildParagraphs(doc: XmlDocument, spec: SpecPara[], env: TextEnv, templates?: (index: number) => ParaTemplate): XmlElement[] {
  const theme = env.deck.theme().tokens;
  const lang = env.deck.lang;
  return spec.map((sp, index) => {
    const tpl = templates?.(index) ?? { pPr: null, rPr: null };
    const p = h(doc, "a:p");
    const pPr = tpl.pPr ? (doc.importNode(tpl.pPr, true) as XmlElement) : h(doc, "a:pPr");
    const baseSize = sp.run.size ?? (tpl.rPr?.getAttribute("sz") ? Number(tpl.rPr.getAttribute("sz")) / 100 : undefined);
    applyParaProps(pPr, sp.para, baseSize, theme, index === 0);
    if (pPr.attributes.length > 0 || pPr.firstChild) p.appendChild(pPr);

    const makeRPr = (tag: string, props: RunProps): XmlElement => {
      let rPr: XmlElement;
      if (tpl.rPr) {
        rPr = doc.createElementNS(tpl.rPr.namespaceURI, tag) as XmlElement;
        for (const a of Array.from(tpl.rPr.attributes)) if (a.name !== "dirty" && a.name !== "err") rPr.setAttribute(a.name, a.value);
        // A link belongs to the text it was on, not to the formatting we inherit.
        for (const c of children(tpl.rPr)) if (!is(c, "a:hlinkClick") && !is(c, "a:hlinkMouseOver")) rPr.appendChild(doc.importNode(c, true));
      } else {
        rPr = h(doc, tag, { lang });
      }
      applyRunProps(rPr, { ...sp.run, ...props }, env);
      return rPr;
    };

    for (const run of sp.runs) {
      const parts = run.text.split("\n");
      parts.forEach((part, i) => {
        if (i > 0) p.appendChild(h(doc, "a:br", null, makeRPr("a:rPr", run.props)));
        if (part) p.appendChild(h(doc, "a:r", null, makeRPr("a:rPr", run.props), h(doc, "a:t", null, part)));
      });
    }
    if (!p.lastChild || is(p.lastChild, "a:pPr") || is(p.lastChild, "a:br")) p.appendChild(makeRPr("a:endParaRPr", {}));
    return p;
  });
}

// ── reading ────────────────────────────────────────────────────────────────

export interface ReadRun {
  text: string;
  family: string;
  size: number;
  bold: boolean;
  italic: boolean;
  tracking: number;
  upper: boolean;
  /** Resolved RRGGBB, or null when the color is inherited from somewhere we do not resolve. */
  color: string | null;
  link?: string;
  /** False when the size was not explicit on the run and had to be assumed. */
  explicitSize: boolean;
}

export interface ReadPara {
  runs: ReadRun[];
  text: string;
  level: number;
  bullet: boolean;
  align: "left" | "center" | "right" | "justify";
  /** Points. */
  marL: number;
  indent: number;
  lineHeight: number;
  spaceBefore: number;
  spaceAfter: number;
  /** Size used for an empty paragraph. */
  size: number;
}

export interface ReadDefaults {
  size: number;
  family: string;
  color: string | null;
  bold: boolean;
}

function resolveFamily(deck: Deck, typeface: string | null | undefined, fallback: string): string {
  if (!typeface) return fallback;
  const fonts = deck.theme().tokens.fonts;
  if (typeface.startsWith("+mj")) return fonts.heading;
  if (typeface.startsWith("+mn")) return fonts.body;
  return typeface;
}

/** Read paragraphs with effective run formatting. `defaults` covers what the shape inherits (placeholders, master). */
export function readParagraphs(deck: Deck, txBody: XmlElement, slidePart?: string, defaults?: Partial<ReadDefaults>): ReadPara[] {
  const fonts = deck.theme().tokens.fonts;
  const d: ReadDefaults = { size: 18, family: fonts.body, color: deck.schemeColor("tx1"), bold: false, ...defaults };
  const out: ReadPara[] = [];
  for (const p of children(txBody, "a:p")) {
    const pPr = child(p, "a:pPr");
    const runs: ReadRun[] = [];
    const readRun = (rPr: XmlElement | null, text: string) => {
      const sz = rPr?.getAttribute("sz");
      const fill = rPr ? child(rPr, "a:solidFill") : null;
      const color = fill ? (readColorEl(deck, children(fill)[0])?.hex ?? null) : d.color;
      const run: ReadRun = {
        text,
        family: resolveFamily(deck, rPr ? child(rPr, "a:latin")?.getAttribute("typeface") : null, d.family),
        size: sz ? Number(sz) / 100 : d.size,
        bold: rPr?.hasAttribute("b") ? rPr.getAttribute("b") === "1" || rPr.getAttribute("b") === "true" : d.bold,
        italic: rPr?.getAttribute("i") === "1" || rPr?.getAttribute("i") === "true",
        tracking: Number(rPr?.getAttribute("spc") ?? 0) / 100,
        upper: rPr?.getAttribute("cap") === "all",
        color,
        explicitSize: !!sz,
      };
      const link = rPr ? child(rPr, "a:hlinkClick") : null;
      if (link && slidePart) {
        const rel = deck.package.getRel(slidePart, attr(link, "r:id") ?? "");
        if (rel) run.link = rel.target;
      }
      runs.push(run);
    };
    for (const c of children(p)) {
      if (is(c, "a:r") || is(c, "a:fld")) readRun(child(c, "a:rPr"), child(c, "a:t") ? textOf(child(c, "a:t")!) : "");
      else if (is(c, "a:br")) readRun(child(c, "a:rPr"), "\n");
    }
    const end = child(p, "a:endParaRPr");
    const lnSpc = pPr ? child(pPr, "a:lnSpc") : null;
    const spcPct = lnSpc ? child(lnSpc, "a:spcPct") : null;
    const pts = (name: string) => {
      const el = pPr ? child(pPr, name) : null;
      const v = el ? child(el, "a:spcPts") : null;
      return v ? Number(v.getAttribute("val") ?? 0) / 100 : 0;
    };
    const algn = pPr?.getAttribute("algn");
    out.push({
      runs,
      text: runs.map((r) => r.text).join(""),
      level: Number(pPr?.getAttribute("lvl") ?? 0),
      bullet: !!pPr && (!!child(pPr, "a:buChar") || !!child(pPr, "a:buAutoNum")),
      align: algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : "left",
      marL: Number(pPr?.getAttribute("marL") ?? 0) / 12700,
      indent: Number(pPr?.getAttribute("indent") ?? 0) / 12700,
      lineHeight: spcPct ? Number(spcPct.getAttribute("val") ?? 100000) / 100000 : 1,
      spaceBefore: pts("a:spcBef"),
      spaceAfter: pts("a:spcAft"),
      size: runs[0]?.size ?? (end?.getAttribute("sz") ? Number(end.getAttribute("sz")) / 100 : d.size),
    });
  }
  return out;
}

export interface TextExtent {
  heightPt: number;
  widthPt: number;
  lineCount: number;
  /** False when at least one font had no metric-compatible table. */
  exact: boolean;
}

/** Measure paragraphs as PowerPoint would lay them out in a box `widthPt` wide (insets already removed). */
export function measureParagraphs(paras: readonly ReadPara[], widthPt: number): TextExtent {
  let height = 0;
  let width = 0;
  let lineCount = 0;
  let exact = true;
  paras.forEach((p, index) => {
    const runs: MeasureRun[] = p.runs.map((r) => {
      if (metricsQuality(r.family) !== "exact") exact = false;
      return { text: r.upper ? r.text.toUpperCase() : r.text, family: r.family, sizePt: r.size, bold: r.bold, italic: r.italic, trackingPt: r.tracking };
    });
    if (runs.length === 0) runs.push({ text: "", family: "Arial", sizePt: p.size });
    const first = Math.max(0, p.marL + p.indent);
    const lines = layoutRuns(runs, widthPt, { lineHeight: p.lineHeight, firstIndentPt: first, restIndentPt: p.marL });
    lineCount += lines.length;
    lines.forEach((l, i) => {
      height += l.heightPt;
      width = Math.max(width, l.widthPt + (i === 0 ? first : p.marL));
    });
    if (index > 0) height += p.spaceBefore;
    if (index < paras.length - 1) height += p.spaceAfter;
  });
  return { heightPt: height, widthPt: width, lineCount, exact };
}

/** Convert fully resolved specs (new-text mode) into measurable paragraphs without touching XML. */
export function specToRead(spec: readonly SpecPara[], theme: Theme): ReadPara[] {
  return spec.map((sp) => {
    const size = sp.run.size ?? theme.type.body.size;
    const family = (font: string | undefined) => (font === "heading" ? theme.fonts.heading : font === "body" || !font ? theme.fonts.body : font);
    const runs: ReadRun[] = sp.runs.map((r) => {
      const props = { ...sp.run, ...r.props };
      return {
        text: r.text,
        family: family(props.font),
        size: props.size ?? size,
        bold: props.bold ?? false,
        italic: props.italic ?? false,
        tracking: props.tracking ?? 0,
        upper: props.upper ?? false,
        color: null,
        explicitSize: true,
      };
    });
    const level = sp.para.level ?? 0;
    const bullet = sp.para.bullet !== undefined && sp.para.bullet !== false;
    const step = bulletIndent(size, sp.para.bullet === "number");
    return {
      runs,
      text: runs.map((r) => r.text).join(""),
      level,
      bullet,
      align: sp.para.align ?? "left",
      marL: bullet ? (level + 1) * step : level * bulletIndent(size, false),
      indent: bullet ? -step : 0,
      lineHeight: sp.para.lineHeight ?? 1,
      spaceBefore: sp.para.spaceBefore ?? 0,
      spaceAfter: sp.para.spaceAfter ?? 0,
      size,
    };
  });
}

/** Height in points that `input` needs at `widthPt` when set in the given style. */
export function measureInput(input: TextInput, defaults: TextDefaults, theme: Theme, widthPt: number): TextExtent {
  return measureParagraphs(specToRead(toSpec(input, defaults, theme), theme), widthPt);
}

// ── replacing text in an existing body ─────────────────────────────────────

/**
 * Replace all paragraphs of a text body. Formatting of the paragraph at the same position (or the
 * last one) is inherited; a:bodyPr and a:lstStyle are left alone.
 */
export function replaceText(txBody: XmlElement, spec: SpecPara[], env: TextEnv): void {
  const doc = txBody.ownerDocument!;
  const old = children(txBody, "a:p");
  const templates: ParaTemplate[] = old.map((p) => {
    const firstRun = children(p).find((c) => is(c, "a:r") || is(c, "a:fld"));
    return { pPr: child(p, "a:pPr"), rPr: (firstRun && child(firstRun, "a:rPr")) ?? child(p, "a:endParaRPr") };
  });
  const tplFor = (i: number): ParaTemplate => templates[Math.min(i, templates.length - 1)] ?? { pPr: null, rPr: null };
  const fresh = buildParagraphs(doc, spec, env, tplFor);
  for (const p of old) txBody.removeChild(p);
  for (const p of fresh) insertInOrder(txBody, p, ORDER.txBody);
  if (fresh.length === 0) txBody.appendChild(h(doc, "a:p"));
}

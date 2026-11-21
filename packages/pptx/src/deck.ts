/**
 * Deck: a .pptx package plus the navigation helpers every operation needs
 * (slides, shapes, stable ids, theme lookup). The package itself stays the single source of truth.
 */
import {
  KontorError, deriveTheme, emuToPt, getTheme, listSome, listThemes, normalizeHex, relativeLuminance, suggestTheme, themeForMode,
  type DeckMode, type DeckPurpose, type ImageCredit, type Theme, type ThemeOverrides, type ThemeTone, type Transactional,
} from "@kontor/core";
import {
  NS, OpcPackage, REL, attr, child, children, descendants, h, insertInOrder, is, select, selectOne, setAttrs,
  type PackageSnapshot, type XmlElement,
} from "@kontor/opc";
import { ORDER } from "./order.js";
import { recipeFor } from "./recipe.js";
import { CT, buildBasePackage, customPropsXml, emptySlideXml } from "./template.js";

export type SlideRef = number | string;
export type ShapeKind = "sp" | "pic" | "cxnSp" | "graphicFrame" | "grpSp";

const SHAPE_TAGS: Record<string, ShapeKind> = { sp: "sp", pic: "pic", cxnSp: "cxnSp", graphicFrame: "graphicFrame", grpSp: "grpSp" };
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.\-]*$/;

/** "title" or "kt:title" -> "kt:title". Ids are restricted to a safe character set. */
export function normalizeId(input: string): string {
  const bare = input.startsWith("kt:") ? input.slice(3) : input;
  if (!ID_RE.test(bare)) throw new KontorError("invalid_id", `invalid id "${input}": use letters, digits, ".", "_" or "-"`);
  return "kt:" + bare;
}

/**
 * Shape names carry the stable id: `kt:<id>`, or `!!kt:<id>` when the shape takes part in a
 * Morph pair (PowerPoint force-matches equal names that start with "!!").
 */
export function parseName(name: string): { id: string | null; morph: boolean } {
  const morph = name.startsWith("!!");
  const rest = morph ? name.slice(2) : name;
  return { id: rest.startsWith("kt:") ? rest : null, morph };
}

export function makeName(id: string, morph: boolean): string {
  return (morph ? "!!" : "") + id;
}

export interface ShapeRef {
  el: XmlElement;
  kind: ShapeKind;
  /** The p:cNvPr element holding id, name and alt text. */
  nv: XmlElement;
  shapeId: number;
  name: string;
  /** Stable id ("kt:…") or null for shapes Kontor did not name. */
  id: string | null;
  morph: boolean;
  /** Nesting depth: 0 for top-level shapes, 1+ inside groups. */
  depth: number;
}

function shapeKind(el: XmlElement): ShapeKind | null {
  return el.namespaceURI === NS.p ? (SHAPE_TAGS[el.localName ?? ""] ?? null) : null;
}

export function toShapeRef(el: XmlElement, depth = 0): ShapeRef | null {
  const kind = shapeKind(el);
  if (!kind) return null;
  const first = children(el)[0];
  const nv = first ? child(first, "p:cNvPr") : null;
  if (!nv) return null;
  const name = nv.getAttribute("name") ?? "";
  const parsed = parseName(name);
  return { el, kind, nv, shapeId: Number(nv.getAttribute("id") ?? 0), name, id: parsed.id, morph: parsed.morph, depth };
}

export class Slide {
  constructor(
    readonly deck: Deck,
    /** 1-based position in the deck. */
    readonly index: number,
    readonly part: string,
    readonly relId: string,
    readonly sldId: number,
  ) {}

  /** Root element for reading. */
  get root(): XmlElement {
    return this.deck.package.getXml(this.part).documentElement!;
  }

  /** Root element for writing (marks the slide part as modified). */
  edit(): XmlElement {
    return this.deck.package.editXml(this.part).documentElement!;
  }

  get cSld(): XmlElement {
    return child(this.root, "p:cSld")!;
  }

  get spTree(): XmlElement {
    return child(this.cSld, "p:spTree")!;
  }

  /** Slide key without the "kt:" prefix, or null for slides Kontor did not create. */
  get key(): string | null {
    const name = this.cSld.getAttribute("name") ?? "";
    return name.startsWith("kt:") ? name.slice(3) : null;
  }

  /** All drawing objects in z-order (back to front), descending into groups. */
  shapes(): ShapeRef[] {
    const out: ShapeRef[] = [];
    const walk = (parent: XmlElement, depth: number) => {
      for (const el of children(parent)) {
        const ref = toShapeRef(el, depth);
        if (!ref) continue;
        out.push(ref);
        if (ref.kind === "grpSp") walk(el, depth + 1);
      }
    };
    walk(this.spTree, 0);
    return out;
  }

  /** Next free drawing id (ids must be unique per slide, including shapes in unknown markup). */
  nextShapeId(): number {
    let max = 1;
    for (const nv of descendants(this.cSld, "p:cNvPr")) max = Math.max(max, Number(nv.getAttribute("id") ?? 0));
    return max + 1;
  }

  findById(id: string): ShapeRef | undefined {
    return this.shapes().find((s) => s.id === id);
  }

  /** Human-readable reference for messages: `slide 3 ("intro")`. */
  label(): string {
    return this.key ? `slide ${this.index} ("${this.key}")` : `slide ${this.index}`;
  }
}

export interface DeckTheme {
  /** Design tokens with colors and fonts as they currently are in the file. */
  tokens: Theme;
  /** The twelve scheme slots (dk1, lt1, …) as RRGGBB. */
  scheme: Record<string, string>;
  /** Master color map (bg1 -> lt1, …). */
  clrMap: Record<string, string>;
  masterPart: string;
  themePart: string;
}

export interface DeckCreateOptions {
  /** Theme name, "auto" (picked from topic, tone and purpose), a full Theme object, or `{ base, colors, fonts }` overrides. */
  theme?: string | Theme | ({ base?: string } & ThemeOverrides);
  /** What the deck is about, in a few words; with theme "auto" it decides the theme (default: the title). */
  topic?: string;
  tone?: ThemeTone;
  purpose?: DeckPurpose;
  /** Only with theme "auto": ask for a dark or a light theme. */
  dark?: boolean;
  title?: string;
  author?: string;
  /** BCP-47 language tag written to text runs (spell-checking language). */
  lang?: string;
  /** Seed for layout variation; the same seed reproduces the same deck. */
  seed?: number;
  /** "present" (default): shown by a speaker. "read": sent around and read alone (smaller type, footer, no entrance animation). */
  mode?: DeckMode;
  /** How picture treatments are stored: as DrawingML effects (default, editable) or computed into the pixels (for apps that ignore the effects). */
  imageEffects?: "drawingml" | "baked";
  createdAt?: string;
}

export interface ShapeTarget {
  id?: string | undefined;
  slide?: SlideRef | undefined;
  shapeId?: number | undefined;
}

/** What theme "auto" decides from. */
export interface ThemeHint { topic?: string | undefined; tone?: ThemeTone | undefined; purpose?: DeckPurpose | undefined; dark?: boolean | undefined }

export function resolveThemeOption(option: DeckCreateOptions["theme"], hint: ThemeHint = {}): Theme {
  const auto = (): string => {
    const input: Parameters<typeof suggestTheme>[0] = { topic: hint.topic ?? "" };
    if (hint.tone !== undefined) input.tone = hint.tone;
    if (hint.purpose !== undefined) input.purpose = hint.purpose;
    if (hint.dark !== undefined) input.dark = hint.dark;
    return suggestTheme(input)[0]?.theme ?? "editorial";
  };
  const byName = (name: string): Theme => {
    if (name === "auto") name = auto();
    const t = getTheme(name);
    if (!t) throw new KontorError("unknown_theme", `unknown theme "${name}"; available themes: ${listSome(listThemes().map((x) => x.name))}`);
    return t;
  };
  if (option === undefined) return byName("editorial");
  if (typeof option === "string") return byName(option);
  if ("type" in option && "grid" in option) return option as Theme;
  const o = option as { base?: string } & ThemeOverrides;
  return deriveTheme(byName(o.base ?? "editorial"), o);
}

export class Deck implements Transactional {
  private pkg: OpcPackage | null;
  private themeCache: DeckTheme | null = null;
  /** Directory used to resolve relative image paths. */
  baseDir = process.cwd();

  private constructor(pkg: OpcPackage | null) {
    this.pkg = pkg;
  }

  /** A deck handle without content; the first operation must be `deck.create`. */
  static empty(): Deck {
    return new Deck(null);
  }

  static create(options: DeckCreateOptions = {}): Deck {
    const deck = new Deck(null);
    deck.init(options);
    return deck;
  }

  /** Open any existing .pptx. Nothing is parsed or rewritten until an operation touches it. */
  static open(data: Uint8Array): Deck {
    const pkg = OpcPackage.open(data);
    const deck = new Deck(pkg);
    const main = pkg.relTarget("/", REL.officeDocument);
    if (!main || !pkg.hasPart(main)) throw new KontorError("not_pptx", "not a presentation: the package has no main document part");
    const ct = pkg.contentTypeOf(main) ?? "";
    if (!ct.includes("presentationml")) throw new KontorError("not_pptx", `not a presentation: main part has content type ${ct}`);
    return deck;
  }

  init(options: DeckCreateOptions = {}): void {
    const hint: ThemeHint = { topic: options.topic ?? options.title, tone: options.tone, purpose: options.purpose, dark: options.dark };
    const theme = resolveThemeOption(options.theme, hint);
    const mode = options.mode ?? "present";
    const base: Parameters<typeof buildBasePackage>[1] = { lang: options.lang ?? "en-US", seed: options.seed ?? 1, mode, imageEffects: options.imageEffects ?? "drawingml" };
    if (options.title !== undefined) base.title = options.title;
    if (options.author !== undefined) base.author = options.author;
    if (options.createdAt !== undefined) base.createdAt = options.createdAt;
    this.pkg = buildBasePackage(themeForMode(theme, mode), base);
    this.themeCache = null;
    // What a theme override changes beyond colors and fonts is kept in the file, so it survives re-opening.
    this.setMetaJson("kontor.recipe", recipeFor(theme, base.seed));
    this.setMeta("kontor.target", theme.target);
  }

  get isEmpty(): boolean {
    return this.pkg === null;
  }

  get package(): OpcPackage {
    if (!this.pkg) throw new KontorError("no_deck", "the deck is empty", 'Start the batch with { "op": "deck.create" } or open an existing file.');
    return this.pkg;
  }

  save(): Uint8Array {
    return this.package.save();
  }

  snapshot(): unknown {
    return this.pkg ? this.pkg.snapshot() : null;
  }

  restore(snapshot: unknown): void {
    if (snapshot === null) this.pkg = null;
    else this.package.restore(snapshot as PackageSnapshot);
    this.themeCache = null;
  }

  invalidateTheme(): void {
    this.themeCache = null;
  }

  // ── presentation part ──────────────────────────────────────────────────

  get presPart(): string {
    return this.package.relTarget("/", REL.officeDocument)!;
  }

  presRoot(edit = false): XmlElement {
    const pkg = this.package;
    return (edit ? pkg.editXml(this.presPart) : pkg.getXml(this.presPart)).documentElement!;
  }

  /** Slide size in points. */
  slideSize(): { w: number; h: number } {
    const sz = child(this.presRoot(), "p:sldSz");
    return { w: emuToPt(Number(sz?.getAttribute("cx") ?? 12192000)), h: emuToPt(Number(sz?.getAttribute("cy") ?? 6858000)) };
  }

  // ── document properties (Kontor metadata survives a PowerPoint round trip there) ──

  private customPropsPart(create: boolean): string | null {
    const pkg = this.package;
    const existing = pkg.relTarget("/", REL.customProps);
    if (existing && pkg.hasPart(existing)) return existing;
    if (!create) return null;
    pkg.addPart("/docProps/custom.xml", customPropsXml({}), CT.customProps);
    pkg.addRel("/", REL.customProps, "/docProps/custom.xml");
    return "/docProps/custom.xml";
  }

  meta(name: string): string | undefined {
    const part = this.customPropsPart(false);
    if (!part) return undefined;
    for (const p of children(this.package.getXml(part).documentElement!)) {
      if (p.getAttribute("name") === name) return children(p)[0]?.textContent ?? undefined;
    }
    return undefined;
  }

  setMeta(name: string, value: string): void {
    if (this.meta(name) === value) return;
    const part = this.customPropsPart(true)!;
    const doc = this.package.editXml(part);
    const root = doc.documentElement!;
    let maxPid = 1;
    for (const p of children(root)) {
      maxPid = Math.max(maxPid, Number(p.getAttribute("pid") ?? 1));
      if (p.getAttribute("name") === name) {
        const v = children(p)[0];
        if (v) v.textContent = value;
        return;
      }
    }
    const prop = doc.createElementNS(NS.cust, "property");
    setAttrs(prop, { fmtid: "{D5CDD505-2E9C-101B-9397-08002B2CF9AE}", pid: maxPid + 1, name });
    prop.appendChild(h(doc, "vt:lpwstr", null, value));
    root.appendChild(prop);
  }

  /** Title from the document properties ("" when none). */
  get title(): string {
    const part = "/docProps/core.xml";
    if (!this.package.hasPart(part)) return "";
    return descendants(this.package.getXml(part).documentElement!, "dc:title")[0]?.textContent ?? "";
  }

  get lang(): string {
    return this.meta("kontor.lang") ?? "en-US";
  }

  get seed(): number {
    return Number(this.meta("kontor.seed") ?? 1) || 1;
  }

  /** Deck mode; decks Kontor did not create count as "present". */
  get mode(): DeckMode {
    return this.meta("kontor.mode") === "read" ? "read" : "present";
  }

  /** True when picture treatments are computed into the pixels instead of written as DrawingML effects. */
  get bakeImageEffects(): boolean {
    return this.meta("kontor.imageEffects") === "baked";
  }

  /** JSON value stored in the document properties (deck recipe, sections, credits …). */
  metaJson<T>(name: string): T | undefined {
    const raw = this.meta(name);
    if (raw === undefined) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }

  setMetaJson(name: string, value: unknown): void {
    this.setMeta(name, JSON.stringify(value));
  }

  /** Credits of embedded provider pictures, keyed by media part name. */
  credits(): Record<string, ImageCredit> {
    return this.metaJson<Record<string, ImageCredit>>("kontor.credits") ?? {};
  }

  setCredit(mediaPart: string, credit: ImageCredit): void {
    this.setMetaJson("kontor.credits", { ...this.credits(), [mediaPart]: credit });
  }


  // ── theme ──────────────────────────────────────────────────────────────

  masterParts(): string[] {
    const pkg = this.package;
    const out: string[] = [];
    for (const m of select(this.presRoot(), "p:sldMasterIdLst/p:sldMasterId")) {
      const rel = pkg.getRel(this.presPart, attr(m, "r:id") ?? "");
      if (rel?.partName) out.push(rel.partName);
    }
    return out;
  }

  theme(): DeckTheme {
    if (this.themeCache) return this.themeCache;
    const pkg = this.package;
    const masterPart = this.masterParts()[0];
    const themePart = (masterPart && pkg.relTarget(masterPart, REL.theme)) ?? pkg.relTarget(this.presPart, REL.theme);
    if (!masterPart || !themePart) throw new KontorError("no_theme", "the presentation has no slide master or theme part");

    const themeRoot = pkg.getXml(themePart).documentElement!;
    const scheme: Record<string, string> = {};
    for (const slot of children(selectOne(themeRoot, "a:themeElements/a:clrScheme") ?? themeRoot)) {
      const c = children(slot)[0];
      const value = c ? (is(c, "a:sysClr") ? c.getAttribute("lastClr") : c.getAttribute("val")) : null;
      if (slot.localName && value) scheme[slot.localName] = normalizeHex(value) ?? "000000";
    }
    const clrMap: Record<string, string> = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };
    const mapEl = child(pkg.getXml(masterPart).documentElement!, "p:clrMap");
    if (mapEl) for (const a of Array.from(mapEl.attributes)) clrMap[a.name] = a.value;

    const fontOf = (kind: string, fallback: string) => selectOne(themeRoot, `a:themeElements/a:fontScheme/a:${kind}/a:latin`)?.getAttribute("typeface") || fallback;
    const base = themeForMode(getTheme(this.meta("kontor.theme") ?? "") ?? getTheme("swiss")!, this.mode);
    const color = (slot: string, fallback: string) => "#" + (scheme[clrMap[slot] ?? slot] ?? normalizeHex(fallback)!);
    const colors = {
      bg: color("bg1", base.colors.bg),
      text: color("tx1", base.colors.text),
      surface: color("bg2", base.colors.surface),
      muted: color("tx2", base.colors.muted),
      accent1: color("accent1", base.colors.accent1),
      accent2: color("accent2", base.colors.accent2),
      accent3: color("accent3", base.colors.accent3),
    };
    const tokens: Theme = {
      ...base,
      dark: relativeLuminance(colors.bg) < relativeLuminance(colors.text),
      colors,
      fonts: { heading: fontOf("majorFont", base.fonts.heading), body: fontOf("minorFont", base.fonts.body) },
    };
    const target = this.meta("kontor.target");
    if (target === "portable" || target === "microsoft" || target === "google") tokens.target = target;
    const treatment = this.metaJson<{ treatment?: Theme["imageTreatment"] }>("kontor.recipe")?.treatment;
    if (treatment) tokens.imageTreatment = treatment;
    this.themeCache = { tokens, scheme, clrMap, masterPart, themePart };
    return this.themeCache;
  }

  /** Resolve a scheme color name (tx1, bg2, accent1, dk1, …) to RRGGBB using theme and master color map. */
  schemeColor(val: string): string | null {
    const t = this.theme();
    return t.scheme[t.clrMap[val] ?? val] ?? null;
  }

  // ── slides ─────────────────────────────────────────────────────────────

  slides(): Slide[] {
    const pkg = this.package;
    const out: Slide[] = [];
    for (const el of select(this.presRoot(), "p:sldIdLst/p:sldId")) {
      const relId = attr(el, "r:id") ?? "";
      const rel = pkg.getRel(this.presPart, relId);
      if (!rel?.partName || !pkg.hasPart(rel.partName)) continue;
      out.push(new Slide(this, out.length + 1, rel.partName, relId, Number(el.getAttribute("id") ?? 0)));
    }
    return out;
  }

  /** Resolve a slide by 1-based index (negative counts from the end) or by key ("intro" / "kt:intro"). */
  slide(ref: SlideRef): Slide {
    const slides = this.slides();
    if (typeof ref === "number") {
      const i = ref < 0 ? slides.length + ref : ref - 1;
      const s = slides[i];
      if (!s) throw new KontorError("slide_not_found", `slide ${ref} does not exist; the deck has ${slides.length} slide(s) (1-based index)`);
      return s;
    }
    const key = ref.startsWith("kt:") ? ref.slice(3) : ref;
    const s = slides.find((x) => x.key === key);
    if (!s) {
      const keys = slides.map((x) => x.key).filter((k): k is string => !!k);
      throw new KontorError("slide_not_found", `slide "${ref}" not found; existing slide keys: ${listSome(keys)}`, "Slides can also be addressed by 1-based index.");
    }
    return s;
  }

  /** Smallest unused automatic slide key: s1, s2, … */
  nextSlideKey(): string {
    const used = new Set(this.slides().map((s) => s.key));
    for (let i = 1; ; i++) if (!used.has(`s${i}`)) return `s${i}`;
  }

  /** Names of the slide layouts of the first master, in order. */
  layoutNames(): string[] {
    const pkg = this.package;
    const out: string[] = [];
    for (const m of this.masterParts().slice(0, 1)) {
      for (const r of pkg.relsByType(m, REL.slideLayout)) {
        if (r.partName) out.push(child(pkg.getXml(r.partName).documentElement!, "p:cSld")?.getAttribute("name") ?? "");
      }
    }
    return out;
  }

  layoutPart(preferred = "blank"): string {
    const pkg = this.package;
    const layouts: string[] = [];
    for (const m of this.masterParts()) for (const r of pkg.relsByType(m, REL.slideLayout)) if (r.partName) layouts.push(r.partName);
    if (layouts.length === 0) throw new KontorError("no_layout", "the presentation has no slide layout");
    const info = layouts.map((part) => {
      const root = pkg.getXml(part).documentElement!;
      return { part, type: root.getAttribute("type") ?? "", name: (child(root, "p:cSld")?.getAttribute("name") ?? "").toLowerCase(), ph: descendants(root, "p:ph").length };
    });
    const hit = info.find((l) => l.type === preferred || l.name === preferred.toLowerCase());
    if (hit) return hit.part;
    // No blank layout: take the one with the fewest placeholders so nothing shines through.
    return info.sort((a, b) => a.ph - b.ph)[0]!.part;
  }

  /** Create an empty slide part and register it at `position` (1-based; default: append). */
  addSlide(options: { key?: string; position?: number; layout?: string } = {}): Slide {
    const pkg = this.package;
    const key = options.key ?? this.nextSlideKey();
    if (this.slides().some((s) => s.key === key)) throw new KontorError("duplicate_slide_key", `a slide with key "${key}" already exists`);
    const part = pkg.nextPartName("/ppt/slides/slide%d.xml");
    pkg.addPart(part, emptySlideXml("kt:" + key), CT.slide);
    pkg.addRel(part, REL.slideLayout, this.layoutPart(options.layout));
    this.registerSlide(part, options.position);
    return this.slides().find((s) => s.part === part)!;
  }

  /** Add a slide part to presentation.xml (sldIdLst + relationship). */
  registerSlide(part: string, position?: number): void {
    const pkg = this.package;
    const pres = this.presRoot(true);
    const doc = pres.ownerDocument!;
    const relId = pkg.addRel(this.presPart, REL.slide, part);
    let list = child(pres, "p:sldIdLst");
    if (!list) list = insertInOrder(pres, h(doc, "p:sldIdLst"), ORDER.presentation);
    const existing = children(list, "p:sldId");
    // sldId must be unique and within 256..2147483647.
    let max = 255;
    for (const e of existing) max = Math.max(max, Number(e.getAttribute("id") ?? 0));
    const el = h(doc, "p:sldId", { id: max + 1, "r:id": relId });
    const before = position !== undefined && position >= 1 && position <= existing.length ? existing[position - 1]! : null;
    list.insertBefore(el, before);
  }

  /** Remove a part if nothing references it any more (media, charts, notes, embeddings), following its own relationships. */
  collectGarbage(part: string): void {
    const pkg = this.package;
    if (!pkg.hasPart(part) || !/^\/ppt\/(media|charts|embeddings|notesSlides)\//.test(part)) return;
    if (pkg.inboundRels(part).some((r) => r.source !== part)) return;
    const targets = pkg.getRels(part).map((r) => r.partName).filter((p): p is string => !!p);
    pkg.removePart(part);
    for (const t of targets) this.collectGarbage(t);
  }

  // ── shapes ─────────────────────────────────────────────────────────────

  /** Every kt: id in the deck (for error messages). */
  allIds(slide?: Slide): string[] {
    const out: string[] = [];
    for (const s of slide ? [slide] : this.slides()) for (const sh of s.shapes()) if (sh.id) out.push(sh.id);
    return out;
  }

  /**
   * Find one shape. By stable id (deck-wide unless `slide` narrows it), by plain name, or by
   * `slide` + numeric `shapeId` for shapes Kontor did not create.
   */
  resolveShape(target: ShapeTarget): { slide: Slide; shape: ShapeRef } {
    const scope = target.slide !== undefined ? [this.slide(target.slide)] : this.slides();
    if (target.shapeId !== undefined) {
      if (target.slide === undefined) throw new KontorError("invalid_target", '"shapeId" needs "slide" (shape ids are only unique per slide)');
      const slide = scope[0]!;
      const shape = slide.shapes().find((s) => s.shapeId === target.shapeId);
      if (!shape) {
        const known = slide.shapes().map((s) => `${s.shapeId} (${s.id ?? s.name})`);
        throw new KontorError("shape_not_found", `shapeId ${target.shapeId} not found on ${slide.label()}; existing shapes: ${listSome(known)}`);
      }
      return { slide, shape };
    }
    if (target.id === undefined) throw new KontorError("invalid_target", 'address a shape with "id" (e.g. "kt:s1.title") or with "slide" + "shapeId"');
    const raw = target.id;
    const wanted = raw.startsWith("kt:") ? raw : raw.startsWith("!!") ? parseName(raw).id : null;
    const hits: { slide: Slide; shape: ShapeRef }[] = [];
    for (const slide of scope) {
      for (const shape of slide.shapes()) {
        if ((wanted && shape.id === wanted) || shape.name === raw || (!wanted && shape.id === "kt:" + raw)) hits.push({ slide, shape });
      }
    }
    if (hits.length === 1) return hits[0]!;
    if (hits.length === 0) {
      const where = target.slide !== undefined ? ` on ${scope[0]!.label()}` : "";
      const ids = target.slide !== undefined ? this.allIds(scope[0]) : this.allIds();
      throw new KontorError("shape_not_found", `id ${raw} not found${where}; existing ids: ${listSome(ids, 40)}`, "Run inspect to see all shapes, including unnamed ones (address those with slide + shapeId).");
    }
    const slideList = [...new Set(hits.map((x) => x.slide.index))];
    if (slideList.length > 1) {
      throw new KontorError("ambiguous_id", `id ${raw} exists on slides ${slideList.join(", ")}`, 'Add "slide" (index or key) to pick one; Morph pairs share an id on purpose.');
    }
    throw new KontorError("ambiguous_id", `${hits.length} shapes on slide ${slideList[0]} are named ${raw}`, 'Address one of them with "slide" + "shapeId".');
  }
}

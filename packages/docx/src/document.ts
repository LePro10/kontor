/**
 * Document: a .docx package plus the lookups every operation needs (main part, related parts
 * by relationship type, id counters, theme and tokens). The package stays the single source of
 * truth; everything derived is cached per instance and dropped on restore.
 */
import {
  KontorError, deriveTheme, getTheme, listSome, listThemes, normalizeHex, suggestTheme,
  type Theme, type ThemeColors, type ThemeOverrides, type Transactional,
} from "@kontor/core";
import { NS, OpcPackage, REL, attr, child, children, descendants, h, selectOne, setAttrs, xmlPart, type PackageSnapshot, type XmlElement } from "@kontor/opc";
import { WCT, WNS, WREL } from "./ns.js";
import { stylesXml } from "./styles.js";
import { buildBasePackage, customPropsXml, settingsXml, PART_NSDECL, type PageSetup, type PaperName } from "./template.js";
import { docTokens, printPalette, type DocKind, type DocTokens, type Margins } from "./tokens.js";

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.\-]*$/;

/** "intro" or "kt:intro" -> "kt:intro". Ids are restricted to a safe character set. */
export function normalizeId(input: string): string {
  const bare = input.startsWith("kt:") ? input.slice(3) : input;
  if (!ID_RE.test(bare)) throw new KontorError("invalid_id", `invalid id "${input}": use letters, digits, ".", "_" or "-"`);
  return "kt:" + bare;
}

export interface DocCreateOptions {
  /** Theme name, "auto" (picked from the topic), a full Theme object, or `{ base, colors, fonts }` overrides. */
  theme?: string | Theme | ({ base?: string } & ThemeOverrides);
  /** What the document is about; with theme "auto" it decides the theme (default: the title). */
  topic?: string;
  paper?: PaperName;
  landscape?: boolean;
  /** Page margins in points; missing sides come from the tokens. */
  margins?: Partial<Margins> & { header?: number | undefined; footer?: number | undefined };
  /** Business letters get DIN 5008 spacing (tokens.ts, DocKind); stored in the file. */
  kind?: DocKind | undefined;
  title?: string;
  author?: string;
  /** BCP-47 language tag (proofing language, date and number formats, caption labels). */
  lang?: string;
  /** Seed for template variation; the same seed reproduces the same document. */
  seed?: number;
  hyphenation?: boolean;
  createdAt?: string;
}

export function resolveThemeOption(option: DocCreateOptions["theme"], topic = ""): Theme {
  const byName = (name: string): Theme => {
    // A document is read on paper or a white page: "auto" only ranks the light themes.
    if (name === "auto") name = suggestTheme({ topic, dark: false, purpose: "report" }).find((x) => getTheme(x.theme)?.dark === false)?.theme ?? "editorial";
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

const dirOf = (part: string) => part.slice(0, part.lastIndexOf("/") + 1);

/** Annotation elements whose w:id shares one id space in Word. */
const NOT_ANNOTATION = new Set(["footnoteReference", "endnoteReference", "commentReference", "commentRangeStart", "commentRangeEnd", "footnote", "endnote", "comment"]);

export type RelatedPart = "styles" | "settings" | "numbering" | "footnotes" | "endnotes" | "comments";

export class Document implements Transactional {
  private pkg: OpcPackage | null;
  /** Derived data (style table, counters, theme). Cleared whenever the package is restored. */
  readonly cache = new Map<string, unknown>();
  /** Directory used to resolve relative image paths. */
  baseDir = process.cwd();

  private constructor(pkg: OpcPackage | null) {
    this.pkg = pkg;
  }

  /** A document handle without content; the first operation must be `doc.create`. */
  static empty(): Document {
    return new Document(null);
  }

  static create(options: DocCreateOptions = {}): Document {
    const doc = new Document(null);
    doc.init(options);
    return doc;
  }

  /** Open any existing .docx. Nothing is parsed or rewritten until an operation touches it. */
  static open(data: Uint8Array): Document {
    const pkg = OpcPackage.open(data);
    const main = pkg.relTarget("/", REL.officeDocument);
    if (!main || !pkg.hasPart(main)) throw new KontorError("not_docx", "not a Word document: the package has no main document part");
    const ct = pkg.contentTypeOf(main) ?? "";
    if (!ct.includes("wordprocessingml") && !ct.includes("ms-word.document") && !ct.includes("ms-word.template")) {
      throw new KontorError("not_docx", `not a Word document: main part has content type ${ct}`);
    }
    return new Document(pkg);
  }

  init(options: DocCreateOptions = {}): void {
    const theme = resolveThemeOption(options.theme, options.topic ?? options.title ?? "");
    const tokens = docTokens(theme, undefined, options.kind);
    const lang = options.lang ?? "en-US";
    const paper: PaperName = options.paper ?? (/^en-(US|CA)$/i.test(lang) ? "letter" : "a4");
    const page: PageSetup = {
      paper,
      landscape: options.landscape ?? false,
      margins: { ...tokens.page[paper], ...options.margins },
      headerDistance: options.margins?.header ?? tokens.page.headerDistance,
      footerDistance: options.margins?.footer ?? tokens.page.footerDistance,
    };
    const base: Parameters<typeof buildBasePackage>[2] = { lang, seed: options.seed ?? 1, page, hyphenation: options.hyphenation ?? false };
    if (options.title !== undefined) base.title = options.title;
    if (options.author !== undefined) base.author = options.author;
    if (options.createdAt !== undefined) base.createdAt = options.createdAt;
    this.pkg = buildBasePackage(theme, tokens, base);
    this.cache.clear();
    if (options.kind === "letter") this.setMeta("kontor.kind", "letter");
  }

  get isEmpty(): boolean {
    return this.pkg === null;
  }

  get package(): OpcPackage {
    if (!this.pkg) throw new KontorError("no_document", "the document is empty", 'Start the batch with { "op": "doc.create" } or open an existing file.');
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
    this.cache.clear();
  }

  // ── parts ──────────────────────────────────────────────────────────────

  get mainPart(): string {
    return this.package.relTarget("/", REL.officeDocument)!;
  }

  /** Root element of the main document part. */
  root(edit = false): XmlElement {
    const pkg = this.package;
    return (edit ? pkg.editXml(this.mainPart) : pkg.getXml(this.mainPart)).documentElement!;
  }

  body(edit = false): XmlElement {
    const body = child(this.root(edit), "w:body");
    if (!body) throw new KontorError("unsupported", "the main document part has no w:body");
    return body;
  }

  /** A part related to the main document, found by relationship type (never by a fixed path). */
  related(kind: RelatedPart, create = false): string | null {
    const pkg = this.package;
    const existing = pkg.relTarget(this.mainPart, WREL[kind]);
    if (existing && pkg.hasPart(existing)) return existing;
    if (!create) return null;
    const dir = dirOf(this.mainPart);
    const name = pkg.hasPart(`${dir}${kind}.xml`) ? pkg.nextPartName(`${dir}${kind}%d.xml`) : `${dir}${kind}.xml`;
    const lang = this.lang;
    const content: Record<RelatedPart, () => string> = {
      styles: () => stylesXml(this.tokens(), lang),
      settings: () => settingsXml(lang, false),
      numbering: () => xmlPart(`<w:numbering ${PART_NSDECL}/>`),
      footnotes: () => notesXml("footnote"),
      endnotes: () => notesXml("endnote"),
      comments: () => xmlPart(`<w:comments ${PART_NSDECL}/>`),
    };
    pkg.addPart(name, content[kind](), WCT[kind]);
    pkg.addRel(this.mainPart, WREL[kind], name);
    this.cache.clear();
    return name;
  }

  stylesPart(create = false): string | null {
    return this.related("styles", create);
  }

  /** Root of the settings part (created on demand when editing). */
  settings(edit = false): XmlElement | null {
    const part = this.related("settings", edit);
    if (!part) return null;
    return (edit ? this.package.editXml(part) : this.package.getXml(part)).documentElement!;
  }

  /** Header and footer parts referenced from the main document. */
  headerFooterParts(): string[] {
    return this.package.getRels(this.mainPart).filter((r) => (r.type === WREL.header || r.type === WREL.footer) && r.partName).map((r) => r.partName!);
  }

  // ── document properties (Kontor metadata survives a Word round trip there) ──

  private customPropsPart(create: boolean): string | null {
    const pkg = this.package;
    const existing = pkg.relTarget("/", REL.customProps);
    if (existing && pkg.hasPart(existing)) return existing;
    if (!create) return null;
    pkg.addPart("/docProps/custom.xml", customPropsXml({}), WCT.customProps);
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
    this.cache.clear();
  }

  /** Document title from the core properties ("" when unset). */
  get title(): string {
    const part = this.package.relTarget("/", REL.coreProps);
    if (!part || !this.package.hasPart(part)) return "";
    return child(this.package.getXml(part).documentElement!, "dc:title")?.textContent ?? "";
  }

  get lang(): string {
    const own = this.meta("kontor.lang");
    if (own) return own;
    const part = this.pkg ? this.package.relTarget(this.mainPart, WREL.styles) : null;
    if (part && this.package.hasPart(part)) {
      const lang = selectOne(this.package.getXml(part).documentElement!, "w:docDefaults/w:rPrDefault/w:rPr/w:lang");
      const v = lang ? attr(lang, "w:val") : null;
      if (v) return v;
    }
    return "en-US";
  }

  get seed(): number {
    return Number(this.meta("kontor.seed") ?? 1) || 1;
  }

  // ── theme ──────────────────────────────────────────────────────────────

  get themePart(): string | null {
    const part = this.package.relTarget(this.mainPart, WREL.theme);
    return part && this.package.hasPart(part) ? part : null;
  }

  /** The theme as it is in the file: Kontor's base theme with the fonts and colors of the theme part. */
  theme(): { theme: Theme; palette: ThemeColors } {
    const cached = this.cache.get("theme") as { theme: Theme; palette: ThemeColors } | undefined;
    if (cached) return cached;
    const base = getTheme(this.meta("kontor.theme") ?? "") ?? getTheme("editorial")!;
    let fonts = base.fonts;
    let palette = printPalette(base);
    const part = this.themePart;
    if (part) {
      const root = this.package.getXml(part).documentElement!;
      const scheme: Record<string, string> = {};
      for (const slot of children(selectOne(root, "a:themeElements/a:clrScheme") ?? root)) {
        const c = children(slot)[0];
        const value = c ? (c.localName === "sysClr" ? c.getAttribute("lastClr") : c.getAttribute("val")) : null;
        const hex = value ? normalizeHex(value) : null;
        if (slot.localName && hex) scheme[slot.localName] = "#" + hex;
      }
      const fontOf = (kind: string, fallback: string) => selectOne(root, `a:themeElements/a:fontScheme/a:${kind}/a:latin`)?.getAttribute("typeface") || fallback;
      fonts = { heading: fontOf("majorFont", base.fonts.heading), body: fontOf("minorFont", base.fonts.body) };
      palette = {
        bg: scheme.lt1 ?? palette.bg,
        text: scheme.dk1 ?? palette.text,
        surface: scheme.lt2 ?? palette.surface,
        muted: scheme.dk2 ?? palette.muted,
        accent1: scheme.accent1 ?? palette.accent1,
        accent2: scheme.accent2 ?? palette.accent2,
        accent3: scheme.accent3 ?? palette.accent3,
      };
    }
    const value = { theme: { ...base, dark: false, fonts, colors: palette }, palette };
    this.cache.set("theme", value);
    return value;
  }

  /** Business letter or ordinary document (stored as kontor.kind). */
  get kind(): DocKind {
    return this.meta("kontor.kind") === "letter" ? "letter" : "document";
  }

  /** Design tokens for this document (see tokens.ts). */
  tokens(): DocTokens {
    let t = this.cache.get("tokens") as DocTokens | undefined;
    if (!t) {
      const { theme, palette } = this.theme();
      t = docTokens(theme, palette, this.kind);
      this.cache.set("tokens", t);
    }
    return t;
  }

  // ── id counters ────────────────────────────────────────────────────────

  private counter(key: string, scan: () => number): number {
    const next = ((this.cache.get(key) as number | undefined) ?? scan()) + 1;
    this.cache.set(key, next);
    return next;
  }

  private storyRoots(): XmlElement[] {
    const pkg = this.package;
    const parts = [this.mainPart, ...this.headerFooterParts()];
    for (const kind of ["footnotes", "endnotes", "comments"] as const) {
      const p = this.related(kind);
      if (p) parts.push(p);
    }
    return parts.map((p) => pkg.getXml(p).documentElement!);
  }

  /** Next id for bookmarks and tracked changes (one id space, as Word numbers them). */
  nextAnnotationId(): number {
    return this.counter("id.annotation", () => {
      let max = 0;
      for (const root of this.storyRoots()) {
        for (const el of descendants(root)) {
          if (el.namespaceURI !== WNS.w || NOT_ANNOTATION.has(el.localName ?? "")) continue;
          const v = attr(el, "w:id");
          if (v !== null && /^\d+$/.test(v)) max = Math.max(max, Number(v));
        }
      }
      return max;
    });
  }

  /** Next id for a content control (w:sdtPr/w:id). */
  nextSdtId(): number {
    return this.counter("id.sdt", () => {
      let max = 0;
      for (const root of this.storyRoots()) {
        for (const el of descendants(root, "w:sdtPr")) {
          const id = child(el, "w:id");
          const v = id ? Number(attr(id, "w:val")) : NaN;
          if (Number.isFinite(v)) max = Math.max(max, v);
        }
      }
      return max;
    });
  }

  /** Next drawing object id (wp:docPr/@id must be unique in the document). */
  nextDrawingId(): number {
    return this.counter("id.drawing", () => {
      let max = 0;
      for (const root of this.storyRoots()) for (const el of descendants(root, "wp:docPr")) max = Math.max(max, Number(el.getAttribute("id") ?? 0) || 0);
      return max;
    });
  }

  /** All bookmark names in the main document. */
  bookmarkNames(): Set<string> {
    const out = new Set<string>();
    for (const el of descendants(this.root(), "w:bookmarkStart")) {
      const name = attr(el, "w:name");
      if (name) out.add(name);
    }
    return out;
  }
}

/** A footnotes/endnotes part with the two separator notes Word expects. */
function notesXml(kind: "footnote" | "endnote"): string {
  const note = (type: string, id: number, mark: string) =>
    `<w:${kind} w:type="${type}" w:id="${id}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${mark}/></w:r></w:p></w:${kind}>`;
  return xmlPart(`<w:${kind}s ${PART_NSDECL}>${note("separator", -1, "separator")}${note("continuationSeparator", 0, "continuationSeparator")}</w:${kind}s>`);
}

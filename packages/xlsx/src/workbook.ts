/**
 * Workbook handle: opens or creates the package, knows its sheets, shared strings, styles and
 * defined names. Opening parses nothing; parts are read when an operation needs them.
 */
import { KontorError, listSome, type Transactional } from "@kontor/core";
import { NS, OpcPackage, REL, textOf, type PackageSnapshot, type XmlElement } from "@kontor/opc";
import { parseRange, quoteSheet, type Rect } from "./addr.js";
import { recalc } from "./calc.js";
import { bookDesign, localeFormats, presetFormat, type BookDesign } from "./design.js";
import { dropSheetInFormula } from "./formula.js";
import { Sheet } from "./sheet.js";
import { WORKBOOK_ORDER, ensureKid, insertOrdered, kid, kids, mk } from "./sml.js";
import { SharedStrings } from "./sst.js";
import { Styles, baseStylesXml } from "./styles.js";
import { CT, XREL, buildBasePackage, customPropsXml, worksheetXml } from "./template.js";

export interface WorkbookCreateOptions {
  theme?: string | undefined;
  lang?: string | undefined;
  locale?: string | undefined;
  currency?: string | undefined;
  seed?: number | undefined;
  title?: string | undefined;
  author?: string | undefined;
  sheets?: string[] | undefined;
  createdAt?: string | undefined;
}

export type SheetState = "visible" | "hidden" | "veryHidden";

export interface SheetInfo {
  /** 1-based position in the tab order. */
  index: number;
  name: string;
  sheetId: number;
  rId: string;
  part: string;
  state: SheetState;
  el: XmlElement;
}

export interface DefinedName {
  name: string;
  /** 0-based sheet index for sheet-scoped names. */
  localSheetId?: number;
  ref: string;
  hidden: boolean;
  el: XmlElement;
}

export interface TableMeta {
  name: string;
  sheet: string;
  /** Full range including header and totals rows. */
  rect: Rect;
  part: string;
  headerRows: number;
  totalsRows: number;
  columns: string[];
}

/** Filled in by feature modules (keeps workbook.ts free of import cycles). */
export const workbookHooks: { tableIndex: (book: Workbook) => Map<string, TableMeta> } = { tableIndex: () => new Map() };

const INVALID_SHEET_CHARS = /[\[\]:*?/\\]/;

export function checkSheetName(name: string): void {
  if (!name.trim()) throw new KontorError("invalid_name", "sheet names cannot be empty");
  if (name.length > 31) throw new KontorError("invalid_name", `sheet name "${name}" is longer than 31 characters`, "Excel limits sheet names to 31 characters.");
  if (INVALID_SHEET_CHARS.test(name)) throw new KontorError("invalid_name", `sheet name "${name}" contains one of [ ] : * ? / \\`);
  if (name.startsWith("'") || name.endsWith("'")) throw new KontorError("invalid_name", `sheet name "${name}" cannot start or end with an apostrophe`);
  if (name.toLowerCase() === "history") throw new KontorError("invalid_name", `"History" is reserved by Excel`);
}

export class Workbook implements Transactional {
  private pkg: OpcPackage | null;
  private sheetCache = new Map<string, Sheet>();
  private stringsCache: SharedStrings | null = null;
  private stylesCache: Styles | null = null;
  private designCache: BookDesign | null | undefined = undefined;
  /** Set when a value or formula changed: cached results get recomputed on save. */
  valuesChanged = false;
  formulasChanged = false;
  /** Directory used to resolve relative file paths (images, data files). */
  baseDir = process.cwd();

  private constructor(pkg: OpcPackage | null) {
    this.pkg = pkg;
  }

  /** A handle without content; the first operation must be `workbook.create`. */
  static empty(): Workbook {
    return new Workbook(null);
  }

  static create(options: WorkbookCreateOptions = {}): Workbook {
    const book = new Workbook(null);
    book.init(options);
    return book;
  }

  /** Open an existing .xlsx/.xlsm. Nothing is parsed or rewritten until an operation touches it. */
  static open(data: Uint8Array): Workbook {
    const pkg = OpcPackage.open(data);
    const main = pkg.relTarget("/", REL.officeDocument);
    if (!main || !pkg.hasPart(main)) throw new KontorError("not_xlsx", "not a workbook: the package has no main document part");
    const ct = pkg.contentTypeOf(main) ?? "";
    if (!/spreadsheetml|ms-excel\.(sheet|template)/.test(ct)) throw new KontorError("not_xlsx", `not a workbook: main part has content type ${ct}`);
    return new Workbook(pkg);
  }

  init(o: WorkbookCreateOptions = {}): void {
    const design = bookDesign(o.theme ?? "swiss");
    const lang = o.lang ?? "en-US";
    const sheets = o.sheets?.length ? o.sheets : ["Sheet1"];
    const seen = new Set<string>();
    for (const s of sheets) {
      checkSheetName(s);
      if (seen.has(s.toLowerCase())) throw new KontorError("duplicate_sheet", `sheet "${s}" is listed twice`);
      seen.add(s.toLowerCase());
    }
    this.pkg = buildBasePackage(design, { sheets, lang, locale: o.locale ?? lang, currency: o.currency, seed: o.seed ?? 1, title: o.title, author: o.author, createdAt: o.createdAt });
    this.dropCaches();
    this.styles.ensureAllNamedStyles();
  }

  get isEmpty(): boolean {
    return this.pkg === null;
  }

  get package(): OpcPackage {
    if (!this.pkg) throw new KontorError("no_workbook", "the workbook is empty", 'Start the batch with { "op": "workbook.create" } or open an existing file.');
    return this.pkg;
  }

  private dropCaches(): void {
    this.sheetCache.clear();
    this.stringsCache = null;
    this.stylesCache = null;
    this.designCache = undefined;
  }

  // ── persistence ────────────────────────────────────────────────────────

  /** Bring derived data up to date (cached formula results, dimensions, counts). Called by save(). */
  finalize(): void {
    if (!this.pkg) return;
    if (this.valuesChanged) {
      recalc(this);
      const calc = kid(this.root(), "calcPr");
      if (!calc || calc.getAttribute("fullCalcOnLoad") !== "1") {
        const el = calc ?? insertOrdered(this.root(true), mk(this.package.getXml(this.workbookPart), "calcPr", { calcId: 191029 }), WORKBOOK_ORDER);
        this.root(true);
        el.setAttribute("fullCalcOnLoad", "1");
      }
      if (this.formulasChanged) this.dropCalcChain();
      this.valuesChanged = false;
      this.formulasChanged = false;
    }
    for (const info of this.sheets()) {
      const sheet = this.sheetCache.get(info.part);
      if (sheet?.isDirty) sheet.updateDimension();
    }
    const sstPart = this.stringsPart(false);
    if (sstPart && this.package.isDirty(sstPart)) {
      let uses = 0;
      for (const info of this.sheets()) for (const { el } of this.sheetAt(info).cells()) if (el.getAttribute("t") === "s") uses++;
      this.strings.updateCounts(uses);
    }
  }

  save(): Uint8Array {
    this.finalize();
    return this.package.save();
  }

  snapshot(): unknown {
    return this.pkg ? { pkg: this.pkg.snapshot(), values: this.valuesChanged, formulas: this.formulasChanged } : null;
  }

  restore(snapshot: unknown): void {
    if (snapshot === null) this.pkg = null;
    else {
      const s = snapshot as { pkg: PackageSnapshot; values: boolean; formulas: boolean };
      this.package.restore(s.pkg);
      this.valuesChanged = s.values;
      this.formulasChanged = s.formulas;
    }
    this.dropCaches();
  }

  /** calcChain.xml lists formula cells in calculation order; a stale one makes Excel repair the file. */
  private dropCalcChain(): void {
    const pkg = this.package;
    for (const rel of pkg.relsByType(this.workbookPart, XREL.calcChain)) {
      pkg.removeRel(this.workbookPart, rel.id);
      if (rel.partName) pkg.removePart(rel.partName);
    }
  }

  // ── workbook part ──────────────────────────────────────────────────────

  get workbookPart(): string {
    return this.package.relTarget("/", REL.officeDocument)!;
  }

  root(edit = false): XmlElement {
    const pkg = this.package;
    return (edit ? pkg.editXml(this.workbookPart) : pkg.getXml(this.workbookPart)).documentElement!;
  }

  get isMacroEnabled(): boolean {
    return (this.package.contentTypeOf(this.workbookPart) ?? "").includes("macroEnabled");
  }

  // ── metadata and design ────────────────────────────────────────────────

  private customPart(): string | null {
    return this.package.relTarget("/", REL.customProps);
  }

  meta(key: string): string | null {
    const part = this.customPart();
    if (!part || !this.package.hasPart(part)) return null;
    const root = this.package.getXml(part).documentElement!;
    for (let n = root.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1 && (n as XmlElement).getAttribute("name") === key) return textOf(n as XmlElement);
    }
    return null;
  }

  setMeta(key: string, value: string): void {
    const pkg = this.package;
    let part = this.customPart();
    if (!part || !pkg.hasPart(part)) {
      part = "/docProps/custom.xml";
      if (!pkg.hasPart(part)) pkg.addPart(part, customPropsXml({ [key]: value }), CT.custom);
      pkg.addRel("/", REL.customProps, part);
      return;
    }
    const doc = pkg.editXml(part);
    const root = doc.documentElement!;
    let pid = 1;
    for (let n = root.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 1) continue;
      const el = n as XmlElement;
      pid = Math.max(pid, Number(el.getAttribute("pid")) || 1);
      if (el.getAttribute("name") === key) {
        const v = el.firstChild as XmlElement | null;
        if (v) v.textContent = value;
        return;
      }
    }
    const prop = doc.createElementNS(NS.cust, "property");
    prop.setAttribute("fmtid", "{D5CDD505-2E9C-101B-9397-08002B2CF9AE}");
    prop.setAttribute("pid", String(pid + 1));
    prop.setAttribute("name", key);
    const v = doc.createElementNS(NS.vt, "vt:lpwstr");
    v.appendChild(doc.createTextNode(value));
    prop.appendChild(v);
    root.appendChild(prop);
  }

  /** Kontor design tokens when the workbook was made with a Kontor theme, else null. */
  design(): BookDesign | null {
    if (this.designCache !== undefined) return this.designCache;
    const name = this.meta("kontor.theme");
    try {
      this.designCache = name ? bookDesign(name) : null;
    } catch {
      this.designCache = null;
    }
    return this.designCache;
  }

  /** Design tokens with a neutral fallback for foreign workbooks. */
  designOrDefault(): BookDesign {
    return this.design() ?? bookDesign("swiss");
  }

  get locale(): string {
    return this.meta("kontor.locale") ?? this.meta("kontor.lang") ?? "en-US";
  }

  get currency(): string {
    return this.meta("kontor.currency") ?? localeFormats(this.locale).currencyCode;
  }

  get seed(): number {
    return Number(this.meta("kontor.seed") ?? 1) || 1;
  }

  /** Resolve a preset name ("currency", "percent1", …) or pass a raw format code through. */
  formatCode(input: string): string {
    return presetFormat(input, this.locale, this.meta("kontor.currency") ?? undefined) ?? input;
  }

  // ── strings and styles ─────────────────────────────────────────────────

  private stringsPart(create: boolean): string | null {
    const pkg = this.package;
    const existing = pkg.relTarget(this.workbookPart, XREL.sharedStrings);
    if (existing && pkg.hasPart(existing)) return existing;
    if (!create) return null;
    const part = pkg.nextPartName("/xl/sharedStrings%d.xml").replace("sharedStrings1", "sharedStrings");
    pkg.addPart(part, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="${NS.x}" count="0" uniqueCount="0"/>`, CT.sharedStrings);
    pkg.addRel(this.workbookPart, XREL.sharedStrings, part);
    return part;
  }

  get strings(): SharedStrings {
    this.stringsCache ??= new SharedStrings(this.package, (create) => this.stringsPart(create));
    return this.stringsCache;
  }

  get styles(): Styles {
    if (!this.stylesCache) {
      const pkg = this.package;
      let part = pkg.relTarget(this.workbookPart, XREL.styles);
      if (!part || !pkg.hasPart(part)) {
        part = "/xl/styles.xml";
        if (!pkg.hasPart(part)) pkg.addPart(part, baseStylesXml(this.designOrDefault()), CT.styles);
        pkg.addRel(this.workbookPart, XREL.styles, part);
      }
      this.stylesCache = new Styles(pkg, part, () => this.design());
    }
    return this.stylesCache;
  }

  // ── sheets ─────────────────────────────────────────────────────────────

  sheets(): SheetInfo[] {
    const sheetsEl = kid(this.root(), "sheets");
    if (!sheetsEl) return [];
    return kids(sheetsEl, "sheet").map((el, i) => {
      const rId = el.getAttributeNS(NS.r, "id") ?? "";
      const rel = this.package.getRel(this.workbookPart, rId);
      return {
        index: i + 1,
        name: el.getAttribute("name") ?? "",
        sheetId: Number(el.getAttribute("sheetId")),
        rId,
        part: rel?.partName ?? "",
        state: (el.getAttribute("state") as SheetState | null) ?? "visible",
        el,
      };
    });
  }

  /** Worksheets only (chartsheets and dialog sheets are listed in sheets() but have no cells). */
  private isWorksheet(info: SheetInfo): boolean {
    const ct = this.package.contentTypeOf(info.part) ?? "";
    return ct.includes("worksheet");
  }

  sheetAt(info: SheetInfo): Sheet {
    let s = this.sheetCache.get(info.part);
    if (!s) {
      s = new Sheet(this, info.part, info.name);
      this.sheetCache.set(info.part, s);
    }
    s.name = info.name;
    return s;
  }

  activeIndex(): number {
    const view = kid(kid(this.root(), "bookViews") ?? this.root(), "workbookView");
    const n = Number(view?.getAttribute("activeTab") ?? 0);
    return Number.isInteger(n) ? n : 0;
  }

  /** Resolve a sheet by name (case-insensitive) or 1-based index; default: the active sheet. */
  info(ref?: string | number): SheetInfo {
    const all = this.sheets();
    if (!all.length) throw new KontorError("no_sheet", "the workbook has no sheets");
    let hit: SheetInfo | undefined;
    if (ref === undefined) hit = all[this.activeIndex()] ?? all[0];
    else if (typeof ref === "number") hit = all[ref < 0 ? all.length + ref : ref - 1];
    else hit = all.find((s) => s.name === ref) ?? all.find((s) => s.name.toLowerCase() === ref.toLowerCase());
    if (!hit) throw new KontorError("sheet_not_found", `sheet ${JSON.stringify(ref)} not found`, `Sheets: ${listSome(all.map((s) => s.name))}`);
    return hit;
  }

  sheet(ref?: string | number): Sheet {
    const info = this.info(ref);
    if (!this.isWorksheet(info)) throw new KontorError("not_worksheet", `"${info.name}" is a chart or dialog sheet, not a worksheet`);
    return this.sheetAt(info);
  }

  /** Resolve "Sheet!A1:B2" or "A1:B2" (on `sheet` or the active sheet). Defined names and table names work too. */
  range(ref: string, sheet?: string | number): { sheet: Sheet; rect: Rect } {
    const trimmed = ref.trim();
    const named = this.lookupName(trimmed, sheet);
    if (named) return named;
    const r = parseRange(trimmed);
    return { sheet: this.sheet(r.sheet ?? sheet), rect: { r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2 } };
  }

  /** Defined name or table name that resolves to a single rectangle. */
  private lookupName(text: string, sheet?: string | number): { sheet: Sheet; rect: Rect } | null {
    if (!/^[A-Za-z_\\][\w.\\]*$/.test(text) || /^[A-Za-z]{1,3}\d+$/.test(text)) return null;
    const table = this.tableIndex().get(text.toLowerCase());
    if (table) return { sheet: this.sheet(table.sheet), rect: table.rect };
    const scope = sheet !== undefined ? this.info(sheet).index - 1 : undefined;
    const names = this.definedNames().filter((n) => n.name.toLowerCase() === text.toLowerCase());
    const pick = names.find((n) => n.localSheetId === scope) ?? names.find((n) => n.localSheetId === undefined);
    if (!pick) return null;
    try {
      const r = parseRange(pick.ref);
      if (r.sheet === undefined) return null;
      return { sheet: this.sheet(r.sheet), rect: { r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2 } };
    } catch {
      throw new KontorError("invalid_ref", `the name "${pick.name}" refers to ${pick.ref}, which is not a single range`);
    }
  }

  /** Lower-cased table name -> table metadata. */
  tableIndex(): Map<string, TableMeta> {
    return workbookHooks.tableIndex(this);
  }

  addSheet(name: string, position?: number): SheetInfo {
    checkSheetName(name);
    if (this.sheets().some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new KontorError("duplicate_sheet", `a sheet named "${name}" already exists`);
    const pkg = this.package;
    const part = pkg.nextPartName("/xl/worksheets/sheet%d.xml");
    pkg.addPart(part, worksheetXml(), CT.worksheet);
    const rId = pkg.addRel(this.workbookPart, XREL.worksheet, part);
    const root = this.root(true);
    const sheetsEl = ensureKid(root, "sheets", WORKBOOK_ORDER);
    const sheetId = Math.max(0, ...this.sheets().map((s) => s.sheetId)) + 1;
    const el = mk(root.ownerDocument!, "sheet", { name, sheetId });
    el.setAttributeNS(NS.r, "r:id", rId);
    const list = kids(sheetsEl, "sheet");
    const pos = position === undefined ? list.length : Math.max(0, Math.min(list.length, position - 1));
    if (pos < list.length) {
      this.remapLocalSheetIds((i) => (i >= pos ? i + 1 : i));
      sheetsEl.insertBefore(el, list[pos]!);
    } else sheetsEl.appendChild(el);
    return this.sheets()[pos]!;
  }

  /** Apply an index mapping to localSheetId of defined names and to the book view's tab indexes. */
  remapLocalSheetIds(map: (index: number) => number | null): void {
    const root = this.root(true);
    for (const dn of this.definedNames()) {
      if (dn.localSheetId === undefined) continue;
      const next = map(dn.localSheetId);
      if (next === null) dn.el.parentNode?.removeChild(dn.el);
      else dn.el.setAttribute("localSheetId", String(next));
    }
    const view = kid(kid(root, "bookViews") ?? root, "workbookView");
    if (view) {
      for (const a of ["activeTab", "firstSheet"]) {
        if (!view.hasAttribute(a)) continue;
        const next = map(Number(view.getAttribute(a)));
        view.setAttribute(a, String(Math.max(0, next ?? 0)));
      }
    }
    const names = kid(root, "definedNames");
    if (names && kids(names, "definedName").length === 0) root.removeChild(names);
  }

  setActive(info: SheetInfo): void {
    const root = this.root(true);
    const views = ensureKid(root, "bookViews", WORKBOOK_ORDER);
    const view = kid(views, "workbookView") ?? views.appendChild(mk(root.ownerDocument!, "workbookView")) as XmlElement;
    view.setAttribute("activeTab", String(info.index - 1));
    for (const s of this.sheets()) {
      if (!this.isWorksheet(s)) continue;
      const sheet = this.sheetAt(s);
      const sv = kid(kid(sheet.root, "sheetViews") ?? sheet.root, "sheetView");
      const selected = s.part === info.part;
      if (!sv) continue;
      if (selected === (sv.getAttribute("tabSelected") === "1")) continue;
      sheet.edit();
      if (selected) sv.setAttribute("tabSelected", "1");
      else sv.removeAttribute("tabSelected");
    }
  }

  // ── defined names ──────────────────────────────────────────────────────

  definedNames(): DefinedName[] {
    const el = kid(this.root(), "definedNames");
    if (!el) return [];
    return kids(el, "definedName").map((d) => {
      const local = d.getAttribute("localSheetId");
      const out: DefinedName = { name: d.getAttribute("name") ?? "", ref: textOf(d), hidden: d.getAttribute("hidden") === "1", el: d };
      if (local !== null) out.localSheetId = Number(local);
      return out;
    });
  }

  setDefinedName(name: string, ref: string, o: { localSheetId?: number | undefined; hidden?: boolean; comment?: string | undefined } = {}): void {
    const root = this.root(true);
    const doc = root.ownerDocument!;
    const container = ensureKid(root, "definedNames", WORKBOOK_ORDER);
    const existing = this.definedNames().find((d) => d.name.toLowerCase() === name.toLowerCase() && d.localSheetId === o.localSheetId);
    const el = existing?.el ?? mk(doc, "definedName", { name });
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(doc.createTextNode(ref));
    if (o.localSheetId !== undefined) el.setAttribute("localSheetId", String(o.localSheetId));
    if (o.hidden) el.setAttribute("hidden", "1");
    if (o.comment !== undefined) el.setAttribute("comment", o.comment);
    if (!existing) {
      // Excel keeps names sorted; it also makes the file diff-friendly.
      const after = kids(container, "definedName").find((d) => (d.getAttribute("name") ?? "").toLowerCase() > name.toLowerCase());
      container.insertBefore(el, after ?? null);
    }
  }

  removeDefinedName(name: string, localSheetId?: number): boolean {
    const hit = this.definedNames().find((d) => d.name.toLowerCase() === name.toLowerCase() && d.localSheetId === localSheetId);
    if (!hit) return false;
    const root = this.root(true);
    hit.el.parentNode!.removeChild(hit.el);
    const container = kid(root, "definedNames");
    if (container && kids(container, "definedName").length === 0) root.removeChild(container);
    return true;
  }

  /** Remove a sheet with the parts only it uses. References to it become #REF!. */
  removeSheet(info: SheetInfo): void {
    const all = this.sheets();
    if (all.filter((s) => s.state === "visible" && s.part !== info.part).length === 0) {
      throw new KontorError("last_sheet", `"${info.name}" is the last visible sheet`, "A workbook needs at least one visible sheet; add another one first.");
    }
    const pkg = this.package;
    const removeTree = (part: string, seen = new Set<string>()) => {
      if (seen.has(part)) return;
      seen.add(part);
      for (const rel of pkg.getRels(part)) {
        if (rel.external || !rel.partName || !pkg.hasPart(rel.partName)) continue;
        const shared = pkg.inboundRels(rel.partName).some((x) => x.source !== part);
        if (!shared) removeTree(rel.partName, seen);
      }
      pkg.removePart(part);
    };
    const pos = info.index - 1;
    this.remapLocalSheetIds((i) => (i === pos ? null : i > pos ? i - 1 : i));
    for (const dn of this.definedNames()) {
      const next = dropSheetInFormula(dn.ref, info.name);
      if (next !== dn.ref) dn.el.textContent = next;
    }
    info.el.parentNode!.removeChild(info.el);
    pkg.removeRel(this.workbookPart, info.rId);
    removeTree(info.part);
    this.sheetCache.delete(info.part);
    const view = kid(kid(this.root(), "bookViews") ?? this.root(), "workbookView");
    const active = Number(view?.getAttribute("activeTab") ?? 0);
    const rest = this.sheets();
    if (view && active >= rest.length) view.setAttribute("activeTab", String(rest.length - 1));
    const target = rest[Math.min(active, rest.length - 1)];
    if (target) this.setActive(target);
  }

  /** Every formula in the workbook (cells, names, validations, conditional formats, charts) through `fn`. */
  rewriteFormulas(fn: (formula: string, sheet: string | null) => string): void {
    const infos = this.sheets();
    for (const info of infos) {
      if (!this.isWorksheet(info)) continue;
      const sheet = this.sheetAt(info);
      sheet.unshare();
      for (const { el } of sheet.cells()) {
        const f = kid(el, "f");
        if (!f) continue;
        const text = textOf(f);
        if (!text) continue;
        const next = fn(text, info.name);
        if (next !== text) {
          sheet.edit();
          f.textContent = next;
          this.formulasChanged = true;
          this.valuesChanged = true;
        }
      }
      // Validation and conditional-format formulas, including the x14 extension copies.
      const root = sheet.root;
      const visit = (el: XmlElement) => {
        for (let n = el.firstChild; n; n = n.nextSibling) {
          if (n.nodeType !== 1) continue;
          const e = n as XmlElement;
          const local = e.localName;
          const isFormula = (e.namespaceURI === NS.x && (local === "formula" || local === "formula1" || local === "formula2")) || (e.namespaceURI === "http://schemas.microsoft.com/office/excel/2006/main" && local === "f");
          if (isFormula) {
            const text = textOf(e);
            const next = text ? fn(text, info.name) : text;
            if (next !== text) {
              sheet.edit();
              e.textContent = next;
            }
          } else if (local !== "sheetData") visit(e);
        }
      };
      visit(root);
    }
    for (const dn of this.definedNames()) {
      const scope = dn.localSheetId !== undefined ? (infos[dn.localSheetId]?.name ?? null) : null;
      const next = fn(dn.ref, scope);
      if (next !== dn.ref) {
        this.root(true);
        dn.el.textContent = next;
      }
    }
    const pkg = this.package;
    for (const part of pkg.partsByContentType(CT.chart)) {
      const doc = pkg.getXml(part);
      for (const f of Array.from(doc.getElementsByTagNameNS(NS.c, "f"))) {
        const text = textOf(f as XmlElement);
        const next = fn(text, null);
        if (next !== text) {
          pkg.editXml(part);
          (f as XmlElement).textContent = next;
        }
      }
    }
  }

  /** "Sheet 1" -> "'Sheet 1'" for building formulas. */
  quoted(sheetName: string): string {
    return quoteSheet(sheetName);
  }
}

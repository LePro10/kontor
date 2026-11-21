/**
 * Google Slides: session with kt: ID resolution, operations mapped to batchUpdate requests,
 * and `inspectPresentation` in the shape of `inspectDeck`.
 */
import { z } from "zod";
import { defineOp, KontorError, listSome, OpRegistry, type ExecuteOptions } from "@kontor/core";
import { getFile, setAppProperties } from "./drive.js";
import { API, type GoogleClient } from "./http.js";
import { decodeIdMap, encodeIdMap, objectIdFor } from "./ids.js";
import { applyOps, BatchSession, cut, HEX, hexToRgb, rgbToHex, round2, type ApplyResult } from "./session.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const EMU_PER_PT = 12700;

/** A Dimension in points. */
function pt(d: Json): number {
  if (!d || typeof d.magnitude !== "number") return 0;
  return d.unit === "PT" ? d.magnitude : d.magnitude / EMU_PER_PT;
}

interface ElementInfo {
  objectId: string;
  slide: string;
  /** Unscaled size in points (Slides scales elements through the transform). */
  w: number;
  h: number;
  hasText: boolean;
  isShape: boolean;
  /** Box set within the running batch (the fetched presentation does not know it yet). */
  box?: { x: number; y: number; w: number; h: number };
}

interface Mirror {
  slides: string[];
  elements: Map<string, ElementInfo>;
  idMap: Map<string, string>;
}

export class SlidesSession extends BatchSession {
  readonly presentationId: string;
  presentation: Json;
  /** kt:id → objectId (from appProperties plus everything created in this session). */
  idMap = new Map<string, string>();
  slides: string[] = [];
  elements = new Map<string, ElementInfo>();
  private appProperties: Record<string, string> = {};
  private mapDirty = false;
  /** kt IDs that did not fit into appProperties on the last save. */
  unsavedIds: string[] = [];

  private constructor(
    readonly client: GoogleClient,
    presentationId: string,
  ) {
    super();
    this.presentationId = presentationId;
  }

  static async open(client: GoogleClient, presentationId: string): Promise<SlidesSession> {
    const s = new SlidesSession(client, presentationId);
    await s.reload();
    const file = await getFile(client, presentationId, "id,appProperties");
    s.appProperties = file.appProperties ?? {};
    s.idMap = new Map(Object.entries(decodeIdMap(s.appProperties)));
    return s;
  }

  async reload(): Promise<void> {
    this.presentation = await this.client.get(`${API.slides}/presentations/${encodeURIComponent(this.presentationId)}`);
    this.slides = [];
    this.elements = new Map();
    for (const slide of this.presentation.slides ?? []) {
      this.slides.push(slide.objectId);
      for (const el of flatten(slide.pageElements ?? [])) {
        this.elements.set(el.objectId, {
          objectId: el.objectId,
          slide: slide.objectId,
          w: pt(el.size?.width),
          h: pt(el.size?.height),
          hasText: !!el.shape?.text?.textElements?.some((t: Json) => t.textRun?.content),
          isShape: !!el.shape,
        });
      }
    }
  }

  protected saveMirror(): Mirror {
    return { slides: [...this.slides], elements: new Map([...this.elements].map(([k, v]) => [k, { ...v }])), idMap: new Map(this.idMap) };
  }

  protected loadMirror(state: unknown): void {
    const m = state as Mirror;
    this.slides = m.slides;
    this.elements = m.elements;
    this.idMap = m.idMap;
  }

  /** objectId of a slide: 1-based number, kt:id or objectId. */
  slideId(ref: string | number): string {
    if (typeof ref === "number") {
      const id = this.slides[ref - 1];
      if (!id) throw new KontorError("slide_not_found", `Slide ${ref} does not exist (deck has ${this.slides.length})`);
      return id;
    }
    const id = this.idMap.get(ref) ?? ref;
    if (this.slides.includes(id)) return id;
    const derived = objectIdFor(ref);
    if (this.slides.includes(derived)) return derived;
    throw new KontorError("slide_not_found", `Slide "${ref}" not found`, `Use a 1-based number or one of: ${listSome([...this.idMap.keys()].filter((k) => this.slides.includes(this.idMap.get(k)!)))}`);
  }

  /** objectId of a page element: kt:id (mapped or derived) or a raw objectId. */
  element(ref: string): ElementInfo {
    const direct = this.idMap.get(ref) ?? ref;
    const el = this.elements.get(direct) ?? this.elements.get(objectIdFor(ref));
    if (el) return el;
    const known = [...this.idMap.keys()].filter((k) => this.elements.has(this.idMap.get(k)!));
    throw new KontorError("shape_not_found", `Element "${ref}" not found`, `Known kt IDs: ${listSome(known)}. Raw objectIds work too (see inspectPresentation).`);
  }

  /** Reserve an objectId for a new object; maps the kt ID when the objectId had to differ. */
  newObjectId(ktId: string | undefined, prefix: string): string {
    if (!ktId) return objectIdFor(`kt_${prefix}_${this.requests.length}_${Math.random().toString(36).slice(2, 8)}`);
    const objectId = objectIdFor(ktId);
    if (this.elements.has(objectId) || this.slides.includes(objectId) || this.idMap.has(ktId)) {
      throw new KontorError("duplicate_id", `ID "${ktId}" is already used`, "Pick another kt: ID.");
    }
    if (objectId !== ktId) {
      this.idMap.set(ktId, objectId);
      this.mapDirty = true;
    }
    return objectId;
  }

  /** Record mapped IDs (from matchSlideIds) so they persist on the next commit. */
  addMappings(map: Record<string, string>): void {
    for (const [k, v] of Object.entries(map)) this.idMap.set(k, v);
    this.mapDirty = true;
  }

  /** Persist the kt:id → objectId map into Drive appProperties. Returns IDs that did not fit. */
  async saveIdMap(): Promise<string[]> {
    const map = Object.fromEntries(this.idMap);
    const { properties, overflow } = encodeIdMap(map, this.appProperties);
    const file = await setAppProperties(this.client, this.presentationId, properties);
    this.appProperties = file.appProperties ?? Object.fromEntries(Object.entries(properties).filter(([, v]) => v !== null) as [string, string][]);
    this.mapDirty = false;
    this.unsavedIds = overflow;
    return overflow;
  }

  protected async send(): Promise<unknown[]> {
    const body: Json = { requests: this.requests };
    if (this.presentation?.revisionId) body.writeControl = { requiredRevisionId: this.presentation.revisionId };
    const res: Json = await this.client.post(`${API.slides}/presentations/${encodeURIComponent(this.presentationId)}:batchUpdate`, body);
    return res?.replies ?? [];
  }

  protected override async afterSend(): Promise<void> {
    if (this.mapDirty) await this.saveIdMap();
  }

  protected override discard(): void {
    this.idMap = new Map(Object.entries(decodeIdMap(this.appProperties)));
    this.mapDirty = false;
  }
}

function flatten(elements: Json[], depth = 0): Json[] {
  return elements.flatMap((e) => [{ ...e, _depth: depth }, ...(e.elementGroup ? flatten(e.elementGroup.children ?? [], depth + 1) : [])]);
}

// ── operations ──

const Box = {
  x: z.number().describe("Left edge in points"),
  y: z.number().describe("Top edge in points"),
  w: z.number().positive().describe("Width in points"),
  h: z.number().positive().describe("Height in points"),
};
const SlideRef = z.union([z.number().int().positive(), z.string().min(1)]).describe("1-based slide number, kt: ID or objectId");
const Id = z.string().min(1).describe('Element: kt: ID (e.g. "kt:title") or Google objectId');
const NewId = z.string().regex(/^kt:/).optional().describe("kt: ID for the new object");
const Color = z.string().regex(HEX).describe("#RRGGBB");
const TextStyle = {
  size: z.number().min(1).max(400).optional().describe("Font size in points"),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  color: Color.optional(),
  font: z.string().optional().describe("Font family"),
  align: z.enum(["left", "center", "right", "justify"]).optional(),
};
type TextStyleArgs = { size?: number | undefined; bold?: boolean | undefined; italic?: boolean | undefined; color?: string | undefined; font?: string | undefined; align?: "left" | "center" | "right" | "justify" | undefined };

const ALIGN = { left: "START", center: "CENTER", right: "END", justify: "JUSTIFIED" } as const;

function elementProperties(slide: string, b: { x: number; y: number; w: number; h: number }): Json {
  return {
    pageObjectId: slide,
    size: { width: { magnitude: b.w, unit: "PT" }, height: { magnitude: b.h, unit: "PT" } },
    transform: { scaleX: 1, scaleY: 1, translateX: b.x, translateY: b.y, unit: "PT" },
  };
}

function styleRequests(objectId: string, s: TextStyleArgs): Json[] {
  const out: Json[] = [];
  const style: Json = {};
  const fields: string[] = [];
  if (s.size !== undefined) (style.fontSize = { magnitude: s.size, unit: "PT" }), fields.push("fontSize");
  if (s.bold !== undefined) (style.bold = s.bold), fields.push("bold");
  if (s.italic !== undefined) (style.italic = s.italic), fields.push("italic");
  if (s.color) (style.foregroundColor = { opaqueColor: { rgbColor: hexToRgb(s.color) } }), fields.push("foregroundColor");
  if (s.font) (style.fontFamily = s.font), fields.push("fontFamily");
  if (fields.length) out.push({ updateTextStyle: { objectId, textRange: { type: "ALL" }, style, fields: fields.join(",") } });
  if (s.align) out.push({ updateParagraphStyle: { objectId, textRange: { type: "ALL" }, style: { alignment: ALIGN[s.align] }, fields: "alignment" } });
  return out;
}

function fillRequest(objectId: string, fill: string | undefined, line: { color?: string | undefined; width?: number | undefined } | undefined): Json[] {
  const props: Json = {};
  const fields: string[] = [];
  if (fill === "none") (props.shapeBackgroundFill = { propertyState: "NOT_RENDERED" }), fields.push("shapeBackgroundFill.propertyState");
  else if (fill) (props.shapeBackgroundFill = { solidFill: { color: { rgbColor: hexToRgb(fill) } } }), fields.push("shapeBackgroundFill.solidFill.color");
  if (line?.color) (props.outline = { ...props.outline, outlineFill: { solidFill: { color: { rgbColor: hexToRgb(line.color) } } } }), fields.push("outline.outlineFill.solidFill.color");
  if (line?.width !== undefined) (props.outline = { ...props.outline, weight: { magnitude: line.width, unit: "PT" } }), fields.push("outline.weight");
  return fields.length ? [{ updateShapeProperties: { objectId, shapeProperties: props, fields: fields.join(",") } }] : [];
}

const SHAPES = ["RECTANGLE", "ROUND_RECTANGLE", "ELLIPSE", "TRIANGLE", "RIGHT_ARROW", "CHEVRON", "PENTAGON", "STAR_5", "CLOUD"] as const;
const LAYOUTS = ["BLANK", "TITLE", "TITLE_AND_BODY", "TITLE_AND_TWO_COLUMNS", "TITLE_ONLY", "SECTION_HEADER", "ONE_COLUMN_TEXT", "MAIN_POINT", "BIG_NUMBER", "CAPTION_ONLY"] as const;

function addElement(doc: SlidesSession, slide: string, objectId: string, b: { x: number; y: number; w: number; h: number }, hasText: boolean, isShape: boolean): void {
  doc.elements.set(objectId, { objectId, slide, w: b.w, h: b.h, hasText, isShape, box: { x: b.x, y: b.y, w: b.w, h: b.h } });
}

export const slidesOps = new OpRegistry<SlidesSession>().register(
  defineOp({
    name: "slide.add",
    description: "Add a slide with a predefined Google layout (default BLANK) at a position (default: end).",
    schema: z.strictObject({ id: NewId, layout: z.enum(LAYOUTS).default("BLANK"), at: z.number().int().positive().optional().describe("1-based position") }),
    apply({ doc }, a) {
      const objectId = doc.newObjectId(a.id, "slide");
      const at = Math.min((a.at ?? doc.slides.length + 1) - 1, doc.slides.length);
      doc.requests.push({ createSlide: { objectId, insertionIndex: at, slideLayoutReference: { predefinedLayout: a.layout } } });
      doc.slides.splice(at, 0, objectId);
      return { objectId, index: at + 1 };
    },
  }),
  defineOp({
    name: "shape.addText",
    description: "Add a text box with text and optional styling.",
    schema: z.strictObject({ slide: SlideRef, id: NewId, ...Box, text: z.string().min(1), ...TextStyle }),
    apply({ doc }, a) {
      const slide = doc.slideId(a.slide);
      const objectId = doc.newObjectId(a.id, "text");
      doc.requests.push({ createShape: { objectId, shapeType: "TEXT_BOX", elementProperties: elementProperties(slide, a) } }, { insertText: { objectId, insertionIndex: 0, text: a.text } }, ...styleRequests(objectId, a));
      addElement(doc, slide, objectId, a, true, true);
      return { objectId };
    },
  }),
  defineOp({
    name: "shape.addShape",
    description: "Add a geometric shape, optionally filled and with text.",
    schema: z.strictObject({ slide: SlideRef, id: NewId, ...Box, geometry: z.enum(SHAPES).default("RECTANGLE"), fill: z.union([Color, z.literal("none")]).optional(), text: z.string().optional(), ...TextStyle }),
    apply({ doc }, a) {
      const slide = doc.slideId(a.slide);
      const objectId = doc.newObjectId(a.id, "shape");
      doc.requests.push({ createShape: { objectId, shapeType: a.geometry, elementProperties: elementProperties(slide, a) } }, ...fillRequest(objectId, a.fill, undefined));
      if (a.text) doc.requests.push({ insertText: { objectId, insertionIndex: 0, text: a.text } }, ...styleRequests(objectId, a));
      addElement(doc, slide, objectId, a, !!a.text, true);
      return { objectId };
    },
  }),
  defineOp({
    name: "shape.addImage",
    description: "Insert an image from a URL Google can fetch (public https or a Drive link the account can read). Google keeps the aspect ratio inside the box.",
    schema: z.strictObject({ slide: SlideRef, id: NewId, ...Box, url: z.string().url(), alt: z.string().optional().describe("Alt text") }),
    apply({ doc }, a) {
      const slide = doc.slideId(a.slide);
      const objectId = doc.newObjectId(a.id, "image");
      doc.requests.push({ createImage: { objectId, url: a.url, elementProperties: elementProperties(slide, a) } });
      if (a.alt) doc.requests.push({ updatePageElementAltText: { objectId, description: a.alt } });
      addElement(doc, slide, objectId, a, false, false);
      return { objectId };
    },
  }),
  defineOp({
    name: "shape.setText",
    description: "Replace the whole text of a shape or text box.",
    schema: z.strictObject({ id: Id, text: z.string(), ...TextStyle }),
    apply({ doc }, a) {
      const el = doc.element(a.id);
      if (!el.isShape) throw new KontorError("not_text", `"${a.id}" is not a shape and holds no text`);
      if (el.hasText) doc.requests.push({ deleteText: { objectId: el.objectId, textRange: { type: "ALL" } } });
      if (a.text) doc.requests.push({ insertText: { objectId: el.objectId, insertionIndex: 0, text: a.text } }, ...styleRequests(el.objectId, a));
      el.hasText = !!a.text;
    },
  }),
  defineOp({
    name: "text.replace",
    description: "Replace every occurrence of a text in the presentation (optionally only on some slides).",
    schema: z.strictObject({ find: z.string().min(1), replace: z.string(), matchCase: z.boolean().default(true), slides: z.array(SlideRef).optional() }),
    apply({ doc }, a) {
      const req: Json = { containsText: { text: a.find, matchCase: a.matchCase }, replaceText: a.replace };
      if (a.slides) req.pageObjectIds = a.slides.map((s) => doc.slideId(s));
      doc.requests.push({ replaceAllText: req });
    },
  }),
  defineOp({
    name: "shape.update",
    description: "Move/resize an element (absolute box in points) and change fill or outline of a shape. Only the given properties change.",
    schema: z.strictObject({
      id: Id,
      x: z.number().optional(),
      y: z.number().optional(),
      w: z.number().positive().optional(),
      h: z.number().positive().optional(),
      fill: z.union([Color, z.literal("none")]).optional(),
      line: z.strictObject({ color: Color.optional(), width: z.number().min(0).max(100).optional() }).optional(),
    }),
    apply({ doc }, a) {
      const el = doc.element(a.id);
      if (a.x !== undefined || a.y !== undefined || a.w !== undefined || a.h !== undefined) {
        const current = currentBox(doc, el.objectId);
        const b = { x: a.x ?? current.x, y: a.y ?? current.y, w: a.w ?? current.w, h: a.h ?? current.h };
        if (!el.w || !el.h) throw new KontorError("no_size", `"${a.id}" has no size to scale`);
        doc.requests.push({ updatePageElementTransform: { objectId: el.objectId, applyMode: "ABSOLUTE", transform: { scaleX: round6(b.w / el.w), scaleY: round6(b.h / el.h), shearX: 0, shearY: 0, translateX: b.x, translateY: b.y, unit: "PT" } } });
        el.box = b;
      }
      if (a.fill || a.line) {
        if (!el.isShape) throw new KontorError("not_shape", `"${a.id}" is not a shape; fill and line only apply to shapes`);
        doc.requests.push(...fillRequest(el.objectId, a.fill, a.line));
      }
    },
  }),
  defineOp({
    name: "shape.remove",
    description: "Delete an element or a slide.",
    schema: z.strictObject({ id: Id }),
    apply({ doc }, a) {
      const objectId = doc.idMap.get(a.id) ?? (doc.elements.has(a.id) || doc.slides.includes(a.id) ? a.id : objectIdFor(a.id));
      if (doc.slides.includes(objectId)) doc.slides = doc.slides.filter((s) => s !== objectId);
      else doc.element(a.id);
      doc.requests.push({ deleteObject: { objectId } });
      doc.elements.delete(objectId);
    },
  }),
);

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function currentBox(doc: SlidesSession, objectId: string): { x: number; y: number; w: number; h: number } {
  const el = doc.elements.get(objectId)!;
  if (el.box) return el.box;
  const raw = findElement(doc.presentation, objectId);
  if (!raw) return { x: 0, y: 0, w: el.w, h: el.h };
  return boxOf(raw);
}

function findElement(presentation: Json, objectId: string): Json | undefined {
  for (const slide of presentation?.slides ?? []) for (const el of flatten(slide.pageElements ?? [])) if (el.objectId === objectId) return el;
  return undefined;
}

function boxOf(el: Json): { x: number; y: number; w: number; h: number } {
  const t = el.transform ?? {};
  const toPt = (v: number | undefined) => (t.unit === "PT" ? (v ?? 0) : (v ?? 0) / EMU_PER_PT);
  const sx = t.scaleX ?? 1;
  const sy = t.scaleY ?? 1;
  return { x: round2(toPt(t.translateX)), y: round2(toPt(t.translateY)), w: round2(pt(el.size?.width) * Math.hypot(sx, t.shearY ?? 0)), h: round2(pt(el.size?.height) * Math.hypot(sy, t.shearX ?? 0)) };
}

/** Run operations and commit them in one batchUpdate. */
export function applySlides(session: SlidesSession, ops: readonly unknown[], options?: ExecuteOptions): Promise<ApplyResult> {
  return applyOps(session, ops, slidesOps, options);
}

// ── inspect ──

function textOf(shape: Json): { text: string; runs: Json[]; bullets: number } {
  const els: Json[] = shape?.text?.textElements ?? [];
  const runs = els.filter((e) => e.textRun).map((e) => e.textRun);
  return { text: runs.map((r) => r.content ?? "").join("").replace(/\n$/, ""), runs, bullets: els.filter((e) => e.paragraphMarker?.bullet).length };
}

function typeOf(el: Json): string {
  if (el.shape) return el.shape.shapeType === "TEXT_BOX" ? "text" : "shape";
  if (el.image) return "image";
  if (el.line) return "line";
  if (el.table) return "table";
  if (el.sheetsChart) return "chart";
  if (el.elementGroup) return "group";
  return "other";
}

export interface InspectPresentationOptions {
  slides?: number[];
  maxText?: number;
}

/** Same compact structure as `inspectDeck` (boxes in points, `id` = kt: ID where known). */
export function inspectPresentation(session: SlidesSession, options: InspectPresentationOptions = {}): Record<string, unknown> {
  const p = session.presentation ?? {};
  const maxText = options.maxText ?? 400;
  const reverse = new Map([...session.idMap].map(([k, v]) => [v, k]));
  const ktOf = (objectId: string) => reverse.get(objectId) ?? (objectId.startsWith("kt:") ? objectId : undefined);
  const layouts = new Map<string, string>((p.layouts ?? []).map((l: Json) => [l.objectId, l.layoutProperties?.displayName ?? l.layoutProperties?.name]));
  const slides: Json[] = p.slides ?? [];
  return {
    slideSize: { w: round2(pt(p.pageSize?.width)), h: round2(pt(p.pageSize?.height)) },
    theme: { name: null, fonts: null, colors: null },
    mode: "google",
    title: p.title,
    slideCount: slides.length,
    slides: slides
      .map((slide, i) => ({ slide, index: i + 1 }))
      .filter(({ index }) => !options.slides || options.slides.includes(index))
      .map(({ slide, index }) => {
        const out: Record<string, unknown> = { index, objectId: slide.objectId };
        const key = ktOf(slide.objectId);
        if (key) out.key = key;
        const layout = layouts.get(slide.slideProperties?.layoutObjectId);
        if (layout) out.layout = layout;
        const bg = slide.pageProperties?.pageBackgroundFill;
        if (bg?.solidFill?.color?.rgbColor) out.background = rgbToHex(bg.solidFill.color.rgbColor);
        else if (bg?.stretchedPictureFill) out.background = "image";
        const notesPage = slide.slideProperties?.notesPage;
        const notesShape = notesPage?.pageElements?.find((e: Json) => e.objectId === notesPage.notesProperties?.speakerNotesObjectId);
        const notes = notesShape ? textOf(notesShape.shape).text.trim() : "";
        if (notes) out.notes = cut(notes, maxText);
        out.shapes = flatten(slide.pageElements ?? []).map((el) => shapeJson(el, ktOf(el.objectId), maxText));
        return out;
      }),
  };
}

function shapeJson(el: Json, kt: string | undefined, maxText: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (kt) out.id = kt;
  else if (el.title) out.name = el.title;
  out.shapeId = el.objectId;
  out.type = typeOf(el);
  if (el._depth > 0) out.inGroup = true;
  if (el.shape?.placeholder?.type) out.placeholder = el.shape.placeholder.type.toLowerCase();
  if (el.size) out.box = boxOf(el);
  const t = el.transform;
  if (t && (t.shearX || t.shearY)) out.rotation = round2((Math.atan2(t.shearY ?? 0, t.scaleX ?? 1) * 180) / Math.PI);
  if (el.shape && !["TEXT_BOX", "RECTANGLE"].includes(el.shape.shapeType)) out.geometry = String(el.shape.shapeType).toLowerCase();
  if (el.shape) {
    const { text, runs, bullets } = textOf(el.shape);
    if (text.trim()) {
      out.text = cut(text, maxText);
      const first = runs.find((r) => r.content?.trim())?.style ?? {};
      const color = first.foregroundColor?.opaqueColor?.rgbColor;
      out.font = { family: first.fontFamily, size: first.fontSize ? pt(first.fontSize) : undefined, ...(first.bold ? { bold: true } : {}), ...(color ? { color: rgbToHex(color) } : {}) };
      if (bullets) out.bullets = bullets;
    }
    const fill = el.shape.shapeProperties?.shapeBackgroundFill;
    if (fill?.solidFill?.color?.rgbColor) out.fill = rgbToHex(fill.solidFill.color.rgbColor) + (fill.solidFill.alpha !== undefined && fill.solidFill.alpha < 1 ? `@${round2(fill.solidFill.alpha)}` : "");
  }
  if (el.image) out.image = { url: el.image.sourceUrl ?? "(embedded)" };
  if (el.description) out.alt = el.description;
  if (el.table) {
    out.rows = (el.table.tableRows ?? []).map((r: Json) => (r.tableCells ?? []).map((c: Json) => textOf(c).text.trim()));
  }
  return out;
}

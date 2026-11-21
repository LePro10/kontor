/** The operation catalogue for decks. Every op: zod schema in, small JSON result out. */
import { KontorError, OpRegistry, bestOn, defineOp, execute as coreExecute, type ExecuteOptions, type ExecuteResult, type ImageCredit } from "@kontor/core";
import { child, children, descendants, fragmentOne, h, insertInOrder, remove, replaceChoice, setAttrs, type XmlElement } from "@kontor/opc";
import { z } from "zod";
import { ANIM_PRESETS, ENTRANCE_EXIT_EFFECTS, EMPHASIS_EFFECTS, PATH_EFFECTS, addEffect, applyPreset, removeEffects, syncParagraphBuild } from "./anim.js";
import { Builder, deckRecipe } from "./archetypes/builder.js";
import { ARCHETYPE_NAMES, ImageCreditSchema, applyArchetype, slideRecords } from "./archetypes/index.js";
import { addChart, ChartSchema } from "./chart.js";
import { resolveThemeOption, type Deck, type ShapeRef, type Slide } from "./deck.js";
import { MorphStorySchema } from "./morph/schema.js";
import { morphStoryOps } from "./morph/story.js";
import { MorphAccordionSchema, morphAccordionOps } from "./morph/accordion.js";
import { MorphGallerySchema, morphGalleryOps } from "./morph/gallery.js";
import { MorphTimelineSchema, morphTimelineOps } from "./morph/timeline.js";
import { MorphCarouselSchema, morphCarouselOps } from "./morph/carousel.js";
import { ORDER } from "./order.js";
import { Align, Color, Fill, Line, Shadow, SlideRefSchema, Text, VAlign, box, target, textDefaults } from "./schema.js";
import {
  GEOMETRIES, addLineShape, addPicture, addTextShape, boxOut, effectiveXfrm, groupShapes, pruneRels, readXfrm, referencedRelIds,
  renameShape, reorder, requireBox, resolveBox, setBodyOptions, setFill, setLine, setPictureFrame, setRadius, setShadow, ungroupShape, writeXfrm,
} from "./shapes.js";
import { addIcon } from "./icon.js";
import { STORYLINES, storylineOutline } from "./storylines.js";
import { duplicateSlide, moveSlide, readNotes, removeSlide, setBackground, setNotes } from "./slides.js";
import { addTable, setCell } from "./table.js";
import { clrMapAttrs, clrSchemeXml, fontSchemeXml } from "./template.js";
import { replaceText, toSpec } from "./text.js";
import { TRANSITION_TYPES, setTransition } from "./transition.js";
import { layoutName, viewShapes } from "./view.js";

const op = <S extends z.ZodType>(def: Parameters<typeof defineOp<Deck, S>>[0]) => defineOp<Deck, S>(def);

const ThemeOption = z
  .union([
    z.string(),
    z.strictObject({
      base: z.string().optional(),
      colors: z.strictObject({ bg: Color, surface: Color, text: Color, muted: Color, accent1: Color, accent2: Color, accent3: Color }).partial().optional(),
      fonts: z.strictObject({ heading: z.string(), body: z.string() }).partial().optional(),
      imageTreatment: z.enum(["natural", "mono", "duotone", "muted"]).optional().describe("Picture language of the deck: every picture gets the same treatment"),
      target: z.enum(["portable", "microsoft", "google"]).optional().describe("Where the deck will be opened; decides which fonts are safe (lint font-target)"),
    }),
  ])
  .describe('Theme name (editorial, swiss, midnight, terra, stage, pop, noir, atelier, campus, gazette, blueprint; editorial-paper as a deliberate cream variant), "auto" (picked from topic, tone, purpose) or { base, colors: { accent1: "#0055FF", … }, fonts: { heading, body } }');

const slideArg = SlideRefSchema.default(-1).describe("Slide index (1-based, -1 = last) or key. Default: the last slide.");
const bodyOptions = {
  valign: VAlign.optional(),
  inset: z.union([z.number().min(0), z.tuple([z.number(), z.number(), z.number(), z.number()])]).optional().describe("Inner padding in points, or [left, top, right, bottom]"),
  autofit: z.enum(["none", "shrink", "grow"]).optional(),
  wrap: z.boolean().optional(),
};
const newShape = {
  slide: slideArg,
  id: z.string().min(1).optional().describe('Stable id for later edits ("hero" becomes "kt:hero"). Auto-generated when omitted.'),
  morphKey: z.string().min(1).optional().describe('Marks the shape as a Morph participant (name "!!kt:<id>"; without "id" the key becomes the id). Morph matches shapes with the same name on consecutive slides, so give partner shapes the same id on each slide (ids only need to be unique per slide). With an "id", the key only switches Morph on.'),
  rotation: z.number().optional().describe("Clockwise rotation in degrees"),
  alt: z.string().optional().describe("Alternative text"),
  toBack: z.boolean().optional().describe("Insert behind all other shapes"),
};

function shapeResult(slide: Slide, shape: ShapeRef & { id?: string | null }): { slide: number; id: string | null; shapeId: number } {
  return { slide: slide.index, id: shape.id ?? null, shapeId: shape.shapeId };
}

const TransitionFields = {
  type: z.enum(TRANSITION_TYPES),
  duration: z.number().positive().max(60000).optional().describe("Milliseconds"),
  direction: z.enum(["left", "right", "up", "down"]).optional().describe("Direction of movement for push/wipe"),
  morphBy: z.enum(["object", "word", "char"]).optional(),
  throughBlack: z.boolean().optional(),
  advanceAfter: z.number().min(0).optional().describe("Auto-advance after this many milliseconds"),
  advanceOnClick: z.boolean().optional(),
};

export const pptxOps = new OpRegistry<Deck>().register(
  // ── deck ────────────────────────────────────────────────────────────────
  op({
    name: "deck.create",
    description: "Create a new, empty 16:9 deck (960 x 540 pt) with a theme. Must be the first operation on an empty deck.",
    schema: z.strictObject({
      theme: ThemeOption.optional(),
      topic: z.string().max(300).optional().describe('What the deck is about, in a few words. With theme "auto" Kontor picks the theme that fits (default: the title)'),
      tone: z.enum(["bold", "calm", "formal", "playful", "cinematic"]).optional().describe('Only with theme "auto"'),
      purpose: z.enum(["talk", "handout", "pitch", "lesson", "report"]).optional().describe('Only with theme "auto"'),
      dark: z.boolean().optional().describe('Only with theme "auto": ask for a dark (true) or light (false) theme'),
      title: z.string().optional(),
      author: z.string().optional(),
      lang: z.string().optional().describe("Language tag for spell-checking, e.g. en-US, de-DE"),
      seed: z.number().int().optional().describe("Seed of the deck recipe (how title, chapters and accent fields look); same seed, same deck"),
      mode: z.enum(["present", "read"]).optional().describe('"present" (default): shown by a speaker - large type, few words, motion. "read": sent around and read alone - smaller type, more text, footer with page number, chapter tracker, no entrance animation.'),
      imageEffects: z.enum(["drawingml", "baked"]).optional().describe('How picture treatments (mono, duotone, muted) are stored: "drawingml" (default) as editable effects, "baked" computed into the pixels for apps that ignore the effects (Google Slides import).'),
    }),
    apply(ctx, a) {
      if (!ctx.doc.isEmpty) throw new KontorError("deck_exists", "deck.create only works on an empty deck", "To restyle an existing deck use deck.setTheme.");
      ctx.doc.init(a);
      const t = ctx.doc.theme().tokens;
      return { theme: t.name, mode: ctx.doc.mode, slideSize: ctx.doc.slideSize(), fonts: t.fonts };
    },
  }),
  op({
    name: "deck.setTheme",
    description: "Switch colors and fonts of the deck by rewriting the theme part. Shapes that use theme roles follow automatically; explicit font sizes stay as they are.",
    schema: z.strictObject({ theme: ThemeOption }),
    apply(ctx, a) {
      const deck = ctx.doc;
      // "auto" decides from the title of the deck, like deck.create does without a topic.
      const theme = resolveThemeOption(a.theme, { topic: deck.title });
      const current = deck.theme();
      const pkg = deck.package;
      const themeRoot = pkg.editXml(current.themePart).documentElement!;
      const elements = child(themeRoot, "a:themeElements");
      if (!elements) throw new KontorError("unsupported", "the theme part has no a:themeElements");
      const doc = themeRoot.ownerDocument!;
      // Only color and font scheme are replaced; format scheme and extensions stay untouched.
      replaceChoice(elements, ["a:clrScheme"], fragmentOne(doc, clrSchemeXml(theme)), ["a:clrScheme", "a:fontScheme", "a:fmtScheme", "a:extLst"]);
      replaceChoice(elements, ["a:fontScheme"], fragmentOne(doc, fontSchemeXml(theme)), ["a:clrScheme", "a:fontScheme", "a:fmtScheme", "a:extLst"]);
      for (const master of deck.masterParts()) {
        const map = child(pkg.editXml(master).documentElement!, "p:clrMap");
        if (map) setAttrs(map, clrMapAttrs(theme.dark));
      }
      deck.setMeta("kontor.theme", theme.name);
      deck.invalidateTheme();
      if (deck.slides().length > 0) ctx.warn("existing slides keep their font sizes and spacing; only colors and font families follow the new theme");
      return { theme: theme.name };
    },
  }),

  // ── slides ──────────────────────────────────────────────────────────────
  op({
    name: "slide.add",
    description: `Add a slide. "layout" picks an archetype that builds well-set shapes from "content" (${ARCHETYPE_NAMES.join(", ")}), or "blank" for free placement.`,
    schema: z.strictObject({
      layout: z.string().default("blank"),
      content: z.record(z.string(), z.unknown()).optional().describe("Content for the archetype; see the archetype's schema"),
      key: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).optional().describe('Stable slide key, e.g. "intro". Shape ids become kt:<key>.<role>. Auto: s1, s2, …'),
      position: z.number().int().min(1).optional().describe("1-based position; default: append"),
      seed: z.number().int().optional().describe("Overrides the layout variation for this slide"),
      variant: z.number().int().min(0).optional().describe("Force a specific variant. Default: the variant whose look has not been seen in the deck for the longest time."),
      replace: SlideRefSchema.optional().describe("Slide to replace: the new slide takes its position and key (for filling the slides of deck.outline)"),
      notes: z.string().optional(),
      background: z.union([Fill, z.strictObject({ image: z.string(), focus: z.strictObject({ x: z.number(), y: z.number() }).optional() })]).optional(),
      transition: z.strictObject(TransitionFields).optional(),
      animate: z.boolean().default(false).describe('Add the archetype\'s motion recipe (fade with a short decelerating move, staggered, few clicks) and, unless "transition" is given, the standard fade transition. No effect in a "read" deck.'),
    }),
    apply(ctx, a) {
      const addOpts: Parameters<Deck["addSlide"]>[0] = {};
      if (a.key !== undefined) addOpts.key = a.key;
      if (a.position !== undefined) addOpts.position = a.position;
      if (a.replace !== undefined) {
        const old = ctx.doc.slide(a.replace);
        addOpts.position = a.position ?? old.index;
        if (a.key === undefined && old.key) addOpts.key = old.key;
        removeSlide(ctx.doc, old);
      }
      const slide = ctx.doc.addSlide(addOpts);
      if (a.background !== undefined) setBackground(slide, a.background);
      const built = applyArchetype(slide, a.layout, a.content ?? {}, { seed: a.seed, variant: a.variant, animate: a.animate, warn: ctx.warn });
      const notes = withCredits(slide, a.notes ?? "");
      if (notes) setNotes(slide, notes);
      const motion = ctx.doc.theme().tokens.motion;
      if (a.transition) setTransition(slide, { ...a.transition, duration: a.transition.duration ?? defaultDuration(a.transition.type, motion) });
      else if (a.animate && ctx.doc.mode === "present") setTransition(slide, { type: "fade", duration: motion.duration.transition });
      const fresh = ctx.doc.slides().find((s) => s.part === slide.part)!;
      return { slide: fresh.index, key: fresh.key, layout: a.layout, variant: built.variant, ids: built.ids };
    },
  }),
  op({
    name: "slide.remove",
    description: "Delete a slide and everything only it uses (notes, charts, unshared images).",
    schema: z.strictObject({ slide: SlideRefSchema }),
    apply(ctx, a) {
      removeSlide(ctx.doc, ctx.doc.slide(a.slide));
      return { slides: ctx.doc.slides().length };
    },
  }),
  op({
    name: "slide.move",
    description: "Move a slide to a new 1-based position.",
    schema: z.strictObject({ slide: SlideRefSchema, to: z.number().int() }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      moveSlide(ctx.doc, slide, a.to);
      return { slide: ctx.doc.slides().find((s) => s.part === slide.part)!.index };
    },
  }),
  op({
    name: "slide.duplicate",
    description: 'Copy a slide (inserted right after the original by default). With "morph": true both slides are prepared as a Morph pair and the copy gets a Morph transition - then move or resize shapes on the copy.',
    schema: z.strictObject({
      slide: SlideRefSchema,
      position: z.number().int().min(1).optional(),
      key: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).optional(),
      morph: z.boolean().default(false),
      morphDuration: z.number().positive().optional(),
    }),
    apply(ctx, a) {
      const copy = duplicateSlide(ctx.doc, ctx.doc.slide(a.slide), { position: a.position, key: a.key, morph: a.morph });
      if (a.morph) {
        removeEffects(copy, null); // entrance animations would fight the morph
        setTransition(copy, { type: "morph", duration: a.morphDuration ?? ctx.doc.theme().tokens.motion.duration.morph });
      }
      return { slide: copy.index, key: copy.key, ids: copy.shapes().map((s) => s.id).filter((x): x is string => !!x) };
    },
  }),
  op({
    name: "slide.setBackground",
    description: 'Set the slide background: a fill, { image } (cropped to cover, never stretched) or "inherit" to fall back to the master.',
    schema: z.strictObject({
      slide: slideArg,
      background: z.union([z.literal("inherit"), Fill, z.strictObject({ image: z.string(), focus: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional() })]),
    }),
    apply(ctx, a) {
      setBackground(ctx.doc.slide(a.slide), a.background);
    },
  }),
  op({
    name: "slide.setNotes",
    description: "Set the speaker notes of a slide (plain text; newline = paragraph).",
    schema: z.strictObject({ slide: slideArg, text: z.string() }),
    apply(ctx, a) {
      setNotes(ctx.doc.slide(a.slide), a.text);
    },
  }),
  op({
    name: "slide.setTransition",
    description: 'Set the transition that plays when this slide appears: fade, push, wipe, cut, morph or none. Morph matches shapes with equal names on the previous slide (see "morphKey" / slide.duplicate morph).',
    schema: z.strictObject({ slide: slideArg, ...TransitionFields }),
    apply(ctx, a) {
      const { slide, ...spec } = a;
      const s = ctx.doc.slide(slide);
      setTransition(s, { ...spec, duration: spec.duration ?? defaultDuration(spec.type, ctx.doc.theme().tokens.motion) });
      if (spec.type === "morph") {
        if (s.index === 1) ctx.warn("Morph on the first slide has no previous slide to morph from");
        else {
          const prev = new Set(ctx.doc.slide(s.index - 1).shapes().filter((x) => x.morph).map((x) => x.name));
          const pairs = s.shapes().filter((x) => x.morph && prev.has(x.name)).length;
          if (pairs === 0) ctx.warn('no forced Morph pairs: no shape on this slide shares a "!!" name with the previous slide; PowerPoint will fall back to its own matching');
          return { pairs };
        }
      }
      return undefined;
    },
  }),

  // ── shapes ──────────────────────────────────────────────────────────────
  op({
    name: "shape.addText",
    description: "Add a text box. Position in points (x, y, w, h) or on the grid (col, span). Text is set in a type-scale style (default body).",
    schema: z.strictObject({
      ...newShape, ...box, text: Text, ...textDefaults, ...bodyOptions, fill: Fill.optional(), line: Line.optional(), shadow: Shadow.optional(),
      placeholder: z.enum(["title", "body"]).optional().describe('Make the text the slide\'s title (or body) placeholder: it then shows in the outline and is the slide title for screen readers. Every slide should have one "title".'),
    }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const { slide: _s, x, y, w, h: hh, col, span, placeholder, ...rest } = a;
      const ph = placeholder === "title" ? { type: "title" } : placeholder === "body" ? { type: "body", idx: 1 } : undefined;
      return shapeResult(slide, addTextShape(slide, { ...rest, style: rest.style ?? (placeholder === "title" ? "title" : undefined), placeholder: ph, box: requireBox(ctx.doc, { x, y, w, h: hh, col, span }, "shape.addText") }));
    },
  }),
  op({
    name: "shape.addShape",
    description: `Add a preset shape (${GEOMETRIES.slice(0, 8).join(", ")}, …) with optional text, or a straight line with geometry "line" and from/to points.`,
    schema: z.strictObject({
      ...newShape,
      ...box,
      geometry: z.enum(GEOMETRIES).default("rect"),
      radius: z.number().min(0).optional().describe("Corner radius in points (roundRect)"),
      from: z.strictObject({ x: z.number(), y: z.number() }).optional().describe("Line start (geometry line)"),
      to: z.strictObject({ x: z.number(), y: z.number() }).optional().describe("Line end (geometry line)"),
      text: Text.optional(),
      ...textDefaults,
      ...bodyOptions,
      fill: Fill.optional(),
      line: Line.optional(),
      shadow: Shadow.optional(),
    }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const { slide: _s, x, y, w, h: hh, col, span, from, to, geometry, text, ...rest } = a;
      if (geometry === "line") {
        let p1 = from;
        let p2 = to;
        if (!p1 || !p2) {
          const b = resolveBox(ctx.doc, { x, y, w, h: hh, col, span });
          if (b.x === undefined || b.y === undefined) throw new KontorError("invalid_box", 'a line needs "from" and "to" points (or x, y with w and/or h)');
          p1 = { x: b.x, y: b.y };
          p2 = { x: b.x + (b.w ?? 0), y: b.y + (b.h ?? 0) };
        }
        const line = rest.line === "none" ? undefined : rest.line;
        return shapeResult(slide, addLineShape(slide, { id: rest.id, morphKey: rest.morphKey, alt: rest.alt, toBack: rest.toBack, from: p1, to: p2, line }));
      }
      const b = requireBox(ctx.doc, { x, y, w, h: hh, col, span }, "shape.addShape");
      const geom = geometry === "rect" && rest.radius ? "roundRect" : geometry;
      // Text on a filled shape takes whichever of the theme's text/background colors reads better on that fill.
      const color = rest.color ?? (text ? inkOn(ctx.doc, rest.fill) : undefined);
      return shapeResult(slide, addTextShape(slide, { ...rest, color, geometry: geom, text: text ?? "", box: b }));
    },
  }),
  op({
    name: "shape.addImage",
    description:
      'Add a picture from a file path, a data: URI or a result of image.search ({ provider, id }). fit "cover" fills the box and crops the overflow, "contain" shrinks the frame; the image is never distorted. Pictures take the deck\'s treatment so they look like one series; the credit of a provider picture goes into alt text, notes and deck.addCredits.',
    schema: z.strictObject({
      ...newShape,
      ...box,
      src: z
        .union([z.string().min(1), z.strictObject({ provider: z.string().min(1), id: z.string().min(1) })])
        .describe("File path or data:image/…;base64,… URI (PNG, JPEG, GIF), or { provider, id } from image.search"),
      treatment: z.enum(["natural", "mono", "duotone", "muted"]).optional().describe("Default: the treatment of the deck (theme). Use natural for screenshots and documents."),
      credit: ImageCreditSchema.optional().describe("Origin and licence of the picture (filled in automatically for provider pictures)"),
      fit: z.enum(["cover", "contain"]).default("cover"),
      focus: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional().describe("Focal point kept when cropping (0..1)"),
      radius: z.number().min(0).optional(),
      geometry: z.enum(["rect", "roundRect", "ellipse"]).optional(),
      opacity: z.number().min(0).max(1).optional(),
      zoom: z.number().min(1).max(20).optional().describe("1 = cover; 2 = twice as close around focus. Embeds enough pixels for the close-up; use it for the zoomed state of a Morph pair"),
      line: Line.optional(),
      shadow: Shadow.optional(),
    }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const { slide: _s, x, y, w, h: hh, col, span, src, ...rest } = a;
      if (typeof src !== "string") throw unresolved(`picture ${src.provider}:${src.id}`);
      const pic = addPicture(slide, { ...rest, src, treatment: rest.treatment ?? deckRecipe(ctx.doc).treatment, box: requireBox(ctx.doc, { x, y, w, h: hh, col, span }, "shape.addImage") });
      if (rest.credit) setNotes(slide, withCredits(slide, readNotes(slide)));
      return { ...shapeResult(slide, pic), box: boxOut(pic.box) };
    },
  }),
  op({
    name: "shape.setText",
    description: "Replace the text of a shape. Formatting is inherited from the existing text; only the properties you pass are changed. Position and size stay untouched.",
    schema: z.strictObject({ ...target, text: Text, ...textDefaults }),
    apply(ctx, a) {
      const { id, slide: slideRef, shapeId, text, ...defaults } = a;
      const { slide, shape } = ctx.doc.resolveShape({ id, slide: slideRef, shapeId });
      if (shape.kind !== "sp") throw new KontorError("no_text", `${shape.id ?? shape.name} is a ${shape.kind} and cannot hold text`, shape.kind === "graphicFrame" ? "For tables use table.setCell." : undefined);
      const root = slide.edit();
      const doc = root.ownerDocument!;
      let body = child(shape.el, "p:txBody");
      if (!body) body = insertInOrder(shape.el, h(doc, "p:txBody", null, h(doc, "a:bodyPr"), h(doc, "a:lstStyle"), h(doc, "a:p")), ORDER.sp);
      const before = children(body, "a:p").length;
      const relsBefore = referencedRelIds(body);
      replaceText(body, toSpec(text, defaults, ctx.doc.theme().tokens, "inherit"), { deck: ctx.doc, slide });
      pruneRels(slide, relsBefore);
      const after = children(body, "a:p").length;
      const note = syncParagraphBuild(slide, shape, before, after);
      if (note) ctx.warn(note);
      return { slide: slide.index, id: shape.id, paragraphs: after };
    },
  }),
  op({
    name: "shape.update",
    description:
      'Change position, size, rotation, fill, outline, shadow, text frame options, z-order, id or Morph key of one shape. Only the given properties change. Pictures also take zoom/focus (the picture moves inside its frame; Morph animates it) and opacity; a picture whose frame changes its aspect is re-cropped, never stretched. "park" moves a shape just outside the slide edge so Morph flies it in or out.',
    schema: z.strictObject({
      ...target,
      ...box,
      dx: z.number().optional().describe("Move horizontally by this many points"),
      dy: z.number().optional().describe("Move vertically by this many points"),
      rotation: z.number().optional(),
      fill: Fill.optional(),
      line: Line.optional(),
      shadow: Shadow.optional(),
      radius: z.number().min(0).optional(),
      ...bodyOptions,
      order: z.enum(["front", "back", "forward", "backward"]).optional(),
      newId: z.string().min(1).optional(),
      morphKey: z.union([z.string().min(1), z.literal(false)]).optional().describe("Set a Morph key (renames the shape) or false to remove the Morph marker"),
      alt: z.string().optional(),
      zoom: z.number().min(1).max(20).optional().describe("Pictures: 1 = the frame is filled (cover), 2 = twice as close. Morph animates the change: a camera move inside the frame"),
      focus: z.object({ x: z.number().min(0).max(1).optional(), y: z.number().min(0).max(1).optional() }).optional().describe("Pictures: point of the image (0..1) that stays in the centre when cropping or zooming"),
      opacity: z.number().min(0).max(1).optional().describe("Pictures: 1 = opaque, 0 = invisible (Morph fades it)"),
      park: z.enum(["left", "right", "top", "bottom"]).optional().describe("Move the shape just outside this slide edge (keeps its size and the other coordinate), so Morph flies it in or out instead of fading it. Applied after x/y/w/h"),
    }),
    apply(ctx, a) {
      const { slide, shape } = ctx.doc.resolveShape(a);
      slide.edit();
      const before = readXfrm(shape);
      const hasBoxChange = [a.x, a.y, a.w, a.h, a.col, a.span, a.dx, a.dy, a.rotation].some((v) => v !== undefined);
      if (hasBoxChange) {
        const patch = resolveBox(ctx.doc, a);
        if (a.dx !== undefined || a.dy !== undefined) {
          const cur = readXfrm(shape) ?? effectiveXfrm(slide, shape);
          if (!cur) throw new KontorError("no_geometry", `cannot move ${shape.id ?? shape.name} relatively: it has no geometry`);
          if (!readXfrm(shape)) Object.assign(patch, { x: cur.x, y: cur.y, w: cur.w, h: cur.h, ...patch });
          patch.x = (patch.x ?? cur.x) + (a.dx ?? 0);
          patch.y = (patch.y ?? cur.y) + (a.dy ?? 0);
        }
        writeXfrm(shape, { ...patch, rotation: a.rotation });
      }
      if (a.park) {
        const cur = readXfrm(shape) ?? effectiveXfrm(slide, shape);
        if (!cur) throw new KontorError("no_geometry", `cannot park ${shape.id ?? shape.name}: it has no geometry`);
        const size = ctx.doc.slideSize();
        const gap = 24;
        const to = { left: { x: -cur.w - gap }, right: { x: size.w + gap }, top: { y: -cur.h - gap }, bottom: { y: size.h + gap } }[a.park];
        writeXfrm(shape, { x: cur.x, y: cur.y, w: cur.w, h: cur.h, ...to });
      }
      const after = readXfrm(shape);
      const aspectChanged = !!before && !!after && Math.abs(before.w / Math.max(before.h, 1e-6) - after.w / Math.max(after.h, 1e-6)) > 0.01 * (before.w / Math.max(before.h, 1e-6));
      const isPicture = shape.kind === "pic";
      if (a.zoom !== undefined || a.focus !== undefined || a.opacity !== undefined || (isPicture && aspectChanged)) {
        setPictureFrame(slide, shape, { zoom: a.zoom, focus: a.focus, opacity: a.opacity, recrop: isPicture && aspectChanged });
      }
      if (a.fill !== undefined) setFill(shape, a.fill);
      if (a.line !== undefined) setLine(shape, a.line);
      if (a.shadow !== undefined) setShadow(shape, a.shadow);
      if (a.radius !== undefined) setRadius(shape, a.radius);
      if (a.valign !== undefined || a.inset !== undefined || a.autofit !== undefined || a.wrap !== undefined) setBodyOptions(shape, a);
      if (a.alt !== undefined) shape.nv.setAttribute("descr", a.alt);
      if (a.order) reorder(slide, shape, a.order);
      let id = shape.id;
      if (a.newId !== undefined || a.morphKey !== undefined) {
        id = renameShape(slide, shape, {
          id: a.newId ?? (typeof a.morphKey === "string" ? a.morphKey : undefined),
          morph: a.morphKey === undefined ? undefined : a.morphKey !== false,
        });
      }
      const box2 = readXfrm(shape);
      return { slide: slide.index, id, shapeId: shape.shapeId, ...(box2 ? { box: boxOut(box2) } : {}) };
    },
  }),
  op({
    name: "shape.remove",
    description: "Delete a shape together with its animations and any image or link relationship only it used.",
    schema: z.strictObject({ ...target }),
    apply(ctx, a) {
      const { slide, shape } = ctx.doc.resolveShape(a);
      slide.edit();
      const ids = new Set<number>([shape.shapeId]);
      if (shape.kind === "grpSp") for (const s of slide.shapes()) if (shape.el !== s.el && isInside(s.el, shape.el)) ids.add(s.shapeId);
      const rels = referencedRelIds(shape.el);
      remove(shape.el);
      const removedEffects = removeEffects(slide, ids);
      pruneRels(slide, rels);
      return { slide: slide.index, removedAnimations: removedEffects };
    },
  }),
  op({
    name: "shape.group",
    description: "Group two or more top-level shapes of one slide. Their positions do not change.",
    schema: z.strictObject({ slide: slideArg, ids: z.array(z.string().min(1)).min(2), id: newShape.id, morphKey: newShape.morphKey }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const shapes = a.ids.map((id) => ctx.doc.resolveShape({ id, slide: slide.index }).shape);
      const animated = removeEffects(slide, new Set(shapes.map((s) => s.shapeId)));
      if (animated) ctx.warn(`removed ${animated} animation(s) of the grouped shapes; animate the group instead`);
      return shapeResult(slide, groupShapes(slide, shapes, { id: a.id, morphKey: a.morphKey }));
    },
  }),
  op({
    name: "shape.ungroup",
    description: "Dissolve a group; its members become top-level shapes at the same visual position.",
    schema: z.strictObject({ ...target }),
    apply(ctx, a) {
      const { slide, shape } = ctx.doc.resolveShape(a);
      removeEffects(slide, new Set([shape.shapeId]));
      const members = ungroupShape(slide, shape);
      return { slide: slide.index, ids: members.map((m) => m.id ?? `#${m.shapeId}`) };
    },
  }),
  op({
    name: "shape.align",
    description: "Align shapes of one slide to a common edge or centre - relative to their own bounding box, the slide, or the theme margins.",
    schema: z.strictObject({
      slide: slideArg,
      ids: z.array(z.string().min(1)).min(1),
      edge: z.enum(["left", "center", "right", "top", "middle", "bottom"]),
      relativeTo: z.enum(["selection", "slide", "margins"]).default("selection"),
    }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const items = boxesOf(ctx.doc, slide, a.ids);
      const size = ctx.doc.slideSize();
      const g = ctx.doc.theme().tokens.grid;
      const frame =
        a.relativeTo === "slide"
          ? { x: 0, y: 0, r: size.w, b: size.h }
          : a.relativeTo === "margins"
            ? { x: g.marginX, y: g.marginTop, r: size.w - g.marginX, b: size.h - g.marginBottom }
            : { x: Math.min(...items.map((i) => i.box.x)), y: Math.min(...items.map((i) => i.box.y)), r: Math.max(...items.map((i) => i.box.x + i.box.w)), b: Math.max(...items.map((i) => i.box.y + i.box.h)) };
      slide.edit();
      for (const { shape, box: b } of items) {
        switch (a.edge) {
          case "left": writeXfrm(shape, { x: frame.x }); break;
          case "center": writeXfrm(shape, { x: (frame.x + frame.r) / 2 - b.w / 2 }); break;
          case "right": writeXfrm(shape, { x: frame.r - b.w }); break;
          case "top": writeXfrm(shape, { y: frame.y }); break;
          case "middle": writeXfrm(shape, { y: (frame.y + frame.b) / 2 - b.h / 2 }); break;
          case "bottom": writeXfrm(shape, { y: frame.b - b.h }); break;
        }
      }
      return { slide: slide.index, aligned: items.length };
    },
  }),
  op({
    name: "shape.distribute",
    description: "Space shapes evenly along an axis. The outermost shapes stay put unless a fixed gap is given.",
    schema: z.strictObject({ slide: slideArg, ids: z.array(z.string().min(1)).min(3), axis: z.enum(["horizontal", "vertical"]), gap: z.number().min(0).optional().describe("Fixed gap in points") }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const horizontal = a.axis === "horizontal";
      const items = boxesOf(ctx.doc, slide, a.ids).sort((p, q) => (horizontal ? p.box.x - q.box.x : p.box.y - q.box.y));
      const sizeOf = (i: (typeof items)[number]) => (horizontal ? i.box.w : i.box.h);
      const start = horizontal ? items[0]!.box.x : items[0]!.box.y;
      const lastItem = items[items.length - 1]!;
      const end = horizontal ? lastItem.box.x + lastItem.box.w : lastItem.box.y + lastItem.box.h;
      const gap = a.gap ?? (end - start - items.reduce((s, i) => s + sizeOf(i), 0)) / (items.length - 1);
      slide.edit();
      let cursor = start;
      for (const item of items) {
        writeXfrm(item.shape, horizontal ? { x: cursor } : { y: cursor });
        cursor += sizeOf(item) + gap;
      }
      return { slide: slide.index, gap: Math.round(gap * 100) / 100 };
    },
  }),

  // ── tables ──────────────────────────────────────────────────────────────
  op({
    name: "table.add",
    description: "Add a native table. rows is an array of rows, each an array of cell texts; the first row is the header unless header is false.",
    schema: z.strictObject({
      slide: slideArg,
      id: newShape.id,
      ...box,
      rows: z.array(z.array(Text)).min(1),
      header: z.boolean().optional(),
      colWidths: z.array(z.number().positive()).optional().describe("Relative column widths"),
      align: z.array(z.enum(["left", "center", "right"])).optional().describe("Alignment per column"),
      size: z.number().min(6).max(60).optional().describe("Body font size in points"),
      striped: z.boolean().optional(),
    }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const { slide: _s, x, y, w, h: hh, col, span, ...rest } = a;
      return shapeResult(slide, addTable(slide, { ...rest, box: requireBox(ctx.doc, { x, y, w, h: hh, col, span }, "table.add") }));
    },
  }),
  op({
    name: "table.setCell",
    description: "Change text, text formatting or fill of one table cell (row and col are 1-based).",
    schema: z.strictObject({ ...target, row: z.number().int().min(1), col: z.number().int().min(1), text: Text.optional(), fill: Fill.optional(), ...textDefaults, align: Align.optional() }),
    apply(ctx, a) {
      const { id, slide: slideRef, shapeId, row, col, ...patch } = a;
      const { slide, shape } = ctx.doc.resolveShape({ id, slide: slideRef, shapeId });
      setCell(slide, shape, row, col, patch);
    },
  }),

  // ── charts ──────────────────────────────────────────────────────────────
  op({
    name: "chart.add",
    description: "Add a native, editable chart (column, bar, line, pie, donut) with its data embedded as an Excel workbook.",
    schema: z.strictObject({ slide: slideArg, id: newShape.id, ...box, ...ChartSchema }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const { slide: _s, x, y, w, h: hh, col, span, ...rest } = a;
      return shapeResult(slide, addChart(slide, { ...rest, box: requireBox(ctx.doc, { x, y, w, h: hh, col, span }, "chart.add") }));
    },
  }),

  // ── animation ───────────────────────────────────────────────────────────
  op({
    name: "anim.add",
    description: `Animate a shape with a single effect. Prefer anim.preset: it applies a tested recipe with stagger and easing. Entrance/exit effects: ${ENTRANCE_EXIT_EFFECTS.join(", ")}; emphasis effects: ${EMPHASIS_EFFECTS.join(", ")}; "path" moves the shape onto its position from an offset (dx, dy). Effects play in the order they are added.`,
    schema: z.strictObject({
      ...target,
      effect: z.enum([...ENTRANCE_EXIT_EFFECTS, ...EMPHASIS_EFFECTS, ...PATH_EFFECTS]),
      class: z.enum(["entrance", "exit", "emphasis", "path"]).optional().describe("Default: emphasis for pulse/grow/spin, path for path, otherwise entrance"),
      trigger: z.enum(["onClick", "withPrevious", "afterPrevious"]).default("onClick").describe("Use onClick only where the speaker needs a pause; everything else starts by itself"),
      dx: z.number().min(-1).max(1).optional().describe("path: horizontal start offset as a fraction of the slide width (0.03 = from the right)"),
      dy: z.number().min(-1).max(1).optional().describe("path: vertical start offset as a fraction of the slide height (0.035 = from below)"),
      accel: z.number().min(0).max(100000).optional().describe("Share of the duration spent accelerating, in 1/1000 %"),
      decel: z.number().min(0).max(100000).optional().describe("Share of the duration spent decelerating, in 1/1000 % (100000 = ease out; default for path)"),
      duration: z.number().positive().max(60000).optional().describe("Milliseconds"),
      delay: z.number().min(0).max(600000).optional().describe("Milliseconds"),
      direction: z.enum(["left", "right", "top", "bottom"]).optional().describe("fly/wipe: side the object enters from (exit: leaves to)"),
      amount: z.number().optional().describe("grow: scale factor (1.5 = 150 %); spin: degrees"),
      byParagraph: z.boolean().optional().describe("Reveal the text paragraph by paragraph"),
      paragraphTrigger: z.enum(["onClick", "withPrevious", "afterPrevious"]).optional().describe("Trigger for paragraphs after the first (default onClick)"),
    }),
    apply(ctx, a) {
      const { slide, shape } = ctx.doc.resolveShape(a);
      const emphasis = (EMPHASIS_EFFECTS as readonly string[]).includes(a.effect);
      const path = a.effect === "path";
      const count = addEffect(slide, shape, { ...a, class: path ? "path" : (a.class ?? (emphasis ? "emphasis" : "entrance")), ...(path ? { decel: a.decel ?? 100000, dy: a.dx === undefined && a.dy === undefined ? 0.035 : a.dy } : {}) });
      return { slide: slide.index, id: shape.id, effects: count };
    },
  }),
  op({
    name: "anim.clear",
    description: "Remove animations: of one shape (id) or of the whole slide.",
    schema: z.strictObject({ slide: SlideRefSchema.optional(), id: target.id, shapeId: target.shapeId }),
    apply(ctx, a) {
      if (a.id !== undefined || a.shapeId !== undefined) {
        const { slide, shape } = ctx.doc.resolveShape(a);
        return { slide: slide.index, removed: removeEffects(slide, new Set([shape.shapeId])) };
      }
      if (a.slide === undefined) throw new KontorError("invalid_target", 'anim.clear needs "slide" (whole slide) or a shape "id"');
      const slide = ctx.doc.slide(a.slide);
      return { slide: slide.index, removed: removeEffects(slide, null) };
    },
  }),
);


// ── recipes, story and pictures ────────────────────────────────────────────

export const EVIDENCE = ["chart", "image", "table", "quote", "text", "diagram"] as const;
const KeySchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);

pptxOps.register(
  op({
    name: "anim.preset",
    description:
      'Apply a motion recipe to shapes of one slide (values from the theme: fade 500 ms, move 600 ms, decelerating, stagger 100 ms). "targets" are shape ids in reading order; an entry may be a list of ids that belong together. ' +
      "enter: first target rises in, the rest fades after it. stagger: targets one after another, 100 ms apart, no click. diagram-steps: each target is [node, connector, ...labels], one click per step, at most 4. " +
      "focus: [next], [previous] - next fades in on click, previous fades out. reveal: target on click (a speaker's pause). compare: [left side], [right side] - right side on click. " +
      "data-build: chart or line is wiped in, then [annotations] on click. morph-zoom: captions wait for a Morph transition to settle.",
    schema: z.strictObject({
      slide: slideArg,
      preset: z.enum(ANIM_PRESETS),
      targets: z.array(z.union([z.string().min(1), z.array(z.string().min(1)).min(1)])).min(1),
      direction: z.enum(["left", "right", "top", "bottom"]).optional().describe("data-build: side the chart is wiped in from (left for lines and bars, bottom for columns)"),
      replace: z.boolean().default(false).describe("Remove the slide's existing animations first"),
    }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      if (a.replace) removeEffects(slide, null);
      const find = (id: string) => ctx.doc.resolveShape({ id, slide: slide.index }).shape;
      const targets = a.targets.map((t) => (typeof t === "string" ? find(t) : t.map(find)));
      const read = ctx.doc.mode === "read";
      if (read) ctx.warn('this is a "read" deck: entrance animations are out of place in a document that is read alone');
      const effects = applyPreset(slide, a.preset, targets, ctx.doc.theme().tokens.motion, { direction: a.direction, noClicks: read });
      return { slide: slide.index, preset: a.preset, effects };
    },
  }),
  op({
    name: "deck.setSections",
    description:
      'Divide the deck into chapters. Each chapter starts at the slide "from" (key or index). In a "read" deck every content slide of a chapter then shows the chapter name as a tracker above its title - the same on every slide of the chapter. With "addSlides" a chapter divider is inserted before each chapter that does not start with one.',
    schema: z.strictObject({
      sections: z.array(z.strictObject({ title: z.string().min(1).describe("Short chapter name"), from: SlideRefSchema })).max(12),
      addSlides: z.boolean().default(false),
    }),
    apply(ctx, a) {
      const deck = ctx.doc;
      const sections: { title: string; from: string }[] = [];
      for (const sec of a.sections) {
        // A key may name a slide that does not exist yet (chapters planned before the slides are built).
        let key = typeof sec.from === "string" ? sec.from : (deck.slide(sec.from).key ?? "");
        const existing = deck.slides().find((x) => x.key === key);
        if (a.addSlides && existing && slideRecords(deck)[key]?.layout !== "section") {
          const divider = deck.addSlide({ position: existing.index });
          applyArchetype(divider, "section", { title: sec.title }, { animate: false, warn: ctx.warn });
          key = divider.key ?? key;
        }
        sections.push({ title: sec.title, from: key });
      }
      deck.setMetaJson("kontor.sections", sections);
      return { sections: sections.length, trackers: syncTrackers(deck, ctx.warn) };
    },
  }),
  op({
    name: "deck.outline",
    description:
      'Start a deck from its argument (ghost deck): "message" is the answer the deck gives, each section and slide a claim in one sentence. Creates the title slide, in a "read" deck a summary of the section claims, chapter dividers (above 8 slides) and one slide per claim with the claim as title and a dashed placeholder for the expected evidence. Fill each slide with slide.add { replace: <key>, layout, content }; the lint reports every placeholder left (ghost-unresolved). Read the titles in order with inspect --titles: they must tell the story on their own.',
    schema: z.strictObject({
      message: z.string().min(1).describe("The one answer of the deck, as a sentence"),
      title: z.string().min(1).optional().describe("Title of the deck; default: the message"),
      meta: z.string().optional().describe("Sender and date for the title slide"),
      sections: z
        .array(
          z.strictObject({
            claim: z.string().min(1).describe("What this chapter establishes, as a sentence"),
            title: z.string().min(1).optional().describe("Short chapter name for divider and tracker; default: the claim"),
            slides: z.array(z.strictObject({ claim: z.string().min(1).describe("Title of the slide: the point as a sentence"), evidence: z.enum(EVIDENCE).default("text"), key: KeySchema.optional() })).min(1),
          }),
        )
        .min(1),
    }),
    apply(ctx, a) {
      const deck = ctx.doc;
      const opts = { animate: false, warn: ctx.warn };
      const keys: string[] = [];
      const add = (layout: string, content: Record<string, unknown>, key?: string): Slide => {
        const slide = deck.addSlide(key ? { key } : {});
        applyArchetype(slide, layout, content, opts);
        keys.push(slide.key ?? "");
        return slide;
      };
      add("title", { title: a.title ?? a.message, ...(a.title ? { subtitle: a.message } : {}), ...(a.meta ? { meta: a.meta } : {}) });
      if (deck.mode === "read" && a.sections.length >= 2) add("summary", { title: a.message, points: a.sections.slice(0, 5).map((x) => x.claim) });
      const total = a.sections.reduce((n, x) => n + x.slides.length, 0);
      const dividers = total > 8 && a.sections.length > 1;
      const sections: { title: string; from: string }[] = [];
      for (const sec of a.sections) {
        let first: string | undefined;
        if (dividers) first = add("section", { title: sec.title ?? sec.claim }).key ?? undefined;
        for (const item of sec.slides) {
          const slide = deck.addSlide(item.key ? { key: item.key } : {});
          const b = new Builder(slide, 0, ctx.warn);
          b.useLayout(item.evidence === "chart" ? "Chart" : "Title Only");
          const top = b.header({ title: item.claim });
          const at = item.evidence === "text" || item.evidence === "quote" ? b.col(1, 8) : { x: b.mx, w: b.contentW };
          b.shape("todo", { x: at.x, y: top, w: at.w, h: b.bottomY - top }, { fill: "none", line: { color: "muted", width: 1, dash: "dash" }, text: `Evidence: ${item.evidence}`, textOptions: { style: "small", color: "muted", align: "center", valign: "middle" } });
          keys.push(slide.key ?? "");
          first ??= slide.key ?? undefined;
        }
        if (first) sections.push({ title: sec.title ?? sec.claim, from: first });
      }
      if (a.sections.length > 1) deck.setMetaJson("kontor.sections", sections);
      syncTrackers(deck, ctx.warn);
      return { slides: keys.length, keys, todo: total };
    },
  }),
  op({
    name: "deck.morphStory",
    description:
      'Build a whole Morph sequence from a story: 2 to 6 recurring items (picture or coloured shape) and a list of scenes (cover, lineup, spotlight, bars, cards, statement, closing). One slide per state; a colour band and the items keep their names, so Morph moves them between line-up, hero spot and bars. Colours and fonts come from the deck theme, so the same story works in every theme; look = bold | minimal | cinematic. Appends the slides to the deck.',
    schema: MorphStorySchema,
    apply(ctx, a) {
      const before = ctx.doc.slides().length;
      const expanded = morphStoryOps(a, ctx.doc.theme().tokens, ctx.doc.slideSize());
      for (const { op: name, ...args } of expanded) {
        const def = pptxOps.get(name);
        const parsed = def?.schema.safeParse(args);
        if (!def || !parsed?.success) throw new KontorError("morph_story_internal", `deck.morphStory produced an invalid ${name}: ${parsed?.error?.issues[0]?.message ?? "unknown op"}`);
        def.apply(ctx, parsed.data);
      }
      const slides = ctx.doc.slides().slice(before);
      return { slides: slides.length, keys: slides.map((s) => s.key), ops: expanded.length };
    },
  }),
  op({
    name: "deck.morphAccordion",
    description:
      "Build a Morph accordion: 3 to 5 bars under one title, one slide per bar. On each slide one bar is open (accent colour, heading, text, picture in full height), the others are closed strips; Morph opens and closes them. Colours and fonts come from the theme. Use it for a handful of parallel points (stations, options, product lines) that each deserve a moment.",
    schema: MorphAccordionSchema,
    apply(ctx, a) {
      const before = ctx.doc.slides().length;
      const expanded = morphAccordionOps(a, ctx.doc.theme().tokens, ctx.doc.slideSize());
      for (const { op: name, ...args } of expanded) {
        const def = pptxOps.get(name);
        const parsed = def?.schema.safeParse(args);
        if (!def || !parsed?.success) throw new KontorError("morph_accordion_internal", `deck.morphAccordion produced an invalid ${name}: ${parsed?.error?.issues[0]?.message ?? "unknown op"}`);
        def.apply(ctx, parsed.data);
      }
      const slides = ctx.doc.slides().slice(before);
      return { slides: slides.length, keys: slides.map((s) => s.key), ops: expanded.length };
    },
  }),
  op({
    name: "deck.morphTimeline",
    description:
      "Build a Morph timeline: one track with a dot per station (3 to 8). The first and the last slide show the whole track with all stations; in between one slide per station, on which the track moves to the top, the station takes a wide slot and its marker grows into a large figure above the heading and text. Morph moves the dots and markers. Colours and fonts come from the theme. Use it for a sequence in time or in steps: write each heading as a claim, keep markers short (year, step, figure).",
    schema: MorphTimelineSchema,
    apply(ctx, a) {
      const before = ctx.doc.slides().length;
      const expanded = morphTimelineOps(a, ctx.doc.theme().tokens, ctx.doc.slideSize());
      for (const { op: name, ...args } of expanded) {
        const def = pptxOps.get(name);
        const parsed = def?.schema.safeParse(args);
        if (!def || !parsed?.success) throw new KontorError("morph_timeline_internal", `deck.morphTimeline produced an invalid ${name}: ${parsed?.error?.issues[0]?.message ?? "unknown op"}`);
        def.apply(ctx, parsed.data);
      }
      const slides = ctx.doc.slides().slice(before);
      return { slides: slides.length, keys: slides.map((s) => s.key), ops: expanded.length };
    },
  }),
  op({
    name: "deck.morphCarousel",
    description:
      "Build a Morph carousel: a row of 3 to 8 cards (picture or coloured field) under one title. One slide per card; the active card stands large, its neighbours smaller beside it, the next one waits off the slide. Morph moves every card one slot on from slide to slide. Label and text of the active card stand under the row.",
    schema: MorphCarouselSchema,
    apply(ctx, a) {
      const before = ctx.doc.slides().length;
      const expanded = morphCarouselOps(a, ctx.doc.theme().tokens, ctx.doc.slideSize());
      for (const { op: name, ...args } of expanded) {
        const def = pptxOps.get(name);
        const parsed = def?.schema.safeParse(args);
        if (!def || !parsed?.success) throw new KontorError("morph_carousel_internal", `deck.morphCarousel produced an invalid ${name}: ${parsed?.error?.issues[0]?.message ?? "unknown op"}`);
        def.apply(ctx, parsed.data);
      }
      const slides = ctx.doc.slides().slice(before);
      return { slides: slides.length, keys: slides.map((s) => s.key), ops: expanded.length };
    },
  }),
  op({
    name: "deck.storyline",
    description:
      'Start a deck from a storyline template (pitch, decision, status-report, lesson, research-findings, product-launch, project-review, story). Each template asks one question per chapter and per slide (see describe storylines); answer every question with one full sentence, in the order of the template. Kontor then builds the ghost deck exactly like deck.outline, with the evidence type of each slide taken from the template. Optional slides may be null.',
    schema: z.strictObject({
      storyline: z.enum(STORYLINES.map((x) => x.name) as [string, ...string[]]),
      message: z.string().min(1).describe("The one answer of the deck, as a sentence (answers the messageQuestion of the template)"),
      title: z.string().min(1).optional().describe("Title of the deck; default: the message"),
      meta: z.string().optional().describe("Sender and date for the title slide"),
      sections: z
        .array(
          z.strictObject({
            claim: z.string().min(1).describe("Answer to the question of the chapter, as a sentence"),
            title: z.string().min(1).optional().describe("Short chapter name for divider and tracker"),
            slides: z.array(z.string().nullable()).describe("One sentence per slide of the chapter, in template order; null leaves an optional slide out"),
          }),
        )
        .min(1),
    }),
    apply(ctx, a) {
      const sections = a.sections.map((x) => ({ claim: x.claim, ...(x.title ? { title: x.title } : {}), slides: x.slides.map((c) => c ?? undefined) }));
      const outline = storylineOutline(a.storyline, { message: a.message, ...(a.title ? { title: a.title } : {}), ...(a.meta ? { meta: a.meta } : {}), sections });
      const def = pptxOps.get("deck.outline");
      const parsed = def?.schema.safeParse(outline);
      if (!def || !parsed?.success) throw new KontorError("storyline_internal", `deck.storyline produced an invalid outline: ${parsed?.error?.issues[0]?.message ?? "deck.outline is missing"}`);
      return def.apply(ctx, parsed.data);
    },
  }),
  op({
    name: "deck.morphGallery",
    description:
      "Build a Morph camera move through 3 to 6 pictures: the first slide shows all pictures as a grid under the title, then one slide per picture on which Morph grows it to the full slide (optionally closer, with zoom and focus) while its caption becomes the title on a dark field; the last slide returns to the grid. The other pictures wait beside the slide and come in from the side. Every picture needs alt text and a one-sentence caption.",
    schema: MorphGallerySchema,
    apply(ctx, a) {
      const before = ctx.doc.slides().length;
      const expanded = morphGalleryOps(a, ctx.doc.theme().tokens, ctx.doc.slideSize());
      for (const { op: name, ...args } of expanded) {
        const def = pptxOps.get(name);
        const parsed = def?.schema.safeParse(args);
        if (!def || !parsed?.success) throw new KontorError("morph_gallery_internal", `deck.morphGallery produced an invalid ${name}: ${parsed?.error?.issues[0]?.message ?? "unknown op"}`);
        def.apply(ctx, parsed.data);
      }
      const slides = ctx.doc.slides().slice(before);
      return { slides: slides.length, keys: slides.map((s) => s.key), ops: expanded.length };
    },
  }),
  op({
    name: "deck.addCredits",
    description: "Add (or rebuild) a slide that lists the credits of all provider pictures in the deck: creator, licence, source. Call it last. Slides with such pictures also carry the credit in their notes.",
    schema: z.strictObject({ title: z.string().min(1).optional().describe('Default: "Picture credits" ("Bildnachweis" in German decks)'), key: KeySchema.default("credits") }),
    apply(ctx, a) {
      const deck = ctx.doc;
      const old = deck.slides().find((x) => x.key === a.key);
      if (old) removeSlide(deck, old);
      const credits = deck.credits();
      // One line per picture: the slides it stands on, then the credit.
      const bySlide = new Map<string, { slides: number[]; sourceUrl?: string | undefined }>();
      for (const slide of deck.slides()) {
        const used = slideCredits(slide);
        if (used.length === 0) continue;
        const notes = withCredits(slide, readNotes(slide));
        if (notes !== readNotes(slide)) setNotes(slide, notes);
        for (const c of used) {
          const entry = bySlide.get(c.text) ?? { slides: [], sourceUrl: c.sourceUrl };
          entry.slides.push(slide.index);
          bySlide.set(c.text, entry);
        }
      }
      const german = deck.lang.toLowerCase().startsWith("de");
      const word = (n: number) => (german ? (n > 1 ? "Folien" : "Folie") : n > 1 ? "Slides" : "Slide");
      const lines = [...bySlide].map(([text, e]) => `${word(e.slides.length)} ${e.slides.join(", ")}: ${text}`);
      if (lines.length === 0) {
        ctx.warn(Object.keys(credits).length ? "no slide uses a picture with a credit any more; no credits slide was added" : "the deck has no pictures with a credit; no credits slide was added");
        return { credits: 0 };
      }
      const slide = deck.addSlide({ key: a.key });
      const b = new Builder(slide, 0, ctx.warn);
      b.backMatter = true;
      b.useLayout("Title Only");
      const top = b.header({ title: a.title ?? (german ? "Bildnachweis" : "Picture credits") });
      const unique = [...new Set(lines)];
      const half = unique.length > 8 ? Math.ceil(unique.length / 2) : unique.length;
      const paras = (part: string[]) => part.map((text, i) => ({ text, spaceBefore: i ? 4 : 0 }));
      const left = half < unique.length ? b.col(1, 6) : b.col(1, 10);
      // Small, not note size, so a credit is readable where the deck is shown; note size only when the list would run off the slide.
      const fit = b.fitBody(() => paras(unique.slice(0, half)), ["small", "note"], left.w, b.bottomY - top, { color: "muted" });
      b.text("credits", { ...left, y: top }, fit.text, { style: fit.style, color: "muted" });
      if (half < unique.length) b.text("credits2", { ...b.col(7, 6), y: top }, paras(unique.slice(half)), { style: fit.style, color: "muted" });
      b.furniture();
      // Back matter: marked so that rotation and lint do not treat it as a content slide.
      if (slide.key) deck.setMetaJson("kontor.slides", { ...(deck.metaJson<Record<string, unknown>>("kontor.slides") ?? {}), [slide.key]: { layout: "credits", variant: 0 } });
      return { credits: unique.length, slide: slide.index, key: slide.key };
    },
  }),
  op({
    name: "image.search",
    description:
      'Search real pictures with free licences (Openverse and Wikimedia Commons without a key; Unsplash and Pexels when keys are configured). Returns candidates with preview URL, size, licence and a score; pick one and pass { provider, id } to shape.addImage or to the "image" field of a slide. ' +
      'Search for a concrete subject, place and perspective ("container terminal from above at dusk"), never for an abstract idea ("logistics", "teamwork", "innovation") - that returns stock-photo clichés. Runs only where pictures can be loaded (CLI, MCP, executeAsync).',
    schema: z.strictObject({
      query: z.string().min(2),
      orientation: z.enum(["landscape", "portrait", "square"]).optional(),
      minWidth: z.number().int().positive().optional().describe("Minimum width in pixels (default 1600)"),
      count: z.number().int().min(1).max(20).optional().describe("Number of candidates (default 8)"),
      allowShareAlike: z.boolean().optional().describe("Also return CC BY-SA pictures; the licence then extends to the edited picture"),
      results: z.array(z.unknown()).optional().describe("Internal: filled in by the async layer"),
    }),
    apply(_ctx, a) {
      if (!a.results) throw unresolved("image.search");
      return { candidates: a.results };
    },
  }),
  op({
    name: "shape.addIcon",
    description:
      'Add an icon as a native, recolorable shape in a theme color. Give "name" and "set" (lucide or tabler; loaded by CLI, MCP and executeAsync) or the "svg" source of a single-color line icon. Icons stand for the entries of a row of equal things or as signposts; one family per deck, 24 to 40 pt, not in front of every bullet.',
    schema: z.strictObject({
      ...newShape,
      ...box,
      name: z.string().min(1).optional().describe('Icon name in the set, e.g. "truck"'),
      set: z.enum(["lucide", "tabler"]).default("lucide"),
      svg: z.string().min(1).optional().describe("SVG source instead of name and set"),
      color: Color.optional().describe("Default: text"),
      strokeWidth: z.number().positive().max(8).optional().describe("Stroke in points at 24 pt size (default 2 scaled to the size)"),
    }),
    apply(ctx, a) {
      const slide = ctx.doc.slide(a.slide);
      const { slide: _s, x, y, w, h: hh, col, span, name, set, svg, toBack: _b, ...rest } = a;
      if (!svg) throw name ? unresolved(`icon ${set}:${name}`) : new KontorError("invalid_args", 'shape.addIcon needs "name" (with "set") or "svg"');
      const b = resolveBox(ctx.doc, { x, y, w, h: hh, col, span });
      if (b.x === undefined || b.y === undefined) throw new KontorError("invalid_box", "shape.addIcon needs x and y (and optionally w, default 32)");
      const size = b.w ?? b.h ?? 32;
      return shapeResult(slide, addIcon(slide, { ...rest, alt: rest.alt ?? name, svg, box: { x: b.x, y: b.y, w: size, h: b.h ?? size } }));
    },
  }),
);

function unresolved(what: string): KontorError {
  return new KontorError("needs_async", `${what} needs the network layer`, "Run the batch through executeAsync() of @kontor/pptx with image providers (the CLI and the MCP server do this). The synchronous execute() never loads anything.");
}

function defaultDuration(type: string, motion: { duration: { transition: number; morph: number } }): number | undefined {
  return type === "fade" ? motion.duration.transition : type === "morph" ? motion.duration.morph : undefined;
}

const CHANGE_WORDS: Record<string, { en: string; de: string }> = {
  cropped: { en: "cropped", de: "zugeschnitten" },
  greyscale: { en: "greyscale", de: "schwarzweiß" },
  duotone: { en: "duotone", de: "Duoton" },
  "toned down": { en: "toned down", de: "abgedunkelt" },
};

/**
 * What was changed about a picture as it stands on the slide (CC BY asks to indicate changes):
 * a crop (non-zero a:srcRect), DrawingML colour effects, and treatments baked into the pixels.
 */
function pictureChanges(el: XmlElement, image: { crop: { l: number; t: number; r: number; b: number } }, credit: ImageCredit): string[] {
  const out = new Set<string>();
  const c = image.crop;
  if (Math.max(c.l, c.t, c.r, c.b) > 0.005) out.add("cropped");
  const blip = descendants(el, "a:blip")[0];
  if (blip && descendants(blip, "a:grayscl").length) out.add("greyscale");
  if (blip && descendants(blip, "a:duotone").length) out.add("duotone");
  if (blip && descendants(blip, "a:lum").length) out.add("toned down");
  for (const x of credit.changes ?? []) if (x) out.add(x);
  return [...out];
}

/** "<credit>; modified: cropped, greyscale" (German: "bearbeitet: zugeschnitten, schwarzweiß"). */
function creditLine(text: string, changes: readonly string[], german: boolean): string {
  if (!changes.length) return text;
  const words = changes.map((x) => CHANGE_WORDS[x]?.[german ? "de" : "en"] ?? x);
  return `${text}; ${german ? "bearbeitet" : "modified"}: ${words.join(", ")}`;
}

/** Credits of the provider pictures used on a slide, each with the changes made to it there. */
function slideCredits(slide: Slide): { text: string; base: string; sourceUrl?: string | undefined }[] {
  const credits = slide.deck.credits();
  const german = slide.deck.lang.toLowerCase().startsWith("de");
  const out: { text: string; base: string; sourceUrl?: string | undefined }[] = [];
  for (const v of viewShapes(slide)) {
    const c = v.image ? credits[v.image.part] : undefined;
    if (!c || !v.image) continue;
    const text = creditLine(c.text, pictureChanges(v.ref.el, v.image, c), german);
    if (!out.some((o) => o.text === text)) out.push({ text, base: c.text, sourceUrl: c.sourceUrl });
  }
  return out;
}

/** Notes text with one "Photo: …" line per credited picture on the slide; an older line for the same picture is replaced. */
function withCredits(slide: Slide, notes: string): string {
  const used = slideCredits(slide);
  const kept = notes.split("\n").filter((l) => !used.some((c) => l.startsWith(`Photo: ${c.base}`) && l !== `Photo: ${c.text}`));
  const lines = used.map((c) => `Photo: ${c.text}`).filter((l) => !kept.includes(l));
  return [...kept, ...lines].filter((x) => x !== "").join("\n");
}

/** Layouts whose slides show the chapter tracker. */
const TRACKED = new Set(["Title Only", "Title and Content", "Two Content", "Content with Sidebar", "Picture with Caption", "Chart"]);

/** Bring the tracker shapes of a "read" deck in line with the chapters. Returns the number of slides with a tracker. */
function syncTrackers(deck: Deck, warn: (message: string) => void): number {
  const sections = deck.metaJson<{ title: string; from: string }[]>("kontor.sections") ?? [];
  const records = deck.metaJson<Record<string, { layout: string }>>("kontor.slides") ?? {};
  let current: string | undefined;
  let count = 0;
  for (const slide of deck.slides()) {
    const start = sections.find((x) => x.from === slide.key);
    if (start) current = start.title;
    const id = `kt:${slide.key}.tracker`;
    const old = slide.findById(id);
    if (old) {
      slide.edit();
      remove(old.el);
    }
    if (deck.mode !== "read" || !current || !TRACKED.has(layoutName(slide) ?? "")) continue;
    // Back matter (the credits slide) belongs to no chapter.
    if (slide.key && records[slide.key]?.layout === "credits") continue;
    const b = new Builder(slide, 0, warn);
    b.tracker(current);
    count++;
  }
  return count;
}

function isInside(el: { parentNode: unknown } | null, ancestor: unknown): boolean {
  for (let n = el?.parentNode as { parentNode: unknown } | null; n; n = n.parentNode as { parentNode: unknown } | null) if (n === ancestor) return true;
  return false;
}

function boxesOf(deck: Deck, slide: Slide, ids: string[]) {
  return ids.map((id) => {
    const { shape } = deck.resolveShape({ id, slide: slide.index });
    const b = readXfrm(shape);
    if (!b) throw new KontorError("no_geometry", `shape ${id} has no own geometry`, "Give it one with shape.update x, y, w, h first.");
    return { shape, box: b };
  });
}

/** "bg" when the theme's background color is the more readable ink on a solid fill; undefined = keep the default text color. */
function inkOn(deck: Deck, fill: unknown): "bg" | undefined {
  const value = typeof fill === "string" ? fill : fill && typeof fill === "object" && "color" in fill && ((fill as { alpha?: number }).alpha ?? 1) >= 0.6 ? (fill as { color: string }).color : undefined;
  if (!value || value === "none") return undefined;
  const colors = deck.theme().tokens.colors;
  const hex = value in colors ? colors[value as keyof typeof colors] : value;
  if (!/^#?[0-9a-fA-F]{6}$/.test(hex)) return undefined;
  return bestOn(hex, [colors.bg, colors.text]) === colors.bg ? "bg" : undefined;
}

/** Apply operations to a deck. See `pptxOps.describe()` for the catalogue. */
export function execute(deck: Deck, ops: readonly unknown[], options?: ExecuteOptions): ExecuteResult {
  return coreExecute(deck, ops, pptxOps, options);
}

/** Slide-level operations: remove, move, duplicate, background, speaker notes. */
import { KontorError } from "@kontor/core";
import { REL, attr, child, children, descendants, h, insertInOrder, is, remove, select, type XmlElement } from "@kontor/opc";
import { fillEl, type FillInput } from "./color.js";
import { makeName, parseName, type Deck, type Slide } from "./deck.js";
import { coverCrop, ensureMediaPart, loadImage } from "./image.js";
import { ORDER } from "./order.js";
import { pruneRels } from "./shapes.js";
import { CT, notesMasterXml, notesSlideXml } from "./template.js";

const REL_COMMENTS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments";

export function removeSlide(deck: Deck, slide: Slide): void {
  const pkg = deck.package;
  const pres = deck.presRoot(true);
  for (const el of select(pres, "p:sldIdLst/p:sldId")) if (attr(el, "r:id") === slide.relId) remove(el);
  // Sections (p14:sectionLst) and custom shows reference slides too; dangling entries trigger a repair.
  for (const el of descendants(pres, "p14:sldId")) if (el.getAttribute("id") === String(slide.sldId)) remove(el);
  for (const el of select(pres, "p:custShowLst/p:custShow/p:sldLst/p:sld")) if (attr(el, "r:id") === slide.relId) remove(el);
  const targets = pkg.getRels(slide.part).map((r) => r.partName).filter((p): p is string => !!p);
  pkg.removeRel(deck.presPart, slide.relId);
  pkg.removePart(slide.part);
  for (const t of targets) deck.collectGarbage(t);
}

export function moveSlide(deck: Deck, slide: Slide, to: number): void {
  const list = child(deck.presRoot(true), "p:sldIdLst")!;
  const ids = children(list, "p:sldId");
  const count = ids.length;
  const target = to < 0 ? count + to + 1 : to;
  if (target < 1 || target > count) throw new KontorError("invalid_position", `position ${to} is out of range; the deck has ${count} slide(s)`);
  const el = ids.find((e) => attr(e, "r:id") === slide.relId)!;
  list.removeChild(el);
  const rest = children(list, "p:sldId");
  list.insertBefore(el, rest[target - 1] ?? null);
}

export interface DuplicateOptions {
  position?: number | undefined;
  key?: string | undefined;
  /** Prepare both slides as a Morph pair: equal "!!" names on every kt: shape. */
  morph?: boolean | undefined;
}

/** Copy a slide. Media is shared, parts that belong to exactly one slide (notes, charts) are copied. */
export function duplicateSlide(deck: Deck, source: Slide, options: DuplicateOptions = {}): Slide {
  const pkg = deck.package;
  const key = options.key ?? deck.nextSlideKey();
  if (deck.slides().some((s) => s.key === key)) throw new KontorError("duplicate_slide_key", `a slide with key "${key}" already exists`);
  const part = pkg.nextPartName("/ppt/slides/slide%d.xml");
  pkg.addPart(part, pkg.getBytes(source.part).slice(), CT.slide);

  const copyPart = (from: string, pattern: string): string => {
    const to = pkg.nextPartName(pattern);
    pkg.addPart(to, pkg.getBytes(from).slice(), pkg.contentTypeOf(from) ?? undefined, { asDefault: /\.(xlsx|bin)$/.test(from) });
    return to;
  };
  for (const rel of pkg.getRels(source.part)) {
    if (rel.external) {
      pkg.addRel(part, rel.type, rel.target, { external: true, id: rel.id });
    } else if (rel.type === REL.notesSlide && rel.partName) {
      const notes = copyPart(rel.partName, "/ppt/notesSlides/notesSlide%d.xml");
      for (const nr of pkg.getRels(rel.partName)) {
        if (nr.external) pkg.addRel(notes, nr.type, nr.target, { external: true, id: nr.id });
        else pkg.addRel(notes, nr.type, nr.type === REL.slide ? part : nr.partName!, { id: nr.id });
      }
      pkg.addRel(part, rel.type, notes, { id: rel.id });
    } else if (rel.type === REL.chart && rel.partName) {
      const chart = copyPart(rel.partName, "/ppt/charts/chart%d.xml");
      for (const cr of pkg.getRels(rel.partName)) {
        if (cr.external) pkg.addRel(chart, cr.type, cr.target, { external: true, id: cr.id });
        else if (cr.type === REL.package && cr.partName) {
          const ext = cr.partName.slice(cr.partName.lastIndexOf("."));
          pkg.addRel(chart, cr.type, copyPart(cr.partName, `/ppt/embeddings/Microsoft_Excel_Sheet%d${ext}`), { id: cr.id });
        } else pkg.addRel(chart, cr.type, cr.partName!, { id: cr.id });
      }
      pkg.addRel(part, rel.type, chart, { id: rel.id });
    } else if (rel.type === REL_COMMENTS) {
      continue; // comments belong to the original slide
    } else {
      pkg.addRel(part, rel.type, rel.partName!, { id: rel.id });
    }
  }
  deck.registerSlide(part, options.position ?? source.index + 1);
  const copy = deck.slides().find((s) => s.part === part)!;
  const root = copy.edit();
  child(root, "p:cSld")!.setAttribute("name", "kt:" + key);

  const oldPrefix = source.key ? `kt:${source.key}.` : null;
  if (options.morph) {
    // Both slides keep identical names; "!!" makes PowerPoint match them regardless of its heuristics.
    for (const s of source.shapes()) {
      if (s.id && !s.morph && s.depth === 0) {
        source.edit();
        s.nv.setAttribute("name", makeName(s.id, true));
      }
    }
    for (const s of copy.shapes()) if (s.id && s.depth === 0) s.nv.setAttribute("name", makeName(s.id, true));
  } else if (oldPrefix) {
    for (const s of copy.shapes()) {
      const parsed = parseName(s.name);
      if (parsed.id?.startsWith(oldPrefix) && !parsed.morph) s.nv.setAttribute("name", `kt:${key}.` + parsed.id.slice(oldPrefix.length));
    }
  }
  return copy;
}

export type BackgroundInput = FillInput | { image: string; focus?: { x: number; y: number } | undefined } | "inherit";

export function setBackground(slide: Slide, bg: BackgroundInput): void {
  const root = slide.edit();
  const doc = root.ownerDocument!;
  const cSld = child(root, "p:cSld")!;
  const old = child(cSld, "p:bg");
  const oldRelIds = old ? descendants(old, "a:blip").map((b) => attr(b, "r:embed") ?? "") : [];
  if (old) remove(old);
  if (bg !== "inherit") {
    let fill: XmlElement;
    if (typeof bg === "object" && "image" in bg) {
      const image = loadImage(slide.deck, bg.image);
      const relId = slide.deck.package.addRel(slide.part, REL.image, ensureMediaPart(slide.deck, image));
      const size = slide.deck.slideSize();
      const c = coverCrop(image.width, image.height, size.w, size.h, bg.focus?.x, bg.focus?.y);
      const pct = (f: number) => Math.round(f * 100000) || undefined;
      fill = h(
        doc,
        "a:blipFill",
        { dpi: 0, rotWithShape: 1 },
        h(doc, "a:blip", { "r:embed": relId }),
        h(doc, "a:srcRect", { l: pct(c.l), t: pct(c.t), r: pct(c.r), b: pct(c.b) }),
        h(doc, "a:stretch", null, h(doc, "a:fillRect")),
      );
    } else {
      fill = fillEl(doc, bg);
    }
    insertInOrder(cSld, h(doc, "p:bg", null, h(doc, "p:bgPr", null, fill, h(doc, "a:effectLst"))), ORDER.cSld);
  }
  pruneRels(slide, oldRelIds);
}

// ── notes ──────────────────────────────────────────────────────────────────

function ensureNotesMaster(deck: Deck): string {
  const pkg = deck.package;
  const existing = pkg.relTarget(deck.presPart, REL.notesMaster);
  if (existing && pkg.hasPart(existing)) return existing;
  const master = pkg.nextPartName("/ppt/notesMasters/notesMaster%d.xml");
  pkg.addPart(master, notesMasterXml(deck.lang), CT.notesMaster);
  // A notes master needs its own theme part; start from a copy of the deck theme.
  const theme = pkg.nextPartName("/ppt/theme/theme%d.xml");
  pkg.addPart(theme, pkg.getBytes(deck.theme().themePart).slice(), CT.theme);
  pkg.addRel(master, REL.theme, theme);
  const relId = pkg.addRel(deck.presPart, REL.notesMaster, master);
  const pres = deck.presRoot(true);
  const doc = pres.ownerDocument!;
  const list = child(pres, "p:notesMasterIdLst") ?? insertInOrder(pres, h(doc, "p:notesMasterIdLst"), ORDER.presentation);
  list.appendChild(h(doc, "p:notesMasterId", { "r:id": relId }));
  return master;
}

function notesBody(root: XmlElement): XmlElement | null {
  for (const sp of select(root, "p:cSld/p:spTree/p:sp")) {
    const ph = select(sp, "p:nvSpPr/p:nvPr/p:ph")[0];
    if (ph?.getAttribute("type") === "body") return child(sp, "p:txBody");
  }
  return null;
}

export function readNotes(slide: Slide): string {
  const pkg = slide.deck.package;
  const part = pkg.relTarget(slide.part, REL.notesSlide);
  if (!part || !pkg.hasPart(part)) return "";
  const body = notesBody(pkg.getXml(part).documentElement!);
  if (!body) return "";
  return children(body, "a:p")
    .map((p) => children(p).map((c) => (is(c, "a:br") ? "\n" : (child(c, "a:t")?.textContent ?? ""))).join(""))
    .join("\n");
}

/** Set the speaker notes (plain text, newline = paragraph). Creates notes slide and notes master on demand. */
export function setNotes(slide: Slide, text: string): void {
  const deck = slide.deck;
  const pkg = deck.package;
  let part = pkg.relTarget(slide.part, REL.notesSlide);
  if (!part || !pkg.hasPart(part)) {
    if (text === "") return;
    const master = ensureNotesMaster(deck);
    part = pkg.nextPartName("/ppt/notesSlides/notesSlide%d.xml");
    pkg.addPart(part, notesSlideXml(), CT.notesSlide);
    pkg.addRel(part, REL.notesMaster, master);
    pkg.addRel(part, REL.slide, slide.part);
    pkg.addRel(slide.part, REL.notesSlide, part);
  }
  const root = pkg.editXml(part).documentElement!;
  const body = notesBody(root);
  if (!body) throw new KontorError("unsupported", "the notes slide has no body placeholder to write to");
  const doc = root.ownerDocument!;
  for (const p of children(body, "a:p")) body.removeChild(p);
  for (const line of text.split("\n")) {
    body.appendChild(line ? h(doc, "a:p", null, h(doc, "a:r", null, h(doc, "a:rPr", { lang: deck.lang }), h(doc, "a:t", null, line))) : h(doc, "a:p"));
  }
}

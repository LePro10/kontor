/** Pictures as blocks: inline in their own paragraph (with optional caption) or floating beside a paragraph. */
import { KontorError } from "@kontor/core";
import { child, h, is } from "@kontor/opc";
import { paragraphOf, resolveBlock, resolveInsertion, type Ref } from "./blocks.js";
import { captionParagraph, renumberCaptions } from "./captions.js";
import { blockRef, place, placed, type PlaceOptions, type Placed } from "./content.js";
import type { Document } from "./document.js";
import { buildDrawing, cropToFill, ensureMediaPart, fitImage, loadImage } from "./image.js";
import { sectionAt } from "./sections.js";
import { applyParaProps, envFor } from "./text.js";

export interface ImageArgs extends PlaceOptions {
  src: string;
  alt?: string | undefined;
  /** Points, or a share of the text width such as "60%". */
  width?: number | string | undefined;
  height?: number | undefined;
  align?: "left" | "center" | "right" | undefined;
  caption?: string | undefined;
  float?: "left" | "right" | undefined;
  anchor?: Ref | undefined;
  /** A fixed box on the sheet (points from the top-left corner); the picture is cropped to fill it. */
  page?: { x: number; y: number; width: number; height: number; focusY?: number | undefined } | undefined;
}

export function addImage(doc: Document, a: ImageArgs, warn?: (message: string) => void): Placed & { width: number; height: number } {
  const image = loadImage(doc, a.src);
  const { xml } = envFor(doc);
  if (!a.alt) warn?.("the image has no alt text; describe what it shows with `alt`");
  const widthOf = (available: number): number | undefined => (typeof a.width === "string" ? (available * parseFloat(a.width)) / 100 : a.width);

  if (a.page) {
    if (a.anchor === undefined) throw new KontorError("invalid_args", "a picture placed on the page needs `anchor`: a paragraph on that page");
    if (a.caption !== undefined || a.id !== undefined || a.float) throw new KontorError("unsupported", "a picture placed on the page cannot carry a caption, an id or float");
    const block = resolveBlock(doc, a.anchor);
    const p = paragraphOf(block, "image.add (page)");
    const { x, y, width, height } = a.page;
    const crop = cropToFill(image.width / image.height, width, height, a.page.focusY ?? 0.5);
    const drawing = buildDrawing(doc, xml, ensureMediaPart(doc, image), { width, height, alt: a.alt ?? "", page: { x, y, crop } });
    const pPr = child(p, "w:pPr");
    p.insertBefore(h(xml, "w:r", null, drawing), pPr ? pPr.nextSibling : p.firstChild);
    return { ...blockRef(block), width, height };
  }
  if (a.float) {
    if (a.anchor === undefined) throw new KontorError("invalid_args", "a floating image needs `anchor`: the paragraph it floats beside");
    if (a.caption !== undefined || a.id !== undefined) throw new KontorError("unsupported", "a floating image cannot carry a caption or an id", "Use an inline image (no float) for a captioned figure.");
    const block = resolveBlock(doc, a.anchor);
    const p = paragraphOf(block, "image.add (float)");
    const available = sectionAt(doc, p).columnWidth;
    const size = fitImage(image, available * 0.5, widthOf(available), a.height);
    const drawing = buildDrawing(doc, xml, ensureMediaPart(doc, image), { ...size, alt: a.alt ?? "", float: a.float });
    const pPr = child(p, "w:pPr");
    p.insertBefore(h(xml, "w:r", null, drawing), pPr ? pPr.nextSibling : p.firstChild);
    return { ...blockRef(block), ...size };
  }

  const at = resolveInsertion(doc, a);
  const available = sectionAt(doc, at).columnWidth;
  const size = fitImage(image, available, widthOf(available), a.height);
  const drawing = buildDrawing(doc, xml, ensureMediaPart(doc, image), { ...size, alt: a.alt ?? "" });
  const p = h(xml, "w:p", null, h(xml, "w:r", null, drawing));
  applyParaProps(doc, p, { align: a.align ?? "center", keepNext: a.caption !== undefined ? true : undefined });
  const nodes = [p];
  if (a.caption !== undefined) {
    const caption = captionParagraph(doc, "figure", a.caption);
    // Captions start at the left edge of a full-width figure; only a narrower centered one centers its caption.
    if ((a.align ?? "center") === "center" && size.width < available * 0.9) applyParaProps(doc, caption, { align: "center" });
    nodes.push(caption);
  }
  const el = place(doc, nodes, a);
  if (a.caption !== undefined) renumberCaptions(doc);
  return { ...placed(doc, is(el, "w:sdt") ? el : p), ...size };
}

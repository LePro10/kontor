/** Images: read bytes, sniff type and pixel size (PNG, JPEG, GIF), store media parts once, build inline and floating drawings. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { KontorError, ptToEmu } from "@kontor/core";
import { NS, escAttr, fragmentOne, type XmlDocument, type XmlElement } from "@kontor/opc";
import type { Document } from "./document.js";
import { PIC_URI, WNS, WREL } from "./ns.js";

export interface ImageInfo {
  bytes: Uint8Array;
  ext: "png" | "jpeg" | "gif";
  contentType: string;
  width: number;
  height: number;
}

export function sniffImage(bytes: Uint8Array): Omit<ImageInfo, "bytes"> | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
    return { ext: "png", contentType: "image/png", width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (bytes.length > 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { ext: "gif", contentType: "image/gif", width: v.getUint16(6, true), height: v.getUint16(8, true) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1]!;
      // SOF0..SOF15 carry the frame size (except DHT 0xC4, JPG 0xC8, DAC 0xCC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { ext: "jpeg", contentType: "image/jpeg", width: v.getUint16(i + 7), height: v.getUint16(i + 5) };
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) i += 2;
      else i += 2 + v.getUint16(i + 2);
    }
  }
  return null;
}

/** Load an image from a file path (relative to the document's base directory) or a data: URI. */
export function loadImage(doc: Document, source: string): ImageInfo {
  let bytes: Uint8Array;
  if (source.startsWith("data:")) {
    const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(source);
    if (!m) throw new KontorError("invalid_image", "malformed data: URI");
    bytes = m[1] ? Buffer.from(m[2]!, "base64") : Buffer.from(decodeURIComponent(m[2]!), "latin1");
  } else {
    const path = isAbsolute(source) ? source : resolve(doc.baseDir, source);
    try {
      bytes = readFileSync(path);
    } catch {
      throw new KontorError("image_not_found", `cannot read image file "${path}"`, "Pass an existing file path or a data: URI.");
    }
  }
  const info = sniffImage(bytes);
  if (!info || !info.width || !info.height) throw new KontorError("invalid_image", "unsupported image: only PNG, JPEG and GIF are supported");
  return { bytes, ...info };
}

/** Store the image as a media part, reusing an existing part with identical bytes. */
export function ensureMediaPart(doc: Document, image: ImageInfo): string {
  const pkg = doc.package;
  const dir = doc.mainPart.slice(0, doc.mainPart.lastIndexOf("/") + 1) + "media/";
  const hash = (b: Uint8Array) => createHash("sha1").update(b).digest("hex");
  const wanted = hash(image.bytes);
  for (const name of pkg.partNames()) {
    if (!name.startsWith(dir)) continue;
    const existing = pkg.getBytes(name);
    if (existing.length === image.bytes.length && hash(existing) === wanted) return name;
  }
  const part = pkg.nextPartName(`${dir}image%d.${image.ext}`);
  pkg.addPart(part, image.bytes, image.contentType, { asDefault: true });
  return part;
}

export interface DrawingOptions {
  /** Display size in points; the aspect ratio of the image is always kept by the caller. */
  width: number;
  height: number;
  alt: string;
  /** Floating picture with text wrapped around it, anchored to the left or right of the column. */
  float?: "left" | "right" | undefined;
  /**
   * Placed on the page at a fixed box (points from the top-left corner of the sheet), behind the
   * text, cropped to fill the box (cover and chapter pictures that bleed off the edge).
   */
  page?: { x: number; y: number; crop: { l: number; t: number; r: number; b: number } } | undefined;
}

/** Crop fractions (0..1 per side) that make an image of `ratio` fill a box of `w` x `h` around its center. */
export function cropToFill(ratio: number, w: number, h: number, focusY = 0.5): { l: number; t: number; r: number; b: number } {
  const box = w / h;
  if (ratio > box) {
    const cut = 1 - box / ratio;
    return { l: cut / 2, t: 0, r: cut / 2, b: 0 };
  }
  const cut = 1 - ratio / box;
  return { l: 0, t: cut * focusY, r: 0, b: cut * (1 - focusY) };
}

/** w:drawing element for a picture (inline, or anchored with square wrapping). */
export function buildDrawing(doc: Document, xml: XmlDocument, part: string, o: DrawingOptions): XmlElement {
  const pkg = doc.package;
  const existing = pkg.relsByType(doc.mainPart, WREL.image).find((r) => r.partName === part);
  const relId = existing ? existing.id : pkg.addRel(doc.mainPart, WREL.image, part);
  const cx = ptToEmu(o.width);
  const cy = ptToEmu(o.height);
  const id = doc.nextDrawingId();
  const name = `Picture ${id}`;
  const graphic =
    `<a:graphic xmlns:a="${NS.a}"><a:graphicData uri="${PIC_URI}"><pic:pic xmlns:pic="${WNS.pic}"><pic:nvPicPr><pic:cNvPr id="${id}" name="${escAttr(part.slice(part.lastIndexOf("/") + 1))}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relId}"/>${o.page ? srcRect(o.page.crop) : ""}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
  const common =
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>%WRAP%<wp:docPr id="${id}" name="${name}" descr="${escAttr(o.alt)}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS.a}" noChangeAspect="1"/></wp:cNvGraphicFramePr>${graphic}`;
  if (o.page) {
    // Behind the text, at a fixed place on the sheet; the anchor paragraph's text is not pushed aside.
    return fragmentOne(
      xml,
      `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251657216" behindDoc="1" locked="1" layoutInCell="0" allowOverlap="1">` +
        `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${ptToEmu(o.page.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${ptToEmu(o.page.y)}</wp:posOffset></wp:positionV>` +
        `${common.replace("%WRAP%", "<wp:wrapNone/>")}</wp:anchor></w:drawing>`,
    );
  }
  if (!o.float) return fragmentOne(xml, `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">${common.replace("%WRAP%", "")}</wp:inline></w:drawing>`);
  const gap = ptToEmu(9);
  return fragmentOne(
    xml,
    `<w:drawing><wp:anchor distT="0" distB="0" distL="${o.float === "right" ? gap : 0}" distR="${o.float === "left" ? gap : 0}" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0">` +
      `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:align>${o.float}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${ptToEmu(3)}</wp:posOffset></wp:positionV>` +
      `${common.replace("%WRAP%", '<wp:wrapSquare wrapText="bothSides"/>')}</wp:anchor></w:drawing>`,
  );
}

function srcRect(c: { l: number; t: number; r: number; b: number }): string {
  const v = (f: number) => Math.round(Math.max(0, Math.min(0.99, f)) * 100000);
  return `<a:srcRect l="${v(c.l)}" t="${v(c.t)}" r="${v(c.r)}" b="${v(c.b)}"/>`;
}

/** Fit a picture into the available width (and optional height) without distorting it. Sizes in points. */
export function fitImage(image: ImageInfo, available: number, width?: number, height?: number): { width: number; height: number } {
  const ratio = image.width / image.height;
  // Natural size: pixels at 96 dpi.
  let w = width ?? (height !== undefined ? height * ratio : (image.width * 72) / 96);
  if (width !== undefined && height !== undefined) w = Math.min(width, height * ratio);
  w = Math.min(w, available);
  return { width: Math.round(w * 100) / 100, height: Math.round((w / ratio) * 100) / 100 };
}

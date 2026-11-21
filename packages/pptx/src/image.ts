/** Images: read bytes, sniff type and pixel size (PNG, JPEG, GIF), store media parts once. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { KontorError } from "@kontor/core";
import type { Deck } from "./deck.js";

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

/** Load an image from a file path (relative to deck.baseDir) or a `data:` URI. */
export function loadImage(deck: Deck, src: string): ImageInfo {
  let bytes: Uint8Array;
  const data = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(src);
  if (data) {
    bytes = data[2] ? new Uint8Array(Buffer.from(data[3]!, "base64")) : new TextEncoder().encode(decodeURIComponent(data[3]!));
  } else {
    const path = isAbsolute(src) ? src : resolve(deck.baseDir, src);
    try {
      bytes = new Uint8Array(readFileSync(path));
    } catch {
      throw new KontorError("image_not_found", `cannot read image file ${path}`, "Pass an existing file path or a data:image/png;base64,… URI.");
    }
  }
  const info = sniffImage(bytes);
  if (!info || !info.width || !info.height) throw new KontorError("unsupported_image", "unsupported image format (supported: PNG, JPEG, GIF)");
  return { bytes, ...info };
}

/** Store the image as a media part, reusing an existing part with identical bytes. */
export function ensureMediaPart(deck: Deck, image: ImageInfo): string {
  const pkg = deck.package;
  const hash = (b: Uint8Array) => createHash("sha1").update(b).digest("hex");
  const wanted = hash(image.bytes);
  for (const name of pkg.partNames()) {
    if (!name.startsWith("/ppt/media/")) continue;
    const existing = pkg.getBytes(name);
    if (existing.length === image.bytes.length && hash(existing) === wanted) return name;
  }
  const part = pkg.nextPartName(`/ppt/media/image%d.${image.ext}`);
  pkg.addPart(part, image.bytes, image.contentType, { asDefault: true });
  return part;
}

export interface Crop {
  l: number;
  t: number;
  r: number;
  b: number;
}

/**
 * Crop fractions so an image fills a box completely without distortion ("cover").
 * `focus` (0..1) chooses which part of the image stays visible.
 */
export function coverCrop(imgW: number, imgH: number, boxW: number, boxH: number, focusX = 0.5, focusY = 0.5): Crop {
  const imgRatio = imgW / imgH;
  const boxRatio = boxW / boxH;
  if (imgRatio > boxRatio) {
    const cut = 1 - boxRatio / imgRatio;
    return { l: cut * focusX, r: cut * (1 - focusX), t: 0, b: 0 };
  }
  const cut = 1 - imgRatio / boxRatio;
  return { l: 0, r: 0, t: cut * focusY, b: cut * (1 - focusY) };
}

/** Largest box with the image's aspect ratio that fits inside the given box, centred ("contain"). */
export function containBox(imgW: number, imgH: number, box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(box.w / imgW, box.h / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

import { KontorError } from "@kontor/core";
import type { ImageStats } from "@kontor/core";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";

/** RGBA, 8 bits per channel, row-major. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}

export type Treatment = "mono" | "duotone" | "muted";
export interface DuotoneColors {
  dark: string;
  light: string;
}

// ---------------------------------------------------------------- colour helpers

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  let h = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c);
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return (c(r) + c(g) + c(b)).toUpperCase();
}

/** h in degrees 0..360, s and v in 0..1. */
export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max / 255 };
}

// ---------------------------------------------------------------- codecs

const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** Decode JPEG or PNG; null for anything else (or a broken file). EXIF orientation is not applied. */
export function decodeImage(bytes: Uint8Array): Raster | null {
  try {
    if (isJpeg(bytes)) {
      const img = jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 1024, formatAsRGBA: true });
      return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
    }
    if (isPng(bytes)) {
      const img = PNG.sync.read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
    }
  } catch {
    return null;
  }
  return null;
}

/** Width and height from the file header without decoding the pixels. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (isPng(bytes) && bytes.length >= 24) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (isJpeg(bytes)) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = 2;
    while (p + 9 < bytes.length) {
      if (bytes[p] !== 0xff) {
        p++;
        continue;
      }
      const marker = bytes[p + 1]!;
      if (marker === 0xff) {
        p++;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: v.getUint16(p + 5), width: v.getUint16(p + 7) };
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        p += 2;
        continue;
      }
      p += 2 + v.getUint16(p + 2);
    }
  }
  return null;
}

export function encodeJpeg(r: Raster, quality = 82): Uint8Array {
  const out = jpeg.encode({ width: r.width, height: r.height, data: r.data }, quality);
  return new Uint8Array(out.data);
}

export function encodePng(r: Raster): Uint8Array {
  const png = new PNG({ width: r.width, height: r.height });
  png.data = Buffer.from(r.data.buffer, r.data.byteOffset, r.data.byteLength);
  return new Uint8Array(PNG.sync.write(png));
}

// ---------------------------------------------------------------- geometry

/** Area-average resample to exactly w x h (alpha-weighted). */
function resizeTo(r: Raster, w: number, h: number): Raster {
  if (w === r.width && h === r.height) return r;
  const sx = r.width / w;
  const sy = r.height / h;
  const acc = new Float32Array(w * h * 4); // premultiplied r,g,b and alpha, already divided by the weights
  const row = new Float32Array(w * 4);
  const src = r.data;
  for (let y = 0; y < r.height; y++) {
    // horizontal pass for source row y
    row.fill(0);
    const base = y * r.width * 4;
    for (let x = 0; x < w; x++) {
      const x0 = x * sx;
      const x1 = x0 + sx;
      let cr = 0, cg = 0, cb = 0, ca = 0;
      for (let i = Math.floor(x0); i < Math.min(r.width, Math.ceil(x1)); i++) {
        const wt = Math.min(i + 1, x1) - Math.max(i, x0);
        if (wt <= 0) continue;
        const o = base + i * 4;
        const a = src[o + 3]! * wt;
        cr += src[o]! * a;
        cg += src[o + 1]! * a;
        cb += src[o + 2]! * a;
        ca += a;
      }
      const k = x * 4;
      row[k] = cr / sx;
      row[k + 1] = cg / sx;
      row[k + 2] = cb / sx;
      row[k + 3] = ca / sx;
    }
    // vertical accumulation into destination rows
    const y0 = y / sy;
    const y1 = (y + 1) / sy;
    for (let j = Math.floor(y0); j < Math.min(h, Math.ceil(y1)); j++) {
      const wt = Math.min(j + 1, y1) - Math.max(j, y0);
      if (wt <= 0) continue;
      const o = j * w * 4;
      for (let k = 0; k < w * 4; k++) acc[o + k]! += row[k]! * wt;
    }
  }
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const a255 = acc[o + 3]!; // sum of alpha*weight, 0..255
    if (a255 > 0) {
      out[o] = Math.round(acc[o]! / a255);
      out[o + 1] = Math.round(acc[o + 1]! / a255);
      out[o + 2] = Math.round(acc[o + 2]! / a255);
    }
    out[o + 3] = Math.round(Math.min(255, a255));
  }
  return { width: w, height: h, data: out };
}

/** Downscale to fit maxWidth (and maxHeight); never upscales. */
export function resizeRaster(r: Raster, maxWidth: number, maxHeight?: number): Raster {
  const scale = Math.min(1, maxWidth / r.width, maxHeight ? maxHeight / r.height : 1);
  if (scale >= 1) return r;
  return resizeTo(r, Math.max(1, Math.round(r.width * scale)), Math.max(1, Math.round(r.height * scale)));
}

export function cropRaster(r: Raster, x: number, y: number, w: number, h: number): Raster {
  const x0 = Math.max(0, Math.min(r.width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(r.height - 1, Math.floor(y)));
  const cw = Math.max(1, Math.min(r.width - x0, Math.floor(w)));
  const ch = Math.max(1, Math.min(r.height - y0, Math.floor(h)));
  const out = new Uint8Array(cw * ch * 4);
  for (let j = 0; j < ch; j++) {
    const s = ((y0 + j) * r.width + x0) * 4;
    out.set(r.data.subarray(s, s + cw * 4), j * cw * 4);
  }
  return { width: cw, height: ch, data: out };
}

// ---------------------------------------------------------------- treatments

/** Returns a new raster; alpha is kept. */
export function applyTreatment(r: Raster, treatment: Treatment, colors?: DuotoneColors): Raster {
  const out = new Uint8Array(r.data);
  const dark = hexToRgb(colors?.dark ?? "000000") ?? { r: 0, g: 0, b: 0 };
  const light = hexToRgb(colors?.light ?? "FFFFFF") ?? { r: 255, g: 255, b: 255 };
  for (let i = 0; i < out.length; i += 4) {
    const R = out[i]!, G = out[i + 1]!, B = out[i + 2]!;
    const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    if (treatment === "mono") {
      out[i] = out[i + 1] = out[i + 2] = Math.round(y);
    } else if (treatment === "duotone") {
      const t = y / 255;
      out[i] = Math.round(dark.r + (light.r - dark.r) * t);
      out[i + 1] = Math.round(dark.g + (light.g - dark.g) * t);
      out[i + 2] = Math.round(dark.b + (light.b - dark.b) * t);
    } else {
      const f = (c: number) => Math.round(Math.max(0, Math.min(255, y + (c - y) * 0.45)) * 0.9);
      out[i] = f(R);
      out[i + 1] = f(G);
      out[i + 2] = f(B);
    }
  }
  return { width: r.width, height: r.height, data: out };
}

// ---------------------------------------------------------------- analysis

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Composite over white so transparent areas do not read as black. */
function flatten(r: Raster): Raster {
  const out = new Uint8Array(r.data);
  for (let i = 0; i < out.length; i += 4) {
    const a = out[i + 3]! / 255;
    if (a < 1) for (let k = 0; k < 3; k++) out[i + k] = Math.round(out[i + k]! * a + 255 * (1 - a));
    out[i + 3] = 255;
  }
  return { width: r.width, height: r.height, data: out };
}

/** Pixel statistics for the lint; see ImageStats. Null when the bytes are not a JPEG or PNG. */
export function analyzeImage(bytes: Uint8Array): ImageStats | null {
  const full = decodeImage(bytes);
  if (!full) return null;
  const small = resizeTo(flatten(full), 64, 64);
  const N = 64;
  const L = new Float32Array(N * N);
  let sat = 0, sr = 0, sg = 0, sb = 0;
  const lumaSum = new Float64Array(9);
  const cellCount = new Float64Array(9);
  const cellOf = (x: number, y: number) => Math.floor((y * 3) / N) * 3 + Math.floor((x * 3) / N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      const R = small.data[o]!, G = small.data[o + 1]!, B = small.data[o + 2]!;
      const l = luma(R, G, B);
      L[y * N + x] = l;
      sr += R; sg += G; sb += B;
      const max = Math.max(R, G, B);
      sat += max === 0 ? 0 : (max - Math.min(R, G, B)) / max;
      const c = cellOf(x, y);
      lumaSum[c]! += l / 255;
      cellCount[c]!++;
    }
  }
  let edgeSum = 0, edgeN = 0, sharpN = 0;
  const detailSum = new Float64Array(9);
  const detailN = new Float64Array(9);
  const add = (x: number, y: number, d: number) => {
    edgeSum += d;
    edgeN++;
    if (d > SHARP_STEP) sharpN++;
    const c = cellOf(x, y);
    detailSum[c]! += d;
    detailN[c]!++;
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const l = L[y * N + x]!;
      if (x + 1 < N) add(x, y, Math.abs(l - L[y * N + x + 1]!) / 255);
      if (y + 1 < N) add(x, y, Math.abs(l - L[(y + 1) * N + x]!) / 255);
    }
  }
  // focus: centre of gravity of the edge energy on a 32 x 32 grid
  const M = 32;
  const t = resizeTo(flatten(full), M, M);
  const T = new Float32Array(M * M);
  for (let i = 0; i < M * M; i++) T[i] = luma(t.data[i * 4]!, t.data[i * 4 + 1]!, t.data[i * 4 + 2]!);
  let wsum = 0, fx = 0, fy = 0;
  for (let y = 0; y < M; y++) {
    for (let x = 0; x < M; x++) {
      const l = T[y * M + x]!;
      const e = (x + 1 < M ? Math.abs(l - T[y * M + x + 1]!) : 0) + (y + 1 < M ? Math.abs(l - T[(y + 1) * M + x]!) : 0);
      wsum += e;
      fx += e * (x + 0.5);
      fy += e * (y + 0.5);
    }
  }
  const clamp = (v: number) => Math.max(0.2, Math.min(0.8, v));
  const n = N * N;
  return {
    width: full.width,
    height: full.height,
    edgeEnergy: edgeN ? edgeSum / edgeN : 0,
    sharpEdges: edgeN ? sharpN / edgeN : 0,
    luma: Array.from(lumaSum, (s, i) => s / (cellCount[i] || 1)),
    detail: Array.from(detailSum, (s, i) => s / (detailN[i] || 1)),
    saturation: sat / n,
    avgColor: rgbToHex(sr / n, sg / n, sb / n),
    focus: wsum > 0 ? { x: clamp(fx / wsum / M), y: clamp(fy / wsum / M) } : { x: 0.5, y: 0.5 },
  };
}

/** A step of more than this share of the luminance range between two neighbours counts as a hard edge. */
const SHARP_STEP = 0.12;

// ---------------------------------------------------------------- embedding

export interface PrepareOptions {
  maxWidth: number;
  treatment?: "natural" | Treatment;
  colors?: DuotoneColors;
  forcePng?: boolean;
}

export interface PreparedImage {
  bytes: Uint8Array;
  ext: "jpeg" | "png";
  width: number;
  height: number;
  changed: boolean;
}

/**
 * Downscale, bake the treatment into the pixels and re-encode (JPEG q82; PNG for real transparency or forcePng).
 * Untouched input is returned as is. An opaque PNG that needs no change stays PNG unless it is larger than 400 kB.
 */
export function prepareForEmbed(bytes: Uint8Array, options: PrepareOptions): PreparedImage {
  const src = decodeImage(bytes);
  if (!src) throw new KontorError("image_decode_failed", "Image is neither a valid JPEG nor PNG file", "Use JPEG or PNG.");
  const sourcePng = isPng(bytes);
  let hasAlpha = false;
  if (sourcePng) {
    for (let i = 3; i < src.data.length; i += 4) {
      if (src.data[i]! < 255) {
        hasAlpha = true;
        break;
      }
    }
  }
  const treat = options.treatment && options.treatment !== "natural" ? options.treatment : undefined;
  const needsResize = src.width > options.maxWidth;
  const wantPng = (sourcePng && hasAlpha) || options.forcePng === true;
  const convert = sourcePng && !wantPng && bytes.length > 400_000;
  if (!needsResize && !treat && !convert && (wantPng === sourcePng || !wantPng)) {
    return { bytes, ext: sourcePng ? "png" : "jpeg", width: src.width, height: src.height, changed: false };
  }
  let r = needsResize ? resizeRaster(src, options.maxWidth) : src;
  if (treat) r = applyTreatment(r, treat, options.colors);
  if (wantPng) return { bytes: encodePng(r), ext: "png", width: r.width, height: r.height, changed: true };
  return { bytes: encodeJpeg(flatten(r), 82), ext: "jpeg", width: r.width, height: r.height, changed: true };
}

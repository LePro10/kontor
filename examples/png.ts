/**
 * Procedural placeholder "photos" so the demo decks need no binary assets:
 * soft multi-colour gradients with a little grain, encoded as PNG with node:zlib only.
 */
import { deflateSync } from "node:zlib";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export function encodePng(width: number, height: number, rgb: (x: number, y: number) => [number, number, number]): Uint8Array {
  const raw = new Uint8Array(height * (1 + width * 3));
  let p = 0;
  for (let y = 0; y < height; y++) {
    raw[p++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b] = rgb(x, y);
      raw[p++] = r;
      raw[p++] = g;
      raw[p++] = b;
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of parts) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/** Abstract image: colour blobs blended over a base tone. Deterministic for a given seed. */
export function abstractImage(colors: string[], seed: number, width = 960, height = 640): Uint8Array {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const base = hex(colors[0]!);
  const blobs = colors.slice(1).flatMap((c) => [0, 1].map(() => ({ c: hex(c), x: rnd() * width, y: rnd() * height, r: (0.35 + rnd() * 0.45) * width })));
  return encodePng(width, height, (x, y) => {
    let [r, g, b] = base;
    for (const blob of blobs) {
      const d = Math.hypot(x - blob.x, y - blob.y) / blob.r;
      const t = Math.max(0, 1 - d);
      const k = t * t * (3 - 2 * t) * 0.85;
      r += (blob.c[0] - r) * k;
      g += (blob.c[1] - g) * k;
      b += (blob.c[2] - b) * k;
    }
    // Ordered dither keeps gradients from banding without making the PNG incompressible.
    const n = (((x * 7 + y * 13) % 5) - 2) * 0.6;
    return [Math.round(Math.min(255, Math.max(0, r + n))), Math.round(Math.min(255, Math.max(0, g + n))), Math.round(Math.min(255, Math.max(0, b + n)))];
  });
}

export function dataUri(png: Uint8Array): string {
  return "data:image/png;base64," + Buffer.from(png).toString("base64");
}

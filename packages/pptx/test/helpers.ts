import { expect } from "vitest";
import { deflateSync } from "node:zlib";
import { serializeXml, type XmlElement } from "@kontor/opc";
import type { ExecuteResult } from "@kontor/core";
import { Deck, execute } from "../src/index.js";

/** Run operations and fail the test with the agent-facing error message if the batch is rejected. */
export function run(deck: Deck, ops: unknown[]): ExecuteResult {
  const r = execute(deck, ops);
  if (!r.ok) throw new Error(`${r.error?.code}: ${r.error?.message}${r.error?.hint ? ` (${r.error.hint})` : ""}`);
  return r;
}

/** Run operations that are expected to fail; returns the error. */
export function fails(deck: Deck, ops: unknown[]): NonNullable<ExecuteResult["error"]> {
  const r = execute(deck, ops);
  expect(r.ok).toBe(false);
  return r.error!;
}

/** A fresh deck with `ops` applied on top of deck.create. */
export function deckWith(ops: unknown[] = [], create: Record<string, unknown> = {}): Deck {
  const deck = Deck.empty();
  run(deck, [{ op: "deck.create", theme: "swiss", seed: 7, ...create }, ...ops]);
  return deck;
}

/** Save and reopen - what the next agent call (or PowerPoint) would see. */
export function reopen(deck: Deck): Deck {
  return Deck.open(deck.save());
}

/** Serialized XML of a slide part (1-based index). */
export function slideXml(deck: Deck, index: number): string {
  return serializeXml(deck.slide(index).root.ownerDocument!);
}

export function xml(el: XmlElement): string {
  return serializeXml(el);
}

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A tiny valid RGB PNG (solid color) as data: URI, for image operations. */
/** Photo-like PNG with real pixel variation (deterministic noise on a gradient); passes the placeholder-image lint rule. */
export function photo(width: number, height: number, seed = 1): string {
  let s = seed * 2654435761 >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  // blocky noise at ~1/32 of the width so the contrast survives the lint's 64 x 64 thumbnail
  const bs = Math.max(1, Math.floor(width / 32));
  const cells = new Map<string, number[]>();
  const cell = (cx: number, cy: number) => {
    const k = `${cx},${cy}`;
    if (!cells.has(k)) cells.set(k, [rnd() * 255, rnd() * 255, rnd() * 255]);
    return cells.get(k)!;
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = y * (width * 3 + 1) + 1 + x * 3;
    const c = cell(Math.floor(x / bs), Math.floor(y / bs));
    raw[o] = c[0]!;
    raw[o + 1] = c[1]!;
    raw[o + 2] = c[2]!;
  }
  return pngFromRaw(width, height, raw);
}

export function png(width: number, height: number, rgb: [number, number, number] = [200, 60, 40]): string {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(rgb, y * (width * 3 + 1) + 1 + x * 3);
  return pngFromRaw(width, height, raw);
}

function pngFromRaw(width: number, height: number, raw: Buffer): string {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString("base64")}`;
}

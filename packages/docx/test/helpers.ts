import { expect } from "vitest";
import { deflateSync } from "node:zlib";
import { serializeXml, type XmlElement } from "@kontor/opc";
import type { ExecuteResult } from "@kontor/core";
import { Document, execute } from "../src/index.js";

/** Run operations and fail the test with the agent-facing error message if the batch is rejected. */
export function run(doc: Document, ops: unknown[]): ExecuteResult {
  const r = execute(doc, ops);
  if (!r.ok) throw new Error(`${r.error?.code}: ${r.error?.message}${r.error?.hint ? ` (${r.error.hint})` : ""}`);
  return r;
}

/** Run operations that are expected to fail; returns the error. */
export function fails(doc: Document, ops: unknown[]): NonNullable<ExecuteResult["error"]> {
  const r = execute(doc, ops);
  expect(r.ok).toBe(false);
  return r.error!;
}

/** A fresh document with `ops` applied on top of doc.create. */
export function docWith(ops: unknown[] = [], create: Record<string, unknown> = {}): Document {
  const doc = Document.empty();
  run(doc, [{ op: "doc.create", theme: "editorial", lang: "en-GB", seed: 7, ...create }, ...ops]);
  return doc;
}

/** Save and reopen - what the next agent call (or Word) would see. */
export function reopen(doc: Document): Document {
  return Document.open(doc.save());
}

/** Serialized XML of the main document part. */
export function bodyXml(doc: Document): string {
  return serializeXml(doc.body());
}

/** Text content of any part. */
export function partText(doc: Document, part: string): string {
  return new TextDecoder().decode(doc.package.getBytes(part));
}

export function xml(el: XmlElement): string {
  return serializeXml(el);
}

/** Result of the n-th operation of a batch. */
export function result<T = Record<string, unknown>>(r: ExecuteResult, index = -1): T {
  const item = r.results.at(index);
  return item!.result as T;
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
export function png(width: number, height: number, rgb: [number, number, number] = [200, 60, 40]): string {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(rgb, y * (width * 3 + 1) + 1 + x * 3);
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

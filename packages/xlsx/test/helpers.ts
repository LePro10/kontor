import { expect } from "vitest";
import { serializeXml } from "@kontor/opc";
import type { ExecuteResult } from "@kontor/core";
import { Workbook, execute } from "../src/index.js";

/** Run operations and fail the test with the agent-facing error if the batch is rejected. */
export function run(book: Workbook, ops: unknown[]): ExecuteResult {
  const r = execute(book, ops);
  if (!r.ok) throw new Error(`${r.error?.code}: ${r.error?.message}${r.error?.hint ? ` (${r.error.hint})` : ""}`);
  return r;
}

export function fails(book: Workbook, ops: unknown[]): NonNullable<ExecuteResult["error"]> {
  const r = execute(book, ops);
  expect(r.ok).toBe(false);
  return r.error!;
}

/** A fresh workbook with `ops` applied after workbook.create. */
export function bookWith(ops: unknown[] = [], create: Record<string, unknown> = {}): Workbook {
  const book = Workbook.empty();
  run(book, [{ op: "workbook.create", theme: "swiss", ...create }, ...ops]);
  return book;
}

export function reopen(book: Workbook): Workbook {
  return Workbook.open(book.save());
}

export function sheetXml(book: Workbook, sheet?: string | number): string {
  return serializeXml(book.sheet(sheet).doc);
}

export function partText(book: Workbook, part: string): string {
  return new TextDecoder().decode(book.package.getBytes(part));
}

/** Cell value after save/reopen (cached result for formulas). */
export function valueAt(book: Workbook, ref: string, sheet?: string): unknown {
  const { sheet: s, rect } = book.range(ref, sheet);
  return s.read(rect.r1, rect.c1).value;
}

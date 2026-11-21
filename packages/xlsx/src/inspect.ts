/** Compact, agent-readable view of a workbook: sheets, used ranges, tables, names, charts and a value preview. */
import { NS } from "@kontor/opc";
import { cellName, rectName } from "./addr.js";
import { Evaluator, ErrorValue, computeCell } from "./calc.js";
import { formatValue } from "./numfmt.js";
import { kid } from "./sml.js";
import { frozenAt, tablesOf } from "./structure.js";
import { XREL } from "./template.js";
import type { Workbook } from "./workbook.js";

export interface InspectOptions {
  /** Only this sheet (name or 1-based index). */
  sheet?: string | number;
  /** Rows of values shown per sheet (default 12). */
  rows?: number;
  /** Columns shown per sheet (default 10). */
  cols?: number;
}

export function inspectWorkbook(book: Workbook, o: InspectOptions = {}): string {
  const maxRows = o.rows ?? 12;
  const maxCols = o.cols ?? 10;
  const ev = new Evaluator(book);
  const out: string[] = [];
  const d = book.design();
  out.push(`workbook: ${book.sheets().length} sheet(s), theme ${d?.theme.name ?? "(foreign)"}, locale ${book.locale}${book.isMacroEnabled ? ", macro-enabled" : ""}`);
  const names = book.definedNames().filter((n) => !n.name.startsWith("_xlnm."));
  if (names.length) out.push(`names: ${names.map((n) => `${n.name}=${n.ref}`).join("; ")}`);
  const tables = tablesOf(book);
  for (const info of book.sheets()) {
    if (o.sheet !== undefined && book.info(o.sheet).part !== info.part) continue;
    let sheet;
    try {
      sheet = book.sheet(info.index);
    } catch {
      out.push(`\n[${info.index}] ${info.name} (chart sheet)`);
      continue;
    }
    const used = sheet.usedRect();
    const frozen = frozenAt(sheet);
    const pkg = book.package;
    const drawing = kid(sheet.root, "drawing");
    const drawingPart = drawing ? pkg.getRel(sheet.part, drawing.getAttributeNS(NS.r, "id") ?? "")?.partName : null;
    const charts = drawingPart ? pkg.relsByType(drawingPart, XREL.chart).length : 0;
    const flags = [info.state !== "visible" ? info.state : "", frozen.rows || frozen.cols ? `frozen ${cellName(frozen.rows, frozen.cols)}` : "", charts ? `${charts} chart(s)` : ""].filter(Boolean);
    out.push(`\n[${info.index}] ${info.name}: ${used ? rectName(used) : "empty"}${flags.length ? ` (${flags.join(", ")})` : ""}`);
    for (const t of tables.filter((x) => x.sheet === info.name)) out.push(`  table ${t.name} ${rectName(t.rect)}: ${t.columns.join(" | ")}`);
    if (!used) continue;
    const r2 = Math.min(used.r2, used.r1 + maxRows - 1);
    const c2 = Math.min(used.c2, used.c1 + maxCols - 1);
    for (let r = used.r1; r <= r2; r++) {
      const cells: string[] = [];
      for (let c = used.c1; c <= c2; c++) {
        const data = sheet.read(r, c);
        let v: unknown = data.value;
        if (data.formula !== undefined) {
          const x = computeCell(ev, sheet.name, r, c);
          v = x instanceof ErrorValue ? x.code : x;
        }
        let text = v === null || v === undefined ? "" : typeof v === "number" ? formatValue(v, book.styles.numFmtCode(data.style)) : String(v);
        if (data.formula !== undefined) text = `${text} {=${data.formula}}`;
        cells.push(text.length > 40 ? text.slice(0, 39) + "…" : text);
      }
      out.push(`  ${r + 1}: ${cells.join(" | ")}`);
    }
    if (r2 < used.r2) out.push(`  … ${used.r2 - r2} more row(s)`);
  }
  return out.join("\n");
}

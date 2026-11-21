/** Workbook lint rules: what makes a spreadsheet hard to trust or to read. */
import { runLint, type Finding, type LintOptions, type LintRule } from "@kontor/core";
import { cellName, rectName, type Rect } from "./addr.js";
import { Evaluator, ErrorValue, computeCell } from "./calc.js";
import { tokenize, refRect, type RefTok } from "./formula.js";
import { mergedRects } from "./layout.js";
import { isDateFormat } from "./styles.js";
import type { CellData, Sheet } from "./sheet.js";
import { frozenAt, tablesOf } from "./structure.js";
import type { Workbook } from "./workbook.js";

interface CellInfo {
  row: number;
  col: number;
  data: CellData;
}

/** Worksheets with their cells read once per lint run. */
function sheetsOf(book: Workbook): { sheet: Sheet; index: number; cells: Map<string, CellInfo>; byCol: Map<number, CellInfo[]> }[] {
  const out = [];
  for (const info of book.sheets()) {
    let sheet: Sheet;
    try {
      sheet = book.sheet(info.index);
    } catch {
      continue;
    }
    const cells = new Map<string, CellInfo>();
    const byCol = new Map<number, CellInfo[]>();
    for (const { row, col, el } of sheet.cells()) {
      const data = sheet.readEl(el, row, col);
      if (data.kind === "empty" && data.formula === undefined) continue;
      const c = { row, col, data };
      cells.set(`${row},${col}`, c);
      if (!byCol.has(col)) byCol.set(col, []);
      byCol.get(col)!.push(c);
    }
    for (const list of byCol.values()) list.sort((a, b) => a.row - b.row);
    out.push({ sheet, index: info.index, cells, byCol });
  }
  return out;
}

/** Vertical runs of numeric cells (numbers or formulas) without gaps: the "columns" of a data block. */
function numericRuns(list: CellInfo[]): CellInfo[][] {
  const runs: CellInfo[][] = [];
  let cur: CellInfo[] = [];
  let last = -2;
  for (const c of list) {
    const numeric = c.data.formula !== undefined || c.data.kind === "number";
    if (!numeric || c.row !== last + 1) {
      if (cur.length) runs.push(cur);
      cur = [];
    }
    if (numeric) cur.push(c);
    last = c.row;
  }
  if (cur.length) runs.push(cur);
  return runs;
}

const at = (s: Sheet, r: number, c: number) => `${s.name}!${cellName(r, c)}`;

const hardcoded: LintRule<Workbook> = {
  name: "hardcoded-in-formula-column",
  description: "A typed number in a column that is otherwise calculated (often an overwritten formula).",
  check(book, report) {
    for (const { sheet, index, byCol } of sheetsOf(book)) {
      for (const list of byCol.values()) {
        for (const run of numericRuns(list)) {
          const formulas = run.filter((c) => c.data.formula !== undefined);
          const constants = run.filter((c) => c.data.formula === undefined);
          if (formulas.length < 3 || constants.length === 0 || formulas.length < 2 * constants.length) continue;
          // A typed first value above formulas (a start balance) is a common, legitimate pattern.
          for (const c of constants) {
            if (c.row === run[0]!.row) continue;
            report({ severity: "warning", target: at(sheet, c.row, c.col), slide: index, message: `${at(sheet, c.row, c.col)} holds the number ${c.data.value} in a column of formulas`, fix: "Use the column's formula, or move the input to an assumptions cell and refer to it." });
          }
        }
      }
    }
  },
};

const references: LintRule<Workbook> = {
  name: "broken-reference",
  description: "#REF!, references to missing sheets or names, and formulas that read empty cells.",
  check(book, report) {
    const sheets = sheetsOf(book);
    const names = new Set(book.definedNames().map((d) => d.name.toLowerCase()));
    const tables = tablesOf(book);
    for (const t of tables) names.add(t.name.toLowerCase());
    const byName = new Map(sheets.map((s) => [s.sheet.name.toLowerCase(), s]));
    for (const { sheet, index, cells } of sheets) {
      for (const c of cells.values()) {
        const f = c.data.formula;
        if (f === undefined) continue;
        const where = at(sheet, c.row, c.col);
        let toks;
        try {
          toks = tokenize(f);
        } catch {
          report({ severity: "error", target: where, slide: index, message: `${where}: formula cannot be parsed: =${f}` });
          continue;
        }
        if (/#REF!/i.test(f)) {
          report({ severity: "error", target: where, slide: index, message: `${where}: =${f} contains #REF! (a referenced cell or sheet was deleted)`, fix: "Point the formula at existing cells." });
          continue;
        }
        for (const t of toks) {
          if (t.k === "name" && !t.text.includes("!") && !names.has(t.text.toLowerCase()) && !/^_xl/i.test(t.text)) {
            report({ severity: "error", target: where, slide: index, message: `${where}: =${f} uses "${t.text}", which is no defined name or table`, fix: "Define it with name.define or fix the spelling." });
          }
          if (t.k === "sref" && t.text.startsWith("[") && !tables.some((tb) => tb.sheet === sheet.name && c.row >= tb.rect.r1 && c.row <= tb.rect.r2 && c.col >= tb.rect.c1 && c.col <= tb.rect.c2)) {
            report({ severity: "error", target: where, slide: index, message: `${where}: ${t.text} has no table around it`, fix: "Create the table (table.add) or write Table[Column]." });
          }
          if (t.k !== "ref") continue;
          const ref = t as RefTok;
          const targetName = ref.sheet ?? sheet.name;
          if (ref.sheet?.includes(":")) continue;
          const target = byName.get(targetName.toLowerCase());
          if (!target) {
            report({ severity: "error", target: where, slide: index, message: `${where}: =${f} refers to the missing sheet "${targetName}"` });
            continue;
          }
          const rect = refRect(ref);
          if (!rect || rect.r2 - rect.r1 > 5000 || rect.c2 - rect.c1 > 200) continue;
          let filled = 0;
          for (let r = rect.r1; r <= rect.r2 && !filled; r++) for (let col = rect.c1; col <= rect.c2 && !filled; col++) if (target.cells.has(`${r},${col}`)) filled++;
          if (!filled) {
            const single = rect.r1 === rect.r2 && rect.c1 === rect.c2;
            report({ severity: "warning", target: where, slide: index, message: `${where}: =${f} reads ${single ? "the empty cell" : "the empty range"} ${targetName === sheet.name ? "" : targetName + "!"}${rectName(rect)}`, fix: "Fill the input or fix the reference." });
          }
        }
      }
    }
  },
};

const errors: LintRule<Workbook> = {
  name: "formula-error",
  description: "Formulas that evaluate to an error value (#DIV/0!, #N/A, #VALUE!, …).",
  check(book, report) {
    const ev = new Evaluator(book);
    for (const { sheet, index, cells } of sheetsOf(book)) {
      for (const c of cells.values()) {
        if (c.data.formula === undefined || /#REF!/i.test(c.data.formula)) continue;
        const v = computeCell(ev, sheet.name, c.row, c.col);
        if (v instanceof ErrorValue) report({ severity: "warning", target: at(sheet, c.row, c.col), slide: index, message: `${at(sheet, c.row, c.col)}: =${c.data.formula} results in ${v.code}`, fix: v.code === "#DIV/0!" ? "Guard the division, e.g. =IF(B2=0,0,A2/B2) or IFERROR." : "Check the inputs of the formula." });
      }
    }
  },
};

const mixedFormats: LintRule<Workbook> = {
  name: "mixed-number-formats",
  description: "One column of numbers shown with different number formats.",
  check(book, report) {
    const styles = book.styles;
    for (const { sheet, index, byCol } of sheetsOf(book)) {
      for (const list of byCol.values()) {
        for (const run of numericRuns(list)) {
          if (run.length < 3) continue;
          const counts = new Map<string, CellInfo[]>();
          // The last cell of a run is often a total with its own (e.g. bold) format; number format still should match.
          for (const c of run) {
            const code = styles.numFmtCode(c.data.style);
            if (!counts.has(code)) counts.set(code, []);
            counts.get(code)!.push(c);
          }
          if (counts.size < 2) continue;
          // Rows of different kinds (a P&L with margin rows, a list of assumptions) mix formats on purpose:
          // only formats of the same kind that differ (decimals, currency, General vs #,##0) are flagged.
          const kinds = new Set([...counts.keys()].map(formatKind));
          if (kinds.size > 1) continue;
          const sorted = [...counts.entries()].sort((a, b) => b[1].length - a[1].length);
          const odd = sorted.slice(1).flatMap(([code, cs]) => cs.map((c) => `${cellName(c.row, c.col)} (${code})`));
          const first = run[0]!;
          report({ severity: "warning", target: at(sheet, first.row, first.col), slide: index, message: `${sheet.name}!${cellName(first.row, first.col)}:${cellName(run[run.length - 1]!.row, first.col)} mixes number formats: most use "${sorted[0]![0]}", but ${odd.slice(0, 4).join(", ")}${odd.length > 4 ? ", …" : ""}`, fix: "Format the whole column the same way (cells.format numberFormat)." });
        }
      }
    }
  },
};

function formatKind(code: string): string {
  const bare = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "");
  if (isDateFormat(code)) return "date";
  if (bare.includes("%")) return "percent";
  return "number";
}

const NUMERIC_TEXT = /^\s*[-+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?\s*%?\s*$/;

const numbersAsText: LintRule<Workbook> = {
  name: "number-as-text",
  description: "Numbers stored as text do not add up and sort wrong.",
  check(book, report) {
    const styles = book.styles;
    for (const { sheet, index, cells } of sheetsOf(book)) {
      const hits: string[] = [];
      for (const c of cells.values()) {
        if (c.data.kind !== "string" || c.data.formula !== undefined) continue;
        const s = String(c.data.value);
        // Leading zeros (IDs, postcodes) and explicit text formats are deliberate.
        if (!NUMERIC_TEXT.test(s) || /^\s*0\d/.test(s) || styles.numFmtCode(c.data.style) === "@") continue;
        hits.push(cellName(c.row, c.col));
      }
      if (hits.length) report({ severity: "warning", target: `${sheet.name}!${hits[0]}`, slide: index, message: `${sheet.name}: ${hits.length} number(s) stored as text (${hits.slice(0, 5).join(", ")}${hits.length > 5 ? ", …" : ""})`, fix: "Write them as numbers (cells.set with numeric values)." });
    }
  },
};

const headers: LintRule<Workbook> = {
  name: "header-and-freeze",
  description: "Long tables need a header row, and the header should stay visible (frozen).",
  check(book, report) {
    for (const { sheet, index, cells } of sheetsOf(book)) {
      const used = sheet.usedRect();
      if (!used) continue;
      const frozen = frozenAt(sheet);
      const tables = tablesOf(book).filter((t) => t.sheet === sheet.name);
      const blocks: { rect: Rect; table?: string }[] = tables.map((t) => ({ rect: t.rect, table: t.name }));
      if (!tables.length) blocks.push({ rect: used });
      for (const b of blocks) {
        const rows = b.rect.r2 - b.rect.r1 + 1;
        if (rows <= 30) continue;
        let text = 0;
        let numbers = 0;
        for (let c = b.rect.c1; c <= b.rect.c2; c++) {
          const cell = cells.get(`${b.rect.r1},${c}`);
          if (cell?.data.kind === "string") text++;
          else if (cell?.data.kind === "number") numbers++;
        }
        if (!b.table && numbers > text) {
          report({ severity: "warning", target: `${sheet.name}!${rectName(b.rect)}`, slide: index, message: `${sheet.name}: ${rows} rows of data without a header row`, fix: "Insert a row with column names on top (rows.insert + cells.set) and make it a table." });
          continue;
        }
        if (frozen.rows < b.rect.r1 + 1) {
          report({ severity: "warning", target: `${sheet.name}!${rectName(b.rect)}`, slide: index, message: `${sheet.name}: ${b.table ? `table ${b.table}` : "the data"} has ${rows} rows but its header row ${b.rect.r1 + 1} is not frozen`, fix: `freeze { sheet: "${sheet.name}", rows: ${b.rect.r1 + 1} }` });
        }
      }
    }
  },
};

const fills: LintRule<Workbook> = {
  name: "too-many-fills",
  description: "More than six fill colors on one sheet reads as noise.",
  check(book, report) {
    const styles = book.styles;
    for (const { sheet, index } of sheetsOf(book)) {
      const keys = new Set<string>();
      for (const { el } of sheet.cells()) {
        const k = styles.fillKey(Number(el.getAttribute("s") ?? 0));
        if (k) keys.add(k);
      }
      if (keys.size > 6) report({ severity: "warning", target: sheet.name, slide: index, message: `${sheet.name} uses ${keys.size} fill colors`, fix: "Use the named styles (Header, Input, Output, Total) and at most a few accent fills; let tables band rows." });
    }
  },
};

const merged: LintRule<Workbook> = {
  name: "merged-in-data",
  description: "Merged cells inside data ranges break sorting, filtering, copying and tables.",
  check(book, report) {
    for (const { sheet, index, byCol } of sheetsOf(book)) {
      const tables = tablesOf(book).filter((t) => t.sheet === sheet.name);
      // Rows that carry numbers in at least two columns form the data body of the sheet.
      const numericRows = new Map<number, number>();
      for (const list of byCol.values()) for (const c of list) if (c.data.kind === "number" || c.data.formula !== undefined) numericRows.set(c.row, (numericRows.get(c.row) ?? 0) + 1);
      for (const m of mergedRects(sheet)) {
        const inTable = tables.find((t) => t.rect.r1 <= m.r2 && m.r1 <= t.rect.r2 && t.rect.c1 <= m.c2 && m.c1 <= t.rect.c2);
        let inData = false;
        for (let r = m.r1; r <= m.r2; r++) if ((numericRows.get(r) ?? 0) >= 2) inData = true;
        // Merging clears all but the top-left cell, so also look at the rows around it.
        if ((numericRows.get(m.r1 - 1) ?? 0) >= 2 && (numericRows.get(m.r2 + 1) ?? 0) >= 2) inData = true;
        if (inTable || inData) {
          report({ severity: "warning", target: `${sheet.name}!${rectName(m)}`, slide: index, message: `${sheet.name}!${rectName(m)} is merged inside ${inTable ? `table ${inTable.name}` : "a data range"}`, fix: 'Unmerge it (cells.unmerge); for headings across columns use align "centerContinuous".' });
        }
      }
    }
  },
};

export const XLSX_LINT_RULES: readonly LintRule<Workbook>[] = [references, errors, hardcoded, mixedFormats, numbersAsText, headers, fills, merged];

export function lintWorkbook(book: Workbook, options?: LintOptions): Finding[] {
  return runLint(book, XLSX_LINT_RULES, options);
}


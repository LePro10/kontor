/**
 * Tables as native DrawingML (a:tbl in a p:graphicFrame). Formatting is written explicitly
 * per cell - header rule, hairline row separators, no vertical lines - instead of relying on
 * one of PowerPoint's built-in table styles.
 */
import { KontorError, ptToEmu } from "@kontor/core";
import { child, children, descendants, h, replaceChoice, select, type XmlDocument, type XmlElement } from "@kontor/opc";
import { fillEl, lineEl, type FillInput } from "./color.js";
import type { ShapeRef, Slide } from "./deck.js";
import { FILLS, ORDER } from "./order.js";
import { nameForNewShape, type Box, type NameOptions } from "./shapes.js";
import { buildParagraphs, replaceText, toSpec, type TextDefaults } from "./text.js";
import type { TextInput } from "./schema.js";
import { toShapeRef } from "./deck.js";

export const TABLE_URI = "http://schemas.openxmlformats.org/drawingml/2006/table";

export interface TableOptions extends NameOptions {
  box: Box;
  rows: TextInput[][];
  /** First row is a header (default true). */
  header?: boolean | undefined;
  /** Relative column widths; default equal. */
  colWidths?: number[] | undefined;
  /** Column alignment, e.g. ["left", "right", "right"]. */
  align?: ("left" | "center" | "right")[] | undefined;
  size?: number | undefined;
  /** Zebra striping with the surface color. */
  striped?: boolean | undefined;
  /** 1-based column that carries a surface-colored field (the option the slide argues for). */
  highlightColumn?: number | undefined;
}

function cellBorders(doc: XmlDocument, tcPr: XmlElement, bottom: "header" | "row" | "none"): void {
  const none = (tag: string) => {
    const ln = lineEl(doc, "none");
    const el = h(doc, tag, { w: 0 });
    for (const c of children(ln)) el.appendChild(c);
    return el;
  };
  const rule = (tag: string, width: number, color: string, alpha?: number) => {
    const ln = lineEl(doc, { width, color, alpha });
    const el = h(doc, tag, { w: ln.getAttribute("w"), cap: "flat", cmpd: "sng", algn: "ctr" });
    for (const c of children(ln)) el.appendChild(c);
    return el;
  };
  tcPr.appendChild(none("a:lnL"));
  tcPr.appendChild(none("a:lnR"));
  tcPr.appendChild(none("a:lnT"));
  tcPr.appendChild(bottom === "header" ? rule("a:lnB", 1.25, "text") : bottom === "row" ? rule("a:lnB", 0.5, "muted", 0.45) : none("a:lnB"));
}

function cell(slide: Slide, text: TextInput, defaults: TextDefaults, opts: { bottom: "header" | "row" | "none"; fill?: FillInput | undefined; padX: number; padY: number }): XmlElement {
  const doc = slide.root.ownerDocument!;
  const spec = toSpec(text, defaults, slide.deck.theme().tokens, "full");
  const tcPr = h(doc, "a:tcPr", { marL: ptToEmu(opts.padX), marR: ptToEmu(opts.padX), marT: ptToEmu(opts.padY), marB: ptToEmu(opts.padY), anchor: "ctr" });
  cellBorders(doc, tcPr, opts.bottom);
  tcPr.appendChild(fillEl(doc, opts.fill ?? "none"));
  return h(doc, "a:tc", null, h(doc, "a:txBody", null, h(doc, "a:bodyPr"), h(doc, "a:lstStyle"), buildParagraphs(doc, spec, { deck: slide.deck, slide })), tcPr);
}

export function addTable(slide: Slide, o: TableOptions): ShapeRef & { id: string } {
  if (o.rows.length === 0 || o.rows[0]!.length === 0) throw new KontorError("invalid_table", "a table needs at least one row and one column");
  const cols = o.rows[0]!.length;
  o.rows.forEach((r, i) => {
    if (r.length !== cols) throw new KontorError("invalid_table", `row ${i + 1} has ${r.length} cells, expected ${cols} (all rows need the same number of cells)`);
  });
  slide.edit();
  const doc = slide.root.ownerDocument!;
  const theme = slide.deck.theme().tokens;
  const { name, id } = nameForNewShape(slide, "table", o);
  const header = o.header ?? true;
  const weights = o.colWidths && o.colWidths.length === cols ? o.colWidths : new Array<number>(cols).fill(1);
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => ptToEmu((o.box.w * w) / total));
  const rowH = ptToEmu(o.box.h / o.rows.length);
  const size = o.size ?? theme.type.small.size;

  const tbl = h(doc, "a:tbl", null, h(doc, "a:tblPr", { firstRow: header ? 1 : undefined, bandRow: o.striped ? 1 : undefined }), h(doc, "a:tblGrid", null, widths.map((w) => h(doc, "a:gridCol", { w }))));
  o.rows.forEach((row, r) => {
    const isHeader = header && r === 0;
    const last = r === o.rows.length - 1;
    const tr = h(doc, "a:tr", { h: rowH });
    row.forEach((text, c) => {
      const defaults: TextDefaults = isHeader
        ? { style: "small", size, bold: true, color: "text", align: o.align?.[c] ?? "left", lineHeight: 1.05 }
        : { style: "body", size, color: "text", align: o.align?.[c] ?? "left", lineHeight: 1.05 };
      const fill = o.highlightColumn === c + 1 ? "surface" : o.striped && !isHeader && (r - (header ? 1 : 0)) % 2 === 1 ? "surface" : undefined;
      tr.appendChild(cell(slide, text, defaults, { bottom: isHeader ? "header" : last ? "none" : "row", fill, padX: 8, padY: 5 }));
    });
    tbl.appendChild(tr);
  });

  const frame = h(
    doc,
    "p:graphicFrame",
    null,
    h(doc, "p:nvGraphicFramePr", null, h(doc, "p:cNvPr", { id: slide.nextShapeId(), name }), h(doc, "p:cNvGraphicFramePr", null, h(doc, "a:graphicFrameLocks", { noGrp: 1 })), h(doc, "p:nvPr")),
    h(doc, "p:xfrm", null, h(doc, "a:off", { x: ptToEmu(o.box.x), y: ptToEmu(o.box.y) }), h(doc, "a:ext", { cx: ptToEmu(o.box.w), cy: ptToEmu(o.box.h) })),
    h(doc, "a:graphic", null, h(doc, "a:graphicData", { uri: TABLE_URI }, tbl)),
  );
  const tree = slide.spTree;
  tree.insertBefore(frame, child(tree, "p:extLst"));
  return { ...toShapeRef(frame)!, id };
}

export function tableOf(shape: ShapeRef): XmlElement | null {
  return shape.kind === "graphicFrame" ? (descendants(shape.el, "a:tbl")[0] ?? null) : null;
}

export interface CellPatch extends TextDefaults {
  text?: TextInput | undefined;
  fill?: FillInput | undefined;
}

/** Patch one cell (1-based row/col). Text formatting of the cell is inherited unless overridden. */
export function setCell(slide: Slide, shape: ShapeRef, row: number, col: number, patch: CellPatch): void {
  const tbl = tableOf(shape);
  if (!tbl) throw new KontorError("not_a_table", `shape ${shape.id ?? shape.name} is not a table`);
  const rows = children(tbl, "a:tr");
  const tr = rows[row - 1];
  const tc = tr ? children(tr, "a:tc")[col - 1] : undefined;
  if (!tr || !tc) throw new KontorError("cell_not_found", `cell row ${row}, col ${col} does not exist; the table has ${rows.length} row(s) and ${rows[0] ? children(rows[0], "a:tc").length : 0} column(s) (1-based)`);
  slide.edit();
  const doc = tc.ownerDocument!;
  const { text, fill, ...defaults } = patch;
  let body = child(tc, "a:txBody");
  if (!body) body = tc.insertBefore(h(doc, "a:txBody", null, h(doc, "a:bodyPr"), h(doc, "a:lstStyle"), h(doc, "a:p")), tc.firstChild) as XmlElement;
  const env = { deck: slide.deck, slide };
  const theme = slide.deck.theme().tokens;
  if (text !== undefined) replaceText(body, toSpec(text, defaults, theme, "inherit"), env);
  else if (Object.values(defaults).some((v) => v !== undefined)) {
    // Restyle without retyping: rebuild from the current text with the overrides applied.
    const current = children(body, "a:p").map((p) => select(p, "a:r/a:t").map((t) => t.textContent ?? "").join(""));
    replaceText(body, toSpec(current, defaults, theme, "inherit"), env);
  }
  if (fill !== undefined) {
    const tcPr = child(tc, "a:tcPr") ?? (tc.appendChild(h(doc, "a:tcPr")) as XmlElement);
    replaceChoice(tcPr, FILLS, fillEl(doc, fill), ORDER.tcPr);
  }
}

export function readTable(shape: ShapeRef): string[][] | null {
  const tbl = tableOf(shape);
  if (!tbl) return null;
  return children(tbl, "a:tr").map((tr) => children(tr, "a:tc").map((tc) => select(tc, "a:txBody/a:p").map((p) => descendants(p, "a:t").map((t) => t.textContent ?? "").join("")).join("\n")));
}

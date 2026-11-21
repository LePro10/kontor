/**
 * Live charts: a DrawingML chart in a drawing part, anchored to cells, with series that point at
 * the workbook's own ranges (edit a cell, the chart follows). The chart XML comes from the
 * shared writer in @kontor/core; caches are filled from the current (evaluated) cell values.
 */
import { KontorError, chartSpaceXml, mix, textWidthPt, type ChartKind, type ChartSeriesSpec } from "@kontor/core";
import { NS, registerNamespace, xmlPart, type XmlElement } from "@kontor/opc";
import { z } from "zod";
import { qualified, type Rect } from "./addr.js";
import { Evaluator, computeCell } from "./calc.js";
import { shiftHooks } from "./layout.js";
import { shiftSpan } from "./formula.js";
import { op } from "./opdef.js";
import { RangeArg, SheetArg } from "./schema.js";
import type { Sheet } from "./sheet.js";
import { WORKSHEET_ORDER, XDR, insertOrdered, kid, mk } from "./sml.js";
import { CT, XREL } from "./template.js";
import type { Workbook } from "./workbook.js";

registerNamespace("xdr", XDR);
const CHART_URI = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const EMU_PER_PT = 12700;

const Series = z.strictObject({
  values: RangeArg.describe("Values, e.g. C2:C13"),
  name: z.string().optional().describe('Series name: a cell ("C1") or literal text'),
  x: RangeArg.optional().describe("x values (scatter)"),
  type: z.enum(["column", "bar", "line", "area"]).optional().describe("Combo charts: draw this series differently"),
  secondary: z.boolean().optional().describe("Combo charts: use a right-hand value axis"),
});

export const ChartArgs = {
  sheet: SheetArg.describe("Sheet the chart is placed on (default: the sheet of the data)"),
  type: z.enum(["column", "bar", "line", "area", "pie", "donut", "scatter", "combo"]),
  data: RangeArg.optional().describe("Block with categories in the first column and one series per further column, names in the first row"),
  categories: RangeArg.optional().describe("Category labels (x axis) when series are given one by one"),
  series: z.array(Series).min(1).max(24).optional(),
  at: z.string().min(1).describe('Top-left cell of the chart, e.g. "F2"'),
  width: z.number().min(72).max(2000).default(480).describe("Points"),
  height: z.number().min(72).max(2000).default(288).describe("Points"),
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/).optional().describe('Stable id, the drawing object is named "kt:<id>"'),
  title: z.string().optional(),
  legend: z.boolean().optional(),
  labels: z.boolean().optional().describe("Value labels on the points"),
  stacked: z.boolean().optional(),
  numberFormat: z.string().optional().describe("Axis/label number format; default: the format of the first value cell"),
  secondaryNumberFormat: z.string().optional(),
  xTitle: z.string().optional(),
  yTitle: z.string().optional(),
  y2Title: z.string().optional(),
};

/** Column width / row height in points (column widths are in characters of the default font). */
function colWidthPt(book: Workbook, sheet: Sheet, c: number): number {
  const f = book.styles.font(0);
  const digit = textWidthPt("0", { family: f.name }, f.size);
  return sheet.columnWidth(c) * digit + 3.75;
}

function rowHeightPt(sheet: Sheet, r: number): number {
  const row = sheet.row(r, false);
  const ht = row?.getAttribute("ht");
  if (ht) return Number(ht);
  const dflt = kid(sheet.root, "sheetFormatPr")?.getAttribute("defaultRowHeight");
  return dflt ? Number(dflt) : 15;
}

/** Cell + offset (EMU) where a point distance from (r, c) ends. */
function endCell(book: Workbook, sheet: Sheet, r: number, c: number, w: number, h: number): { col: number; colOff: number; row: number; rowOff: number } {
  let col = c;
  let x = w;
  for (let guard = 0; guard < 500; guard++) {
    const cw = colWidthPt(book, sheet, col);
    if (x < cw) break;
    x -= cw;
    col++;
  }
  let row = r;
  let y = h;
  for (let guard = 0; guard < 2000; guard++) {
    const rh = rowHeightPt(sheet, row);
    if (y < rh) break;
    y -= rh;
    row++;
  }
  return { col, colOff: Math.round(x * EMU_PER_PT), row, rowOff: Math.round(y * EMU_PER_PT) };
}

function drawingPart(book: Workbook, sheet: Sheet): string {
  const pkg = book.package;
  const el = kid(sheet.root, "drawing");
  if (el) {
    const rel = pkg.getRel(sheet.part, el.getAttributeNS(NS.r, "id") ?? "");
    if (rel?.partName && pkg.hasPart(rel.partName)) return rel.partName;
  }
  const part = pkg.nextPartName("/xl/drawings/drawing%d.xml");
  pkg.addPart(part, xmlPart(`<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${NS.a}"/>`), CT.drawing);
  const rId = pkg.addRel(sheet.part, XREL.drawing, part);
  const d = mk(sheet.doc, "drawing");
  d.setAttributeNS(NS.r, "r:id", rId);
  insertOrdered(sheet.edit(), d, WORKSHEET_ORDER);
  return part;
}

function values(ev: Evaluator, sheet: Sheet, rect: Rect): (number | string | null)[] {
  const out: (number | string | null)[] = [];
  for (let r = rect.r1; r <= rect.r2; r++) {
    for (let c = rect.c1; c <= rect.c2; c++) {
      const v = computeCell(ev, sheet.name, r, c);
      out.push(v === undefined || v === null || typeof v === "boolean" || typeof v === "object" ? (typeof v === "boolean" ? Number(v) : null) : v);
    }
  }
  return out;
}

function chartPalette(book: Workbook): string[] {
  const d = book.designOrDefault();
  return [d.accent1, d.accent2, d.accent3, d.muted, mix(d.accent1, "#FFFFFF", 0.45), mix(d.accent2, "#FFFFFF", 0.45), mix(d.accent3, "#FFFFFF", 0.45), mix(d.muted, "#FFFFFF", 0.5)];
}

type Args = z.output<z.ZodObject<typeof ChartArgs>>;

export function addChart(book: Workbook, a: Args): { sheet: string; id: string; part: string; series: number } {
  const ev = new Evaluator(book);
  let categories: { ref: string; values: string[] } | undefined;
  const series: ChartSeriesSpec[] = [];
  let dataSheet: Sheet | null = null;
  let firstValue: { sheet: Sheet; r: number; c: number } | null = null;
  const text = (v: number | string | null) => (v === null ? "" : String(v));
  const nums = (vs: (number | string | null)[]) => vs.map((v) => (typeof v === "number" ? v : null));
  if (a.data) {
    const { sheet, rect } = book.range(a.data, a.sheet);
    dataSheet = sheet;
    if (rect.c2 <= rect.c1 && a.type !== "pie" && a.type !== "donut") throw new KontorError("invalid_range", "data needs a category column and at least one value column");
    if (rect.r2 <= rect.r1) throw new KontorError("invalid_range", "data needs a header row and at least one data row");
    const catRect = { r1: rect.r1 + 1, r2: rect.r2, c1: rect.c1, c2: rect.c1 };
    categories = { ref: qualified(sheet.name, catRect, true), values: values(ev, sheet, catRect).map(text) };
    for (let c = rect.c1 + 1; c <= rect.c2; c++) {
      const valRect = { r1: rect.r1 + 1, r2: rect.r2, c1: c, c2: c };
      const head = { r1: rect.r1, r2: rect.r1, c1: c, c2: c };
      series.push({ name: { ref: qualified(sheet.name, head, true), value: text(values(ev, sheet, head)[0] ?? null) }, values: { ref: qualified(sheet.name, valRect, true), values: nums(values(ev, sheet, valRect)) } });
    }
    firstValue = { sheet, r: rect.r1 + 1, c: rect.c1 + 1 };
  } else {
    if (!a.series) throw new KontorError("invalid_args", 'give "data" (a block with headers) or "series"');
    if (a.categories) {
      const { sheet, rect } = book.range(a.categories, a.sheet);
      dataSheet = sheet;
      categories = { ref: qualified(sheet.name, rect, true), values: values(ev, sheet, rect).map(text) };
    }
    a.series.forEach((s, i) => {
      const { sheet, rect } = book.range(s.values, a.sheet);
      dataSheet ??= sheet;
      firstValue ??= { sheet, r: rect.r1, c: rect.c1 };
      let name: ChartSeriesSpec["name"] = { value: s.name ?? `Series ${i + 1}` };
      if (s.name) {
        try {
          const n = book.range(s.name, sheet.name);
          if (n.rect.r1 === n.rect.r2 && n.rect.c1 === n.rect.c2) name = { ref: qualified(n.sheet.name, n.rect, true), value: text(values(ev, n.sheet, n.rect)[0] ?? null) };
        } catch {
          /* literal name */
        }
      }
      const spec: ChartSeriesSpec = { name, values: { ref: qualified(sheet.name, rect, true), values: nums(values(ev, sheet, rect)) } };
      if (s.x) {
        const x = book.range(s.x, sheet.name);
        spec.x = { ref: qualified(x.sheet.name, x.rect, true), values: nums(values(ev, x.sheet, x.rect)) };
      }
      if (s.type) spec.kind = s.type;
      if (s.secondary) spec.secondary = true;
      series.push(spec);
    });
  }
  const kind: ChartKind = a.type === "combo" ? "column" : a.type;
  if (a.type === "combo" && !series.some((s) => s.kind && s.kind !== "column")) {
    // A combo without explicit types: last series as a line on the secondary axis.
    const last = series[series.length - 1]!;
    if (series.length < 2) throw new KontorError("invalid_args", "a combo chart needs at least two series");
    last.kind = "line";
    last.secondary = a.series ? last.secondary : true;
  }
  if ((kind === "pie" || kind === "donut") && series.length !== 1) {
    if (series.length < 1) throw new KontorError("invalid_args", `a ${kind} chart needs one series`);
    throw new KontorError("invalid_args", `a ${kind} chart shows exactly one series, got ${series.length}`, "Pass a data block with one value column, or use a column chart.");
  }
  if (kind === "scatter" && !a.data) for (const s of series) if (!s.x) throw new KontorError("invalid_args", "scatter series need x values");
  if (kind === "scatter" && a.data && categories) {
    // In a data block the first column holds the x values.
    const xs = categories.values.map((v) => (v === "" ? null : Number(v)));
    for (const s of series) s.x = { ref: categories.ref, values: xs };
    categories = undefined;
  }
  const n = categories?.values.length;
  for (const s of series) if (n !== undefined && s.values.values.length !== n) throw new KontorError("invalid_args", `series "${s.name.value}" has ${s.values.values.length} values but there are ${n} categories`);

  const target = a.sheet !== undefined ? book.sheet(a.sheet) : dataSheet ?? book.sheet();
  const fmt = a.numberFormat ? book.formatCode(a.numberFormat) : firstValue ? book.styles.numFmtCode((firstValue as { sheet: Sheet; r: number; c: number }).sheet.styleAt(firstValue.r, firstValue.c)) : undefined;
  const xml = chartSpaceXml({
    kind,
    categories,
    series,
    title: a.title,
    legend: a.legend,
    labels: a.labels,
    stacked: a.stacked,
    numberFormat: fmt && fmt !== "General" ? fmt : undefined,
    secondaryNumberFormat: a.secondaryNumberFormat ? book.formatCode(a.secondaryNumberFormat) : undefined,
    axisTitles: { x: a.xTitle, y: a.yTitle, y2: a.y2Title },
    lang: book.meta("kontor.lang") ?? "en-US",
    fontSize: 9,
    titleSize: 12,
    // Explicit colors: LibreOffice and Google Sheets do not resolve theme colors in charts reliably.
    palette: chartPalette(book),
  });
  const pkg = book.package;
  const chartPart = pkg.nextPartName("/xl/charts/chart%d.xml");
  pkg.addPart(chartPart, xml, CT.chart);
  const drawing = drawingPart(book, target);
  const relId = pkg.addRel(drawing, XREL.chart, chartPart);
  const doc = pkg.editXml(drawing);
  const root = doc.documentElement!;
  const existing = Array.from(root.getElementsByTagNameNS(XDR, "cNvPr")) as XmlElement[];
  const shapeId = Math.max(1, ...existing.map((e) => Number(e.getAttribute("id")) || 0)) + 1;
  const id = a.id ?? `chart${shapeId - 1}`;
  if (existing.some((e) => e.getAttribute("name") === `kt:${id}`)) throw new KontorError("duplicate_id", `a drawing object kt:${id} exists on ${target.name}`);
  const { rect: at } = book.range(a.at, target.name);
  const end = endCell(book, target, at.r1, at.c1, a.width, a.height);
  const X = (name: string, attrs?: Record<string, string | number> | null, ...kids: (XmlElement | string)[]) => {
    const el = doc.createElementNS(XDR, `xdr:${name}`);
    for (const [k, v] of Object.entries(attrs ?? {})) el.setAttribute(k, String(v));
    for (const k of kids) el.appendChild(typeof k === "string" ? doc.createTextNode(k) : k);
    return el;
  };
  const A = (name: string, attrs: Record<string, string | number>) => {
    const el = doc.createElementNS(NS.a, `a:${name}`);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };
  const chartEl = doc.createElementNS(NS.c, "c:chart");
  chartEl.setAttributeNS(NS.xmlns, "xmlns:c", NS.c);
  chartEl.setAttributeNS(NS.xmlns, "xmlns:r", NS.r);
  chartEl.setAttributeNS(NS.r, "r:id", relId);
  const graphicData = doc.createElementNS(NS.a, "a:graphicData");
  graphicData.setAttribute("uri", CHART_URI);
  graphicData.appendChild(chartEl);
  const graphic = doc.createElementNS(NS.a, "a:graphic");
  graphic.appendChild(graphicData);
  const xfrm = X("xfrm", null, A("off", { x: 0, y: 0 }), A("ext", { cx: 0, cy: 0 }));
  const frame = X("graphicFrame", { macro: "" }, X("nvGraphicFramePr", null, X("cNvPr", { id: shapeId, name: `kt:${id}` }), X("cNvGraphicFramePr")), xfrm, graphic);
  const anchor = X(
    "twoCellAnchor",
    { editAs: "oneCell" },
    X("from", null, X("col", null, String(at.c1)), X("colOff", null, "0"), X("row", null, String(at.r1)), X("rowOff", null, "0")),
    X("to", null, X("col", null, String(end.col)), X("colOff", null, String(end.colOff)), X("row", null, String(end.row)), X("rowOff", null, String(end.rowOff))),
    frame,
    X("clientData"),
  );
  root.appendChild(anchor);
  return { sheet: target.name, id: `kt:${id}`, part: chartPart, series: series.length };
}

shiftHooks.push((book, sheet, axis, at, count) => {
  const pkg = book.package;
  const el = kid(sheet.root, "drawing");
  if (!el) return;
  const part = pkg.getRel(sheet.part, el.getAttributeNS(NS.r, "id") ?? "")?.partName;
  if (!part || !pkg.hasPart(part)) return;
  const doc = pkg.editXml(part);
  const tag = axis === "row" ? "row" : "col";
  for (const pos of [...Array.from(doc.getElementsByTagNameNS(XDR, "from")), ...Array.from(doc.getElementsByTagNameNS(XDR, "to"))] as XmlElement[]) {
    const cell = Array.from(pos.childNodes).find((n) => (n as XmlElement).localName === tag) as XmlElement | undefined;
    if (!cell) continue;
    const s = shiftSpan(Number(cell.textContent), Number(cell.textContent), at, count, 1048576);
    cell.textContent = String(s ? s[0] : Math.max(0, at));
  }
});

export const chartOps = [
  op({
    name: "chart.add",
    description:
      'Add a live chart (column, bar, line, area, pie, donut, scatter, combo) whose series point at workbook ranges. Easiest: "data" = a block with categories in the first column and series names in the first row. Placed at a cell with a size in points.',
    schema: z.strictObject(ChartArgs),
    apply(ctx, a) {
      const r = addChart(ctx.doc, a);
      return { sheet: r.sheet, id: r.id, series: r.series };
    },
  }),
];


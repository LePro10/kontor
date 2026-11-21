/**
 * Native charts (c:chartSpace) as figures: one inline drawing in its own paragraph, with an
 * optional numbered caption below. The data is written as literal values into the chart part, so
 * Word and LibreOffice draw it without an embedded workbook (Word's "Edit Data" is not available).
 * Style after spec-documents.md, section 6: no frame, few gridlines, one highlighted series in the
 * accent color and everything else in grey, axis text at the size of table text.
 */
import { chartSpaceXml, KontorError, mix, ptToEmu, type ChartKind } from "@kontor/core";
import { escAttr, fragmentOne, h, is } from "@kontor/opc";
import { captionParagraph, renumberCaptions } from "./captions.js";
import { place, placed, type PlaceOptions, type Placed } from "./content.js";
import type { Document } from "./document.js";
import { CHART_URI, WCT, WREL } from "./ns.js";
import { sectionAt } from "./sections.js";
import { resolveInsertion } from "./blocks.js";
import { applyParaProps, envFor } from "./text.js";

export interface ChartArgs extends PlaceOptions {
  type: "column" | "bar" | "line" | "area" | "pie" | "donut";
  categories: string[];
  series: { name: string; values: (number | null)[] }[];
  /** The series the figure is about, by name or 0-based index: accent color, the rest grey. */
  highlight?: string | number | undefined;
  legend?: boolean | undefined;
  labels?: boolean | undefined;
  stacked?: boolean | undefined;
  numberFormat?: string | undefined;
  axisTitles?: { x?: string | undefined; y?: string | undefined } | undefined;
  /** Width in points or as share of the text width ("100%" default, "50%"). */
  width?: number | string | undefined;
  /** Height in points (default: 45 % of the width). */
  height?: number | undefined;
  caption?: string | undefined;
  alt?: string | undefined;
}

export function addChart(doc: Document, a: ChartArgs, warn?: (message: string) => void): Placed & { width: number; height: number } {
  for (const s of a.series) {
    if (s.values.length !== a.categories.length) throw new KontorError("invalid_args", `series "${s.name}" has ${s.values.length} values for ${a.categories.length} categories`);
  }
  if (!a.alt) warn?.("the chart has no alt text; say in `alt` what it shows");
  const tokens = doc.tokens();
  const at = resolveInsertion(doc, a);
  const available = sectionAt(doc, at).columnWidth;
  const width = Math.min(available, typeof a.width === "string" ? (available * parseFloat(a.width)) / 100 : (a.width ?? available));
  const height = a.height ?? Math.round(width * 0.45);

  const p = tokens.palette;
  const grey = [mix(p.muted, p.bg, 0.45), mix(p.muted, p.bg, 0.7), mix(p.muted, p.bg, 0.2)];
  const n = a.type === "pie" || a.type === "donut" ? a.categories.length : a.series.length;
  const hi = typeof a.highlight === "string" ? a.series.findIndex((s) => s.name === a.highlight) : a.highlight;
  if (typeof a.highlight === "string" && hi === -1) throw new KontorError("invalid_args", `highlight: no series named "${a.highlight}"`);
  // With a highlight: one accent, the rest grey. Without: the accent, then the greys.
  const palette = Array.from({ length: n }, (_, i) => (hi === undefined ? (i === 0 ? p.accent1 : grey[(i - 1) % grey.length]!) : i === hi ? p.accent1 : grey[(i < hi ? i : i - 1) % grey.length]!));

  const xmlText = chartSpaceXml({
    kind: a.type as ChartKind,
    categories: { values: a.categories },
    series: a.series.map((s) => ({ name: { value: s.name }, values: { values: s.values } })),
    legend: a.legend,
    labels: a.labels,
    stacked: a.stacked,
    numberFormat: a.numberFormat,
    axisTitles: a.axisTitles,
    lang: doc.lang,
    fontSize: tokens.para.TableText.size,
    palette: palette.map((c) => (c.startsWith("#") ? c : "#" + c)),
  });
  // Lines without point markers: the shared writer draws circles, which read as decoration in print.
  const chartXml = a.type === "line" ? xmlText.replace(/<c:marker><c:symbol val="circle"\/>.*?<\/c:marker>/g, '<c:marker><c:symbol val="none"/></c:marker>') : xmlText;
  const pkg = doc.package;
  const dir = doc.mainPart.slice(0, doc.mainPart.lastIndexOf("/") + 1);
  const part = pkg.nextPartName(`${dir}charts/chart%d.xml`);
  pkg.addPart(part, chartXml, WCT.chart);
  const relId = pkg.addRel(doc.mainPart, WREL.chart, part);

  const { xml } = envFor(doc);
  const id = doc.nextDrawingId();
  const drawing = fragmentOne(
    xml,
    `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${ptToEmu(width)}" cy="${ptToEmu(height)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>` +
      `<wp:docPr id="${id}" name="Chart ${id}" descr="${escAttr(a.alt ?? "")}"/><wp:cNvGraphicFramePr/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="${CHART_URI}">` +
      `<c:chart xmlns:c="${CHART_URI}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${relId}"/></a:graphicData></a:graphic></wp:inline></w:drawing>`,
  );
  const para = h(xml, "w:p", null, h(xml, "w:r", null, drawing));
  applyParaProps(doc, para, { align: "left", keepNext: a.caption !== undefined ? true : undefined });
  const nodes = [para];
  if (a.caption !== undefined) nodes.push(captionParagraph(doc, "figure", a.caption));
  const el = place(doc, nodes, a);
  if (a.caption !== undefined) renumberCaptions(doc);
  return { ...placed(doc, is(el, "w:sdt") ? el : para), width, height };
}

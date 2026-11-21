/**
 * Native DrawingML charts (c:chartSpace) with the data embedded as an Excel workbook, so
 * "Edit Data" works in PowerPoint. The chart XML is written by hand in the element order of
 * the schema (CT_ChartSpace, CT_BarChart, ...): PowerPoint repairs charts whose children are
 * out of order. Colors and fonts reference the theme (schemeClr, +mn-lt) and therefore follow
 * deck.setTheme.
 */
import { z } from "zod";
import { KontorError, mix, ptToEmu } from "@kontor/core";
import { child, esc, escAttr, h, NS, OpcPackage, REL } from "@kontor/opc";
import { toShapeRef, type ShapeRef, type Slide } from "./deck.js";
import { nameForNewShape, type Box, type NameOptions } from "./shapes.js";
import { CT } from "./template.js";

export const CHART_URI = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const SHEET = "Sheet1";

export const ChartSchema = {
  type: z.enum(["column", "bar", "line", "pie", "donut"]),
  categories: z.array(z.string()).min(1).max(200).describe("Category labels (x axis, or slices of a pie)"),
  series: z
    .array(z.strictObject({ name: z.string(), values: z.array(z.number().finite()).describe("One number per category") }))
    .min(1)
    .max(12),
  title: z.string().optional().describe("Chart title inside the chart area; usually better: a slide title and no chart title"),
  legend: z.boolean().optional().describe("Default: shown for several series and for pie/donut"),
  labels: z.boolean().optional().describe("Show value labels on the data points (default false)"),
  stacked: z.boolean().optional().describe("Stack the series (column, bar, line)"),
  numberFormat: z.string().optional().describe('Excel number format for axis and labels, e.g. "0 %", "#,##0", "0.0"'),
  highlight: z
    .strictObject({ category: z.union([z.string(), z.number().int().min(0)]).optional(), series: z.union([z.string(), z.number().int().min(0)]).optional() })
    .optional()
    .describe("The one value or series the slide is about: it is drawn in the accent color, everything else in neutral grey. Category / series by label or 0-based index."),
  fontSize: z.number().min(6).max(40).optional().describe("Size of axis, legend and label text in points (default 12; archetypes pass the theme's small size)"),
};

export interface ChartOptions extends NameOptions {
  box: Box;
  type: "column" | "bar" | "line" | "pie" | "donut";
  categories: string[];
  series: { name: string; values: number[] }[];
  title?: string | undefined;
  legend?: boolean | undefined;
  labels?: boolean | undefined;
  stacked?: boolean | undefined;
  numberFormat?: string | undefined;
  highlight?: { category?: string | number | undefined; series?: string | number | undefined } | undefined;
  fontSize?: number | undefined;
}

// ── colors and text ─────────────────────────────────────────────────────────

/** Series colors in order: the three accents, then the muted text color, then darker accents. */
const PALETTE: readonly string[] = [
  `<a:schemeClr val="accent1"/>`,
  `<a:schemeClr val="accent2"/>`,
  `<a:schemeClr val="accent3"/>`,
  `<a:schemeClr val="tx2"/>`,
  `<a:schemeClr val="accent1"><a:lumMod val="60000"/></a:schemeClr>`,
  `<a:schemeClr val="accent2"><a:lumMod val="60000"/></a:schemeClr>`,
  `<a:schemeClr val="accent3"><a:lumMod val="60000"/></a:schemeClr>`,
  `<a:schemeClr val="tx2"><a:alpha val="55000"/></a:schemeClr>`,
];
const color = (i: number) => PALETTE[i % PALETTE.length]!;
/** One hue in four steps for unhighlighted multi-series charts, then the neutral. */
const STEPS: readonly string[] = [
  `<a:schemeClr val="accent1"/>`,
  `<a:schemeClr val="accent1"><a:alpha val="60000"/></a:schemeClr>`,
  `<a:schemeClr val="accent1"><a:alpha val="35000"/></a:schemeClr>`,
  `<a:schemeClr val="tx2"><a:alpha val="60000"/></a:schemeClr>`,
  `<a:schemeClr val="tx2"><a:alpha val="35000"/></a:schemeClr>`,
];
const NEUTRAL = [`<a:schemeClr val="tx2"><a:alpha val="45000"/></a:schemeClr>`, `<a:schemeClr val="tx2"><a:alpha val="28000"/></a:schemeClr>`, `<a:schemeClr val="tx2"><a:alpha val="65000"/></a:schemeClr>`];
const ACCENT = `<a:schemeClr val="accent1"/>`;
const solid = (c: string) => `<a:solidFill>${c}</a:solidFill>`;
const NO_LINE = `<a:ln><a:noFill/></a:ln>`;
const hair = (alpha: number) => `<a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="tx2"><a:alpha val="${alpha}"/></a:schemeClr></a:solidFill><a:round/></a:ln>`;

function txPr(sizePt: number, scheme: "tx1" | "tx2" | "bg1", bold = false): string {
  return `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(sizePt * 100)}" b="${bold ? 1 : 0}"><a:solidFill><a:schemeClr val="${scheme}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:pPr></a:p></c:txPr>`;
}

// ── cell references ─────────────────────────────────────────────────────────

export function columnLetter(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

const num = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(15))));

function strRef(formula: string, values: readonly string[]): string {
  const pts = values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("");
  return `<c:strRef><c:f>${formula}</c:f><c:strCache><c:ptCount val="${values.length}"/>${pts}</c:strCache></c:strRef>`;
}

function numRef(formula: string, values: readonly number[], format: string): string {
  const pts = values.map((v, i) => `<c:pt idx="${i}"><c:v>${num(v)}</c:v></c:pt>`).join("");
  return `<c:numRef><c:f>${formula}</c:f><c:numCache><c:formatCode>${esc(format)}</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numCache></c:numRef>`;
}

// ── chart part ──────────────────────────────────────────────────────────────

function dLbls(show: boolean, o: { format: string; pos?: string | undefined; size: number; percent?: boolean; inside?: boolean }): string {
  if (!show) return `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
  return (
    `<c:dLbls><c:numFmt formatCode="${escAttr(o.format)}" sourceLinked="0"/><c:spPr><a:noFill/>${NO_LINE}</c:spPr>${txPr(o.size, o.inside ? "bg1" : "tx1", !!o.inside)}` +
    (o.pos ? `<c:dLblPos val="${o.pos}"/>` : "") +
    `<c:showLegendKey val="0"/><c:showVal val="${o.percent ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${o.percent ? 1 : 0}"/><c:showBubbleSize val="0"/>` +
    (o.percent ? `<c:showLeaderLines val="0"/>` : "") +
    `</c:dLbls>`
  );
}

/**
 * Quiet tones as opaque colors mixed from the theme. LibreOffice applies the transparency of a series
 * to its highlighted data point as well, so the tones are not written as alpha values.
 */
export interface ChartTones {
  /** Greys for the series that step back behind the highlighted one. */
  neutral: readonly string[];
  /** One hue in steps for charts without a highlight, then greys. */
  steps: readonly string[];
}

export function chartTones(colors: { bg: string; muted: string; accent1: string }): ChartTones {
  const rgb = (hex: string) => `<a:srgbClr val="${hex.replace("#", "").toUpperCase()}"/>`;
  const m = (c: string, t: number) => rgb(mix(c, colors.bg, t));
  return {
    neutral: [m(colors.muted, 0.55), m(colors.muted, 0.72), m(colors.muted, 0.35)],
    steps: [`<a:schemeClr val="accent1"/>`, m(colors.accent1, 0.4), m(colors.accent1, 0.65), m(colors.muted, 0.4), m(colors.muted, 0.65)],
  };
}

const LCID: Record<string, string> = { de: "407", "de-AT": "C07", "de-CH": "807", fr: "40C", es: "C0A", it: "410", nl: "413", pt: "816", "pt-BR": "416" };

/** LibreOffice ignores c:lang for number formats; a locale tag makes it use the deck language's decimal mark. Format syntax stays en-US. */
export function localizedFormat(format: string, lang: string): string {
  if (format.includes("[$-")) return format;
  const id = LCID[lang] ?? LCID[lang.split("-")[0] ?? ""];
  return id ? `[$-${id}]${format}` : format;
}

export function chartXml(o: ChartOptions, lang: string, relId: string, tones: ChartTones = { neutral: NEUTRAL, steps: STEPS }): string {
  const { neutral, steps } = tones;
  const n = o.categories.length;
  const round = o.type === "pie" || o.type === "donut";
  const series = round ? o.series.slice(0, 1) : o.series;
  const rawFormat = o.numberFormat ?? "General";
  const format = localizedFormat(rawFormat, lang);
  const labels = o.labels ?? false;
  const stacked = !!o.stacked && !round;
  const legend = o.legend ?? (round || series.length > 1);
  const catRef = `<c:cat>${strRef(`${SHEET}!$A$2:$A$${n + 1}`, o.categories)}</c:cat>`;
  const fs = o.fontSize ?? 12;
  // Highlighting: the one thing the slide is about takes the accent, the rest steps back to grey.
  const hlSeries = o.highlight?.series === undefined ? -1 : typeof o.highlight.series === "number" ? o.highlight.series : series.findIndex((s) => s.name === o.highlight!.series);
  const hlCat = o.highlight?.category === undefined ? -1 : typeof o.highlight.category === "number" ? o.highlight.category : o.categories.indexOf(o.highlight.category);
  const highlighted = hlSeries >= 0 || hlCat >= 0;
  const seriesColor = (i: number): string => {
    if (!highlighted) return o.highlight ? ACCENT : series.length <= steps.length && !round ? steps[i]! : color(i);
    if (hlSeries >= 0) return i === hlSeries ? ACCENT : neutral[(i > hlSeries ? i - 1 : i) % neutral.length]!;
    return neutral[i % neutral.length]!;
  };
  const pointColor = (i: number, k: number): string | null => (hlCat >= 0 && k === hlCat && (hlSeries < 0 || hlSeries === i) ? ACCENT : null);

  const ser = series
    .map((s, i) => {
      const col = columnLetter(i + 1);
      const head = `<c:idx val="${i}"/><c:order val="${i}"/><c:tx>${strRef(`${SHEET}!$${col}$1`, [s.name])}</c:tx>`;
      const val = `<c:val>${numRef(`${SHEET}!$${col}$2:$${col}$${n + 1}`, s.values, rawFormat)}</c:val>`;
      if (o.type === "line") {
        const quiet = highlighted && hlSeries >= 0 && i !== hlSeries;
        const stroke = `<c:spPr><a:ln w="${quiet ? 19050 : 28575}" cap="rnd">${solid(seriesColor(i))}<a:round/></a:ln></c:spPr>`;
        const marker = quiet ? `<c:marker><c:symbol val="none"/></c:marker>` : `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${solid(seriesColor(i))}${NO_LINE}</c:spPr></c:marker>`;
        return `<c:ser>${head}${stroke}${marker}${catRef}${val}<c:smooth val="0"/></c:ser>`;
      }
      if (round) {
        // Slices are separated by a thin line in the slide background color.
        const gap = `<a:ln w="19050"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></a:ln>`;
        const slice = (k: number) => (hlCat >= 0 ? (k === hlCat ? ACCENT : neutral[(k > hlCat ? k - 1 : k) % neutral.length]!) : o.highlight || o.categories.length <= steps.length ? steps[k % steps.length]! : color(k));
        const points = o.categories.map((_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr>${solid(slice(k))}${gap}</c:spPr></c:dPt>`).join("");
        return `<c:ser>${head}${points}${catRef}${val}</c:ser>`;
      }
      const dPts = o.categories.map((_, k) => (pointColor(i, k) ? `<c:dPt><c:idx val="${k}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>${solid(pointColor(i, k)!)}${NO_LINE}</c:spPr></c:dPt>` : "")).join("");
      return `<c:ser>${head}<c:spPr>${solid(seriesColor(i))}${NO_LINE}</c:spPr><c:invertIfNegative val="0"/>${dPts}${catRef}${val}</c:ser>`;
    })
    .join("");

  const AX_CAT = 111111111;
  const AX_VAL = 222222222;
  const horizontal = o.type === "bar";
  const axes =
    // Horizontal bars list the categories top-down (as in the data); the value axis then has to cross at "max".
    `<c:catAx><c:axId val="${AX_CAT}"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "l" : "b"}"/>` +
    `<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:noFill/>${hair(60000)}</c:spPr>${txPr(fs, "tx2")}` +
    `<c:crossAx val="${AX_VAL}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
    `<c:valAx><c:axId val="${AX_VAL}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "b" : "l"}"/>` +
    `<c:majorGridlines><c:spPr>${hair(25000)}</c:spPr></c:majorGridlines><c:numFmt formatCode="${escAttr(format)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
    `<c:spPr><a:noFill/>${NO_LINE}</c:spPr>${txPr(fs, "tx2")}<c:crossAx val="${AX_CAT}"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;
  const axIds = `<c:axId val="${AX_CAT}"/><c:axId val="${AX_VAL}"/>`;

  let plot: string;
  if (o.type === "column" || o.type === "bar") {
    // Stacked bars cannot carry outside-end labels (PowerPoint rejects the combination).
    const lbl = dLbls(labels, { format, pos: stacked ? "ctr" : "outEnd", size: fs });
    plot =
      `<c:barChart><c:barDir val="${horizontal ? "bar" : "col"}"/><c:grouping val="${stacked ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${ser}${lbl}` +
      `<c:gapWidth val="${series.length > 1 && !stacked ? 90 : 60}"/>${stacked ? `<c:overlap val="100"/>` : series.length > 1 ? `<c:overlap val="-10"/>` : ""}${axIds}</c:barChart>${axes}`;
  } else if (o.type === "line") {
    plot = `<c:lineChart><c:grouping val="${stacked ? "stacked" : "standard"}"/><c:varyColors val="0"/>${ser}${dLbls(labels, { format, pos: "t", size: fs })}<c:marker val="1"/>${axIds}</c:lineChart>${axes}`;
  } else if (o.type === "pie") {
    plot = `<c:pieChart><c:varyColors val="1"/>${ser}${dLbls(labels, { format: localizedFormat(o.numberFormat ?? "0%", lang), pos: "inEnd", size: fs, percent: o.numberFormat === undefined, inside: true })}<c:firstSliceAng val="0"/></c:pieChart>`;
  } else {
    // Doughnut labels have no dLblPos at all in the schema. Labels sit on the slices, set in the background color.
    plot = `<c:doughnutChart><c:varyColors val="1"/>${ser}${dLbls(labels, { format: localizedFormat(o.numberFormat ?? "0%", lang), size: fs, percent: o.numberFormat === undefined, inside: true })}<c:firstSliceAng val="0"/><c:holeSize val="62"/></c:doughnutChart>`;
  }

  const title = o.title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1600" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:pPr><a:r><a:rPr lang="${escAttr(lang)}" sz="1600" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:rPr><a:t>${esc(o.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    : `<c:autoTitleDeleted val="1"/>`;
  const legendXml = legend ? `<c:legend><c:legendPos val="${round ? "r" : "b"}"/><c:overlay val="0"/>${txPr(fs, "tx2")}</c:legend>` : "";

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<c:chartSpace xmlns:c="${NS.c}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><c:date1904 val="0"/><c:lang val="${escAttr(lang)}"/><c:roundedCorners val="0"/>` +
    `<c:chart>${title}<c:plotArea><c:layout/>${plot}<c:spPr><a:noFill/>${NO_LINE}</c:spPr></c:plotArea>${legendXml}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr><a:noFill/>${NO_LINE}</c:spPr>${txPr(fs, "tx1")}<c:externalData r:id="${relId}"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`
  );
}

// ── embedded workbook ───────────────────────────────────────────────────────

/** A minimal but complete .xlsx: categories in column A, one series per column from B, names in row 1. */
export function chartWorkbook(o: Pick<ChartOptions, "categories" | "series">): Uint8Array {
  const X = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const decl = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
  const strings: string[] = [];
  const si = (s: string) => {
    let i = strings.indexOf(s);
    if (i < 0) i = strings.push(s) - 1;
    return i;
  };
  const str = (ref: string, s: string) => `<c r="${ref}" t="s"><v>${si(s)}</v></c>`;
  const rows: string[] = [];
  rows.push(`<row r="1">${str("A1", " ")}${o.series.map((s, i) => str(`${columnLetter(i + 1)}1`, s.name)).join("")}</row>`);
  o.categories.forEach((cat, r) => {
    const cells = o.series.map((s, i) => `<c r="${columnLetter(i + 1)}${r + 2}"><v>${num(s.values[r]!)}</v></c>`).join("");
    rows.push(`<row r="${r + 2}">${str(`A${r + 2}`, cat)}${cells}</row>`);
  });
  const lastCell = `${columnLetter(o.series.length)}${o.categories.length + 1}`;
  const sheet = `${decl}<worksheet xmlns="${X}"><dimension ref="A1:${lastCell}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="24" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData></worksheet>`;
  const shared = `${decl}<sst xmlns="${X}" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join("")}</sst>`;
  const styles = `${decl}<styleSheet xmlns="${X}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const workbook = `${decl}<workbook xmlns="${X}" xmlns:r="${NS.r}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="16000" windowHeight="9000"/></bookViews><sheets><sheet name="${SHEET}" sheetId="1" r:id="rId1"/></sheets></workbook>`;

  const pkg = OpcPackage.create();
  const ss = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  pkg.addPart("/xl/workbook.xml", workbook, `${ss}.sheet.main+xml`);
  pkg.addPart("/xl/worksheets/sheet1.xml", sheet, `${ss}.worksheet+xml`);
  pkg.addPart("/xl/styles.xml", styles, `${ss}.styles+xml`);
  pkg.addPart("/xl/sharedStrings.xml", shared, `${ss}.sharedStrings+xml`);
  pkg.addRel("/", REL.officeDocument, "/xl/workbook.xml", { id: "rId1" });
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  pkg.addRel("/xl/workbook.xml", `${rel}/worksheet`, "/xl/worksheets/sheet1.xml", { id: "rId1" });
  pkg.addRel("/xl/workbook.xml", `${rel}/styles`, "/xl/styles.xml", { id: "rId2" });
  pkg.addRel("/xl/workbook.xml", `${rel}/sharedStrings`, "/xl/sharedStrings.xml", { id: "rId3" });
  return pkg.save();
}

// ── public ──────────────────────────────────────────────────────────────────

export function addChart(slide: Slide, o: ChartOptions): ShapeRef & { id: string } {
  const n = o.categories.length;
  for (const s of o.series) {
    if (s.values.length !== n) {
      throw new KontorError("invalid_args", `series "${s.name}" has ${s.values.length} values but there are ${n} categories`, "Give every series exactly one value per category.");
    }
  }
  const round = o.type === "pie" || o.type === "donut";
  if (round && o.series.length !== 1) {
    throw new KontorError("invalid_args", `a ${o.type} chart shows exactly one series, got ${o.series.length}`, 'Pass one series, or use type "column" with "stacked": true to compare several.');
  }
  if (round && o.series[0]!.values.some((v) => v < 0)) throw new KontorError("invalid_args", `a ${o.type} chart cannot show negative values`);
  if (o.stacked && round) throw new KontorError("invalid_args", `"stacked" does not apply to ${o.type} charts`);

  const deck = slide.deck;
  const pkg = deck.package;
  const { name, id } = nameForNewShape(slide, "chart", o);

  const chartPart = pkg.nextPartName("/ppt/charts/chart%d.xml");
  const bookPart = pkg.nextPartName("/ppt/embeddings/Microsoft_Excel_Sheet%d.xlsx");
  pkg.addPart(bookPart, chartWorkbook(o), XLSX_TYPE, { asDefault: true });
  pkg.addPart(chartPart, chartXml(o, deck.lang, "rId1", chartTones(deck.theme().tokens.colors)), CT.chart);
  pkg.addRel(chartPart, REL.package, bookPart, { id: "rId1" });
  const rId = pkg.addRel(slide.part, REL.chart, chartPart);

  const root = slide.edit();
  const doc = root.ownerDocument!;
  const chartEl = doc.createElementNS(NS.c, "c:chart");
  // The serializer declares xmlns:c (and xmlns:r, if the slide root lacks it) on this element.
  chartEl.setAttributeNS(NS.r, "r:id", rId);
  const data = h(doc, "a:graphicData", { uri: CHART_URI });
  data.appendChild(chartEl);
  const frame = h(
    doc,
    "p:graphicFrame",
    null,
    h(doc, "p:nvGraphicFramePr", null, h(doc, "p:cNvPr", { id: slide.nextShapeId(), name }), h(doc, "p:cNvGraphicFramePr", null, h(doc, "a:graphicFrameLocks", { noGrp: 1 })), h(doc, "p:nvPr")),
    h(doc, "p:xfrm", null, h(doc, "a:off", { x: ptToEmu(o.box.x), y: ptToEmu(o.box.y) }), h(doc, "a:ext", { cx: ptToEmu(o.box.w), cy: ptToEmu(o.box.h) })),
    h(doc, "a:graphic", null, data),
  );
  const tree = slide.spTree;
  tree.insertBefore(frame, child(tree, "p:extLst"));
  return { ...toShapeRef(frame)!, id };
}

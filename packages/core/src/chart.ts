/**
 * Shared DrawingML chart writer (c:chartSpace) for pptx, xlsx and docx. Series point at cell
 * ranges (formula + cached values): in xlsx these are the workbook's own cells (a live chart),
 * in pptx/docx the embedded workbook. Elements follow the schema sequence (CT_ChartSpace,
 * CT_BarChart, …) because Office repairs charts whose children are out of order. Colors and
 * fonts reference the theme (schemeClr, +mn-lt), so charts follow the document theme.
 */

export type ChartKind = "column" | "bar" | "line" | "area" | "pie" | "donut" | "scatter";

export interface ChartRef<T> {
  /** Formula of the source range, e.g. Sheet1!$B$2:$B$13 (empty: literal values only). */
  ref?: string | undefined;
  values: readonly T[];
}

export interface ChartSeriesSpec {
  name: { ref?: string | undefined; value: string };
  values: ChartRef<number | null>;
  /** x values of a scatter series. */
  x?: ChartRef<number | null> | undefined;
  /** Combo charts: draw this series as another kind (column, bar, line, area). */
  kind?: ChartKind | undefined;
  /** Combo charts: plot this series against a secondary value axis on the right. */
  secondary?: boolean | undefined;
}

export interface ChartSpaceSpec {
  kind: ChartKind;
  categories?: ChartRef<string> | undefined;
  series: ChartSeriesSpec[];
  title?: string | undefined;
  legend?: boolean | undefined;
  labels?: boolean | undefined;
  stacked?: boolean | undefined;
  numberFormat?: string | undefined;
  secondaryNumberFormat?: string | undefined;
  axisTitles?: { x?: string | undefined; y?: string | undefined; y2?: string | undefined } | undefined;
  lang: string;
  /** Relationship id of an embedded workbook (pptx/docx), written as c:externalData. */
  externalDataRelId?: string | undefined;
  /** Axis/label/legend text size in points (default 12). */
  fontSize?: number | undefined;
  /** Title size in points (default 16). */
  titleSize?: number | undefined;
  /** Explicit series colors (hex); default: theme accents via schemeClr. */
  palette?: readonly string[] | undefined;
}

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escAttr(text: string): string {
  return esc(text).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;").replace(/\t/g, "&#9;");
}

const NS_C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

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
export const chartColor = (i: number): string => PALETTE[i % PALETTE.length]!;
const solid = (c: string) => `<a:solidFill>${c}</a:solidFill>`;
const NO_LINE = `<a:ln><a:noFill/></a:ln>`;
const hair = (alpha: number) => `<a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="tx2"><a:alpha val="${alpha}"/></a:schemeClr></a:solidFill><a:round/></a:ln>`;

function txPr(sizePt: number, scheme: "tx1" | "tx2" | "bg1", bold = false): string {
  return `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(sizePt * 100)}" b="${bold ? 1 : 0}"><a:solidFill><a:schemeClr val="${scheme}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
}

const num = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(15))));

function strRef(r: ChartRef<string>): string {
  const pts = r.values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("");
  const cache = `<c:ptCount val="${r.values.length}"/>${pts}`;
  return r.ref ? `<c:strRef><c:f>${esc(r.ref)}</c:f><c:strCache>${cache}</c:strCache></c:strRef>` : `<c:strLit>${cache}</c:strLit>`;
}

function numRef(r: ChartRef<number | null>, format: string): string {
  const pts = r.values.map((v, i) => (v === null || !Number.isFinite(v) ? "" : `<c:pt idx="${i}"><c:v>${num(v)}</c:v></c:pt>`)).join("");
  const cache = `<c:formatCode>${esc(format)}</c:formatCode><c:ptCount val="${r.values.length}"/>${pts}`;
  return r.ref ? `<c:numRef><c:f>${esc(r.ref)}</c:f><c:numCache>${cache}</c:numCache></c:numRef>` : `<c:numLit>${cache}</c:numLit>`;
}

function seriesName(s: ChartSeriesSpec): string {
  return s.name.ref ? `<c:tx>${strRef({ ref: s.name.ref, values: [s.name.value] })}</c:tx>` : `<c:tx><c:v>${esc(s.name.value)}</c:v></c:tx>`;
}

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

function richTitle(text: string, lang: string, sizePt: number, bold: boolean, scheme: "tx1" | "tx2", rot?: number): string {
  const sz = Math.round(sizePt * 100);
  const body = rot !== undefined ? `<a:bodyPr rot="${rot}" vert="horz"/>` : `<a:bodyPr/>`;
  return (
    `<c:title><c:tx><c:rich>${body}<a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="${bold ? 1 : 0}"><a:solidFill><a:schemeClr val="${scheme}"/></a:solidFill><a:latin typeface="${bold ? "+mj-lt" : "+mn-lt"}"/></a:defRPr></a:pPr>` +
    `<a:r><a:rPr lang="${escAttr(lang)}" sz="${sz}" b="${bold ? 1 : 0}"><a:solidFill><a:schemeClr val="${scheme}"/></a:solidFill><a:latin typeface="${bold ? "+mj-lt" : "+mn-lt"}"/></a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
  );
}

const AX_CAT = 111111111;
const AX_VAL = 222222222;
const AX_CAT2 = 333333333;
const AX_VAL2 = 444444444;

/** The chart part (c:chartSpace) for a spec. */
export function chartSpaceXml(o: ChartSpaceSpec): string {
  const size = o.fontSize ?? 12;
  const color = (i: number) => (o.palette?.length ? `<a:srgbClr val="${o.palette[i % o.palette.length]!.replace("#", "").toUpperCase()}"/>` : chartColor(i));
  const round = o.kind === "pie" || o.kind === "donut";
  const scatter = o.kind === "scatter";
  const allSeries = round ? o.series.slice(0, 1) : o.series;
  const format = o.numberFormat ?? "General";
  const labels = o.labels ?? false;
  const stacked = !!o.stacked && !round && !scatter;
  const legend = o.legend ?? (round || allSeries.length > 1);
  const catRef = o.categories ? `<c:cat>${strRef(o.categories)}</c:cat>` : "";

  const serXml = (s: ChartSeriesSpec, i: number, kind: ChartKind, fmt: string): string => {
    const head = `<c:idx val="${i}"/><c:order val="${i}"/>${seriesName(s)}`;
    const val = `<c:val>${numRef(s.values, fmt)}</c:val>`;
    if (kind === "line") {
      const stroke = `<c:spPr><a:ln w="28575" cap="rnd">${solid(color(i))}<a:round/></a:ln></c:spPr>`;
      const marker = `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${solid(color(i))}${NO_LINE}</c:spPr></c:marker>`;
      return `<c:ser>${head}${stroke}${marker}${catRef}${val}<c:smooth val="0"/></c:ser>`;
    }
    if (kind === "scatter") {
      const marker = `<c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr>${solid(color(i))}${NO_LINE}</c:spPr></c:marker>`;
      const x = s.x ? `<c:xVal>${numRef(s.x, "General")}</c:xVal>` : "";
      return `<c:ser>${head}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr>${marker}${x}<c:yVal>${numRef(s.values, fmt)}</c:yVal><c:smooth val="0"/></c:ser>`;
    }
    if (kind === "pie" || kind === "donut") {
      // Slices are separated by a thin line in the background color.
      const gap = `<a:ln w="19050"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></a:ln>`;
      const n = o.categories?.values.length ?? s.values.values.length;
      const points = Array.from({ length: n }, (_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr>${solid(color(k))}${gap}</c:spPr></c:dPt>`).join("");
      return `<c:ser>${head}${points}${catRef}${val}</c:ser>`;
    }
    if (kind === "area") return `<c:ser>${head}<c:spPr>${solid(color(i))}${NO_LINE}</c:spPr>${catRef}${val}</c:ser>`;
    return `<c:ser>${head}<c:spPr>${solid(color(i))}${NO_LINE}</c:spPr><c:invertIfNegative val="0"/>${catRef}${val}</c:ser>`;
  };

  const horizontal = o.kind === "bar";
  const catAx = (id: number, cross: number, del: boolean, title?: string) =>
    // Horizontal bars list the categories top-down (as in the data); the value axis then has to cross at "max".
    `<c:catAx><c:axId val="${id}"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="${del ? 1 : 0}"/><c:axPos val="${horizontal ? "l" : "b"}"/>` +
    (title ? richTitle(title, o.lang, size, false, "tx2") : "") +
    `<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:noFill/>${hair(60000)}</c:spPr>${txPr(size, "tx2")}` +
    `<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
  const valAx = (id: number, cross: number, o2: { pos: string; grid: boolean; crosses: string; fmt: string; title?: string | undefined; between?: string; del?: boolean }) =>
    `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${o2.del ? 1 : 0}"/><c:axPos val="${o2.pos}"/>` +
    (o2.grid ? `<c:majorGridlines><c:spPr>${hair(25000)}</c:spPr></c:majorGridlines>` : "") +
    (o2.title ? richTitle(o2.title, o.lang, size, false, "tx2", o2.pos === "l" || o2.pos === "r" ? -5400000 : undefined) : "") +
    `<c:numFmt formatCode="${escAttr(o2.fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
    `<c:spPr><a:noFill/>${NO_LINE}</c:spPr>${txPr(size, "tx2")}<c:crossAx val="${cross}"/><c:crosses val="${o2.crosses}"/>${o2.between !== undefined ? `<c:crossBetween val="${o2.between}"/>` : ""}</c:valAx>`;

  // Group series by (kind, axis) for combo charts; a plain chart is one group.
  const groups: { kind: ChartKind; secondary: boolean; series: { s: ChartSeriesSpec; i: number }[] }[] = [];
  allSeries.forEach((s, i) => {
    const kind = round || scatter ? o.kind : (s.kind ?? o.kind);
    const secondary = !round && !scatter && !!s.secondary;
    let g = groups.find((x) => x.kind === kind && x.secondary === secondary);
    if (!g) groups.push((g = { kind, secondary, series: [] }));
    g.series.push({ s, i });
  });
  const hasSecondary = groups.some((g) => g.secondary);
  const secFormat = o.secondaryNumberFormat ?? format;

  const plots = groups.map((g) => {
    const fmt = g.secondary ? secFormat : format;
    const ser = g.series.map(({ s, i }) => serXml(s, i, g.kind, fmt)).join("");
    const axIds = g.secondary ? `<c:axId val="${AX_CAT2}"/><c:axId val="${AX_VAL2}"/>` : `<c:axId val="${AX_CAT}"/><c:axId val="${AX_VAL}"/>`;
    const n = g.series.length;
    switch (g.kind) {
      case "column":
      case "bar": {
        // Stacked bars cannot carry outside-end labels (PowerPoint rejects the combination).
        const lbl = dLbls(labels, { format: fmt, pos: stacked ? "ctr" : "outEnd", size });
        const dir = o.kind === "bar" ? "bar" : g.kind === "bar" ? "bar" : "col";
        return (
          `<c:barChart><c:barDir val="${dir}"/><c:grouping val="${stacked ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${ser}${lbl}` +
          `<c:gapWidth val="${n > 1 && !stacked ? 90 : 60}"/>${stacked ? `<c:overlap val="100"/>` : n > 1 ? `<c:overlap val="-10"/>` : ""}${axIds}</c:barChart>`
        );
      }
      case "line":
        return `<c:lineChart><c:grouping val="${stacked ? "stacked" : "standard"}"/><c:varyColors val="0"/>${ser}${dLbls(labels, { format: fmt, pos: "t", size })}<c:marker val="1"/>${axIds}</c:lineChart>`;
      case "area":
        return `<c:areaChart><c:grouping val="${stacked ? "stacked" : "standard"}"/><c:varyColors val="0"/>${ser}${dLbls(labels, { format: fmt, size })}${axIds}</c:areaChart>`;
      case "scatter":
        return `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${ser}${dLbls(labels, { format: fmt, pos: "t", size })}${axIds}</c:scatterChart>`;
      case "pie":
        return `<c:pieChart><c:varyColors val="1"/>${ser}${dLbls(labels, { format: o.numberFormat ?? "0%", pos: "inEnd", size, percent: o.numberFormat === undefined, inside: true })}<c:firstSliceAng val="0"/></c:pieChart>`;
      default:
        // Doughnut labels have no dLblPos in the schema. Labels sit on the slices, set in the background color.
        return `<c:doughnutChart><c:varyColors val="1"/>${ser}${dLbls(labels, { format: o.numberFormat ?? "0%", size, percent: o.numberFormat === undefined, inside: true })}<c:firstSliceAng val="0"/><c:holeSize val="62"/></c:doughnutChart>`;
    }
  });

  let axes = "";
  const t = o.axisTitles ?? {};
  if (scatter) {
    axes =
      valAx(AX_CAT, AX_VAL, { pos: "b", grid: false, crosses: "autoZero", fmt: "General", title: t.x, between: "midCat" }) +
      valAx(AX_VAL, AX_CAT, { pos: "l", grid: true, crosses: "autoZero", fmt: format, title: t.y, between: "midCat" });
  } else if (!round) {
    axes = catAx(AX_CAT, AX_VAL, false, t.x) + valAx(AX_VAL, AX_CAT, { pos: horizontal ? "b" : "l", grid: true, crosses: horizontal ? "max" : "autoZero", fmt: format, title: t.y, between: "between" });
    if (hasSecondary) axes += catAx(AX_CAT2, AX_VAL2, true) + valAx(AX_VAL2, AX_CAT2, { pos: "r", grid: false, crosses: "max", fmt: secFormat, title: t.y2, between: "between" });
  }

  const title = o.title ? `${richTitle(o.title, o.lang, o.titleSize ?? 16, true, "tx1")}<c:autoTitleDeleted val="0"/>` : `<c:autoTitleDeleted val="1"/>`;
  const legendXml = legend ? `<c:legend><c:legendPos val="${round ? "r" : "b"}"/><c:overlay val="0"/>${txPr(size, "tx2")}</c:legend>` : "";
  const external = o.externalDataRelId ? `<c:externalData r:id="${o.externalDataRelId}"><c:autoUpdate val="0"/></c:externalData>` : "";

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:date1904 val="0"/><c:lang val="${escAttr(o.lang)}"/><c:roundedCorners val="0"/>` +
    `<c:chart>${title}<c:plotArea><c:layout/>${plots.join("")}${axes}<c:spPr><a:noFill/>${NO_LINE}</c:spPr></c:plotArea>${legendXml}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr><a:noFill/>${NO_LINE}</c:spPr>${txPr(size, "tx1")}${external}</c:chartSpace>`
  );
}

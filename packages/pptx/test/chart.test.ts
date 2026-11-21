import { describe, expect, it } from "vitest";
import { child, children, descendants, OpcPackage, parseXml, REL, select, type XmlElement } from "@kontor/opc";
import { Deck, inspectDeck, lintDeck, viewShapes } from "../src/index.js";
import { chartWorkbook, columnLetter } from "../src/chart.js";
import { deckWith, fails, reopen, run } from "./helpers.js";

const DATA = { categories: ["Q1", "Q2", "Q3"], series: [{ name: "North", values: [10, 12.5, -3] }, { name: "South & East", values: [7, 8, 9] }] };
const add = (extra: Record<string, unknown> = {}) => ({ op: "chart.add", id: "sales", x: 80, y: 120, w: 800, h: 360, type: "column", ...DATA, ...extra });
const withChart = (extra: Record<string, unknown> = {}) => deckWith([{ op: "slide.add", layout: "blank", key: "c" }, add(extra)]);

function chartOf(deck: Deck, id = "sales", slideRef?: number) {
  const { slide, shape } = deck.resolveShape(slideRef === undefined ? { id } : { id, slide: slideRef });
  const ref = descendants(shape.el, "c:chart")[0]!;
  const part = deck.package.getRel(slide.part, ref.getAttribute("r:id")!)!.partName!;
  const root = deck.package.getXml(part).documentElement as unknown as XmlElement;
  return { slide, shape, part, root, plot: select(root, "c:chart/c:plotArea")[0]! };
}
const names = (el: XmlElement) => children(el).map((e) => e.nodeName);
const val = (el: XmlElement, path: string) => select(el, path)[0]?.getAttribute("val");

describe("chart.add", () => {
  it("adds a graphic frame, a chart part and an embedded workbook, wired by relationships", () => {
    const deck = withChart();
    const { slide, shape, part } = chartOf(deck);
    expect(shape.kind).toBe("graphicFrame");
    expect(shape.name).toBe("kt:sales");
    expect(select(shape.el, "a:graphic/a:graphicData")[0]!.getAttribute("uri")).toBe("http://schemas.openxmlformats.org/drawingml/2006/chart");
    expect(select(shape.el, "p:xfrm/a:off")[0]!.getAttribute("x")).toBe(String(80 * 12700));
    expect(part).toBe("/ppt/charts/chart1.xml");
    const pkg = deck.package;
    expect(pkg.contentTypeOf(part)).toBe("application/vnd.openxmlformats-officedocument.drawingml.chart+xml");
    expect(pkg.relsByType(slide.part, REL.chart)).toHaveLength(1);
    const book = pkg.relsByType(part, REL.package)[0]!;
    expect(book.partName).toBe("/ppt/embeddings/Microsoft_Excel_Sheet1.xlsx");
    expect(pkg.contentTypeOf(book.partName!)).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    // c:externalData points at that relationship.
    expect(select(chartOf(deck).root, "c:externalData")[0]!.getAttribute("r:id")).toBe(book.id);
    const view = viewShapes(slide).find((v) => v.ref.id === "kt:sales")!;
    expect(view.type).toBe("chart");
    expect(view.box).toEqual({ x: 80, y: 120, w: 800, h: 360 });
    expect(lintDeck(deck).filter((f) => f.severity === "error")).toEqual([]);
    expect(JSON.stringify(inspectDeck(deck))).toContain('"type":"chart"');
  });

  it("writes chartSpace children in schema order (out-of-order charts trigger a repair)", () => {
    const { root, plot } = chartOf(withChart({ title: "Sales", legend: true, labels: true }));
    expect(names(root)).toEqual(["c:date1904", "c:lang", "c:roundedCorners", "c:chart", "c:spPr", "c:txPr", "c:externalData"]);
    expect(names(child(root, "c:chart")!)).toEqual(["c:title", "c:autoTitleDeleted", "c:plotArea", "c:legend", "c:plotVisOnly", "c:dispBlanksAs"]);
    expect(names(plot)).toEqual(["c:layout", "c:barChart", "c:catAx", "c:valAx", "c:spPr"]);
    const bar = child(plot, "c:barChart")!;
    expect(names(bar)).toEqual(["c:barDir", "c:grouping", "c:varyColors", "c:ser", "c:ser", "c:dLbls", "c:gapWidth", "c:overlap", "c:axId", "c:axId"]);
    expect(names(children(bar, "c:ser")[0]!)).toEqual(["c:idx", "c:order", "c:tx", "c:spPr", "c:invertIfNegative", "c:cat", "c:val"]);
    expect(names(child(plot, "c:catAx")!)).toEqual(["c:axId", "c:scaling", "c:delete", "c:axPos", "c:numFmt", "c:majorTickMark", "c:minorTickMark", "c:tickLblPos", "c:spPr", "c:txPr", "c:crossAx", "c:crosses", "c:auto", "c:lblAlgn", "c:lblOffset", "c:noMultiLvlLbl"]);
    expect(names(child(plot, "c:valAx")!)).toEqual(["c:axId", "c:scaling", "c:delete", "c:axPos", "c:majorGridlines", "c:numFmt", "c:majorTickMark", "c:minorTickMark", "c:tickLblPos", "c:spPr", "c:txPr", "c:crossAx", "c:crosses", "c:crossBetween"]);
    expect(names(child(bar, "c:dLbls")!).slice(0, 4)).toEqual(["c:numFmt", "c:spPr", "c:txPr", "c:dLblPos"]);
    // The two axes reference each other and the chart references both.
    const ids = children(bar, "c:axId").map((a) => a.getAttribute("val"));
    expect(val(plot, "c:catAx/c:axId")).toBe(ids[0]);
    expect(val(plot, "c:valAx/c:axId")).toBe(ids[1]);
    expect(val(plot, "c:catAx/c:crossAx")).toBe(ids[1]);
    expect(val(plot, "c:valAx/c:crossAx")).toBe(ids[0]);
    expect(val(root, "c:roundedCorners")).toBe("0");
    expect(select(root, "c:chart/c:title")[0]!.textContent).toBe("Sales");
  });

  it("caches the data in the chart and references the matching worksheet cells", () => {
    const { plot } = chartOf(withChart());
    const [north, south] = select(plot, "c:barChart/c:ser");
    expect(select(north!, "c:tx/c:strRef/c:f")[0]!.textContent).toBe("Sheet1!$B$1");
    expect(select(north!, "c:cat/c:strRef/c:f")[0]!.textContent).toBe("Sheet1!$A$2:$A$4");
    expect(select(north!, "c:val/c:numRef/c:f")[0]!.textContent).toBe("Sheet1!$B$2:$B$4");
    expect(select(south!, "c:val/c:numRef/c:f")[0]!.textContent).toBe("Sheet1!$C$2:$C$4");
    expect(select(north!, "c:val/c:numRef/c:numCache/c:pt/c:v").map((v) => v.textContent)).toEqual(["10", "12.5", "-3"]);
    expect(select(north!, "c:cat/c:strRef/c:strCache/c:pt/c:v").map((v) => v.textContent)).toEqual(["Q1", "Q2", "Q3"]);
    expect(select(south!, "c:tx/c:strRef/c:strCache/c:pt/c:v")[0]!.textContent).toBe("South & East");
    expect(val(north!, "c:val/c:numRef/c:numCache/c:ptCount")).toBe("3");
    // The first series takes the theme accent (deck.setTheme recolors it); further series are opaque mixed theme tones.
    expect(select(north!, "c:spPr/a:solidFill/a:schemeClr")[0]!.getAttribute("val")).toBe("accent1");
    expect(select(south!, "c:spPr/a:solidFill/a:srgbClr")[0]!.getAttribute("val")).toMatch(/^[0-9A-F]{6}$/);
    expect(select(south!, "c:spPr/a:solidFill/a:srgbClr/a:alpha")).toHaveLength(0);
  });

  it("embeds a real workbook with the same numbers", () => {
    const deck = withChart();
    const book = OpcPackage.open(deck.package.getBytes("/ppt/embeddings/Microsoft_Excel_Sheet1.xlsx"));
    expect(book.partNames()).toEqual(expect.arrayContaining(["/xl/workbook.xml", "/xl/worksheets/sheet1.xml", "/xl/styles.xml", "/xl/sharedStrings.xml"]));
    expect(book.contentTypeOf("/xl/workbook.xml")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml");
    expect(book.getRels("/")[0]!.partName).toBe("/xl/workbook.xml");
    const decode = (p: string) => parseXml(new TextDecoder().decode(book.getBytes(p))).documentElement as unknown as XmlElement;
    const strings = Array.from(decode("/xl/sharedStrings.xml").getElementsByTagName("t")).map((t) => t.textContent);
    const cells = new Map<string, string>();
    for (const c of Array.from(decode("/xl/worksheets/sheet1.xml").getElementsByTagName("c"))) {
      const v = c.getElementsByTagName("v")[0]!.textContent!;
      cells.set(c.getAttribute("r")!, c.getAttribute("t") === "s" ? strings[Number(v)]! : v);
    }
    expect(cells.get("B1")).toBe("North");
    expect(cells.get("C1")).toBe("South & East");
    expect(["A2", "A3", "A4"].map((r) => cells.get(r))).toEqual(["Q1", "Q2", "Q3"]);
    expect(["B2", "B3", "B4"].map((r) => cells.get(r))).toEqual(["10", "12.5", "-3"]);
    expect(["C2", "C3", "C4"].map((r) => cells.get(r))).toEqual(["7", "8", "9"]);
    expect(decode("/xl/workbook.xml").getElementsByTagName("sheet")[0]!.getAttribute("name")).toBe("Sheet1");
    // Deterministic output: same data, same bytes.
    expect(Buffer.from(chartWorkbook(DATA)).equals(Buffer.from(chartWorkbook(DATA)))).toBe(true);
    expect([0, 25, 26, 27, 701, 702].map(columnLetter)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });

  it("bar charts are horizontal and list categories top-down", () => {
    const { plot } = chartOf(withChart({ type: "bar", stacked: true, labels: true }));
    expect(val(plot, "c:barChart/c:barDir")).toBe("bar");
    expect(val(plot, "c:barChart/c:grouping")).toBe("stacked");
    expect(val(plot, "c:barChart/c:overlap")).toBe("100");
    // Outside-end labels are invalid on stacked bars.
    expect(val(plot, "c:barChart/c:dLbls/c:dLblPos")).toBe("ctr");
    expect(val(plot, "c:catAx/c:scaling/c:orientation")).toBe("maxMin");
    expect(val(plot, "c:catAx/c:axPos")).toBe("l");
    expect(val(plot, "c:valAx/c:axPos")).toBe("b");
    expect(val(plot, "c:valAx/c:crosses")).toBe("max");
    expect(val(chartOf(withChart()).plot, "c:barChart/c:dLbls/c:showVal")).toBe("0");
  });

  it("line charts have markers and the series order of the schema", () => {
    const { plot } = chartOf(withChart({ type: "line", numberFormat: "0.0", labels: true }));
    const line = child(plot, "c:lineChart")!;
    expect(names(line)).toEqual(["c:grouping", "c:varyColors", "c:ser", "c:ser", "c:dLbls", "c:marker", "c:axId", "c:axId"]);
    expect(names(children(line, "c:ser")[0]!)).toEqual(["c:idx", "c:order", "c:tx", "c:spPr", "c:marker", "c:cat", "c:val", "c:smooth"]);
    expect(val(line, "c:grouping")).toBe("standard");
    expect(select(plot, "c:valAx/c:numFmt")[0]!.getAttribute("formatCode")).toBe("0.0");
    expect(select(line, "c:ser/c:val/c:numRef/c:numCache/c:formatCode")[0]!.textContent).toBe("0.0");
    expect(val(line, "c:dLbls/c:dLblPos")).toBe("t");
  });

  it("pie and donut take one series, color each slice and have no axes", () => {
    const one = { series: [{ name: "Share", values: [50, 30, 20] }] };
    const pie = chartOf(withChart({ type: "pie", ...one, labels: true })).plot;
    expect(names(pie)).toEqual(["c:layout", "c:pieChart", "c:spPr"]);
    expect(names(child(pie, "c:pieChart")!)).toEqual(["c:varyColors", "c:ser", "c:dLbls", "c:firstSliceAng"]);
    expect(select(pie, "c:pieChart/c:ser/c:dPt")).toHaveLength(3);
    expect(select(pie, "c:pieChart/c:ser/c:dPt/c:spPr/a:solidFill/a:schemeClr").map((c) => c.getAttribute("val"))).toEqual(["accent1"]);
    // the other slices are opaque mixed tones, all different
    const tones = select(pie, "c:pieChart/c:ser/c:dPt/c:spPr/a:solidFill/a:srgbClr").map((c) => c.getAttribute("val"));
    expect(tones).toHaveLength(2);
    expect(new Set(tones).size).toBe(2);
    expect(val(pie, "c:pieChart/c:dLbls/c:showPercent")).toBe("1");
    const donutDeck = withChart({ type: "donut", ...one, labels: true });
    const donut = chartOf(donutDeck).plot;
    expect(names(child(donut, "c:doughnutChart")!)).toEqual(["c:varyColors", "c:ser", "c:dLbls", "c:firstSliceAng", "c:holeSize"]);
    // The schema has no label position for doughnut charts.
    expect(select(donut, "c:doughnutChart/c:dLbls/c:dLblPos")).toHaveLength(0);
    // Legend defaults: on for round charts and several series, off for a single series.
    expect(select(chartOf(donutDeck).root, "c:chart/c:legend")).toHaveLength(1);
    expect(select(chartOf(withChart({ series: one.series })).root, "c:chart/c:legend")).toHaveLength(0);
    expect(val(chartOf(withChart({ series: one.series })).root, "c:chart/c:autoTitleDeleted")).toBe("1");
  });

  it("rejects inconsistent data with a precise message", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank" }]);
    expect(fails(deck, [add({ series: [{ name: "North", values: [1, 2] }] })]).message).toContain('series "North" has 2 values but there are 3 categories');
    expect(fails(deck, [add({ type: "pie" })]).message).toContain("exactly one series, got 2");
    expect(fails(deck, [add({ type: "donut", series: [{ name: "x", values: [1, -2, 3] }] })]).message).toContain("negative");
    expect(fails(deck, [add({ type: "radar" })]).code).toBe("invalid_args");
    expect(fails(deck, [{ ...add(), x: undefined, w: undefined }]).code).toBeTruthy();
    expect(deck.package.partNames().some((p) => p.startsWith("/ppt/charts/") || p.startsWith("/ppt/embeddings/"))).toBe(false);
  });

  it("survives reopen, can be moved, duplicated with its own data, and is removed with its parts", () => {
    const deck = reopen(withChart());
    run(deck, [{ op: "shape.update", id: "sales", x: 100, y: 100, w: 600, h: 300 }]);
    expect(viewShapes(deck.slide(1)).find((v) => v.ref.id === "kt:sales")!.box).toEqual({ x: 100, y: 100, w: 600, h: 300 });

    run(deck, [{ op: "slide.duplicate", slide: 1, key: "copy" }, { op: "chart.add", slide: 1, id: "second", x: 80, y: 420, w: 300, h: 100, type: "line", ...DATA }]);
    const charts = () => deck.package.partNames().filter((p) => /^\/ppt\/charts\/chart\d+\.xml$/.test(p)).sort();
    const books = () => deck.package.partNames().filter((p) => p.startsWith("/ppt/embeddings/")).sort();
    expect(charts()).toHaveLength(3);
    expect(books()).toHaveLength(3);
    expect(new Set([chartOf(deck, "second").part, chartOf(deck, "sales", 1).part, chartOf(deck, "sales", 2).part]).size).toBe(3);

    run(deck, [{ op: "shape.remove", slide: 1, id: "sales" }]);
    expect(charts()).toHaveLength(2);
    expect(books()).toHaveLength(2);
    run(deck, [{ op: "slide.remove", slide: "copy" }, { op: "shape.remove", id: "second" }]);
    expect(charts()).toEqual([]);
    expect(books()).toEqual([]);
    const saved = reopen(deck);
    expect(saved.slides()).toHaveLength(1);
  });
});

describe("chart language", () => {
  it("writes the deck language into c:lang and no hard-coded en-US", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank", key: "c" }, add()], { lang: "de-DE" });
    const { root } = chartOf(deck);
    expect(select(root, "c:lang")[0]!.getAttribute("val")).toBe("de-DE");
    expect(descendants(root, "a:endParaRPr").some((e) => e.getAttribute("lang") === "en-US")).toBe(false);
  });
});

describe("localized chart number formats", () => {
  it("adds a locale tag to label formats for de-DE only", async () => {
    const { localizedFormat } = await import("../src/chart.js");
    expect(localizedFormat("General", "de-DE")).toBe("[$-407]General");
    expect(localizedFormat("0.00", "de-AT")).toBe("[$-C07]0.00");
    expect(localizedFormat("0.00", "en-US")).toBe("0.00");
    expect(localizedFormat("[$-409]0.0", "de-DE")).toBe("[$-409]0.0");
  });
});

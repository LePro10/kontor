/** XML templates for new workbooks and new parts. */
import { escAttr, esc, NS, OpcPackage, REL, xmlPart } from "@kontor/opc";
import { schemeOf, type BookDesign } from "./design.js";
import { baseStylesXml } from "./styles.js";
import { X } from "./sml.js";

const SS = "application/vnd.openxmlformats-officedocument.spreadsheetml";
export const CT = {
  workbook: `${SS}.sheet.main+xml`,
  workbookMacro: "application/vnd.ms-excel.sheet.macroEnabled.main+xml",
  worksheet: `${SS}.worksheet+xml`,
  styles: `${SS}.styles+xml`,
  sharedStrings: `${SS}.sharedStrings+xml`,
  table: `${SS}.table+xml`,
  comments: `${SS}.comments+xml`,
  drawing: "application/vnd.openxmlformats-officedocument.drawing+xml",
  chart: "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
  theme: "application/vnd.openxmlformats-officedocument.theme+xml",
  vml: "application/vnd.openxmlformats-officedocument.vmlDrawing",
  threadedComments: "application/vnd.ms-excel.threadedcomments+xml",
  persons: "application/vnd.ms-excel.person+xml",
  core: "application/vnd.openxmlformats-package.core-properties+xml",
  app: "application/vnd.openxmlformats-officedocument.extended-properties+xml",
  custom: "application/vnd.openxmlformats-officedocument.custom-properties+xml",
} as const;

const RT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const XREL = {
  worksheet: `${RT}/worksheet`,
  styles: `${RT}/styles`,
  sharedStrings: `${RT}/sharedStrings`,
  theme: REL.theme,
  table: `${RT}/table`,
  comments: `${RT}/comments`,
  drawing: `${RT}/drawing`,
  chart: REL.chart,
  vml: `${RT}/vmlDrawing`,
  calcChain: `${RT}/calcChain`,
  threadedComment: "http://schemas.microsoft.com/office/2017/10/relationships/threadedComment",
  person: "http://schemas.microsoft.com/office/2017/10/relationships/person",
} as const;

export function worksheetXml(opts: { selected?: boolean } = {}): string {
  return xmlPart(
    `<worksheet xmlns="${X}" xmlns:r="${NS.r}"><dimension ref="A1"/><sheetViews><sheetView ${opts.selected ? 'tabSelected="1" ' : ""}workbookViewId="0"/></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="15"/><sheetData/><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`,
  );
}

export function themeXml(d: BookDesign): string {
  const colors = schemeOf(d);
  const slots = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
  const clr = slots.map((s) => (s === "dk1" || s === "lt1" ? `<a:${s}><a:srgbClr val="${colors[s]}"/></a:${s}>` : `<a:${s}><a:srgbClr val="${colors[s]}"/></a:${s}>`)).join("");
  const font = (tag: string, face: string) => `<a:${tag}><a:latin typeface="${escAttr(face)}"/><a:ea typeface=""/><a:cs typeface=""/></a:${tag}>`;
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${fill}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  return xmlPart(
    `<a:theme xmlns:a="${NS.a}" name="Kontor ${escAttr(d.theme.label)}"><a:themeElements><a:clrScheme name="Kontor ${escAttr(d.theme.label)}">${clr}</a:clrScheme>` +
      `<a:fontScheme name="Kontor ${escAttr(d.theme.label)}">${font("majorFont", d.headingFont)}${font("minorFont", d.font)}</a:fontScheme>` +
      `<a:fmtScheme name="Kontor"><a:fillStyleLst>${fill}${fill}${fill}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst>` +
      `<a:effectStyleLst>${effect}${effect}${effect}</a:effectStyleLst><a:bgFillStyleLst>${fill}${fill}${fill}</a:bgFillStyleLst></a:fmtScheme>` +
      `</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`,
  );
}

export function customPropsXml(props: Record<string, string>): string {
  const items = Object.entries(props)
    .map(([k, v], i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${escAttr(k)}"><vt:lpwstr>${esc(v)}</vt:lpwstr></property>`)
    .join("");
  return xmlPart(`<Properties xmlns="${NS.cust}" xmlns:vt="${NS.vt}">${items}</Properties>`);
}

export interface BaseBookOptions {
  sheets: string[];
  lang: string;
  locale: string;
  currency?: string | undefined;
  seed: number;
  title?: string | undefined;
  author?: string | undefined;
  createdAt?: string | undefined;
}

export function buildBasePackage(design: BookDesign, o: BaseBookOptions): OpcPackage {
  const pkg = OpcPackage.create();
  const sheets = o.sheets.map((name, i) => `<sheet name="${escAttr(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  pkg.addPart(
    "/xl/workbook.xml",
    xmlPart(
      `<workbook xmlns="${X}" xmlns:r="${NS.r}"><workbookPr defaultThemeVersion="164011"/><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000" activeTab="0"/></bookViews>` +
        `<sheets>${sheets}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    ),
    CT.workbook,
  );
  o.sheets.forEach((_, i) => {
    pkg.addPart(`/xl/worksheets/sheet${i + 1}.xml`, worksheetXml({ selected: i === 0 }), CT.worksheet);
    pkg.addRel("/xl/workbook.xml", XREL.worksheet, `/xl/worksheets/sheet${i + 1}.xml`, { id: `rId${i + 1}` });
  });
  const n = o.sheets.length;
  pkg.addPart("/xl/theme/theme1.xml", themeXml(design), CT.theme);
  pkg.addRel("/xl/workbook.xml", XREL.theme, "/xl/theme/theme1.xml", { id: `rId${n + 1}` });
  pkg.addPart("/xl/styles.xml", baseStylesXml(design), CT.styles);
  pkg.addRel("/xl/workbook.xml", XREL.styles, "/xl/styles.xml", { id: `rId${n + 2}` });
  pkg.addPart("/xl/sharedStrings.xml", xmlPart(`<sst xmlns="${X}" count="0" uniqueCount="0"/>`), CT.sharedStrings);
  pkg.addRel("/xl/workbook.xml", XREL.sharedStrings, "/xl/sharedStrings.xml", { id: `rId${n + 3}` });

  const created = o.createdAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  pkg.addPart(
    "/docProps/core.xml",
    xmlPart(
      `<cp:coreProperties xmlns:cp="${NS.cp}" xmlns:dc="${NS.dc}" xmlns:dcterms="${NS.dcterms}" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="${NS.xsi}">` +
        (o.title ? `<dc:title>${esc(o.title)}</dc:title>` : "") +
        (o.author ? `<dc:creator>${esc(o.author)}</dc:creator>` : "") +
        `<dc:language>${esc(o.lang)}</dc:language>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${created}</dcterms:modified></cp:coreProperties>`,
    ),
    CT.core,
  );
  pkg.addPart("/docProps/app.xml", xmlPart(`<Properties xmlns="${NS.ep}" xmlns:vt="${NS.vt}"><Application>Kontor</Application><DocSecurity>0</DocSecurity></Properties>`), CT.app);
  const props: Record<string, string> = { "kontor.theme": design.theme.name, "kontor.seed": String(o.seed), "kontor.lang": o.lang, "kontor.locale": o.locale };
  if (o.currency) props["kontor.currency"] = o.currency;
  pkg.addPart("/docProps/custom.xml", customPropsXml(props), CT.custom);
  pkg.addRel("/", REL.officeDocument, "/xl/workbook.xml", { id: "rId1" });
  pkg.addRel("/", REL.coreProps, "/docProps/core.xml", { id: "rId2" });
  pkg.addRel("/", REL.extProps, "/docProps/app.xml", { id: "rId3" });
  pkg.addRel("/", REL.customProps, "/docProps/custom.xml", { id: "rId4" });
  return pkg;
}

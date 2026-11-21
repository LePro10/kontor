/**
 * The base document: every part is written by hand for Kontor (no binary template). Small on
 * purpose - document, styles, settings, theme and document properties. Numbering, notes,
 * comments, headers and footers are added by the operations that need them.
 */
import type { Theme, ThemeColors } from "@kontor/core";
import { mix, normalizeHex } from "@kontor/core";
import { NS, OpcPackage, REL, esc, escAttr, xmlPart } from "@kontor/opc";
import { WCT, WNS, WREL } from "./ns.js";
import { stylesXml, twips } from "./styles.js";
import type { DocTokens, Margins } from "./tokens.js";

export const PAPER = {
  a4: { w: 595.3, h: 841.9, twips: [11906, 16838] },
  letter: { w: 612, h: 792, twips: [12240, 15840] },
} as const;
export type PaperName = keyof typeof PAPER;

export const DOC_NSDECL =
  `xmlns:w="${WNS.w}" xmlns:r="${NS.r}" xmlns:wp="${WNS.wp}" xmlns:a="${NS.a}" xmlns:pic="${WNS.pic}" xmlns:mc="${NS.mc}" ` +
  `xmlns:w14="${WNS.w14}" xmlns:w15="${WNS.w15}" mc:Ignorable="w14 w15"`;

/** Namespace declarations for header, footer, notes and comments parts. */
export const PART_NSDECL = `xmlns:w="${WNS.w}" xmlns:r="${NS.r}"`;

const hex = (c: string) => normalizeHex(c)!;

/** The twelve scheme slots for a print palette (dk1 = text, lt1 = paper). */
export function schemeColors(p: ThemeColors): Record<string, string> {
  return {
    dk1: hex(p.text), lt1: hex(p.bg), dk2: hex(p.muted), lt2: hex(p.surface),
    accent1: hex(p.accent1), accent2: hex(p.accent2), accent3: hex(p.accent3),
    accent4: mix(p.accent1, p.bg, 0.45), accent5: mix(p.accent2, p.bg, 0.45), accent6: mix(p.accent3, p.bg, 0.45),
    hlink: hex(p.accent1), folHlink: hex(p.muted),
  };
}

const SLOTS = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"] as const;

export function clrSchemeXml(name: string, palette: ThemeColors): string {
  const colors = schemeColors(palette);
  return `<a:clrScheme name="${escAttr(name)}">${SLOTS.map((s) => `<a:${s}><a:srgbClr val="${colors[s]}"/></a:${s}>`).join("")}</a:clrScheme>`;
}

export function fontSchemeXml(name: string, fonts: { heading: string; body: string }): string {
  const font = (f: string) => `<a:latin typeface="${escAttr(f)}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  return `<a:fontScheme name="${escAttr(name)}"><a:majorFont>${font(fonts.heading)}</a:majorFont><a:minorFont>${font(fonts.body)}</a:minorFont></a:fontScheme>`;
}

export function themeXml(theme: Theme, tokens: DocTokens): string {
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${fill}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  return xmlPart(
    `<a:theme xmlns:a="${NS.a}" name="Kontor ${escAttr(theme.label)}"><a:themeElements>${clrSchemeXml(theme.label, tokens.palette)}${fontSchemeXml(theme.label, tokens.fonts)}` +
      `<a:fmtScheme name="Kontor"><a:fillStyleLst>${fill}${fill}${fill}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst>` +
      `<a:effectStyleLst>${effect}${effect}${effect}</a:effectStyleLst><a:bgFillStyleLst>${fill}${fill}${fill}</a:bgFillStyleLst></a:fmtScheme>` +
      `</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`,
  );
}

export function customPropsXml(props: Record<string, string>): string {
  const items = Object.entries(props)
    .map(([name, value], i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${escAttr(name)}"><vt:lpwstr>${esc(value)}</vt:lpwstr></property>`)
    .join("");
  return xmlPart(`<Properties xmlns="${NS.cust}" xmlns:vt="${NS.vt}">${items}</Properties>`);
}

export interface PageSetup {
  paper: PaperName;
  landscape: boolean;
  margins: Margins;
  headerDistance: number;
  footerDistance: number;
}

/** A complete w:sectPr for a single-column section. */
export function sectPrXml(page: PageSetup): string {
  const [w, h] = PAPER[page.paper].twips;
  const m = page.margins;
  const size = page.landscape ? `w:w="${h}" w:h="${w}" w:orient="landscape"` : `w:w="${w}" w:h="${h}"`;
  return (
    `<w:sectPr><w:pgSz ${size}/><w:pgMar w:top="${twips(m.top)}" w:right="${twips(m.right)}" w:bottom="${twips(m.bottom)}" w:left="${twips(m.left)}" ` +
    `w:header="${twips(page.headerDistance)}" w:footer="${twips(page.footerDistance)}" w:gutter="0"/><w:cols w:space="${twips(24)}"/><w:docGrid w:linePitch="360"/></w:sectPr>`
  );
}

export interface BaseDocOptions {
  title?: string;
  author?: string;
  lang: string;
  seed: number;
  page: PageSetup;
  hyphenation: boolean;
  /** ISO timestamp for docProps; defaults to now. */
  createdAt?: string;
}

export function settingsXml(lang: string, hyphenation: boolean): string {
  const de = /^(de|fr|es|it|nl|pt|pl|sv|da|nb|fi|cs|tr|ru)\b/i.test(lang);
  return xmlPart(
    `<w:settings xmlns:w="${WNS.w}"><w:zoom w:percent="100"/><w:defaultTabStop w:val="708"/>${hyphenation ? "<w:autoHyphenation/><w:consecutiveHyphenLimit w:val=\"2\"/>" : ""}` +
      `<w:characterSpacingControl w:val="doNotCompress"/>` +
      `<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>` +
      `<w:compatSetting w:name="overrideTableStyleFontSizeAndJustification" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
      `<w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
      `<w:compatSetting w:name="doNotFlipMirrorIndents" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/></w:compat>` +
      `<w:themeFontLang w:val="${escAttr(lang)}"/>` +
      `<w:clrSchemeMapping w:bg1="light1" w:t1="dark1" w:bg2="light2" w:t2="dark2" w:accent1="accent1" w:accent2="accent2" w:accent3="accent3" w:accent4="accent4" w:accent5="accent5" w:accent6="accent6" w:hyperlink="hyperlink" w:followedHyperlink="followedHyperlink"/>` +
      `<w:decimalSymbol w:val="${de ? "," : "."}"/><w:listSeparator w:val="${de ? ";" : ","}"/></w:settings>`,
  );
}

/** Assemble the minimal package: main document, styles, settings, theme and document properties. */
export function buildBasePackage(theme: Theme, tokens: DocTokens, opts: BaseDocOptions): OpcPackage {
  const pkg = OpcPackage.create();
  const now = opts.createdAt ?? new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const author = esc(opts.author ?? "Kontor");
  const main = "/word/document.xml";

  pkg.addPart(main, xmlPart(`<w:document ${DOC_NSDECL}><w:body>${sectPrXml(opts.page)}</w:body></w:document>`), WCT.document);
  pkg.addPart("/word/styles.xml", stylesXml(tokens, opts.lang), WCT.styles);
  pkg.addPart("/word/settings.xml", settingsXml(opts.lang, opts.hyphenation), WCT.settings);
  pkg.addPart("/word/theme/theme1.xml", themeXml(theme, tokens), WCT.theme);
  pkg.addPart(
    "/docProps/core.xml",
    xmlPart(
      `<cp:coreProperties xmlns:cp="${NS.cp}" xmlns:dc="${NS.dc}" xmlns:dcterms="${NS.dcterms}" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="${NS.xsi}">` +
        `<dc:title>${esc(opts.title ?? "")}</dc:title><dc:creator>${author}</dc:creator><cp:lastModifiedBy>${author}</cp:lastModifiedBy>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    ),
    WCT.coreProps,
  );
  pkg.addPart("/docProps/app.xml", xmlPart(`<Properties xmlns="${NS.ep}" xmlns:vt="${NS.vt}"><TotalTime>0</TotalTime><Application>Kontor</Application></Properties>`), WCT.extProps);
  pkg.addPart("/docProps/custom.xml", customPropsXml({ "kontor.theme": theme.name, "kontor.seed": String(opts.seed), "kontor.lang": opts.lang }), WCT.customProps);

  pkg.addRel("/", REL.officeDocument, main);
  pkg.addRel("/", REL.coreProps, "/docProps/core.xml");
  pkg.addRel("/", REL.extProps, "/docProps/app.xml");
  pkg.addRel("/", REL.customProps, "/docProps/custom.xml");
  pkg.addRel(main, WREL.styles, "/word/styles.xml");
  pkg.addRel(main, WREL.settings, "/word/settings.xml");
  pkg.addRel(main, WREL.theme, "/word/theme/theme1.xml");
  return pkg;
}

/**
 * The base deck: every XML part below is written by hand for Kontor (no binary template).
 * One master and twelve named layouts with real placeholders; the theme's colors and fonts
 * live in theme1.xml so the design stays editable from PowerPoint's Design tab.
 */
import { gridColumns, mix, normalizeHex, type DeckMode, type TextStyle, type TextStyleName, type Theme } from "@kontor/core";
import { NS, OpcPackage, REL, escAttr, esc, xmlPart } from "@kontor/opc";

export const CT = {
  presentation: "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
  slide: "application/vnd.openxmlformats-officedocument.presentationml.slide+xml",
  slideLayout: "application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml",
  slideMaster: "application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml",
  notesSlide: "application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml",
  notesMaster: "application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml",
  theme: "application/vnd.openxmlformats-officedocument.theme+xml",
  presProps: "application/vnd.openxmlformats-officedocument.presentationml.presProps+xml",
  viewProps: "application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml",
  tableStyles: "application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml",
  coreProps: "application/vnd.openxmlformats-package.core-properties+xml",
  extProps: "application/vnd.openxmlformats-officedocument.extended-properties+xml",
  customProps: "application/vnd.openxmlformats-officedocument.custom-properties+xml",
  chart: "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

export const NSDECL = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;

/** Slide size of the base deck: 16:9 widescreen, 13.333 x 7.5 in = 960 x 540 pt. */
export const SLIDE_CX = 12192000;
export const SLIDE_CY = 6858000;

const hex = (c: string) => normalizeHex(c)!;

/** Map the role palette onto the twelve OOXML scheme slots. */
export function schemeColors(theme: Theme): Record<string, string> {
  const c = theme.colors;
  return {
    // Office convention: dk* are the dark colors, lt* the light ones. A dark theme keeps that
    // convention and swaps background/text in the master's color map instead.
    dk1: hex(theme.dark ? c.bg : c.text),
    lt1: hex(theme.dark ? c.text : c.bg),
    dk2: hex(theme.dark ? c.surface : c.muted),
    lt2: hex(theme.dark ? c.muted : c.surface),
    accent1: hex(c.accent1),
    accent2: hex(c.accent2),
    accent3: hex(c.accent3),
    accent4: mix(c.accent1, c.bg, 0.45),
    accent5: mix(c.accent2, c.bg, 0.45),
    accent6: mix(c.accent3, c.bg, 0.45),
    hlink: hex(c.accent1),
    folHlink: hex(c.muted),
  };
}

export const SCHEME_SLOTS = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"] as const;

export function clrMapAttrs(dark: boolean): Record<string, string> {
  return {
    bg1: dark ? "dk1" : "lt1",
    tx1: dark ? "lt1" : "dk1",
    bg2: dark ? "dk2" : "lt2",
    tx2: dark ? "lt2" : "dk2",
    accent1: "accent1",
    accent2: "accent2",
    accent3: "accent3",
    accent4: "accent4",
    accent5: "accent5",
    accent6: "accent6",
    hlink: "hlink",
    folHlink: "folHlink",
  };
}

export function clrSchemeXml(theme: Theme): string {
  const colors = schemeColors(theme);
  return `<a:clrScheme name="${escAttr(theme.label)}">${SCHEME_SLOTS.map((s) => `<a:${s}><a:srgbClr val="${colors[s]}"/></a:${s}>`).join("")}</a:clrScheme>`;
}

export function fontSchemeXml(theme: Theme): string {
  const font = (tag: string, face: string) => `<a:${tag}><a:latin typeface="${escAttr(face)}"/><a:ea typeface=""/><a:cs typeface=""/></a:${tag}>`;
  return `<a:fontScheme name="${escAttr(theme.label)}">${font("majorFont", theme.fonts.heading)}${font("minorFont", theme.fonts.body)}</a:fontScheme>`;
}

export function themeXml(theme: Theme): string {
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${fill}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  return xmlPart(
    `<a:theme xmlns:a="${NS.a}" name="Kontor ${escAttr(theme.label)}"><a:themeElements>${clrSchemeXml(theme)}${fontSchemeXml(theme)}` +
      `<a:fmtScheme name="Kontor"><a:fillStyleLst>${fill}${fill}${fill}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst>` +
      `<a:effectStyleLst>${effect}${effect}${effect}</a:effectStyleLst><a:bgFillStyleLst>${fill}${fill}${fill}</a:bgFillStyleLst></a:fmtScheme>` +
      `</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`,
  );
}

const GROUP_HEAD =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const pt = (n: number) => Math.round(n * 12700);
const sz = (n: number) => Math.round(n * 100);

type Rect = [number, number, number, number];

interface PhSpec {
  /** p:ph attributes, e.g. `type="title"` or `type="body" idx="1"`. */
  ph: string;
  name: string;
  box?: Rect;
  anchor?: "t" | "ctr" | "b";
  /** Type-scale step the placeholder is set in (written as list style so "Reset" in PowerPoint keeps the look). */
  style?: TextStyleName;
  color?: "tx1" | "tx2" | "bg1" | "accent1";
  align?: "l" | "ctr" | "r";
  prompt: string;
  /** Field placeholder (slide number). */
  field?: "slidenum";
}

export interface LayoutSpec {
  name: string;
  /** ST_SlideLayoutType value; "cust" for layouts PowerPoint has no name for. */
  type: string;
  placeholders: PhSpec[];
}

const fontRefs = (ref: "mj" | "mn") => `<a:latin typeface="+${ref}-lt"/><a:ea typeface="+${ref}-ea"/><a:cs typeface="+${ref}-cs"/>`;

function runDefaults(style: TextStyle, color: string): string {
  return (
    `<a:defRPr sz="${sz(style.size)}" b="${style.bold ? 1 : 0}"${style.tracking ? ` spc="${Math.round(style.tracking * 100)}"` : ""} kern="1200">` +
    `<a:solidFill><a:schemeClr val="${color}"/></a:solidFill>${fontRefs(style.font === "heading" ? "mj" : "mn")}</a:defRPr>`
  );
}

const ROLE_SLOT: Record<string, string> = { text: "tx1", muted: "tx2", bg: "bg1", surface: "bg2", accent1: "accent1", accent2: "accent2", accent3: "accent3" };

function levelStyle(style: TextStyle, color: string, align: string): string {
  return (
    `<a:lvl1pPr marL="0" indent="0" algn="${align}" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">` +
    `<a:lnSpc><a:spcPct val="${Math.round(style.lineHeight * 100000)}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/>${runDefaults(style, color)}</a:lvl1pPr>`
  );
}

function placeholderXml(id: number, p: PhSpec, theme: Theme, lang: string): string {
  const xfrm = p.box ? `<a:xfrm><a:off x="${pt(p.box[0])}" y="${pt(p.box[1])}"/><a:ext cx="${pt(p.box[2])}" cy="${pt(p.box[3])}"/></a:xfrm>` : "";
  const style = p.style ? theme.type[p.style] : undefined;
  const lst = style ? `<a:lstStyle>${levelStyle(style, p.color ?? ROLE_SLOT[style.color] ?? "tx1", p.align ?? "l")}</a:lstStyle>` : "<a:lstStyle/>";
  const bodyPr = p.box ? `<a:bodyPr vert="horz" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${p.anchor ?? "t"}"><a:normAutofit/></a:bodyPr>` : "<a:bodyPr/>";
  const text = p.field
    ? `<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="${lang}"/><a:t>‹#›</a:t></a:fld><a:endParaRPr lang="${lang}"/></a:p>`
    : `<a:p><a:r><a:rPr lang="${lang}"/><a:t>${esc(p.prompt)}</a:t></a:r></a:p>`;
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${escAttr(p.name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${p.ph}/></p:nvPr></p:nvSpPr>` +
    `<p:spPr>${xfrm}${p.box ? '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' : ""}</p:spPr><p:txBody>${bodyPr}${lst}${text}</p:txBody></p:sp>`
  );
}

/** Footer and slide-number placeholders (read decks): source or deck title left, page number right. */
function footerPlaceholders(theme: Theme): PhSpec[] {
  const g = theme.grid;
  if (g.footerBaseline === undefined) return [];
  const note = theme.type.note;
  const h = Math.ceil(note.size * 1.5);
  const y = g.footerBaseline - h + 2;
  const w = 960 - 2 * g.marginX;
  return [
    { ph: 'type="ftr" sz="quarter" idx="11"', name: "Footer Placeholder", box: [g.marginX, y, w - 80, h], anchor: "b", style: "note", prompt: "Footer" },
    { ph: 'type="sldNum" sz="quarter" idx="12"', name: "Slide Number Placeholder", box: [960 - g.marginX - 60, y, 60, h], anchor: "b", style: "note", align: "r", prompt: "", field: "slidenum" },
  ];
}

/** Geometry shared by the master, the layouts and the archetypes. */
export function layoutMetrics(theme: Theme): { W: number; H: number; mx: number; contentW: number; titleTop: number; titleH: number; bodyTop: number; bottom: number; bodyH: number } {
  const g = theme.grid;
  return { W: 960, H: 540, mx: g.marginX, contentW: 960 - 2 * g.marginX, titleTop: g.titleTop, titleH: g.bodyTop - g.titleTop - 12, bodyTop: g.bodyTop, bottom: 540 - g.marginBottom, bodyH: 540 - g.marginBottom - g.bodyTop };
}

/**
 * The twelve layouts every Kontor deck carries (docs/design/spec-slides.md, section 5). Names are
 * the ones PowerPoint users know; archetypes pick a layout by name and fill its placeholders.
 */
export function layoutSpecs(theme: Theme): LayoutSpec[] {
  const m = layoutMetrics(theme);
  const g = theme.grid;
  const col = (c: number, span: number) => gridColumns(g, m.W, c, span);
  const title: PhSpec = { ph: 'type="title"', name: "Title", prompt: "Click to add a title that states the point" };
  const footer = footerPlaceholders(theme);
  const center = theme.style.heroAlign === "center";
  const hero = col(center ? 2 : 1, center ? 10 : 9);
  const align = center ? "ctr" : "l";
  const body = (idx: number, name: string, box: Rect, extra: Partial<PhSpec> = {}): PhSpec => ({ ph: `type="body" idx="${idx}"`, name, box, style: "body", prompt: "Click to add text", ...extra });
  const left = col(1, 6);
  const right = col(7, 6);
  const main = col(1, 8);
  const side = col(9, 4);
  const pic = col(8, 5);
  const text7 = col(1, 6);
  const unitH = Math.ceil(theme.type.lead.size * 1.4);
  const noteH = Math.ceil(theme.type.note.size * 1.5);
  return [
    {
      name: "Title Slide", type: "title",
      placeholders: [
        { ph: 'type="ctrTitle"', name: "Title", box: [hero.x, 170, hero.w, 150], anchor: "b", style: "display", align, prompt: "Click to add title" },
        { ph: 'type="subTitle" idx="1"', name: "Subtitle", box: [hero.x, 336, Math.min(hero.w, 620), 70], style: "lead", align, prompt: "Click to add subtitle" },
      ],
    },
    {
      name: "Section Header", type: "secHead",
      placeholders: [
        { ph: 'type="title"', name: "Title", box: [hero.x, 200, hero.w, 110], anchor: "b", style: "title", align, prompt: "Click to add section title" },
        body(1, "Text Placeholder", [hero.x, 326, Math.min(hero.w, 620), 60], { style: "lead", align }),
      ],
    },
    { name: "Title Only", type: "titleOnly", placeholders: [title, ...footer] },
    { name: "Title and Content", type: "obj", placeholders: [title, body(1, "Content Placeholder", [main.x, m.bodyTop, main.w, m.bodyH]), ...footer] },
    { name: "Two Content", type: "twoObj", placeholders: [title, body(1, "Content Placeholder Left", [left.x, m.bodyTop, left.w, m.bodyH]), body(2, "Content Placeholder Right", [right.x, m.bodyTop, right.w, m.bodyH]), ...footer] },
    { name: "Content with Sidebar", type: "cust", placeholders: [title, body(1, "Content Placeholder", [main.x, m.bodyTop, main.w, m.bodyH]), body(2, "Sidebar Placeholder", [side.x, m.bodyTop, side.w, m.bodyH], { style: "small" }), ...footer] },
    {
      name: "Picture with Caption", type: "picTx",
      placeholders: [
        { ...title, box: [text7.x, m.titleTop, text7.w, m.titleH] },
        { ph: 'type="pic" idx="1"', name: "Picture Placeholder", box: [pic.x, 0, m.W - pic.x, m.H], prompt: "Click to add a picture" },
        body(2, "Text Placeholder", [text7.x, m.bodyTop, text7.w, m.bodyH]),
        ...footer,
      ],
    },
    {
      name: "Full Picture", type: "cust",
      placeholders: [
        { ph: 'type="pic" idx="1"', name: "Picture Placeholder", box: [0, 0, m.W, m.H], prompt: "Click to add a picture" },
        { ph: 'type="title"', name: "Title", box: [m.mx, 330, col(1, 9).w, 150], anchor: "b", style: "title", color: "bg1", prompt: "Click to add title" },
      ],
    },
    { name: "Statement", type: "cust", placeholders: [{ ph: 'type="title"', name: "Title", box: [hero.x, 150, hero.w, 240], anchor: "ctr", style: "display", align, prompt: "One sentence" }] },
    {
      name: "Chart", type: "cust",
      placeholders: [
        title,
        body(1, "Unit Placeholder", [m.mx, m.bodyTop - unitH - 8, m.contentW, unitH], { style: "lead", prompt: "Measure and unit" }),
        { ph: 'type="chart" idx="2"', name: "Chart Placeholder", box: [m.mx, m.bodyTop, m.contentW, m.bodyH - noteH - 8], prompt: "Click to add a chart" },
        body(3, "Source Placeholder", [m.mx, m.bottom - noteH, m.contentW, noteH], { style: "note", anchor: "b", prompt: "Source:" }),
        ...footer,
      ],
    },
    {
      name: "Closing", type: "cust",
      placeholders: [
        { ph: 'type="title"', name: "Title", box: [hero.x, 150, hero.w, 200], anchor: "b", style: "display", align, prompt: "The point to remember" },
        body(1, "Text Placeholder", [hero.x, 366, Math.min(hero.w, 620), 90], { style: "small", align }),
      ],
    },
    { name: "Blank", type: "blank", placeholders: [] },
  ];
}

function masterXml(theme: Theme, lang: string, layoutCount: number): string {
  const m = layoutMetrics(theme);
  const t = theme.type;
  const para = (text: string, lvl = 0) => `<a:p>${lvl ? `<a:pPr lvl="${lvl}"/>` : ""}<a:r><a:rPr lang="${lang}"/><a:t>${text}</a:t></a:r></a:p>`;
  const bodyLvl = (n: number, style: TextStyle) =>
    `<a:lvl${n}pPr marL="${pt(18 * (n - 1))}" indent="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">` +
    `<a:lnSpc><a:spcPct val="${Math.round(style.lineHeight * 100000)}"/></a:lnSpc><a:spcBef><a:spcPts val="${n === 1 ? Math.round(style.size * 50) : Math.round(style.size * 25)}"/></a:spcBef>` +
    `<a:buNone/>${runDefaults(style, ROLE_SLOT[style.color] ?? "tx1")}</a:lvl${n}pPr>`;
  const other = (n: number) =>
    `<a:lvl${n}pPr marL="${457200 * (n - 1)}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="${sz(t.body.size)}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>${fontRefs("mn")}</a:defRPr></a:lvl${n}pPr>`;
  const clrMap = Object.entries(clrMapAttrs(theme.dark)).map(([k, v]) => `${k}="${v}"`).join(" ");
  const box = (b: Rect, anchor: string) =>
    `<p:spPr><a:xfrm><a:off x="${pt(b[0])}" y="${pt(b[1])}"/><a:ext cx="${pt(b[2])}" cy="${pt(b[3])}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `<p:txBody><a:bodyPr vert="horz" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>`;
  const ph = (id: number, name: string, attrs: string, b: Rect, anchor: string, body: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${attrs}/></p:nvPr></p:nvSpPr>${box(b, anchor)}${body}</p:txBody></p:sp>`;
  const footer = footerPlaceholders(theme)
    .map((f, i) => placeholderXml(4 + i, f, theme, lang))
    .join("");
  const ids = Array.from({ length: layoutCount }, (_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join("");
  return xmlPart(
    `<p:sldMaster ${NSDECL}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP_HEAD}` +
      ph(2, "Title Placeholder 1", 'type="title"', [m.mx, m.titleTop, m.contentW, m.titleH], "t", para("Click to edit Master title style")) +
      ph(3, "Text Placeholder 2", 'type="body" idx="1"', [m.mx, m.bodyTop, m.contentW, m.bodyH], "t", para("Click to edit Master text styles") + para("Second level", 1) + para("Third level", 2)) +
      footer +
      `</p:spTree></p:cSld><p:clrMap ${clrMap}/><p:sldLayoutIdLst>${ids}</p:sldLayoutIdLst>` +
      `<p:txStyles><p:titleStyle>${levelStyle(t.title, "tx1", "l")}</p:titleStyle>` +
      `<p:bodyStyle>${bodyLvl(1, t.body)}${bodyLvl(2, t.body)}${bodyLvl(3, t.small)}${bodyLvl(4, t.small)}${bodyLvl(5, t.small)}</p:bodyStyle>` +
      `<p:otherStyle><a:defPPr><a:defRPr lang="${lang}"/></a:defPPr>${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(other).join("")}</p:otherStyle></p:txStyles></p:sldMaster>`,
  );
}

function layoutXml(spec: LayoutSpec, theme: Theme, lang: string): string {
  const shapes = spec.placeholders.map((p, i) => placeholderXml(2 + i, p, theme, lang)).join("");
  const type = spec.type === "cust" ? "" : ` type="${spec.type}"`;
  return xmlPart(
    `<p:sldLayout ${NSDECL}${type} preserve="1"><p:cSld name="${escAttr(spec.name)}"><p:spTree>${GROUP_HEAD}${shapes}</p:spTree></p:cSld>` +
      `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
  );
}

export function emptySlideXml(name?: string): string {
  return xmlPart(
    `<p:sld ${NSDECL}><p:cSld${name ? ` name="${escAttr(name)}"` : ""}><p:spTree>${GROUP_HEAD}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
  );
}

export function notesMasterXml(lang: string): string {
  const font = '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/>';
  return xmlPart(
    `<p:notesMaster ${NSDECL}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP_HEAD}` +
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
      `<p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/><a:lstStyle/><a:p><a:r><a:rPr lang="${lang}"/><a:t>Click to edit Master text styles</a:t></a:r></a:p></p:txBody></p:sp>` +
      `</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
      `<p:notesStyle><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>${font}</a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`,
  );
}

export function notesSlideXml(): string {
  return xmlPart(
    `<p:notes ${NSDECL}><p:cSld><p:spTree>${GROUP_HEAD}` +
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>` +
      `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr/></a:p></p:txBody></p:sp>` +
      `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`,
  );
}

export function customPropsXml(props: Record<string, string>): string {
  const items = Object.entries(props)
    .map(([name, value], i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${escAttr(name)}"><vt:lpwstr>${esc(value)}</vt:lpwstr></property>`)
    .join("");
  return xmlPart(`<Properties xmlns="${NS.cust}" xmlns:vt="${NS.vt}">${items}</Properties>`);
}

export interface BaseDeckOptions {
  title?: string;
  author?: string;
  lang: string;
  seed: number;
  mode?: DeckMode;
  imageEffects?: "drawingml" | "baked";
  /** ISO timestamp for docProps; defaults to now. */
  createdAt?: string;
}

/** Assemble the base package: presentation, one master, the twelve layouts, theme and document properties. `theme` carries the deck mode. */
export function buildBasePackage(theme: Theme, opts: BaseDeckOptions): OpcPackage {
  const pkg = OpcPackage.create();
  const now = opts.createdAt ?? new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const author = esc(opts.author ?? "Kontor");

  pkg.addPart(
    "/ppt/presentation.xml",
    xmlPart(
      `<p:presentation ${NSDECL} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
        `<p:sldSz cx="${SLIDE_CX}" cy="${SLIDE_CY}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    ),
    CT.presentation,
  );
  const layouts = layoutSpecs(theme);
  pkg.addPart("/ppt/slideMasters/slideMaster1.xml", masterXml(theme, opts.lang, layouts.length), CT.slideMaster);
  layouts.forEach((l, i) => pkg.addPart(`/ppt/slideLayouts/slideLayout${i + 1}.xml`, layoutXml(l, theme, opts.lang), CT.slideLayout));
  pkg.addPart("/ppt/theme/theme1.xml", themeXml(theme), CT.theme);
  pkg.addPart("/ppt/presProps.xml", xmlPart(`<p:presentationPr ${NSDECL}/>`), CT.presProps);
  pkg.addPart("/ppt/viewProps.xml", xmlPart(`<p:viewPr ${NSDECL}><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`), CT.viewProps);
  pkg.addPart("/ppt/tableStyles.xml", xmlPart(`<a:tblStyleLst xmlns:a="${NS.a}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`), CT.tableStyles);
  pkg.addPart(
    "/docProps/core.xml",
    xmlPart(
      `<cp:coreProperties xmlns:cp="${NS.cp}" xmlns:dc="${NS.dc}" xmlns:dcterms="${NS.dcterms}" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="${NS.xsi}">` +
        `<dc:title>${esc(opts.title ?? "")}</dc:title><dc:creator>${author}</dc:creator><cp:lastModifiedBy>${author}</cp:lastModifiedBy>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    ),
    CT.coreProps,
  );
  pkg.addPart(
    "/docProps/app.xml",
    xmlPart(`<Properties xmlns="${NS.ep}" xmlns:vt="${NS.vt}"><TotalTime>0</TotalTime><Application>Kontor</Application><PresentationFormat>Widescreen</PresentationFormat></Properties>`),
    CT.extProps,
  );
  pkg.addPart("/docProps/custom.xml", customPropsXml({ "kontor.theme": theme.name, "kontor.seed": String(opts.seed), "kontor.lang": opts.lang, "kontor.mode": opts.mode ?? theme.mode, "kontor.imageEffects": opts.imageEffects ?? "drawingml" }), CT.customProps);

  pkg.addRel("/", REL.officeDocument, "/ppt/presentation.xml");
  pkg.addRel("/", REL.coreProps, "/docProps/core.xml");
  pkg.addRel("/", REL.extProps, "/docProps/app.xml");
  pkg.addRel("/", REL.customProps, "/docProps/custom.xml");
  pkg.addRel("/ppt/presentation.xml", REL.slideMaster, "/ppt/slideMasters/slideMaster1.xml"); // rId1
  pkg.addRel("/ppt/presentation.xml", REL.presProps, "/ppt/presProps.xml");
  pkg.addRel("/ppt/presentation.xml", REL.viewProps, "/ppt/viewProps.xml");
  pkg.addRel("/ppt/presentation.xml", REL.theme, "/ppt/theme/theme1.xml");
  pkg.addRel("/ppt/presentation.xml", REL.tableStyles, "/ppt/tableStyles.xml");
  layouts.forEach((_, i) => pkg.addRel("/ppt/slideMasters/slideMaster1.xml", REL.slideLayout, `/ppt/slideLayouts/slideLayout${i + 1}.xml`)); // rId1 … rId12
  pkg.addRel("/ppt/slideMasters/slideMaster1.xml", REL.theme, "/ppt/theme/theme1.xml");
  layouts.forEach((_, i) => pkg.addRel(`/ppt/slideLayouts/slideLayout${i + 1}.xml`, REL.slideMaster, "/ppt/slideMasters/slideMaster1.xml"));
  return pkg;
}

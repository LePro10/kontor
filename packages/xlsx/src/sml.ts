/** SpreadsheetML DOM helpers: elements in the main namespace with the prefix the part already uses. */
import { NS, children, isElement, setAttrs, type AttrValue, type XmlDocument, type XmlElement, type XmlNode } from "@kontor/opc";

export const X = NS.x;
export const X14 = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main";
export const XM = "http://schemas.microsoft.com/office/excel/2006/main";
export const XDR = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
export const X14AC = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac";

export type Kid = XmlNode | string | null | undefined | false | Kid[];

/** Create a SpreadsheetML element. Uses the document's own prefix for the main namespace (usually none). */
export function mk(doc: XmlDocument, local: string, attrs?: Record<string, AttrValue> | null, ...kids: Kid[]): XmlElement {
  const prefix = doc.documentElement?.namespaceURI === X ? doc.documentElement.prefix : null;
  const el = doc.createElementNS(X, prefix ? `${prefix}:${local}` : local);
  if (attrs) setAttrs(el, attrs);
  const add = (k: Kid) => {
    if (k === null || k === undefined || k === false) return;
    if (Array.isArray(k)) k.forEach(add);
    else if (typeof k === "string") el.appendChild(doc.createTextNode(k));
    else el.appendChild(k.ownerDocument === doc ? k : doc.importNode(k, true));
  };
  kids.forEach(add);
  return el;
}

/** Children in the main namespace with a given local name. */
export function kids(el: XmlElement, local: string): XmlElement[] {
  return children(el, `x:${local}`);
}

export function kid(el: XmlElement, local: string): XmlElement | null {
  for (let n = el.firstChild; n; n = n.nextSibling) if (isElement(n) && n.localName === local && n.namespaceURI === X) return n;
  return null;
}

/** Insert `node` respecting the schema sequence `order` (local names in the main namespace). */
export function insertOrdered<T extends XmlElement>(parent: XmlElement, node: T, order: readonly string[]): T {
  const idx = order.indexOf(node.localName ?? "");
  if (idx >= 0) {
    for (let n = parent.firstChild; n; n = n.nextSibling) {
      if (!isElement(n) || n.namespaceURI !== X) continue;
      const ci = order.indexOf(n.localName ?? "");
      if (ci > idx) {
        parent.insertBefore(node, n);
        return node;
      }
    }
  }
  parent.appendChild(node);
  return node;
}

export function ensureKid(parent: XmlElement, local: string, order: readonly string[]): XmlElement {
  return kid(parent, local) ?? insertOrdered(parent, mk(parent.ownerDocument!, local), order);
}

/** A stable text key of an element (attributes sorted) for de-duplication. */
export function canonical(el: XmlElement): string {
  const attrs: string[] = [];
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes.item(i)!;
    if (a.name.startsWith("xmlns")) continue;
    attrs.push(`${a.localName}=${a.value}`);
  }
  attrs.sort();
  let inner = "";
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (isElement(n)) inner += canonical(n);
    else if (n.nodeType === 3) inner += (n.nodeValue ?? "").trim() ? `"${n.nodeValue}"` : "";
  }
  return `<${el.localName} ${attrs.join(" ")}>${inner}</>`;
}

/** Schema orders (CT_* sequences in sml.xsd). */
export const WORKSHEET_ORDER = [
  "sheetPr", "dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "sheetCalcPr", "sheetProtection", "protectedRanges", "scenarios", "autoFilter",
  "sortState", "dataConsolidate", "customSheetViews", "mergeCells", "phoneticPr", "conditionalFormatting", "dataValidations", "hyperlinks", "printOptions",
  "pageMargins", "pageSetup", "headerFooter", "rowBreaks", "colBreaks", "customProperties", "cellWatches", "ignoredErrors", "smartTags", "drawing",
  "legacyDrawing", "legacyDrawingHF", "drawingHF", "picture", "oleObjects", "controls", "webPublishItems", "tableParts", "extLst",
] as const;

export const WORKBOOK_ORDER = [
  "fileVersion", "fileSharing", "workbookPr", "workbookProtection", "bookViews", "sheets", "functionGroups", "externalReferences", "definedNames", "calcPr",
  "oleSize", "customWorkbookViews", "pivotCaches", "smartTagPr", "smartTagTypes", "webPublishing", "fileRecoveryPr", "webPublishObjects", "extLst",
] as const;

export const STYLESHEET_ORDER = ["numFmts", "fonts", "fills", "borders", "cellStyleXfs", "cellXfs", "cellStyles", "dxfs", "tableStyles", "colors", "extLst"] as const;
export const SHEETPR_ORDER = ["tabColor", "outlinePr", "pageSetUpPr"] as const;
export const SHEETVIEW_ORDER = ["pane", "selection", "pivotSelection", "extLst"] as const;
export const DXF_ORDER = ["font", "numFmt", "fill", "alignment", "border", "protection", "extLst"] as const;
export const BORDER_ORDER = ["start", "end", "left", "right", "top", "bottom", "diagonal", "vertical", "horizontal"] as const;
export const XF_ORDER = ["alignment", "protection", "extLst"] as const;

export function num(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toPrecision(15)));
}

/** Random-looking but deterministic GUID from a seed string (x14 ids, threaded comment ids). */
export function guid(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const hex: string[] = [];
  for (let round = 0; round < 4; round++) {
    for (const ch of `${seed}#${round}`) {
      h1 = Math.imul(h1 ^ ch.charCodeAt(0), 16777619) >>> 0;
      h2 = Math.imul(h2 + ch.charCodeAt(0), 2246822519) >>> 0;
    }
    hex.push(((h1 ^ h2) >>> 0).toString(16).padStart(8, "0").toUpperCase());
  }
  const s = hex.join("");
  return `{${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-8${s.slice(17, 20)}-${s.slice(20, 32)}}`;
}

export function attrNum(el: XmlElement, name: string, fallback = 0): number {
  const v = el.getAttribute(name);
  if (v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

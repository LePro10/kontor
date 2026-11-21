/** WordprocessingML namespaces, relationship types and content types. Registered with the shared prefix table of @kontor/opc. */
import { registerNamespace } from "@kontor/opc";

export const WNS = {
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  wp: "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
  pic: "http://schemas.openxmlformats.org/drawingml/2006/picture",
  w14: "http://schemas.microsoft.com/office/word/2010/wordml",
  w15: "http://schemas.microsoft.com/office/word/2012/wordml",
  m: "http://schemas.openxmlformats.org/officeDocument/2006/math",
  sl: "http://schemas.openxmlformats.org/schemaLibrary/2006/main",
} as const;

for (const [prefix, uri] of Object.entries(WNS)) registerNamespace(prefix, uri);

const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export const WREL = {
  styles: `${OFFICE}/styles`,
  settings: `${OFFICE}/settings`,
  numbering: `${OFFICE}/numbering`,
  footnotes: `${OFFICE}/footnotes`,
  endnotes: `${OFFICE}/endnotes`,
  comments: `${OFFICE}/comments`,
  header: `${OFFICE}/header`,
  footer: `${OFFICE}/footer`,
  theme: `${OFFICE}/theme`,
  image: `${OFFICE}/image`,
  chart: `${OFFICE}/chart`,
  hyperlink: `${OFFICE}/hyperlink`,
} as const;

const WML = "application/vnd.openxmlformats-officedocument.wordprocessingml";

export const WCT = {
  document: `${WML}.document.main+xml`,
  template: `${WML}.template.main+xml`,
  styles: `${WML}.styles+xml`,
  settings: `${WML}.settings+xml`,
  numbering: `${WML}.numbering+xml`,
  footnotes: `${WML}.footnotes+xml`,
  endnotes: `${WML}.endnotes+xml`,
  comments: `${WML}.comments+xml`,
  header: `${WML}.header+xml`,
  footer: `${WML}.footer+xml`,
  theme: "application/vnd.openxmlformats-officedocument.theme+xml",
  chart: "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
  coreProps: "application/vnd.openxmlformats-package.core-properties+xml",
  extProps: "application/vnd.openxmlformats-officedocument.extended-properties+xml",
  customProps: "application/vnd.openxmlformats-officedocument.custom-properties+xml",
} as const;

export const CHART_URI = "http://schemas.openxmlformats.org/drawingml/2006/chart";

export const PIC_URI = "http://schemas.openxmlformats.org/drawingml/2006/picture";

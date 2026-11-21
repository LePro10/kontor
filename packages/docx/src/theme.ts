/**
 * Re-theming an existing document: the theme part gets the new color and font scheme, and the
 * styles Kontor owns are replaced by freshly generated ones. Styles Kontor does not know stay.
 */
import { type Theme } from "@kontor/core";
import { NS, attr, child, children, fragmentOne, insertInOrder, replaceChoice, setAttrs, type XmlElement } from "@kontor/opc";
import type { Document } from "./document.js";
import { setHeadingNumbering } from "./lists.js";
import { WCT, WREL } from "./ns.js";
import { ORDER } from "./order.js";
import { docDefaultsXml, findStyle, kontorStyles, STYLE_NAMES } from "./styles.js";
import { clrSchemeXml, fontSchemeXml, themeXml } from "./template.js";
import { docTokens } from "./tokens.js";

const THEME_ORDER = ["a:clrScheme", "a:fontScheme", "a:fmtScheme", "a:extLst"];

export function applyTheme(doc: Document, theme: Theme): { stylesReplaced: number; stylesAdded: number } {
  const pkg = doc.package;
  const tokens = docTokens(theme, undefined, doc.kind);
  const lang = doc.lang;

  // 1. Theme part: only color and font scheme change; format scheme and extensions stay.
  const part = doc.themePart;
  if (part) {
    const root = pkg.editXml(part).documentElement!;
    const elements = child(root, "a:themeElements");
    if (elements) {
      const xml = root.ownerDocument!;
      replaceChoice(elements, ["a:clrScheme"], fragmentOne(xml, clrSchemeXml(theme.label, tokens.palette)), THEME_ORDER);
      replaceChoice(elements, ["a:fontScheme"], fragmentOne(xml, fontSchemeXml(theme.label, tokens.fonts)), THEME_ORDER);
    }
  } else {
    const dir = doc.mainPart.slice(0, doc.mainPart.lastIndexOf("/") + 1);
    const name = pkg.nextPartName(`${dir}theme/theme%d.xml`);
    pkg.addPart(name, themeXml(theme, tokens), WCT.theme);
    pkg.addRel(doc.mainPart, WREL.theme, name);
  }

  // 2. Styles: replace by name (ids of foreign documents are kept), add what is missing.
  const stylesPart = doc.stylesPart(true)!;
  const root = pkg.editXml(stylesPart).documentElement!;
  const xml = root.ownerDocument!;
  const numbered = children(root, "w:style").some((s) => /^heading 1$/i.test(attr(child(s, "w:name") ?? s, "w:val") ?? "") && child(child(s, "w:pPr") ?? s, "w:numPr"));
  const defs = kontorStyles(tokens);
  const idOf = new Map<string, string>();
  for (const key of defs.keys()) idOf.set(key, findStyle(doc, STYLE_NAMES[key] ?? key)?.id ?? key);
  let replaced = 0;
  let added = 0;
  for (const [key, def] of defs) {
    const fresh = fragmentOne(xml, def);
    const id = idOf.get(key)!;
    setAttrs(fresh, { "w:styleId": id });
    for (const refName of ["w:basedOn", "w:next", "w:link"]) {
      const ref = child(fresh, refName);
      if (ref) setAttrs(ref, { "w:val": idOf.get(attr(ref, "w:val") ?? "") ?? attr(ref, "w:val") });
    }
    const existing = children(root, "w:style").find((s) => attr(s, "w:styleId") === id);
    if (existing) {
      root.replaceChild(fresh, existing);
      replaced++;
    } else {
      insertInOrder(root, fresh, ORDER.styles);
      added++;
    }
  }
  const defaults = fragmentOne(xml, docDefaultsXml(tokens, lang));
  replaceChoice(root, ["w:docDefaults"], defaults as XmlElement, ORDER.styles);
  doc.cache.clear();
  if (numbered) setHeadingNumbering(doc, true);

  doc.setMeta("kontor.theme", theme.name);
  doc.cache.clear();
  void NS;
  return { stylesReplaced: replaced, stylesAdded: added };
}
